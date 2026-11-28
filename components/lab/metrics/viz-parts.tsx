"use client";

// Small pieces the metrics-page variants share: theme-aware chart colours,
// change icons, a width hook for plain-SVG charts, the table view and the
// empty state.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ChartLineData02Icon,
  CheckmarkCircle02Icon,
  MinusSignCircleIcon,
} from "@hugeicons/core-free-icons";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import {
  dateTimeLabel,
  formatDuration,
  metricFormat,
  metricLabel,
  numericMetric,
  parseTime,
  sortByTime,
  type ChangeKind,
} from "./metric-shaping";

/**
 * Chart colours as CSS variables, picked per theme from the app's blue
 * `--chart-*` ramp. The accent is one step lighter in dark mode so it keeps
 * its contrast on the dark card; the heat ramp runs from the surface towards
 * the far end in both themes (light to dark on light, dark to light on dark).
 */
export const VIZ_VARS = [
  "[--viz-accent:var(--chart-3)] dark:[--viz-accent:var(--chart-2)]",
  "[--viz-heat-0:var(--chart-1)] [--viz-heat-1:var(--chart-2)] [--viz-heat-2:var(--chart-3)] [--viz-heat-3:var(--chart-5)]",
  "dark:[--viz-heat-0:var(--chart-5)] dark:[--viz-heat-1:var(--chart-3)] dark:[--viz-heat-2:var(--chart-2)] dark:[--viz-heat-3:var(--chart-1)]",
].join(" ");

export const HEAT_VARS = [
  "var(--viz-heat-0)",
  "var(--viz-heat-1)",
  "var(--viz-heat-2)",
  "var(--viz-heat-3)",
] as const;

export const CHANGE_WORDS: Record<ChangeKind, string> = {
  better: "Better",
  worse: "Worse",
  flat: "No clear change",
};

/** Status icon for a change: a shape per verdict, so colour is never alone. */
export function ChangeIcon({
  kind,
  size = 14,
  className,
}: {
  kind: ChangeKind;
  size?: number;
  className?: string;
}) {
  const icon =
    kind === "better"
      ? CheckmarkCircle02Icon
      : kind === "worse"
        ? Alert02Icon
        : MinusSignCircleIcon;
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      aria-hidden
      className={cn(
        "shrink-0",
        kind === "better" && "text-pass",
        kind === "worse" && "text-destructive",
        kind === "flat" && "text-muted-foreground",
        className,
      )}
    />
  );
}

/** Measures an element's content width, for charts drawn in plain SVG. */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The floating readout charts show on hover and keyboard focus. */
export function TooltipCard({
  className,
  children,
  style,
}: {
  className?: string;
  children: ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={cn(
        "pointer-events-none grid min-w-36 gap-1 rounded-md bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  );
}

/** A "Show table" switch that reveals a chart's table view. */
export function TableToggle({
  open,
  onToggle,
  controls,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      {open ? "Hide table" : "Show table"}
    </Button>
  );
}

/** Every run with its status, duration and metric values, newest first. */
export function RunsTable({
  id,
  runs,
  metricNames,
}: {
  id: string;
  runs: MetricRunEntry[];
  metricNames: string[];
}) {
  const formats = new Map(
    metricNames.map((name) => [
      name,
      metricFormat(
        name,
        runs
          .map((r) => numericMetric(r, name))
          .filter((v): v is number => v != null),
      ),
    ]),
  );
  const rows = sortByTime(runs).reverse();
  return (
    <div id={id} className="max-h-80 overflow-auto rounded-md border">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow>
            <TableHead>Run</TableHead>
            <TableHead>Started</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Duration</TableHead>
            {metricNames.map((name) => (
              <TableHead key={name} className="text-right">
                {metricLabel(name)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((run) => {
            const t = parseTime(run.createdAt);
            return (
              <TableRow key={run.id}>
                <TableCell className="font-mono">{run.id}</TableCell>
                <TableCell className="tabular-nums">
                  {t != null ? dateTimeLabel(t) : "—"}
                </TableCell>
                <TableCell
                  className={cn(
                    "capitalize",
                    run.status === "failed" && "text-destructive",
                  )}
                >
                  {run.status}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {run.durationMs != null
                    ? formatDuration(run.durationMs)
                    : "—"}
                </TableCell>
                {metricNames.map((name) => {
                  const v = numericMetric(run, name);
                  return (
                    <TableCell key={name} className="text-right tabular-nums">
                      {v != null ? formats.get(name)!.value(v) : "—"}
                    </TableCell>
                  );
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** The empty state every variant shows before a pipeline has runs. */
export function NoRunsYet({ className }: { className?: string }) {
  return (
    <Empty className={cn("py-12", className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HugeiconsIcon icon={ChartLineData02Icon} size={24} aria-hidden />
        </EmptyMedia>
        <EmptyTitle>No metrics yet</EmptyTitle>
        <EmptyDescription>
          Run this pipeline, or run it against a dataset, and its metrics show
          up here.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
