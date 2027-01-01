import { describe, expect, test, beforeAll } from "bun:test";
import { eq } from "drizzle-orm";
import {
  setupMocks,
  setActiveHeaders,
  createAuthenticatedUser,
  createGuestInOrg,
  type TestContext,
} from "./setup";

const { db: testDb, mockGetRun, mockWorkflowCancel, mockResumeHook } = await setupMocks();

const { POST: cancelRun } = await import("@/app/api/pipelines/[id]/runs/[runId]/cancel/route");
const { POST: cancelEvalRun } =
  await import("@/app/api/pipelines/[id]/eval-runs/[evalRunId]/cancel/route");
const { POST: submitReview } = await import("@/app/api/tasks/[id]/submit/route");
const { datasets, evalRuns, pipelines, pipelineRuns, stepResults, tasks } =
  await import("@/lib/db/pipeline-schema");

type RunStatus = (typeof pipelineRuns.$inferInsert)["status"];
type StepStatus = (typeof stepResults.$inferInsert)["status"];
type TaskStatus = (typeof tasks.$inferInsert)["status"];

const EARLIER = new Date("2026-03-18T10:00:00Z");

let ctx: TestContext;
let pipelineId: string;

async function seedRun(opts: {
  status: RunStatus;
  steps?: { nodeId: string; status: StepStatus }[];
  tasks?: { nodeId: string; status: TaskStatus }[];
  evalRunId?: string;
}) {
  const runId = crypto.randomUUID();
  const workflowRunId = `wf-${runId}`;
  await testDb.insert(pipelineRuns).values({
    id: runId,
    pipelineId,
    status: opts.status,
    graphSnapshot: { nodes: [], edges: [] },
    workflowRunId,
    startedAt: EARLIER,
    evalRunId: opts.evalRunId,
  });

  for (const step of opts.steps ?? []) {
    await testDb.insert(stepResults).values({
      runId,
      nodeId: step.nodeId,
      status: step.status,
      startedAt: EARLIER,
      completedAt: step.status === "completed" ? EARLIER : null,
    });
  }

  const taskIds: string[] = [];
  for (const [i, task] of (opts.tasks ?? []).entries()) {
    const taskId = crypto.randomUUID();
    taskIds.push(taskId);
    await testDb.insert(tasks).values({
      id: taskId,
      pipelineId,
      runId,
      nodeId: task.nodeId,
      hookToken: `review:${runId}:${task.nodeId}:${i}`,
      status: task.status,
      rubric: [{ name: "accuracy", type: "rating", min: 1, max: 5 }],
      displayData: {},
      reviewerIndex: i,
      completedAt: task.status === "completed" ? EARLIER : null,
    });
  }

  return { runId, workflowRunId, taskIds };
}

function cancel(runId: string, id = pipelineId) {
  return cancelRun(new Request("http://localhost", { method: "POST" }), {
    params: Promise.resolve({ id, runId }),
  });
}

async function loadRun(runId: string) {
  const run = await testDb.query.pipelineRuns.findFirst({
    where: eq(pipelineRuns.id, runId),
    with: { stepResults: true, tasks: true },
  });
  if (!run) throw new Error(`run ${runId} not found`);
  const step = (nodeId: string) => run.stepResults.find((s) => s.nodeId === nodeId)!;
  const task = (id: string) => run.tasks.find((t) => t.id === id)!;
  return { run, step, task };
}

/** A started eval run without any runs yet. */
async function seedEvalRun(totalItems: number) {
  const [dataset] = await testDb
    .insert(datasets)
    .values({
      name: "Cancel Eval Set",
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
      totalItems,
      startedAt: EARLIER,
    })
    .returning();
  return evalRun.id;
}

beforeAll(async () => {
  ctx = await createAuthenticatedUser();
  setActiveHeaders(ctx.headers);

  pipelineId = crypto.randomUUID();
  await testDb.insert(pipelines).values({
    id: pipelineId,
    name: `cancel-${pipelineId.slice(0, 8)}`,
    slug: `cancel-${pipelineId.slice(0, 8)}`,
    organizationId: ctx.organizationId,
    createdBy: ctx.userId,
  });
});

