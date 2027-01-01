/**
 * Human review step limits, shared by the step, the check at save, the editor
 * and the review page.
 */
export const MAX_REVIEWERS = 100;
/** For one rating. */
export const MAX_SCORES = 10_000;
/** Characters in one review. The step's output holds the reviews of all its reviewers. */
export const MAX_REVIEW_LENGTH = 100_000;

/**
 * How long `Array.from` makes a list of this length: the text "3" is 3, and
 * what isn't a number is 0.
 */
function listLength(read: () => number): number {
  try {
    const length = Math.trunc(read());
    return length > 0 ? length : 0;
  } catch {
    // An object that can't be made a number.
    return 0;
  }
}

/** How many reviewers a stored value asks for. No value at all is 1. */
export function reviewerCount(stored: unknown): number {
  return listLength(() => Number(stored ?? 1));
}

/** How many scores a rating has. Its two ends are stored values, so they can be anything. */
export function scoreCount({ min, max }: { min?: unknown; max?: unknown }): number {
  return listLength(() => Number(max) - Number(min) + 1);
}

/** Whether a stored rubric has a rating with more scores than a page should show. */
export function hasTooManyScores(rubric: unknown): boolean {
  return (
    Array.isArray(rubric) &&
    rubric.some((field) => field?.type === "rating" && scoreCount(field) > MAX_SCORES)
  );
}
