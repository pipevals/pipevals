import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { evalRunPoints, metricNames, metricRuns } from "@/lib/lab/fixtures";
import { ReleaseCheck } from "../release-check";
import {
  buildTimeline,
  compareByDataset,
  releaseVerdict,
} from "../release-check-data";
import { stubResizeObserver } from "@/components/__tests__/stub-resize-observer";

stubResizeObserver();

/** The fixtures with the latest Support Tickets run made worse. */
const regressed = evalRunPoints.map((p) =>
  p.evalRunId === "eval-f"
    ? { ...p, metrics: { ...p.metrics, accuracy: 0.69, latencyMs: 2150 } }
    : p,
);

describe("compareByDataset", () => {
  test("compares each dataset's latest run with its previous one", () => {
    const [support, general] = compareByDataset(evalRunPoints, metricNames);
    expect(support.datasetName).toBe("Support Tickets");
    expect(support.latest.evalRunId).toBe("eval-f");
    expect(support.previous?.evalRunId).toBe("eval-d");
    expect(general.latest.evalRunId).toBe("eval-e");
    expect(general.previous?.evalRunId).toBe("eval-c");

    const accuracy = support.rows.find((r) => r.name === "accuracy")!;
    expect(accuracy.previous).toBe(0.74);
    expect(accuracy.latest).toBe(0.79);
    expect(accuracy.delta).toBeCloseTo(0.05);
    expect(accuracy.kind).toBe("better");
    expect(accuracy.history.map((h) => h.role)).toEqual([
      "earlier",
      "previous",
      "latest",
    ]);
  });

  test("reads lower latency as better", () => {
    const [support] = compareByDataset(evalRunPoints, metricNames);
    const latency = support.rows.find((r) => r.name === "latencyMs")!;
    expect(latency.delta).toBe(-190);
    expect(latency.kind).toBe("better");
    expect(latency.format.delta(latency.delta!)).toBe("−190 ms");
  });

  test("pads each row's track around its values", () => {
    const [support] = compareByDataset(evalRunPoints, metricNames);
    const accuracy = support.rows.find((r) => r.name === "accuracy")!;
    expect(accuracy.domain[0]).toBeLessThan(0.59);
    expect(accuracy.domain[1]).toBeGreaterThan(0.79);
  });

  test("flags metrics that got worse", () => {
    const [support] = compareByDataset(regressed, metricNames);
    expect(support.regressions.map((r) => r.name)).toEqual([
      "accuracy",
      "latencyMs",
    ]);
  });

  test("has no previous run for a dataset run once", () => {
    const [only] = compareByDataset(evalRunPoints.slice(0, 1), metricNames);
    expect(only.previous).toBeNull();
    expect(only.rows[0].delta).toBeNull();
    expect(only.rows[0].kind).toBeNull();
  });
});

describe("releaseVerdict", () => {
  test("is none without eval runs", () => {
    expect(releaseVerdict([])).toEqual({ kind: "none" });
  });

  test("is single when no dataset has two runs", () => {
    const verdict = releaseVerdict(
      compareByDataset(evalRunPoints.slice(0, 2), metricNames),
    );
    expect(verdict).toEqual({
      kind: "single",
      datasets: ["Support Tickets", "General Knowledge Prompts"],
    });
  });

  test("is clear when nothing got worse", () => {
    expect(
      releaseVerdict(compareByDataset(evalRunPoints, metricNames)).kind,
    ).toBe("clear");
  });

  test("lists the regressions with their dataset", () => {
    const verdict = releaseVerdict(compareByDataset(regressed, metricNames));
    expect(verdict.kind).toBe("regressed");
    if (verdict.kind !== "regressed") return;
    expect(
      verdict.regressions.map((r) => `${r.datasetName}/${r.row.name}`),
    ).toEqual(["Support Tickets/accuracy", "Support Tickets/latencyMs"]);
  });
});

describe("buildTimeline", () => {
  test("is null without runs", () => {
    expect(buildTimeline([])).toBeNull();
  });

  test("summarises durations and failures", () => {
    const model = buildTimeline(metricRuns)!;
    expect(model.runs).toHaveLength(48);
    expect(model.completed).toBe(44);
    expect(model.failed.map((r) => r.id)).toEqual([
      "run-019",
      "run-022",
      "run-038",
      "run-048",
    ]);
    expect(model.p50).toBeGreaterThan(2000);
    expect(model.p95).toBeGreaterThan(model.p50!);
    const longest = Math.max(...metricRuns.map((r) => r.durationMs ?? 0));
    expect(model.yDomain[1]).toBeGreaterThanOrEqual(longest);
    expect(model.yDomain[0]).toBe(0);
  });
});

describe("ReleaseCheck", () => {
  const renderCheck = (runs = metricRuns, evalRuns = evalRunPoints) =>
    render(
      <TooltipProvider>
        <ReleaseCheck
          runs={runs}
          metricNames={metricNames}
          evalRuns={evalRuns}
        />
      </TooltipProvider>,
    );

  test("shows the empty state without runs or eval runs", () => {
    renderCheck([], []);
    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("says there are no regressions on the fixtures", () => {
    renderCheck();
    expect(
      screen.getByRole("heading", {
        name: "No regressions in the latest eval runs",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/run-048/)).toBeInTheDocument();
  });

  test("leads with the regressions when there are some", () => {
    renderCheck(metricRuns, regressed);
    expect(
      screen.getByRole("heading", {
        name: "2 metrics got worse in the latest eval runs",
      }),
    ).toBeInTheDocument();
  });

  test("asks for a second eval run when there is only one", () => {
    renderCheck(metricRuns, evalRunPoints.slice(0, 1));
    expect(
      screen.getByRole("heading", { name: "Nothing to compare yet" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("First run")).toHaveLength(4);
  });

  test("explains eval runs when there are none", () => {
    renderCheck(metricRuns, []);
    expect(
      screen.getByRole("heading", { name: "No eval runs yet" }),
    ).toBeInTheDocument();
  });
});
