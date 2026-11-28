"use client";

// Variant C, "Release check": did the latest change regress anything? Each
// dataset's latest eval run is set against the previous run on the same
// dataset (never against a different dataset), with the full history behind
// it, and a run timeline below shows duration and every failure.

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import { cn } from "@/lib/utils";
import {
  dateTimeLabel,
  dayLabel,
  formatDuration,
  listLabel,
  metricFormat,
} from "./metric-shaping";
import {
  buildTimeline,
  compareByDataset,
  releaseVerdict,
  type ComparisonRow,
  type DatasetComparison,
  type TimelineModel,
  type TimelineRun,
  type Verdict,
} from "./release-check-data";
import {
  CHANGE_WORDS,
  ChangeIcon,
  NoRunsYet,
  RunsTable,
  TableToggle,
  TooltipCard,
  VIZ_VARS,
  useElementWidth,
} from "./viz-parts";

export interface ReleaseCheckProps {
  runs: MetricRunEntry[];
  metricNames: string[];
  evalRuns: EvalRunDataPoint[];
}

export function ReleaseCheck({
  runs,
  metricNames,
  evalRuns,
}: ReleaseCheckProps) {
  const comparisons = useMemo(
    () => compareByDataset(evalRuns, metricNames),
    [evalRuns, metricNames],
  );
  const timeline = useMemo(() => buildTimeline(runs), [runs]);

  if (!timeline && comparisons.length === 0) return <NoRunsYet />;

  const verdict = releaseVerdict(comparisons);

  return (
    <div className={cn(VIZ_VARS, "@container flex flex-col gap-10")}>
      <VerdictHeader verdict={verdict} comparisons={comparisons} />

      {comparisons.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-2">
            {comparisons.map((c) => (
              <DatasetCard key={c.datasetName} comparison={c} />
            ))}
          </div>
          <CompareLegend />
        </section>
      )}

      {timeline && (
        <RunTimeline model={timeline} runs={runs} metricNames={metricNames} />
      )}
    </div>
  );
}

function VerdictHeader({
  verdict,
  comparisons,
}: {
  verdict: Verdict;
  comparisons: DatasetComparison[];
}) {
  let icon = InformationCircleIcon;
  let tone = "text-muted-foreground";
  let title: string;
  let detail: string;

  switch (verdict.kind) {
    case "none":
      title = "No eval runs yet";
      detail =
        "Run the pipeline against a dataset to compare results on the same items from one change to the next.";
      break;
    case "single":
      title = "Nothing to compare yet";
      detail = `${listLabel(verdict.datasets)} ${
        verdict.datasets.length === 1 ? "has" : "each have"
      } one eval run. Run ${
        verdict.datasets.length === 1 ? "it" : "them"
      } again after your next change to see what moved.`;
      break;
    case "clear":
      icon = CheckmarkCircle02Icon;
      tone = "text-pass";
      title = "No regressions in the latest eval runs";
      detail = `Compared ${listLabel(
        verdict.compared.map(
          (c) =>
            `${c.datasetName} (${pairLabel(c.latest.t, c.previous?.t ?? null)})`,
        ),
      )}.`;
      break;
    case "regressed": {
      icon = Alert02Icon;
      tone = "text-destructive";
      const n = verdict.regressions.length;
      title = `${n} ${n === 1 ? "metric got" : "metrics got"} worse in the latest eval runs`;
      detail = verdict.regressions
        .map(
          ({ datasetName, row }) =>
            `${row.label} on ${datasetName}: ${row.format.value(row.previous!)} to ${row.format.value(row.latest!)}`,
        )
        .join("; ")
        .concat(".");
      break;
    }
  }

  const untested =
    verdict.kind === "clear" || verdict.kind === "regressed"
      ? comparisons.filter((c) => !c.previous).map((c) => c.datasetName)
      : [];

  return (
    <header className="flex items-start gap-3">
      <HugeiconsIcon
        icon={icon}
        size={28}
        aria-hidden
        className={cn("mt-0.5 shrink-0", tone)}
      />
      <div className="flex flex-col gap-1.5">
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h3>
        <p className="max-w-prose text-sm text-muted-foreground">{detail}</p>
        {untested.length > 0 && (
          <p className="max-w-prose text-sm text-muted-foreground">
            {listLabel(untested)} {untested.length === 1 ? "has" : "have"} only
            one eval run, so{" "}
            {untested.length === 1 ? "it isn't" : "they aren't"} part of the
            verdict.
          </p>
        )}
      </div>
    </header>
  );
}

