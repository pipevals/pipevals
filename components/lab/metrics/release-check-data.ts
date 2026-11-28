// Data shaping for variant C, "Release check": the latest eval run on each
// dataset against the one before it on the same dataset, an overall verdict,
// and a timeline of every run's duration with its failures.

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import {
  classifyChange,
  dayDomain,
  dayTicks,
  metricDirection,
  metricFormat,
  metricLabel,
  niceScale,
  parseTime,
  quantile,
  sortByTime,
  type ChangeKind,
  type Direction,
  type MetricFormat,
} from "./metric-shaping";

export interface HistoryPoint {
  evalRunId: string;
  t: number | null;
  value: number;
  role: "latest" | "previous" | "earlier";
}

export interface ComparisonRow {
  name: string;
  label: string;
  direction: Direction;
  format: MetricFormat;
  latest: number | null;
  previous: number | null;
  delta: number | null;
  kind: ChangeKind | null;
  /** Every eval run on the dataset that captured this metric, oldest first. */
  history: HistoryPoint[];
  /** Value range for the row's track, padded so marks clear the edges. */
  domain: [number, number];
}

export interface DatasetComparison {
  datasetName: string;
  runCount: number;
  latest: { evalRunId: string; t: number | null };
  previous: { evalRunId: string; t: number | null } | null;
  rows: ComparisonRow[];
  regressions: ComparisonRow[];
}

function timeOf(p: EvalRunDataPoint): number | null {
  return parseTime(p.date);
}

/** Eval runs grouped by dataset, each latest run against the one before. */
export function compareByDataset(
  evalRuns: EvalRunDataPoint[],
  metricNames: string[],
): DatasetComparison[] {
  const groups = new Map<string, EvalRunDataPoint[]>();
  for (const p of evalRuns) {
    const group = groups.get(p.datasetName);
    if (group) group.push(p);
    else groups.set(p.datasetName, [p]);
  }

  const names =
    metricNames.length > 0
      ? metricNames
      : [...new Set(evalRuns.flatMap((p) => Object.keys(p.metrics)))].sort();
  const formats = new Map(
    names.map((name) => [
      name,
      metricFormat(
        name,
        evalRuns
          .map((p) => p.metrics[name])
          .filter((v): v is number => typeof v === "number"),
      ),
    ]),
  );

  const comparisons: DatasetComparison[] = [];
  for (const [datasetName, group] of groups) {
    // Stable sort by time; points without a parseable date keep their order.
    const ordered = group
      .map((p, i) => ({ p, i, t: timeOf(p) }))
      .sort((a, b) => (a.t ?? a.i) - (b.t ?? b.i) || a.i - b.i)
      .map(({ p }) => p);
    const latest = ordered[ordered.length - 1];
    const previous = ordered.length > 1 ? ordered[ordered.length - 2] : null;

    const rows: ComparisonRow[] = [];
    for (const name of names) {
      const history: HistoryPoint[] = [];
      for (const p of ordered) {
        const value = p.metrics[name];
        if (typeof value !== "number") continue;
        history.push({
          evalRunId: p.evalRunId,
          t: timeOf(p),
          value,
          role:
            p === latest ? "latest" : p === previous ? "previous" : "earlier",
        });
      }
      if (history.length === 0) continue;

      const latestValue = numberOr(latest.metrics[name]);
      const previousValue = previous ? numberOr(previous.metrics[name]) : null;
      const direction = metricDirection(name);
      const hasBoth = latestValue != null && previousValue != null;
      rows.push({
        name,
        label: metricLabel(name),
        direction,
        format: formats.get(name)!,
        latest: latestValue,
        previous: previousValue,
        delta: hasBoth ? latestValue - previousValue : null,
        kind: hasBoth
          ? classifyChange(direction, previousValue, latestValue)
          : null,
        history,
        domain: paddedDomain(history.map((h) => h.value)),
      });
    }

    comparisons.push({
      datasetName,
      runCount: ordered.length,
      latest: { evalRunId: latest.evalRunId, t: timeOf(latest) },
      previous: previous
        ? { evalRunId: previous.evalRunId, t: timeOf(previous) }
        : null,
      rows,
      regressions: rows.filter((r) => r.kind === "worse"),
    });
  }

  // The dataset run most recently comes first.
  return comparisons.sort((a, b) => (b.latest.t ?? 0) - (a.latest.t ?? 0));
}

function numberOr(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function paddedDomain(values: number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.12 || Math.abs(max) * 0.05 || 1;
  return [min - pad, max + pad];
}

export type Verdict =
  | { kind: "none" }
  | { kind: "single"; datasets: string[] }
  | { kind: "clear"; compared: DatasetComparison[] }
  | {
      kind: "regressed";
      compared: DatasetComparison[];
      regressions: { datasetName: string; row: ComparisonRow }[];
    };

/** Whether the latest eval runs regressed anything their datasets measured. */
export function releaseVerdict(comparisons: DatasetComparison[]): Verdict {
  if (comparisons.length === 0) return { kind: "none" };
  const compared = comparisons.filter((c) => c.previous);
  if (compared.length === 0) {
    return { kind: "single", datasets: comparisons.map((c) => c.datasetName) };
  }
  const regressions = compared.flatMap((c) =>
    c.regressions.map((row) => ({ datasetName: c.datasetName, row })),
  );
  return regressions.length > 0
    ? { kind: "regressed", compared, regressions }
    : { kind: "clear", compared };
}

export interface TimelineRun {
  id: string;
  t: number;
  status: string;
  durationMs: number | null;
  evalRunId: string | null;
}

export interface TimelineModel {
  runs: TimelineRun[];
  xDomain: [number, number];
  xTicks: number[];
  yDomain: [number, number];
  yTicks: number[];
  /** Median and 95th percentile of completed runs' durations. */
  p50: number | null;
  p95: number | null;
  completed: number;
  failed: TimelineRun[];
  cancelled: TimelineRun[];
}

/** Every run on a time axis with its duration, or null without runs. */
export function buildTimeline(runs: MetricRunEntry[]): TimelineModel | null {
  const timed: TimelineRun[] = sortByTime(runs)
    .map((r) => ({
      id: r.id,
      t: parseTime(r.createdAt) ?? NaN,
      status: r.status,
      durationMs: r.durationMs,
      evalRunId: r.evalRunId,
    }))
    .filter((r) => !Number.isNaN(r.t));
  if (timed.length === 0) return null;

  const xDomain = dayDomain(timed.map((r) => r.t));
  const durations = timed
    .filter((r) => r.durationMs != null)
    .map((r) => r.durationMs!);
  const completedDurations = timed
    .filter((r) => r.status === "completed" && r.durationMs != null)
    .map((r) => r.durationMs!);
  const { domain, ticks } = niceScale([0, ...durations], 3);

  return {
    runs: timed,
    xDomain,
    xTicks: dayTicks(xDomain[0], xDomain[1], 7),
    yDomain: [0, domain[1]],
    yTicks: ticks.filter((t) => t >= 0),
    p50: quantile(completedDurations, 0.5),
    p95: quantile(completedDurations, 0.95),
    completed: timed.filter((r) => r.status === "completed").length,
    failed: timed.filter((r) => r.status === "failed"),
    cancelled: timed.filter(
      (r) => r.status !== "completed" && r.status !== "failed",
    ),
  };
}
