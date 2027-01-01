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

  // A summary draws all of its value at once, and the tree only a part.
  describe("for a long value", () => {
    const numbers = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, i) => [`key${i}`, i]));
    const reviews = (count: number, scores: number) =>
      Array.from({ length: count }, () => ({ scores: numbers(scores) }));

    test.each([
      ["structured output", "ai-object", (n: number) => ({ object: numbers(n), usage: {} })],
      [
        "structured output with one large object",
        "ai-object",
        (n: number) => ({ object: { found: numbers(n - 1) }, usage: {} }),
      ],
      ["metrics", "metrics", (n: number) => ({ metrics: numbers(n) })],
      ["mean scores", "human-review", (n: number) => ({ reviews: [], scores: numbers(n) })],
      [
        "reviews",
        "human-review",
        (n: number) => ({ reviews: reviews(10, n / 10 - 1), scores: {} }),
      ],
    ])("summarises %s of 2,000 rows, and no more", (_name, kind, value) => {
      expect(detectShape(value(2_000)).kind as string).toBe(kind);
      expect(detectShape(value(2_010)).kind).toBe("unknown");
    });

    test("summarises structured output with a long list, which shows a part itself", () => {
      const object = { found: Array(50_000).fill(0) };
      expect(detectShape({ object, usage: {} }).kind).toBe("ai-object");
    });

    test.each([
      [
        "structured output",
        "ai-object",
        (half: string) => ({ object: { question: half, answer: half }, usage: {} }),
      ],
      ["an error", "error", (half: string) => ({ name: "Error", message: half, stack: half })],
    ])("summarises %s with 50,000 characters, and no more", (_name, kind, value) => {
      expect(detectShape(value("a".repeat(25_000))).kind as string).toBe(kind);
      expect(detectShape(value("a".repeat(25_001))).kind).toBe("unknown");
    });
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

  describe("with a long text", () => {
    const text = "word ".repeat(23_000).trimEnd();
    const shownText = () => screen.getAllByText(/^word/)[0].textContent ?? "";

    test("shows the first 50,000 characters, and 50,000 more with each click", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ShapeSummary value={text} label="Answer" clampText={false} />);
      expect(shownText()).toBe(text.slice(0, 50_000));

      await user.click(
        screen.getByRole("button", {
          name: "Show 50,000 more characters (50,000 of 114,999 shown)",
        }),
      );
      expect(shownText()).toBe(text.slice(0, 100_000));

      await user.click(
        screen.getByRole("button", {
          name: "Show 14,999 more characters (100,000 of 114,999 shown)",
        }),
      );
      expect(shownText()).toBe(text);
      expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    });

    test("draws only the beginning while it's folded", async () => {
      const user = userEvent.setup();
      renderWithProviders(<ShapeSummary value={text} label="Answer" />);
      expect(shownText().length).toBeLessThanOrEqual(5_000);

      await user.click(
        screen.getByRole("button", { name: "Show the first 50,000 of 114,999 characters" }),
      );
      expect(shownText()).toBe(text.slice(0, 50_000));
      expect(
        screen.getByRole("button", {
          name: "Show 50,000 more characters (50,000 of 114,999 shown)",
        }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Show less" }));
      expect(shownText().length).toBeLessThanOrEqual(5_000);
    });

    test("never ends a part inside a character", () => {
      const value = `${"a".repeat(49_999)}😀 and more`;
      renderWithProviders(<ShapeSummary value={value} label="Answer" clampText={false} />);
      expect(screen.getByText(/^a+/).textContent).toBe("a".repeat(49_999));
    });
  });

  test("says when there's no value", () => {
    renderWithProviders(<ShapeSummary value={null} label="Output" />);
    expect(screen.getByText("No output")).toBeInTheDocument();
  });
});
