# Tasks

This change only updates documentation. Every requirement describes behaviour that already exists in the code, so there is nothing to implement. The tasks below record the review work that produced the deltas.

## 1. Engine and data model

- [x] 1.1 Check `pipeline-graph-model` against `lib/db/pipeline-schema.ts`, `lib/pipeline/build-graph-snapshot.ts`, `lib/pipeline/graph-validation.ts` and the cancel route; verified by reading the code at the cited lines
- [x] 1.2 Check `graph-walker`, `walker-adapters` and `walker-package` against `packages/workflow-walker/src/*`, `lib/pipeline/persistence-adapter.ts`, `lib/pipeline/hook-adapter.ts` and the root `package.json` workspace setup; verified by reading the code
- [x] 1.3 Check `step-registry` against `lib/pipeline/steps/registry.ts`, `walker-registry.ts` and `condition.ts`; verified by reading the code

## 2. HTTP APIs

- [x] 2.1 Check `pipeline-api` (pagination contract, list, update, trigger, cancel, run detail, run list) against `lib/api/pagination.ts`, `lib/api/pipelines.ts` and `app/api/pipelines/**`; verified by reading each route
- [x] 2.2 Check `dataset-api`, `template-api` and `template-storage` against `lib/api/datasets.ts`, `app/api/datasets/route.ts`, `app/api/templates/[id]/route.ts`, the save-as-template dialog and the seed templates; verified by reading the code
- [x] 2.3 Check `eval-run-api` and `pipeline-metrics-api` against the eval-run routes, `lib/pipeline/eval-run-status.ts`, `lib/pipeline/types/metrics.ts` and `app/api/pipelines/[id]/runs/metrics/route.ts`; verified by reading the code
- [x] 2.4 Check `review-tasks` against `app/api/pipelines/[id]/tasks/route.ts` and `app/api/tasks/[id]/submit/route.ts`; verified by reading the code

## 3. UI

- [x] 3.1 Check `pipeline-metrics-page` against `components/pipeline/metrics-dashboard.tsx` and `components/pipeline/charts/*`; removed requirements confirmed absent from the code
- [x] 3.2 Check `pipeline-run-viewer` and `review-task-ui` against `use-run-loader.ts`, `run-summary.tsx` and `use-task-loader.ts`; verified by reading the code
- [x] 3.3 Check `pipeline-builder-ui` undo/redo and copy/paste against `lib/stores/pipeline-builder.ts` and `components/pipeline/canvas.tsx`; verified by reading the code, including xyflow 12's drag-end change emission
- [x] 3.4 Check `app-shell`, `eval-run-ui` and `trigger-run-payload-ui` against `app/layout.tsx`, `components/swr-provider.tsx`, `lib/fetcher.ts`, `components/app-header.tsx`, `run-list.tsx`, `run-list-page-content.tsx`, `dataset-picker-dialog.tsx`, `trigger-with-payload-dialog.tsx` and `eval-run-detail.tsx`; verified by reading the code
- [x] 3.5 Write the `landing-page` and `credits-page` capabilities from `app/page.tsx`, `components/landing/code-comparison.tsx` and `app/credits/*`; verified by reading the code

## 4. Validation

- [x] 4.1 List the bugs found during review under "Known issues" in `proposal.md`, without writing them into any requirement; verified by checking that no delta states the buggy behaviour
- [x] 4.2 Run `openspec validate sync-specs-with-code --strict` and `openspec validate --specs`; both pass

## Workflow follow-up

- Review the deltas, then archive with `openspec archive sync-specs-with-code`.
- After archive, run `openspec validate --specs` and check that `openspec/specs/landing-page/` and `openspec/specs/credits-page/` were created with their Purpose sections.
- File follow-up changes for the known issues listed in `proposal.md`.
