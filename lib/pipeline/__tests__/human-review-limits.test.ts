import { describe, expect, test } from "bun:test";
import { humanReviewConfigSchema } from "../config-schemas";
import {
  hasTooManyScores,
  MAX_REVIEWERS,
  MAX_SCORES,
  reviewerCount,
  scoreCount,
} from "../human-review-limits";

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

describe("hasTooManyScores", () => {
  // The review page draws all fields at once, so they share one limit.
  const rating = (scores: number) => ({ name: "tone", type: "rating", min: 1, max: scores });
  const choice = (options: number) => ({
    name: "kind",
    type: "select",
    options: Array(options).fill("a"),
  });

  test.each([
    ["one rating", [rating(10_000)], [rating(10_001)]],
    ["two ratings", [rating(5_000), rating(5_000)], [rating(5_000), rating(5_001)]],
    ["one choice", [choice(10_000)], [choice(10_001)]],
    ["a rating and a choice", [rating(9_990), choice(10)], [rating(9_990), choice(11)]],
    ["a rating and a text", [rating(9_999), { type: "text" }], [rating(10_000), { type: "text" }]],
    ["fields without an answer", Array(10_000).fill(rating(0)), Array(10_001).fill(rating(0))],
  ])("allows 10,000 scores and options in %s, and no more", (_name, allowed, tooMany) => {
    expect([hasTooManyScores(allowed), hasTooManyScores(tooMany)]).toEqual([false, true]);
  });

  test.each([
    [undefined],
    [null],
    ["a".repeat(10_001)],
    [{ length: 10_001 }],
    [[null, 5, "text"]],
    [[{ type: "select" }]],
    [[{ type: "select", options: "a".repeat(10_001) }]],
    [[{ type: "text", options: Array(10_001).fill("a") }]],
  ])("takes anything that is stored (case %#)", (rubric) => {
    expect(hasTooManyScores(rubric)).toBe(false);
  });
});

test("a finished rubric has at most 10,000 scores", () => {
  const accepts = (...ratings: number[]) =>
    humanReviewConfigSchema.safeParse({
      type: "human_review",
      display: {},
      rubric: ratings.map((max, i) => ({ name: `score${i}`, type: "rating", min: 1, max })),
      requiredReviewers: 1,
    }).success;
  expect([accepts(5), accepts(10_000), accepts(10_001), accepts(5_000, 5_001)]).toEqual([
    true,
    true,
    false,
    false,
  ]);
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
