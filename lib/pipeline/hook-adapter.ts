import { eq, and, ne, or, sql } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/lib/db";
import { user } from "@/lib/db/auth-schema";
import { pipelineRuns, stepResults, tasks } from "@/lib/db/pipeline-schema";
import type { HookAdapter, StepInput, WalkerNode } from "@pipevals/workflow-walker";
import type { HumanReviewConfig } from "./types";
import { RUN_CANCELLED } from "./cancelled-run";
import { hasTooManyScores, MAX_REVIEWERS, MAX_SCORES, reviewerCount } from "./human-review-limits";
import { isRubric } from "./read-config";
import { jsonSize, MAX_STEP_SIZE } from "./step-size";
import { recordStepAwaitingReview } from "./walker/step-recorder";
import { reviewHook, type ReviewHookPayload } from "./walker/review-hook";
import { aggregateReviews, resolveDisplayData } from "./walker/human-review";

/** For what the tasks of one review step hold together. They are saved in one statement. */
const MAX_TASKS_SIZE = 10 * MAX_STEP_SIZE;

export const hookAdapter: HookAdapter = {
  shouldSuspend(node: WalkerNode): boolean {
    return node.type === "human_review";
  },

  async executeSuspendable(
    runId: string,
    node: WalkerNode,
    input: StepInput,
  ): Promise<Record<string, unknown>> {
    const config = node.config as unknown as HumanReviewConfig;
    const start = Date.now();
    const inputSnapshot = { steps: input.steps, trigger: input.trigger };

    // Phase 1 ("use step"): Create review tasks + mark awaiting_review
    const hookTokens = await createReviewTasks(runId, node.id, config, input, inputSnapshot);

    // Phase 2 (workflow level): Create hooks and suspend
    const hooks = hookTokens.map((token) => reviewHook.create({ token }));
    const reviews: ReviewHookPayload[] = await Promise.all(hooks);

    // Phase 3 ("use step"): Aggregate and record completion
    const durationMs = Date.now() - start;
    const output = aggregateReviews(reviews, config);
    await recordHumanReviewCompleted(runId, node.id, hookTokens, inputSnapshot, output, durationMs);

    return output;
  },
};

// --- "use step" functions for DB operations ---

async function createReviewTasks(
  runId: string,
  nodeId: string,
  config: HumanReviewConfig,
  input: StepInput,
  inputSnapshot: Record<string, unknown>,
): Promise<string[]> {
  "use step";

  const run = await db.query.pipelineRuns.findFirst({
    where: eq(pipelineRuns.id, runId),
    columns: { pipelineId: true, status: true },
  });
  if (!run) throw new Error(`Run "${runId}" not found`);
  if (run.status === "cancelled") throw new FatalError(RUN_CANCELLED);

  // First, because a failure is recorded in the step result that this creates.
  await recordStepAwaitingReview(runId, nodeId, inputSnapshot);

  // The review page would break, and the run would wait for a review for ever.
  if (!isRubric(config.rubric)) {
    throw new FatalError(
      "This review step's rubric can't be shown to a reviewer. Open the step in the editor, correct its rubric and deploy the pipeline again.",
    );
  }
  // The page draws every score and option, and stops answering with too many.
  if (hasTooManyScores(config.rubric)) {
    throw new FatalError(
      `This review step has more than ${MAX_SCORES.toLocaleString("en-US")} scores and options. Open the step in the editor, narrow its ratings or shorten its choices, and deploy the pipeline again.`,
    );
  }
  const reviewers = reviewerCount(config.requiredReviewers);
  if (reviewers > MAX_REVIEWERS) {
    throw new FatalError(
      `This review step asks for more than ${MAX_REVIEWERS} reviewers. Open the step in the editor, lower the number and deploy the pipeline again.`,
    );
  }

  const displayData = resolveDisplayData(config.display, input);
  // Each reviewer's task keeps its own copy.
  const limit = Math.min(MAX_STEP_SIZE, MAX_TASKS_SIZE / reviewers);
  if (jsonSize([config.rubric, displayData], limit) > limit) {
    throw new FatalError(
      "This review step shows more than 2 MB, or more than 20 MB to all its reviewers together. Open the step in the editor, show less and deploy the pipeline again.",
    );
  }
  const hookTokens = Array.from({ length: reviewers }, (_, i) => `review:${runId}:${nodeId}:${i}`);

  await db.transaction(async (tx) => {
    // First, because a cancel from now on waits for this row, and then cancels
    // the tasks too.
    const waiting = await tx
      .update(pipelineRuns)
      .set({ status: "awaiting_review" })
      .where(and(eq(pipelineRuns.id, runId), ne(pipelineRuns.status, "cancelled")))
      .returning({ id: pipelineRuns.id });
    if (waiting.length === 0) throw new FatalError(RUN_CANCELLED);

    await tx
      .insert(tasks)
      .values(
        hookTokens.map((hookToken, i) => ({
          pipelineId: run.pipelineId,
          runId,
          nodeId,
          hookToken,
          status: "pending" as const,
          rubric: config.rubric as Record<string, unknown>[],
          displayData,
          reviewerIndex: i,
        })),
      )
      .onConflictDoNothing({ target: [tasks.hookToken] });
  });

  return hookTokens;
}

async function recordHumanReviewCompleted(
  runId: string,
  nodeId: string,
  hookTokens: string[],
  inputSnapshot: Record<string, unknown>,
  output: ReturnType<typeof aggregateReviews>,
  durationMs: number,
): Promise<void> {
  "use step";

  await Promise.all([
    db
      .update(stepResults)
      .set({
        status: "completed",
        input: inputSnapshot,
        output,
        durationMs: Math.round(durationMs),
        completedAt: new Date(),
      })
      .where(and(eq(stepResults.runId, runId), eq(stepResults.nodeId, nodeId))),
    db
      .update(pipelineRuns)
      .set({ status: "running" })
      .where(and(eq(pipelineRuns.id, runId), ne(pipelineRuns.status, "cancelled"))),
    // A review can arrive although its submission failed. Its task is still
    // open then, or somebody has answered it again. It shows what the run used.
    ...output.reviews.map(({ reviewerId, scores }, i) =>
      db
        .update(tasks)
        .set({
          status: "completed",
          response: scores,
          // Null for somebody who was deleted in the meantime.
          reviewedBy: sql`(select ${user.id} from ${user} where ${user.id} = ${reviewerId})`,
          completedAt: new Date(),
        })
        .where(
          and(
            eq(tasks.hookToken, hookTokens[i]),
            or(
              eq(tasks.status, "pending"),
              ne(tasks.response, scores),
              ne(tasks.reviewedBy, reviewerId),
            ),
          ),
        ),
    ),
  ]);
}
