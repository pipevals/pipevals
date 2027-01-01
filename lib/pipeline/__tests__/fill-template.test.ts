import { describe, expect, test } from "bun:test";
import { FatalError } from "workflow";
import { resolveTemplate } from "@pipevals/workflow-walker";
import { fillTemplate } from "../fill-template";

const MB = 1024 * 1024;
const context = {
  steps: { llm: { text: "hello", list: [1, { two: 2 }], none: null }, "two words": { x: "y" } },
  trigger: { prompt: "why?", "dotted.key": 1, n: 7, flag: false },
};

describe("fillTemplate", () => {
  test.each([
    "trigger.prompt",
    "steps.llm.list",
    "steps.llm.list[1].two",
    "steps.llm",
    "Say ${trigger.prompt} and {{steps.llm.text}}, ${steps.llm.list}, ${steps.llm.none}",
    "{{steps.two words.x}}",
    "no reference, and ${other.thing}",
    "",
    7,
    null,
    { a: "trigger.n", b: ["trigger.flag", "x${trigger.n}", { c: "steps.llm.list" }], d: true },
  ])("fills %j like the walker", (template) => {
    expect(fillTemplate("The prompt", template, context)).toEqual(
      resolveTemplate(template, context),
    );
  });

  test.each(["steps.llm.missing", "a ${trigger.missing}"])("fails for %j as before", (template) => {
    expect(() => fillTemplate("The prompt", template, context)).toThrow("Cannot resolve dot-path");
  });

  test("takes in a value of 2 MB once", () => {
    const value = "x".repeat(2 * MB - 2);
    expect(fillTemplate("The prompt", "trigger.long", { trigger: { long: value } })).toBe(value);
  });

  test.each([
    ["in one text", "${trigger.long}".repeat(3)],
    [
      "in the fields of an object",
      { a: "trigger.long", b: { c: ["trigger.long"] }, d: "trigger.long" },
    ],
  ])("refuses a value of 1 MB three times %s", (_, template) => {
    const fill = () => fillTemplate("The prompt", template, { trigger: { long: "x".repeat(MB) } });
    expect(fill).toThrow(FatalError);
    expect(fill).toThrow("The prompt is larger than 2 MB with the run's data filled in");
  });

  test("stops counting there, so a long template doesn't take long", () => {
    // Put together, these would be 100 GB.
    const template = "${trigger.long}".repeat(100_000);
    const fill = () => fillTemplate("The prompt", template, { trigger: { long: "x".repeat(MB) } });
    expect(fill).toThrow("The prompt is larger than 2 MB");
  });
});
