"use client";

import { useMemo } from "react";
import Link from "next/link";
import useSWR from "swr";

import { HugeiconsIcon } from "@hugeicons/react";
import { PlayIcon } from "@hugeicons/core-free-icons";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { computeDuration, formatDateTime, shortId } from "@/lib/format";
import { isTerminalRunStatus, type RunStatus } from "@/lib/stores/run-viewer";
import type { PaginatedResponse } from "@/lib/api/pagination";
import { StatusDot } from "./run-status";
import { usePaginatedList } from "@/components/use-paginated-list";
import { LoadMoreButton } from "@/components/load-more-button";
import type { EvalRunSummary, DatasetInfo } from "@/lib/pipeline/types/shared";

interface RunSummary {
  id: string;
  status: RunStatus;
  triggerPayload: Record<string, unknown> | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

type TimelineEntry =
  | { type: "adhoc"; data: RunSummary }
  | { type: "eval"; data: EvalRunSummary; datasetName: string };

interface LoadedList<T> {
  items: T[];
  hasMore: boolean;
}

function oldestCreatedAt(items: { createdAt: string }[]): number {
  let oldest = Infinity;
  for (const item of items) {
    oldest = Math.min(oldest, new Date(item.createdAt).getTime());
  }
  return oldest;
}

/**
 * Merges the loaded ad-hoc runs and eval runs into one timeline, newest
 * first. The unloaded pages of a list hold entries older than its oldest
 * loaded one, which would sort between older entries of the other list. So
 * while a list has more pages, the timeline stops at its oldest loaded entry,
 * and loading more pages only ever appends to it. `loadRuns` and
 * `loadEvalRuns` say which list holds the timeline back and should load its
 * next page.
 */
export function buildTimeline(
  runs: LoadedList<RunSummary>,
  evalRuns: LoadedList<EvalRunSummary>,
  datasetName: (datasetId: string) => string,
): { entries: TimelineEntry[]; loadRuns: boolean; loadEvalRuns: boolean } {
  const limit = (list: LoadedList<{ createdAt: string }>) =>
    list.hasMore && list.items.length > 0
      ? oldestCreatedAt(list.items)
      : -Infinity;
  const runsLimit = limit(runs);
  const evalRunsLimit = limit(evalRuns);
  const cutoff = Math.max(runsLimit, evalRunsLimit);

  const entries: TimelineEntry[] = [];
  for (const r of runs.items) {
    entries.push({ type: "adhoc", data: r });
  }
  for (const er of evalRuns.items) {
    entries.push({
      type: "eval",
      data: er,
      datasetName: datasetName(er.datasetId),
    });
  }
  const shown = entries.filter(
    (e) => new Date(e.data.createdAt).getTime() >= cutoff,
  );
  shown.sort(
    (a, b) =>
      new Date(b.data.createdAt).getTime() -
      new Date(a.data.createdAt).getTime(),
  );

  return {
    entries: shown,
    loadRuns: runs.hasMore && runsLimit >= cutoff,
    loadEvalRuns: evalRuns.hasMore && evalRunsLimit >= cutoff,
  };
}

function hasActiveRun(pages: PaginatedResponse<{ status: string }>[] = []) {
  return pages.some((p) => p.data.some((r) => !isTerminalRunStatus(r.status)));
}

export function RunList({ pipelineId }: { pipelineId: string }) {
  const runsList = usePaginatedList<RunSummary>(
    `/api/pipelines/${pipelineId}/runs`,
    { refreshInterval: (pages) => (hasActiveRun(pages) ? 3000 : 0) },
  );
  const evalRunsList = usePaginatedList<EvalRunSummary>(
    `/api/pipelines/${pipelineId}/eval-runs`,
    { refreshInterval: (pages) => (hasActiveRun(pages) ? 5000 : 0) },
  );

  const { data: datasetsPage } =
    useSWR<PaginatedResponse<DatasetInfo>>("/api/datasets");
  const datasets = datasetsPage?.data;
  const datasetMap = useMemo(
    () => new Map((datasets ?? []).map((d) => [d.id, d.name])),
    [datasets],
  );

  const isLoading = runsList.isLoading || evalRunsList.isLoading;
  // A list that failed before loading anything replaces the table; a failed
  // refresh or "Load more" keeps what is loaded and shows the error below it.
  const loadError =
    (!runsList.pages && runsList.error) ||
    (!evalRunsList.pages && evalRunsList.error);
  const refreshError = runsList.error || evalRunsList.error;

  const runItems = runsList.items;
  const runsHasMore = runsList.hasMore;
  const evalRunItems = evalRunsList.items;
  const evalRunsHasMore = evalRunsList.hasMore;
  const {
    entries: timeline,
    loadRuns,
    loadEvalRuns,
  } = useMemo(
    () =>
      buildTimeline(
        { items: runItems, hasMore: runsHasMore },
        { items: evalRunItems, hasMore: evalRunsHasMore },
        (id) => datasetMap.get(id) ?? shortId(id),
      ),
    [runItems, runsHasMore, evalRunItems, evalRunsHasMore, datasetMap],
  );

  const loadMore = () => {
    if (loadRuns) runsList.loadMore();
    if (loadEvalRuns) evalRunsList.loadMore();
  };

  return (
    <div className="flex flex-col gap-8">
      {isLoading && (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between rounded-lg border border-border px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <div className="h-5 w-5 animate-pulse rounded-full bg-muted" />
                <div className="h-4 w-32 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-3 w-20 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      )}

      {loadError ? (
        <div className="flex items-center justify-center py-16">
          <p className="text-sm text-destructive">{errorMessage(loadError)}</p>
        </div>
      ) : null}

      {!isLoading && !loadError && (
        <>
          {timeline.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={PlayIcon} size={24} aria-hidden />
                </EmptyMedia>
                <EmptyTitle>No runs yet</EmptyTitle>
                <EmptyDescription>
                  Trigger a run or run against a dataset to get started
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[12%] font-mono text-[11px] uppercase tracking-wider">
                    Type
                  </TableHead>
                  <TableHead className="w-[30%] font-mono text-[11px] uppercase tracking-wider">
                    Source
                  </TableHead>
                  <TableHead className="w-[22%] font-mono text-[11px] uppercase tracking-wider">
                    Status
                  </TableHead>
                  <TableHead className="w-[17%] font-mono text-[11px] uppercase tracking-wider text-right">
                    Duration
                  </TableHead>
                  <TableHead className="w-[19%] font-mono text-[11px] uppercase tracking-wider text-right">
                    Created
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {timeline.map((entry) => {
                  if (entry.type === "eval") {
                    const er = entry.data;
                    return (
                      <TableRow
                        key={`eval-${er.id}`}
                        className="group relative cursor-pointer"
                      >
                        <TableCell>
                          <Link
                            href={`/pipelines/${pipelineId}/eval-runs/${er.id}`}
                            className="absolute inset-0"
                            aria-label={`View eval run ${entry.datasetName}`}
                          />
                          <span className="inline-flex items-center rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Dataset
                          </span>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-medium text-foreground group-hover:text-primary transition-colors">
                            {entry.datasetName}
                          </span>
                          <span className="text-muted-foreground ml-1.5">
                            ({er.totalItems} items)
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <StatusDot status={er.status} />
                            <span className="text-xs text-muted-foreground">
                              {er.completedItems}/{er.totalItems}
                              {er.failedItems > 0 && (
                                <span className="text-fail ml-1">
                                  ({er.failedItems} failed)
                                </span>
                              )}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-muted-foreground">
                          —
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-muted-foreground">
                          {formatDateTime(er.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  } else {
                    const run = entry.data;
                    return (
                      <TableRow
                        key={`run-${run.id}`}
                        className="group relative cursor-pointer"
                      >
                        <TableCell>
                          <Link
                            href={`/pipelines/${pipelineId}/runs/${run.id}`}
                            className="absolute inset-0"
                            aria-label={`View run ${shortId(run.id)}`}
                          />
                          <span className="inline-flex items-center rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Ad-hoc
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground truncate group-hover:text-foreground transition-colors">
                          {(run.triggerPayload as Record<string, string> | null)
                            ?.source ?? shortId(run.id)}
                        </TableCell>
                        <TableCell>
                          <StatusDot status={run.status} />
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-muted-foreground">
                          {computeDuration(
                            run.startedAt,
                            run.completedAt,
                            run.status === "running" ||
                              run.status === "awaiting_review",
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-muted-foreground">
                          {formatDateTime(run.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  }
                })}
              </TableBody>
            </Table>
          )}
          {refreshError ? (
            <p className="text-center text-xs text-destructive">
              {errorMessage(refreshError)}
            </p>
          ) : null}
          <LoadMoreButton
            hasMore={runsList.hasMore || evalRunsList.hasMore}
            loading={runsList.isLoadingMore || evalRunsList.isLoadingMore}
            onLoadMore={loadMore}
          />
        </>
      )}
    </div>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Failed to load runs";
}
