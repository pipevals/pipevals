import type React from "react";
import { create } from "zustand";
import type { Node, Edge } from "@xyflow/react";
import { BranchResolver, loadGraph } from "@pipevals/workflow-walker";
import type { PipelineNodeData } from "./pipeline-builder";
import { runStatusEnum, stepResultStatusEnum } from "@/lib/db/pipeline-schema";

export type RunNode = Node<PipelineNodeData>;
export type RunEdge = Edge;

export type RunStatus = (typeof runStatusEnum)[number];
export type StepResultStatus = (typeof stepResultStatusEnum)[number];

const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

const CANCELLABLE_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "pending",
  "running",
  "awaiting_review",
]);

export function isTerminalRunStatus(status: string | undefined): boolean {
  return TERMINAL_RUN_STATUSES.has(status as RunStatus);
}

export function isCancellableRunStatus(status: string | undefined): boolean {
  return CANCELLABLE_RUN_STATUSES.has(status as RunStatus);
}

export interface StepResult {
  id: string;
  runId: string;
  nodeId: string;
  status: StepResultStatus;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  durationMs: number | null;
  startedAt: string | null;
  completedAt: string | null;
}

interface GraphSnapshot {
  nodes: {
    id: string;
    type: string;
    label: string | null;
    slug?: string | null;
    config: Record<string, unknown>;
    positionX: number;
    positionY: number;
  }[];
  edges: {
    id: string;
    sourceNodeId: string;
    sourceHandle: string | null;
    targetNodeId: string;
    targetHandle: string | null;
    label: string | null;
  }[];
}

export interface RunData {
  id: string;
  pipelineId: string;
  pipelineSlug: string | null;
  status: RunStatus;
  triggerPayload: Record<string, unknown> | null;
  triggerSchema: Record<string, unknown>;
  graphSnapshot: GraphSnapshot;
  workflowRunId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  stepResults: StepResult[];
}

export interface RunViewerState {
  run: RunData | null;
  nodes: RunNode[];
  edges: RunEdge[];
  selectedNodeId: string | null;
  loading: boolean;
  error: string | null;

  selectNode: (nodeId: string | null) => void;
  load: (pipelineId: string, runId: string) => Promise<void>;
  setRun: (run: RunData) => void;
}

export function buildStepStatusMap(
  stepResults: StepResult[],
): Record<string, StepResultStatus> {
  const map: Record<string, StepResultStatus> = {};
  for (const sr of stepResults) {
    map[sr.nodeId] = sr.status;
  }
  return map;
}

/**
 * Nodes without a result that the walker will never run, because they sit on
 * a condition branch that wasn't taken. The walker doesn't record skipped
 * steps, so the viewer works them out with the walker's own branch rules.
 */
export function findSkippedNodes(
  snapshot: GraphSnapshot,
  stepResults: StepResult[],
): Set<string> {
  const graph = loadGraph(snapshot);
  const resolver = new BranchResolver(new Set(["condition"]));
  const completed = new Set<string>();
  const hasResult = new Set(stepResults.map((sr) => sr.nodeId));
  for (const sr of stepResults) {
    if (sr.status !== "completed") continue;
    completed.add(sr.nodeId);
    const branch = (sr.output as { branch?: unknown } | null)?.branch;
    if (
      graph.nodeMap.get(sr.nodeId)?.type === "condition" &&
      typeof branch === "string"
    ) {
      resolver.recordBranchResult(sr.nodeId, branch);
    }
  }
  const memo = new Map<string, boolean>();
  const skipped = new Set<string>();
  for (const node of graph.nodes) {
    if (hasResult.has(node.id)) continue;
    if (!resolver.isNodeReachable(node.id, graph, completed, memo)) {
      skipped.add(node.id);
    }
  }
  return skipped;
}

export type EdgeState = "traversed" | "active" | "inactive" | "pending";

export const EDGE_STYLES: Record<
  EdgeState,
  { style: React.CSSProperties; animated: boolean }
