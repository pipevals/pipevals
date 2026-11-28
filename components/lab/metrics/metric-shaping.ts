// Pure helpers the metrics-page variants share: which way a metric should
// move, how to label and format it, simple statistics, period comparison and
// shift detection. No React here, so the data shaping is easy to test.

import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";

export const DAY_MS = 86_400_000;

/** Which way a metric moves when the pipeline gets better. */
export type Direction = "higher" | "lower";

/** How a change reads for the user: better, worse, or within tolerance. */
export type ChangeKind = "better" | "worse" | "flat";

/** Durations by naming convention: `latencyMs`, `step_ms`, `duration`. */
export function isDurationMetric(name: string): boolean {
  return /(?:[a-z0-9]Ms|_ms)$/.test(name) || /latency|duration/i.test(name);
}

/** Latency, cost, token and error metrics improve when they go down. */
export function metricDirection(name: string): Direction {
  if (isDurationMetric(name)) return "lower";
  return /cost|token|error|loss|fail/i.test(name) ? "lower" : "higher";
}

/** "judgeScore" → "Judge score", "latencyMs" → "Latency", "p95_ms" → "P95". */
export function metricLabel(name: string): string {
  const base = isDurationMetric(name)
    ? name.replace(/(?:Ms|_ms)$/, "") || name
    : name;
  const words = base
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w, i) =>
      w === w.toUpperCase() && w.length > 1
        ? w
        : i === 0
          ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
          : w.toLowerCase(),
    );
  return words.join(" ") || name;
}

/** A run's value for a metric, when it captured a finite number. */
export function numericMetric(
  run: Pick<MetricRunEntry, "metrics">,
  name: string,
): number | null {
  const v = run.metrics[name];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** The q-quantile (0–1) with linear interpolation between ranks. */
export function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Mean of the last `window` values at each position. */
export function trailingMean(values: number[], window: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= window) sum -= values[i - window];
    out.push(sum / Math.min(i + 1, window));
  }
  return out;
}

const MINUS = "−";

export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 1000) return `${Math.round(ms)} ms`;
  if (abs < 10_000) return `${(ms / 1000).toFixed(2)} s`;
  if (abs < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(abs / 60_000);
  const s = Math.round((abs % 60_000) / 1000);
  return `${ms < 0 ? "-" : ""}${m}m ${String(s).padStart(2, "0")}s`;
}

export interface MetricFormat {
  /** A value, such as "0.78", "4.10" or "1.87 s". */
  value: (v: number) => string;
  /** A signed change, such as "+0.13" or "−190 ms". */
  delta: (d: number) => string;
  /** A short axis tick, such as "0.8" or "2 s". */
  tick: (v: number) => string;
}

function decimalsFor(values: number[]): number {
  const maxAbs = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  if (maxAbs < 10) return 2;
  if (maxAbs < 100) return 1;
  return 0;
}

function withSign(d: number, text: string): string {
  if (d > 0) return `+${text}`;
  if (d < 0) return `${MINUS}${text}`;
  return `±${text}`;
}

/** Formats for one metric, with the precision its observed values need. */
export function metricFormat(name: string, values: number[]): MetricFormat {
  if (isDurationMetric(name)) {
    return {
      value: formatDuration,
      delta: (d) => withSign(d, formatDuration(Math.abs(d))),
      tick: (v) =>
        v === 0
          ? "0"
          : Math.abs(v) < 1000
            ? `${Math.round(v)} ms`
            : `${Number((v / 1000).toFixed(1))} s`,
    };
  }
  const decimals = decimalsFor(values);
  const number = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const tick = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  return {
    value: (v) => number.format(v).replace("-", MINUS),
    delta: (d) => withSign(d, number.format(Math.abs(d))),
    tick: (v) => tick.format(v).replace("-", MINUS),
  };
}

/**
 * Whether going from `previous` to `latest` is better or worse for a metric
 * that should move in `direction`. Changes under `tolerance` (relative to
 * the previous value) count as flat.
 */
