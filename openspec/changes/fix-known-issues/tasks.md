# Tasks

## 1. Builder

- [ ] 1.1 Paste assigns unique slugs (known issue 1); verified by a store test that pastes twice and saves-validates with `validateNodeSlugs`
- [ ] 1.2 Redo shortcut is case-insensitive (8); verified by a canvas keyboard test with `key: "Z"` and `key: "z"`
- [ ] 1.3 Node selection changes add no undo entry and keep `dirty` false (9); verified by a store test
- [ ] 1.4 One undo after a drag restores the pre-drag position (10); verified by a store test that drags across several position changes

## 2. Server and APIs

- [ ] 2.1 `POST /eval-runs` accepts `x-api-key` (2); verified by an API test with a key
- [ ] 2.2 Metrics window returns the latest runs, oldest first (3); verified by an API test with more runs than the limit
- [ ] 2.3 Remove the dead incoming-edge validation (5); verified by graph-validation tests
- [ ] 2.4 Cancel accepts `awaiting_review`, cancels pending tasks and fails awaiting steps; task submit rejects cancelled tasks (6); verified by API tests
- [ ] 2.5 Eval-run status and counters are saved when a run reaches a terminal status (7); verified by tests on the persistence adapter and cancel route
- [ ] 2.6 `triggerSchema` normalised to `{}` for null, arrays and non-objects (12); verified by API tests
- [ ] 2.7 Eval-run start failures set `completedAt` (14); verified by an API test

## 3. UI

- [ ] 3.1 "Load more" pagination for runs/eval runs, datasets and review tasks (4); verified by component or store tests and a manual check
- [ ] 3.2 Run trigger menu and Cancel disabled for guests (11); verified by component tests
- [ ] 3.3 Landing page metrics copy matches the metrics page (13); verified by reading the rendered page

## 4. Verification

- [ ] 4.1 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate fix-known-issues --strict` passes

## Workflow follow-up

- Archive with `openspec archive fix-known-issues` once the tasks are done.
