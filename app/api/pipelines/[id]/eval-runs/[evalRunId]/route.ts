import { NextResponse } from "next/server";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { parsePagination } from "@/lib/api/pagination";
import { refreshEvalRunStatus } from "@/lib/pipeline/refresh-eval-run-status";

type RouteParams = { params: Promise<{ id: string; evalRunId: string }> };

export async function GET(request: Request, { params }: RouteParams) {
  const { id, evalRunId } = await params;
  const result = await requirePipeline(id);
  if ("error" in result) return result.error;

  const evalRun = await db.query.evalRuns.findFirst({
    where: and(eq(evalRuns.id, evalRunId), eq(evalRuns.pipelineId, id)),
    columns: { id: true },
  });

  if (!evalRun) {
    return NextResponse.json({ error: "Eval run not found" }, { status: 404 });
  }

  // Status and counters are saved as runs finish; refreshing here as well
  // self-heals anything that slipped past those updates.
  const refreshed = await refreshEvalRunStatus(evalRunId);
  if (!refreshed) {
    return NextResponse.json({ error: "Eval run not found" }, { status: 404 });
  }

  // Paginated query for the response — full columns, limited rows
  const { limit, offset } = parsePagination(new URL(request.url));

  const runs = await db
    .select({
      id: pipelineRuns.id,
      status: pipelineRuns.status,
      triggerPayload: pipelineRuns.triggerPayload,
      startedAt: pipelineRuns.startedAt,
      completedAt: pipelineRuns.completedAt,
      createdAt: pipelineRuns.createdAt,
    })
    .from(pipelineRuns)
    .where(eq(pipelineRuns.evalRunId, evalRunId))
    .orderBy(desc(pipelineRuns.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({ ...refreshed, runs });
}
