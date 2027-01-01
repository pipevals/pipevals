/**
 * Integration tests for the pipevals run engine: the real `orchestrate`
 * (createWalker + persistenceAdapter + hookAdapter + walkerStepRegistry)
 * against an in-memory PGlite database. Only the Workflow hook primitive
 * (`reviewHook.create`) is faked, since it needs the Workflow runtime.
 */
import { describe, expect, test, beforeAll, beforeEach, mock } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { FatalError } from "workflow";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setupMocks,
  type TestContext,
} from "../api/setup";
import { endOf } from "../end-of";
import type { ReviewHookPayload } from "@/lib/pipeline/walker/review-hook";

const { db: testDb } = await setupMocks();

// The step registry imports the sandbox step. @vercel/sandbox 4 needs undici 8,
// but Bun always serves its built-in undici, so the real package cannot load
// under bun test. No test here runs a sandbox step.
mock.module("@vercel/sandbox", () => ({ Sandbox: {} }));

type Deferred = {
  token: string;
  promise: Promise<ReviewHookPayload>;
  resolve: (p: ReviewHookPayload) => void;
};
let createdHooks: Deferred[] = [];

mock.module("@/lib/pipeline/walker/review-hook", () => ({
  reviewHook: {
    create: ({ token }: { token: string }) => {
      let resolve!: (p: ReviewHookPayload) => void;
      const promise = new Promise<ReviewHookPayload>((r) => (resolve = r));
      createdHooks.push({ token, promise, resolve });
      return promise;
    },
  },
}));

const { orchestrate } = await import("@/lib/pipeline/walker/pipeline-walker");
const { persistenceAdapter } = await import("@/lib/pipeline/persistence-adapter");
const { hookAdapter } = await import("@/lib/pipeline/hook-adapter");
const { datasets, evalRuns, pipelines, pipelineRuns, stepResults, tasks } =
  await import("@/lib/db/pipeline-schema");

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createAuthenticatedUser();
});

beforeEach(() => {
  createdHooks = [];
});

// --- graph helpers ---

type SnapNode = {
  id: string;
  type: string;
  label: string;
  slug: string;
  config: Record<string, unknown>;
  positionX: number;
  positionY: number;
};
type SnapEdge = {
  id: string;
  sourceNodeId: string;
  sourceHandle: string | null;
  targetNodeId: string;
  targetHandle: string | null;
  label: null;
};

function node(id: string, type: string, config: Record<string, unknown>): SnapNode {
  return { id, type, label: id, slug: id, config, positionX: 0, positionY: 0 };
}

function edge(source: string, target: string, sourceHandle: string | null = null): SnapEdge {
  return {
    id: `${source}->${target}${sourceHandle ? `:${sourceHandle}` : ""}`,
    sourceNodeId: source,
    sourceHandle,
    targetNodeId: target,
    targetHandle: null,
    label: null,
  };
}

async function seedRun(
  graph: { nodes: SnapNode[]; edges: SnapEdge[] },
  triggerPayload: Record<string, unknown> | null = {},
): Promise<string> {
  const pipelineId = crypto.randomUUID();
  await testDb.insert(pipelines).values({
    id: pipelineId,
    name: "Engine Test",
    slug: `engine-${pipelineId.slice(0, 8)}`,
    organizationId: ctx.organizationId,
    createdBy: ctx.userId,
  });
  const runId = crypto.randomUUID();
  await testDb.insert(pipelineRuns).values({
    id: runId,
    pipelineId,
    status: "pending",
    triggerPayload,
    graphSnapshot: graph,
  });
  return runId;
}

/** Seeds a started eval run with `items` running item runs of one graph. */
async function seedEvalRun(
  items: number,
  graph: { nodes: SnapNode[]; edges: SnapEdge[] } = { nodes: [], edges: [] },
) {
  const pipelineId = crypto.randomUUID();
  await testDb.insert(pipelines).values({
    id: pipelineId,
    name: "Engine Eval Test",
    slug: `engine-eval-${pipelineId.slice(0, 8)}`,
    organizationId: ctx.organizationId,
    createdBy: ctx.userId,
  });
  const [dataset] = await testDb
    .insert(datasets)
    .values({
      name: "Engine Eval Set",
      schema: {},
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    })
    .returning();
  const [evalRun] = await testDb
    .insert(evalRuns)
    .values({
      pipelineId,
      datasetId: dataset.id,
      status: "running",
      graphSnapshot: graph,
      totalItems: items,
      startedAt: new Date(),
    })
    .returning();
  const runs = await testDb
    .insert(pipelineRuns)
    .values(
      Array.from({ length: items }, () => ({
        pipelineId,
        status: "running" as const,
        triggerPayload: {},
        evalRunId: evalRun.id,
      })),
    )
    .returning({ id: pipelineRuns.id });
  return { evalRunId: evalRun.id, runIds: runs.map((r) => r.id) };
}