describe("POST /api/pipelines/:id/runs/:runId/cancel", () => {
  test("cancels a running run and fails its running steps", async () => {
    const { runId, workflowRunId } = await seedRun({
      status: "running",
      steps: [
        { nodeId: "fetch", status: "completed" },
        { nodeId: "judge", status: "running" },
      ],
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "cancelled" });
    expect(mockGetRun).toHaveBeenCalledWith(workflowRunId);
    expect(mockWorkflowCancel).toHaveBeenCalled();

    const { run, step } = await loadRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(step("judge").status).toBe("failed");
    expect(step("judge").completedAt).toBeInstanceOf(Date);
    expect(step("fetch").status).toBe("completed");
    expect(step("fetch").completedAt).toEqual(EARLIER);
  });

  test("cancels a run awaiting review, its awaiting steps and pending tasks", async () => {
    const { runId, workflowRunId, taskIds } = await seedRun({
      status: "awaiting_review",
      steps: [
        { nodeId: "generate", status: "completed" },
        { nodeId: "review", status: "awaiting_review" },
      ],
      tasks: [
        { nodeId: "review", status: "completed" },
        { nodeId: "review", status: "pending" },
        { nodeId: "review", status: "pending" },
      ],
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "cancelled" });
    expect(mockGetRun).toHaveBeenCalledWith(workflowRunId);

    const { run, step, task } = await loadRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(step("review").status).toBe("failed");
    expect(step("review").completedAt).toBeInstanceOf(Date);
    expect(step("generate").status).toBe("completed");

    const [reviewed, ...unreviewed] = taskIds;
    expect(task(reviewed).status).toBe("completed");
    expect(task(reviewed).completedAt).toEqual(EARLIER);
    for (const id of unreviewed) {
      expect(task(id).status).toBe("cancelled");
      expect(task(id).completedAt).toBeNull();
    }
  });

  test("a cancelled run's review tasks can no longer be submitted", async () => {
    const { runId, taskIds } = await seedRun({
      status: "awaiting_review",
      steps: [{ nodeId: "review", status: "awaiting_review" }],
      tasks: [{ nodeId: "review", status: "pending" }],
    });
    expect((await cancel(runId)).status).toBe(200);

    const resumeCalls = mockResumeHook.mock.calls.length;
    const res = await submitReview(
      new Request("http://localhost/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accuracy: 4 }),
      }),
      { params: Promise.resolve({ id: taskIds[0] }) },
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Task was cancelled");
    expect(mockResumeHook.mock.calls.length).toBe(resumeCalls);
  });

  test("a workflow cancel error does not stop the cancellation", async () => {
    const { runId } = await seedRun({ status: "pending" });
    mockGetRun.mockImplementationOnce(() => {
      throw new Error("workflow run not found");
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect((await loadRun(runId)).run.status).toBe("cancelled");
  });

  test("the run is cancelled before the workflow service is asked", async () => {
    const { runId } = await seedRun({ status: "running" });
    let statusWhenAsked: string | undefined;
    mockWorkflowCancel.mockImplementationOnce(async () => {
      statusWhenAsked = (await loadRun(runId)).run.status;
    });

    expect((await cancel(runId)).status).toBe(200);
    expect(statusWhenAsked).toBe("cancelled");
  });

  for (const status of ["completed", "failed", "cancelled"] as const) {
    test(`409 for a ${status} run, which stays unchanged`, async () => {
      const { runId } = await seedRun({
        status,
        steps: [{ nodeId: "fetch", status: "running" }],
      });

      const res = await cancel(runId);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "Run is not cancellable" });

      const { run, step } = await loadRun(runId);
      expect(run.status).toBe(status);
      expect(run.completedAt).toBeNull();
      expect(step("fetch").status).toBe("running");
    });
  }

  test("cancelling an eval-run item saves its eval run's status", async () => {
    const evalRunId = await seedEvalRun(2);
    await seedRun({ status: "completed", evalRunId });
    const { runId } = await seedRun({ status: "awaiting_review", evalRunId });

    expect((await cancel(runId)).status).toBe(200);

    const [saved] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
    expect(saved).toMatchObject({
      status: "failed",
      completedItems: 1,
      failedItems: 1,
    });
    expect(saved.completedAt).toBeInstanceOf(Date);
  });

  test("404 for a run of another pipeline", async () => {
    const { runId } = await seedRun({ status: "running" });
    const otherPipelineId = crypto.randomUUID();
    await testDb.insert(pipelines).values({
      id: otherPipelineId,
      name: `other-${otherPipelineId.slice(0, 8)}`,
      slug: `other-${otherPipelineId.slice(0, 8)}`,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    });

    const res = await cancel(runId, otherPipelineId);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Run not found" });
    expect((await loadRun(runId)).run.status).toBe("running");
  });
});

