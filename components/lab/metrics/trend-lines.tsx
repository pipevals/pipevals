"use client";

// Variant B, "Trend lines": a track per metric on one shared time axis.
// Each track has its own scale (so latency no longer flattens the scores),
// a moving average over the individual runs, the clearest shift in level,
// and the last 7 days against the 7 before. Failures sit on their own
// track underneath, on the same axis.

import { useId, useMemo, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  Scatter,
  XAxis,
  YAxis,
} from "recharts";

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import { cn } from "@/lib/utils";
import {
  dateTimeLabel,
  dayLabel,
  windowLabel,
  type MetricFormat,
} from "./metric-shaping";
import {
  buildTrendModel,
  type TrendModel,
  type TrendTrack,
} from "./trend-lines-data";
import {
  CHANGE_WORDS,
  ChangeIcon,
  NoRunsYet,
  RunsTable,
  TableToggle,
  TooltipCard,
  VIZ_VARS,
} from "./viz-parts";

const Y_AXIS_WIDTH = 48;
const MARGIN = { top: 10, right: 12, bottom: 8, left: 0 };
const chartConfig = {
  average: { label: "7-run average", color: "var(--viz-accent)" },
} satisfies ChartConfig;

export interface TrendLinesProps {
  runs: MetricRunEntry[];
  metricNames: string[];
  evalRuns: EvalRunDataPoint[];
}

