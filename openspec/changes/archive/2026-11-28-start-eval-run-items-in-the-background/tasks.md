# Tasks

## 1. Starter

- [x] 1.1 Add the eval run starter workflow and its pass and refresh steps in `lib/pipeline/walker/eval-run-starter.ts`; verified by tests for passes, start failures, cancelled items and late finishes
- [x] 1.2 Start the starter from `POST /eval-runs` instead of every item, failing every item when the starter can't start; verified by the eval-run API tests

## 2. Verification

- [x] 2.1 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate start-eval-run-items-in-the-background --strict` passes
- [x] 2.2 Rerun `bun bench/http.ts` and record the eval-run numbers in `docs/benchmarks.md`

## Workflow follow-up

- Archive with `openspec archive start-eval-run-items-in-the-background` once the tasks are done.
