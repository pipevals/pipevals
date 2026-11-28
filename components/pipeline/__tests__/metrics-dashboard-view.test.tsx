import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { MetricsDashboardView } from "../metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";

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

describe("MetricsDashboardView", () => {
  test("shows the empty state when there are no runs", () => {
    render(<MetricsDashboardView runs={[]} evalRunDataPoints={[]} />);

    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("shows the stat cards for the given runs", () => {
    const runs = [
      run({ id: "a", metrics: { score: 0.5 }, durationMs: 1000 }),
      run({ id: "b", metrics: { score: 1 }, durationMs: 3000 }),
      run({ id: "c", status: "failed", durationMs: null }),
    ];

    render(<MetricsDashboardView runs={runs} evalRunDataPoints={[]} />);

    expect(screen.getByText("Total Runs")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    expect(screen.getByText("Avg score")).toBeInTheDocument();
    expect(screen.getByText("0.7500")).toBeInTheDocument();
    expect(screen.getByText("2.0s")).toBeInTheDocument();
  });
});
