import { afterEach, describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { stubResizeObserver } from "@/components/__tests__/stub-resize-observer";
import { useRunViewerStore, type RunData } from "@/lib/stores/run-viewer";
import { stepFixtures, triggerPayload } from "@/lib/lab/fixtures";
import { ResultPanel } from "../result-panel";

const judge = stepFixtures.find((s) => s.id === "judge")!;
const broken = stepFixtures.find((s) => s.id === "broken")!;

function loadRun({ judgeSlug }: { judgeSlug: string | null }) {
  const node = (
    id: string,
    type: string,
    label: string,
    slug: string | null,
  ) => ({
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
      ],
      edges: [],
    },
    workflowRunId: null,
    startedAt: null,
    completedAt: null,
    createdAt: "2026-11-28T09:30:00.000Z",
    stepResults: [result("node-judge", judge), result("node-broken", broken)],
  };
  useRunViewerStore.getState().setRun(run);
}

stubResizeObserver();

afterEach(() => {
  useRunViewerStore.setState({ run: null, nodes: [], selectedNodeId: null });
});

describe("ResultPanel", () => {
  test("copies output paths rooted at the node's slug", async () => {
    const user = userEvent.setup();
    loadRun({ judgeSlug: "judge" });
    useRunViewerStore.getState().selectNode("node-judge");
    renderWithProviders(<ResultPanel />);

    expect(
      screen.getByRole("region", { name: "Output: Structured output" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Copy path steps.judge.object.score",
      }),
    );
    expect(await navigator.clipboard.readText()).toBe(
      "steps.judge.object.score",
    );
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

    expect(
      screen.getByRole("button", { name: "Copy path trigger.prompt" }),
    ).toBeInTheDocument();
  });
});
