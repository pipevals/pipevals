import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { evalRunPoints, metricNames, metricRuns } from "@/lib/lab/fixtures";
import { AnalystGrid, shareLabel } from "../analyst-grid";
import {
  buildDistributions,
  buildHeatmap,
  evalRunTable,
  histogram,
  rankBins,
  stepDurations,
  summarizeRuns,
} from "../analyst-grid-data";

describe("rankBins", () => {
  test("puts the best runs in the top bin", () => {
    expect(rankBins([0.1, 0.4, 0.2, 0.3], "higher")).toEqual([0, 3, 1, 2]);
  });

  test("ranks lower-is-better metrics the other way round", () => {
    expect(rankBins([100, 400, 200, 300], "lower")).toEqual([3, 0, 2, 1]);
  });

  test("keeps gaps and gives ties one bin", () => {
    expect(rankBins([0.5, null, 0.5, 0.9], "higher")).toEqual([1, null, 1, 3]);
  });
});

describe("buildHeatmap", () => {
  test("is null without runs", () => {
    expect(buildHeatmap([], metricNames)).toBeNull();
  });

  test("has a column per run and a row per metric", () => {
    const heatmap = buildHeatmap(metricRuns, metricNames)!;
    expect(heatmap.columns).toHaveLength(48);
    expect(heatmap.rows.map((r) => r.name)).toEqual(metricNames);
    const failed = heatmap.columns.findIndex((c) => c.runId === "run-019");
    expect(heatmap.columns[failed].status).toBe("failed");
    expect(heatmap.rows[0].values[failed]).toBeNull();
    expect(heatmap.rows[0].bins[failed]).toBeNull();
  });

  test("marks the shift column on the metrics that shifted", () => {
    const heatmap = buildHeatmap(metricRuns, metricNames)!;
    const [accuracy, relevance, judge, latency] = heatmap.rows;
    const column = heatmap.columns.findIndex((c) => c.runId === "run-024");
    expect(accuracy.shiftColumn).toBe(column);
    expect(relevance.shiftColumn).toBe(column);
    expect(judge.shiftColumn).toBe(column);
    expect(latency.shiftColumn).toBeNull();
  });

  test("labels the first run of each week", () => {
    const { weekStarts } = buildHeatmap(metricRuns, metricNames)!;
    expect(weekStarts[0].column).toBe(0);
    expect(weekStarts).toHaveLength(4);
    const columns = weekStarts.map((w) => w.column);
    expect([...columns].sort((a, b) => a - b)).toEqual(columns);
  });
});

describe("histogram", () => {
  const points = [0.52, 0.55, 0.61, 0.64, 0.78, 0.8].map((value, i) => ({
    t: i,
    value,
  }));

  test("covers the values with bins of a round width", () => {
    const bins = histogram(points, null, 6);
    expect(bins[0].x0).toBe(0.5);
    expect(bins[0].x1 - bins[0].x0).toBeCloseTo(0.05);
    expect(bins[bins.length - 1].x1).toBeGreaterThanOrEqual(0.8);
    expect(bins.reduce((n, b) => n + b.before + b.after, 0)).toBe(6);
  });

  test("puts the maximum in the last bin", () => {
    const bins = histogram(points, null, 6);
    expect(bins[bins.length - 1].before).toBeGreaterThan(0);
  });

  test("splits the counts at the shift", () => {
    const bins = histogram(points, 4, 6);
    expect(bins.reduce((n, b) => n + b.before, 0)).toBe(4);
    expect(bins.reduce((n, b) => n + b.after, 0)).toBe(2);
  });

  // An API can answer any number, and the sums go wrong near the two ends of
  // what a number can hold.
  const { MAX_VALUE, MIN_VALUE } = Number;
  const next = (value: number) => value * (1 + Number.EPSILON);
  test.each([
    [[-1e308, 1e308]],
    [[-MAX_VALUE, MAX_VALUE]],
    [[MAX_VALUE, MAX_VALUE]],
    [[-MAX_VALUE]],
    [[MIN_VALUE, MIN_VALUE]],
    [[0, MIN_VALUE]],
    [[-MIN_VALUE, MIN_VALUE]],
    [[0, 1e-320, 2e-320]],
    [[1e300, next(1e300)]],
    [[-1e300, -next(1e300)]],
    [[1e16, 1e16 + 2]],
    [[1, 1e308]],
    [[1e-300, 1e300]],
  ])("counts all of %j in at most 10 bins", (values) => {
    const bins = histogram(
      values.map((value, t) => ({ t, value })),
      1,
    );
    expect(bins.length).toBeGreaterThan(0);
    expect(bins.length).toBeLessThanOrEqual(10);
    expect(bins.reduce((n, b) => n + b.before + b.after, 0)).toBe(values.length);
    expect(bins.some((b) => Number.isNaN(b.x0) || Number.isNaN(b.x1))).toBe(false);
  });

  test("is empty without values", () => {
    expect(histogram([], null)).toEqual([]);
  });
});

