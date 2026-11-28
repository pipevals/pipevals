// Layer 2: what finishing an eval run's items costs. Each item's terminal
// status update refreshes the eval run: it locks the eval run's row and reads
// the status of every item. This finishes N items with 10 in flight, as a
// busy eval run would, and times each update.
//
//   bun bench/eval-refresh.ts

import { cleanup, db, demoOwner } from "./lib/local-db";
import { chain } from "./lib/graphs";
import { fmtMs, now, pool, stats, table } from "./lib/measure";

const { persistenceAdapter } =
  await import("@/lib/pipeline/persistence-adapter");
const { datasets, evalRuns, pipelines, pipelineRuns } =
  await import("@/lib/db/pipeline-schema");

const owner = await demoOwner();
await cleanup(owner.organizationId);

const [pipeline] = await db
  .insert(pipelines)
  .values({
    name: "Bench eval refresh",
    slug: `bench-eval-refresh-${Date.now()}`,
    organizationId: owner.organizationId,
    createdBy: owner.userId,
  })
  .returning();
const [dataset] = await db
  .insert(datasets)
  .values({
    name: `bench-dataset-${Date.now()}`,
    schema: { value: "number" },
    organizationId: owner.organizationId,
    createdBy: owner.userId,
  })
  .returning();

const graph = chain(3);

try {
  const rows = [];
  for (const items of [100, 500, 1000, 2000]) {
    const [evalRun] = await db
      .insert(evalRuns)
      .values({
        pipelineId: pipeline.id,
        datasetId: dataset.id,
        totalItems: items,
        status: "running",
        startedAt: new Date(),
      })
      .returning();
    const runs = await db
      .insert(pipelineRuns)
      .values(
        Array.from({ length: items }, () => ({
          pipelineId: pipeline.id,
          status: "running" as const,
          triggerPayload: { value: 1 },
          graphSnapshot: graph,
          evalRunId: evalRun.id,
        })),
      )
      .returning({ id: pipelineRuns.id });

    const samples: number[] = [];
    const start = now();
    await pool(runs, 10, async ({ id }) => {
      const t = now();
      await persistenceAdapter.updateRunStatus(id, "completed");
      samples.push(now() - t);
    });
    const total = now() - start;
    const s = stats(samples);
    rows.push({
      items,
      "all items finished in": fmtMs(total),
      "median update": fmtMs(s.median),
      "p95 update": fmtMs(s.p95),
      "max update": fmtMs(s.max),
    });
  }
  table("Finishing eval-run items, 10 at a time, local Postgres", rows);
} finally {
  await cleanup(owner.organizationId);
  process.exit(0);
}
