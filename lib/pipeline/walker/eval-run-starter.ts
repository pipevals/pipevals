import { startNextItems } from "../eval-run-items";
import { refreshEvalRunStatus } from "../refresh-eval-run-status";

// Database work stays in modules the steps call, so the workflow bundle,
// which can't load the Postgres driver, drops it with the step bodies.

/**
 * Starts an eval run's item workflows after the trigger request has returned,
 * so the request no longer waits on every item. Each pass claims its own
 * items, so the event log holds counts rather than ids.
 */
export async function startEvalRunWorkflow(evalRunId: string) {
  "use workflow";
  while ((await startQueuedItems(evalRunId)) > 0) {
    // Each pass takes the next items still queued; an empty pass ends it.
  }
  await refreshEvalRun(evalRunId);
}

export async function startQueuedItems(evalRunId: string): Promise<number> {
  "use step";
  return startNextItems(evalRunId);
}

export async function refreshEvalRun(evalRunId: string) {
  "use step";
  await refreshEvalRunStatus(evalRunId);
}