function pairLabel(latest: number | null, previous: number | null): string {
  if (latest == null) return "latest run";
  if (previous == null) return dayLabel(latest);
  return `${dayLabel(latest)} vs ${dayLabel(previous)}`;
}

function DatasetCard({ comparison }: { comparison: DatasetComparison }) {
  const { datasetName, latest, previous, rows, runCount } = comparison;
  return (
    <div className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="text-sm font-medium text-foreground">{datasetName}</h4>
        <p className="text-xs text-muted-foreground">
          {previous
            ? `${pairLabel(latest.t, previous.t)}, ${runCount} eval runs`
            : `First eval run${latest.t != null ? `, ${dayLabel(latest.t)}` : ""}`}
        </p>
      </div>
      <table className="w-full text-xs">
        <caption className="sr-only">
          {datasetName}: latest eval run against the previous one
        </caption>
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="pb-2 font-normal">
              Metric
            </th>
            <th scope="col" className="hidden pb-2 font-normal @lg:table-cell">
              <span className="sr-only">All eval runs</span>
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Before
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Latest
            </th>
            <th scope="col" className="pb-2 pl-3 text-left font-normal">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.name}
              className={cn(
                "border-t border-border",
                row.kind === "worse" && "bg-destructive/5",
              )}
            >
              <th
                scope="row"
                className="py-2.5 pr-3 text-left font-medium text-foreground"
              >
                {row.label}
              </th>
              <td className="hidden w-[40%] py-2.5 pr-3 @lg:table-cell">
                <DumbbellTrack row={row} datasetName={datasetName} />
              </td>
              <td className="py-2.5 text-right text-muted-foreground tabular-nums">
                {row.previous != null ? row.format.value(row.previous) : "—"}
              </td>
              <td className="py-2.5 pl-3 text-right font-medium text-foreground tabular-nums">
                {row.latest != null ? row.format.value(row.latest) : "—"}
              </td>
              <td className="py-2.5 pl-3">
                {row.kind && row.delta != null ? (
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <ChangeIcon kind={row.kind} />
                    <span className="tabular-nums text-foreground">
                      {row.format.delta(row.delta)}
                    </span>
                    <span className="text-muted-foreground">
                      {CHANGE_WORDS[row.kind]}
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">First run</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Every eval run on the dataset on the row's own scale: earlier runs as
 * small dots, the previous run as a ring and the latest as a filled dot,
 * joined so the direction of travel reads at a glance.
 */
function DumbbellTrack({
  row,
  datasetName,
}: {
  row: ComparisonRow;
  datasetName: string;
}) {
  const [lo, hi] = row.domain;
  const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const hasPair = row.latest != null && row.previous != null;
  const left = hasPair ? Math.min(row.latest!, row.previous!) : null;
  const right = hasPair ? Math.max(row.latest!, row.previous!) : null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-label={`${row.label} on ${datasetName}, every eval run`}
          className="relative block h-5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
          {hasPair && (
            <span
              className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-(--viz-accent)/50"
              style={{
                left: pos(left!),
                width: `calc(${pos(right!)} - ${pos(left!)})`,
              }}
            />
          )}
          {row.history.map((h) => (
            <span
              key={h.evalRunId}
              className={cn(
                "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full",
                h.role === "earlier" && "size-1.5 bg-muted-foreground/50",
                h.role === "previous" &&
                  "size-2.5 border-2 border-muted-foreground bg-card",
                h.role === "latest" &&
                  "size-3 bg-(--viz-accent) ring-2 ring-card",
              )}
              style={{ left: pos(h.value) }}
            />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="flex-col items-start gap-0.5">
        <span className="font-medium">
          {row.label} on {datasetName}
        </span>
        {row.history.map((h) => (
          <span key={h.evalRunId} className="tabular-nums">
            {h.t != null ? dayLabel(h.t) : h.evalRunId}:{" "}
            {row.format.value(h.value)}
            {h.role === "latest" ? " (latest)" : ""}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

function CompareLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5">
        <span className="size-3 rounded-full bg-(--viz-accent)" />
        Latest eval run
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full border-2 border-muted-foreground" />
        The one before, same dataset
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-muted-foreground/50" />
        Earlier eval runs
      </li>
    </ul>
  );
}

/** Compact duration ticks: "500 ms", "2 s". */
const durationTick = metricFormat("durationMs", []).tick;

const PLOT_HEIGHT = 150;
const AXIS_HEIGHT = 22;
const GUTTER = 44;
const RIGHT_PAD = 12;
const TOP_PAD = 14;

function RunTimeline({
  model,
  runs,
  metricNames,
}: {
  model: TimelineModel;
  runs: MetricRunEntry[];
  metricNames: string[];
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const tableId = useId();

  const plotW = Math.max(0, width - GUTTER - RIGHT_PAD);
  const [x0, x1] = model.xDomain;
  const [, yMax] = model.yDomain;
  const x = (t: number) => GUTTER + ((t - x0) / (x1 - x0)) * plotW;
  const y = (ms: number) => TOP_PAD + PLOT_HEIGHT - (ms / yMax) * PLOT_HEIGHT;
  const baseline = TOP_PAD + PLOT_HEIGHT;
  const barW = Math.max(
    3,
    Math.min(6, (plotW / Math.max(1, model.runs.length)) * 0.45),
  );
  const radius = Math.min(3, barW / 2);

  const nearest = (px: number) => {
    let best = 0;
    let bestDist = Infinity;
    model.runs.forEach((r, i) => {
      const d = Math.abs(x(r.t) - px);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  };

  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const last = model.runs.length - 1;
    const next =
      e.key === "ArrowRight"
        ? Math.min(last, (active ?? -1) + 1)
        : e.key === "ArrowLeft"
          ? Math.max(0, (active ?? last + 1) - 1)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next != null) {
      e.preventDefault();
      setActive(next);
    } else if (e.key === "Escape") {
      setActive(null);
    }
  };

  const activeRun = active != null ? model.runs[active] : null;
  const failedCount = model.failed.length;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-medium text-foreground">
            Every run, by duration
          </h4>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
            <div className="flex gap-1.5">
              <dt className="text-muted-foreground">Median</dt>
              <dd className="font-medium text-foreground">
                {model.p50 != null ? formatDuration(model.p50) : "—"}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted-foreground">95th percentile</dt>
              <dd className="font-medium text-foreground">
                {model.p95 != null ? formatDuration(model.p95) : "—"}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted-foreground">Failed</dt>
              <dd className="font-medium text-foreground">
                {failedCount} of {model.runs.length}
              </dd>
            </div>
          </dl>
        </div>
        <TableToggle
          open={tableOpen}
          onToggle={() => setTableOpen((o) => !o)}
          controls={tableId}
        />
      </div>

      <div ref={ref} className="relative w-full">
        {width > 0 && (
          <svg
            width={width}
            height={TOP_PAD + PLOT_HEIGHT + AXIS_HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`Durations of ${model.runs.length} runs from ${dayLabel(model.runs[0].t)} to ${dayLabel(model.runs[model.runs.length - 1].t)}. Median ${model.p50 != null ? formatDuration(model.p50) : "unknown"}. ${failedCount} failed. Use the arrow keys to step through runs.`}
            className="block outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setActive(nearest(e.clientX - rect.left));
            }}
            onPointerLeave={() => setActive(null)}
            onKeyDown={onKeyDown}
            onBlur={() => setActive(null)}
          >
            {model.yTicks.map((tick) => (
              <g key={tick}>
                <line
                  x1={GUTTER}
                  x2={GUTTER + plotW}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--border)"
                />
                <text
                  x={GUTTER - 8}
                  y={y(tick)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {tick === 0 ? "0" : durationTick(tick)}
                </text>
              </g>
            ))}
            {model.xTicks.map((tick) => (
              <text
                key={tick}
                x={x(tick)}
                y={baseline + AXIS_HEIGHT - 4}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px]"
              >
                {dayLabel(tick)}
              </text>
            ))}
            {model.p95 != null && (
              <g>
                <line
                  x1={GUTTER}
                  x2={GUTTER + plotW}
                  y1={y(model.p95)}
                  y2={y(model.p95)}
                  stroke="var(--foreground)"
                  strokeOpacity={0.35}
                />
                <text
                  x={GUTTER + plotW}
                  y={y(model.p95) - 5}
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px]"
                >
                  95th percentile {formatDuration(model.p95)}
                </text>
              </g>
            )}
            {activeRun && (
              <line
                x1={x(activeRun.t)}
                x2={x(activeRun.t)}
                y1={TOP_PAD}
                y2={baseline}
                stroke="var(--foreground)"
                strokeOpacity={0.25}
              />
            )}
            {model.runs.map((run, i) => (
              <RunMark
                key={run.id}
                run={run}
                cx={x(run.t)}
                top={run.durationMs != null ? y(run.durationMs) : null}
                baseline={baseline}
                barW={barW}
                radius={radius}
                dimmed={active != null && active !== i}
              />
            ))}
          </svg>
        )}
        {activeRun && width > 0 && (
          <TooltipCard
            className="absolute z-10"
            style={{
              left: Math.min(
                Math.max(0, x(activeRun.t) - 72),
                Math.max(0, width - 160),
              ),
              top: -8,
              transform: "translateY(-100%)",
            }}
          >
            <RunReadout run={activeRun} />
          </TooltipCard>
        )}
      </div>

      {failedCount > 0 && (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Failed runs: </span>
          {model.failed.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              <span className="font-mono text-foreground">{r.id}</span> on{" "}
              {dayLabel(r.t)}
              {r.evalRunId && " (eval run)"}
            </span>
          ))}
        </p>
      )}

      {tableOpen && (
        <RunsTable id={tableId} runs={runs} metricNames={metricNames} />
      )}
    </section>
  );
}

function RunMark({
  run,
  cx,
  top,
  baseline,
  barW,
  radius,
  dimmed,
}: {
  run: TimelineRun;
  cx: number;
  top: number | null;
  baseline: number;
  barW: number;
  radius: number;
  dimmed: boolean;
}) {
  const failed = run.status === "failed";
  const color = failed ? "var(--destructive)" : "var(--viz-accent)";
  const opacity = dimmed ? 0.45 : 1;

  if (run.status !== "completed" && !failed) {
    // Cancelled: a hollow ring on the baseline.
    return (
      <circle
        cx={cx}
        cy={baseline - 5}
        r={3.5}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth={1.5}
        opacity={opacity}
      />
    );
  }

  const cross = (cy: number) => (
    <path
      d={`M${cx - 4} ${cy - 4}L${cx + 4} ${cy + 4}M${cx + 4} ${cy - 4}L${cx - 4} ${cy + 4}`}
      stroke="var(--destructive)"
      strokeWidth={2}
      strokeLinecap="round"
    />
  );

  if (top == null) {
    return <g opacity={opacity}>{failed && cross(baseline - 6)}</g>;
  }

  const left = cx - barW / 2;
  const h = baseline - top;
  const r = Math.min(radius, h);
  // Rounded at the data end, square at the baseline.
  const d = `M${left} ${baseline}V${top + r}Q${left} ${top} ${left + r} ${top}H${left + barW - r}Q${left + barW} ${top} ${left + barW} ${top + r}V${baseline}Z`;
  return (
    <g opacity={opacity}>
      <path d={d} fill={color} />
      {failed && cross(top - 9)}
    </g>
  );
}

function RunReadout({ run }: { run: TimelineRun }) {
  return (
    <>
      <p className="text-sm font-semibold tabular-nums">
        {run.durationMs != null
          ? formatDuration(run.durationMs)
          : "No duration"}
      </p>
      <p
        className={cn(
          "capitalize",
          run.status === "failed"
            ? "text-destructive"
            : "text-muted-foreground",
        )}
      >
        {run.status}
        {run.evalRunId ? ", eval run" : ""}
      </p>
      <p className="font-mono text-muted-foreground">{run.id}</p>
      <p className="text-muted-foreground">{dateTimeLabel(run.t)}</p>
    </>
  );
}
