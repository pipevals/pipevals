import { describe, expect, test } from "bun:test";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import {
  DAY_MS,
  classifyChange,
  comparePeriods,
  dayDomain,
  dayTicks,
  detectJointShift,
  detectShift,
  findMetricShifts,
  listLabel,
  metricDirection,
  metricFormat,
  metricLabel,
  niceScale,
  quantile,
  rangeLabel,
  trailingMean,
  windowLabel,
} from "../metric-shaping";

function run(
  createdAt: string,
  metrics: Record<string, unknown>,
  status = "completed",
): MetricRunEntry {
  return {
    id: createdAt,
    status,
    createdAt,
    durationMs: 1000,
    metrics,
    steps: [],
    evalRunId: null,
  };
}

describe("metric naming", () => {
  test("labels camelCase and snake_case names in sentence case", () => {
    expect(metricLabel("judgeScore")).toBe("Judge score");
    expect(metricLabel("accuracy")).toBe("Accuracy");
    expect(metricLabel("latencyMs")).toBe("Latency");
    expect(metricLabel("first_token_ms")).toBe("First token");
    expect(metricLabel("BLEU")).toBe("BLEU");
  });

  test("knows which metrics improve when they go down", () => {
    expect(metricDirection("accuracy")).toBe("higher");
    expect(metricDirection("judgeScore")).toBe("higher");
    expect(metricDirection("latencyMs")).toBe("lower");
    expect(metricDirection("costUsd")).toBe("lower");
    expect(metricDirection("items")).toBe("higher");
  });
});

describe("metricFormat", () => {
  test("formats durations with units", () => {
    const f = metricFormat("latencyMs", [900, 2400]);
    expect(f.value(850)).toBe("850 ms");
    expect(f.value(1870)).toBe("1.87 s");
    expect(f.delta(-190)).toBe("−190 ms");
    expect(f.tick(2000)).toBe("2 s");
    expect(f.tick(0)).toBe("0");
  });

  test("uses two decimals for small scores and signs deltas", () => {
    const f = metricFormat("accuracy", [0.55, 0.9]);
    expect(f.value(0.7812)).toBe("0.78");
    expect(f.delta(0.13)).toBe("+0.13");
    expect(f.delta(-0.05)).toBe("−0.05");
    expect(f.delta(0)).toBe("±0.00");
  });

  test("drops decimals for large values", () => {
    expect(metricFormat("tokens", [1200, 4800]).value(1234.5)).toBe("1,235");
  });
});

describe("statistics", () => {
  test("quantile interpolates between ranks", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([5], 0.95)).toBe(5);
    expect(quantile([], 0.5)).toBeNull();
  });

  test("trailingMean averages the last values at each point", () => {
    expect(trailingMean([1, 2, 3, 4, 5], 3)).toEqual([1, 1.5, 2, 3, 4]);
  });

  test("niceScale covers the values with round ticks", () => {
    const { domain, ticks } = niceScale([0.55, 0.91], 3);
    expect(domain[0]).toBeLessThanOrEqual(0.55);
    expect(domain[1]).toBeGreaterThanOrEqual(0.91);
    expect(ticks).toEqual([0.4, 0.6, 0.8, 1]);
  });
});

describe("classifyChange", () => {
  test("reads direction against what the metric wants", () => {
    expect(classifyChange("higher", 0.74, 0.79)).toBe("better");
    expect(classifyChange("higher", 0.79, 0.74)).toBe("worse");
    expect(classifyChange("lower", 1890, 1700)).toBe("better");
    expect(classifyChange("lower", 1700, 1890)).toBe("worse");
  });

  test("treats changes under the tolerance as flat", () => {
    expect(classifyChange("higher", 0.8, 0.804)).toBe("flat");
    expect(classifyChange("higher", 0.8, 0.804, 0.001)).toBe("better");
  });
});

