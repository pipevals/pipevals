import { db } from "@/lib/db";
import { stepResults } from "@/lib/db/pipeline-schema";

/**
 * Marks a human_review step as awaiting review. The other step-state
 * transitions go through `persistenceAdapter` in `../persistence-adapter.ts`.
 */
export async function recordStepAwaitingReview(
  runId: string,
  nodeId: string,
  input: Record<string, unknown>,
) {
  await db
    .insert(stepResults)
    .values({
      runId,
      nodeId,
      status: "awaiting_review",
      input,
      startedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [stepResults.runId, stepResults.nodeId],
      set: {
        status: "awaiting_review",
        input,
      },
    });
}
