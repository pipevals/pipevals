import { describe, expect, test } from "bun:test";
import { loadGraph } from "../core/graph-loader";

describe("loadGraph", () => {
  test("normalises optional node and edge fields", () => {
    const graph = loadGraph({
      nodes: [
        { id: "a", type: "transform" },
        { id: "b", type: "transform" },
      ],
      edges: [{ id: "e1", sourceNodeId: "a", targetNodeId: "b" }],
    });

    expect(graph.nodes).toEqual([
      { id: "a", type: "transform", label: null, slug: null, config: {} },
      { id: "b", type: "transform", label: null, slug: null, config: {} },
    ]);
    expect(graph.edges).toEqual([
      {
        id: "e1",
        sourceNodeId: "a",
        sourceHandle: null,
        targetNodeId: "b",
        targetHandle: null,
      },
    ]);
  });

  test("keeps provided label, slug, config and handles", () => {
    const graph = loadGraph({
      nodes: [
        {
          id: "c",
          type: "condition",
          label: "Check",
          slug: "check",
          config: { expression: "x > 1" },
        },
        { id: "d", type: "transform", config: {} },
      ],
      edges: [
        {
          id: "e1",
          sourceNodeId: "c",
          sourceHandle: "true",
          targetNodeId: "d",
          targetHandle: "in",
        },
      ],
    });

    expect(graph.nodeMap.get("c")).toEqual({
      id: "c",
      type: "condition",
      label: "Check",
      slug: "check",
      config: { expression: "x > 1" },
    });
    expect(graph.edges[0].sourceHandle).toBe("true");
    expect(graph.edges[0].targetHandle).toBe("in");
  });

  //  a ──→ b
  //  └───→ c     d (isolated)
  test("builds node map and incoming/outgoing adjacency, with empty lists for isolated nodes", () => {
    const graph = loadGraph({
      nodes: ["a", "b", "c", "d"].map((id) => ({ id, type: "t", config: {} })),
      edges: [
        { id: "e1", sourceNodeId: "a", targetNodeId: "b" },
        { id: "e2", sourceNodeId: "a", targetNodeId: "c" },
      ],
    });

    expect([...graph.nodeMap.keys()]).toEqual(["a", "b", "c", "d"]);
    expect(graph.outgoing.get("a")!.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(graph.incoming.get("b")!.map((e) => e.id)).toEqual(["e1"]);
    expect(graph.incoming.get("c")!.map((e) => e.id)).toEqual(["e2"]);
    expect(graph.incoming.get("a")).toEqual([]);
    expect(graph.outgoing.get("d")).toEqual([]);
    expect(graph.incoming.get("d")).toEqual([]);
  });

  test("throws when an edge references a missing source node", () => {
    expect(() =>
      loadGraph({
        nodes: [{ id: "b", type: "t", config: {} }],
        edges: [{ id: "e1", sourceNodeId: "ghost", targetNodeId: "b" }],
      }),
    ).toThrow('Edge "e1" references missing node(s): source "ghost"');
  });

  test("throws when an edge references a missing target node", () => {
    expect(() =>
      loadGraph({
        nodes: [{ id: "a", type: "t", config: {} }],
        edges: [{ id: "e1", sourceNodeId: "a", targetNodeId: "ghost" }],
      }),
    ).toThrow('Edge "e1" references missing node(s): target "ghost"');
  });

  test("names both endpoints when source and target are missing", () => {
    expect(() =>
      loadGraph({
        nodes: [],
        edges: [{ id: "e9", sourceNodeId: "x", targetNodeId: "y" }],
      }),
    ).toThrow(
      new Error('Edge "e9" references missing node(s): source "x" target "y"'),
    );
  });
});