describe("buildDistributions", () => {
  test("splits a shifted metric and leaves a steady one whole", () => {
    const [accuracy, , , latency] = buildDistributions(buildHeatmap(metricRuns, metricNames)!);
    const after = accuracy.bins.reduce((n, b) => n + b.after, 0);
    const before = accuracy.bins.reduce((n, b) => n + b.before, 0);
    expect(before + after).toBe(44);
    expect(after).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(0);
    expect(latency.shift).toBeNull();
    expect(latency.bins.every((b) => b.after === 0)).toBe(true);
  });
});

describe("shareLabel", () => {
  test("keeps a tiny share visible as under 0.1%", () => {
    expect(shareLabel(0.0005)).toBe("<0.1%");
    expect(shareLabel(0)).toBe("0.0%");
    expect(shareLabel(0.004)).toBe("0.4%");
    expect(shareLabel(0.63)).toBe("63%");
  });
});

describe("stepDurations", () => {
  test("summarises each step in pipeline order", () => {
    const steps = stepDurations(metricRuns);
    expect(steps.map((s) => s.label)).toEqual(["Generate", "Judge", "Capture metrics"]);
    expect(steps[0].count).toBe(48);
    expect(steps[1].count).toBe(44);
    expect(steps[2].p50).toBe(3);
    expect(steps[0].p95).toBeGreaterThan(steps[0].p50);
    expect(steps.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
  });

  test("skips steps that never recorded a duration", () => {
    const runs = metricRuns.slice(0, 2).map((r) => ({
      ...r,
      steps: [{ label: "Review", durationMs: null }],
    }));
    expect(stepDurations(runs)).toEqual([]);
  });
});

describe("evalRunTable", () => {
  test("lists eval runs newest first against their dataset's previous", () => {
    const rows = evalRunTable(evalRunPoints, metricNames);
    expect(rows.map((r) => r.evalRunId)).toEqual([
      "eval-f",
      "eval-e",
      "eval-d",
      "eval-c",
      "eval-b",
      "eval-a",
    ]);
    const latency = rows[0].cells.find((c) => c.name === "latencyMs")!;
    expect(latency.delta).toBe(-190);
    expect(latency.kind).toBe("better");
    expect(rows[4].first).toBe(true);
    expect(rows[4].cells[0].delta).toBeNull();
  });
});

describe("summarizeRuns", () => {
  test("counts outcomes and duration percentiles", () => {
    const summary = summarizeRuns(metricRuns);
    expect(summary).toMatchObject({
      total: 48,
      completed: 44,
      failed: 4,
      cancelled: 0,
    });
    expect(summary.completionRate).toBeCloseTo(44 / 48);
    expect(summary.p95).toBeGreaterThan(summary.p50!);
  });
});

describe("AnalystGrid", () => {
  test.each([
    [-1e308, 1e308],
    [5e-324, 5e-324],
  ])("draws runs that captured %d and %d", (...scores) => {
    const runs = scores.map((accuracy, i) => ({ ...metricRuns[i], metrics: { accuracy } }));
    render(<AnalystGrid runs={runs} metricNames={["accuracy"]} evalRuns={[]} />);
    expect(screen.getByRole("heading", { name: "Distributions" })).toBeInTheDocument();
  });

  test("shows the empty state without runs", () => {
    render(<AnalystGrid runs={[]} metricNames={metricNames} evalRuns={[]} />);
    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("renders a grid cell per run and metric", () => {
    render(<AnalystGrid runs={metricRuns} metricNames={metricNames} evalRuns={evalRunPoints} />);
    // A status row plus four metric rows.
    expect(screen.getAllByRole("gridcell")).toHaveLength(48 * 5);
    expect(screen.getByText("91.7%")).toBeInTheDocument();
  });

  test("explains eval runs when there are none", () => {
    render(<AnalystGrid runs={metricRuns} metricNames={metricNames} evalRuns={[]} />);
    expect(screen.getByText(/^No eval runs yet/)).toBeInTheDocument();
  });

  test("asks for a second eval run when each dataset has one", () => {
    render(
      <AnalystGrid
        runs={metricRuns}
        metricNames={metricNames}
        evalRuns={evalRunPoints.slice(0, 1)}
      />,
    );
    expect(screen.getByText(/Each dataset has one eval run so far/)).toBeInTheDocument();
  });
});
