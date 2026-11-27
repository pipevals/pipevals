# eval-run-api Specification

## Purpose
Run a pipeline against every item of a dataset as one eval run, and expose its status, per-item runs and aggregated metrics.

## Requirements

### Requirement: Eval run schema table
The system SHALL define an `eval_run` table with columns: `id` (text PK, auto-generated UUID), `pipelineId` (text FK to pipeline, cascade delete, not null), `datasetId` (text FK to dataset, cascade delete, not null), `status` (text enum: pending/running/completed/failed, default "pending", not null), `totalItems` (integer, not null — count of dataset items at trigger time), `completedItems` (integer, default 0, not null), `failedItems` (integer, default 0, not null), `createdAt` (timestamp, default now), `startedAt` (timestamp, nullable), `completedAt` (timestamp, nullable). The table MUST have indexes on `pipelineId` and `datasetId`.

#### Scenario: Table exists after migration
- **WHEN** the database migration runs
- **THEN** the `eval_run` table exists with all specified columns, constraints, and indexes

### Requirement: Pipeline run eval run FK
The `pipeline_run` table MUST gain a nullable `evalRunId` column (text FK to eval_run, cascade delete). Existing runs MUST have `evalRunId = null`. An index MUST be added on `evalRunId`.

#### Scenario: Existing runs unaffected
- **WHEN** the migration adds the `evalRunId` column
- **THEN** all existing pipeline_run rows have `evalRunId = null` and continue to function normally

