import { NextResponse } from "next/server";
import { desc, eq, and, count } from "drizzle-orm";
import { db } from "@/lib/db";
import { datasets, evalRunColumns, evalRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { readJson } from "@/lib/api/body";
import { parsePagination, paginatedResponse } from "@/lib/api/pagination";
import { start } from "workflow/api";
import { startEvalRunWorkflow } from "@/lib/pipeline/walker/eval-run-starter";
import { createEvalRun } from "@/lib/pipeline/create-eval-run";
import { failUnstartedItems } from "@/lib/pipeline/eval-run-items";
import { buildGraphSnapshot } from "@/lib/pipeline/build-graph-snapshot";
import { normalizeTriggerSchema } from "@/lib/pipeline/utils/trigger-schema";
import { refreshEvalRunStatus } from "@/lib/pipeline/refresh-eval-run-status";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteParams) {
  const { id } = await params;
  // With an API key the org is the pipeline's own, so the dataset below must
  // belong to that org too.
  const result = await requirePipeline(id, {
    withGraph: true,
    write: true,
    apiKey: true,
  });
  if ("error" in result) return result.error;

  const json = await readJson(request);
  if ("error" in json) return json.error;
  const { body } = json;
  if (!body || typeof body.datasetId !== "string") {
    return NextResponse.json({ error: "datasetId is required" }, { status: 400 });
  }

  // Load dataset and verify org ownership
  const dataset = await db.query.datasets.findFirst({
    where: and(eq(datasets.id, body.datasetId), eq(datasets.organizationId, result.organizationId)),
  });

  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found" }, { status: 404 });
  }

  // Schema compatibility check: exact key match
  const pipelineKeys = Object.keys(normalizeTriggerSchema(result.pipeline.triggerSchema)).sort();
  const datasetKeys = Object.keys(dataset.schema).sort();

  if (
    pipelineKeys.length !== datasetKeys.length ||
    !pipelineKeys.every((k, i) => k === datasetKeys[i])
  ) {
    return NextResponse.json(
      {
        error: `Schema mismatch: pipeline expects keys [${pipelineKeys.join(", ")}] but dataset has [${datasetKeys.join(", ")}]`,
      },
      { status: 400 },
    );
  }

  const graphSnapshot = buildGraphSnapshot(result.pipeline.nodes, result.pipeline.edges);
  if (!graphSnapshot) {
    return NextResponse.json({ error: "Pipeline has no nodes to execute" }, { status: 400 });
  }

  const created = await createEvalRun({
    pipelineId: id,
    organizationId: result.organizationId,
    datasetId: dataset.id,
    graphSnapshot,
  });
  if ("error" in created) return created.error;
  const { evalRunId } = created;

  // The starter starts the items' workflows after this request returns, so
  // the request doesn't wait for them, however large the dataset is.
  try {
    await start(startEvalRunWorkflow, [evalRunId]);
  } catch {
    await failUnstartedItems(evalRunId);
    await refreshEvalRunStatus(evalRunId);
  }

  return NextResponse.json({ evalRunId }, { status: 202 });
}

export async function GET(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const result = await requirePipeline(id);
  if ("error" in result) return result.error;

  const { limit, offset } = parsePagination(new URL(request.url));

  const evalRunFilter = eq(evalRuns.pipelineId, id);

  const [rows, [{ totalCount }]] = await Promise.all([
    db
      .select(evalRunColumns)
      .from(evalRuns)
      .where(evalRunFilter)
      .orderBy(desc(evalRuns.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ totalCount: count() }).from(evalRuns).where(evalRunFilter),
  ]);

  return paginatedResponse(rows, totalCount);
}
