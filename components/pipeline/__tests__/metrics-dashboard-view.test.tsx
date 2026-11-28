import { describe, expect, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import { stubResizeObserver } from "@/components/__tests__/stub-resize-observer";
import { MetricsDashboardView, numericMetricNames } from "../metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";

stubResizeObserver();

function run(overrides: Partial<MetricRunEntry>): MetricRunEntry {
  return {
    id: "run",
    status: "completed",
    createdAt: "2026-11-01T09:00:00Z",
    durationMs: 2000,
    metrics: {},
    steps: [],
    evalRunId: null,
    ...overrides,
  };
}

describe("numericMetricNames", () => {
  test("keeps metrics with a finite number in some run, sorted", () => {
    const runs = [
      run({ metrics: { score: 0.5, label: "good" } }),
      run({ metrics: { accuracy: Number.NaN, passed: true } }),
      run({ metrics: { accuracy: 0.9 } }),
    ];
    expect(numericMetricNames(runs)).toEqual(["accuracy", "score"]);
  });
});

describe("MetricsDashboardView", () => {
  test("shows the empty state when there are no runs", () => {
    render(<MetricsDashboardView runs={[]} evalRunDataPoints={[]} />);

    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("shows the run figures and a heatmap row per numeric metric", () => {
    const runs = [
      run({ id: "a", metrics: { score: 0.5, label: "x" }, durationMs: 1000 }),
      run({
        id: "b",
        createdAt: "2026-11-02T09:00:00Z",
        metrics: { score: 1 },
        durationMs: 3000,
      }),
      run({
        id: "c",
        createdAt: "2026-11-03T09:00:00Z",
        status: "failed",
        durationMs: null,
      }),
    ];

    render(<MetricsDashboardView runs={runs} evalRunDataPoints={[]} />);

    expect(screen.getByText("Runs").nextSibling).toHaveTextContent("3");
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    const grid = screen.getByRole("grid", { name: "1 metrics across 3 runs" });
    expect(
      within(grid).getByRole("rowheader", { name: "Score" }),
    ).toBeInTheDocument();
  });

  test("compares eval runs by their ISO dates", () => {
    const runs = [run({ id: "a", metrics: { score: 0.5 } })];
    const points = [
      {
        evalRunId: "e2",
        datasetName: "Support",
        date: "2026-11-05T15:00:00.000Z",
        metrics: { score: 0.8 },
      },
      {
        evalRunId: "e1",
        datasetName: "Support",
        date: "2026-11-05T09:00:00.000Z",
        metrics: { score: 0.6 },
      },
    ];

    render(<MetricsDashboardView runs={runs} evalRunDataPoints={points} />);

    expect(screen.getByText("+0.20")).toBeInTheDocument();
  });
});
