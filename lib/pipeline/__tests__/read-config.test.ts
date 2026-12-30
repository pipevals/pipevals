import { describe, expect, test } from "bun:test";
import { seedPipelineDefinitions } from "@/lib/db/seed-templates";
import { isRubric, readConfig } from "../read-config";
import { defaultConfigs, type StepType } from "../types";

type Fields = Record<string, unknown>;

const newStep = (type: StepType) => defaultConfigs[type] as unknown as Fields;
const STEP_TYPES = Object.keys(defaultConfigs) as StepType[];

const kept: [name: string, type: string, config: Fields][] = [
  ...STEP_TYPES.map((type): (typeof kept)[0] => [`a new ${type} step`, type, newStep(type)]),
  ...seedPipelineDefinitions.flatMap(({ name, nodes }) =>
    nodes.map((n): (typeof kept)[0] => [`"${n.label}" of "${name}"`, n.type, n.config]),
  ),

  // While someone edits a step, it is unfinished.
  ["an empty URL", "api_request", { url: "", method: "GET" }],
  ["an emptied prompt", "ai_sdk", { model: "openai/gpt-4o", promptTemplate: "" }],
  ["emptied code", "sandbox", { runtime: "python", code: "", timeout: 1000, allowDomains: [] }],
  ["an empty branch label", "condition", { expression: "", handles: ["", "no"] }],
  ["an empty row", "transform", { mapping: { "": "" } }],
  [
    "new rubric fields",
    "human_review",
    {
      display: { "": "" },
      rubric: [
        { name: "", type: "rating", min: 1, max: 5 },
        { name: "", type: "boolean", label: "" },
        { name: "", type: "text", placeholder: undefined },
        { name: "", type: "select", options: [] },
      ],
      requiredReviewers: 1,
    },
  ],

  // A run also takes what the settings panel never writes.
  ["a method that the panel doesn't offer", "api_request", { url: "", method: "HEAD" }],
  [
    "header values that aren't texts",
    "api_request",
    { url: "", method: "GET", headers: { "X-N": 5, "X-B": true, "X-L": ["a", "b"], "X-0": null } },
  ],
  [
    "one reference to all headers",
    "api_request",
    { url: "", method: "GET", headers: "trigger.headers" },
  ],
  ["a body that is a text", "api_request", { url: "", method: "POST", bodyTemplate: "trigger" }],
  ["a time limit stored as a text", "api_request", { url: "", method: "GET", timeoutMs: "5000" }],
  ["no temperature", "ai_sdk", { model: "openai/gpt-4o", promptTemplate: "Hi" }],
  ["a prompt that is a number", "ai_sdk", { model: "openai/gpt-4o", promptTemplate: 42 }],
  ["one branch label", "condition", { expression: "trigger.ok", handles: ["yes"] }],
  ["three branch labels", "condition", { expression: "trigger.ok", handles: ["a", "b", 3] }],
  ["names that are the places in a list", "transform", { mapping: ["trigger.a", "trigger.b"] }],
  [
    "a number of reviewers stored as a text",
    "human_review",
    { display: {}, rubric: [], requiredReviewers: "2" },
  ],
  [
    "a rating without limits, a type that nobody knows and an empty field",
    "human_review",
    { display: {}, rubric: [{ name: "r", type: "rating" }, { name: "s", type: "stars" }, {}, "a"] },
  ],
  [
    "fields that no step knows",
    "metric_capture",
    { metrics: {}, metricName: "accuracy", note: { by: ["me"] } },
  ],
];

describe("readConfig leaves alone", () => {
  test.each(kept)("%s", (_name, type, config) => {
    const stored = structuredClone(config);
    expect(readConfig(type, stored)).toBe(stored);
    expect(stored).toEqual(config);
  });
});

const VALUES = {
  missing: undefined,
  null: null,
  number: 5,
  boolean: true,
  text: "text",
  "number in a text": "5",
  object: { a: 5 },
  list: ["a", "b"],
  "list of wrong things": ["a", null, { a: 5 }],
  "values that can't be printed": { a: { toString: 5 }, toString: 5 },
};
type Value = keyof typeof VALUES;

const ANY = Object.keys(VALUES) as Value[];
const UNSET: Value[] = ["missing", "null"];
const TEXTS: Value[] = ["text", "number in a text"];
const NUMBERS: Value[] = ["number", "number in a text"];
const ROWS: Value[] = ["object", "list", "list of wrong things"];

