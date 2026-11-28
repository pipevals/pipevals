// Layer 1: the walker's own orchestration cost. Persistence is an in-memory
// no-op and steps run directly, so the numbers are the floor every real run
// pays before any database or Workflow overhead.
//
//   bun bench/walker.ts

import {
  createWalker,
  type GraphSnapshot,
  type PersistenceAdapter,
} from "@pipevals/workflow-walker";
import { transformHandler } from "@/lib/pipeline/steps/transform";
import type { TransformConfig } from "@/lib/pipeline/types";
import { fmtMs, measure, table } from "./lib/measure";
import { shapes } from "./lib/graphs";

const graphs = new Map<string, GraphSnapshot>();

const memory: PersistenceAdapter = {
  async loadRunData(runId) {
    return { graphSnapshot: graphs.get(runId)!, triggerPayload: { value: 1 } };
  },
  async updateRunStatus() {},
  async recordStepRunning() {},
  async recordStepCompleted() {},
  async recordStepFailed() {},
};

const orchestrate = createWalker({
  persistence: memory,
  steps: {
    transform: {
      handler: (config, input) =>
        transformHandler(config as unknown as TransformConfig, input),
    },
  },
});

const rows = [];
for (const { name, graph } of shapes) {
  graphs.set(name, graph);
  const s = await measure(() => orchestrate(name), {
    warmup: 5,
    iterations: 50,
  });
  rows.push({
    graph: name,
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    "median per run": fmtMs(s.median),
    "p95 per run": fmtMs(s.p95),
    "per node": fmtMs(s.median / graph.nodes.length),
  });
}

table("Walker orchestration, in memory", rows);
