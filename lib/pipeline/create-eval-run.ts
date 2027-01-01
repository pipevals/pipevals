import { count, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { datasetItems, evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import type { GraphSnapshot } from "./build-graph-snapshot";

/**
 * Stores an eval run with one queued run for each item of the dataset: all of
 * it or nothing. The database copies the items itself, so their number and
 * size are bounded neither by one statement's parameters nor by the app's
 * memory. Returns the eval run's id, or null when the dataset has no items.
 */
export async function createEvalRun({
  pipelineId,
  datasetId,
  graphSnapshot,
}: {
  pipelineId: string;
  datasetId: string;
  graphSnapshot: GraphSnapshot;
}): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [{ totalItems }] = await tx
      .select({ totalItems: count() })
      .from(datasetItems)
      .where(eq(datasetItems.datasetId, datasetId));
    if (totalItems === 0) return null;

    const [evalRun] = await tx
      .insert(evalRuns)
      .values({
        pipelineId,
        datasetId,
        graphSnapshot,
        totalItems,
        status: "running",
        startedAt: new Date(),
      })
      .returning({ id: evalRuns.id });

    // An item added since the count stays out, so the two agree.
    await tx.execute(sql`
      insert into ${pipelineRuns} (id, pipeline_id, status, trigger_payload, eval_run_id)
      select gen_random_uuid()::text, ${pipelineId}, 'pending', ${datasetItems.data}, ${evalRun.id}
      from ${datasetItems}
      where ${datasetItems.datasetId} = ${datasetId}
      order by ${datasetItems.index}
      limit ${totalItems}
    `);
    return evalRun.id;
  });
}
