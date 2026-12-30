/** Human review step limits, shared by the step, the check at save and the editor. */
export const MAX_REVIEWERS = 100;

/**
 * How many reviewers a stored value asks for, counted as `Array.from` counts a
 * length: the text "3" is 3, and what isn't a number is 0. No value at all is 1.
 */
export function reviewerCount(stored: unknown): number {
  try {
    const count = Math.trunc(Number(stored ?? 1));
    return count > 0 ? count : 0;
  } catch {
    // An object that can't be made a number.
    return 0;
  }
}