async function getEvalRun(evalRunId: string) {
  const [evalRun] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
  return evalRun;
}

async function getRun(runId: string) {
  const [run] = await testDb.select().from(pipelineRuns).where(eq(pipelineRuns.id, runId));
  return run;
}

async function getSteps(runId: string) {
  const rows = await testDb.select().from(stepResults).where(eq(stepResults.runId, runId));
  return Object.fromEntries(rows.map((r) => [r.nodeId, r]));
}

/** Waits until `n` review hooks have been created (the run has suspended). */
async function waitForHooks(n: number) {
  for (let i = 0; i < 200 && createdHooks.length < n; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  expect(createdHooks.length).toBe(n);
}

const scoreGate = (threshold: number) => ({
  nodes: [
    node("prep", "transform", {
      mapping: { score: "trigger.score", text: "trigger.text" },
    }),
    node("gate", "condition", {
      expression: `steps.prep.score > ${threshold}`,
      handles: ["pass", "fail"],
    }),
    node("good", "metric_capture", {
      metrics: { passed: "steps.gate.branch" },
    }),
    node("bad", "metric_capture", { metrics: { failed: "steps.gate.branch" } }),
  ],
  edges: [edge("prep", "gate"), edge("gate", "good", "pass"), edge("gate", "bad", "fail")],
});

// --- persistence adapter ---

describe("persistenceAdapter", () => {
  test("loadRunData returns the snapshot and defaults a null trigger payload to {}", async () => {
    const graph = {
      nodes: [node("a", "transform", { mapping: {} })],
      edges: [],
    };
    const runId = await seedRun(graph, null);

    const data = await persistenceAdapter.loadRunData(runId);

    expect(data.graphSnapshot).toEqual(graph);
    expect(data.triggerPayload).toEqual({});
  });

  test("loadRunData gives secret-using steps the pipeline's organization", async () => {
    const graph = {
      nodes: [
        node("call", "api_request", {
          url: "https://x",
          organizationId: "someone-else",
        }),
        node("code", "sandbox", { code: "" }),
        node("a", "transform", { mapping: {} }),
      ],
      edges: [],
    };
    const runId = await seedRun(graph);

    const { graphSnapshot } = await persistenceAdapter.loadRunData(runId);
    const configs = Object.fromEntries(graphSnapshot.nodes.map((n) => [n.id, n.config]));

    expect(configs.call.organizationId).toBe(ctx.organizationId);
    expect(configs.code.organizationId).toBe(ctx.organizationId);
    expect(configs.a).toEqual({ mapping: {} });
    const [stored] = await testDb
      .select({ graphSnapshot: pipelineRuns.graphSnapshot })
      .from(pipelineRuns)
      .where(eq(pipelineRuns.id, runId));
    expect(JSON.stringify(stored.graphSnapshot)).toContain("someone-else");
  });

  test("loadRunData takes an eval run's graph, unless the run has its own", async () => {
    const ofEvalRun = { nodes: [node("shared", "transform", { mapping: {} })], edges: [] };
    const ofRun = { nodes: [node("copy", "transform", { mapping: {} })], edges: [] };
    const { runIds } = await seedEvalRun(2, ofEvalRun);
    await testDb
      .update(pipelineRuns)
      .set({ graphSnapshot: ofRun })
      .where(eq(pipelineRuns.id, runIds[1]));

    expect((await persistenceAdapter.loadRunData(runIds[0])).graphSnapshot).toEqual(ofEvalRun);
    expect((await persistenceAdapter.loadRunData(runIds[1])).graphSnapshot).toEqual(ofRun);
  });

  test("a run without a graph belongs to an eval run", async () => {
    const runId = await seedRun({ nodes: [], edges: [] });
    const stored = testDb
      .update(pipelineRuns)
      .set({ graphSnapshot: null })
      .where(eq(pipelineRuns.id, runId));
    expect(await endOf(stored)).toMatchObject({
      cause: { constraint: "pipeline_run_has_graph" },
    });
  });

  test("loadRunData rejects for an unknown run", async () => {
    await expect(persistenceAdapter.loadRunData(crypto.randomUUID())).rejects.toThrow(/not found/);
  });

  test("updateRunStatus sets startedAt on running and completedAt on terminal states", async () => {
    const runId = await seedRun({ nodes: [], edges: [] });

    await persistenceAdapter.updateRunStatus(runId, "running");
    let run = await getRun(runId);
    expect(run.status).toBe("running");
    expect(run.startedAt).toBeInstanceOf(Date);
    expect(run.completedAt).toBeNull();

    await persistenceAdapter.updateRunStatus(runId, "failed");
    run = await getRun(runId);
    expect(run.status).toBe("failed");
    expect(run.completedAt).toBeInstanceOf(Date);
  });

  test("updateRunStatus saves the eval run's status and counters as its items finish", async () => {
    const { evalRunId, runIds } = await seedEvalRun(3);
    const [first, second, third] = runIds;

    await persistenceAdapter.updateRunStatus(first, "completed");
    expect(await getEvalRun(evalRunId)).toMatchObject({
      status: "running",
      completedItems: 1,
      failedItems: 0,
      completedAt: null,
    });

    await persistenceAdapter.updateRunStatus(second, "failed");
    expect(await getEvalRun(evalRunId)).toMatchObject({
      status: "running",
      completedItems: 1,
      failedItems: 1,
      completedAt: null,
    });

    await persistenceAdapter.updateRunStatus(third, "completed");
    const evalRun = await getEvalRun(evalRunId);
    expect(evalRun).toMatchObject({
      status: "failed",
      completedItems: 2,
      failedItems: 1,
    });
    expect(evalRun.completedAt).toBeInstanceOf(Date);
  });

  test("updateRunStatus completes the eval run when every item completes", async () => {
    const { evalRunId, runIds } = await seedEvalRun(2);
    await Promise.all(runIds.map((id) => persistenceAdapter.updateRunStatus(id, "completed")));

    const evalRun = await getEvalRun(evalRunId);
    expect(evalRun).toMatchObject({
      status: "completed",
      completedItems: 2,
      failedItems: 0,
    });
    expect(evalRun.completedAt).toBeInstanceOf(Date);
  });

  test("step lifecycle: running upserts, completed stores input/output and a rounded duration", async () => {
    const runId = await seedRun({ nodes: [], edges: [] });

    await persistenceAdapter.recordStepRunning(runId, "n1");
    await persistenceAdapter.recordStepRunning(runId, "n1"); // replay-safe upsert
    let steps = await getSteps(runId);
    expect(Object.keys(steps)).toEqual(["n1"]);
    expect(steps.n1.status).toBe("running");
    expect(steps.n1.startedAt).toBeInstanceOf(Date);

    await persistenceAdapter.recordStepCompleted(
      runId,
      "n1",
      { steps: {}, trigger: { q: 1 } },
      { answer: 42 },
      12.6,
    );
    steps = await getSteps(runId);
    expect(steps.n1.status).toBe("completed");
    expect(steps.n1.input).toEqual({ steps: {}, trigger: { q: 1 } });
    expect(steps.n1.output).toEqual({ answer: 42 });
    expect(steps.n1.durationMs).toBe(13);
    expect(steps.n1.completedAt).toBeInstanceOf(Date);
  });

  test("updateRunStatus never overwrites a cancelled run", async () => {
    const runId = await seedRun({ nodes: [], edges: [] });
    const cancelledAt = new Date("2026-11-01T12:00:00Z");
    await testDb
      .update(pipelineRuns)
      .set({ status: "cancelled", completedAt: cancelledAt })
      .where(eq(pipelineRuns.id, runId));

    for (const status of ["running", "completed", "failed"] as const) {
      await persistenceAdapter.updateRunStatus(runId, status);
    }

    const run = await getRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.completedAt).toEqual(cancelledAt);
  });

  test("recordStepFailed serializes Error instances and non-Error values", async () => {
    const runId = await seedRun({ nodes: [], edges: [] });
    await persistenceAdapter.recordStepRunning(runId, "e1");
    await persistenceAdapter.recordStepRunning(runId, "e2");

    await persistenceAdapter.recordStepFailed(runId, "e1", {}, new TypeError("boom"), 5);
    await persistenceAdapter.recordStepFailed(runId, "e2", {}, "plain string", 5);

    const steps = await getSteps(runId);
    expect(steps.e1.status).toBe("failed");
    expect(steps.e1.error).toMatchObject({
      name: "TypeError",
      message: "boom",
    });
    expect((steps.e1.error as { stack?: string }).stack).toContain("boom");
    expect(steps.e2.error).toEqual({ message: "plain string" });
  });
});

