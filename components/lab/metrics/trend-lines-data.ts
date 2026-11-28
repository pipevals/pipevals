// Data shaping for variant B, "Trend lines": one track per metric on a
// shared time axis, the clearest shift in each, and the last 7 days against
// the 7 before.

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import {
  classifyChange,
  comparePeriods,
  dayDomain,
  dayLabel,
  dayTicks,
  detectJointShift,
  detectShift,
  listLabel,
  metricDirection,
  metricFormat,
  metricLabel,
  niceScale,
  numericMetric,
  parseTime,
  sortByTime,
  trailingMean,
  type ChangeKind,
  type DateFormatOptions,
  type Direction,
  type MetricFormat,
  type PeriodComparison,
} from "./metric-shaping";

export interface TrendPoint {
  t: number;
  runId: string;
  value: number;
  /** Trailing mean of the last few completed runs. */
  average: number;
}

export interface EvalMark {
  t: number;
  evalRunId: string;
  datasetName: string;
  value: number;
}

export interface TrackShift {
  /** Time of the first run after the shift. */
  t: number;
  before: number;
  after: number;
  kind: ChangeKind;
}

export interface TrendTrack {
  name: string;
  label: string;
  direction: Direction;
  format: MetricFormat;
  points: TrendPoint[];
  evalMarks: EvalMark[];
  period: PeriodComparison;
  shift: TrackShift | null;
  yDomain: [number, number];
  yTicks: number[];
}

export interface OutcomePoint {
  t: number;
  runId: string;
  status: string;
}

export interface TrendSummary {
  title: string;
  detail: string;
}

export interface TrendModel {
  tracks: TrendTrack[];
  outcomes: OutcomePoint[];
  counts: { total: number; completed: number; failed: number; other: number };
  xDomain: [number, number];
  xTicks: number[];
  /** Time of the latest run. Periods end at the midnight after it. */
  latest: number;
  summary: TrendSummary;
}

export interface TrendOptions extends DateFormatOptions {
  /** Completed runs in the moving average. */
  averageOf?: number;
  /** Days in each compared period. */
  periodDays?: number;
}

/** Everything variant B draws, or null when there are no runs to draw. */
export function buildTrendModel(
  runs: MetricRunEntry[],
  metricNames: string[],
  evalRuns: EvalRunDataPoint[],
  { averageOf = 7, periodDays = 7, timeZone }: TrendOptions = {},
): TrendModel | null {
  const timed = sortByTime(runs).filter((r) => parseTime(r.createdAt) != null);
  if (timed.length === 0) return null;

  const times = timed.map((r) => parseTime(r.createdAt)!);
  const evalTimes = evalRuns
    .map((p) => parseTime(p.date))
    .filter((t): t is number => t != null);
  const xDomain = dayDomain([...times, ...evalTimes]);
  const latest = times[times.length - 1];

  const tracks: TrendTrack[] = [];
  for (const name of metricNames) {
    const points: TrendPoint[] = [];
    for (const run of timed) {
      const value = numericMetric(run, name);
      if (value == null) continue;
      points.push({
        t: parseTime(run.createdAt)!,
        runId: run.id,
        value,
        average: 0,
      });
    }
    if (points.length === 0) continue;
    const averages = trailingMean(
      points.map((p) => p.value),
      averageOf,
    );
    points.forEach((p, i) => (p.average = averages[i]));

    const evalMarks: EvalMark[] = [];
    for (const p of evalRuns) {
      const t = parseTime(p.date);
      const value = p.metrics[name];
      if (t == null || typeof value !== "number") continue;
      evalMarks.push({
        t,
        evalRunId: p.evalRunId,
        datasetName: p.datasetName,
        value,
      });
    }

    const direction = metricDirection(name);
    const values = [
      ...points.map((p) => p.value),
      ...evalMarks.map((m) => m.value),
    ];
    const { domain, ticks } = niceScale(values, 3);

    tracks.push({
      name,
      label: metricLabel(name),
      direction,
      format: metricFormat(name, values),
      points,
      evalMarks,
      period: comparePeriods(timed, name, xDomain[1], periodDays),
      shift: null,
      yDomain: domain,
      yTicks: ticks,
    });
  }
  findShifts(timed, tracks);

  const completed = timed.filter((r) => r.status === "completed").length;
  const failed = timed.filter((r) => r.status === "failed").length;

  return {
    tracks,
    outcomes: timed.map((r) => ({
      t: parseTime(r.createdAt)!,
      runId: r.id,
      status: r.status,
    })),
    counts: {
      total: timed.length,
      completed,
      failed,
      other: timed.length - completed - failed,
    },
    xDomain,
    xTicks: dayTicks(xDomain[0], xDomain[1], 7),
    latest,
    summary: summarizeShifts(tracks, { timeZone }),
  };
}