export function TrendLines({ runs, metricNames, evalRuns }: TrendLinesProps) {
  const model = useMemo(
    () => buildTrendModel(runs, metricNames, evalRuns),
    [runs, metricNames, evalRuns],
  );
  const [tableOpen, setTableOpen] = useState(false);
  const tableId = useId();

  if (!model) return <NoRunsYet />;

  const hasEvalMarks = model.tracks.some((t) => t.evalMarks.length > 0);

  return (
    <div className={cn(VIZ_VARS, "@container flex flex-col gap-6")}>
      <header className="flex flex-col gap-2">
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">
          {model.summary.title}
        </h3>
        <p className="max-w-prose text-sm text-muted-foreground">
          {model.summary.detail}
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <li className="flex items-center gap-1.5">
            <svg width="10" height="10" aria-hidden>
              <circle
                cx="5"
                cy="5"
                r="3"
                fill="var(--muted-foreground)"
                opacity={0.55}
              />
            </svg>
            Run
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="16" height="10" aria-hidden>
              <line
                x1="1"
                y1="5"
                x2="15"
                y2="5"
                stroke="var(--viz-accent)"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            Average of the last 7 runs
          </li>
          {hasEvalMarks && (
            <li className="flex items-center gap-1.5">
              <svg width="12" height="12" aria-hidden>
                <circle
                  cx="6"
                  cy="6"
                  r="4"
                  fill="var(--card)"
                  stroke="var(--foreground)"
                  strokeWidth="1.5"
                />
              </svg>
              Eval run mean
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden>
              <line
                x1="6"
                y1="0"
                x2="6"
                y2="12"
                stroke="var(--foreground)"
                strokeOpacity={0.5}
              />
            </svg>
            Shift in level
          </li>
        </ul>
        <TableToggle
          open={tableOpen}
          onToggle={() => setTableOpen((o) => !o)}
          controls={tableId}
        />
      </div>

      <div className="flex flex-col divide-y divide-border border-y border-border">
        {model.tracks.map((track) => (
          <MetricTrack key={track.name} track={track} model={model} />
        ))}
        <OutcomeTrack model={model} />
      </div>

      {tableOpen && (
        <RunsTable id={tableId} runs={runs} metricNames={metricNames} />
      )}
    </div>
  );
}

/** Left rail and chart, stacked on narrow containers. */
function TrackRow({
  rail,
  children,
}: {
  rail: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 py-3 @2xl:grid-cols-[12rem_minmax(0,1fr)] @2xl:gap-4">
      <div className="flex flex-col gap-0.5 @2xl:pt-1">{rail}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function MetricTrack({
  track,
  model,
}: {
  track: TrendTrack;
  model: TrendModel;
}) {
  const rows = useMemo(
    () =>
      [
        ...track.points.map((p) => ({
          t: p.t,
          value: p.value,
          average: p.average,
          runId: p.runId,
        })),
        ...track.evalMarks.map((m) => ({
          t: m.t,
          evalValue: m.value,
          evalRunId: m.evalRunId,
          datasetName: m.datasetName,
        })),
      ].sort((a, b) => a.t - b.t),
    [track],
  );

  const { period, shift, format } = track;
  const shiftUp = shift ? shift.after > shift.before : false;

  return (
    <TrackRow
      rail={
        <>
          <p className="text-sm font-medium text-foreground">{track.label}</p>
          <p className="text-2xl font-semibold text-foreground">
            {period.current.mean != null
              ? format.value(period.current.mean)
              : "—"}
          </p>
          {period.kind && period.delta != null ? (
            <p className="flex items-center gap-1 text-xs text-foreground">
              <ChangeIcon kind={period.kind} />
              {period.kind === "flat" ? (
                <>
                  {CHANGE_WORDS.flat}
                  <span className="text-muted-foreground tabular-nums">
                    ({format.delta(period.delta)})
                  </span>
                </>
              ) : (
                `${CHANGE_WORDS[period.kind]} by ${format.delta(period.delta).slice(1)}`
              )}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {period.current.count === 0
                ? "No runs in the last 7 days"
                : !period.covered
                  ? "Under two weeks of runs, nothing to compare yet"
                  : "No runs the week before to compare"}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {windowLabel(period.current.start, period.current.end)}
            {period.covered &&
              ` vs ${windowLabel(period.previous.start, period.previous.end)}`}
          </p>
        </>
      }
    >
      <ChartContainer
        config={chartConfig}
        className="aspect-auto h-32 w-full"
        role="figure"
        aria-label={trackDescription(track)}
      >
        <ComposedChart data={rows} margin={MARGIN} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={model.xDomain}
            ticks={model.xTicks}
            hide
          />
          <YAxis
            domain={track.yDomain}
            ticks={track.yTicks}
            interval={0}
            width={Y_AXIS_WIDTH}
            tickLine={false}
            axisLine={false}
            tickFormatter={format.tick}
            tick={{ fontSize: 11 }}
          />
          {shift && (
            <ReferenceLine
              x={shift.t}
              stroke="var(--foreground)"
              strokeOpacity={0.5}
              ifOverflow="hidden"
              label={{
                value: `${shiftUp ? "Up" : "Down"} from ${format.value(shift.before)} to ${format.value(shift.after)} on ${dayLabel(shift.t)}`,
                position: shiftUp ? "insideBottomLeft" : "insideTopLeft",
                fill: "var(--muted-foreground)",
                fontSize: 11,
                offset: 8,
              }}
            />
          )}
          <Scatter
            dataKey="value"
            isAnimationActive={false}
            shape={RunDot}
            legendType="none"
          />
          <Line
            dataKey="average"
            type="monotone"
            stroke="var(--color-average)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={false}
            activeDot={false}
            connectNulls
            isAnimationActive={false}
          />
          <Scatter
            dataKey="evalValue"
            isAnimationActive={false}
            shape={EvalRing}
            legendType="none"
          />
          <ChartTooltip
            cursor={{ stroke: "var(--foreground)", strokeOpacity: 0.25 }}
            isAnimationActive={false}
            content={<TrackTooltip metricLabel={track.label} format={format} />}
          />
        </ComposedChart>
      </ChartContainer>
    </TrackRow>
  );
}

function OutcomeTrack({ model }: { model: TrendModel }) {
  const { counts } = model;
  return (
    <TrackRow
      rail={
        <>
          <p className="text-sm font-medium text-foreground">Runs</p>
          <p className="text-xs text-foreground">
            {counts.completed} of {counts.total} completed
          </p>
          {counts.failed + counts.other > 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {counts.failed > 0 && (
                <svg width="10" height="10" aria-hidden>
                  <FailMark cx={5} cy={5} />
                </svg>
              )}
              {[
                counts.failed > 0 && `${counts.failed} failed`,
                counts.other > 0 && `${counts.other} cancelled`,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">None failed</p>
          )}
        </>
      }
    >
      <ChartContainer
        config={chartConfig}
        className="aspect-auto h-16 w-full"
        role="figure"
        aria-label={`${counts.total} runs, ${counts.failed} failed${
          counts.failed > 0
            ? `: ${model.outcomes
                .filter((o) => o.status === "failed")
                .map((o) => `${o.runId} on ${dayLabel(o.t)}`)
                .join(", ")}`
            : ""
        }`}
      >
        <ComposedChart
          data={model.outcomes.map((o) => ({ ...o, y: 0 }))}
          margin={{ ...MARGIN, top: 4 }}
          accessibilityLayer
        >
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={model.xDomain}
            ticks={model.xTicks}
            tickFormatter={(t: number) => dayLabel(t)}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tick={{ fontSize: 11 }}
          />
          <YAxis
            domain={[-1, 1]}
            width={Y_AXIS_WIDTH}
            tick={false}
            tickLine={false}
            axisLine={false}
          />
          <Scatter
            dataKey="y"
            isAnimationActive={false}
            shape={OutcomeMark}
            legendType="none"
          />
          <ChartTooltip
            cursor={{ stroke: "var(--foreground)", strokeOpacity: 0.25 }}
            isAnimationActive={false}
            content={<OutcomeTooltip />}
          />
        </ComposedChart>
      </ChartContainer>
    </TrackRow>
  );
}

interface ShapeProps {
  cx?: number | null;
  cy?: number | null;
  payload?: { status?: string };
}

function RunDot({ cx, cy }: ShapeProps) {
  if (cx == null || cy == null) return <g />;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={3}
      fill="var(--muted-foreground)"
      fillOpacity={0.55}
    />
  );
}

function EvalRing({ cx, cy }: ShapeProps) {
  if (cx == null || cy == null) return <g />;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={4.5}
      fill="var(--card)"
      stroke="var(--foreground)"
      strokeWidth={1.5}
    />
  );
}

function FailMark({ cx, cy }: { cx: number; cy: number }) {
  const s = 4;
  return (
    <path
      d={`M${cx - s} ${cy - s}L${cx + s} ${cy + s}M${cx + s} ${cy - s}L${cx - s} ${cy + s}`}
      stroke="var(--destructive)"
      strokeWidth={2}
      strokeLinecap="round"
    />
  );
}

function OutcomeMark({ cx, cy, payload }: ShapeProps) {
  if (cx == null || cy == null) return <g />;
  if (payload?.status === "failed") return <FailMark cx={cx} cy={cy} />;
  if (payload?.status === "completed") {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={2.5}
        fill="var(--muted-foreground)"
        fillOpacity={0.55}
      />
    );
  }
  return (
    <circle
      cx={cx}
      cy={cy}
      r={3.5}
      fill="none"
      stroke="var(--muted-foreground)"
      strokeWidth={1.5}
    />
  );
}

interface TooltipRow {
  t: number;
  value?: number;
  average?: number;
  runId?: string;
  evalValue?: number;
  evalRunId?: string;
  datasetName?: string;
  status?: string;
}

function TrackTooltip({
  active,
  payload,
  metricLabel,
  format,
}: {
  active?: boolean;
  payload?: { payload?: TooltipRow }[];
  metricLabel: string;
  format: MetricFormat;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  if (row.evalValue != null) {
    return (
      <TooltipCard>
        <p className="text-sm font-semibold tabular-nums">
          {format.value(row.evalValue)}
        </p>
        <p className="text-muted-foreground">
          {metricLabel}, eval run mean on {row.datasetName}
        </p>
        <p className="text-muted-foreground">{dateTimeLabel(row.t)}</p>
      </TooltipCard>
    );
  }
  return (
    <TooltipCard>
      <p className="text-sm font-semibold tabular-nums">
        {row.value != null ? format.value(row.value) : "—"}
      </p>
      <p className="text-muted-foreground">
        {metricLabel} on <span className="font-mono">{row.runId}</span>
      </p>
      <p className="text-muted-foreground">{dateTimeLabel(row.t)}</p>
      {row.average != null && (
        <p className="flex items-center gap-1.5 border-t border-border pt-1">
          <span
            aria-hidden
            className="h-0.5 w-3 rounded-full bg-(--viz-accent)"
          />
          <span className="font-medium tabular-nums">
            {format.value(row.average)}
          </span>
          <span className="text-muted-foreground">7-run average</span>
        </p>
      )}
    </TooltipCard>
  );
}

function OutcomeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: TooltipRow }[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <TooltipCard>
      <p
        className={cn(
          "text-sm font-semibold capitalize",
          row.status === "failed" && "text-destructive",
        )}
      >
        {row.status}
      </p>
      <p className="font-mono text-muted-foreground">{row.runId}</p>
      <p className="text-muted-foreground">{dateTimeLabel(row.t)}</p>
    </TooltipCard>
  );
}

function trackDescription(track: TrendTrack): string {
  const { period, shift, format } = track;
  const parts = [`${track.label} over ${track.points.length} runs.`];
  if (shift) {
    parts.push(
      `Shifted from ${format.value(shift.before)} to ${format.value(shift.after)} on ${dayLabel(shift.t)}.`,
    );
  }
  if (period.current.mean != null) {
    parts.push(`Last 7 days: ${format.value(period.current.mean)}.`);
  }
  return parts.join(" ");
}
