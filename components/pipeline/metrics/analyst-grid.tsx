"use client";

// The metrics page's analyst grid: everything on one dense page. A heatmap of
// every run against every metric (shaded by rank, so darker is always
// better), each metric's distribution split at its shift, step durations,
// and a table of every eval run against the previous one on its dataset.

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import { cn } from "@/lib/utils";
import {
  buildDistributions,
  buildHeatmap,
  evalRunTable,
  stepDurations,
  summarizeRuns,
  type Distribution,
  type Heatmap,
  type HistogramBin,
  type StepStat,
} from "./analyst-grid-data";
import {
  dateTimeLabel,
  dayLabel,
  formatDuration,
  metricFormat,
  metricLabel,
  numericMetric,
} from "./metric-shaping";
import {
  CHANGE_WORDS,
  ChangeIcon,
  HEAT_VARS,
  NoRunsYet,
  RunsTable,
  TableToggle,
  TooltipCard,
  VIZ_VARS,
} from "./viz-parts";

export interface AnalystGridProps {
  runs: MetricRunEntry[];
  metricNames: string[];
  evalRuns: EvalRunDataPoint[];
}

export function AnalystGrid({ runs, metricNames, evalRuns }: AnalystGridProps) {
  const heatmap = useMemo(
    () => buildHeatmap(runs, metricNames),
    [runs, metricNames],
  );
  const distributions = useMemo(
    () => (heatmap ? buildDistributions(heatmap) : []),
    [heatmap],
  );
  const steps = useMemo(() => stepDurations(runs), [runs]);
  const summary = useMemo(() => summarizeRuns(runs), [runs]);

  if (!heatmap) return <NoRunsYet />;

  return (
    <div className={cn(VIZ_VARS, "@container flex flex-col gap-10")}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-border py-4 @xl:grid-cols-3 @4xl:grid-cols-6">
        <Figure label="Runs" value={String(summary.total)} />
        <Figure
          label="Completed"
          value={`${(summary.completionRate * 100).toFixed(1)}%`}
          note={`${summary.completed} of ${summary.total}`}
        />
        <Figure
          label="Failed"
          value={String(summary.failed)}
          note={
            summary.cancelled > 0 ? `${summary.cancelled} cancelled` : undefined
          }
        />
        <Figure
          label="Median duration"
          value={summary.p50 != null ? formatDuration(summary.p50) : "—"}
          note="Completed runs"
        />
        <Figure
          label="95th percentile"
          value={summary.p95 != null ? formatDuration(summary.p95) : "—"}
          note="Completed runs"
        />
        <Figure
          label="Eval runs"
          value={String(evalRuns.length)}
          note={`${new Set(evalRuns.map((p) => p.datasetName)).size} datasets`}
        />
      </dl>

      <RunHeatmap heatmap={heatmap} runs={runs} metricNames={metricNames} />

      <div className="grid grid-cols-1 gap-10 @4xl:grid-cols-[3fr_2fr]">
        {distributions.length > 0 && (
          <Distributions distributions={distributions} />
        )}
        {steps.length > 0 && <StepDurations steps={steps} />}
      </div>

      <EvalRunsTable evalRuns={evalRuns} metricNames={metricNames} />
    </div>
  );
}

