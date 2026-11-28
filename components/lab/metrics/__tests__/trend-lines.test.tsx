import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { evalRunPoints, metricNames, metricRuns } from "@/lib/lab/fixtures";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import { TrendLines } from "../trend-lines";
import { buildTrendModel, summarizeShifts } from "../trend-lines-data";
import { stubResizeObserver } from "@/components/__tests__/stub-resize-observer";

stubResizeObserver();

const utc = { timeZone: "UTC" };

describe("buildTrendModel", () => {
  test("is null without runs", () => {
    expect(buildTrendModel([], metricNames, evalRunPoints)).toBeNull();
  });

  test("builds one track per metric with its own scale", () => {
    const model = buildTrendModel(metricRuns, metricNames, evalRunPoints)!;
    expect(model.tracks.map((t) => t.name)).toEqual(metricNames);
    const accuracy = model.tracks[0];
    const latency = model.tracks[3];
    expect(accuracy.points).toHaveLength(44);
    expect(accuracy.yDomain[1]).toBeLessThanOrEqual(1);
    expect(latency.yDomain[1]).toBeGreaterThan(1000);
  });

  test("places eval-run means on the tracks at their dates", () => {
    const model = buildTrendModel(metricRuns, metricNames, evalRunPoints)!;
    const marks = model.tracks[0].evalMarks;
    expect(marks).toHaveLength(6);
    expect(marks[0]).toMatchObject({
      evalRunId: "eval-a",
      value: 0.63,
      datasetName: "General Knowledge Prompts",
    });
  });

  test("finds the shared shift after the prompt change", () => {
    const model = buildTrendModel(metricRuns, metricNames, evalRunPoints, utc)!;
    const [accuracy, relevance, judge, latency] = model.tracks;
    const changeDay = Date.parse("2026-11-14T00:00:00Z");
    for (const track of [accuracy, relevance, judge]) {
      expect(track.shift?.kind).toBe("better");
      expect(track.shift!.t).toBeGreaterThan(changeDay);
      expect(track.shift!.t).toBe(accuracy.shift!.t);
    }
    expect(accuracy.shift!.after - accuracy.shift!.before).toBeGreaterThan(0.1);
    expect(latency.shift).toBeNull();
    expect(model.summary.title).toBe("Quality is up since Nov 14");
    expect(model.summary.detail).toBe(
      "Accuracy, relevance and judge score improved on Nov 14. Latency shows no clear shift.",
    );
  });

  test("compares the last 7 days with the 7 before", () => {
    const model = buildTrendModel(metricRuns, metricNames, evalRunPoints)!;
    const latency = model.tracks[3].period;
    // Latency rose week over week, but by less than its run-to-run noise.
    expect(latency.delta).toBeGreaterThan(0);
    expect(latency.kind).toBe("flat");
    expect(latency.current.end).toBe(model.xDomain[1]);
    expect(model.xDomain[1]).toBeGreaterThan(model.latest);
  });

  test("counts failures for the outcome track", () => {
    const model = buildTrendModel(metricRuns, metricNames, [])!;
    expect(model.counts).toEqual({
      total: 48,
      completed: 44,
      failed: 4,
      other: 0,
    });
    expect(model.outcomes.filter((o) => o.status === "failed")).toHaveLength(4);
  });

  test("keeps the outcome track when no run captured a metric", () => {
    const failed: MetricRunEntry[] = metricRuns
      .slice(0, 3)
      .map((r) => ({ ...r, status: "failed", metrics: {} }));
    const model = buildTrendModel(failed, metricNames, [])!;
    expect(model.tracks).toHaveLength(0);
    expect(model.counts.failed).toBe(3);
    expect(model.summary.title).toBe("No metrics captured yet");
  });

  test("reports no shift and no week-on-week change for a young pipeline", () => {
    const model = buildTrendModel(
      metricRuns.slice(0, 14),
      metricNames,
      evalRunPoints.slice(0, 1),
    )!;
    expect(model.summary.title).toBe("No clear shift in quality");
    for (const track of model.tracks) {
      expect(track.shift).toBeNull();
      expect(track.period.covered).toBe(false);
      expect(track.period.delta).toBeNull();
      expect(track.period.current.mean).not.toBeNull();
    }
  });
});

describe("summarizeShifts", () => {
  const t = Date.parse("2026-11-20T12:00:00Z");
  const shift = (kind: "better" | "worse") => ({
    t,
    before: 1,
    after: 2,
    kind,
  });

  test("says when nothing moved", () => {
    expect(
      summarizeShifts([{ label: "Accuracy", shift: null }], utc).title,
    ).toBe("No clear shift in quality");
  });

  test("says when quality went down", () => {
    expect(
      summarizeShifts([{ label: "Accuracy", shift: shift("worse") }], utc)
        .title,
    ).toBe("Quality is down since Nov 20");
  });

  test("calls mixed shifts mixed", () => {
    const summary = summarizeShifts(
      [
        { label: "Accuracy", shift: shift("better") },
        { label: "Latency", shift: shift("worse") },
      ],
      utc,
    );
    expect(summary.title).toBe("Quality is mixed since Nov 20");
    expect(summary.detail).toBe(
      "Accuracy improved on Nov 20. Latency got worse on Nov 20.",
    );
  });
});

describe("TrendLines", () => {
  test("shows the empty state without runs", () => {
    render(<TrendLines runs={[]} metricNames={metricNames} evalRuns={[]} />);
    expect(screen.getByText("No metrics yet")).toBeInTheDocument();
  });

  test("leads with the trend headline", () => {
    render(
      <TrendLines
        runs={metricRuns}
        metricNames={metricNames}
        evalRuns={evalRunPoints}
      />,
    );
    expect(
      screen.getByRole("heading", { name: /^Quality is up since/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("Eval run mean")).toBeInTheDocument();
  });

  test("drops the eval-run legend when there are no eval runs", () => {
    render(
      <TrendLines runs={metricRuns} metricNames={metricNames} evalRuns={[]} />,
    );
    expect(screen.queryByText("Eval run mean")).not.toBeInTheDocument();
    expect(screen.getByText("44 of 48 completed")).toBeInTheDocument();
  });
});
