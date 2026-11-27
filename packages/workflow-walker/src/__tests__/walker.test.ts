import { describe, expect, spyOn, test } from "bun:test";
import { createWalker } from "../walker";
import { BranchResolver } from "../core/branch-resolver";
import type { HookAdapter, PersistenceAdapter } from "../adapters";
import type { WalkerNode } from "../core/graph-loader";
import type {
  GraphSnapshot,
  StepHandler,
  StepInput,
  StepOutput,
  StepRegistry,
} from "../types";

// ─────────────────────────────────────────────────────────────────────────────
// Harness
//
// The "use step" / "use workflow" directives are inert strings outside the
// Workflow compiler, so `orchestrate` runs directly against in-memory fakes.
// Every node's config carries `name: <node id>` so the shared handler knows
// which node it is executing.
// ─────────────────────────────────────────────────────────────────────────────

const RUN_ID = "run-1";

type NodeSpec =
  | string
  | {
      id: string;
      type?: string;
      slug?: string;
      label?: string;
      config?: Record<string, unknown>;
    };

const cond = (id: string): NodeSpec => ({ id, type: "cond" });

/** Builds a snapshot. Edges are written "a->b" or, with a source handle, "a:true->b". */
function snapshot(nodes: NodeSpec[], edges: string[] = []): GraphSnapshot {
  return {
    nodes: nodes.map((spec) => {
      const n = typeof spec === "string" ? { id: spec } : spec;
      return {
        id: n.id,
        type: n.type ?? "work",
        label: n.label ?? null,
        slug: n.slug ?? null,
        config: { name: n.id, ...n.config },
      };
    }),
    edges: edges.map((spec, i) => {
      const match = /^(\w+)(?::(\w+))?->(\w+)$/.exec(spec);
      if (!match) throw new Error(`Bad edge spec "${spec}"`);
      const [, sourceNodeId, sourceHandle, targetNodeId] = match;
      return {
        id: `e${i}`,
        sourceNodeId,
        sourceHandle: sourceHandle ?? null,
        targetNodeId,
        targetHandle: null,
      };
    }),
  };
}

const out = (id: string): StepOutput => ({ value: `${id}-out` });

type Call = [method: keyof PersistenceAdapter, ...args: unknown[]];

interface HarnessOptions {
  graph: GraphSnapshot;
  trigger?: Record<string, unknown>;
  /** Handler behaviour per node id. Default: resolve to `out(id)`. */
  behaviours?: Record<string, (input: StepInput) => Promise<StepOutput>>;
  hooks?: HookAdapter;
  /** Replaces individual persistence methods (the call is still recorded). */
  persistence?: Partial<PersistenceAdapter>;
  /** Observes every persistence call synchronously, as it is made. */
  onCall?: (call: Call) => void;
}

function createHarness(opts: HarnessOptions) {
  const calls: Call[] = [];
  const executed: {
    id: string;
    config: Record<string, unknown>;
    input: StepInput;
  }[] = [];
  const over = opts.persistence ?? {};
  const record = (call: Call) => {
    calls.push(call);
    opts.onCall?.(call);
  };

  const persistence: PersistenceAdapter = {
    async loadRunData(runId) {
      record(["loadRunData", runId]);
      if (over.loadRunData) return over.loadRunData(runId);
      return { graphSnapshot: opts.graph, triggerPayload: opts.trigger ?? {} };
    },
    async updateRunStatus(runId, status) {
      record(["updateRunStatus", runId, status]);
      await over.updateRunStatus?.(runId, status);
    },
    async recordStepRunning(runId, nodeId) {
      record(["recordStepRunning", runId, nodeId]);
      await over.recordStepRunning?.(runId, nodeId);
    },
    async recordStepCompleted(runId, nodeId, input, output, durationMs) {
      record(["recordStepCompleted", runId, nodeId, input, output, durationMs]);
      await over.recordStepCompleted?.(
        runId,
        nodeId,
        input,
        output,
        durationMs,
      );
    },
    async recordStepFailed(runId, nodeId, input, error, durationMs) {
      record(["recordStepFailed", runId, nodeId, input, error, durationMs]);
      await over.recordStepFailed?.(runId, nodeId, input, error, durationMs);
    },
  };

  const handler: StepHandler = async (config, input) => {
    const id = config.name as string;
    executed.push({ id, config, input });
    const behaviour = opts.behaviours?.[id];
    return behaviour ? behaviour(input) : out(id);
  };

  const steps: StepRegistry = {
    work: { handler },
    cond: { handler, branches: true },
  };

  const orchestrate = createWalker({ persistence, steps, hooks: opts.hooks });

  return {
    orchestrate: () => orchestrate(RUN_ID),
    calls,
    executed,
    /** Node ids whose handler ran, in start order. */
    ran: () => executed.map((e) => e.id),
    inputOf: (id: string) => executed.find((e) => e.id === id)?.input,
    statuses: () =>
      calls.filter((c) => c[0] === "updateRunStatus").map((c) => c[2]),
    /** Node ids passed to the given step-level persistence method, in call order. */
    stepCalls: (method: keyof PersistenceAdapter) =>
      calls.filter((c) => c[0] === method).map((c) => c[2]),
    /** Every step-level persistence call that mentions `nodeId`. */
    callsFor: (nodeId: string) =>
      calls.filter((c) => c[0].startsWith("recordStep") && c[2] === nodeId),
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: () => string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message())), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves only once `parties` callers have arrived. If the walker ran the
 * parties one after another the first would never be released, so it rejects
 * after `ms` with a clear message instead of hanging the test.
 */