describe("detectShift", () => {
  test("finds a step change in level", () => {
    const values = [
      0.6, 0.62, 0.58, 0.61, 0.59, 0.6, 0.63, 0.78, 0.8, 0.77, 0.79, 0.81, 0.78,
    ];
    const shift = detectShift(values);
    expect(shift?.index).toBe(7);
    expect(shift?.before).toBeCloseTo(0.604, 3);
    expect(shift?.after).toBeCloseTo(0.788, 3);
  });

  test("ignores noise without a change in level", () => {
    const values = [0.6, 0.7, 0.55, 0.68, 0.62, 0.66, 0.58, 0.69, 0.61, 0.64];
    expect(detectShift(values)).toBeNull();
  });

  test("needs enough values on both sides", () => {
    expect(detectShift([0.1, 0.1, 0.9, 0.9])).toBeNull();
  });
});

describe("detectJointShift", () => {
  // Both series jump at index 6; the first has a noisy high value at 5 that
  // would pull a single-series split one run early.
  const a = [0.6, 0.61, 0.59, 0.6, 0.62, 0.7, 0.8, 0.79, 0.81, 0.8, 0.82];
  const b = [0.5, 0.52, 0.49, 0.51, 0.5, 0.5, 0.7, 0.71, 0.69, 0.7, 0.72];
  const flat = [3, 3.1, 2.9, 3, 3.05, 2.95, 3, 3.1, 2.9, 3, 3.02];

  test("finds the split the series share", () => {
    const joint = detectJointShift([a, b, flat]);
    expect(joint?.index).toBe(6);
    expect(joint?.shifts[0]?.after).toBeCloseTo(0.804, 3);
    expect(joint?.shifts[1]).not.toBeNull();
  });

  test("reports no shift for a series that stays level", () => {
    expect(detectJointShift([a, b, flat])?.shifts[2]).toBeNull();
  });

  test("is null when nothing shifts", () => {
    expect(detectJointShift([flat, flat])).toBeNull();
  });
});

describe("findMetricShifts", () => {
  const values = [
    [0.6, 0.5],
    [0.61, 0.52],
    [0.59, 0.49],
    [0.6, 0.51],
    [0.7, 0.5],
    [0.8, 0.7],
    [0.79, 0.71],
    [0.81, 0.69],
    [0.8, 0.7],
    [0.82, 0.72],
  ];
  const runs = values.map(([accuracy, relevance], i) =>
    run(`2026-11-${String(i + 10).padStart(2, "0")}T12:00:00Z`, {
      accuracy,
      relevance,
      latencyMs: 1500 + (i % 2) * 300,
    }),
  );

  test("dates a shared shift by the first run after it", () => {
    const shifts = findMetricShifts(runs, [
      "accuracy",
      "relevance",
      "latencyMs",
    ]);
    expect(shifts.get("accuracy")?.runId).toBe("2026-11-15T12:00:00Z");
    expect(shifts.get("relevance")?.runId).toBe("2026-11-15T12:00:00Z");
    expect(shifts.get("accuracy")?.kind).toBe("better");
    expect(shifts.get("latencyMs")).toBeNull();
  });

  test("calls a rise in latency worse", () => {
    const slower = runs.map((r, i) => ({
      ...r,
      metrics: { latencyMs: i < 5 ? 1500 + (i % 2) * 20 : 2400 + (i % 2) * 20 },
    }));
    expect(findMetricShifts(slower, ["latencyMs"]).get("latencyMs")?.kind).toBe(
      "worse",
    );
  });
});

