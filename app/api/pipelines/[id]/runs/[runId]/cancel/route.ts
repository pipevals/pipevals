import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getRun } from "workflow/api";
import { db } from "@/lib/db";
import {
  pipelineRuns,
  runStatusEnum,
  stepResults,
  tasks,
} from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { refreshEvalRunStatus } from "@/lib/pipeline/refresh-eval-run-status";
import { isCancellableRunStatus } from "@/lib/stores/run-viewer";

type RouteParams = { params: Promise<{ id: string; runId: string }> };

const CANCELLABLE_STATUSES = runStatusEnum.filter(isCancellableRunStatus);

export async function POST(_request: Request, { params }: RouteParams) {
  const { id, runId } = await params;
  const result = await requirePipeline(id, { write: true });
  if ("error" in result) return result.error;

  const run = await db.query.pipelineRuns.findFirst({
    where: and(eq(pipelineRuns.id, runId), eq(pipelineRuns.pipelineId, id)),
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!isCancellableRunStatus(run.status)) return notCancellable();

  // Cancel the underlying workflow run
  if (run.workflowRunId) {
    try {
      const workflowRun = getRun(run.workflowRunId);
      await workflowRun.cancel();
    } catch {
      // Workflow may already be finished or not found — proceed with DB update
    }
  }

  const now = new Date();

  // Mark the run cancelled, its in-flight and awaiting steps failed, and its
  // unreviewed tasks cancelled so they can no longer be submitted. The status
  // guard keeps a run that finished in the meantime from being overwritten.
  const cancelled = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(pipelineRuns)
      .set({ status: "cancelled", completedAt: now })
      .where(
        and(
          eq(pipelineRuns.id, runId),
          inArray(pipelineRuns.status, CANCELLABLE_STATUSES),
        ),
      )
      .returning({ id: pipelineRuns.id });
    if (!updated) return false;

    await tx
      .update(stepResults)
      .set({ status: "failed", completedAt: now })
      .where(
        and(
          eq(stepResults.runId, runId),
          inArray(stepResults.status, ["running", "awaiting_review"]),
        ),
      );
    await tx
      .update(tasks)
      .set({ status: "cancelled" })
      .where(and(eq(tasks.runId, runId), eq(tasks.status, "pending")));
    return true;
  });

  if (!cancelled) return notCancellable();

  if (run.evalRunId) await refreshEvalRunStatus(run.evalRunId);

  return NextResponse.json({ status: "cancelled" });
}

function notCancellable() {
  return NextResponse.json(
    { error: "Run is not cancellable" },
    { status: 409 },
  );
}
