import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { evalRunColumns, evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import { deriveEvalRunStatus } from "./eval-run-status";

type EvalRunRow = Omit<typeof evalRuns.$inferSelect, "graphSnapshot">;

/**
 * Derives an eval run's status and counters from all of its pipeline runs
 * and saves them. Call it whenever one of its runs reaches a terminal status.
 * Returns the saved row, or null when the eval run does not exist.
 *
 * The eval run row is locked first, so concurrent refreshes (several items
 * finishing at once) apply one after another and the last one sees every
 * run that had finished before it started.
 */
export async function refreshEvalRunStatus(evalRunId: string): Promise<EvalRunRow | null> {
  return db.transaction(async (tx) => {
    const [evalRun] = await tx
      .select(evalRunColumns)
      .from(evalRuns)
      .where(eq(evalRuns.id, evalRunId))
      .for("update");
    if (!evalRun) return null;

    const runs = await tx
      .select({ status: pipelineRuns.status })
      .from(pipelineRuns)
      .where(eq(pipelineRuns.evalRunId, evalRunId));
    const derived = deriveEvalRunStatus(runs);

    // Once started, an eval run whose runs are all still queued is running.
    const status = derived.status === "pending" && evalRun.startedAt ? "running" : derived.status;
    const finished = status === "completed" || status === "failed";
    const completedAt = finished ? (evalRun.completedAt ?? new Date()) : null;

    if (
      status === evalRun.status &&
      derived.completedItems === evalRun.completedItems &&
      derived.failedItems === evalRun.failedItems &&
      completedAt === evalRun.completedAt
    ) {
      return evalRun;
    }

    const [saved] = await tx
      .update(evalRuns)
      .set({
        status,
        completedItems: derived.completedItems,
        failedItems: derived.failedItems,
        completedAt,
      })
      .where(eq(evalRuns.id, evalRunId))
      .returning(evalRunColumns);
    return saved;
  });
}