export function classifyChange(
  direction: Direction,
  previous: number,
  latest: number,
  tolerance = 0.01,
): ChangeKind {
  const scale = Math.max(Math.abs(previous), 1e-9);
  if (Math.abs(latest - previous) / scale < tolerance) return "flat";
  return latest > previous === (direction === "higher") ? "better" : "worse";
}

export interface Shift {
  /** Index of the first value after the shift. */
  index: number;
  before: number;
  after: number;
  /** Welch-style t statistic of the split; larger is clearer. */
  score: number;
}

/** Scores every split of one series in O(n) with prefix sums. */
function splitScorer(values: number[]) {
  const n = values.length;
  const prefix = [0];
  const prefixSq = [0];
  for (const v of values) {
    prefix.push(prefix[prefix.length - 1] + v);
    prefixSq.push(prefixSq[prefixSq.length - 1] + v * v);
  }
  return (k: number): Shift => {
    const n1 = k;
    const n2 = n - k;
    const m1 = prefix[k] / n1;
    const m2 = (prefix[n] - prefix[k]) / n2;
    const sse1 = prefixSq[k] - n1 * m1 * m1;
    const sse2 = prefixSq[n] - prefixSq[k] - n2 * m2 * m2;
    const pooled = Math.max(0, (sse1 + sse2) / (n - 2));
    const se = Math.sqrt(pooled * (1 / n1 + 1 / n2));
    const diff = Math.abs(m2 - m1);
    // Rounding can leave a tiny non-zero spread; treat it as none.
    const score = se < 1e-12 ? (diff < 1e-12 ? 0 : Infinity) : diff / se;
    return { index: k, before: m1, after: m2, score };
  };
}

export interface ShiftOptions {
  /** Fewest values allowed on either side of a split. */
  minSegment?: number;
  /** Smallest t statistic that counts as a shift rather than noise. */
  minScore?: number;
}

/**
 * The single clearest change in level of a series: the split that best
 * separates the means of the values before and after it. Returns null when
 * no split clears `minScore`, so run-to-run noise is not reported as a shift.
 */
export function detectShift(
  values: number[],
  { minSegment = 5, minScore = 4 }: ShiftOptions = {},
): Shift | null {
  const n = values.length;
  if (n < minSegment * 2) return null;
  const score = splitScorer(values);
  let best: Shift | null = null;
  for (let k = minSegment; k <= n - minSegment; k++) {
    const s = score(k);
    if (!best || s.score > best.score) best = s;
  }
  return best && best.score >= minScore ? best : null;
}

/**
 * One change point shared by several series measured on the same runs, such
 * as the metrics a prompt change moves together. Picks the split with the
 * largest combined evidence (sum of squared t statistics) and reports, per
 * series, whether that split is a shift on its own. Null when no series
 * shifts at the best split.
 */
export function detectJointShift(
  series: number[][],
  { minSegment = 5, minScore = 4 }: ShiftOptions = {},
): { index: number; shifts: (Shift | null)[] } | null {
  const n = series[0]?.length ?? 0;
  if (n < minSegment * 2 || series.some((s) => s.length !== n)) return null;
  const scorers = series.map(splitScorer);
  let bestIndex = -1;
  let bestTotal = -1;
  for (let k = minSegment; k <= n - minSegment; k++) {
    const total = scorers.reduce((sum, score) => {
      const t = Math.min(score(k).score, 1e6);
      return sum + t * t;
    }, 0);
    if (total > bestTotal) {
      bestTotal = total;
      bestIndex = k;
    }
  }
  if (bestIndex < 0) return null;
  const shifts = scorers.map((score) => {
    const s = score(bestIndex);
    return s.score >= minScore ? s : null;
  });
  return shifts.some(Boolean) ? { index: bestIndex, shifts } : null;
}

