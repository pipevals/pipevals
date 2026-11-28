import { start } from "workflow/api";
import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { pipelineRuns } from "@/lib/db/pipeline-schema";
import { runPipelineWorkflow } from "./walker/workflow";

export const ITEMS_PER_PASS = 50;
const STARTS_IN_FLIGHT = 10;

/**
 * Starts the workflows of an eval run's next queued items: runs still
 * `pending` with no workflow, oldest first. Returns how many it took.
 */
export async function startNextItems(evalRunId: string): Promise<number> {
  const queued = await db
    .select({ id: pipelineRuns.id })
    .from(pipelineRuns)
    .where(
      and(
        eq(pipelineRuns.evalRunId, evalRunId),
        eq(pipelineRuns.status, "pending"),
        isNull(pipelineRuns.workflowRunId),
      ),
    )
    .orderBy(asc(pipelineRuns.createdAt), asc(pipelineRuns.id))
    .limit(ITEMS_PER_PASS);

  for (let i = 0; i < queued.length; i += STARTS_IN_FLIGHT) {
    await startGroup(queued.slice(i, i + STARTS_IN_FLIGHT).map(({ id }) => id));
  }
  return queued.length;
}

/** Fails runs that never started, like a single run whose start fails. */
export async function failUnstartedItems(evalRunId: string) {
  await failRuns(eq(pipelineRuns.evalRunId, evalRunId));
}

/**
 * Starts a group of runs and records their workflow ids in one update. The
 * running items share the database pool, so one write per group instead of
 * one per run keeps the passes from queueing behind them.
 */
async function startGroup(runIds: string[]) {
  const results = await Promise.allSettled(
    runIds.map((id) => start(runPipelineWorkflow, [id])),
  );
  const started: SQL[] = [];
  const failed: string[] = [];
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      started.push(sql`(${runIds[i]}, ${result.value.runId})`);
    } else {
      failed.push(runIds[i]);
    }
  });
  if (started.length > 0) {
    await db.execute(sql`
      update ${pipelineRuns}
      set workflow_run_id = started.workflow_run_id
      from (values ${sql.join(started, sql`, `)}) as started(id, workflow_run_id)
      where ${pipelineRuns.id} = started.id
    `);
  }
  if (failed.length > 0) await failRuns(inArray(pipelineRuns.id, failed));
}

async function failRuns(where: SQL) {
  await db
    .update(pipelineRuns)
    .set({ status: "failed", completedAt: new Date() })
    .where(and(where, eq(pipelineRuns.status, "pending")));
}