### Requirement: Trigger eval run
The system SHALL expose `POST /api/pipelines/:id/eval-runs` to trigger an evaluation run. The request body MUST include `datasetId` (string); a missing or non-string `datasetId` MUST be rejected with 400. The endpoint SHALL require write permission and return 403 for guest users. The endpoint MUST:
1. Load the pipeline with its current graph and triggerSchema
2. Load the dataset (scoped to the user's organization) and all its items; reject with 404 if the dataset is not found and 400 if it has no items
3. Validate that the dataset schema keys exactly match the pipeline triggerSchema keys; reject with 400 if they do not match
4. Validate the pipeline has executable nodes (non-trigger); reject with 400 if empty
5. Snapshot the graph once (same logic as single-run trigger)
6. Create an `eval_run` record with `totalItems` set to the dataset item count
7. For each dataset item, create a `pipeline_run` record with the item's `data` as `triggerPayload`, the shared `graphSnapshot`, and `evalRunId` set to the eval run's id
8. Start a Vercel Workflow for each pipeline run, in batches as described in "Eval run workflow start"
9. Return 202 with the eval run id

#### Scenario: Guest tries to start eval run
- **WHEN** a guest user sends `POST /api/pipelines/[id]/eval-runs`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Trigger eval run successfully
- **WHEN** an authenticated user sends `POST /api/pipelines/:id/eval-runs` with `{ "datasetId": "ds-123" }` and the dataset has 5 items with matching schema
- **THEN** the system creates an eval_run, 5 pipeline_runs (each with the corresponding item data as triggerPayload), starts 5 workflows, and returns 202 with `{ "evalRunId": "..." }`

#### Scenario: Missing dataset id
- **WHEN** the request body has no `datasetId`
- **THEN** the system returns 400 with `{ "error": "datasetId is required" }`

#### Scenario: Schema mismatch
- **WHEN** the dataset schema keys do not exactly match the pipeline's triggerSchema keys
- **THEN** the system returns 400 with an error describing the mismatch

#### Scenario: Empty pipeline
- **WHEN** the pipeline has no executable nodes
- **THEN** the system returns 400 with an error indicating the pipeline has no nodes to execute

#### Scenario: Dataset not found
- **WHEN** the datasetId does not exist or belongs to a different organization
- **THEN** the system returns 404

#### Scenario: Empty dataset
- **WHEN** the dataset has 0 items
- **THEN** the system returns 400 with an error indicating the dataset has no items

### Requirement: List eval runs
The system SHALL expose `GET /api/pipelines/:id/eval-runs` to list eval runs for a pipeline, using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include the eval run's id, pipelineId, datasetId, status, totalItems, completedItems, failedItems, and timestamps, as stored. Results MUST be ordered by `createdAt` descending.

#### Scenario: List eval runs
- **WHEN** an authenticated user lists eval runs for a pipeline with 3 eval runs
- **THEN** the system returns 200 with 3 eval run summaries in `data`, ordered by most recent first, and `totalCount: 3`

#### Scenario: No eval runs
- **WHEN** a pipeline has no eval runs
- **THEN** the system returns 200 with `{ "data": [], "totalCount": 0 }`

### Requirement: Get eval run detail
The system SHALL expose `GET /api/pipelines/:id/eval-runs/:evalRunId` to retrieve a single eval run with its per-item pipeline runs. The response MUST include the eval run metadata, with status, completedItems, and failedItems derived from all of its runs, and a `runs` array with each pipeline run's id, status, triggerPayload, and timestamps. The `runs` array MUST be ordered newest first and limited by the shared `limit`/`offset` parameters; the response MUST NOT include `totalCount`.

#### Scenario: Get eval run with completed items
- **WHEN** an authenticated user requests an eval run that has 5 pipeline runs (3 completed, 1 running, 1 pending)
- **THEN** the response includes the eval run with status "running", and the runs array with all 5 pipeline runs and their individual statuses

#### Scenario: Large eval run
- **WHEN** an eval run has 300 pipeline runs and the user requests its detail without query parameters
- **THEN** the `runs` array holds the 200 newest runs, while status and counters reflect all 300

#### Scenario: Eval run not found
- **WHEN** a user requests an eval run id that doesn't exist or belongs to a different pipeline
- **THEN** the system returns 404

### Requirement: Eval run metrics
The system SHALL expose `GET /api/pipelines/:id/eval-runs/:evalRunId/metrics` to retrieve metrics for an eval run. The response MUST follow the same per-run entry shape as the pipeline metrics endpoint, with a `runs` array holding every terminal run (`completed`, `failed`, `cancelled`) of the eval run, ordered by `createdAt` ascending and not paginated. The response MUST also include a top-level `aggregate` object with the mean of each numeric metric across the `completed` runs only.

#### Scenario: Eval run metrics with completed runs
- **WHEN** an eval run has 3 completed pipeline runs with metric_capture outputs `{ relevance: 0.8 }`, `{ relevance: 0.9 }`, `{ relevance: 0.7 }`
- **THEN** the response includes a `runs` array with 3 entries and `aggregate: { relevance: 0.8 }`

#### Scenario: Failed runs listed but not aggregated
- **WHEN** an eval run has 2 completed runs with `{ relevance: 0.8 }` and `{ relevance: 0.6 }` and 1 failed run
- **THEN** the `runs` array has 3 entries and `aggregate` is `{ relevance: 0.7 }`

#### Scenario: Eval run with no completed runs
- **WHEN** an eval run has no completed pipeline runs yet and none have failed or been cancelled
- **THEN** the response includes an empty `runs` array and `aggregate: {}`

### Requirement: Eval run status derivation
The eval run status MUST be derived from its pipeline runs, counting `cancelled` as failed and `awaiting_review` as running. It is `pending` while every run is pending; `running` while any run is running or awaiting review, or pending runs remain beside finished ones; `completed` when all runs completed; and `failed` when all runs finished and any failed or was cancelled. `completedItems` and `failedItems` MUST equal the number of completed and failed-or-cancelled runs.

#### Scenario: All runs complete
- **WHEN** all 5 pipeline runs for an eval run reach status "completed"
- **THEN** the eval run status is "completed" with completedItems=5, failedItems=0

#### Scenario: Some runs failed
- **WHEN** 3 of 5 pipeline runs complete and 2 fail
- **THEN** the eval run status is "failed" with completedItems=3, failedItems=2

#### Scenario: Cancelled run counts as failed
- **WHEN** 4 of 5 pipeline runs complete and 1 is cancelled
- **THEN** the eval run status is "failed" with completedItems=4, failedItems=1

#### Scenario: Run awaiting review keeps the eval run running
- **WHEN** 4 of 5 pipeline runs complete and 1 is `awaiting_review`
- **THEN** the eval run status is "running"

### Requirement: Eval run workflow start
The eval run trigger SHALL start the item runs' workflows in sequential batches of `max(1, floor(DB_POOL_MAX / 3))` runs, with `DB_POOL_MAX` defaulting to 10. A run whose workflow fails to start MUST be set to `failed` while the other runs continue. Afterwards the eval run MUST get `startedAt`, `failedItems` equal to the number of start failures, and status `running`, or status `failed` with `completedAt` when every start failed.

#### Scenario: Default batch size
- **WHEN** `DB_POOL_MAX` is unset and an eval run has 7 items
- **THEN** workflows start in batches of 3, 3, and 1, each batch after the previous one has finished starting

#### Scenario: Some starts fail
- **WHEN** 2 of 5 item workflows fail to start
- **THEN** those 2 runs have status `failed`, the other 3 start normally, and the eval run has status `running` with `failedItems: 2`

#### Scenario: All starts fail
- **WHEN** every item workflow fails to start
- **THEN** the eval run has status `failed`, `failedItems` equal to `totalItems`, and `completedAt` set, and the endpoint still returns 202