> = {
  traversed: {
    style: { stroke: "var(--primary)", strokeWidth: 2, opacity: 1 },
    animated: false,
  },
  active: {
    style: { stroke: "var(--primary)", strokeWidth: 2, opacity: 1 },
    animated: true,
  },
  inactive: {
    style: {
      stroke: "var(--muted-foreground)",
      strokeWidth: 1,
      opacity: 0.25,
      strokeDasharray: "5 5",
    },
    animated: false,
  },
  pending: {
    style: { stroke: "var(--muted-foreground)", strokeWidth: 1, opacity: 0.5 },
    animated: false,
  },
};

export function computeEdgeState(
  edge: GraphSnapshot["edges"][number],
  statusMap: Record<string, StepResultStatus>,
  resultMap: Record<string, StepResult>,
  nodeTypeMap: Record<string, string>,
): EdgeState {
  const sourceStatus = statusMap[edge.sourceNodeId];
  const targetStatus = statusMap[edge.targetNodeId];
  const sourceType = nodeTypeMap[edge.sourceNodeId];

  if (
    sourceType === "condition" &&
    sourceStatus &&
    sourceStatus !== "pending"
  ) {
    const sourceResult = resultMap[edge.sourceNodeId];
    const activeBranch = (sourceResult?.output as { branch?: string } | null)
      ?.branch;
    if (activeBranch && edge.sourceHandle !== activeBranch) {
      return "inactive";
    }
  }

  if (sourceStatus === "skipped") return "inactive";

  const sourceFinished =
    sourceStatus === "completed" || sourceStatus === "failed";
  const targetFinished =
    targetStatus === "completed" || targetStatus === "failed";

  if (sourceFinished && targetFinished) return "traversed";
  if (
    sourceFinished &&
    (targetStatus === "running" || targetStatus === "pending")
  )
    return "active";
  if (targetStatus === "skipped") return "inactive";
  return "pending";
}

export function snapshotToFlow(
  snapshot: GraphSnapshot,
  stepResults: StepResult[] = [],
): {
  nodes: RunNode[];
  edges: RunEdge[];
} {
  const statusMap = buildStepStatusMap(stepResults);
  for (const id of findSkippedNodes(snapshot, stepResults)) {
    statusMap[id] = "skipped";
  }
  const resultMap: Record<string, StepResult> = {};
  for (const sr of stepResults) {
    resultMap[sr.nodeId] = sr;
  }
  const nodeTypeMap: Record<string, string> = {};
  for (const n of snapshot.nodes) {
    nodeTypeMap[n.id] = n.type;
  }

  const nodes: RunNode[] = snapshot.nodes.map((n) => ({
    id: n.id,
    type: n.type,
    position: { x: n.positionX, y: n.positionY },
    data: {
      label: n.label,
      slug: n.slug ?? null,
      config: n.config,
      stepStatus: statusMap[n.id] ?? ("pending" as StepResultStatus),
    },
    draggable: false,
    connectable: false,
    selectable: true,
  }));

  const edges: RunEdge[] = snapshot.edges.map((e) => {
    const state = computeEdgeState(e, statusMap, resultMap, nodeTypeMap);
    const { style, animated } = EDGE_STYLES[state];
    return {
      id: e.id,
      source: e.sourceNodeId,
      sourceHandle: e.sourceHandle ?? undefined,
      target: e.targetNodeId,
      targetHandle: e.targetHandle ?? undefined,
      label: e.label ?? undefined,
      style,
      animated,
    };
  });

  return { nodes, edges };
}

export const useRunViewerStore = create<RunViewerState>((set) => ({
  run: null,
  nodes: [],
  edges: [],
  selectedNodeId: null,
  loading: false,
  error: null,

  selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

  setRun: (run) => {
    const { nodes, edges } = snapshotToFlow(run.graphSnapshot, run.stepResults);
    set({ run, nodes, edges });
  },

  load: async (pipelineId, runId) => {
    set({ loading: true, error: null });
    try {
      const res = await fetch(`/api/pipelines/${pipelineId}/runs/${runId}`);
      if (!res.ok) throw new Error("Failed to load run");
      const data: RunData = await res.json();
      const { nodes, edges } = snapshotToFlow(
        data.graphSnapshot,
        data.stepResults,
      );
      set({ run: data, nodes, edges, selectedNodeId: null });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to load run",
      });
    } finally {
      set({ loading: false });
    }
  },
}));