/**
 * Sets each track's shift. Metrics measured on the same runs usually move
 * together (a prompt change lifts accuracy and the judge score at once), so
 * a shared change point is looked for first; it is steadier than each
 * metric's own, which a single noisy run can pull early or late. Metrics
 * that did not shift at the shared point get their own search.
 */
export function findShifts(
  runs: MetricRunEntry[],
  tracks: Pick<TrendTrack, "name" | "direction" | "points" | "shift">[],
): void {
  const aligned = runs.filter((run) =>
    tracks.every((track) => numericMetric(run, track.name) != null),
  );
  const joint =
    tracks.length > 1
      ? detectJointShift(
          tracks.map((track) =>
            aligned.map((run) => numericMetric(run, track.name)!),
          ),
        )
      : null;

  tracks.forEach((track, i) => {
    const shared = joint?.shifts[i];
    const own = shared ? null : detectShift(track.points.map((p) => p.value));
    const found = shared ?? own;
    if (!found) {
      track.shift = null;
      return;
    }
    const t = shared
      ? parseTime(aligned[joint!.index].createdAt)!
      : track.points[own!.index].t;
    const kind = classifyChange(track.direction, found.before, found.after);
    track.shift =
      kind === "flat"
        ? null
        : { t, before: found.before, after: found.after, kind };
  });
}

/**
 * The page's one-line answer to "is quality going up or down, and since
 * when", from the shifts found in each track.
 */
export function summarizeShifts(
  tracks: Pick<TrendTrack, "label" | "shift">[],
  options: DateFormatOptions = {},
): TrendSummary {
  if (tracks.length === 0) {
    return {
      title: "No metrics captured yet",
      detail:
        "Runs finished, but none captured a numeric metric. Add a metric capture step to the pipeline to track quality.",
    };
  }

  const shifted = tracks.filter((t) => t.shift);
  const steady = tracks.filter((t) => !t.shift).map((t) => t.label);
  const steadyText =
    steady.length === 0
      ? ""
      : ` ${sentenceList(steady)} ${steady.length === 1 ? "shows" : "show"} no clear shift.`;

  if (shifted.length === 0) {
    return {
      title: "No clear shift in quality",
      detail:
        "No metric moved beyond its run-to-run noise. Each track below shows the runs and their moving average.",
    };
  }

  const since = Math.min(...shifted.map((t) => t.shift!.t));
  const better = shifted.filter((t) => t.shift!.kind === "better");
  const worse = shifted.filter((t) => t.shift!.kind === "worse");
  const title =
    worse.length === 0
      ? `Quality is up since ${dayLabel(since, options)}`
      : better.length === 0
        ? `Quality is down since ${dayLabel(since, options)}`
        : `Quality is mixed since ${dayLabel(since, options)}`;

  // Group the shifted metrics by day so simultaneous shifts read as one event.
  const groups = new Map<string, { verb: string; labels: string[] }[]>();
  for (const track of shifted) {
    const day = dayLabel(track.shift!.t, options);
    const verb = track.shift!.kind === "better" ? "improved" : "got worse";
    const entries = groups.get(day) ?? [];
    const entry = entries.find((e) => e.verb === verb);
    if (entry) entry.labels.push(track.label);
    else entries.push({ verb, labels: [track.label] });
    groups.set(day, entries);
  }
  const detail = [...groups]
    .flatMap(([day, entries]) =>
      entries.map((e) => `${sentenceList(e.labels)} ${e.verb} on ${day}.`),
    )
    .join(" ");

  return { title, detail: `${detail}${steadyText}` };
}

/** Labels joined for the start of a sentence: "Accuracy and judge score". */
function sentenceList(labels: string[]): string {
  return listLabel(
    labels.map((label, i) => {
      if (i === 0) return label;
      const [first] = label.split(" ");
      const acronym = first.length > 1 && first === first.toUpperCase();
      return acronym ? label : label.charAt(0).toLowerCase() + label.slice(1);
    }),
  );
}
