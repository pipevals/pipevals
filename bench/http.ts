// Layer 3: pipevals over HTTP, as a user sees it. Needs a production build
// serving on BENCH_URL (default http://localhost:3000) with the local
// Workflow world, against the same local database:
//
//   bun run build && bun run start
//   bun bench/http.ts
//
// It times single runs end to end, eval runs from the POST to their last
// item, and the read endpoints on a pipeline with realistic step outputs.

import { cleanup, db, demoOwner } from "./lib/local-db";
import { chain } from "./lib/graphs";
import { fmtBytes, fmtMs, measure, now, table } from "./lib/measure";
import type { GraphSnapshot } from "@pipevals/workflow-walker";

const {
  datasetItems,
  datasets,
  evalRuns,
  pipelines,
  pipelineRuns,
  stepResults,
} = await import("@/lib/db/pipeline-schema");
const fixtures = await import("@/lib/lab/fixtures");
const { eq } = await import("drizzle-orm");

const BASE = process.env.BENCH_URL ?? "http://localhost:3000";
const owner = await demoOwner();
await cleanup(owner.organizationId);

let cookie = "";
async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(cookie ? { cookie } : {}),
    },
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const pair = c.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    cookie = [
      ...cookie.split("; ").filter((p) => p && !p.startsWith(`${name}=`)),
      pair,
    ].join("; ");
  }
  const text = await res.text();
  if (!res.ok)
    throw new Error(`${init.method ?? "GET"} ${path} → ${res.status}: ${text}`);
  return { body: text ? JSON.parse(text) : null, bytes: text.length };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 600_000,
): Promise<T> {
  const start = now();
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (now() - start > timeoutMs) throw new Error("timed out");
    await sleep(25);
  }
}

const TERMINAL = ["completed", "failed", "cancelled"];

