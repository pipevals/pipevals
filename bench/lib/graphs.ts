// Graph shapes for the benchmarks. Every node is a `transform` that copies a
// value from its parents, so a run does real dot-path resolution but no I/O.

import type { GraphSnapshot } from "@pipevals/workflow-walker";

type Node = GraphSnapshot["nodes"][number];
type Edge = GraphSnapshot["edges"][number];

function node(id: string, mapping: Record<string, string>): Node {
  return {
    id,
    type: "transform",
    label: id,
    slug: id,
    config: { type: "transform", mapping },
  };
}

function edge(source: string, target: string): Edge {
  return {
    id: `${source}->${target}`,
    sourceNodeId: source,
    targetNodeId: target,
    sourceHandle: null,
    targetHandle: null,
  };
}

/** n nodes in a line: n1 → n2 → … → nN. */
export function chain(n: number): GraphSnapshot {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  for (let i = 1; i <= n; i++) {
    const id = `n${i}`;
    nodes.push(
      node(id, { value: i === 1 ? "trigger.value" : `steps.n${i - 1}.value` }),
    );
    if (i > 1) edges.push(edge(`n${i - 1}`, id));
  }
  return { nodes, edges };
}

/** One source, `width` parallel nodes, one sink that reads them all. */
export function fanOut(width: number): GraphSnapshot {
  const nodes: Node[] = [node("source", { value: "trigger.value" })];
  const edges: Edge[] = [];
  const sinkMapping: Record<string, string> = {};
  for (let i = 1; i <= width; i++) {
    const id = `w${i}`;
    nodes.push(node(id, { value: "steps.source.value" }));
    edges.push(edge("source", id), edge(id, "sink"));
    sinkMapping[id] = `steps.${id}.value`;
  }
  nodes.push(node("sink", sinkMapping));
  return { nodes, edges };
}

/** `depth` layers of `width` nodes, each node reading every node above it. */
export function layered(width: number, depth: number): GraphSnapshot {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  for (let l = 1; l <= depth; l++) {
    for (let i = 1; i <= width; i++) {
      const id = `l${l}_${i}`;
      const mapping: Record<string, string> =
        l === 1 ? { value: "trigger.value" } : {};
      if (l > 1) {
        for (let j = 1; j <= width; j++) {
          const parent = `l${l - 1}_${j}`;
          mapping[parent] = `steps.${parent}.value`;
          edges.push(edge(parent, id));
        }
        mapping.value = `steps.l${l - 1}_1.value`;
      }
      nodes.push(node(id, mapping));
    }
  }
  return { nodes, edges };
}

export const shapes: { name: string; graph: GraphSnapshot }[] = [
  { name: "chain 10", graph: chain(10) },
  { name: "chain 100", graph: chain(100) },
  { name: "fan-out 10", graph: fanOut(10) },
  { name: "fan-out 100", graph: fanOut(100) },
  { name: "layered 10×10", graph: layered(10, 10) },
];
