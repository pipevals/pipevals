import { eq, and, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { pipelineRuns, stepResults } from "@/lib/db/pipeline-schema";
import { endIfCancelled } from "./cancelled-run";
import { refreshEvalRunStatus } from "./refresh-eval-run-status";
import { runGraph } from "./run-graph";
import { checkOutput } from "./step-size";
import type { PersistenceAdapter, GraphSnapshot } from "@pipevals/workflow-walker";

/** Step types that resolve organization secrets. */
const SECRET_STEP_TYPES = new Set(["api_request", "sandbox"]);

/**
 * Gives steps that resolve secrets the run's organization. It always comes
 * from the pipeline, overwriting whatever a stored config says, so a config
 * can't name another organization's secrets. The stored snapshot is unchanged.
 */
export function withOrganization(snapshot: GraphSnapshot, organizationId: string): GraphSnapshot {
  return {
    ...snapshot,
    nodes: snapshot.nodes.map((node) =>
      SECRET_STEP_TYPES.has(node.type)
        ? { ...node, config: { ...node.config, organizationId } }
        : node,
    ),
  };
}

/**
 * Each method carries "use step" so the workflow builder places
 * database dependencies (postgres driver, drizzle) in the step bundle
 * rather than the workflow bundle.
 */
export const persistenceAdapter: PersistenceAdapter = {
  async loadRunData(runId: string) {
    "use step";
    const run = await db.query.pipelineRuns.findFirst({
      where: eq(pipelineRuns.id, runId),
      with: {
        pipeline: { columns: { organizationId: true } },
        evalRun: { columns: { graphSnapshot: true } },
      },
    });

    if (!run) throw new Error(`Pipeline run "${runId}" not found`);

    return {
      graphSnapshot: withOrganization(
        runGraph(run, run.evalRun) as GraphSnapshot,
        run.pipeline.organizationId,
      ),
      triggerPayload: (run.triggerPayload ?? {}) as Record<string, unknown>,
    };
  },

  async updateRunStatus(runId: string, status: "running" | "completed" | "failed") {
    "use step";
    const now = new Date();
    const [run] = await db
      .update(pipelineRuns)
      .set({
        status,
        ...(status === "running" ? { startedAt: now } : { completedAt: now }),
      })
      // A cancelled run stays cancelled, whatever finishes after the cancel.
      .where(and(eq(pipelineRuns.id, runId), ne(pipelineRuns.status, "cancelled")))
      .returning({ evalRunId: pipelineRuns.evalRunId });

    // Keep the eval run's status and counters current as its items finish.
    if (status !== "running" && run?.evalRunId) {
      await refreshEvalRunStatus(run.evalRunId);
    }
  },

  async recordStepRunning(runId: string, nodeId: string) {
    "use step";
    await endIfCancelled(runId);
    await db
      .insert(stepResults)
      .values({
        runId,
        nodeId,
        status: "running",
        startedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [stepResults.runId, stepResults.nodeId],
        set: {
          status: "running",
        },
      });
  },

  async recordStepCompleted(
    runId: string,
    nodeId: string,
    input: unknown,
    output: unknown,
    durationMs: number,
  ) {
    "use step";
    // The walker hands an output on only after this. Each step that follows
    // saves it again with its input.
    checkOutput(output);
    await db
      .update(stepResults)
      .set({
        status: "completed",
        input: input as Record<string, unknown>,
        output: output as Record<string, unknown>,
        durationMs: Math.round(durationMs),
        completedAt: new Date(),
      })
      .where(and(eq(stepResults.runId, runId), eq(stepResults.nodeId, nodeId)));
  },

  async recordStepFailed(
    runId: string,
    nodeId: string,
    input: unknown,
    error: unknown,
    durationMs: number,
  ) {
    "use step";
    const serializedError =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: String(error) };

    await db
      .update(stepResults)
      .set({
        status: "failed",
        input: input as Record<string, unknown>,
        error: serializedError,
        durationMs: Math.round(durationMs),
        completedAt: new Date(),
      })
      .where(and(eq(stepResults.runId, runId), eq(stepResults.nodeId, nodeId)));
  },
};