function barrier(parties: number, ms = 1000) {
  let arrived = 0;
  const all = deferred();
  return {
    arrive() {
      arrived++;
      if (arrived === parties) all.resolve();
      return withTimeout(
        all.promise,
        ms,
        () =>
          `barrier: only ${arrived}/${parties} nodes started — they did not run concurrently`,
      );
    },
  };
}

/** Drains the microtask queue (all fakes settle via microtasks). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function suspendOn(
  type: string,
  execute: (input: StepInput, node: WalkerNode) => Promise<StepOutput>,
) {
  const suspended: { runId: string; node: WalkerNode; input: StepInput }[] = [];
  const checked: string[] = [];
  const hooks: HookAdapter = {
    shouldSuspend(node) {
      checked.push(node.id);
      return node.type === type;
    },
    async executeSuspendable(runId, node, input) {
      suspended.push({ runId, node, input });
      return execute(input, node);
    },
  };
  return { hooks, suspended, checked };
}

// ─────────────────────────────────────────────────────────────────────────────
// Linear execution & persistence contract
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: linear pipeline", () => {
  //  A(alpha) → B(beta) → C(gamma)
  const graph = snapshot(
    [
      { id: "A", slug: "alpha" },
      { id: "B", slug: "beta", config: { prompt: "steps.alpha.value" } },
      { id: "C", slug: "gamma" },
    ],
    ["A->B", "B->C"],
  );
  const trigger = { prompt: "hello" };

  test("runs handlers in order, passing the direct predecessor's output by id and slug", async () => {
    const h = createHarness({ graph, trigger });

    const results = await h.orchestrate();

    expect(h.ran()).toEqual(["A", "B", "C"]);
    expect(h.inputOf("A")).toEqual({ steps: {}, trigger });
    expect(h.inputOf("B")).toEqual({
      steps: { A: out("A"), alpha: out("A") },
      trigger,
    });
    // Only direct predecessors are included — A is not visible to C.
    expect(h.inputOf("C")).toEqual({
      steps: { B: out("B"), beta: out("B") },
      trigger,
    });
    // Node config is passed to the handler verbatim.
    expect(h.executed[1].config).toEqual({
      name: "B",
      prompt: "steps.alpha.value",
    });
    expect(results).toEqual({ A: out("A"), B: out("B"), C: out("C") });
  });

  test("persistence: load → running → per node running/completed → completed", async () => {
    const h = createHarness({ graph, trigger });

    await h.orchestrate();

    const duration = expect.any(Number);
    expect(h.calls).toEqual([
      ["loadRunData", RUN_ID],
      ["updateRunStatus", RUN_ID, "running"],
      ["recordStepRunning", RUN_ID, "A"],
      [
        "recordStepCompleted",
        RUN_ID,
        "A",
        { steps: {}, trigger },
        out("A"),
        duration,
      ],
      ["recordStepRunning", RUN_ID, "B"],
      [
        "recordStepCompleted",
        RUN_ID,
        "B",
        { steps: { A: out("A"), alpha: out("A") }, trigger },
        out("B"),
        duration,
      ],
      ["recordStepRunning", RUN_ID, "C"],
      [
        "recordStepCompleted",
        RUN_ID,
        "C",
        { steps: { B: out("B"), beta: out("B") }, trigger },
        out("C"),
        duration,
      ],
      ["updateRunStatus", RUN_ID, "completed"],
    ]);
    for (const call of h.calls.filter((c) => c[0] === "recordStepCompleted")) {
      expect(call[5] as number).toBeGreaterThanOrEqual(0);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Parallelism
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: fan-out / fan-in", () => {
  //  A ──→ B
  //  ├───→ C
  //  └───→ D
  test("fan-out: B, C and D run concurrently in the same level", async () => {
    const gate = barrier(3);
    const behaviours = Object.fromEntries(
      ["B", "C", "D"].map((id) => [
        id,
        async () => {
          await gate.arrive();
          return out(id);
        },
      ]),
    );
    const h = createHarness({
      graph: snapshot(["A", "B", "C", "D"], ["A->B", "A->C", "A->D"]),
      behaviours,
    });

    const results = await h.orchestrate();

    expect(h.ran()).toEqual(["A", "B", "C", "D"]);
    // All three were marked running before any of them completed.
    const lifecycle = h.calls
      .filter((c) => ["B", "C", "D"].includes(c[2] as string))
      .map((c) => c[0]);
    expect(lifecycle.slice(0, 3)).toEqual([
      "recordStepRunning",
      "recordStepRunning",
      "recordStepRunning",
    ]);
    for (const id of ["B", "C", "D"]) {
      expect(h.inputOf(id)?.steps).toEqual({ A: out("A") });
    }
    expect(Object.keys(results).sort()).toEqual(["A", "B", "C", "D"]);
  });

  //  A ──→ B ─┐
  //  └───→ C ─┴→ D
  test("fan-in: D waits for both B and C, even when B finishes first", async () => {
    const cStarted = deferred();
    const releaseC = deferred();
    const h = createHarness({
      graph: snapshot(["A", "B", "C", "D"], ["A->B", "A->C", "B->D", "C->D"]),
      behaviours: {
        C: async () => {
          cStarted.resolve();
          await releaseC.promise;
          return out("C");
        },
      },
    });

    const run = h.orchestrate();
    await cStarted.promise;
    await flush();

    expect(h.stepCalls("recordStepCompleted")).toEqual(["A", "B"]);
    expect(h.ran()).not.toContain("D");
    expect(h.callsFor("D")).toEqual([]);

    releaseC.resolve();
    await run;

    expect(h.ran()).toEqual(["A", "B", "C", "D"]);
    expect(h.inputOf("D")?.steps).toEqual({ B: out("B"), C: out("C") });
  });

  //  A (slow) → B
  //  X ───────→ Y
  test("levels are barriers: Y waits for unrelated A because A is in the previous level (current behaviour)", async () => {
    const releaseA = deferred();
    const h = createHarness({
      graph: snapshot(["A", "B", "X", "Y"], ["A->B", "X->Y"]),
      behaviours: {
        A: async () => {
          await releaseA.promise;
          return out("A");
        },
      },
    });

    const run = h.orchestrate();
    await flush();

    // X is done and Y depends only on X, but Y has not started.
    expect(h.stepCalls("recordStepCompleted")).toEqual(["X"]);
    expect(h.ran()).toEqual(["A", "X"]);

    releaseA.resolve();
    await run;

    expect(h.ran()).toEqual(["A", "X", "B", "Y"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Conditional branching
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: branching", () => {
  //  ◇ c ──true──→ X → X2
  //      └─false─→ Y → Y2
  test("a branching node selecting 'true' runs only the 'true' path", async () => {
    const h = createHarness({
      graph: snapshot(
        [cond("c"), "X", "X2", "Y", "Y2"],
        ["c:true->X", "X->X2", "c:false->Y", "Y->Y2"],
      ),
      behaviours: { c: async () => ({ branch: "true" }) },
    });

    const results = await h.orchestrate();

    expect(h.ran()).toEqual(["c", "X", "X2"]);
    expect(h.callsFor("Y")).toEqual([]);
    expect(h.callsFor("Y2")).toEqual([]);
    expect(Object.keys(results)).toEqual(["c", "X", "X2"]);
    expect(h.statuses()).toEqual(["running", "completed"]);
  });

  //  ◇ c ──true──→ X ─┐
  //      └─false─→ Y ─┴→ M
  test.each(["true", "false"])(
    "convergence node after the branch runs once, fed only by the active '%s' path",
    async (branch) => {
      const h = createHarness({
        graph: snapshot(
          [cond("c"), "X", "Y", "M"],
          ["c:true->X", "c:false->Y", "X->M", "Y->M"],
        ),
        behaviours: { c: async () => ({ branch }) },
      });

      await h.orchestrate();

      const taken = branch === "true" ? "X" : "Y";
      const skipped = branch === "true" ? "Y" : "X";
      expect(h.ran()).toEqual(["c", taken, "M"]);
      expect(h.callsFor(skipped)).toEqual([]);
      expect(h.inputOf("M")?.steps).toEqual({ [taken]: out(taken) });
    },
  );

  //  ◇ c ──true──→ X
  //      └─false─→ Y
  test.each([
    ["no branch key", { verdict: true }],
    ["a non-string branch", { branch: 1 }],
    ["a null branch", { branch: null }],
  ])(
    "a branching node whose output has %s leaves every outgoing edge active",
    async (_label, output) => {
      const h = createHarness({
        graph: snapshot([cond("c"), "X", "Y"], ["c:true->X", "c:false->Y"]),
        behaviours: { c: async () => output as StepOutput },
      });

      await h.orchestrate();

      expect(h.ran()).toEqual(["c", "X", "Y"]);
    },
  );

  //  w ──true──→ X        (w is NOT a branching type)
  //    └─false─→ Y
  test("a non-branching node returning { branch } does not affect routing", async () => {
    const h = createHarness({
      graph: snapshot(["w", "X", "Y"], ["w:true->X", "w:false->Y"]),
      behaviours: { w: async () => ({ branch: "true" }) },
    });

    await h.orchestrate();

    expect(h.ran()).toEqual(["w", "X", "Y"]);
  });

  //  ◇ c ──true──→ X
  //      └─false─→ Y        (c selects "maybe")
  test("a branch that matches no outgoing handle skips all downstream nodes and still completes", async () => {
    const h = createHarness({
      graph: snapshot([cond("c"), "X", "Y"], ["c:true->X", "c:false->Y"]),
      behaviours: { c: async () => ({ branch: "maybe" }) },
    });

    await expect(h.orchestrate()).resolves.toEqual({ c: { branch: "maybe" } });
    expect(h.ran()).toEqual(["c"]);
    expect(h.statuses()).toEqual(["running", "completed"]);
  });

  //  ◇ c1 ──true──→ ◇ c2 ──true──→ T2 ─┐
  //   │                └─false─→ F2 ─┴→ M2 ─┐
  //   └──false──→ F ─────────────────────────┴→ M1
  test("nested branches: only the selected inner path runs, both merges run once", async () => {
    const h = createHarness({
      graph: snapshot(
        [cond("c1"), cond("c2"), "T2", "F2", "M2", "F", "M1"],
        [
          "c1:true->c2",
          "c1:false->F",
          "c2:true->T2",
          "c2:false->F2",
          "T2->M2",
          "F2->M2",
          "M2->M1",
          "F->M1",
        ],
      ),
      behaviours: {
        c1: async () => ({ branch: "true" }),
        c2: async () => ({ branch: "false" }),
      },
    });

    await h.orchestrate();

    expect(h.ran()).toEqual(["c1", "c2", "F2", "M2", "M1"]);
    expect(h.callsFor("T2")).toEqual([]);
    expect(h.callsFor("F")).toEqual([]);
    expect(h.inputOf("M2")?.steps).toEqual({ F2: out("F2") });
    expect(h.inputOf("M1")?.steps).toEqual({ M2: out("M2") });
  });

  //  ◇ c1 ──false──→ ◇ c2 ──true──→ A
  //   └───true───→ T      └──false─→ B
  test("a branching node on an inactive path never runs, and nothing below it runs either", async () => {
    const h = createHarness({
      graph: snapshot(
        [cond("c1"), cond("c2"), "T", "A", "B"],
        ["c1:true->T", "c1:false->c2", "c2:true->A", "c2:false->B"],
      ),
      behaviours: { c1: async () => ({ branch: "true" }) },
    });

    await h.orchestrate();

    expect(h.ran()).toEqual(["c1", "T"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Branch gating: edges from a branching node decide whether a node runs; its
// other incoming edges only carry data.
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: branch gating", () => {
  //  P ──→ ◇ c ──true──→ X ──→ X2
  //  └────────────────────┘ (data edge)
  test.each([
    ["true", ["P", "c", "X", "X2"]],
    ["false", ["P", "c"]],
  ])(
    "a branch node with an extra data edge runs only when its branch ('%s') is taken",
    async (branch, ran) => {
      const h = createHarness({
        graph: snapshot(
          ["P", cond("c"), { id: "X", slug: "x" }, "X2"],
          ["P->c", "c:true->X", "P->X", "X->X2"],
        ),
        behaviours: { c: async () => ({ branch }) },
      });

      await h.orchestrate();

      expect(h.ran()).toEqual(ran);
      if (branch === "true") {
        expect(Object.keys(h.inputOf("X")!.steps).sort()).toEqual(["P", "c"]);
      } else {
        expect(h.callsFor("X")).toEqual([]);
        expect(h.callsFor("X2")).toEqual([]);
      }
      expect(h.statuses()).toEqual(["running", "completed"]);
    },
  );

  test.each(["true", "false"])(
    "a node fed by both handles runs once whichever branch ('%s') is taken",
    async (branch) => {
      const h = createHarness({
        graph: snapshot([cond("c"), "X"], ["c:true->X", "c:false->X"]),
        behaviours: { c: async () => ({ branch }) },
      });

      await h.orchestrate();

      expect(h.ran()).toEqual(["c", "X"]);
    },
  );

  test("a node gated by two branching nodes runs when either of its edges is active", async () => {
    const h = createHarness({
      graph: snapshot(
        [cond("c1"), cond("c2"), "X", "Y"],
        ["c1:true->X", "c2:true->X", "c1:true->Y", "c2:false->Y"],
      ),
      behaviours: {
        c1: async () => ({ branch: "false" }),
        c2: async () => ({ branch: "false" }),
      },
    });

    await h.orchestrate();

    expect(h.ran().sort()).toEqual(["Y", "c1", "c2"]);
    expect(h.callsFor("X")).toEqual([]);
  });

  test("a data edge from an untaken branch does not hold up a gated node", async () => {
    //  ◇ c ──true──→ X ──→ Z
    //      └─false─→ Y ┘ (data edge Y→Z, plus c:true→Z gating)
    const h = createHarness({
      graph: snapshot(
        [cond("c"), "X", "Y", "Z"],
        ["c:true->X", "c:false->Y", "c:true->Z", "X->Z", "Y->Z"],
      ),
      behaviours: { c: async () => ({ branch: "true" }) },
    });

    await h.orchestrate();

    expect(h.ran()).toEqual(["c", "X", "Z"]);
    expect(Object.keys(h.inputOf("Z")!.steps).sort()).toEqual(["X", "c"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Failure handling
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: failures", () => {
  //  A ──→ B ✗ → D
  //  └───→ C ──→ E
  test("a throwing handler records the failure, lets siblings finish, stops later levels, fails the run", async () => {
    const boom = new Error("B exploded");
    const releaseC = deferred();
    const trigger = { q: 1 };
    const h = createHarness({
      graph: snapshot(
        ["A", "B", "C", "D", "E"],
        ["A->B", "A->C", "B->D", "C->E"],
      ),
      trigger,
      behaviours: {
        B: async () => {
          throw boom;
        },
        // C is still in flight when B fails; it is only released once B's
        // failure has been recorded, proving the walker waits for siblings.
        C: async () => {
          await releaseC.promise;
          return out("C");
        },
      },
      onCall: (call) => {
        if (call[0] === "recordStepFailed") releaseC.resolve();
      },
    });

    let rejection: unknown;
    await h.orchestrate().catch((e) => (rejection = e));

    expect(rejection).toBe(boom);
    expect(h.callsFor("B")).toEqual([
      ["recordStepRunning", RUN_ID, "B"],
      [
        "recordStepFailed",
        RUN_ID,
        "B",
        { steps: { A: out("A") }, trigger },
        boom,
        expect.any(Number),
      ],
    ]);
    expect(h.stepCalls("recordStepCompleted")).toEqual(["A", "C"]);
    // Neither B's dependant nor the unrelated next-level node E runs.
    expect(h.ran()).toEqual(["A", "B", "C"]);
    expect(h.callsFor("D")).toEqual([]);
    expect(h.callsFor("E")).toEqual([]);
    expect(h.statuses()).toEqual(["running", "failed"]);
    expect(h.calls.at(-1)).toEqual(["updateRunStatus", RUN_ID, "failed"]);
  });

  //  X ✗ (fails second)    Y ✗ (fails first)
  test("with several failures in one level, orchestrate rejects with the first in level order (not in time)", async () => {
    const xError = new Error("X failed");
    const yError = new Error("Y failed");
    const yFailed = deferred();
    const h = createHarness({
      graph: snapshot(["X", "Y"]),
      behaviours: {
        X: async () => {
          await yFailed.promise;
          throw xError;
        },
        Y: async () => {
          throw yError;
        },
      },
      onCall: (call) => {
        if (call[0] === "recordStepFailed" && call[2] === "Y")
          yFailed.resolve();
      },
    });

    await expect(h.orchestrate()).rejects.toBe(xError);
    expect(h.stepCalls("recordStepFailed")).toEqual(["Y", "X"]);
    expect(h.statuses()).toEqual(["running", "failed"]);
  });

  test("an unknown step type fails the node with 'Unknown step type'", async () => {
    const h = createHarness({
      graph: snapshot(
        ["A", { id: "Q", type: "mystery" }, "Z"],
        ["A->Q", "Q->Z"],
      ),
    });

    await expect(h.orchestrate()).rejects.toThrow(
      'Unknown step type "mystery"',
    );

    const failed = h.callsFor("Q");
    expect(failed.map((c) => c[0])).toEqual([
      "recordStepRunning",
      "recordStepFailed",
    ]);
    expect(failed[1][3]).toEqual({ steps: { A: out("A") }, trigger: {} });
    expect((failed[1][4] as Error).message).toBe('Unknown step type "mystery"');
    expect(h.ran()).toEqual(["A"]);
    expect(h.statuses()).toEqual(["running", "failed"]);
  });

  test("recordStepCompleted rejecting turns a successful handler into a failed step", async () => {
    const dbDown = new Error("db down");
    const h = createHarness({
      graph: snapshot(["A", "B"], ["A->B"]),
      persistence: {
        recordStepCompleted: async () => {
          throw dbDown;
        },
      },
    });

    await expect(h.orchestrate()).rejects.toBe(dbDown);
    expect(h.callsFor("A").map((c) => c[0])).toEqual([
      "recordStepRunning",
      "recordStepCompleted",
      "recordStepFailed",
    ]);
    expect(h.callsFor("A")[2][4]).toBe(dbDown);
    expect(h.ran()).toEqual(["A"]);
    expect(h.statuses()).toEqual(["running", "failed"]);
  });

  test("recordStepRunning rejecting skips the handler and fails the run without recordStepFailed", async () => {
    const dbDown = new Error("db down");
    const h = createHarness({
      graph: snapshot(["A"]),
      persistence: {
        recordStepRunning: async () => {
          throw dbDown;
        },
      },
    });

    await expect(h.orchestrate()).rejects.toBe(dbDown);
    expect(h.ran()).toEqual([]);
    expect(h.callsFor("A").map((c) => c[0])).toEqual(["recordStepRunning"]);
    expect(h.statuses()).toEqual(["running", "failed"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Hook adapter (suspendable nodes)
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: hooks", () => {
  //  A(alpha) → R(review, suspendable) → B
  test("suspendable nodes go to executeSuspendable with resolved input; their output feeds downstream", async () => {
    const trigger = { item: 7 };
    const { hooks, suspended, checked } = suspendOn("review", async () => ({
      score: 5,
    }));
    const h = createHarness({
      graph: snapshot(
        [
          { id: "A", slug: "alpha" },
          { id: "R", type: "review", slug: "rev", config: { rubric: ["x"] } },
          "B",
        ],
        ["A->R", "R->B"],
      ),
      trigger,
      hooks,
    });

    const results = await h.orchestrate();

    expect(suspended).toEqual([
      {
        runId: RUN_ID,
        node: {
          id: "R",
          type: "review",
          label: null,
          slug: "rev",
          config: { name: "R", rubric: ["x"] },
        },
        input: { steps: { A: out("A"), alpha: out("A") }, trigger },
      },
    ]);
    expect(checked).toEqual(["A", "R", "B"]);
    // The walker leaves step recording for suspendable nodes to the adapter.
    expect(h.callsFor("R")).toEqual([]);
    expect(h.ran()).toEqual(["A", "B"]);
    expect(h.inputOf("B")?.steps).toEqual({
      R: { score: 5 },
      rev: { score: 5 },
    });
    expect(results).toEqual({ A: out("A"), R: { score: 5 }, B: out("B") });
    expect(h.statuses()).toEqual(["running", "completed"]);
  });

  //  A ──→ R (suspended) ─┐
  //  └───→ B ─────────────┴→ C
  test("a suspendable node runs alongside a regular node in the same level", async () => {
    const releaseReview = deferred<StepOutput>();
    const { hooks, suspended } = suspendOn(
      "review",
      () => releaseReview.promise,
    );
    const h = createHarness({
      graph: snapshot(
        ["A", { id: "R", type: "review" }, "B", "C"],
        ["A->R", "A->B", "R->C", "B->C"],
      ),
      hooks,
    });

    const run = h.orchestrate();
    await flush();

    // R is suspended while B has already run to completion.
    expect(suspended.map((s) => s.node.id)).toEqual(["R"]);
    expect(h.stepCalls("recordStepCompleted")).toEqual(["A", "B"]);
    expect(h.ran()).not.toContain("C");

    releaseReview.resolve({ approved: true });
    await run;

    expect(h.inputOf("C")?.steps).toEqual({
      R: { approved: true },
      B: out("B"),
    });
    expect(h.statuses()).toEqual(["running", "completed"]);
  });

  //  A → R ✗ → B
  test("executeSuspendable rejecting fails the run", async () => {
    const reviewError = new Error("review aborted");
    const { hooks } = suspendOn("review", async () => {
      throw reviewError;
    });
    const h = createHarness({
      graph: snapshot(
        ["A", { id: "R", type: "review" }, "B"],
        ["A->R", "R->B"],
      ),
      hooks,
    });

    await expect(h.orchestrate()).rejects.toBe(reviewError);
    expect(h.callsFor("R")).toEqual([
      [
        "recordStepFailed",
        RUN_ID,
        "R",
        expect.objectContaining({ trigger: {} }),
        reviewError,
        expect.any(Number),
      ],
    ]);
    expect(h.ran()).toEqual(["A"]);
    expect(h.statuses()).toEqual(["running", "failed"]);
  });

  test("without a hook adapter every node goes through the step registry", async () => {
    const h = createHarness({
      graph: snapshot([{ id: "R", type: "review" }]),
    });

    await expect(h.orchestrate()).rejects.toThrow('Unknown step type "review"');
    expect(h.callsFor("R").map((c) => c[0])).toEqual([
      "recordStepRunning",
      "recordStepFailed",
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: edge cases", () => {
  test("an empty graph completes with no results", async () => {
    const h = createHarness({ graph: snapshot([]) });

    await expect(h.orchestrate()).resolves.toEqual({});
    expect(h.calls).toEqual([
      ["loadRunData", RUN_ID],
      ["updateRunStatus", RUN_ID, "running"],
      ["updateRunStatus", RUN_ID, "completed"],
    ]);
  });

  test("loadRunData rejecting rejects orchestrate and marks the run failed", async () => {
    const notFound = new Error('Pipeline run "run-1" not found');
    const h = createHarness({
      graph: snapshot(["A"]),
      persistence: {
        loadRunData: async () => {
          throw notFound;
        },
      },
    });

    await expect(h.orchestrate()).rejects.toBe(notFound);
    expect(h.calls).toEqual([
      ["loadRunData", RUN_ID],
      ["updateRunStatus", RUN_ID, "failed"],
    ]);
  });

  //  A → B     X → Y     Z
  test("disconnected components all run, each seeing only its own upstream", async () => {
    const gate = barrier(3);
    const roots = Object.fromEntries(
      ["A", "X", "Z"].map((id) => [
        id,
        async () => {
          await gate.arrive();
          return out(id);
        },
      ]),
    );
    const h = createHarness({
      graph: snapshot(["A", "B", "X", "Y", "Z"], ["A->B", "X->Y"]),
      behaviours: roots,
    });

    const results = await h.orchestrate();

    expect(h.ran()).toEqual(["A", "X", "Z", "B", "Y"]);
    expect(h.inputOf("B")?.steps).toEqual({ A: out("A") });
    expect(h.inputOf("Y")?.steps).toEqual({ X: out("X") });
    expect(Object.keys(results).sort()).toEqual(["A", "B", "X", "Y", "Z"]);
  });

  //  A     B ⇄ C
  test("nodes on a cycle are silently never run and the run still completes (current behaviour; callers must validate)", async () => {
    const h = createHarness({
      graph: snapshot(["A", "B", "C"], ["B->C", "C->B"]),
    });

    await expect(h.orchestrate()).resolves.toEqual({ A: out("A") });
    expect(h.ran()).toEqual(["A"]);
    expect(h.statuses()).toEqual(["running", "completed"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Errors raised by the walker itself (not by a node's handler) still leave the
// run in a terminal state.
// ─────────────────────────────────────────────────────────────────────────────

describe("createWalker: errors outside a node", () => {
  test("marks the run failed when the graph snapshot is malformed", async () => {
    const h = createHarness({
      graph: {
        nodes: [{ id: "A", type: "work", config: { name: "A" } }],
        edges: [{ id: "e1", sourceNodeId: "A", targetNodeId: "ghost" }],
      },
    });

    await expect(h.orchestrate()).rejects.toThrow(
      'Edge "e1" references missing node(s): target "ghost"',
    );
    expect(h.statuses()).toEqual(["running", "failed"]);
  });

  test("a synchronously throwing executeSuspendable fails the run like a rejection", async () => {
    const syncError = new Error("bad review config");
    const hooks: HookAdapter = {
      shouldSuspend: (node) => node.type === "review",
      executeSuspendable() {
        throw syncError;
      },
    };
    const h = createHarness({
      graph: snapshot(["S", { id: "R", type: "review" }]),
      hooks,
      // S is already running when R throws; it needs one macrotask to finish.
      behaviours: {
        S: async () => {
          await flush();
          return out("S");
        },
      },
    });

    await expect(h.orchestrate()).rejects.toBe(syncError);
    expect(h.statuses()).toEqual(["running", "failed"]);
    // ...and S should have been awaited rather than left floating.
    expect(h.stepCalls("recordStepCompleted")).toEqual(["S"]);
  });

  test("a branching handler resolving to undefined still leaves the run in a terminal state", async () => {
    const h = createHarness({
      graph: snapshot([cond("c"), "X"], ["c:true->X"]),
      behaviours: { c: async () => undefined as unknown as StepOutput },
    });

    await h.orchestrate().catch(() => {});

    expect(h.statuses().at(-1)).toBeOneOf(["completed", "failed"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Performance: without a memo, BranchResolver.isNodeReachable would explore
// every path from a skipped node back to the untaken branch separately.
// ─────────────────────────────────────────────────────────────────────────────

/**
 *  ◇ cond ──true──→ T
 *     └───false──→ layer 1 ⇉ layer 2 ⇉ … ⇉ layer `depth`
 *
 * Each layer has `width` nodes, fully connected to the next layer. `cond`
 * selects "true", so the whole layered region is skipped, and deciding that a
 * node in layer L is unreachable walks width^L paths.
 */