export interface MetricShift {
  /** The first run after the shift. */
  runId: string;
  t: number;
  before: number;
  after: number;
  kind: Exclude<ChangeKind, "flat">;
}

/**
 * The shift in each metric over time-ordered runs, or null for metrics that
 * held steady. Metrics measured on the same runs usually move together (a
 * prompt change lifts accuracy and the judge score at once), so a shared
 * change point is looked for first; it is steadier than each metric's own,
 * which one noisy run can pull early or late. Metrics that did not shift at
 * the shared point get their own search.
 */
export function findMetricShifts(
  runs: MetricRunEntry[],
  names: string[],
  options: ShiftOptions = {},
): Map<string, MetricShift | null> {
  const aligned = runs.filter((run) =>
    names.every((name) => numericMetric(run, name) != null),
  );
  const joint =
    names.length > 1
      ? detectJointShift(
          names.map((name) => aligned.map((run) => numericMetric(run, name)!)),
          options,
        )
      : null;

  const result = new Map<string, MetricShift | null>();
  names.forEach((name, i) => {
    let found: Shift | null = joint?.shifts[i] ?? null;
    let firstAfter: MetricRunEntry | undefined = found
      ? aligned[joint!.index]
      : undefined;
    if (!found) {
      const own = runs.filter((run) => numericMetric(run, name) != null);
      found = detectShift(
        own.map((run) => numericMetric(run, name)!),
        options,
      );
      firstAfter = found ? own[found.index] : undefined;
    }
    const t = firstAfter ? parseTime(firstAfter.createdAt) : null;
    const kind = found
      ? classifyChange(metricDirection(name), found.before, found.after)
      : "flat";
    result.set(
      name,
      found && firstAfter && t != null && kind !== "flat"
        ? {
            runId: firstAfter.id,
            t,
            before: found.before,
            after: found.after,
            kind,
          }
        : null,
    );
  });
  return result;
}

/** Round step sizes (1, 2, 2.5, 5 × 10^n) for axes and histogram bins. */
export function niceStep(rough: number): number {
  if (!(rough > 0) || !Number.isFinite(rough)) return 1;
  const exp = Math.floor(Math.log10(rough));
  const f = rough / 10 ** exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * 10 ** exp;
}

/** A padded domain and round ticks that cover `values`. */
export function niceScale(
  values: number[],
  tickCount = 3,
): { domain: [number, number]; ticks: number[] } {
  if (values.length === 0) return { domain: [0, 1], ticks: [0, 0.5, 1] };
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const step = niceStep((max - min) / Math.max(1, tickCount - 1));
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) {
    ticks.push(Number(v.toFixed(10)));
  }
  return { domain: [lo, hi], ticks };
}

export function parseTime(iso: string): number | null {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

export interface DateFormatOptions {
  /** IANA time zone for labels; the viewer's own when omitted. */
  timeZone?: string;
}

export function dayLabel(t: number, { timeZone }: DateFormatOptions = {}) {
  return new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone,
  });
}

export function dateTimeLabel(
  t: number,
  { timeZone }: DateFormatOptions = {},
): string {
  return new Date(t).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
}

/** "Nov 21–27", or "Oct 30 – Nov 5" across months. */
export function rangeLabel(
  start: number,
  end: number,
  options: DateFormatOptions = {},
): string {
  const a = dayLabel(start, options);
  const b = dayLabel(end, options);
  if (a === b) return a;
  const [monthA] = a.split(" ");
  const [monthB, dayB] = b.split(" ");
  return monthA === monthB ? `${a}–${dayB}` : `${a} – ${b}`;
}

/**
 * Label for a window between two UTC midnights, such as "Nov 21–27". Labels
 * use the viewer's time zone, so the edges are nudged half a day inwards to
 * name the days the window covers rather than the midnight it ends on.
 */
export function windowLabel(
  start: number,
  end: number,
  options: DateFormatOptions = {},
): string {
  return rangeLabel(start + DAY_MS / 2, end - DAY_MS / 2, options);
}