describe("POST /api/pipelines/:id/eval-runs/:evalRunId/cancel", () => {
  function cancelAll(evalRunId: string, id = pipelineId) {
    return cancelEvalRun(new Request("http://localhost", { method: "POST" }), {
      params: Promise.resolve({ id, evalRunId }),
    });
  }

  const statusesOf = async (evalRunId: string) => {
    const runs = await testDb
      .select({ status: pipelineRuns.status })
      .from(pipelineRuns)
      .where(eq(pipelineRuns.evalRunId, evalRunId));
    return runs.map(({ status }) => status);
  };

  test("cancels the runs that haven't finished, with their steps and tasks", async () => {
    const evalRunId = await seedEvalRun(4);
    const done = await seedRun({
      status: "completed",
      steps: [{ nodeId: "review", status: "completed" }],
      tasks: [{ nodeId: "review", status: "completed" }],
      evalRunId,
    });
    const queued = await seedRun({ status: "pending", evalRunId });
    const running = await seedRun({
      status: "running",
      steps: [{ nodeId: "judge", status: "running" }],
      evalRunId,
    });
    const waiting = await seedRun({
      status: "awaiting_review",
      steps: [{ nodeId: "review", status: "awaiting_review" }],
      tasks: [{ nodeId: "review", status: "pending" }],
      evalRunId,
    });
    const elsewhere = await seedRun({
      status: "running",
      steps: [{ nodeId: "judge", status: "running" }],
      evalRunId: await seedEvalRun(1),
    });

    const res = await cancelAll(evalRunId);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "cancelled", runs: 3 });
    for (const { runId } of [queued, running, waiting]) {
      const { run } = await loadRun(runId);
      expect(run.status).toBe("cancelled");
      expect(run.completedAt).toBeInstanceOf(Date);
    }
    expect((await loadRun(running.runId)).step("judge").status).toBe("failed");
    expect((await loadRun(waiting.runId)).step("review").status).toBe("failed");
    expect((await loadRun(waiting.runId)).task(waiting.taskIds[0]).status).toBe("cancelled");

    const finished = await loadRun(done.runId);
    expect(finished.run.status).toBe("completed");
    expect(finished.step("review").status).toBe("completed");
    expect(finished.task(done.taskIds[0]).status).toBe("completed");
    const other = await loadRun(elsewhere.runId);
    expect(other.run.status).toBe("running");
    expect(other.step("judge").status).toBe("running");

    const [saved] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
    expect(saved).toMatchObject({ status: "failed", completedItems: 1, failedItems: 3 });
    expect(saved.completedAt).toBeInstanceOf(Date);
  });

  test("stops the workflows ten at a time, once every run is cancelled", async () => {
    const RUNS = 25;
    const evalRunId = await seedEvalRun(RUNS);
    for (let i = 0; i < RUNS; i++) await seedRun({ status: "running", evalRunId });

    let atOnce = 0;
    let most = 0;
    const statusesWhenAsked = new Set<string>();
    mockWorkflowCancel.mockClear();
    mockWorkflowCancel.mockImplementation(async () => {
      most = Math.max(most, ++atOnce);
      for (const status of await statusesOf(evalRunId)) statusesWhenAsked.add(status);
      atOnce--;
      // One that can't be stopped doesn't keep the others going.
      if (mockWorkflowCancel.mock.calls.length === 1) throw new Error("no such run");
    });
    try {
      expect((await cancelAll(evalRunId)).status).toBe(200);
    } finally {
      mockWorkflowCancel.mockImplementation(() => Promise.resolve());
    }

    expect(mockWorkflowCancel).toHaveBeenCalledTimes(RUNS);
    expect(most).toBe(10);
    expect([...statusesWhenAsked]).toEqual(["cancelled"]);
  });

  test("409 when every run has finished, and nothing changes", async () => {
    const evalRunId = await seedEvalRun(2);
    await seedRun({ status: "completed", evalRunId });
    await seedRun({ status: "failed", evalRunId });

    const res = await cancelAll(evalRunId);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Every run of this eval run has finished" });
    expect((await statusesOf(evalRunId)).sort()).toEqual(["completed", "failed"]);
  });

  test("404 for an eval run of another pipeline", async () => {
    const evalRunId = await seedEvalRun(1);
    await seedRun({ status: "running", evalRunId });
    const otherPipelineId = crypto.randomUUID();
    await testDb.insert(pipelines).values({
      id: otherPipelineId,
      name: "other",
      slug: otherPipelineId,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    });

    const res = await cancelAll(evalRunId, otherPipelineId);

    expect(res.status).toBe(404);
    expect(await statusesOf(evalRunId)).toEqual(["running"]);
  });

  test("403 for a guest", async () => {
    const evalRunId = await seedEvalRun(1);
    await seedRun({ status: "running", evalRunId });
    setActiveHeaders((await createGuestInOrg(ctx.organizationId)).headers);
    try {
      expect((await cancelAll(evalRunId)).status).toBe(403);
    } finally {
      setActiveHeaders(ctx.headers);
    }
    expect(await statusesOf(evalRunId)).toEqual(["running"]);
  });
});
