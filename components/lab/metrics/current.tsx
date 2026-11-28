"use client";

import {
  MetricsDashboardView,
  type EvalRunDataPoint,
} from "@/components/pipeline/metrics-dashboard";
import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";

/**
 * Variant A: the metrics page as it ships. The real page labels eval-run
 * points with a short date ("Nov 5") rather than a timestamp, so the
 * fixture's ISO dates are formatted the same way before rendering.
 */
export function CurrentMetrics({
  runs,
  evalRuns,
}: {
  runs: MetricRunEntry[];
  evalRuns: EvalRunDataPoint[];
}) {
  const points = evalRuns.map((p) => {
    const t = Date.parse(p.date);
    return Number.isNaN(t)
      ? p
      : {
          ...p,
          date: new Date(t).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          }),
        };
  });
  return <MetricsDashboardView runs={runs} evalRunDataPoints={points} />;
}
