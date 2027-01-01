import { NextResponse } from "next/server";
import { desc, eq, and, isNull, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";
import { requirePipeline } from "@/lib/api/auth";
import { parsePagination } from "@/lib/api/pagination";
import { extractRunMetrics } from "@/lib/pipeline/extract-run-metrics";
import { runGraph } from "@/lib/pipeline/run-graph";

const TERMINAL_STATUSES = ["completed", "failed", "cancelled"] as const;

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const result = await requirePipeline(id);
  if ("error" in result) return result.error;

  const url = new URL(request.url);
  const evalRunId = url.searchParams.get("evalRunId");
  const scope = url.searchParams.get("scope"); // "adhoc" | "all" — default "adhoc"

  // Only include terminal runs — pending/running runs have no meaningful metrics
  const terminalFilter = inArray(pipelineRuns.status, [...TERMINAL_STATUSES]);

  let where;
  if (evalRunId) {
    where = and(
      eq(pipelineRuns.pipelineId, id),
      eq(pipelineRuns.evalRunId, evalRunId),
      terminalFilter,
    );
  } else if (scope === "all") {
    where = and(eq(pipelineRuns.pipelineId, id), terminalFilter);
  } else {
    // Default: ad-hoc runs only (consistent with GET /runs)
    where = and(eq(pipelineRuns.pipelineId, id), isNull(pipelineRuns.evalRunId), terminalFilter);
  }

  // The window holds the latest runs: fetch newest first so `limit` and
  // `offset` count back from the newest run, then reverse for charting.
  const { limit, offset } = parsePagination(url);

  const latestRuns = await db.query.pipelineRuns.findMany({
    where,
    columns: {
      id: true,
      status: true,
      graphSnapshot: true,
      evalRunId: true,
      startedAt: true,
      completedAt: true,
      createdAt: true,
    },
    // Eval-run items share one createdAt, so the id keeps pages stable.
    orderBy: [desc(pipelineRuns.createdAt), desc(pipelineRuns.id)],
    with: {
      stepResults: {
        columns: { nodeId: true, status: true, output: true, durationMs: true },
      },
    },
    limit,
    offset,
  });

  // Read apart from the runs, so that an eval run's graph comes only once.
  const evalRunIds = [...new Set(latestRuns.flatMap((run) => run.evalRunId ?? []))];
  const evalRunsById = new Map(
    evalRunIds.length === 0
      ? []
      : (
          await db
            .select({ id: evalRuns.id, graphSnapshot: evalRuns.graphSnapshot })
            .from(evalRuns)
            .where(inArray(evalRuns.id, evalRunIds))
        ).map((evalRun) => [evalRun.id, evalRun]),
  );

  const entries = extractRunMetrics(
    latestRuns.reverse().map((run) => ({
      ...run,
      graphSnapshot: runGraph(run, evalRunsById.get(run.evalRunId ?? "")),
    })),
  );

  return NextResponse.json({ runs: entries });
}
