# Proposal

## Why

The 2026-11-27 spec sync listed fourteen bugs it deliberately kept out of the specs (known issues 1–14 in `2026-11-27-sync-specs-with-code`; 15–17 were fixed in the walker). They range from a save that always fails after paste to an API snippet that cannot authenticate and a metrics page that charts the wrong runs. This change fixes them and records the intended behaviour where a spec was silent or ambiguous.

## What Changes

Builder (`pipeline-builder-ui`):
- Pasted nodes get unique slugs instead of copies of the originals' slugs (known issue 1).
- The redo shortcut works whether the browser reports `z` or `Z` (8).
- Selecting nodes no longer adds an undo entry or marks the pipeline dirty (9).
- One undo after a drag restores the position from before the drag (10).

Server and APIs:
- `POST /api/pipelines/[id]/eval-runs` accepts API keys, like the single-run trigger, so the copied cURL works (2).
- `GET /api/pipelines/[id]/runs/metrics` returns the latest runs in the window, ordered oldest to newest for charting, instead of the oldest ones (3).
- The dead "non-entry nodes need an incoming edge" validation is removed: any node without incoming edges is an entry node (5).
- Runs in `awaiting_review` can be cancelled. Their pending review tasks become `cancelled` (a new task status) and their awaiting steps `failed` (6).
- An eval run's status and counters are saved when each of its runs reaches a terminal status, not only when its detail endpoint is read (7).
- `triggerSchema` is normalised to `{}` whenever it is not a JSON object, in both the pipeline and run detail responses (12).
- An eval-run item whose workflow fails to start gets `completedAt` like a single run (14).

UI:
- Paginated lists (runs and eval runs, datasets, review tasks) load further pages with a "Load more" control instead of stopping at 200 items (4).
- The run trigger menu and the run viewer's Cancel control are disabled for guests (11).
- The landing page describes the metrics page as it is (13).

## Capabilities

### New Capabilities

### Modified Capabilities
- `pipeline-builder-ui`: paste slugs, redo shortcut, selection and drag history.
- `pipeline-api`: run cancellation for `awaiting_review`, `triggerSchema` normalisation.
- `eval-run-api`: API-key auth on trigger, `completedAt` on start failures, eager status updates.
- `pipeline-metrics-api`: the run window holds the latest runs.
- `review-tasks`: the `cancelled` task status.
- `pipeline-graph-model`: entry-node rule in graph validation.
- `guest-read-only-ui`: run trigger menu and Cancel disabled for guests.
- `landing-page`: metrics dashboard copy.
- `dataset-ui`, `review-task-ui`, `eval-run-ui`: "Load more" pagination.
- `pipeline-run-viewer`: Cancel shown for runs awaiting review.

## Impact

- Builder store and canvas; pipeline, run, cancel, eval-run, metrics and task API routes; graph validation; persistence adapter; run list, run summary, dataset list, task queue and landing page components.
- `tasks.status` gains `cancelled`; the column is plain text, so no migration is needed.
- API responses keep their shapes. `GET /api/pipelines` stays a plain array.
