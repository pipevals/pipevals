import { and, eq, inArray, type SQL } from "drizzle-orm";
import { getRun } from "workflow/api";
import { db } from "@/lib/db";
import { pipelineRuns, runStatusEnum, stepResults, tasks } from "@/lib/db/pipeline-schema";
import { isCancellableRunStatus } from "@/lib/stores/run-viewer";
import { refreshEvalRunStatus } from "./refresh-eval-run-status";

const CANCELLABLE_STATUSES = runStatusEnum.filter(isCancellableRunStatus);
const STOPS_IN_FLIGHT = 10;

/**
 * Cancels the runs in `where` that haven't finished, and returns how many that
 * were. Their in-flight and awaiting steps are marked failed, and their
 * unreviewed tasks cancelled, so nobody can submit them any more. The status
 * of an eval run they belong to follows.
 *
 * All of this is stored before the workflow service is asked to stop the
 * workflows: from then on each of them ends before its next step (see
 * `endIfCancelled`), whatever the service answers.
 */
export async function cancelRuns(where: SQL): Promise<number> {
  const now = new Date();

  const cancelled = await db.transaction(async (tx) => {
    // The status guard keeps a run that finished in the meantime as it is.
    const runs = await tx
      .update(pipelineRuns)
      .set({ status: "cancelled", completedAt: now })
      .where(and(where, inArray(pipelineRuns.status, CANCELLABLE_STATUSES)))
      .returning({
        id: pipelineRuns.id,
        evalRunId: pipelineRuns.evalRunId,
        workflowRunId: pipelineRuns.workflowRunId,
      });
    if (runs.length === 0) return runs;

    const ids = runs.map(({ id }) => id);
    await tx
      .update(stepResults)
      .set({ status: "failed", completedAt: now })
      .where(
        and(
          inArray(stepResults.runId, ids),
          inArray(stepResults.status, ["running", "awaiting_review"]),
        ),
      );
    await tx
      .update(tasks)
      .set({ status: "cancelled" })
      .where(and(inArray(tasks.runId, ids), eq(tasks.status, "pending")));
    return runs;
  });

  const evalRunIds = new Set(cancelled.flatMap(({ evalRunId }) => evalRunId ?? []));
  for (const evalRunId of evalRunIds) await refreshEvalRunStatus(evalRunId);

  const workflows = cancelled.flatMap(({ workflowRunId }) => workflowRunId ?? []);
  for (let i = 0; i < workflows.length; i += STOPS_IN_FLIGHT) {
    await Promise.all(workflows.slice(i, i + STOPS_IN_FLIGHT).map(stopWorkflow));
  }
  return cancelled.length;
}

async function stopWorkflow(workflowRunId: string) {
  try {
    await getRun(workflowRunId).cancel();
  } catch {
    // It may have finished, or the service can't be reached.
  }
}