/** Creates a pipeline whose trigger feeds the graph's root nodes. */
async function createPipeline(name: string, graph: GraphSnapshot) {
  const { body } = await api("/api/pipelines", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const pipelineId: string = body.id ?? body.pipeline?.id;
  // Our own slug, so cleanup() finds it.
  await db
    .update(pipelines)
    .set({ slug: `bench-${pipelineId.slice(0, 8)}` })
    .where(eq(pipelines.id, pipelineId));

  const ids = new Map(graph.nodes.map((n) => [n.id, crypto.randomUUID()]));
  const triggerId = crypto.randomUUID();
  const targets = new Set(graph.edges.map((e) => e.targetNodeId));
  const nodes = [
    {
      id: triggerId,
      type: "trigger",
      position: { x: 0, y: 0 },
      data: { label: "Trigger", slug: "trigger", config: {} },
    },
    ...graph.nodes.map((n, i) => ({
      id: ids.get(n.id)!,
      type: n.type,
      position: { x: 0, y: (i + 1) * 120 },
      data: { label: n.id, slug: n.slug, config: n.config },
    })),
  ];
  const edges = [
    ...graph.nodes
      .filter((n) => !targets.has(n.id))
      .map((n) => ({ source: triggerId, target: ids.get(n.id)! })),
    ...graph.edges.map((e) => ({
      source: ids.get(e.sourceNodeId)!,
      target: ids.get(e.targetNodeId)!,
    })),
  ].map((e) => ({
    id: crypto.randomUUID(),
    ...e,
    sourceHandle: null,
    targetHandle: null,
  }));
  await api(`/api/pipelines/${pipelineId}`, {
    method: "PUT",
    body: JSON.stringify({ nodes, edges, triggerSchema: { value: 0 } }),
  });
  return pipelineId;
}

async function runOnce(pipelineId: string) {
  const { body } = await api(`/api/pipelines/${pipelineId}/runs`, {
    method: "POST",
    body: JSON.stringify({ value: 1 }),
  });
  const run = await waitFor(
    async () =>
      (await api(`/api/pipelines/${pipelineId}/runs/${body.runId}`)).body,
    (r) => TERMINAL.includes(r.status),
  );
  if (run.status !== "completed") throw new Error(`run ${run.status}`);
}

async function createDataset(items: number) {
  const [dataset] = await db
    .insert(datasets)
    .values({
      name: `bench-${items}-${Date.now()}`,
      schema: { value: "number" },
      organizationId: owner.organizationId,
      createdBy: owner.userId,
    })
    .returning();
  await db.insert(datasetItems).values(
    Array.from({ length: items }, (_, index) => ({
      datasetId: dataset.id,
      data: { value: index },
      index,
    })),
  );
  return dataset.id;
}

// --- sign in ---
// Production builds turn email sign-in off, so the benchmark opens a session
// for the local demo user itself and signs the cookie the way Better Auth
// does: the token, a dot, and a base64 HMAC-SHA256 of it.

const { session } = await import("@/lib/db/auth-schema");
const token = crypto.randomUUID().replaceAll("-", "");
const sessionId = crypto.randomUUID();
await db.insert(session).values({
  id: sessionId,
  token,
  userId: owner.userId,
  activeOrganizationId: owner.organizationId,
  expiresAt: new Date(Date.now() + 3_600_000),
  updatedAt: new Date(),
});
const key = await crypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(process.env.BETTER_AUTH_SECRET),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"],
);
const signature = btoa(
  String.fromCharCode(
    ...new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token)),
    ),
  ),
);
cookie = `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;

try {
  // --- single runs ---
  const single = [];
  for (const n of [1, 5, 20]) {
    const pipelineId = await createPipeline(`Bench chain ${n}`, chain(n));
    const s = await measure(() => runOnce(pipelineId), {
      warmup: 2,
      iterations: 10,
    });
    single.push({
      nodes: n,
      "median run": fmtMs(s.median),
      "p95 run": fmtMs(s.p95),
      "per node": fmtMs(s.median / n),
    });
  }
  table("One run end to end, local Workflow world", single);

  // --- eval runs ---
  const evals = [];
  const evalPipeline = await createPipeline("Bench eval", chain(3));
  for (const items of [10, 100, 500, 1000]) {
    const datasetId = await createDataset(items);
    const start = now();
    const { body } = await api(`/api/pipelines/${evalPipeline}/eval-runs`, {
      method: "POST",
      body: JSON.stringify({ datasetId }),
    });
    const posted = now() - start;
    const finished = await waitFor(
      async () =>
        (
          await api(
            `/api/pipelines/${evalPipeline}/eval-runs/${body.evalRunId}?limit=1`,
          )
        ).body,
      (e) => e.status === "completed" || e.status === "failed",
    );
    const total = now() - start;
    evals.push({
      items,
      "POST returned after": fmtMs(posted),
      "last item finished after": fmtMs(total),
      "items per second": (items / (total / 1000)).toFixed(1),
      status: `${finished.status} (${finished.completedItems}/${items})`,
    });
  }
  table("Eval runs of a 3-node chain, local Workflow world", evals);

  // --- read paths on realistic data ---
  const reads = await readPaths();
  table("Read endpoints, 1,000 ad-hoc runs + a 1,000-item eval run", reads);
} finally {
  await cleanup(owner.organizationId);
  await db.delete(session).where(eq(session.id, sessionId));
  process.exit(0);
}

/** Seeds runs shaped like a real generate → judge → capture pipeline. */
async function readPaths() {
  const [pipeline] = await db
    .insert(pipelines)
    .values({
      name: "Bench reads",
      slug: `bench-reads-${Date.now()}`,
      organizationId: owner.organizationId,
      createdBy: owner.userId,
    })
    .returning();
  const datasetId = await createDataset(1);
  const [evalRun] = await db
    .insert(evalRuns)
    .values({
      pipelineId: pipeline.id,
      datasetId,
      totalItems: 1000,
      status: "completed",
      completedItems: 1000,
      startedAt: new Date(),
      completedAt: new Date(),
    })
    .returning();

  const node = (id: string, type: string, label: string) => ({
    id,
    type,
    label,
    slug: id,
    config: {},
    positionX: 0,
    positionY: 0,
  });
  const graphSnapshot = {
    nodes: [
      node("generate", "ai_sdk", "Generate"),
      node("judge", "ai_sdk", "Judge"),
      node("capture", "metric_capture", "Capture metrics"),
    ],
    edges: [
      { id: "e1", sourceNodeId: "generate", targetNodeId: "judge" },
      { id: "e2", sourceNodeId: "judge", targetNodeId: "capture" },
    ].map((e) => ({
      ...e,
      sourceHandle: null,
      targetHandle: null,
      label: null,
    })),
  };

  for (const evalRunId of [null, evalRun.id]) {
    for (let batch = 0; batch < 10; batch++) {
      const created = new Date(Date.now() - (10 - batch) * 3_600_000);
      const runs = await db
        .insert(pipelineRuns)
        .values(
          Array.from({ length: 100 }, () => ({
            pipelineId: pipeline.id,
            status: "completed" as const,
            triggerPayload: fixtures.triggerPayload,
            graphSnapshot,
            evalRunId,
            startedAt: created,
            completedAt: new Date(created.getTime() + 2900),
            createdAt: created,
          })),
        )
        .returning({ id: pipelineRuns.id });
      await db.insert(stepResults).values(
        runs.flatMap(({ id }) => [
          {
            runId: id,
            nodeId: "generate",
            status: "completed" as const,
            input: { steps: {}, trigger: fixtures.triggerPayload },
            output: fixtures.generateOutput,
            durationMs: 1693,
          },
          {
            runId: id,
            nodeId: "judge",
            status: "completed" as const,
            input: fixtures.judgeInput,
            output: fixtures.judgeOutput,
            durationMs: 1116,
          },
          {
            runId: id,
            nodeId: "capture",
            status: "completed" as const,
            input: { steps: { judge: fixtures.judgeOutput } },
            output: fixtures.metricCaptureOutput,
            durationMs: 3,
          },
        ]),
      );
    }
  }

  const base = `/api/pipelines/${pipeline.id}`;
  const endpoints = [
    [
      "Metrics page runs (scope=all, latest 200)",
      `${base}/runs/metrics?scope=all`,
    ],
    ["Runs list (latest 200)", `${base}/runs`],
    ["Eval run detail (latest 200 items)", `${base}/eval-runs/${evalRun.id}`],
    [
      "Eval run metrics (all 1,000 items)",
      `${base}/eval-runs/${evalRun.id}/metrics`,
    ],
    ["Eval runs list", `${base}/eval-runs`],
  ] as const;

  const rows = [];
  for (const [name, path] of endpoints) {
    let bytes = 0;
    const s = await measure(
      async () => {
        bytes = (await api(path)).bytes;
      },
      { warmup: 3, iterations: 20 },
    );
    rows.push({
      endpoint: name,
      median: fmtMs(s.median),
      p95: fmtMs(s.p95),
      response: fmtBytes(bytes),
    });
  }
  return rows;
}
