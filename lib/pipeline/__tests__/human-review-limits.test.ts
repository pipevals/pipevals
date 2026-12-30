import { describe, expect, test } from "bun:test";
import { humanReviewConfigSchema, rubricFieldSchema } from "../config-schemas";
import { MAX_REVIEWERS, MAX_SCORES, reviewerCount, scoreCount } from "../human-review-limits";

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

describe("scoreCount", () => {
  // The review page shows a button for each score, and any JSON can be stored.
  test.each([
    [1, 5, 5],
    [0, 10, 11],
    [-2, 2, 5],
    [3, 3, 1],
    [5, 1, 0],
    [1, 2.9, 2],
    [0.5, 1.5, 2],
    [1, 10_000, 10_000],
    ["1", "5", 5],
    [[1], ["5"], 5],
    [null, 5, 6],
    [undefined, 5, 0],
    [1, undefined, 0],
    [1, "many", 0],
    [1, true, 1],
    [{}, 5, 0],
    [{ toString: 5 }, 5, 0],
    [1, [{ toString: 5 }], 0],
  ])("from %j to %j is %i", (min, max, count) => {
    expect(scoreCount({ min, max })).toBe(count);
  });

  test.each([
    [0, 10_000],
    [1, 10_001],
    ["1", "10001"],
    [1, [10_001]],
    [-1e21, 1e21],
    [1, 2 ** 32],
    [1, Infinity],
    [-Infinity, 5],
  ])("is over the limit from %j to %j", (min, max) => {
    expect(scoreCount({ min, max })).toBeGreaterThan(MAX_SCORES);
  });
});

test("a finished rating has at most 10,000 scores", () => {
  const accepts = (min: number, max: number) =>
    rubricFieldSchema.safeParse({ name: "score", type: "rating", min, max }).success;
  expect([accepts(1, 5), accepts(1, 10_000), accepts(0, 10_000)]).toEqual([true, true, false]);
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
