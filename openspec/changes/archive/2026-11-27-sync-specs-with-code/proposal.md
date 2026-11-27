# Proposal

## Why

The main specs were last synced on 2026-03-21. Since then the code has gained run cancellation, pagination envelopes, generic branching in the walker, undo/redo and copy/paste in the builder, SWR data fetching, a reworked metrics page and a new landing page. Some specs were also wrong before that sync. A drift audit found mismatches in 17 specs, plus behaviour that no spec describes. This change only updates documentation. It describes what the code does today, so the specs can be trusted again.

## What Changes

- Correct requirements that no longer match the code: data model enums and columns, graph validation rules, walker step boundaries, branching and input resolution, adapter and package contracts, API response shapes and status codes, metrics scope, and UI behaviour.
- Document the shared list pagination contract (`limit`/`offset`, `{ data, totalCount }` envelope) and say which endpoints use it.
- Document behaviour that had no spec: run cancellation (API and run viewer), workflow start-failure handling, trigger payload validation, eval-run start batching, builder undo/redo and copy/paste, SWR fetching and polling, the eval-run trend views on the metrics page, and the Bun workspace consumption of the walker package.
- Remove the metrics page's Score distribution chart, Step duration chart and Recent runs table. They were deleted from the code on 2026-03-19.
- Add specs for the current landing page (`app/page.tsx`) and the `/credits` page. Neither has a main spec.
- Leave known bugs out of the specs. Where the code is wrong, the requirement states the intended behaviour if the code already mostly does it; otherwise it leaves that detail open. Each bug is listed under "Known issues" below.

## Capabilities

### New Capabilities
- `landing-page`: The public marketing page at `/`: navigation, hero, in-line API integration example, platform overview with demo videos, problem cards, template showcase, footer and its own visual identity.
- `credits-page`: The public `/credits` page that plays the project's dependency credits as an animated terminal session.

### Modified Capabilities
- `pipeline-graph-model`: Pipeline slug uniqueness (not name), node type enum, run and step status enums, run columns and snapshot contents, graph validation rules.
- `graph-walker`: Step boundaries come from `"use step"` (there is no `step.run`), only direct predecessors feed a node's input, branching is driven by the `branches` registry flag, and run statuses are also written outside the walker.
- `walker-adapters`: Persistence methods are called directly by the walker, the `StepRegistry` entry has a `branches` flag, and `GraphSnapshot` optional fields are nullable.
- `walker-package`: `WalkerConfig` is exported, the package contains no directives, it is consumed as TypeScript source, and it is a Bun workspace package.
- `step-registry`: Handler input is keyed by slug too, condition handles map to true/false, branching types are flagged, and there are separate UI and walker registries.
- `pipeline-api`: The shared pagination contract, the list pipelines shape, update conflicts and response, trigger payload validation, start-failure handling, cancellation, the run detail shape, and the list runs envelope.
- `dataset-api`: List datasets uses the pagination envelope and returns more fields.
- `template-api`: Deleting a template returns 204.
- `template-storage`: Template snapshots carry node slugs and keep the trigger node.
- `eval-run-api`: Batched workflow starts and start failures, list envelope, detail run window, metrics over all terminal runs, status derivation rules.
- `pipeline-metrics-api`: Ad-hoc runs by default, `scope=all`, failed and cancelled runs included, pagination parameters, `evalRunId` per entry.
- `pipeline-metrics-page`: Data sources, stat card semantics, line chart, time-bucketing, eval-run trend views. Three removed charts.
- `review-tasks`: Task list envelope, filter and 404; submission order of checks and response body.
- `review-task-ui`: The task queue refreshes on a fixed interval.
- `pipeline-run-viewer`: Fixed polling intervals, `cancelled` as a terminal status, and a Cancel control.
- `pipeline-builder-ui`: Undo/redo and copy/paste.
- `app-shell`: Header contents and SWR-based client data fetching.
- `eval-run-ui`: Dataset runs start from the trigger menu; ad-hoc and eval runs share one timeline; polling.
- `trigger-run-payload-ui`: Trigger options live in a split-button menu, the dialog pre-fill order, and the one-click trigger opens the dialog when the schema has fields.

## Impact

- Only `openspec/changes/sync-specs-with-code/` is touched until archive. On archive, the deltas merge into `openspec/specs/` and create `openspec/specs/landing-page/` and `openspec/specs/credits-page/`.
- No application code, tests, APIs or dependencies change.

## Known issues (follow-up, not part of this change)

