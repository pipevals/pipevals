import { NextResponse } from "next/server";
import { desc, eq, and, count } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  datasets,
  datasetItems,
  evalRuns,
  pipelineRuns,
} from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { parsePagination, paginatedResponse } from "@/lib/api/pagination";
import { start } from "workflow/api";
import { startEvalRunWorkflow } from "@/lib/pipeline/walker/eval-run-starter";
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

  const body = await request.json().catch(() => null);
  if (!body || typeof body.datasetId !== "string") {
    return NextResponse.json(
      { error: "datasetId is required" },
      { status: 400 },
    );
  }

  // Load dataset and verify org ownership
  const dataset = await db.query.datasets.findFirst({
    where: and(
      eq(datasets.id, body.datasetId),
      eq(datasets.organizationId, result.organizationId),
    ),
  });

  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found" }, { status: 404 });
  }

  // Load dataset items
  const items = await db
    .select()
    .from(datasetItems)
    .where(eq(datasetItems.datasetId, dataset.id));

  if (items.length === 0) {
    return NextResponse.json(
      { error: "Dataset has no items" },
      { status: 400 },
    );
  }

  // Schema compatibility check: exact key match
  const pipelineKeys = Object.keys(
    normalizeTriggerSchema(result.pipeline.triggerSchema),
  ).sort();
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

  // Build graph snapshot (shared across all runs)
  const graphSnapshot = buildGraphSnapshot(
    result.pipeline.nodes,
    result.pipeline.edges,
  );
  if (!graphSnapshot) {
    return NextResponse.json(
      { error: "Pipeline has no nodes to execute" },
      { status: 400 },
    );
  }

  // Create eval run
  const [evalRun] = await db
    .insert(evalRuns)
    .values({
      pipelineId: id,
      datasetId: dataset.id,
      totalItems: items.length,
    })
    .returning();

  // Create one pipeline run per item
  await db.insert(pipelineRuns).values(
    items.map((item) => ({
      pipelineId: id,
      status: "pending" as const,
      triggerPayload: item.data,
      graphSnapshot,
      evalRunId: evalRun.id,
    })),
  );

  // The starter starts the items' workflows after this request returns, so
  // the request no longer grows with the dataset. The status is saved before
  // the starter runs: once items are running, a refresh's transaction waits
  // for an idle pool connection and would hold the request until they finish.
  await db
    .update(evalRuns)
    .set({ startedAt: new Date() })
    .where(eq(evalRuns.id, evalRun.id));
  await refreshEvalRunStatus(evalRun.id);
  try {
    await start(startEvalRunWorkflow, [evalRun.id]);
  } catch {
    await failUnstartedItems(evalRun.id);
    await refreshEvalRunStatus(evalRun.id);
  }

  return NextResponse.json({ evalRunId: evalRun.id }, { status: 202 });
}

export async function GET(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const result = await requirePipeline(id);
  if ("error" in result) return result.error;

  const { limit, offset } = parsePagination(new URL(request.url));

  const evalRunFilter = eq(evalRuns.pipelineId, id);

  const [rows, [{ totalCount }]] = await Promise.all([
    db
      .select()
      .from(evalRuns)
      .where(evalRunFilter)
      .orderBy(desc(evalRuns.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ totalCount: count() }).from(evalRuns).where(evalRunFilter),
  ]);

  return paginatedResponse(rows, totalCount);
}
