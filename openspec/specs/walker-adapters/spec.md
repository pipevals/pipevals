# walker-adapters Specification

## Purpose
Define the adapter interfaces (persistence, step registry, hooks) and the graph snapshot type through which a host application plugs into the walker package.

## Requirements

### Requirement: PersistenceAdapter interface

The package SHALL define a `PersistenceAdapter` interface with the following methods:

- `loadRunData(runId: string): Promise<{ graphSnapshot: GraphSnapshot; triggerPayload: Record<string, unknown> }>` — loads the immutable graph snapshot and trigger payload for a run
- `updateRunStatus(runId: string, status: "running" | "completed" | "failed"): Promise<void>` — updates the run's lifecycle status
- `recordStepRunning(runId: string, nodeId: string): Promise<void>` — records that a step has begun execution
- `recordStepCompleted(runId: string, nodeId: string, input: unknown, output: unknown, durationMs: number): Promise<void>` — records a step's successful completion with its input snapshot, output, and duration
- `recordStepFailed(runId: string, nodeId: string, input: unknown, error: unknown, durationMs: number): Promise<void>` — records a step's failure with its input snapshot, serialized error, and duration

The walker SHALL call these methods directly from the orchestration function and SHALL NOT add step boundaries around them. A consumer that needs durable, replay-safe persistence SHALL mark each method with `"use step"`; pipevals does so for every method.

#### Scenario: Walker calls persistence methods in order

- **WHEN** a node executes successfully
- **THEN** the walker calls `recordStepRunning`, then executes the handler, then calls `recordStepCompleted` with the duration

#### Scenario: Walker calls persistence on failure

- **WHEN** a node's handler throws an error
- **THEN** the walker calls `recordStepRunning`, then catches the error, then calls `recordStepFailed` with the error and duration, and rethrows it

#### Scenario: Run start loads data before marking running

- **WHEN** the orchestration function starts for a run
- **THEN** it calls `loadRunData` first and then `updateRunStatus(runId, "running")`

#### Scenario: Consumer implements with Drizzle

- **WHEN** a consumer provides a `PersistenceAdapter` backed by Drizzle ORM whose methods each carry `"use step"`
- **THEN** each adapter call runs as its own Vercel Workflow step and its result is replayed from the step log on resume

### Requirement: StepRegistry type

The package SHALL define a `StepRegistry` type as `Record<string, { handler: StepHandler; branches?: true }>` where `StepHandler` is `(config: Record<string, unknown>, input: StepInput) => Promise<StepOutput>`. `branches: true` marks a branching step type.

The walker SHALL look up the handler for each node by its `type` field as a string key in the registry. If a node's type is not found in the registry and no hook adapter claims it, the walker SHALL fail that step with an error.

#### Scenario: Registry lookup for known type

- **WHEN** a node has `type: "condition"` and the registry contains a `condition` entry
- **THEN** the walker invokes `registry["condition"].handler(config, input)`

#### Scenario: Registry lookup for unknown type

- **WHEN** a node has `type: "custom_step"` and the registry has no `custom_step` entry and no hook adapter claims it
- **THEN** the step fails with the error `Unknown step type "custom_step"`, which is recorded via `recordStepFailed`

#### Scenario: Branching flag

- **WHEN** the registry entry for `condition` is `{ handler, branches: true }`
- **THEN** the walker treats `condition` nodes as branching nodes

### Requirement: HookAdapter interface

The package SHALL define an optional `HookAdapter` interface with:

- `shouldSuspend(node: WalkerNode): boolean` — returns true if the node requires workflow-level suspension instead of normal step execution
- `executeSuspendable(runId: string, node: WalkerNode, input: StepInput): Promise<Record<string, unknown>>` — executes the node at the workflow level, which MAY create hooks, suspend the workflow, and resume when external events occur

The `executeSuspendable` method SHALL be called at the **workflow level**, NOT inside a `"use step"` boundary, so it can use `defineHook` and await hook resolution.

The walker SHALL check `hooks.shouldSuspend(node)` before looking up the step registry. If `shouldSuspend` returns true, the walker SHALL call `hooks.executeSuspendable()` instead of `executeNode()`.

#### Scenario: Human review node routes to hook adapter

- **WHEN** a node has `type: "human_review"` and the hook adapter's `shouldSuspend` returns true for it
- **THEN** the walker calls `hooks.executeSuspendable()` which can create workflow hooks and suspend

#### Scenario: Custom approval gate

- **WHEN** a consumer defines a custom `approval_gate` step type where `shouldSuspend` returns true
- **THEN** the walker suspends and the consumer's `executeSuspendable` creates a hook awaiting manager approval

#### Scenario: No hook adapter provided

- **WHEN** `createWalker` is called without a `hooks` property
- **THEN** the walker never calls `shouldSuspend` and routes all nodes through the step registry

### Requirement: GraphSnapshot type

The package SHALL export a `GraphSnapshot` type representing the serialized graph structure:

```typescript
interface GraphSnapshot {
  nodes: Array<{ id: string; type: string; label?: string | null; slug?: string | null; config: Record<string, unknown> }>;
  edges: Array<{ id: string; sourceNodeId: string; sourceHandle?: string | null; targetNodeId: string; targetHandle?: string | null }>;
}
```

This type SHALL be the contract between the consumer's persistence layer and the walker's graph loader. The consumer's `loadRunData` SHALL return data conforming to this shape. Extra fields, such as node positions or edge labels, MAY be present and are ignored by the walker.

#### Scenario: Consumer stores graph as JSON

- **WHEN** a consumer stores the graph snapshot as a JSONB column in Postgres
- **THEN** the column's parsed value conforms to `GraphSnapshot` and the walker loads it without transformation

#### Scenario: Nullable optional fields

- **WHEN** a snapshot node has `slug: null` and an edge has `sourceHandle: null`
- **THEN** the snapshot conforms to `GraphSnapshot` and the walker treats the node as having no slug and the edge as having no handle

#### Scenario: Consumer builds graph at runtime

- **WHEN** a consumer constructs a `GraphSnapshot` programmatically (e.g., from a YAML pipeline definition)
- **THEN** the walker accepts it identically to a database-loaded snapshot
