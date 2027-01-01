import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, fireEvent, screen } from "@testing-library/react";
import { ConfigPanel } from "../config-panel";
import { jsonResponse, renderWithProviders } from "@/components/__tests__/render-with-providers";
import { usePipelineBuilderStore } from "@/lib/stores/pipeline-builder";

const originalFetch = globalThis.fetch;
const state = () => usePipelineBuilderStore.getState();
const stored = () => state().nodes.find((n) => n.id === "review")!.data.config;

/** Opens a stored pipeline with one review step, and that step's panel. */
async function open(settings: Record<string, unknown>) {
  const config = { type: "human_review", display: {}, rubric: [], ...settings };
  const node = { id: "review", type: "human_review", position: { x: 0, y: 0 } };
  const data = { label: "Review", slug: "review", config };
  globalThis.fetch = mock(async () =>
    jsonResponse({ nodes: [{ ...node, data }], edges: [] }),
  ) as unknown as typeof fetch;
  await act(() => state().load("p1"));
  usePipelineBuilderStore.setState({ selectedNodeId: "review" });
  renderWithProviders(<ConfigPanel />);
}

async function openReviewers(requiredReviewers: unknown) {
  await open({ requiredReviewers });
  return screen.getByRole("spinbutton");
}

async function openRating(min: unknown, max: unknown) {
  await open({ rubric: [{ name: "score", type: "rating", min, max }] });
  return [screen.getByPlaceholderText("Min"), screen.getByPlaceholderText("Max")];
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

beforeEach(() => {
  usePipelineBuilderStore.setState(usePipelineBuilderStore.getInitialState(), true);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("the number of reviewers", () => {
  test("goes from 1 to 100", async () => {
    const field = await openReviewers(2);
    expect(field).toHaveAttribute("min", "1");
    expect(field).toHaveAttribute("max", "100");
    for (const [typed, becomes] of [
      ["3", 3],
      ["100", 100],
      ["101", 100],
      ["20000000", 100],
      ["0", 1],
      ["-5", 1],
      ["", 1],
    ] as const) {
      type(field, typed);
      expect(stored().requiredReviewers).toBe(becomes);
    }
  });

  test("is the number of people", async () => {
    expect(await openReviewers(2)).toHaveAccessibleDescription(
      "Every review has to come from another person.",
    );
  });

  test("that is stored above the limit stays as it is until someone changes it", async () => {
    const field = await openReviewers(5000);
    expect(field).toHaveValue(5000);
    expect(state().dirty).toBe(false);

    type(field, "50");
    expect(stored().requiredReviewers).toBe(50);
    expect(field).toHaveValue(50);
    expect(state().dirty).toBe(true);
  });
});

describe("a rating's range", () => {
  const LIMIT = "A rating can have at most 10,000 scores";

  function expectRefused(fields: HTMLElement[]) {
    for (const field of fields) {
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(LIMIT);
    }
  }

  function expectFine(fields: HTMLElement[]) {
    for (const field of fields) expect(field).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(LIMIT)).toBeNull();
  }

  test("is marked while it has more than 10,000 scores", async () => {
    const [min, max] = await openRating(1, 5);
    expectFine([min, max]);

    type(max, "10000");
    expectFine([min, max]);
    type(max, "10001");
    expectRefused([min, max]);
    type(min, "2");
    expectFine([min, max]);
    type(min, "-5");
    expectRefused([min, max]);
  });

  // Either end can come first, so a number that is too far off mustn't be changed.
  test("keeps what is typed, so that a scale can start anywhere", async () => {
    const [min, max] = await openRating(1, 5);
    type(max, "50100");
    expect(max).toHaveValue(50_100);
    expectRefused([min, max]);
    type(min, "50000");
    expectFine([min, max]);
    expect(stored().rubric).toEqual([{ name: "score", type: "rating", min: 50_000, max: 50_100 }]);
  });

  test("that is stored above the limit opens unchanged", async () => {
    const fields = await openRating("1", 20_000);
    expectRefused(fields);
    expect(state().dirty).toBe(false);
    expect(stored().rubric).toEqual([{ name: "score", type: "rating", min: "1", max: 20_000 }]);
  });
});

describe("a whole rubric", () => {
  const LIMIT = "All fields together can have at most 10,000 scores and options";

  test("says when its ratings and choices have too many answers together", async () => {
    await open({
      rubric: [
        { name: "score", type: "rating", min: 1, max: 9_998 },
        { name: "kind", type: "select", options: ["a", "b"] },
      ],
    });
    expect(screen.queryByText(LIMIT)).toBeNull();

    const options = screen.getByPlaceholderText("option1, option2, option3");
    type(options, "a, b, c");
    expect(screen.getByText(LIMIT)).toBeInTheDocument();
    type(options, "a");
    expect(screen.queryByText(LIMIT)).toBeNull();
  });

  test("says so for a choice that has too many alone", async () => {
    await open({ rubric: [{ name: "kind", type: "select", options: Array(10_001).fill("a") }] });
    expect(screen.getByText(LIMIT)).toBeInTheDocument();
  });

  test("leaves it to the rating when one alone has too many", async () => {
    await openRating(1, 10_001);
    expect(screen.queryByText(LIMIT)).toBeNull();
  });
});
