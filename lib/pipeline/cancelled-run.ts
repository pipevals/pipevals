import { eq } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/lib/db";
import { pipelineRuns } from "@/lib/db/pipeline-schema";

export const RUN_CANCELLED = "The run was cancelled";

/**
 * Ends the workflow of a cancelled run before its next step. Cancelling asks
 * the workflow service to stop the workflow too, but that can fail, and a
 * workflow that has only just been started isn't known by its id yet.
 */
export async function endIfCancelled(runId: string) {
  const [run] = await db
    .select({ status: pipelineRuns.status })
    .from(pipelineRuns)
    .where(eq(pipelineRuns.id, runId));
  if (run?.status === "cancelled") throw new FatalError(RUN_CANCELLED);
}
