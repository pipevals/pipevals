# Tasks

## 1. Expression language

- [ ] 1.1 Add `lib/pipeline/expression.ts` with `parse` (AST or error with offset) and `evaluate`; verified by unit tests for the grammar, operator-in-string, strict equality, type errors and missing paths
- [ ] 1.2 Use it in the condition handler, throwing `FatalError` for type errors; verified by the step's tests, including stored configs with three handles

## 2. Editor and validation

- [ ] 2.1 `ConditionFields` shows the expression with live parse errors and exactly two branch labels; renaming a label updates the node's edges; verified by component tests
- [ ] 2.2 `validateGraph` rejects unparsable expressions and edges from stale labels; verified by graph validation tests and the pipeline PUT tests
- [ ] 2.3 Offer Condition in the palette; verified in a browser by building and running a pipeline with a condition

## 3. Verification

- [ ] 3.1 `bun check`, `tsc --noEmit`, lint, tests and `next build` pass; `openspec validate harden-condition-step --strict` passes
