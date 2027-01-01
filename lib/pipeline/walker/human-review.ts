import { resolveDotPath } from "@pipevals/workflow-walker";
import type { HumanReviewConfig, StepInput } from "../types";
import type { ReviewHookPayload } from "./review-hook";

/**
 * Pure helpers for human_review nodes. The orchestration (task creation,
 * hook suspension, completion) lives in `../hook-adapter.ts`.
 */

/**
 * Resolves display config dot-paths against the step input context.
 * Returns null for any paths that fail to resolve.
 */
export function resolveDisplayData(
  display: Record<string, string>,
  input: StepInput,
): Record<string, unknown> {
  const context = { steps: input.steps, trigger: input.trigger };
  const result: Record<string, unknown> = {};
  for (const [label, dotPath] of Object.entries(display)) {
    try {
      result[label] = resolveDotPath(context, dotPath);
    } catch {
      result[label] = null;
    }
  }
  return result;
}

/** Averages each rating field across reviewers and keeps the raw reviews. */
export function aggregateReviews(
  reviews: ReviewHookPayload[],
  config: HumanReviewConfig,
): { reviews: ReviewHookPayload[]; scores: Record<string, number> } {
  const ratingFields = config.rubric.filter((f) => f.type === "rating").map((f) => f.name);

  const scores: Record<string, number> = {};
  for (const fieldName of ratingFields) {
    const values = reviews
      .map((r) => r.scores[fieldName])
      .filter((v): v is number => typeof v === "number");
    if (values.length > 0) {
      scores[fieldName] = values.reduce((a, b) => a + b, 0) / values.length;
    }
  }

  return {
    reviews: reviews.map((r) => ({
      reviewerId: r.reviewerId,
      reviewerIndex: r.reviewerIndex,
      scores: r.scores,
    })),
    scores,
  };
}
