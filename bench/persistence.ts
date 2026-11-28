// Layer 2: the walker with pipevals' real Postgres persistence, without the
// Workflow runtime. The difference from layer 1 is the database cost of a
// run: loading it, recording each step twice and updating its status.
//
//   bun bench/persistence.ts

import { createWalker, type GraphSnapshot } from "@pipevals/workflow-walker";
import { cleanup, db, demoOwner } from "./lib/local-db";
import { chain, fanOut } from "./lib/graphs";
import { fmtMs, measure, now, pool, table } from "./lib/measure";

const { persistenceAdapter } =
  await import("@/lib/pipeline/persistence-adapter");
const { transformHandler } = await import("@/lib/pipeline/steps/transform");
const { pipelines, pipelineRuns } = await import("@/lib/db/pipeline-schema");
type TransformConfig = import("@/lib/pipeline/types").TransformConfig;

const owner = await demoOwner();
await cleanup(owner.organizationId);

const orchestrate = createWalker({
  persistence: persistenceAdapter,
  steps: {
    transform: {
      handler: (config, input) =>
        transformHandler(config as unknown as TransformConfig, input),
    },
  },
});

const [pipeline] = await db
  .insert(pipelines)
  .values({
    name: "Bench persistence",
    slug: `bench-persistence-${Date.now()}`,
    organizationId: owner.organizationId,
    createdBy: owner.userId,
  })
  .returning();

async function newRun(graph: GraphSnapshot) {
  const [run] = await db
    .insert(pipelineRuns)
    .values({
      pipelineId: pipeline.id,
      status: "pending",
      triggerPayload: { value: 1 },
      graphSnapshot: graph,
    })
    .returning({ id: pipelineRuns.id });
  return run.id;
}

try {
  const single = [];
  for (const [name, graph] of [
    ["chain 1", chain(1)],
    ["chain 10", chain(10)],
    ["chain 50", chain(50)],
    ["fan-out 20", fanOut(20)],
  ] as const) {
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) ids.push(await newRun(graph));
    let next = 0;
    const s = await measure(() => orchestrate(ids[next++]), {
      warmup: 5,
      iterations: 20,
    });
    single.push({
      graph: name,
      nodes: graph.nodes.length,
      "median per run": fmtMs(s.median),
      "p95 per run": fmtMs(s.p95),
      "per node": fmtMs(s.median / graph.nodes.length),
    });
  }
  table("One run at a time, local Postgres", single);

  const concurrent = [];
  const graph = chain(5);
  for (const limit of [1, 5, 10, 25]) {
    const ids: string[] = [];
    for (let i = 0; i < 100; i++) ids.push(await newRun(graph));
    const start = now();
    await pool(ids, limit, (id) => orchestrate(id));
    const elapsed = now() - start;
    concurrent.push({
      "runs in flight": limit,
      runs: ids.length,
      total: fmtMs(elapsed),
      "runs per second": (ids.length / (elapsed / 1000)).toFixed(0),
    });
  }
  table(
    `100 runs of a 5-node chain (DB pool: ${process.env.DB_POOL_MAX ?? 10})`,
    concurrent,
  );
} finally {
  await cleanup(owner.organizationId);
  process.exit(0);
}