describe("comparePeriods", () => {
  const end = Date.parse("2026-11-28T00:00:00Z");
  const runs = [
    run("2026-11-10T12:00:00Z", { accuracy: 0.5 }), // outside both windows
    run("2026-11-15T12:00:00Z", { accuracy: 0.6 }),
    run("2026-11-18T12:00:00Z", { accuracy: 0.7 }),
    run("2026-11-22T12:00:00Z", { accuracy: 0.8 }),
    run("2026-11-27T12:00:00Z", { accuracy: 0.9 }),
    run("2026-11-27T13:00:00Z", {}, "failed"),
  ];

  test("compares the last days with the days before", () => {
    const p = comparePeriods(runs, "accuracy", end, 7);
    expect(p.current.mean).toBeCloseTo(0.85);
    expect(p.current.count).toBe(2);
    expect(p.previous.mean).toBeCloseTo(0.65);
    expect(p.delta).toBeCloseTo(0.2);
    expect(p.kind).toBe("better");
  });

  test("has no delta when a window has no values", () => {
    const p = comparePeriods(runs.slice(3), "accuracy", end, 7);
    expect(p.previous.count).toBe(0);
    expect(p.delta).toBeNull();
    expect(p.kind).toBeNull();
  });

  test("calls a difference inside the run-to-run noise flat", () => {
    const noisy = [
      run("2026-11-14T12:00:00Z", { accuracy: 0.5 }),
      run("2026-11-17T12:00:00Z", { accuracy: 0.9 }),
      run("2026-11-19T12:00:00Z", { accuracy: 0.6 }),
      run("2026-11-22T12:00:00Z", { accuracy: 0.95 }),
      run("2026-11-24T12:00:00Z", { accuracy: 0.55 }),
      run("2026-11-26T12:00:00Z", { accuracy: 0.7 }),
    ];
    const p = comparePeriods(noisy, "accuracy", end, 7);
    expect(p.delta).toBeCloseTo(0.0667, 3);
    expect(p.kind).toBe("flat");
  });

  test("does not compare against a period the runs only partly reach", () => {
    // The first run is two days into the previous week.
    const young = runs
      .slice(1)
      .map((r, i) =>
        i === 0 ? { ...r, createdAt: "2026-11-16T12:00:00Z" } : r,
      );
    const p = comparePeriods(young, "accuracy", end, 7);
    expect(p.covered).toBe(false);
    expect(p.previous.mean).toBeNull();
    expect(p.delta).toBeNull();
    expect(p.current.mean).toBeCloseTo(0.85);
  });
});

describe("dates", () => {
  test("dayDomain widens to whole days and dayTicks steps through it", () => {
    const [start, end] = dayDomain([
      Date.parse("2026-11-01T09:15:00Z"),
      Date.parse("2026-11-27T17:26:00Z"),
    ]);
    expect(start).toBe(Date.parse("2026-11-01T00:00:00Z"));
    expect(end).toBe(Date.parse("2026-11-28T00:00:00Z"));
    const ticks = dayTicks(start, end, 7);
    expect(ticks).toHaveLength(4);
    expect(ticks[1] - ticks[0]).toBe(7 * DAY_MS);
  });

  test("rangeLabel shortens ranges inside one month", () => {
    const utc = { timeZone: "UTC" };
    expect(
      rangeLabel(
        Date.parse("2026-11-21T00:00:00Z"),
        Date.parse("2026-11-27T00:00:00Z"),
        utc,
      ),
    ).toBe("Nov 21–27");
    expect(
      rangeLabel(
        Date.parse("2026-10-30T00:00:00Z"),
        Date.parse("2026-11-05T00:00:00Z"),
        utc,
      ),
    ).toBe("Oct 30 – Nov 5");
  });

  test("windowLabel names the days between two midnights", () => {
    expect(
      windowLabel(
        Date.parse("2026-11-21T00:00:00Z"),
        Date.parse("2026-11-28T00:00:00Z"),
        { timeZone: "UTC" },
      ),
    ).toBe("Nov 21–27");
  });

  test("listLabel joins with commas and a final and", () => {
    expect(listLabel(["A"])).toBe("A");
    expect(listLabel(["A", "B"])).toBe("A and B");
    expect(listLabel(["A", "B", "C"])).toBe("A, B and C");
  });
});
