import { mock } from "bun:test";
import type { Edge, EdgeChange, Node, NodeChange } from "@xyflow/react";

/**
 * Stands in for xyflow's change helpers, which need a DOM: applies remove,
 * position and select changes to nodes, and remove changes to edges.
 */
export function mockXyflow() {
  mock.module("@xyflow/react", () => ({
    applyNodeChanges: <N extends Node>(
      changes: NodeChange<N>[],
      nodes: N[],
    ) => {
      let result = [...nodes];
      for (const change of changes) {
        if (change.type === "remove") {
          result = result.filter((n) => n.id !== change.id);
        }
        if (change.type === "position" && change.position) {
          const position = change.position;
          result = result.map((n) =>
            n.id === change.id ? { ...n, position } : n,
          );
        }
        if (change.type === "select") {
          result = result.map((n) =>
            n.id === change.id ? { ...n, selected: change.selected } : n,
          );
        }
      }
      return result;
    },
    applyEdgeChanges: <E extends Edge>(
      changes: EdgeChange<E>[],
      edges: E[],
    ) => {
      let result = [...edges];
      for (const change of changes) {
        if (change.type === "remove") {
          result = result.filter((e) => e.id !== change.id);
        }
      }
      return result;
    },
  }));
}

/** Replaces `fetch` for one test with a mock it can inspect. */
export function mockFetch(
  impl: (...args: Parameters<typeof fetch>) => Promise<Response>,
) {
  const fn = mock(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}