/** Which of the values each field keeps. The others give way to the new step's. */
const fields: [type: StepType, field: string, keeps: Value[]][] = [
  ["api_request", "url", TEXTS],
  ["api_request", "method", TEXTS],
  ["api_request", "headers", [...UNSET, ...TEXTS, ...ROWS]],
  ["api_request", "bodyTemplate", ANY],
  ["api_request", "timeoutMs", [...UNSET, ...NUMBERS]],
  ["api_request", "failOnErrorStatus", ANY],
  ["ai_sdk", "model", TEXTS],
  ["ai_sdk", "promptTemplate", ["boolean", ...TEXTS, "number", ...ROWS]],
  ["ai_sdk", "temperature", [...UNSET, ...NUMBERS]],
  ["ai_sdk", "maxTokens", [...UNSET, ...NUMBERS]],
  ["ai_sdk", "responseFormat", ANY],
  ["sandbox", "runtime", TEXTS],
  ["sandbox", "code", TEXTS],
  ["sandbox", "timeout", [...UNSET, ...NUMBERS]],
  ["sandbox", "allowDomains", [...UNSET, "list"]],
  ["sandbox", "env", [...UNSET, ...ROWS]],
  ["condition", "expression", TEXTS],
  ["condition", "handles", ["list"]],
  ["transform", "mapping", ROWS],
  ["metric_capture", "metrics", ROWS],
  ["human_review", "display", ROWS],
  ["human_review", "requiredReviewers", [...UNSET, ...NUMBERS]],
];

describe("readConfig gives a field that can't be used the value of a new step", () => {
  test.each(fields)("%s: %s", (type, field, keeps) => {
    const read: Fields = {};
    const expected: Fields = {};
    for (const value of ANY) {
      const config = { ...newStep(type), note: "mine", [field]: VALUES[value] };
      const { [field]: result, ...others } = readConfig(type, config);
      read[value] = result;
      expected[value] = keeps.includes(value) ? VALUES[value] : newStep(type)[field];
      const { [field]: _, ...before } = config;
      expect(others).toEqual(before);
    }
    expect(read).toEqual(expected);
  });

  test("whatever the settings are, if they are no object", () => {
    for (const stored of [undefined, null, 5, "text", [], [{ url: "" }]]) {
      expect(readConfig("condition", stored)).toEqual({
        expression: "",
        handles: ["true", "false"],
      });
      expect(readConfig("trigger", stored)).toEqual({});
    }
  });

  test("a metric step from before it could hold several metrics", () => {
    const old = { type: "metric_capture", metricName: "accuracy", extractPath: "steps.a.score" };
    expect(readConfig("metric_capture", old)).toEqual({ ...old, metrics: {} });
  });

  test("a value nested too deep to walk", () => {
    let deep: unknown = "end";
    for (let i = 0; i < 100_000; i++) deep = [deep];
    expect(readConfig("transform", { mapping: { deep } })).toEqual({ mapping: {} });
    expect(isRubric([{ name: "r", type: "rating", label: deep }])).toBe(false);
  });
});

describe("a broken rubric", () => {
  const read = (rubric: unknown) =>
    readConfig("human_review", { display: {}, rubric }).rubric as Fields[];

  test("becomes empty if it is no list", () => {
    for (const rubric of [undefined, null, 5, "text", { name: "r" }]) {
      expect(read(rubric)).toEqual([]);
    }
  });

  test("keeps the fields that are fine", () => {
    const good = [
      { name: "clarity", type: "rating", min: 1, max: 10 },
      { name: "verdict", type: "select", options: ["good", "bad"] },
    ];
    const broken = { name: "tone", type: "select", options: "warm, cold" };
    expect(read([good[0], null, broken, good[1]])).toEqual([
      good[0],
      { ...broken, options: [] },
      good[1],
    ]);
  });

  test("loses only the parts that can't be shown", () => {
    const unprintable = { toString: 5 };
    const extra = { note: { by: "me" } };
    expect(
      read([
        {
          type: "rating",
          name: "r",
          label: { en: "Clarity" },
          min: unprintable,
          max: {},
          ...extra,
        },
        { type: "text", name: {}, placeholder: unprintable, ...extra },
        { type: unprintable, name: unprintable, ...extra },
      ]),
    ).toEqual([
      { type: "rating", name: "r", min: 1, max: 5, ...extra },
      { type: "text", name: "", ...extra },
      { name: "", ...extra },
    ]);
  });

  test("doesn't reach the settings that a new step gets", () => {
    read([null, { name: "tone", type: "text" }]);
    expect(defaultConfigs.human_review).toHaveProperty("rubric", []);
  });

  test("can always be shown afterwards", () => {
    const types = ["rating", "boolean", "text", "select", "stars", ...Object.values(VALUES)];
    for (const type of types)
      for (const name of Object.values(VALUES))
        for (const label of Object.values(VALUES))
          for (const other of Object.values(VALUES)) {
            const rest = { min: other, max: other, placeholder: other, options: other };
            expect(isRubric(read([{ type, name, label, ...rest }, other]))).toBe(true);
          }
  });
});
