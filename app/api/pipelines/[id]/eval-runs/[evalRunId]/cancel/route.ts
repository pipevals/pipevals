import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { cancelRuns } from "@/lib/pipeline/cancel-runs";

type RouteParams = { params: Promise<{ id: string; evalRunId: string }> };

export async function POST(_request: Request, { params }: RouteParams) {
  const { id, evalRunId } = await params;
  const result = await requirePipeline(id, { write: true });
  if ("error" in result) return result.error;

  const evalRun = await db.query.evalRuns.findFirst({
    where: and(eq(evalRuns.id, evalRunId), eq(evalRuns.pipelineId, id)),
    columns: { id: true },
  });

  if (!evalRun) {
    return NextResponse.json({ error: "Eval run not found" }, { status: 404 });
  }

  const runs = await cancelRuns(eq(pipelineRuns.evalRunId, evalRunId));
  if (runs === 0) {
    return NextResponse.json({ error: "Every run of this eval run has finished" }, { status: 409 });
  }

  return NextResponse.json({ status: "cancelled", runs });
}
