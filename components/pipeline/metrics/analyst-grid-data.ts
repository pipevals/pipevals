// Data shaping for the analyst grid: a runs × metrics heatmap, a
// distribution per metric split at its shift, per-step durations and every
// eval run against the previous one on its dataset.

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import {
  classifyChange,
  dayDomain,
  dayTicks,
  findMetricShifts,
  mean,
  metricDirection,
  metricFormat,
  metricLabel,
  niceStep,
  numericMetric,
  parseTime,
  quantile,
  sortByTime,
  type ChangeKind,
  type Direction,
  type MetricFormat,
  type MetricShift,
} from "./metric-shaping";

/**
 * Bins each value by its rank among the others, worst to best: bin 0 holds
 * the worst quarter (with 4 bins), the last bin the best. Ranking keeps one
 * outlier from washing out the rest, and orienting by direction means a
 * stronger shade is always a better run, latency included. Ties share a bin.
 */
export function rankBins(
  values: (number | null)[],
  direction: Direction,
  bins = 4,
): (number | null)[] {
  const present = values
    .map((v, i) => ({ v, i }))
    .filter((e): e is { v: number; i: number } => e.v != null)
    .map((e) => ({ ...e, good: direction === "higher" ? e.v : -e.v }))
    .sort((a, b) => a.good - b.good);
  const n = present.length;
  const out: (number | null)[] = values.map(() => null);
  let start = 0;
  while (start < n) {
    let end = start;
    while (end + 1 < n && present[end + 1].good === present[start].good) end++;
    const rank = (start + end) / 2;
    const bin = n === 1 ? bins - 1 : Math.min(bins - 1, Math.floor(((rank + 0.5) / n) * bins));
    for (let k = start; k <= end; k++) out[present[k].i] = bin;
    start = end + 1;
  }
  return out;
}

export interface HeatColumn {
  runId: string;
  t: number;
  status: string;
  evalRunId: string | null;
}

export interface HeatRow {
  name: string;
  label: string;
  direction: Direction;
  format: MetricFormat;
  values: (number | null)[];
  bins: (number | null)[];
  /** Column of the first run after the metric's shift. */
  shiftColumn: number | null;
  shift: MetricShift | null;
}

export interface Heatmap {
  columns: HeatColumn[];
  rows: HeatRow[];
  binCount: number;
  /** Columns where a new week starts, for the axis labels. */
  weekStarts: { column: number; t: number }[];
}

export function buildHeatmap(
  runs: MetricRunEntry[],
  metricNames: string[],
  binCount = 4,
): Heatmap | null {
  const timed = sortByTime(runs).filter((r) => parseTime(r.createdAt) != null);
  if (timed.length === 0) return null;

  const columns: HeatColumn[] = timed.map((r) => ({
    runId: r.id,
    t: parseTime(r.createdAt)!,
    status: r.status,
    evalRunId: r.evalRunId,
  }));
  const names = metricNames.filter((name) => timed.some((r) => numericMetric(r, name) != null));
  const shifts = findMetricShifts(timed, names);

  const rows: HeatRow[] = names.map((name) => {
    const values = timed.map((r) => numericMetric(r, name));
    const direction = metricDirection(name);
    const shift = shifts.get(name) ?? null;
    const column = shift ? columns.findIndex((c) => c.runId === shift.runId) : -1;
    return {
      name,
      label: metricLabel(name),
      direction,
      format: metricFormat(
        name,
        values.filter((v): v is number => v != null),
      ),
      values,
      bins: rankBins(values, direction, binCount),
      shiftColumn: column >= 0 ? column : null,
      shift,
    };
  });

  const [start, end] = dayDomain(columns.map((c) => c.t));
  const weekStarts: Heatmap["weekStarts"] = [];
  for (const tick of dayTicks(start, end, 7)) {
    const column = columns.findIndex((c) => c.t >= tick);
    if (column >= 0 && !weekStarts.some((w) => w.column === column)) {
      weekStarts.push({ column, t: tick });
    }
  }

  return { columns, rows, binCount, weekStarts };
}

export interface HistogramBin {
  x0: number;
  x1: number;
  /** Runs before the split (all runs when there is no split). */
  before: number;
  /** Runs at or after the split. */
  after: number;
}

/**
 * Counts values into bins of a round width that cover them, split into the
 * runs before and after `splitAt` (a time) so a shift shows as two humps.
 */
