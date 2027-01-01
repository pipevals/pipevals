import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { pipelineRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { cancelRuns } from "@/lib/pipeline/cancel-runs";

type RouteParams = { params: Promise<{ id: string; runId: string }> };

export async function POST(_request: Request, { params }: RouteParams) {
  const { id, runId } = await params;
  const result = await requirePipeline(id, { write: true });
  if ("error" in result) return result.error;

  const run = await db.query.pipelineRuns.findFirst({
    where: and(eq(pipelineRuns.id, runId), eq(pipelineRuns.pipelineId, id)),
    columns: { id: true },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if ((await cancelRuns(eq(pipelineRuns.id, runId))) === 0) {
    return NextResponse.json({ error: "Run is not cancellable" }, { status: 409 });
  }

  return NextResponse.json({ status: "cancelled" });
}
