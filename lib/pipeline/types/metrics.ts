export interface MetricRunEntry {
  id: string;
  status: string;
  createdAt: string;
  durationMs: number | null;
  metrics: Record<string, unknown>;
  steps: { label: string; durationMs: number | null }[];
  evalRunId: string | null;
}

export interface MetricsResponse {
  runs: MetricRunEntry[];
}

/**
 * Compute the mean of each numeric metric across a set of metric entries.
 * Only entries with status "completed" are included.
 */
export function aggregateMetrics(
  entries: Pick<MetricRunEntry, "status" | "metrics">[],
): Record<string, number> {
  // A metric's name is any text. In a plain object `constructor` would already be there.
  const sums = new Map<string, { sum: number; count: number }>();

  for (const entry of entries) {
    if (entry.status !== "completed") continue;
    for (const [name, value] of Object.entries(entry.metrics)) {
      if (typeof value !== "number") continue;
      const { sum, count } = sums.get(name) ?? { sum: 0, count: 0 };
      sums.set(name, { sum: sum + value, count: count + 1 });
    }
  }

  return Object.fromEntries(Array.from(sums, ([name, { sum, count }]) => [name, sum / count]));
}
