"use client";

import { useMemo } from "react";
import useSWR from "swr";

import { AnalystGrid } from "./metrics/analyst-grid";
import {
  aggregateMetrics,
  type MetricRunEntry,
  type MetricsResponse,
} from "@/lib/pipeline/types/metrics";
import type { EvalRunSummary } from "@/lib/pipeline/types/shared";
import { useDatasetLookup } from "@/components/dataset/use-dataset-lookup";
import type { PaginatedResponse } from "@/lib/api/pagination";

export type { MetricRunEntry };

export interface EvalRunDataPoint {
  evalRunId: string;
  datasetName: string;
  /** The eval run's ISO creation time. */
  date: string;
  metrics: Record<string, number>;
}

export function MetricsDashboard({ pipelineId }: { pipelineId: string }) {
  const { data, error, isLoading } = useSWR<MetricsResponse>(
    `/api/pipelines/${pipelineId}/runs/metrics?scope=all`,
  );

  const { data: evalRunsPage } = useSWR<PaginatedResponse<EvalRunSummary>>(
    `/api/pipelines/${pipelineId}/eval-runs`,
  );
  const evalRuns = evalRunsPage?.data;

  const { nameById: datasetMap } = useDatasetLookup();

  // Build eval run data points by grouping metrics entries by evalRunId
  const evalRunDataPoints = useMemo(() => {
    if (!data || !evalRuns) return [];

    const evalRunMap = new Map(evalRuns.map((er) => [er.id, er]));

    // Group metric entries by evalRunId
    const groups = new Map<string, MetricRunEntry[]>();
    for (const run of data.runs) {
      if (!run.evalRunId) continue;
      const group = groups.get(run.evalRunId);
      if (group) group.push(run);
      else groups.set(run.evalRunId, [run]);
    }

    const points: EvalRunDataPoint[] = [];
    for (const [evalRunId, runs] of groups) {
      const er = evalRunMap.get(evalRunId);
      if (!er) continue;

      points.push({
        evalRunId,
        datasetName: datasetMap.get(er.datasetId) ?? er.datasetId.slice(0, 8),
        date: er.createdAt,
        metrics: aggregateMetrics(runs),
      });
    }

    points.sort((a, b) => a.date.localeCompare(b.date));

    return points;
  }, [data, evalRuns, datasetMap]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col gap-2 rounded-lg border border-border p-4"
          >
            <div className="h-3 w-20 animate-pulse rounded bg-muted" />
            <div className="h-6 w-16 animate-pulse rounded bg-muted" />
            <div className="mt-2 h-24 w-full animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-16">
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Failed to load metrics"}
        </p>
      </div>
    );
  }

  return (
    <MetricsDashboardView
      runs={data?.runs ?? []}
      evalRunDataPoints={evalRunDataPoints}
    />
  );
}

/** The metrics page without its data fetching. */
export function MetricsDashboardView({
  runs,
  evalRunDataPoints,
}: {
  runs: MetricRunEntry[];
  evalRunDataPoints: EvalRunDataPoint[];
}) {
  const metricNames = useMemo(() => numericMetricNames(runs), [runs]);
  return (
    <AnalystGrid
      runs={runs}
      metricNames={metricNames}
      evalRuns={evalRunDataPoints}
    />
  );
}

/** Names of the metrics at least one run captured as a finite number. */
export function numericMetricNames(runs: MetricRunEntry[]): string[] {
  const names = new Set<string>();
  for (const run of runs) {
    for (const [name, value] of Object.entries(run.metrics)) {
      if (typeof value === "number" && Number.isFinite(value)) names.add(name);
    }
  }
  return Array.from(names).sort();
}
