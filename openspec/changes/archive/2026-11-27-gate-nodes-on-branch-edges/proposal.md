# Proposal

## Why

A condition step outputs only `{ branch }`, and a step's input contains only its direct predecessors. So a node on a branch that needs upstream data also needs a direct edge from that upstream node. Today that edge is always active, so the node runs even when its branch is not taken, which defeats the condition. This is known issue 15 in `2026-11-27-sync-specs-with-code`.

## What Changes

- A node with at least one incoming edge from a branching node is gated by those edges. It runs only if at least one of them is active, and its other incoming edges only carry data and ordering.
- Nodes with no edge from a branching node keep today's behaviour, so convergence through intermediate nodes is unchanged. A node fed directly by several handles of the same or of different branching nodes runs when any of those edges is active.
- `BranchResolver.isNodeReachable` applies the rule, so the walker, and any consumer of the exported resolver, gets it with no API change.
- **BREAKING** for pipelines that relied on a data edge to run a node off an untaken branch. Such a node is now skipped.

## Capabilities

### New Capabilities

### Modified Capabilities
- `graph-walker`: Conditional branching gates a node on its incoming edges from branching nodes.

## Impact

- `packages/workflow-walker/src/core/branch-resolver.ts` and its tests.
- `lib/pipeline/__tests__/walker/engine.test.ts`: the `test.failing` that documents the issue becomes a regular test.
- No API, schema or UI changes. Runs already in flight keep the semantics of the code they replay with.
