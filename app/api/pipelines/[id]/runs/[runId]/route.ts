import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { pipelineRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { runGraph } from "@/lib/pipeline/run-graph";
import { normalizeTriggerSchema } from "@/lib/pipeline/utils/trigger-schema";

type RouteParams = { params: Promise<{ id: string; runId: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  const { id, runId } = await params;
  const result = await requirePipeline(id);
  if ("error" in result) return result.error;

  const run = await db.query.pipelineRuns.findFirst({
    where: and(eq(pipelineRuns.id, runId), eq(pipelineRuns.pipelineId, id)),
    with: {
      stepResults: true,
      pipeline: { columns: { triggerSchema: true, slug: true } },
      evalRun: { columns: { graphSnapshot: true } },
    },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const { pipeline, evalRun, ...runData } = run;

  return NextResponse.json({
    ...runData,
    graphSnapshot: runGraph(run, evalRun),
    pipelineSlug: pipeline?.slug ?? null,
    triggerSchema: normalizeTriggerSchema(pipeline?.triggerSchema),
  });
}