These bugs were found while checking the audit against the code. The specs above do not encode them; each needs its own fix.

1. **Paste keeps node slugs.** Copy/paste in the builder copies `data.slug` unchanged (`lib/stores/pipeline-builder.ts` paste, `...n.data`). This creates duplicate slugs, so the next save fails with 400.
2. **Eval-run cURL snippet cannot authenticate.** The pipeline list's "Copy eval run cURL" includes an `x-api-key` header. `POST /api/pipelines/[id]/eval-runs` calls `requirePipeline` without `apiKey: true`, so the snippet gets 401.
3. **Metrics chart the oldest runs.** `GET /api/pipelines/[id]/runs/metrics` orders by `createdAt` ascending and applies the default `limit` of 200. A pipeline with more than 200 runs therefore charts its oldest 200 runs, not its latest.
4. **Lists stop at 200 items.** No UI code sends `limit`/`offset` or reads `totalCount`, so every list, and every dataset-name lookup built from `/api/datasets`, stops at 200 items without warning. `GET /api/pipelines` takes no parameters and is hard-capped at 200.
5. **One graph check can never fire.** The "non-entry nodes need an incoming edge" check in `lib/pipeline/graph-validation.ts` treats every node without incoming edges as a source, so it never reports anything.
6. **Runs awaiting review cannot be cancelled.** The cancel endpoint returns 409 for `awaiting_review` runs, and the run viewer hides the Cancel button for them. A run waiting on human review cannot be cancelled.
7. **Eval-run status is computed lazily.** Eval-run status and counters are only derived and saved when `GET /api/pipelines/[id]/eval-runs/[evalRunId]` is called. Until someone opens the detail page, list views show stale status and counters.
8. **Redo shortcut may not work (unverified).** The redo shortcut checks `e.key === "z"` while Shift is held, and some browsers report `"Z"` in that case.
9. **Selecting a node counts as an edit.** `onNodesChange` only filters out `dimensions` changes, so node selection changes add an undo entry and mark the pipeline dirty. Edge selection is filtered correctly.
10. **Undo does not reverse a drag in one step.** The history snapshot is taken when the drag ends. By then the state already holds the dragged position, because xyflow 12 sends the final `dragging: false` change with the same position. A single undo therefore does not restore the position from before the drag. Found by reading the code; not reproduced in a browser.
11. **Guests see enabled run controls.** The Runs page trigger split button (Trigger Run, Trigger with payload…, Run against dataset…) and the run viewer Cancel button are enabled for guests, contrary to `guest-read-only-ui`. The API rejects the request with 403.
12. **`triggerSchema` fallbacks are inconsistent.** `GET /api/pipelines/[id]` only replaces a `null` `triggerSchema` with `{}`, while the spec also requires `[]` and non-objects to become `{}`. `GET /api/pipelines/[id]/runs/[runId]` falls back to `[]` instead of `{}`.
13. **Landing page copy is out of date.** The landing page's "03 Metrics Dashboard" text still advertises score distributions and step durations, which the metrics page no longer shows.
14. **Eval-run start failures leave `completedAt` empty.** When an eval-run item's workflow fails to start, its pipeline run is marked `failed` without `completedAt`. The single-run trigger sets `completedAt`.
15. **Branch gating versus data edges.** A step's input contains only its direct predecessors, and a condition step outputs only `{ branch }`. So a node on a branch that needs upstream data also needs a direct edge from that upstream node. That edge is always active, so the node runs even when its branch is not taken. `graph-walker` keeps the rule that nodes reachable only through inactive edges do not execute; whether such a node should run is left open. The likely fix is either to resolve inputs from all completed ancestors or to gate nodes on their branching edges. `lib/pipeline/__tests__/walker/engine.test.ts` records this as a `test.failing`.
16. **Runs can be left `running` or `pending`.** The walker only takes the failure path for node rejections inside `Promise.allSettled`. A malformed snapshot, a `shouldSuspend`/`executeSuspendable` that throws synchronously, or a branching handler resolving to `undefined`/`null` leave the run `running`. A rejecting `loadRunData` leaves it `pending`. A rejecting `executeSuspendable` leaves its `step_result` without a terminal status. `packages/workflow-walker/src/__tests__/walker.test.ts` records these as `test.failing`.
17. **Branch reachability is exponential.** `BranchResolver.isNodeReachable` has no memoisation, so a region behind an untaken branch is explored once per path. The worst legal 50-node graph (16 fully connected layers of 3) takes about 5 s per `orchestrate`, and the work repeats on every Workflow replay.