function skippedLayers(width: number, depth: number): GraphSnapshot {
  const nodes: NodeSpec[] = [cond("cond"), "T"];
  const edges = ["cond:true->T"];
  for (let layer = 1; layer <= depth; layer++) {
    for (let i = 0; i < width; i++) {
      nodes.push(`n${layer}x${i}`);
      if (layer === 1) {
        edges.push(`cond:false->n1x${i}`);
      } else {
        for (let j = 0; j < width; j++) {
          edges.push(`n${layer - 1}x${j}->n${layer}x${i}`);
        }
      }
    }
  }
  return snapshot(nodes, edges);
}

const takeTrue = { cond: async () => ({ branch: "true" }) };

describe("createWalker: performance sanity", () => {
  test("a large region behind an untaken branch is skipped entirely", async () => {
    const h = createHarness({
      graph: skippedLayers(3, 6),
      behaviours: takeTrue,
    });

    await expect(h.orchestrate()).resolves.toEqual({
      cond: { branch: "true" },
      T: out("T"),
    });
    expect(h.stepCalls("recordStepRunning")).toEqual(["cond", "T"]);
  });

  test("reachability work grows polynomially with the depth of an untaken branch", async () => {
    const reachabilityCalls = async (depth: number) => {
      const spy = spyOn(BranchResolver.prototype, "isNodeReachable");
      try {
        await createHarness({
          graph: skippedLayers(3, depth),
          behaviours: takeTrue,
        }).orchestrate();
        return spy.mock.calls.length;
      } finally {
        spy.mockRestore();
      }
    };

    const shallow = await reachabilityCalls(5); //  17 nodes
    const deep = await reachabilityCalls(10); //    32 nodes
    // Even cubic growth in node count would be < 7x here; unmemoised it was ~250x.
    expect(deep).toBeLessThanOrEqual(20 * Math.max(shallow, 1));
  });

  // Took about 5 s before reachability was memoised.
  test("a worst-case 50-node graph (16 fully-connected layers of 3 behind an untaken branch) orchestrates in under 1 s", async () => {
    const graph = skippedLayers(3, 16);
    expect(graph.nodes).toHaveLength(50);

    const started = performance.now();
    await createHarness({ graph, behaviours: takeTrue }).orchestrate();
    expect(performance.now() - started).toBeLessThan(1000);
  }, 60_000);
});
