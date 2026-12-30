import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import { ConfigPanel } from "../config-panel";
import { nodeTypes } from "../nodes";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";
import { usePipelineBuilderStore, type PipelineNodeData } from "@/lib/stores/pipeline-builder";
import { snapshotToFlow } from "@/lib/stores/run-viewer";
import type { NodeConfig, StepType } from "@/lib/pipeline/types";

/** A finished step of each type, with every field that its settings can have. */
const FINISHED: Record<StepType, NodeConfig> = {
  api_request: {
    type: "api_request",
    url: "https://api.example.com/items",
    method: "PUT",
    headers: { Accept: "text/plain" },
    bodyTemplate: { id: "trigger.id" },
    timeoutMs: 5000,
    failOnErrorStatus: false,
  },
  ai_sdk: {
    type: "ai_sdk",
    model: "openai/gpt-4o",
    promptTemplate: "Score {{trigger.text}}",
    temperature: 0.2,
    maxTokens: 100,
    responseFormat: { type: "object" },
  },
  sandbox: {
    type: "sandbox",
    runtime: "python",
    code: "def main(input): return 1",
    timeout: 5000,
    allowDomains: ["api.example.com"],
    env: { MODE: "fast" },
  },
  condition: { type: "condition", expression: "trigger.score > 3", handles: ["pass", "fail"] },
  transform: { type: "transform", mapping: { score: "trigger.score" } },
  metric_capture: { type: "metric_capture", metrics: { score: "trigger.score" } },
  human_review: {
    type: "human_review",
    display: { Answer: "trigger.answer" },
    rubric: [{ name: "verdict", type: "select", options: ["good", "bad"] }],
    requiredReviewers: 2,
  },
};

const ODD_VALUES = {
  "a number": 5,
  null: null,
  "a boolean": true,
  "an object": { a: 5 },
  "a list": ["a", "b"],
  "a list of wrong things": [null, { a: 5 }],
  "a text": "text",
  "an object that can't be printed": { a: { toString: 5 }, toString: 5 },
};

const ODD_RUBRICS = {
  "an empty field": [null],
  "a field without a type": [{ name: "verdict" }],
  "a select without options": [{ name: "verdict", type: "select" }],
  "a select whose options are a text": [{ name: "verdict", type: "select", options: "good, bad" }],
  "a name that can't be printed": [{ name: { toString: 5 }, type: "boolean", label: "Fine?" }],
  "a type that can't be printed": [{ name: "verdict", type: { toString: 5 } }],
};

const stored: [name: string, type: StepType, config: unknown][] = Object.entries(FINISHED).flatMap(
  ([key, finished]) => {
    const type = key as StepType;
    const { type: _, ...fields } = finished;
    return [
      [`${type} with empty settings`, type, {}],
      [`${type} without settings`, type, undefined],
      ...Object.keys(fields).flatMap((field) =>
        Object.entries(ODD_VALUES).map(([name, value]) => [
          `${type} whose ${field} is ${name}`,
          type,
          { ...finished, [field]: value },
        ]),
      ),
    ] as [string, StepType, unknown][];
  },
);
for (const [name, rubric] of Object.entries(ODD_RUBRICS)) {
  stored.push([
    `human_review whose rubric has ${name}`,
    "human_review",
    { ...FINISHED.human_review, rubric },
  ]);
}

const state = () => usePipelineBuilderStore.getState();
const step = () => state().nodes.find((n) => n.id === "step")!;

const MODEL = { id: "openai/gpt-4o", name: "GPT-4o", provider: "openai" };
const originalFetch = globalThis.fetch;
let requests: string[];

/** Opens a pipeline with one stored step, through the editor's own `load`. */
async function open(type: StepType, config: unknown) {
  requests = [];
  globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = requestUrl(input);
    requests.push(`${init?.method ?? "GET"} ${pathname}`);
    if (pathname === "/api/models") return jsonResponse({ models: [MODEL] });
    // Their menu doesn't need them here.
    if (pathname === "/api/secrets") return new Promise<Response>(() => {});
    const node = { id: "step", type, position: { x: 0, y: 0 } };
    const data = { label: "Step", slug: "step", config };
    return jsonResponse({ nodes: [{ ...node, data }], edges: [] });
  }) as unknown as typeof fetch;
  await state().load("p1");
}

function drawOnCanvas(type: StepType, data: PipelineNodeData) {
  const Node = nodeTypes[type] as React.ComponentType<Partial<NodeProps>>;
  const { container, unmount } = render(
    <ReactFlowProvider>
      <Node id="step" type={type} data={data} selected={false} />
    </ReactFlowProvider>,
  );
  const outputs = [...container.querySelectorAll(".source")].map((handle) =>
    handle.getAttribute("data-handleid"),
  );
  unmount();
  return outputs;
}

async function openPanel() {
  usePipelineBuilderStore.setState({ selectedNodeId: "step" });
  const { container } = renderWithProviders(<ConfigPanel />);
  // The models arrive after the first render.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(container.querySelector("aside")).toHaveTextContent("Configure");
}

/** The same step in a run, which keeps the settings of its time. */
function stepInRun(type: StepType, config: unknown) {
  const node = { id: "step", type, label: "Step", config, positionX: 0, positionY: 0 };
  const snapshot = { nodes: [node], edges: [] } as Parameters<typeof snapshotToFlow>[0];
  return snapshotToFlow(snapshot).nodes[0];
}

beforeEach(() => {
  usePipelineBuilderStore.setState(usePipelineBuilderStore.getInitialState(), true);
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe("a stored step", () => {
  test.each(Object.values(FINISHED))("comes through as it is: $type", async (config) => {
    await open(config.type, config);
    expect(step().data.config).toEqual({ ...config });
    expect(stepInRun(config.type, config).data.config).toEqual({ ...config });
    await openPanel();
  });

  test.each(stored)("opens: %s", async (_name, type, config) => {
    await open(type, config);
    const outputs = drawOnCanvas(type, step().data);
    expect(outputs).toHaveLength(type === "condition" ? 2 : 1);
    await openPanel();
    expect(drawOnCanvas(type, stepInRun(type, config).data)).toEqual(outputs);
  });

  test("opening one marks nothing as changed and saves nothing", async () => {
    await open("condition", { expression: null, handles: 5 });
    await openPanel();

    expect(state().dirty).toBe(false);
    expect(state().canUndo()).toBe(false);
    expect(requests.filter((request) => !request.startsWith("GET "))).toEqual([]);
  });

  test("can be repaired in the panel", async () => {
    await open("sandbox", { runtime: "node", code: null, timeout: 5000 });
    await openPanel();
    fireEvent.change(screen.getByLabelText("Runtime"), { target: { value: "python" } });

    expect(step().data.config).toMatchObject({ runtime: "python", timeout: 5000 });
    expect(step().data.config.code).toContain("def main(input)");
  });
});
