# Tasks

## 1. Walker

- [x] 1.1 In `BranchResolver.isNodeReachable`, when a node has incoming edges from branching nodes, consider only those edges for reachability; verified by new walker tests for an untaken branch node with an extra data edge, a node fed by both handles, and nested branches
- [x] 1.2 Keep existing branching, convergence and memoisation behaviour; verified by `bun test packages/workflow-walker` passing unchanged otherwise

## 2. Pipevals

- [x] 2.1 Turn the `test.failing` in `lib/pipeline/__tests__/walker/engine.test.ts` into a regular test; verified by `bun run test` passing with no expected failures
- [x] 2.2 Run `bun check` and `bun fmt --check`; both pass

## Workflow follow-up

- Archive with `openspec archive gate-nodes-on-branch-edges` once the tasks are done.
