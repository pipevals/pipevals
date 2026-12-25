import { afterEach, describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { useRunViewerStore, type RunData } from "@/lib/stores/run-viewer";
import { stepFixtures, triggerPayload } from "@/lib/lab/fixtures";
import { ResultPanel } from "../result-panel";

const judge = stepFixtures.find((s) => s.id === "judge")!;
const broken = stepFixtures.find((s) => s.id === "broken")!;
const capture = stepFixtures.find((s) => s.id === "capture")!;

function loadRun({
  judgeSlug,
  metrics = {},
}: {
  judgeSlug: string | null;
  metrics?: Record<string, unknown>;
}) {
  const node = (id: string, type: string, label: string, slug: string | null) => ({
    id,
    type,
    label,
    slug,
    config: {},
    positionX: 0,
    positionY: 0,
  });
  const result = (nodeId: string, s: (typeof stepFixtures)[number]) => ({
    id: `sr-${nodeId}`,
    runId: "run-1",
    nodeId,
    status: s.status,
    input: s.input as Record<string, unknown>,
    output: s.output as Record<string, unknown> | null,
    error: (s.error ?? null) as Record<string, unknown> | null,
    durationMs: s.durationMs,
    startedAt: "2026-11-28T09:30:00.000Z",
    completedAt: "2026-11-28T09:30:01.116Z",
  });
  const run: RunData = {
    id: "run-1",
    pipelineId: "pipe-1",
    pipelineSlug: "showcase",
    status: "failed",
    triggerPayload,
    triggerSchema: {},
    graphSnapshot: {
      nodes: [
        node("node-judge", "ai_sdk", "Judge", judgeSlug),
        node("node-broken", "transform", "Extract answer", "broken"),
        node("node-capture", "metric_capture", "Capture metrics", "capture"),
      ],
      edges: [],
    },
    workflowRunId: null,
    startedAt: null,
    completedAt: null,
    createdAt: "2026-11-28T09:30:00.000Z",
    stepResults: [
      result("node-judge", judge),
      result("node-broken", broken),
      result("node-capture", { ...capture, output: { metrics } }),
    ],
  };
  useRunViewerStore.getState().setRun(run);
}

afterEach(() => {
  useRunViewerStore.setState({ run: null, nodes: [], selectedNodeId: null });
});

describe("ResultPanel", () => {
  test("copies output paths rooted at the node's slug", async () => {
    const user = userEvent.setup();
    loadRun({ judgeSlug: "judge" });
    useRunViewerStore.getState().selectNode("node-judge");
    renderWithProviders(<ResultPanel />);

    expect(screen.getByRole("region", { name: "Output: Structured output" })).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Copy path steps.judge.object.score",
      }),
    );
    expect(await navigator.clipboard.readText()).toBe("steps.judge.object.score");
  });

  test("falls back to the node id when the node has no slug", async () => {
    loadRun({ judgeSlug: null });
    useRunViewerStore.getState().selectNode("node-judge");
    renderWithProviders(<ResultPanel />);

    expect(
      screen.getByRole("button", {
        name: "Copy path steps.node-judge.object.score",
      }),
    ).toBeInTheDocument();
  });

  test("shows a failed step's error by name with its stack folded", () => {
    loadRun({ judgeSlug: "judge" });
    useRunViewerStore.getState().selectNode("node-broken");
    renderWithProviders(<ResultPanel />);

    const error = screen.getByRole("region", { name: "Error: Error" });
    expect(error).toHaveTextContent("DotPathError");
    expect(screen.getByRole("button", { name: /Stack trace/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  test("shows the trigger payload with paths rooted at trigger", () => {
    loadRun({ judgeSlug: "judge" });
    renderWithProviders(<ResultPanel />);

    expect(screen.getByRole("button", { name: "Copy path trigger.prompt" })).toBeInTheDocument();
  });

  test("shows a metric of any JSON type as one line of text", () => {
    const metrics = {
      hidden: { toString: 1 },
      nested: { tone: { warm: 4 } },
      list: ["a", 2, null],
      fraction: 0.85234567,
      count: 1693,
      label: "good",
      missing: null,
    };
    loadRun({ judgeSlug: "judge", metrics });
    renderWithProviders(<ResultPanel />);

    const shown = Object.keys(metrics).map((name) => {
      const value = screen.getByText(name).nextElementSibling;
      return { name, text: value?.textContent, title: value?.getAttribute("title") };
    });
    expect(shown).toEqual([
      { name: "hidden", text: "{ toString: 1 }", title: "{ toString: 1 }" },
      { name: "nested", text: "{ tone: {…} }", title: "{ tone: {…} }" },
      { name: "list", text: '["a", 2, null]', title: '["a", 2, null]' },
      { name: "fraction", text: "0.8523", title: "0.85234567" },
      { name: "count", text: "1693", title: "1693" },
      { name: "label", text: "good", title: "good" },
      { name: "missing", text: "—", title: "" },
    ]);
  });
});
