import { describe, expect, test } from "bun:test";
import { DotPathError } from "@pipevals/workflow-walker";
import {
  evaluate,
  ExpressionTypeError,
  formatExpressionError,
  parse,
} from "../expression";

const context = {
  steps: {
    judge: {
      object: { score: 4, verdict: "pass", approved: true, tags: ["a", "b"] },
    },
    parse: { op: ">=" },
    a: { count: 1, label: "high", nothing: null },
    "my-step": { value: 2 },
  },
  trigger: { threshold: 0.6, "with space": "x" },
};

function run(text: string, ctx: Record<string, unknown> = context) {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(`parse failed: ${parsed.error.message}`);
  return evaluate(parsed.expression, ctx);
}

function parseError(text: string) {
  const parsed = parse(text);
  if (parsed.ok) throw new Error(`expected a parse error for ${text}`);
  return formatExpressionError(text, parsed.error);
}

describe("parse and evaluate", () => {
  test.each([
    ["steps.judge.object.score >= 4", true],
    ["steps.judge.object.score > 4", false],
    ["steps.judge.object.score < 4.5", true],
    ["steps.judge.object.score <= 3", false],
    ["steps.judge.object.score == 4", true],
    ["steps.judge.object.score != 4", false],
    ['steps.judge.object.verdict == "pass"', true],
    ["steps.judge.object.verdict == 'pass'", true],
    ['steps.judge.object.verdict > "a"', true],
    ["trigger.threshold < 1e3", true],
    ["steps.judge.object.score > -1", true],
  ])("%s is %p", (text, expected) => {
    expect(run(text)).toBe(expected);
  });

  test("combines comparisons with && and ||", () => {
    expect(
      run(
        'steps.judge.object.score >= 4 && steps.judge.object.verdict == "pass"',
      ),
    ).toBe(true);
    expect(
      run(
        'steps.judge.object.score > 4 || steps.judge.object.verdict == "fail"',
      ),
    ).toBe(false);
  });

  test("&& binds tighter than ||, and parentheses override it", () => {
    expect(run("true || false && false")).toBe(true);
    expect(run("(true || false) && false")).toBe(false);
  });

  test("negates with !", () => {
    expect(run("!steps.judge.object.approved")).toBe(false);
    expect(run("!(steps.a.count == 2)")).toBe(true);
    expect(run("!!true")).toBe(true);
  });

  test("a bare boolean path is a condition", () => {
    expect(run("steps.judge.object.approved")).toBe(true);
  });

  test("an operator inside a string is part of the string", () => {
    const parsed = parse('steps.parse.op == ">="');
    expect(parsed.ok && parsed.expression.kind).toBe("compare");
    expect(run('steps.parse.op == ">="')).toBe(true);
    expect(run("steps.parse.op != '&& ||'")).toBe(true);
  });

  test("strings support escaped quotes", () => {
    expect(run('"say \\"hi\\"" == \'say "hi"\'')).toBe(true);
  });

  test("resolves bracket paths, array indexes and hyphenated names", () => {
    expect(run('steps.judge.object.tags[1] == "b"')).toBe(true);
    expect(run('steps.judge["object"].tags.0 == "a"')).toBe(true);
    expect(run('trigger["with space"] == "x"')).toBe(true);
    expect(run("steps.my-step.value == 2")).toBe(true);
  });

  test("compares with null", () => {
    expect(run("steps.a.nothing == null")).toBe(true);
    expect(run("steps.a.count != null")).toBe(true);
  });

  test("equality is strict", () => {
    expect(run('steps.a.count == "1"')).toBe(false);
    expect(run("steps.a.count == true")).toBe(false);
    expect(run('steps.a.count != "1"')).toBe(true);
  });

  test("short-circuits the right side", () => {
    expect(run("false && steps.missing.value > 1")).toBe(false);
    expect(run("true || steps.missing.value > 1")).toBe(true);
  });
});

describe("type errors", () => {
  test.each([
    [
      "steps.a.label > 0.5",
      "Cannot compare string with number in steps.a.label > 0.5",
    ],
    [
      "steps.a.nothing < 1",
      "Cannot compare null with number in steps.a.nothing < 1",
    ],
    ["steps.judge.object.tags >= 1", "Cannot compare array with number"],
    [
      "steps.a.count && true",
      "Expected true or false, got number from steps.a.count",
    ],
    ["!steps.a.label", "Expected true or false, got string from steps.a.label"],
    ["steps.a.count", "Expected true or false, got number from steps.a.count"],
  ])("%s", (text, message) => {
    expect(() => run(text)).toThrow(ExpressionTypeError);
    expect(() => run(text)).toThrow(message);
  });
});

describe("missing paths", () => {
  test("throw a DotPathError naming the path", () => {
    expect(() => run("steps.judge.object.missing > 1")).toThrow(DotPathError);
    expect(() => run("steps.judge.object.missing > 1")).toThrow(
      '"steps.judge.object.missing"',
    );
  });

  test("don't read inherited properties", () => {
    expect(() => run("steps.a.constructor == null")).toThrow(DotPathError);
    expect(() => run('steps["__proto__"] == null')).toThrow(DotPathError);
  });

  test("an index past the end is missing", () => {
    expect(() => run('steps.judge.object.tags[5] == "a"')).toThrow(
      DotPathError,
    );
  });
});

describe("parse errors", () => {
  test.each([
    ["steps.judge.object.score >", 'Expected a value after ">" at the end'],
    ["", "Enter an expression at the end"],
    ["steps.a.count = 1", "Use == to compare at character 15"],
    ["steps.a.count > 1 & true", 'Use && for "and" at character 19'],
    ["steps.a.count > 1 | true", 'Use || for "or" at character 19'],
    [
      'steps.a.label == "high',
      "This text is missing its closing quote at character 18",
    ],
    ["(steps.a.count > 1", "This parenthesis is never closed at character 1"],
    [
      "steps.a.count > 1 > 0",
      "Use && or || to combine comparisons at character 19",
    ],
    [
      "score > 1",
      'Unknown name "score". Paths start with steps. or trigger., and text needs quotes at character 1',
    ],
    ["steps > 1", 'Expected a step or field after "steps" at character 6'],
    ["steps. > 1", 'Expected a name after "." at character 8'],
    [
      "steps.a[x] > 1",
      "Expected a number or quoted text inside [ ] at character 9",
    ],
    ["steps.a[0 > 1", 'Expected "]" at character 11'],
    ["steps.a.count > 1)", 'Unexpected ")" at character 18'],
    ["steps.a.count # 1", 'Unexpected "#" at character 15'],
  ])("%s", (text, message) => {
    expect(parseError(text)).toBe(message);
  });

  test("never evaluates code", () => {
    expect(parse("process.exit(1)").ok).toBe(false);
    expect(parse("steps.a.count > 1; process.exit(1)").ok).toBe(false);
  });
});
