import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { CurrentMetrics } from "../current";
import { metricRuns } from "@/lib/lab/fixtures";

describe("CurrentMetrics", () => {
  test("shows the shipped empty state without runs", () => {
    render(<CurrentMetrics runs={[]} evalRuns={[]} />);
    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("renders the shipped stat cards for the fixture runs", () => {
    render(<CurrentMetrics runs={metricRuns} evalRuns={[]} />);
    expect(screen.getByText("48")).toBeInTheDocument();
    expect(screen.getByText("91.7%")).toBeInTheDocument();
    expect(screen.getByText("Avg accuracy")).toBeInTheDocument();
  });
});
