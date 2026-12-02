# Tasks

## 1. Expression language

- [x] 1.1 Add `lib/pipeline/expression.ts` with `parse` (AST or error with offset) and `evaluate`; verified by unit tests for the grammar, operator-in-string, strict equality, type errors and missing paths
- [x] 1.2 Use it in the condition handler, throwing `FatalError` for type errors; verified by the step's tests, including stored configs with three handles

## 2. Editor and validation

- [x] 2.1 `ConditionFields` shows the expression with live parse errors and exactly two branch labels; renaming a label updates the node's edges; verified by component tests
- [x] 2.2 `validateGraph` rejects unparsable expressions and edges from stale labels; verified by graph validation tests and the pipeline PUT tests
- [x] 2.3 Offer Condition in the palette; verified in a browser by building and running a pipeline with a condition
- [x] 2.4 Show nodes on the branch not taken as skipped in the run viewer and run summary; verified by run viewer tests and in a browser

## 3. Verification

- [x] 3.1 `bun check`, `tsc --noEmit`, lint, tests and `next build` pass; `openspec validate harden-condition-step --strict` passes
