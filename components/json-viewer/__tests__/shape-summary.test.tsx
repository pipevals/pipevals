import { describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import {
  apiRequestOutput,
  conditionOutput,
  datasetItems,
  generateOutput,
  humanReviewOutput,
  judgeInput,
  judgeOutput,
  metricCaptureOutput,
  stepError,
} from "@/lib/lab/fixtures";
import { detectShape, parseBlocks, ShapeSummary } from "../shape-summary";

describe("detectShape", () => {
  test.each([
    ["AI SDK text", generateOutput, "ai-text"],
    ["AI SDK structured output", judgeOutput, "ai-object"],
    ["API request", apiRequestOutput, "api-request"],
    ["metrics", metricCaptureOutput, "metrics"],
    ["human review", humanReviewOutput, "human-review"],
    ["condition", conditionOutput, "condition"],
    ["error", stepError, "error"],
    ["plain text", "Canberra", "text"],
  ])("recognises %s", (_name, value, kind) => {
    expect(detectShape(value).kind as string).toBe(kind);
  });

  test("accepts a text output without latency", () => {
    expect(detectShape({ text: "Hi", usage: {} }).kind).toBe("ai-text");
  });

  test("keeps an error's extra fields as details", () => {
    const shape = detectShape({ ...stepError, path: "steps.x" });
    expect(shape).toMatchObject({
      kind: "error",
      details: { path: "steps.x" },
    });
  });

  test.each([
    ["an array", datasetItems],
    ["a step input", judgeInput],
    ["null", null],
    ["a number", 4],
    ["text without usage", { text: "Hi" }],
    ["a condition with an extra key", { branch: "pass", reason: "score > 3" }],
    ["metrics beside other keys", { metrics: { a: 1 }, other: true }],
    ["a status without a body", { status: 200 }],
    ["reviews that aren't objects", { reviews: [1, 2], scores: {} }],
    ["a reviewer id that isn't text", { reviews: [{ reviewerId: 7 }], scores: {} }],
    ["a reviewer index that isn't a number", { reviews: [{ reviewerIndex: "1" }], scores: {} }],
    ["review scores that aren't an object", { reviews: [{ scores: [4] }], scores: {} }],
    ["a nested review score", { reviews: [{ scores: { tone: { a: 1 } } }], scores: {} }],
    ["a nested mean score", { reviews: [], scores: { tone: { a: 1 } } }],
    ["a nested metric", { metrics: { tone: { a: 1 } } }],
  ])("falls back for %s", (_name, value) => {
    expect(detectShape(value).kind).toBe("unknown");
  });
});

describe("parseBlocks", () => {
  test("reads paragraphs, lists, headings and code fences", () => {
    const blocks = parseBlocks(
      "# Answer\n\nFirst line\nsecond line\n\n- one\n- two\n\n```\ncode\n```",
    );
    expect(blocks).toEqual([
      { type: "heading", text: "Answer" },
      { type: "paragraph", lines: ["First line", "second line"] },
      { type: "list", ordered: false, items: ["one", "two"] },
      { type: "code", text: "code" },
    ]);
  });

  test.each([
    ["a carriage return", "\r"],
    ["a line separator", "\u2028"],
    ["a paragraph separator", "\u2029"],
  ])("splits a heading at %s instead of stalling", (_name, separator) => {
    expect(parseBlocks(`# Title${separator}more text`)).toEqual([
      { type: "heading", text: "Title" },
      { type: "paragraph", lines: ["more text"] },
    ]);
  });

  test("ends on lines that look like a heading but are not one", () => {
    expect(parseBlocks("#\u2028\n##\t\n#")).toEqual([
      { type: "paragraph", lines: ["#"] },
      { type: "heading", text: "" },
      { type: "paragraph", lines: ["#"] },
    ]);
  });
});

describe("ShapeSummary", () => {
  test("shows text output as prose with usage chips", () => {
    renderWithProviders(
      <ShapeSummary value={generateOutput} label="Output" rootPath="steps.generate" />,
    );

    expect(screen.getByText("Canberra", { selector: "strong" })).toBeInTheDocument();
    const usage = screen.getByRole("list", { name: "Usage" });
    expect(usage).toHaveTextContent("In412");
    expect(usage).toHaveTextContent("Out168");
    expect(usage).toHaveTextContent("Took1.693s");
  });

  test("Raw swaps the summary for the tree and back", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ShapeSummary value={judgeOutput} label="Output" rootPath="steps.judge" />);
    const raw = screen.getByRole("button", { name: "Raw Output" });
    expect(raw).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("list", { name: "Output" })).toBeNull();

    await user.click(raw);
    expect(raw).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("list", { name: "Output" })).toBeInTheDocument();

    await user.click(raw);
    expect(screen.queryByRole("list", { name: "Output" })).toBeNull();
  });

  test("field names copy their dot-paths", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ShapeSummary value={metricCaptureOutput} label="Output" rootPath="steps.capture" />,
    );

    await user.click(
      screen.getByRole("button", {
        name: "Copy path steps.capture.metrics.accuracy",
      }),
    );
    expect(await navigator.clipboard.readText()).toBe("steps.capture.metrics.accuracy");
  });

  test("an error leads with its message and hides the stack until asked", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ShapeSummary value={stepError} label="Error" />);

    expect(screen.getByText("DotPathError")).toBeInTheDocument();
    expect(
      screen.getByText("steps.generate.output.text", { selector: "code" }),
    ).toBeInTheDocument();
    const stack = screen.getByRole("button", {
      name: "Stack trace (3 frames)",
    });
    expect(stack).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("resolveDotPath")).toBeNull();

    await user.click(stack);
    expect(stack).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("resolveDotPath")).toBeInTheDocument();
  });

  test("an unknown shape falls back to the tree, without a Raw toggle", () => {
    renderWithProviders(
      <ShapeSummary value={datasetItems} label="Output" rootPath="steps.load_items" />,
    );

    expect(screen.getByRole("list", { name: "Output" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Raw/ })).toBeNull();
  });

  test.each([
    ["a review", '{"reviews":[{"reviewerId":7,"scores":{}}],"scores":{}}'],
    ["scores", '{"reviews":[],"scores":{"tone":{"toString":1}}}'],
    ["metrics", '{"metrics":{"tone":{"toString":1}}}'],
  ])("shows a payload that only looks like %s as the tree", (_name, payload) => {
    renderWithProviders(
      <ShapeSummary value={JSON.parse(payload)} label="Trigger payload" rootPath="trigger" />,
    );

    expect(screen.getByRole("list", { name: "Trigger payload" })).toBeInTheDocument();
  });

  test("says when there's no value", () => {
    renderWithProviders(<ShapeSummary value={null} label="Output" />);
    expect(screen.getByText("No output")).toBeInTheDocument();
  });
});
