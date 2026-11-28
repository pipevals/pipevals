import { describe, expect, test } from "bun:test";
import { DotPathError } from "@pipevals/workflow-walker";
import { FatalError } from "workflow";
import { conditionHandler } from "../../steps/condition";
import type { ConditionConfig, StepInput } from "../../types";

function input(score: number): StepInput {
  return { steps: { scorer: { score } }, trigger: {} };
}

function config(expression: string): ConditionConfig {
  return { type: "condition", expression, handles: ["true", "false"] };
}

describe("conditionHandler", () => {
  test("> operator: true branch", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score > 0.5"),
      input(0.8),
    );
    expect(result.branch).toBe("true");
  });

  test("> operator: false branch", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score > 0.5"),
      input(0.3),
    );
    expect(result.branch).toBe("false");
  });

  test("< operator", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score < 0.5"),
      input(0.3),
    );
    expect(result.branch).toBe("true");
  });

  test(">= operator: equal value", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score >= 0.5"),
      input(0.5),
    );
    expect(result.branch).toBe("true");
  });

  test("<= operator", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score <= 0.5"),
      input(0.5),
    );
    expect(result.branch).toBe("true");
  });

  test("== operator with number", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score == 1"),
      input(1),
    );
    expect(result.branch).toBe("true");
  });

  test("== operator: not equal", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score == 1"),
      input(0.9),
    );
    expect(result.branch).toBe("false");
  });

  test("!= operator", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score != 0"),
      input(0.5),
    );
    expect(result.branch).toBe("true");
  });

  test("!= operator: equal values", async () => {
    const result = await conditionHandler(
      config("steps.scorer.score != 0.5"),
      input(0.5),
    );
    expect(result.branch).toBe("false");
  });

  test("resolves trigger path", async () => {
    const inp: StepInput = { steps: {}, trigger: { threshold: 0.7 } };
    const result = await conditionHandler(
      config("trigger.threshold > 0.5"),
      inp,
    );
    expect(result.branch).toBe("true");
  });

  test("compares string literals", async () => {
    const inp: StepInput = { steps: { node: { status: "pass" } }, trigger: {} };
    const cfg: ConditionConfig = {
      type: "condition",
      expression: 'steps.node.status == "pass"',
      handles: ["yes", "no"],
    };
    const result = await conditionHandler(cfg, inp);
    expect(result.branch).toBe("yes");
  });

  test("an unparsable expression fails without retrying", async () => {
    const promise = conditionHandler(
      {
        type: "condition",
        expression: "no operator here",
        handles: ["a", "b"],
      },
      input(1),
    );
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow(
      'Invalid condition expression "no operator here": Unknown name "no"',
    );
  });

  test("mismatched types fail without retrying", async () => {
    const inp: StepInput = { steps: { a: { label: "high" } }, trigger: {} };
    const promise = conditionHandler(config("steps.a.label > 0.5"), inp);
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow(
      "Cannot compare string with number in steps.a.label > 0.5",
    );
  });

  test("a missing path fails with a dot-path error", async () => {
    const promise = conditionHandler(
      config("steps.scorer.missing > 0.5"),
      input(1),
    );
    await expect(promise).rejects.toBeInstanceOf(DotPathError);
    await expect(promise).rejects.not.toBeInstanceOf(FatalError);
  });

  test("combines comparisons", async () => {
    const inp: StepInput = {
      steps: { judge: { object: { score: 4, verdict: "pass" } } },
      trigger: {},
    };
    const result = await conditionHandler(
      config(
        'steps.judge.object.score >= 4 && steps.judge.object.verdict == "pass"',
      ),
      inp,
    );
    expect(result.branch).toBe("true");
  });

  test("a stored config with three handles only uses the first two", async () => {
    const cfg: ConditionConfig = {
      type: "condition",
      expression: "steps.scorer.score > 0.5",
      handles: ["a", "b", "c"],
    };
    expect((await conditionHandler(cfg, input(0.8))).branch).toBe("a");
    expect((await conditionHandler(cfg, input(0.2))).branch).toBe("b");
  });
});
