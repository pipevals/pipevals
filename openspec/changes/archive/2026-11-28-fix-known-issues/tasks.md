# Tasks

## 1. Builder

- [x] 1.1 Paste assigns unique slugs (known issue 1); verified by a store test that pastes twice and saves-validates with `validateNodeSlugs`
- [x] 1.2 Redo shortcut is case-insensitive (8); verified by a canvas keyboard test with `key: "Z"` and `key: "z"`
- [x] 1.3 Node selection changes add no undo entry and keep `dirty` false (9); verified by a store test
- [x] 1.4 One undo after a drag restores the pre-drag position (10); verified by a store test that drags across several position changes

## 2. Server and APIs

- [x] 2.1 `POST /eval-runs` accepts `x-api-key` (2); verified by an API test with a key
- [x] 2.2 Metrics window returns the latest runs, oldest first (3); verified by an API test with more runs than the limit
- [x] 2.3 Remove the dead incoming-edge validation (5); verified by graph-validation tests
- [x] 2.4 Cancel accepts `awaiting_review`, cancels pending tasks and fails awaiting steps; task submit rejects cancelled tasks (6); verified by API tests
- [x] 2.5 Eval-run status and counters are saved when a run reaches a terminal status (7); verified by tests on the persistence adapter and cancel route
- [x] 2.6 `triggerSchema` normalised to `{}` for null, arrays and non-objects (12); verified by API tests
- [x] 2.7 Eval-run start failures set `completedAt` (14); verified by an API test

## 3. UI

- [x] 3.1 "Load more" pagination for runs/eval runs, datasets and review tasks (4); verified by component tests that page past 200 items (no manual check: it needs more than 200 rows in a signed-in session)
- [x] 3.2 Run trigger menu and Cancel disabled for guests (11); verified by component tests
- [x] 3.3 Landing page metrics copy matches the metrics page (13); verified by reading the rendered page

## 4. Verification

- [x] 4.1 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate fix-known-issues --strict` passes

## 5. Follow-ups found while fixing

- [x] 5.1 Show cancelled review tasks as cancelled in the task queue and review panel; verified by `components/pipeline/__tests__/task-cancelled.test.tsx`
- [x] 5.2 Disable the empty-state "Create your first dataset" button for guests; verified by `components/dataset/__tests__/dataset-list.test.tsx`
- [x] 5.3 Normalise the trigger schema on the Runs page; verified by `bun check`
- [x] 5.4 Return `pipelineSlug` with run details for the run viewer breadcrumb; verified by `lib/pipeline/__tests__/api/pipeline-runs.test.ts`
- [x] 5.5 Never overwrite a cancelled run's status from the persistence or hook adapter; verified by `lib/pipeline/__tests__/walker/engine.test.ts`

## Workflow follow-up

- Archive with `openspec archive fix-known-issues` once the tasks are done.