// --- orchestrate end-to-end ---

describe("orchestrate (real adapters + registry)", () => {
  test("runs a linear graph, wiring trigger and upstream outputs by slug", async () => {
    const runId = await seedRun(
      {
        nodes: [
          node("extract", "transform", { mapping: { question: "trigger.q" } }),
          node("record", "metric_capture", {
            metrics: { len: "steps.extract.question" },
          }),
        ],
        edges: [edge("extract", "record")],
      },
      { q: "why?" },
    );

    const results = await orchestrate(runId);

    expect(results).toEqual({
      extract: { question: "why?" },
      record: { metrics: { len: "why?" } },
    });
    const run = await getRun(runId);
    expect(run.status).toBe("completed");
    expect(run.startedAt).toBeInstanceOf(Date);
    expect(run.completedAt).toBeInstanceOf(Date);

    const steps = await getSteps(runId);
    expect(steps.extract.status).toBe("completed");
    expect(steps.record.status).toBe("completed");
    expect(steps.record.input).toMatchObject({
      steps: { extract: { question: "why?" } },
      trigger: { q: "why?" },
    });
  });

  test("takes the true branch and never records the inactive branch", async () => {
    const runId = await seedRun(scoreGate(0.5), { score: 0.8, text: "hi" });

    const results = await orchestrate(runId);

    expect(results.gate).toEqual({ branch: "pass" });
    expect(results.good).toEqual({ metrics: { passed: "pass" } });
    expect(results.bad).toBeUndefined();
    const steps = await getSteps(runId);
    expect(Object.keys(steps).sort()).toEqual(["gate", "good", "prep"]);
    expect((await getRun(runId)).status).toBe("completed");
  });

  test("takes the false branch", async () => {
    const runId = await seedRun(scoreGate(0.9), { score: 0.8, text: "hi" });

    const results = await orchestrate(runId);

    expect(results.gate).toEqual({ branch: "fail" });
    expect(results.bad).toEqual({ metrics: { failed: "fail" } });
    expect(results.good).toBeUndefined();
  });

  // A condition step outputs only `{ branch }`, and step inputs contain only
  // direct predecessors, so a branch node that needs upstream data also gets
  // an edge from that upstream node. The branch edge still decides whether it runs.
  test.each([
    [0.9, "fail", undefined],
    [0.5, "pass", { metrics: { passed: "pass" } }],
  ])(
    "a branch node with an extra data edge runs only on its branch (threshold %d → %s)",
    async (threshold, branch, good) => {
      const graph = scoreGate(threshold);
      graph.edges.push(edge("prep", "good"));
      const runId = await seedRun(graph, { score: 0.8, text: "hi" });

      const results = await orchestrate(runId);

      expect(results.gate).toEqual({ branch });
      if (good) expect(results.good).toEqual(good);
      else expect(results.good).toBeUndefined();
      expect((await getSteps(runId)).good === undefined).toBe(good === undefined);
      expect((await getRun(runId)).status).toBe("completed");
    },
  );

  test("an eval-run item that finishes updates its eval run", async () => {
    const { evalRunId, runIds } = await seedEvalRun(1, {
      nodes: [node("a", "transform", { mapping: { x: "trigger" } })],
      edges: [],
    });

    await orchestrate(runIds[0]);

    expect((await getRun(runIds[0])).status).toBe("completed");
    expect(await getEvalRun(evalRunId)).toMatchObject({
      status: "completed",
      completedItems: 1,
      failedItems: 0,
    });
  });

  test("a failing step marks the step and run failed and stops downstream levels", async () => {
    const runId = await seedRun(
      {
        nodes: [
          node("ok", "transform", { mapping: { v: "trigger.v" } }),
          node("broken", "transform", {
            mapping: { v: "trigger.missing.deep" },
          }),
          node("after", "metric_capture", { metrics: { v: "steps.ok.v" } }),
        ],
        edges: [edge("ok", "after"), edge("broken", "after")],
      },
      { v: 1 },
    );

    await expect(orchestrate(runId)).rejects.toThrow();

    const run = await getRun(runId);
    expect(run.status).toBe("failed");
    expect(run.completedAt).toBeInstanceOf(Date);
    const steps = await getSteps(runId);
    expect(steps.ok.status).toBe("completed");
    expect(steps.broken.status).toBe("failed");
    expect((steps.broken.error as { message: string }).message).toMatch(/missing/);
    expect(steps.after).toBeUndefined();
  });

  /** Steps in a row, each with this mapping from the one before. */
  const chain = (length: number, mapping: (before: string) => Record<string, string>) => {
    const ids = Array.from({ length }, (_, i) => `s${i}`);
    return {
      nodes: ids.map((id, i) =>
        node(id, "transform", { mapping: mapping(i === 0 ? "trigger" : `steps.s${i - 1}`) }),
      ),
      edges: ids.slice(1).map((id, i) => edge(`s${i}`, id)),
    };
  };
  const storedSizes = async (runId: string) => {
    const rows = await testDb
      .select({ size: sql<number>`length(${stepResults.output}::text)` })
      .from(stepResults)
      .where(eq(stepResults.runId, runId));
    return rows.map(({ size }) => size ?? 0);
  };

  test("steps that double their value end at 2 MB", async () => {
    const runId = await seedRun(
      chain(40, (before) => ({ a: before, b: before })),
      { text: "x".repeat(100) },
    );

    const end = await endOf(orchestrate(runId));

    expect(end).toBeInstanceOf(FatalError);
    expect((await getRun(runId)).status).toBe("failed");
    const steps = Object.values(await getSteps(runId));
    const failed = steps.filter(({ status }) => status !== "completed");
    expect(failed).toMatchObject([
      {
        status: "failed",
        output: null,
        error: {
          message: "The step's output is larger than 2 MB. Pass on only what later steps need.",
        },
      },
    ]);
    expect(Math.max(...(await storedSizes(runId)))).toBeLessThan(2.2 * 1024 * 1024);
  });

  test("a step may pass on an answer of 1 MB", async () => {
    const text = "x".repeat(1024 * 1024);
    const runId = await seedRun(
      chain(2, (before) => ({ a: before })),
      { text },
    );
    expect(await orchestrate(runId)).toEqual({
      s0: { a: { text } },
      s1: { a: { a: { text } } },
    });
  });

  test("a step's output may have 100 levels and no more", async () => {
    const levels = (n: number) => JSON.parse("[".repeat(n) + "]".repeat(n));
    // The trigger and each step put one object around the value.
    const runId = await seedRun(
      chain(3, (before) => ({ a: before })),
      { deep: levels(97) },
    );

    const end = await endOf(orchestrate(runId));

    expect(end).toHaveProperty("message", "The step's output is nested more than 100 levels deep");
    const steps = await getSteps(runId);
    expect(steps.s1.status).toBe("completed");
    expect(steps.s2).toMatchObject({ status: "failed", output: null });
  });

  test("an unknown step type fails the run", async () => {
    const runId = await seedRun({
      nodes: [node("x", "does_not_exist", {})],
      edges: [],
    });

    await expect(orchestrate(runId)).rejects.toThrow(/Unknown step type "does_not_exist"/);
    expect((await getRun(runId)).status).toBe("failed");
    expect((await getSteps(runId)).x.status).toBe("failed");
  });
});