/** A time domain widened to whole (UTC) days. */
export function dayDomain(times: number[]): [number, number] {
  const min = Math.min(...times);
  const max = Math.max(...times);
  return [
    Math.floor(min / DAY_MS) * DAY_MS,
    Math.max(Math.ceil(max / DAY_MS), Math.floor(min / DAY_MS) + 1) * DAY_MS,
  ];
}

/** Midnight (UTC) ticks every `stepDays` days inside [start, end]. */
export function dayTicks(start: number, end: number, stepDays = 7): number[] {
  const first = Math.ceil(start / DAY_MS) * DAY_MS;
  const ticks: number[] = [];
  for (let t = first; t <= end; t += stepDays * DAY_MS) ticks.push(t);
  return ticks;
}

export function sortByTime<T extends { createdAt: string }>(runs: T[]): T[] {
  return [...runs].sort(
    (a, b) => (parseTime(a.createdAt) ?? 0) - (parseTime(b.createdAt) ?? 0),
  );
}

export interface PeriodComparison {
  current: { start: number; end: number; mean: number | null; count: number };
  previous: { start: number; end: number; mean: number | null; count: number };
  /** Whether the runs reach back to the start of the previous period. */
  covered: boolean;
  delta: number | null;
  kind: ChangeKind | null;
}

/** Sample variance (n − 1); zero for fewer than two values. */
function variance(values: number[]): number {
  const m = mean(values);
  if (m == null || values.length < 2) return 0;
  return (
    values.reduce((sum, v) => sum + (v - m) * (v - m), 0) / (values.length - 1)
  );
}

/**
 * Mean of a metric over the `days` up to `end` against the `days` before
 * that. Per-run values are noisy, so a difference only counts as better or
 * worse when it is large against that noise (Welch's t ≥ `minScore`) as well
 * as over the relative tolerance; otherwise it is flat.
 */
export function comparePeriods(
  runs: MetricRunEntry[],
  name: string,
  end: number,
  days = 7,
  minScore = 2,
): PeriodComparison {
  const span = days * DAY_MS;
  const windows = {
    current: { start: end - span, end },
    previous: { start: end - 2 * span, end: end - span },
  };
  const bucket = (start: number, stop: number) => {
    const values: number[] = [];
    for (const run of runs) {
      const t = parseTime(run.createdAt);
      const v = numericMetric(run, name);
      if (t != null && v != null && t > start && t <= stop) values.push(v);
    }
    return values;
  };
  const cur = bucket(windows.current.start, windows.current.end);
  const prev = bucket(windows.previous.start, windows.previous.end);
  // A previous window the runs only partly reach (a pipeline younger than
  // two periods) is not a fair baseline, so there is nothing to compare.
  const firstRun = Math.min(
    ...runs.map((r) => parseTime(r.createdAt) ?? Infinity),
  );
  const covered = firstRun <= windows.previous.start + DAY_MS;
  const curMean = mean(cur);
  const prevMean = covered ? mean(prev) : null;
  let kind: ChangeKind | null = null;
  if (curMean != null && prevMean != null) {
    kind = classifyChange(metricDirection(name), prevMean, curMean);
    const se = Math.sqrt(
      variance(cur) / cur.length + variance(prev) / prev.length,
    );
    const score = se > 0 ? Math.abs(curMean - prevMean) / se : Infinity;
    if (cur.length >= 2 && prev.length >= 2 && score < minScore) {
      kind = "flat";
    }
  }
  return {
    current: { ...windows.current, mean: curMean, count: cur.length },
    previous: { ...windows.previous, mean: prevMean, count: prev.length },
    covered,
    delta: curMean != null && prevMean != null ? curMean - prevMean : null,
    kind,
  };
}

/** "Accuracy", "Accuracy and relevance", "Accuracy, relevance and latency". */
export function listLabel(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
