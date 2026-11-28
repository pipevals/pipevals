import { describe, expect, test } from "bun:test";
import get from "lodash.get";
import { resolveTemplate } from "@pipevals/workflow-walker";
import { appendPath, formatPath, stepOutputPath } from "../dot-path";

describe("formatPath", () => {
  test("joins plain keys with dots", () => {
    expect(formatPath("steps.judge", ["object", "score"])).toBe(
      "steps.judge.object.score",
    );
  });

  test("writes array indices in brackets", () => {
    expect(formatPath("steps.search", ["body", "results", 0, "title"])).toBe(
      "steps.search.body.results[0].title",
    );
    expect(formatPath("steps.search", ["body", "results", 2, "tags", 0])).toBe(
      "steps.search.body.results[2].tags[0]",
    );
  });

  test("starts without a dot from an empty base, as in a step input", () => {
    expect(formatPath("", ["steps", "generate", "text"])).toBe(
      "steps.generate.text",
    );
    expect(formatPath("", [0, "prompt"])).toBe("[0].prompt");
  });

  test("keeps step slugs and UUIDs with hyphens in dot notation", () => {
    const id = "3f2a6c1e-9b7d-4c2a-8f1e-2d5b7a9c0e41";
    const path = formatPath("", ["steps", id, "usage", "totalTokens"]);
    expect(path).toBe(`steps.${id}.usage.totalTokens`);
    // The walker resolves a whole-string config value only in this form.
    const context = { steps: { [id]: { usage: { totalTokens: 580 } } } };
    expect(resolveTemplate(path, context)).toBe(580);
  });

  test("brackets and quotes keys a dot can't hold", () => {
    expect(appendPath("trigger", "a.b")).toBe('trigger["a.b"]');
    expect(appendPath("trigger", "with space")).toBe('trigger["with space"]');
    expect(appendPath("trigger", 'say "hi"')).toBe('trigger["say \\"hi\\""]');
    expect(appendPath("trigger", "")).toBe('trigger[""]');
    expect(appendPath("", "a.b")).toBe('["a.b"]');
  });

  test("every generated path resolves with lodash.get", () => {
    const keys = [
      "plain",
      "kebab-case",
      "a.b",
      "with space",
      'say "hi"',
      "back\\slash",
      "brackets[0]",
      "",
      "émoji ✓",
      "123",
    ];
    for (const key of keys) {
      const value: Record<string, unknown> = { [key]: [{ inner: key }] };
      const path = formatPath("", [key, 0, "inner"]);
      expect(get(value, path) as unknown, `${key} -> ${path}`).toBe(key);
    }
  });
});

test("stepOutputPath reads from steps.<slug>", () => {
  expect(stepOutputPath("judge")).toBe("steps.judge");
  expect(stepOutputPath("load_items")).toBe("steps.load_items");
});
