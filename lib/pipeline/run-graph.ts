import type { evalRuns, pipelineRuns } from "@/lib/db/pipeline-schema";

type StoredGraph = typeof pipelineRuns.$inferSelect.graphSnapshot;

/**
 * The graph that a run executes. An eval run stores it once for all of its
 * runs. Other runs have their own, and so do the runs of older eval runs.
 */
export function runGraph(
  run: { graphSnapshot: StoredGraph },
  evalRun: Pick<typeof evalRuns.$inferSelect, "graphSnapshot"> | null | undefined,
): StoredGraph {
  return run.graphSnapshot ?? evalRun?.graphSnapshot ?? null;
}
