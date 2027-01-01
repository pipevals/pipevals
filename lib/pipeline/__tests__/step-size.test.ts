import { describe, expect, test } from "bun:test";
import { jsonSize } from "../step-size";

describe("jsonSize", () => {
  // Each value in a list of its own, because a list is taken as the arguments.
  test.each([
    [""],
    ["text"],
    [0],
    [-1.5],
    [true],
    [null],
    [[]],
    [[1]],
    [[1, 2, "three", [4]]],
    [{}],
    [{ a: 1 }],
    [{ a: 1, "b c": [{ d: null }, {}], e: { f: "g" } }],
  ])("counts the characters of %j", (value) => {
    expect(jsonSize(value)).toBe(JSON.stringify(value).length);
  });

  test("counts a part as often as it occurs", () => {
    const part = { text: "x".repeat(1_000) };
    expect(jsonSize([part, part, part])).toBe(JSON.stringify([part, part, part]).length);
  });

  test("ends above the limit, however large the value is", () => {
    // Two references to the value before, sixty times: 2^60 texts.
    let value: unknown = "x";
    for (let i = 0; i < 60; i++) value = [value, value];
    expect(jsonSize(value, 1_000)).toBeGreaterThan(1_000);
    expect(jsonSize("x".repeat(10_000_000), 1_000)).toBeGreaterThan(1_000);
  });
});