function Figure({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold text-foreground">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function SectionHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="flex flex-col gap-0.5">
        <h4 className="text-sm font-medium text-foreground">{title}</h4>
        {description && (
          <p className="max-w-prose text-xs text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function RunHeatmap({
  heatmap,
  runs,
  metricNames,
}: {
  heatmap: Heatmap;
  runs: MetricRunEntry[];
  metricNames: string[];
}) {
  const { columns, rows, weekStarts } = heatmap;
  // Row 0 is run status; rows 1… are metrics.
  const [active, setActive] = useState<{ row: number; col: number } | null>(
    null,
  );
  const [focus, setFocus] = useState({ row: 0, col: columns.length - 1 });
  const [tableOpen, setTableOpen] = useState(false);
  const tableId = useId();
  const cellRefs = useRef(new Map<string, HTMLDivElement>());

  const rowCount = rows.length + 1;
  const move = (row: number, col: number) => {
    const next = {
      row: Math.max(0, Math.min(rowCount - 1, row)),
      col: Math.max(0, Math.min(columns.length - 1, col)),
    };
    setFocus(next);
    setActive(next);
    cellRefs.current.get(`${next.row}:${next.col}`)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const { row, col } = focus;
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(row, col + 1),
      ArrowLeft: () => move(row, col - 1),
      ArrowDown: () => move(row + 1, col),
      ArrowUp: () => move(row - 1, col),
      Home: () => move(row, 0),
      End: () => move(row, columns.length - 1),
    };
    if (keys[e.key]) {
      e.preventDefault();
      keys[e.key]();
    }
  };

  const gridStyle = {
    gridTemplateColumns: `7.5rem repeat(${columns.length}, minmax(0, 1fr))`,
  };
  const cellProps = (row: number, col: number, label: string) => ({
    ref: (el: HTMLDivElement | null) => {
      const key = `${row}:${col}`;
      if (el) cellRefs.current.set(key, el);
      else cellRefs.current.delete(key);
    },
    role: "gridcell",
    "aria-label": label,
    tabIndex: focus.row === row && focus.col === col ? 0 : -1,
    onPointerEnter: () => setActive({ row, col }),
    onFocus: () => {
      setFocus({ row, col });
      setActive({ row, col });
    },
  });
  const isActive = (row: number, col: number) =>
    active?.row === row && active.col === col;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Every run, every metric"
        description="One column per run, oldest first. Each cell is shaded by how the run ranks within its metric, from worse to better as on the scale; for latency, better means faster."
      >
        <TableToggle
          open={tableOpen}
          onToggle={() => setTableOpen((o) => !o)}
          controls={tableId}
        />
      </SectionHeading>

      <HeatLegend binCount={heatmap.binCount} />

      <div className="overflow-x-auto">
        <div
          role="grid"
          aria-label={`${rows.length} metrics across ${columns.length} runs`}
          aria-rowcount={rowCount}
          className="grid min-w-[36rem] gap-0.5"
          style={gridStyle}
          onKeyDown={onKeyDown}
          onPointerLeave={() => setActive(null)}
        >
          <div role="row" className="contents">
            <div
              role="rowheader"
              className="self-center pr-3 text-xs text-muted-foreground"
            >
              Status
            </div>
            {columns.map((c, col) => (
              <div
                key={c.runId}
                {...cellProps(
                  0,
                  col,
                  `${c.runId}, ${c.status}${c.evalRunId ? ", eval run" : ""}, ${dateTimeLabel(c.t)}`,
                )}
                className={cn(
                  "relative flex h-5 items-center justify-center rounded-[2px] outline-none",
                  c.status === "failed"
                    ? "bg-destructive text-white"
                    : c.status === "completed"
                      ? "bg-muted-foreground/20"
                      : "bg-muted-foreground/20 text-muted-foreground",
                  isActive(0, col) && "ring-2 ring-foreground",
                )}
              >
                {c.status === "failed" ? (
                  <CrossGlyph />
                ) : c.status !== "completed" ? (
                  <span className="h-0.5 w-2 rounded-full bg-current" />
                ) : c.evalRunId ? (
                  <span className="size-1.5 rounded-full border border-foreground" />
                ) : null}
              </div>
            ))}
          </div>

          {rows.map((r, i) => {
            const row = i + 1;
            return (
              <div role="row" key={r.name} className="contents">
                <div
                  role="rowheader"
                  className="self-center truncate pr-3 text-xs text-foreground"
                >
                  {r.label}
                </div>
                {columns.map((c, col) => {
                  const value = r.values[col];
                  const bin = r.bins[col];
                  return (
                    <div
                      key={c.runId}
                      {...cellProps(
                        row,
                        col,
                        value != null
                          ? `${r.label} ${r.format.value(value)}, ${c.runId}`
                          : `${r.label}, no value, ${c.runId}`,
                      )}
                      className={cn(
                        "relative h-5 rounded-[2px] outline-none",
                        bin == null && "ring-1 ring-border ring-inset",
                        isActive(row, col) && "ring-2 ring-foreground",
                      )}
                      style={
                        bin != null
                          ? { backgroundColor: HEAT_VARS[bin] }
                          : undefined
                      }
                    >
                      {r.shiftColumn === col && (
                        <span
                          aria-hidden
                          className="absolute -inset-y-px -left-0.5 w-0.5 bg-foreground"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div aria-hidden className="contents">
            {weekStarts.map((w) => (
              <span
                key={w.t}
                className="pt-1 text-[11px] whitespace-nowrap text-muted-foreground"
                style={{
                  gridColumnStart: w.column + 2,
                  gridRowStart: rowCount + 1,
                }}
              >
                {dayLabel(w.t)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <HeatInspector heatmap={heatmap} active={active} />

      {tableOpen && (
        <RunsTable id={tableId} runs={runs} metricNames={metricNames} />
      )}
    </section>
  );
}

function CrossGlyph() {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden>
      <path
        d="M1 1L7 7M7 1L1 7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HeatLegend({ binCount }: { binCount: number }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5">
        Worse
        <span className="flex gap-0.5" aria-hidden>
          {HEAT_VARS.slice(0, binCount).map((color) => (
            <span
              key={color}
              className="h-3 w-4 rounded-[2px]"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
        Better
        <span className="sr-only">
          , in {binCount} steps by rank within each metric
        </span>
      </li>
      <li className="flex items-center gap-1.5">
        <span
          className="h-3 w-4 rounded-[2px] ring-1 ring-border ring-inset"
          aria-hidden
        />
        No value
      </li>
      <li className="flex items-center gap-1.5">
        <span
          className="flex h-3 w-4 items-center justify-center rounded-[2px] bg-destructive text-white"
          aria-hidden
        >
          <CrossGlyph />
        </span>
        Failed run
      </li>
      <li className="flex items-center gap-1.5">
        <span
          className="flex h-3 w-4 items-center justify-center rounded-[2px] bg-muted-foreground/20"
          aria-hidden
        >
          <span className="size-1.5 rounded-full border border-foreground" />
        </span>
        Part of an eval run
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-0.5 bg-foreground" aria-hidden />
        Shift in level
      </li>
    </ul>
  );
}

/** The readout for the hovered or focused cell, under the grid. */
function HeatInspector({
  heatmap,
  active,
}: {
  heatmap: Heatmap;
  active: { row: number; col: number } | null;
}) {
  let content: React.ReactNode = (
    <span className="text-muted-foreground">
      Point at a cell, or focus the grid and use the arrow keys, to read a run.
    </span>
  );
  if (active) {
    const column = heatmap.columns[active.col];
    const where = (
      <span className="text-muted-foreground">
        <span className="font-mono">{column.runId}</span>,{" "}
        {dateTimeLabel(column.t)}
        {column.evalRunId ? ", part of an eval run" : ""}
      </span>
    );
    if (active.row === 0) {
      content = (
        <>
          <span
            className={cn(
              "font-medium capitalize",
              column.status === "failed"
                ? "text-destructive"
                : "text-foreground",
            )}
          >
            {column.status}
          </span>
          {where}
        </>
      );
    } else {
      const row = heatmap.rows[active.row - 1];
      const value = row.values[active.col];
      const bin = row.bins[active.col];
      content = (
        <>
          <span className="font-semibold text-foreground tabular-nums">
            {value != null ? row.format.value(value) : "No value"}
          </span>
          <span className="text-foreground">{row.label}</span>
          {bin != null && (
            <span className="text-muted-foreground">
              {rankWords(bin, heatmap.binCount)}
            </span>
          )}
          {where}
        </>
      );
    }
  }
  return (
    <p
      aria-live="polite"
      className="flex min-h-5 flex-wrap items-baseline gap-x-2 text-xs"
    >
      {content}
    </p>
  );
}

function rankWords(bin: number, binCount: number): string {
  if (binCount !== 4) return `Step ${bin + 1} of ${binCount}`;
  return [
    "Worst quarter of runs",
    "Below the median",
    "Above the median",
    "Best quarter of runs",
  ][bin];
}

const histogramConfig = {
  before: { label: "Before the shift", color: "var(--muted-foreground)" },
  after: { label: "After the shift", color: "var(--viz-accent)" },
} satisfies ChartConfig;

function Distributions({ distributions }: { distributions: Distribution[] }) {
  const anyShift = distributions.some((d) => d.shift);
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Distributions"
        description={
          anyShift
            ? "Runs per value range, split at each metric's shift so a change shows as the mass moving."
            : "Runs per value range for each metric."
        }
      />
      {anyShift && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[2px] bg-muted-foreground/45" />
            Before the shift
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[2px] bg-(--viz-accent)" />
            After the shift
          </li>
        </ul>
      )}
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 @xl:grid-cols-2">
        {distributions.map((d) => (
          <MetricHistogram key={d.name} distribution={d} />
        ))}
      </div>
    </section>
  );
}

function MetricHistogram({ distribution }: { distribution: Distribution }) {
  const { label, format, bins, shift, median, count } = distribution;
  const data = bins.map((b) => ({ ...b, key: format.tick(b.x0) }));
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-muted-foreground">
          {shift
            ? `Shift on ${dayLabel(shift.t)}`
            : `Median ${median != null ? format.value(median) : "—"}, ${count} runs`}
        </span>
      </figcaption>
      <ChartContainer
        config={histogramConfig}
        className="aspect-auto h-28 w-full"
      >
        <BarChart
          data={data}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          barCategoryGap={2}
          title={`${label}: runs per value range`}
        >
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="key"
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
            tick={{ fontSize: 10 }}
            minTickGap={8}
          />
          <YAxis
            allowDecimals={false}
            width={24}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10 }}
          />
          <Bar
            dataKey="before"
            stackId="runs"
            fill={shift ? "var(--color-before)" : "var(--color-after)"}
            fillOpacity={shift ? 0.45 : 1}
            stroke="var(--card)"
            strokeWidth={1}
            radius={shift ? 0 : [3, 3, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="after"
            stackId="runs"
            fill="var(--color-after)"
            stroke="var(--card)"
            strokeWidth={1}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", fillOpacity: 0.6 }}
            isAnimationActive={false}
            content={
              <BinTooltip metricLabel={label} format={format} split={!!shift} />
            }
          />
        </BarChart>
      </ChartContainer>
    </figure>
  );
}

function BinTooltip({
  active,
  payload,
  metricLabel,
  format,
  split,
}: {
  active?: boolean;
  payload?: { payload?: HistogramBin }[];
  metricLabel: string;
  format: ReturnType<typeof metricFormat>;
  split: boolean;
}) {
  const bin = payload?.[0]?.payload;
  if (!active || !bin) return null;
  const total = bin.before + bin.after;
  return (
    <TooltipCard>
      <p className="text-sm font-semibold tabular-nums">
        {total} {total === 1 ? "run" : "runs"}
      </p>
      <p className="text-muted-foreground tabular-nums">
        {metricLabel} {format.value(bin.x0)} to {format.value(bin.x1)}
      </p>
      {split && (
        <p className="text-muted-foreground tabular-nums">
          {bin.before} before the shift, {bin.after} after
        </p>
      )}
    </TooltipCard>
  );
}

function StepDurations({ steps }: { steps: StepStat[] }) {
  const max = Math.max(...steps.map((s) => s.p95));
  const pct = (ms: number) => `${(ms / max) * 100}%`;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Step durations"
        description="Median per step, with a whisker to the 95th percentile. Share is of the summed average step times."
      />
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="pb-2 font-normal">
              Step
            </th>
            <th scope="col" className="pb-2 font-normal">
              <span className="sr-only">Median and 95th percentile</span>
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Median
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              p95
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Share
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.label} className="border-t border-border">
              <th
                scope="row"
                className="py-2.5 pr-3 text-left font-medium whitespace-nowrap text-foreground"
              >
                {s.label}
              </th>
              <td className="w-[40%] py-2.5 pr-3">
                <span className="relative block h-3" aria-hidden>
                  <span
                    className="absolute inset-y-0 left-0 rounded-r-[3px] bg-(--viz-accent)"
                    style={{ width: pct(s.p50) }}
                  />
                  <span
                    className="absolute top-1/2 h-px bg-foreground/50"
                    style={{
                      left: pct(s.p50),
                      width: `calc(${pct(s.p95)} - ${pct(s.p50)})`,
                    }}
                  />
                  <span
                    className="absolute inset-y-0.5 w-px bg-foreground/50"
                    style={{ left: pct(s.p95) }}
                  />
                </span>
              </td>
              <td className="py-2.5 text-right text-foreground tabular-nums">
                {formatDuration(s.p50)}
              </td>
              <td className="py-2.5 pl-3 text-right text-muted-foreground tabular-nums">
                {formatDuration(s.p95)}
              </td>
              <td className="py-2.5 pl-3 text-right text-muted-foreground tabular-nums">
                {shareLabel(s.share)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function EvalRunsTable({
  evalRuns,
  metricNames,
}: {
  evalRuns: EvalRunDataPoint[];
  metricNames: string[];
}) {
  const rows = useMemo(
    () => evalRunTable(evalRuns, metricNames),
    [evalRuns, metricNames],
  );
  const formats = useMemo(
    () =>
      new Map(
        metricNames.map((name) => [
          name,
          metricFormat(
            name,
            evalRuns
              .map((p) => numericMetric(p, name))
              .filter((v): v is number => v != null),
          ),
        ]),
      ),
    [evalRuns, metricNames],
  );
  const datasets = new Set(evalRuns.map((p) => p.datasetName)).size;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Eval runs"
        description={
          rows.length === 0
            ? undefined
            : "Newest first. Each change is against the previous eval run on the same dataset."
        }
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No eval runs yet. Run the pipeline against a dataset to score it on
          the same items each time; each run then shows here against the one
          before.
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-muted-foreground font-normal">
                  Dataset
                </TableHead>
                <TableHead className="text-muted-foreground font-normal">
                  Date
                </TableHead>
                {metricNames.map((name) => (
                  <TableHead
                    key={name}
                    className="text-right text-muted-foreground font-normal"
                  >
                    {metricLabel(name)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.evalRunId}>
                  <TableCell className="font-medium">
                    {row.datasetName}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {row.t != null ? dayLabel(row.t) : "—"}
                  </TableCell>
                  {row.cells.map((cell) => {
                    const format = formats.get(cell.name)!;
                    return (
                      <TableCell key={cell.name} className="text-right">
                        <span className="tabular-nums text-foreground">
                          {cell.value != null ? format.value(cell.value) : "—"}
                        </span>
                        {cell.kind && cell.delta != null ? (
                          <span
                            className="ml-2 inline-flex items-center gap-1 text-muted-foreground tabular-nums"
                            title={CHANGE_WORDS[cell.kind]}
                          >
                            <ChangeIcon kind={cell.kind} size={12} />
                            {format.delta(cell.delta)}
                            <span className="sr-only">
                              {CHANGE_WORDS[cell.kind]}
                            </span>
                          </span>
                        ) : (
                          <span className="ml-2 inline-block min-w-14 text-left text-muted-foreground">
                            {row.first ? "first" : ""}
                          </span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {datasets > 0 && rows.every((r) => r.first) && (
            <p className="text-xs text-muted-foreground">
              Each dataset has one eval run so far. Run one again to see what
              changed.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function shareLabel(share: number): string {
  if (share > 0 && share < 0.001) return "<0.1%";
  return `${(share * 100).toFixed(share < 0.01 ? 1 : 0)}%`;
}