// --- human review through the hook adapter ---

const reviewConfig = {
  type: "human_review",
  display: { Answer: "steps.draft.answer", Missing: "steps.draft.nope" },
  rubric: [
    { name: "accuracy", type: "rating", min: 1, max: 5 },
    { name: "notes", type: "text" },
  ],
  requiredReviewers: 2,
};

const reviewGraph = () => ({
  nodes: [
    node("draft", "transform", { mapping: { answer: "trigger.answer" } }),
    node("review", "human_review", reviewConfig),
    node("score", "metric_capture", {
      metrics: { accuracy: "steps.review.scores.accuracy" },
    }),
  ],
  edges: [edge("draft", "review"), edge("review", "score")],
});

describe("human review (hookAdapter)", () => {
  test("suspends with tasks and awaiting_review status, then resumes and completes the run", async () => {
    const runId = await seedRun(reviewGraph(), { answer: "42" });

    const done = orchestrate(runId);
    await waitForHooks(2);

    expect(createdHooks.map((h) => h.token)).toEqual([
      `review:${runId}:review:0`,
      `review:${runId}:review:1`,
    ]);
    expect((await getRun(runId)).status).toBe("awaiting_review");
    let steps = await getSteps(runId);
    expect(steps.review.status).toBe("awaiting_review");
    expect(steps.score).toBeUndefined();

    const taskRows = await testDb.select().from(tasks).where(eq(tasks.runId, runId));
    expect(taskRows).toHaveLength(2);
    expect(taskRows.map((t) => t.reviewerIndex).sort()).toEqual([0, 1]);
    for (const t of taskRows) {
      expect(t.status).toBe("pending");
      expect(t.nodeId).toBe("review");
      expect(t.displayData).toEqual({ Answer: "42", Missing: null });
    }

    createdHooks[0].resolve({
      reviewerId: "u1",
      reviewerIndex: 0,
      scores: { accuracy: 4, notes: "ok" },
    });
    createdHooks[1].resolve({
      reviewerId: "u2",
      reviewerIndex: 1,
      scores: { accuracy: 5 },
    });

    const results = await done;

    expect(results.review).toEqual({
      reviews: [
        {
          reviewerId: "u1",
          reviewerIndex: 0,
          scores: { accuracy: 4, notes: "ok" },
        },
        { reviewerId: "u2", reviewerIndex: 1, scores: { accuracy: 5 } },
      ],
      scores: { accuracy: 4.5 },
    });
    expect(results.score).toEqual({ metrics: { accuracy: 4.5 } });
    steps = await getSteps(runId);
    expect(steps.review.status).toBe("completed");
    expect(steps.review.input).toMatchObject({
      steps: { draft: { answer: "42" } },
    });
    expect(steps.score.status).toBe("completed");
    expect((await getRun(runId)).status).toBe("completed");
  });

  test("re-executing the task step (workflow replay) does not duplicate tasks", async () => {
    const runId = await seedRun(reviewGraph(), { answer: "42" });
    const reviewNode = {
      id: "review",
      type: "human_review",
      slug: "review",
      label: "review",
      config: { ...reviewConfig, requiredReviewers: 1 },
    };
    const input = {
      steps: { draft: { answer: "42" } },
      trigger: { answer: "42" },
    };
    const payload = {
      reviewerId: "u1",
      reviewerIndex: 0,
      scores: { accuracy: 3 },
    };

    const first = hookAdapter.executeSuspendable(runId, reviewNode, input);
    await waitForHooks(1);
    createdHooks[0].resolve(payload);
    await first;

    const second = hookAdapter.executeSuspendable(runId, reviewNode, input);
    await waitForHooks(2);
    createdHooks[1].resolve(payload);
    await second;

    const taskRows = await testDb
      .select()
      .from(tasks)
      .where(and(eq(tasks.runId, runId), eq(tasks.nodeId, "review")));
    expect(taskRows).toHaveLength(1);
  });

  /** A run with one review step, and a step after it. */
  const seedReview = (config: Record<string, unknown>, trigger: Record<string, unknown> = {}) =>
    seedRun(
      {
        nodes: [
          node("review", "human_review", { ...reviewConfig, requiredReviewers: 1, ...config }),
          node("after", "metric_capture", { metrics: {} }),
        ],
        edges: [edge("review", "after")],
      },
      trigger,
    );
  const tasksOf = (runId: string) => testDb.select().from(tasks).where(eq(tasks.runId, runId));
  const stepsOf = (runId: string) =>
    testDb.select().from(stepResults).where(eq(stepResults.runId, runId));

  /** The step fails once, with this message, and asks nobody for a review. */
  async function expectRefusal(
    config: Record<string, unknown>,
    message: string,
    trigger: Record<string, unknown> = {},
  ) {
    const runId = await seedReview(config, trigger);

    const end = await endOf(orchestrate(runId));

    expect(end).toBeInstanceOf(FatalError);
    expect(end).toHaveProperty("message", message);
    expect(createdHooks).toHaveLength(0);
    expect(await tasksOf(runId)).toHaveLength(0);
    const run = await getRun(runId);
    expect(run.status).toBe("failed");
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(await stepsOf(runId)).toMatchObject([
      { nodeId: "review", status: "failed", error: { message } },
    ]);
  }

  // Nobody could send a review from a page that breaks, so the run would wait for ever.
  test.each([
    [5],
    [{}],
    ["text"],
    [null],
    [[null]],
    [[{ name: "verdict", type: "select" }]],
    [[{ name: "verdict", type: "select", options: "good, bad" }]],
    [[{ name: { a: 5 }, type: "rating", min: 1, max: 5 }]],
  ])("fails before it asks for a review with a rubric that can't be shown: %j", async (rubric) => {
    await expectRefusal(
      { rubric },
      "This review step's rubric can't be shown to a reviewer. Open the step in the editor, correct its rubric and deploy the pipeline again.",
    );
  });

  test.each([
    [[]],
    [[{ name: "clarity", type: "rating" }]],
    [[{ name: "clarity", type: "rating", min: "1", max: "5" }]],
    [[{ name: "clarity", type: "stars" }]],
    [[{ name: { a: 5 }, type: "rating", min: 1, max: 5, label: "Clarity" }]],
    [["a"]],
    [[{}]],
  ])("asks for a review with any rubric that can be shown: %j", async (rubric) => {
    const runId = await seedReview({ rubric });

    const done = orchestrate(runId);
    await waitForHooks(1);
    expect(await tasksOf(runId)).toMatchObject([{ status: "pending", rubric }]);

    createdHooks[0].resolve({ reviewerId: "u1", reviewerIndex: 0, scores: {} });
    await done;
    expect((await getRun(runId)).status).toBe("completed");
  });

  // No list can be 1e21 long, so that one also shows that the check comes first.
  test.each([[101], ["101"], [1e21]])(
    "fails before it asks more than 100 reviewers: %j",
    async (requiredReviewers) => {
      await expectRefusal(
        { requiredReviewers },
        "This review step asks for more than 100 reviewers. Open the step in the editor, lower the number and deploy the pipeline again.",
      );
    },
  );

  test.each([
    [100, 100],
    [100.9, 100],
    ["3", 3],
    [undefined, 1],
  ])("asks as many reviewers as are required: %j", async (requiredReviewers, count) => {
    const runId = await seedReview({ requiredReviewers });

    const done = orchestrate(runId);
    await waitForHooks(count);
    const indexes = (await tasksOf(runId)).map((task) => task.reviewerIndex);
    expect(indexes.sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i));

    createdHooks.forEach(({ resolve }, reviewerIndex) =>
      resolve({ reviewerId: "u1", reviewerIndex, scores: { accuracy: 3 } }),
    );
    await done;
    expect((await getRun(runId)).status).toBe("completed");
  });

  test.each([
    [0, 10_000],
    ["1", "10001"],
    [1, 2 ** 32],
  ])("fails before it asks for a review with a rating from %j to %j", async (min, max) => {
    const fine = { name: "tone", type: "rating", min: 1, max: 5 };
    await expectRefusal(
      { rubric: [fine, { name: "score", type: "rating", min, max }] },
      "This review step has more than 10,000 scores and options. Open the step in the editor, narrow its ratings or shorten its choices, and deploy the pipeline again.",
    );
  });

  test("fails before it asks for a review with too many scores and options together", async () => {
    await expectRefusal(
      {
        rubric: [
          { name: "score", type: "rating", min: 1, max: 5_000 },
          { name: "kind", type: "select", options: Array(5_001).fill("a") },
        ],
      },
      "This review step has more than 10,000 scores and options. Open the step in the editor, narrow its ratings or shorten its choices, and deploy the pipeline again.",
    );
  });

  test("asks for a review with a rating of 10,000 scores", async () => {
    const rubric = [{ name: "score", type: "rating", min: 1, max: 10_000 }];
    const runId = await seedReview({ rubric });

    const done = orchestrate(runId);
    await waitForHooks(1);
    expect(await tasksOf(runId)).toMatchObject([{ rubric }]);

    createdHooks[0].resolve({ reviewerId: "u1", reviewerIndex: 0, scores: { score: 9_999 } });
    await done;
    expect((await getRun(runId)).status).toBe("completed");
  });

  // Each reviewer's task keeps its own copy.
  const KB = 1024;
  test.each([
    ["one reviewer more than 2 MB", 1, 2049 * KB],
    ["100 reviewers more than 20 MB together", 100, 206 * KB],
  ])("fails before it shows %s", async (_, requiredReviewers, length) => {
    await expectRefusal(
      { requiredReviewers, display: { Answer: "trigger.answer" } },
      "This review step shows more than 2 MB, or more than 20 MB to all its reviewers together. Open the step in the editor, show less and deploy the pipeline again.",
      { answer: "x".repeat(length) },
    );
  });

  test("shows a reviewer an answer of 1 MB", async () => {
    const answer = "x".repeat(1024 * KB);
    const runId = await seedReview({ display: { Answer: "trigger.answer" } }, { answer });

    const done = orchestrate(runId);
    await waitForHooks(1);
    const [task] = await tasksOf(runId);
    expect(task.displayData).toEqual({ Answer: answer });

    createdHooks[0].resolve({ reviewerId: "u1", reviewerIndex: 0, scores: {} });
    await done;
  });

  test("a failure while the tasks are created is recorded in the step", async () => {
    const runId = await seedReview({ display: null });

    await expect(orchestrate(runId)).rejects.toThrow();

    expect((await getRun(runId)).status).toBe("failed");
    const [step, ...others] = await stepsOf(runId);
    expect(others).toEqual([]);
    expect(step).toMatchObject({ nodeId: "review", status: "failed" });
    expect(step.error).toHaveProperty("message", expect.any(String));
    expect(step.completedAt).toBeInstanceOf(Date);
  });

  test("a retry of the task step keeps its one result and its start time", async () => {
    const runId = await seedReview({});
    const { nodes } = (await getRun(runId)).graphSnapshot as { nodes: SnapNode[] };
    const attempt = () =>
      hookAdapter.executeSuspendable(runId, nodes[0], { steps: {}, trigger: {} });

    // The first attempt fails half way: the database doesn't take the tasks.
    await testDb.execute(sql`ALTER TABLE ${tasks} RENAME TO task_away`);
    try {
      await expect(attempt()).rejects.toThrow();
    } finally {
      await testDb.execute(sql`ALTER TABLE task_away RENAME TO ${tasks}`);
    }
    const [first] = await stepsOf(runId);
    expect(first.startedAt).toBeInstanceOf(Date);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const second = attempt();
    await waitForHooks(1);
    const [step, ...others] = await stepsOf(runId);
    expect(others).toEqual([]);
    expect(step).toMatchObject({ id: first.id, status: "awaiting_review" });
    expect(step.startedAt).toEqual(first.startedAt);
    expect(await tasksOf(runId)).toHaveLength(1);
    expect((await getRun(runId)).status).toBe("awaiting_review");

    createdHooks[0].resolve({ reviewerId: "u1", reviewerIndex: 0, scores: { accuracy: 3 } });
    await second;
  });

  // Cancelling asks the workflow service to stop the workflow. These are the
  // workflows that it didn't stop.
  describe("a cancelled run", () => {
    const cancel = (runId: string) =>
      testDb.update(pipelineRuns).set({ status: "cancelled" }).where(eq(pipelineRuns.id, runId));
    const cancelled = expect.objectContaining({ message: "The run was cancelled" });

    test("begins no step", async () => {
      const runId = await seedRun({
        nodes: [node("a", "transform", { mapping: {} }), node("b", "transform", { mapping: {} })],
        edges: [edge("a", "b")],
      });
      await cancel(runId);

      const end = await endOf(orchestrate(runId));

      expect(end).toBeInstanceOf(FatalError);
      expect(end).toEqual(cancelled);
      expect(await stepsOf(runId)).toEqual([]);
      expect((await getRun(runId)).status).toBe("cancelled");
    });

    test("asks nobody for a review", async () => {
      const runId = await seedReview({});
      await cancel(runId);

      const end = await endOf(orchestrate(runId));

      expect(end).toBeInstanceOf(FatalError);
      expect(end).toEqual(cancelled);
      expect(createdHooks).toHaveLength(0);
      expect(await tasksOf(runId)).toEqual([]);
      expect(await stepsOf(runId)).toEqual([]);
      expect((await getRun(runId)).status).toBe("cancelled");
    });

    test("goes no further when it was cancelled during its review", async () => {
      const runId = await seedReview({});
      const end = endOf(orchestrate(runId));
      await waitForHooks(1);
      await cancel(runId);

      createdHooks[0].resolve({ reviewerId: "u1", reviewerIndex: 0, scores: { accuracy: 3 } });

      expect(await end).toEqual(cancelled);
      expect((await stepsOf(runId)).map(({ nodeId }) => nodeId)).toEqual(["review"]);
      expect((await getRun(runId)).status).toBe("cancelled");
    });

    test("leaves no review to do when it is cancelled just before the tasks are stored", async () => {
      const runId = await seedReview({});
      await testDb.execute(sql`
        CREATE FUNCTION cancel_run() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          UPDATE pipeline_run SET status = 'cancelled' WHERE id = NEW.run_id;
          RETURN NEW;
        END $$
      `);
      await testDb.execute(sql`
        CREATE TRIGGER cancel_run AFTER INSERT ON step_result
        FOR EACH ROW EXECUTE FUNCTION cancel_run()
      `);
      try {
        expect(await endOf(orchestrate(runId))).toEqual(cancelled);
      } finally {
        await testDb.execute(sql`DROP FUNCTION cancel_run CASCADE`);
      }
      expect(createdHooks).toHaveLength(0);
      expect(await tasksOf(runId)).toEqual([]);
      expect((await getRun(runId)).status).toBe("cancelled");
    });
  });

  // A review is given back to be written again when passing it on seems to fail.
  // It can have arrived all the same.
  describe("the record of a review", () => {
    const used = { accuracy: 3, notes: "first" };

    /** Ends the review of a run with `used`, whose task holds `record` by then. */
    async function endWith(record: Partial<typeof tasks.$inferInsert>, reviewerId = ctx.userId) {
      const runId = await seedReview({});
      const done = orchestrate(runId);
      await waitForHooks(1);
      if (record.status) await testDb.update(tasks).set(record).where(eq(tasks.runId, runId));
      createdHooks.pop()!.resolve({ reviewerId, reviewerIndex: 0, scores: used });
      const results = await done;
      expect(results.review).toMatchObject({ reviews: [{ reviewerId, scores: used }] });
      const [task] = await tasksOf(runId);
      return task;
    }

    test("is filled in if it was given back", async () => {
      const task = await endWith({});
      expect(task).toMatchObject({
        status: "completed",
        response: used,
        reviewedBy: ctx.userId,
        completedAt: expect.any(Date),
      });
    });

    test("shows the answer that the run used, not one that was written later", async () => {
      const { userId: colleague } = await createMemberInOrg(ctx.organizationId);
      for (const later of [
        { response: { accuracy: 5, notes: "second" }, reviewedBy: ctx.userId },
        { response: used, reviewedBy: colleague },
      ]) {
        const task = await endWith({ status: "completed", completedAt: new Date(), ...later });
        expect(task).toMatchObject({ status: "completed", response: used, reviewedBy: ctx.userId });
      }
    });

    test("stays as it is if it is right", async () => {
      const completedAt = new Date("2026-12-31T10:00:00Z");
      const record = { status: "completed", response: used, completedAt } as const;
      const task = await endWith({ ...record, reviewedBy: ctx.userId });
      expect(task).toMatchObject({ ...record, reviewedBy: ctx.userId });
    });

    test("doesn't keep the run from going on if its reviewer is gone", async () => {
      const task = await endWith({}, "someone-deleted");
      expect(task).toMatchObject({ status: "completed", response: used, reviewedBy: null });
    });
  });

  test("rejects when the run does not exist", async () => {
    const reviewNode = {
      id: "review",
      type: "human_review",
      slug: "review",
      label: "review",
      config: reviewConfig,
    };
    await expect(
      hookAdapter.executeSuspendable(crypto.randomUUID(), reviewNode, {
        steps: {},
        trigger: {},
      }),
    ).rejects.toThrow(/not found/);
    expect(createdHooks).toHaveLength(0);
  });

  test("only human_review nodes suspend", () => {
    const base = { id: "n", slug: "n", label: "n", config: {} };
    expect(hookAdapter.shouldSuspend({ ...base, type: "human_review" })).toBe(true);
    expect(hookAdapter.shouldSuspend({ ...base, type: "transform" })).toBe(false);
    expect(hookAdapter.shouldSuspend({ ...base, type: "condition" })).toBe(false);
  });
});
