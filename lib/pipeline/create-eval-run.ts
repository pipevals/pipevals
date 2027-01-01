import { NextResponse } from "next/server";
import { count, eq, sql } from "drizzle-orm";
import { takeRuns } from "@/lib/api/run-allowance";
import { db } from "@/lib/db";
import { datasetItems, evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import type { GraphSnapshot } from "./build-graph-snapshot";

/**
 * Stores an eval run with one queued run for each item of the dataset: all of
 * it or nothing. The database copies the items itself, so no dataset has to fit
 * into the app's memory or into one statement's parameters. Returns the eval
 * run's id, or the answer to send when the dataset has no items or more than
 * the organization can run today.
 */
export async function createEvalRun({
  pipelineId,
  organizationId,
  datasetId,
  graphSnapshot,
}: {
  pipelineId: string;
  organizationId: string;
  datasetId: string;
  graphSnapshot: GraphSnapshot;
}): Promise<{ evalRunId: string } | { error: NextResponse }> {
  return db.transaction(async (tx) => {
    const [{ totalItems }] = await tx
      .select({ totalItems: count() })
      .from(datasetItems)
      .where(eq(datasetItems.datasetId, datasetId));
    if (totalItems === 0) {
      return { error: NextResponse.json({ error: "Dataset has no items" }, { status: 400 }) };
    }
    const refused = await takeRuns(tx, organizationId, totalItems);
    if (refused) return refused;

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
    return { evalRunId: evalRun.id };
  });
}