export function histogram(
  points: { t: number; value: number }[],
  splitAt: number | null,
  binCount = 8,
): HistogramBin[] {
  if (points.length === 0) return [];
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep((max - min) / binCount || Math.abs(max) || 1);
  const first = Math.floor(min / step) * step;
  const count = Math.floor((max - first) / step + 1e-9) + 1;
  // Near the two ends of what a number can hold, these sums go wrong, and one
  // bin takes all values. A round step makes at most two more than asked for.
  const sound = count >= 1 && count <= binCount + 2;
  const edges = sound
    ? Array.from({ length: count + 1 }, (_, i) => round(first + i * step))
    : [min, max];
  const bins: HistogramBin[] = edges
    .slice(1)
    .map((x1, i) => ({ x0: edges[i], x1, before: 0, after: 0 }));
  for (const p of points) {
    const at = sound ? Math.floor((p.value - first) / step + 1e-9) : 0;
    const i = Math.max(0, Math.min(bins.length - 1, at));
    if (splitAt != null && p.t >= splitAt) bins[i].after++;
    else bins[i].before++;
  }
  return bins;
}

function round(v: number): number {
  return Number(v.toFixed(10));
}

export interface Distribution {
  name: string;
  label: string;
  format: MetricFormat;
  bins: HistogramBin[];
  shift: MetricShift | null;
  median: number | null;
  count: number;
}

export function buildDistributions(heatmap: Heatmap): Distribution[] {
  return heatmap.rows.map((row) => {
    const points = row.values.flatMap((value, i) =>
      value == null ? [] : [{ t: heatmap.columns[i].t, value }],
    );
    return {
      name: row.name,
      label: row.label,
      format: row.format,
      bins: histogram(points, row.shift?.t ?? null),
      shift: row.shift,
      median: quantile(
        points.map((p) => p.value),
        0.5,
      ),
      count: points.length,
    };
  });
}

export interface StepStat {
  label: string;
  count: number;
  p50: number;
  p95: number;
  mean: number;
  /** Share of the summed mean step durations. */
  share: number;
}

/** Duration statistics per pipeline step, in the order steps first appear. */
export function stepDurations(runs: MetricRunEntry[]): StepStat[] {
  const byStep = new Map<string, number[]>();
  for (const run of runs) {
    for (const step of run.steps) {
      const list = byStep.get(step.label) ?? [];
      if (step.durationMs != null) list.push(step.durationMs);
      byStep.set(step.label, list);
    }
  }
  const stats = [...byStep]
    .filter(([, durations]) => durations.length > 0)
    .map(([label, durations]) => ({
      label,
      count: durations.length,
      p50: quantile(durations, 0.5)!,
      p95: quantile(durations, 0.95)!,
      mean: mean(durations)!,
      share: 0,
    }));
  const total = stats.reduce((sum, s) => sum + s.mean, 0);
  for (const s of stats) s.share = total > 0 ? s.mean / total : 0;
  return stats;
}

export interface EvalTableRow {
  evalRunId: string;
  datasetName: string;
  t: number | null;
  /** Whether this is the dataset's first eval run (nothing to compare). */
  first: boolean;
  cells: {
    name: string;
    value: number | null;
    delta: number | null;
    kind: ChangeKind | null;
  }[];
}

/** Every eval run, newest first, each against the previous on its dataset. */
export function evalRunTable(evalRuns: EvalRunDataPoint[], metricNames: string[]): EvalTableRow[] {
  const ordered = evalRuns
    .map((p, i) => ({ p, i, t: parseTime(p.date) }))
    .sort((a, b) => (a.t ?? a.i) - (b.t ?? b.i) || a.i - b.i);
  const lastByDataset = new Map<string, EvalRunDataPoint>();
  const rows: EvalTableRow[] = [];
  for (const { p, t } of ordered) {
    const prev = lastByDataset.get(p.datasetName);
    rows.push({
      evalRunId: p.evalRunId,
      datasetName: p.datasetName,
      t,
      first: !prev,
      cells: metricNames.map((name) => {
        const value = num(p.metrics[name]);
        const before = prev ? num(prev.metrics[name]) : null;
        const hasBoth = value != null && before != null;
        return {
          name,
          value,
          delta: hasBoth ? value - before : null,
          kind: hasBoth ? classifyChange(metricDirection(name), before, value) : null,
        };
      }),
    });
    lastByDataset.set(p.datasetName, p);
  }
  return rows.reverse();
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export interface RunSummary {
  total: number;
  completed: number;
  failed: number;
  cancelled: number;
  completionRate: number;
  p50: number | null;
  p95: number | null;
}

export function summarizeRuns(runs: MetricRunEntry[]): RunSummary {
  const completed = runs.filter((r) => r.status === "completed");
  const failed = runs.filter((r) => r.status === "failed").length;
  const durations = completed.map((r) => r.durationMs).filter((d): d is number => d != null);
  return {
    total: runs.length,
    completed: completed.length,
    failed,
    cancelled: runs.length - completed.length - failed,
    completionRate: runs.length > 0 ? completed.length / runs.length : 0,
    p50: quantile(durations, 0.5),
    p95: quantile(durations, 0.95),
  };
}
