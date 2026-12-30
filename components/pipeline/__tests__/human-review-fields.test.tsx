import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, fireEvent, screen } from "@testing-library/react";
import { ConfigPanel } from "../config-panel";
import { jsonResponse, renderWithProviders } from "@/components/__tests__/render-with-providers";
import { usePipelineBuilderStore } from "@/lib/stores/pipeline-builder";

const originalFetch = globalThis.fetch;
const state = () => usePipelineBuilderStore.getState();
const stored = () => state().nodes.find((n) => n.id === "review")!.data.config.requiredReviewers;

/** Opens a stored pipeline with one review step, and that step's panel. */
async function open(requiredReviewers: unknown) {
  const config = { type: "human_review", display: {}, rubric: [], requiredReviewers };
  const node = { id: "review", type: "human_review", position: { x: 0, y: 0 } };
  const data = { label: "Review", slug: "review", config };
  globalThis.fetch = mock(async () =>
    jsonResponse({ nodes: [{ ...node, data }], edges: [] }),
  ) as unknown as typeof fetch;
  await act(() => state().load("p1"));
  usePipelineBuilderStore.setState({ selectedNodeId: "review" });
  renderWithProviders(<ConfigPanel />);
  return screen.getByRole("spinbutton");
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
    const field = await open(2);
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
      expect(stored()).toBe(becomes);
    }
  });

  test("that is stored above the limit stays as it is until someone changes it", async () => {
    const field = await open(5000);
    expect(field).toHaveValue(5000);
    expect(state().dirty).toBe(false);

    type(field, "50");
    expect(stored()).toBe(50);
    expect(field).toHaveValue(50);
    expect(state().dirty).toBe(true);
  });
});
