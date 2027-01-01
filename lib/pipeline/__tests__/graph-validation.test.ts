import { describe, expect, test } from "bun:test";
import {
  validateGraph,
  wouldCreateCycle,
  type GraphNode,
  type GraphEdge,
} from "../graph-validation";

function node(id: string, type = "transform"): GraphNode {
  return { id, type };
}

function conditionNode(id: string, config: Record<string, unknown> = {}): GraphNode {
  return {
    id,
    type: "condition",
    label: "Gate",
    config: {
      expression: "steps.score.value > 0.5",
      handles: ["true", "false"],
      ...config,
    },
  };
}

function edge(source: string, target: string, sourceHandle: string | null = null): GraphEdge {
  return {
    id: `${source}-${target}`,
    sourceNodeId: source,
    sourceHandle,
    targetNodeId: target,
    targetHandle: null,
  };
}

describe("validateGraph", () => {
  //  a → b → c
  test("accepts a valid linear DAG", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "b"), edge("b", "c")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  //  a ──→ b
  //  ├───→ c
  //  └───→ d
  test("accepts a valid fan-out DAG", () => {
    const nodes = [node("a"), node("b"), node("c"), node("d")];
    const edges = [edge("a", "b"), edge("a", "c"), edge("a", "d")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });

  //  a ─┐
  //     ├→ c
  //  b ─┘
  test("accepts a valid fan-in DAG", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "c"), edge("b", "c")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });

  //  a → b → c
  //  ↑       │
  //  └───────┘
  test("rejects a graph with a cycle", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "a")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "CYCLE_DETECTED")).toBe(true);
  });

  //  ╭───╮
  //  │ a │
  //  ╰─⟲─╯
  test("rejects a self-loop", () => {
    const nodes = [node("a")];
    const edges = [edge("a", "a")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "CYCLE_DETECTED")).toBe(true);
  });

  //  n0 → n1 → n2 → ... → n50   (51 nodes)
  test("rejects when exceeding 50-node limit", () => {
    const nodes = Array.from({ length: 51 }, (_, i) => node(`n${i}`));
    const edges = nodes.slice(0, -1).map((n, i) => edge(n.id, nodes[i + 1].id));
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "MAX_NODES_EXCEEDED")).toBe(true);
  });

  //  n0 → n1 → n2 → ... → n49   (50 nodes)
  test("accepts exactly 50 nodes", () => {
    const nodes = Array.from({ length: 50 }, (_, i) => node(`n${i}`));
    const edges = nodes.slice(0, -1).map((n, i) => edge(n.id, nodes[i + 1].id));
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });

  //  ◇ cond ──true──→ a
  //         └─false─→ b
  test("condition node with 2+ distinct handles is valid", () => {
    const nodes = [conditionNode("cond"), node("a"), node("b")];
    const edges = [edge("cond", "a", "true"), edge("cond", "b", "false")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });

  //  ◇ cond ──true──→ a        (missing second handle)
  test("condition node with fewer than 2 handles is invalid", () => {
    const nodes = [conditionNode("cond"), node("a")];
    const edges = [edge("cond", "a", "true")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "CONDITION_INSUFFICIENT_HANDLES")).toBe(true);
  });

  //  a → ◇ cond       (dead-end condition, no outgoing edges)
  test("condition node with no outgoing edges is invalid", () => {
    const nodes = [node("a"), conditionNode("cond")];
    const edges = [edge("a", "cond")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === "CONDITION_INSUFFICIENT_HANDLES")).toBe(true);
  });

  test("condition with an unparsable expression is invalid", () => {
    const nodes = [conditionNode("cond", { expression: "steps.a.score >" }), node("a"), node("b")];
    const edges = [edge("cond", "a", "true"), edge("cond", "b", "false")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      {
        code: "CONDITION_INVALID_EXPRESSION",
        message:
          'Condition "Gate" has an invalid expression: Expected a value after ">" at the end',
        nodeId: "cond",
      },
    ]);
  });

  test("condition with no expression is invalid", () => {
    const nodes = [conditionNode("cond", { expression: undefined }), node("a"), node("b")];
    const edges = [edge("cond", "a", "true"), edge("cond", "b", "false")];
    const result = validateGraph(nodes, edges);
    expect(result.errors.map((e) => e.code)).toEqual(["CONDITION_INVALID_EXPRESSION"]);
  });

  test("edge from a stale branch label is invalid", () => {
    const nodes = [conditionNode("cond", { handles: ["pass", "fail"] }), node("a"), node("b")];
    const edges = [edge("cond", "a", "true"), edge("cond", "b", "fail")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      {
        code: "CONDITION_UNKNOWN_HANDLE",
        message:
          'Edge "cond-a" leaves condition "Gate" from "true", which isn\'t one of its branches (pass, fail)',
        nodeId: "cond",
      },
    ]);
  });

  test("edge from a third stored handle is invalid", () => {
    const nodes = [
      conditionNode("cond", { handles: ["a", "b", "c"] }),
      node("x"),
      node("y"),
      node("z"),
    ];
    const edges = [edge("cond", "x", "a"), edge("cond", "y", "b"), edge("cond", "z", "c")];
    const result = validateGraph(nodes, edges);
    expect(result.errors.map((e) => e.code)).toEqual(["CONDITION_UNKNOWN_HANDLE"]);
  });

  test("condition with two equal labels is invalid", () => {
    const nodes = [conditionNode("cond", { handles: ["same", "same"] }), node("a")];
    const edges = [edge("cond", "a", "same")];
    const result = validateGraph(nodes, edges);
    expect(result.errors.map((e) => e.code)).toContain("CONDITION_DUPLICATE_LABELS");
  });

  // Settings can hold any JSON, and a branch is only followed by a text.
  test.each([
    [5],
    [true],
    ["ab"],
    [{}],
    [{ length: 2 }],
    [[]],
    [[5, 6]],
    [["a"]],
    [[["a"], ["b"]]],
  ])("a condition whose labels are stored as %j is invalid", (handles) => {
    const nodes = [conditionNode("cond", { handles }), node("a"), node("b")];
    const edges = [edge("cond", "a", "a"), edge("cond", "b", "b")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain("CONDITION_DUPLICATE_LABELS");
  });

  test.each([[101], ["101"], [[101]], [1e21]])(
    "a review step that asks %j reviewers is invalid",
    (requiredReviewers) => {
      const review = { ...node("review", "human_review"), config: { requiredReviewers } };
      expect(validateGraph([review], [])).toEqual({
        valid: false,
        errors: [
          {
            code: "MAX_REVIEWERS_EXCEEDED",
            message: 'Human review "review" can have at most 100 reviewers',
            nodeId: "review",
          },
        ],
      });
    },
  );

  test.each([[undefined], [null], [0], [-1], [2.5], ["3"], [100], ["many"], [{ toString: 5 }]])(
    "a review step that asks %j reviewers can be saved",
    (requiredReviewers) => {
      const review = { ...node("review", "human_review"), config: { requiredReviewers } };
      const other = { ...node("other"), config: { requiredReviewers: 101 } };
      expect(validateGraph([review, other], [])).toEqual({ valid: true, errors: [] });
    },
  );

  test.each([
    [0, 10_000],
    [1, 10_001],
    ["1", "10001"],
    [1, 2 ** 32],
    [1, 1e21],
  ])("a review step with a rating from %j to %j is invalid", (min, max) => {
    const fine = { name: "tone", type: "rating", min: 1, max: 5 };
    const rubric = [fine, { ...fine, name: "score", min, max }];
    const review = { ...node("review", "human_review"), config: { rubric } };
    expect(validateGraph([review], [])).toEqual({
      valid: false,
      errors: [
        {
          code: "MAX_SCORES_EXCEEDED",
          message: 'Human review "review" has more than 10,000 scores and options',
          nodeId: "review",
        },
      ],
    });
  });

  test("a review step whose ratings and choices have too many answers together is invalid", () => {
    const options = Array.from({ length: 5_001 }, (_, i) => `option ${i}`);
    const rubric = [
      { name: "score", type: "rating", min: 1, max: 5_000 },
      { name: "kind", type: "select", options },
    ];
    const save = (rubric: unknown[]) =>
      validateGraph([{ ...node("review", "human_review"), config: { rubric } }], []);

    expect(save(rubric).errors.map(({ code }) => code as string)).toEqual(["MAX_SCORES_EXCEEDED"]);
    expect(save(rubric.slice(0, 1)).valid).toBe(true);
    expect(save(rubric.slice(1)).valid).toBe(true);
  });

  test.each([
    [undefined],
    [null],
    ["text"],
    [{ type: "rating", min: 1, max: 1e21 }],
    [[null, 5, "text"]],
    [[{ type: "rating" }]],
    [[{ type: "rating", min: 1, max: 10_000 }]],
    [[{ type: "rating", min: { toString: 5 }, max: 5 }]],
    [[{ type: "text", min: 1, max: 1e21 }]],
  ])("a review step with the rubric %j can be saved", (rubric) => {
    const review = { ...node("review", "human_review"), config: { rubric } };
    const other = { ...node("other"), config: { rubric: [{ type: "rating", min: 1, max: 1e21 }] } };
    expect(validateGraph([review, other], [])).toEqual({ valid: true, errors: [] });
  });

  //  (empty)
  test("accepts an empty graph", () => {
    const result = validateGraph([], []);
    expect(result.valid).toBe(true);
  });

  //  a
  test("accepts a single node with no edges", () => {
    const result = validateGraph([node("a")], []);
    expect(result.valid).toBe(true);
  });

  //  a → c    b    d (human_review)
  test("every node without incoming edges is an entry node", () => {
    const nodes = [node("a"), node("b"), node("c"), node("d", "human_review")];
    const edges = [edge("a", "c")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  //  trigger → a → b
  test("a node fed only by the trigger node is an entry node", () => {
    const nodes = [node("trigger", "trigger"), node("a"), node("b")];
    const edges = [edge("trigger", "a"), edge("a", "b")];
    const result = validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  //  a → b → c → a   (cycle: no node lacks incoming edges)
  test("reports only the cycle when no node is an entry node", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "a")];
    const result = validateGraph(nodes, edges);
    expect(result.errors.map((e) => e.code)).toEqual(["CYCLE_DETECTED"]);
  });
});

function simpleEdge(source: string, target: string) {
  return { source, target };
}

describe("wouldCreateCycle", () => {
  //  ╭───╮
  //  │ a │
  //  ╰─⟲─╯   (+ a → a)
  test("self-loop returns true", () => {
    expect(wouldCreateCycle([], "a", "a")).toBe(true);
  });

  //  a → b
  //  ↑     │
  //  └─ ← ─┘   (+ b → a)
  test("direct back-edge creates a cycle", () => {
    const edges = [simpleEdge("a", "b")];
    expect(wouldCreateCycle(edges, "b", "a")).toBe(true);
  });

  //  a → b → c
  //  ↑         │
  //  └─── ← ──┘   (+ c → a)
  test("indirect cycle through chain", () => {
    const edges = [simpleEdge("a", "b"), simpleEdge("b", "c")];
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
  });

  //  a → b
  //  └─ ─ ─→ c   (+ a → c, no cycle)
  test("valid connection returns false", () => {
    const edges = [simpleEdge("a", "b")];
    expect(wouldCreateCycle(edges, "a", "c")).toBe(false);
  });

  //  a → b   x → y
  //  ↑              │
  //  └──── ← ──────┘   (+ y → a, no cycle)
  test("connection between disconnected subgraphs is valid", () => {
    const edges = [simpleEdge("a", "b"), simpleEdge("x", "y")];
    expect(wouldCreateCycle(edges, "y", "a")).toBe(false);
  });

  //  (no edges)   a ─ ─ → b   (+ a → b)
  test("no existing edges, new edge is valid", () => {
    expect(wouldCreateCycle([], "a", "b")).toBe(false);
  });

  //  a → b → c → d
  //      ↑         │
  //      └─── ← ──┘   (+ d → b)
  test("cycle in subpath of chain", () => {
    const edges = [simpleEdge("a", "b"), simpleEdge("b", "c"), simpleEdge("c", "d")];
    expect(wouldCreateCycle(edges, "d", "b")).toBe(true);
  });
});
