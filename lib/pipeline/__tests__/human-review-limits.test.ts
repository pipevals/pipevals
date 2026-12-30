import { describe, expect, test } from "bun:test";
import { humanReviewConfigSchema } from "../config-schemas";
import { MAX_REVIEWERS, reviewerCount } from "../human-review-limits";

describe("reviewerCount", () => {
  // The step creates as many tasks as this says, and any JSON can be stored.
  test.each([
    [1],
    [100],
    [100.9],
    [2.5],
    [0.5],
    [0],
    [-1],
    ["3"],
    [" 3 "],
    ["1e2"],
    ["2.9"],
    ["-1"],
    [""],
    ["many"],
    ["3px"],
    [true],
    [false],
    [[]],
    [[5]],
    [["5"]],
    [[5, 6]],
    [[null]],
    [{}],
    [{ length: 5 }],
    [{ valueOf: 5 }],
  ])("takes %j for the length that a list would have", (stored) => {
    expect(reviewerCount(stored)).toBe(Array.from({ length: stored as number }).length);
  });

  test("is 1 for a step without a number", () => {
    expect(reviewerCount(undefined)).toBe(1);
    expect(reviewerCount(null)).toBe(1);
  });

  test.each([
    [101],
    ["101"],
    [[101]],
    [20_000_000],
    ["20000000"],
    [1e21],
    ["1e21"],
    [Infinity],
    ["Infinity"],
    [2 ** 32],
    [{ valueOf: (): number => 1e9 }],
  ])("is over the limit for %j", (stored) => {
    expect(reviewerCount(stored)).toBeGreaterThan(MAX_REVIEWERS);
  });

  test("is none for an object that can't be made a number", () => {
    expect(reviewerCount({ toString: 5 })).toBe(0);
    expect(reviewerCount([{ toString: 5 }])).toBe(0);
  });
});

test("a finished review step has from 1 to 100 reviewers", () => {
  const accepts = (requiredReviewers: number) =>
    humanReviewConfigSchema.safeParse({
      type: "human_review",
      display: {},
      rubric: [],
      requiredReviewers,
    }).success;
  expect([0, 1, 100, 101].map(accepts)).toEqual([false, true, true, false]);
});
