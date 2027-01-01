# eval-run-api Specification

## Purpose
Run a pipeline against every item of a dataset as one eval run, and expose its status, per-item runs and aggregated metrics.

## Requirements

### Requirement: Eval run schema table
The system SHALL define an `eval_run` table with columns: `id` (text PK, auto-generated UUID), `pipelineId` (text FK to pipeline, cascade delete, not null), `datasetId` (text FK to dataset, cascade delete, not null), `status` (text enum: pending/running/completed/failed, default "pending", not null), `graphSnapshot` (jsonb, nullable — the graph that all its runs execute; null only for eval runs from before this column, whose runs each have a copy), `totalItems` (integer, not null — count of dataset items at trigger time), `completedItems` (integer, default 0, not null), `failedItems` (integer, default 0, not null), `createdAt` (timestamp, default now), `startedAt` (timestamp, nullable), `completedAt` (timestamp, nullable). The table MUST have indexes on `pipelineId` and `datasetId`.

#### Scenario: Table exists after migration
- **WHEN** the database migration runs
- **THEN** the `eval_run` table exists with all specified columns, constraints, and indexes

### Requirement: Pipeline run eval run FK
The `pipeline_run` table MUST gain a nullable `evalRunId` column (text FK to eval_run, cascade delete). Existing runs MUST have `evalRunId = null`. An index MUST be added on `evalRunId`.

#### Scenario: Existing runs unaffected
- **WHEN** the migration adds the `evalRunId` column
- **THEN** all existing pipeline_run rows have `evalRunId = null` and continue to function normally

### Requirement: Trigger eval run
The system SHALL expose `POST /api/pipelines/:id/eval-runs` to trigger an evaluation run. The request body MUST include `datasetId` (string); a missing or non-string `datasetId` MUST be rejected with 400. The endpoint SHALL accept authentication via either session cookies or a valid `x-api-key` header. With an API key, the organization MUST be the pipeline's own, and the key's user MUST be a member of it; otherwise the endpoint MUST return 404. The endpoint SHALL require write permission and return 403 for guest users, whichever way they authenticate. The endpoint MUST:
1. Load the pipeline with its current graph and triggerSchema
2. Load the dataset (scoped to the user's organization); reject with 404 if it is not found
3. Validate that the dataset schema keys exactly match the pipeline triggerSchema keys, treating a stored triggerSchema that is not a plain JSON object as `{}`; reject with 400 if they do not match
4. Validate the pipeline has executable nodes (non-trigger); reject with 400 if empty
5. Snapshot the graph once (same logic as single-run trigger)
6. Store the eval run and its runs as described in "Storing an eval run"; reject with 400 if the dataset has no items, and as described in "Runs a day" (`pipeline-api`) if it has more than the organization has left
7. Start one eval run starter workflow for it, as described in "Eval run starter"
8. Return 202 with the eval run id, without waiting for the items' workflows to start

#### Scenario: Guest tries to start eval run
- **WHEN** a guest user sends `POST /api/pipelines/[id]/eval-runs`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Trigger eval run successfully
- **WHEN** an authenticated user sends `POST /api/pipelines/:id/eval-runs` with `{ "datasetId": "ds-123" }` and the dataset has 5 items with matching schema
- **THEN** the system creates an eval_run and 5 pipeline_runs (each with the corresponding item data as triggerPayload), starts one starter workflow for the eval run, and returns 202 with `{ "evalRunId": "..." }`

#### Scenario: Trigger eval run via API key
- **WHEN** an external client sends `POST /api/pipelines/:id/eval-runs` with a valid `x-api-key` header of a non-guest member of the pipeline's organization and the `datasetId` of a dataset in that organization
- **THEN** the system authenticates via the API key, creates the eval run and its pipeline runs, and returns 202 with `{ "evalRunId": "..." }`

#### Scenario: Guest API key
- **WHEN** an external client sends the request with the API key of a guest in the pipeline's organization
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: API key outside the pipeline's organization
- **WHEN** an external client sends the request with the API key of a user who is not a member of the pipeline's organization
- **THEN** the system returns 404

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

### Requirement: Storing an eval run
The system SHALL store an eval run and its runs in one transaction, so that either all of it is stored or nothing. The `eval_run` record MUST have the graph snapshot, `totalItems` set to the dataset item count, status `running` and `startedAt` set. For each dataset item there MUST be one `pipeline_run` record with status `pending`, the item's `data` as `triggerPayload`, `evalRunId` set to the eval run's id and no graph snapshot of its own. The items MUST be copied inside the database, so that no dataset has to fit into the app's memory or into one statement's parameters.

#### Scenario: The graph is stored once
- **WHEN** an eval run is triggered for a dataset with 1,000 items
- **THEN** the eval run has the graph snapshot, and none of its 1,000 runs has a copy

#### Scenario: Storing fails half way
- **WHEN** the runs of an eval run cannot be stored
- **THEN** no eval run is stored either

### Requirement: List eval runs
The system SHALL expose `GET /api/pipelines/:id/eval-runs` to list eval runs for a pipeline, using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include the eval run's id, pipelineId, datasetId, status, totalItems, completedItems, failedItems, and timestamps, as stored. Because status and counters are saved whenever one of the eval run's runs reaches a terminal status (see "Eval run status derivation"), the stored values MUST be current without the detail endpoint having been read. Results MUST be ordered by `createdAt` descending. Neither the list nor the detail endpoint SHALL include the eval run's graph snapshot.

#### Scenario: List eval runs
- **WHEN** an authenticated user lists eval runs for a pipeline with 3 eval runs
- **THEN** the system returns 200 with 3 eval run summaries in `data`, ordered by most recent first, and `totalCount: 3`

#### Scenario: Counters current without opening the detail
- **WHEN** 2 of an eval run's 5 runs have completed and nobody has opened the eval run's detail page
- **THEN** the list shows that eval run with status `running` and `completedItems: 2`

#### Scenario: No eval runs
- **WHEN** a pipeline has no eval runs
- **THEN** the system returns 200 with `{ "data": [], "totalCount": 0 }`

### Requirement: Get eval run detail
The system SHALL expose `GET /api/pipelines/:id/eval-runs/:evalRunId` to retrieve a single eval run with its per-item pipeline runs. The response MUST include the eval run metadata, with status, completedItems, failedItems and completedAt derived from all of its runs and saved before responding, so the response matches the stored row, and a `runs` array with each pipeline run's id, status, triggerPayload, and timestamps. The `runs` array MUST be ordered newest first and limited by the shared `limit`/`offset` parameters; the response MUST NOT include `totalCount`.

#### Scenario: Get eval run with completed items
- **WHEN** an authenticated user requests an eval run that has 5 pipeline runs (3 completed, 1 running, 1 pending)
- **THEN** the response includes the eval run with status "running", and the runs array with all 5 pipeline runs and their individual statuses

#### Scenario: Large eval run
- **WHEN** an eval run has 300 pipeline runs and the user requests its detail without query parameters
- **THEN** the `runs` array holds the 200 newest runs, while status and counters reflect all 300

#### Scenario: Detail heals a stale eval run
- **WHEN** every run of an eval run has completed but its stored status is still `running`
- **THEN** the detail endpoint saves status `completed`, the counters and `completedAt`, and returns the same values

#### Scenario: Eval run not found
- **WHEN** a user requests an eval run id that doesn't exist or belongs to a different pipeline
- **THEN** the system returns 404

### Requirement: Cancel eval run
The system SHALL expose `POST /api/pipelines/:id/eval-runs/:evalRunId/cancel` to cancel every run of an eval run that is still `pending`, `running` or `awaiting_review`. It SHALL require write permission and return 403 for guest users. Each of these runs MUST be cancelled as described in "Cancellation effects" (`pipeline-api`), all of them in one transaction, and the eval run's status and counters MUST be saved, before the workflow service is asked to stop their workflows, at most 10 at a time. Runs that have finished MUST stay unchanged. The response is 200 with `{ "status": "cancelled", "runs": n }`, where `n` is the number of runs it cancelled.

#### Scenario: Cancel an eval run half way
- **WHEN** a member cancels an eval run with 1 completed, 1 queued, 1 running and 1 awaiting-review item
- **THEN** the system cancels the last three, keeps the completed one, saves the eval run as `failed` with `completedItems: 1` and `failedItems: 3`, and returns `{ "status": "cancelled", "runs": 3 }`

#### Scenario: Nothing left to cancel
- **WHEN** a member cancels an eval run whose runs have all finished
- **THEN** the system returns 409 with `{ "error": "Every run of this eval run has finished" }`

#### Scenario: Eval run of another pipeline
- **WHEN** a member cancels an eval run id that does not belong to the pipeline
- **THEN** the system returns 404

#### Scenario: Guest tries to cancel an eval run
- **WHEN** a guest sends the request
- **THEN** the system returns 403 and no run changes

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
The eval run status MUST be derived from its pipeline runs, counting `cancelled` as failed and `awaiting_review` as running. It is `pending` while every run is pending and the eval run has not started (no `startedAt`); `running` while any run is running or awaiting review, while pending runs remain beside finished ones, or while every run is pending after the eval run has started; `completed` when all runs completed; and `failed` when all runs finished and any failed or was cancelled. `completedItems` and `failedItems` MUST equal the number of completed and failed-or-cancelled runs. `completedAt` MUST be set when the status becomes `completed` or `failed`, keeping an earlier value, and MUST be null otherwise.

The system MUST save the derived status, counters and `completedAt` whenever one of the eval run's runs reaches a terminal status: when the walker marks the run `completed` or `failed`, when the run is cancelled, and after the eval run trigger has started its runs (covering runs whose workflow failed to start). The detail endpoint MUST also save them. Concurrent saves for one eval run MUST be serialised so that the last one reflects every run that finished before it.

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

#### Scenario: Started eval run with only queued runs
- **WHEN** an eval run has been triggered and all 3 of its workflows started, but none of its runs has begun executing
- **THEN** the eval run status is "running" with completedItems=0 and failedItems=0

#### Scenario: Status saved when a run finishes
- **WHEN** the walker marks the last running item of an eval run `completed` while the other items already completed
- **THEN** the stored eval run has status `completed`, the final counters and `completedAt`, without any endpoint being read

#### Scenario: Status saved when a run is cancelled
- **WHEN** a member cancels the only unfinished run of an eval run whose other runs completed
- **THEN** the stored eval run has status `failed`, `failedItems: 1` and `completedAt` set

#### Scenario: Items finishing at the same time
- **WHEN** the last two running items of an eval run complete at the same moment
- **THEN** the stored eval run ends with status `completed` and both items counted in `completedItems`

### Requirement: Eval run starter
The eval run starter SHALL start the item runs' workflows in passes. Each pass MUST be one Workflow step that takes the eval run's next 50 runs that are still `pending` and have no workflow id, oldest first, starts their workflows at most 10 at a time, and records each workflow id on its run. Each 10 MUST be read from the database just before they start. When a pass finds no runs, the starter MUST save the eval run's status and counters derived from its runs (see "Eval run status derivation").

#### Scenario: Passes of fifty
- **WHEN** an eval run has 120 queued items
- **THEN** the starter starts 50, then 50, then 20, finds none on the fourth pass, and saves the eval run's status and counters

#### Scenario: A cancelled item is skipped
- **WHEN** an item's run is cancelled before the starter reaches it
- **THEN** the starter does not start a workflow for it

#### Scenario: Items cancelled during a pass
- **WHEN** an eval run has 25 queued items, and all of them are cancelled while the first 10 start
- **THEN** the starter does not start the other 15

#### Scenario: Item finishes while later passes start
- **WHEN** an eval run has 7 items and the first item's run completes before the starter's last pass
- **THEN** once the starter is done the eval run has `completedItems: 1` and status `running`

### Requirement: Eval run start failures
A run whose workflow fails to start MUST be set to `failed` with `completed_at` set, while the starter goes on with the other runs. If the eval run starter itself cannot be started, every run of the eval run MUST be set to `failed` with `completed_at` set, and the eval run's status MUST be derived from them; the trigger still returns 202.

#### Scenario: Some starts fail
- **WHEN** 2 of 5 item workflows fail to start
- **THEN** those 2 runs have status `failed` and `completed_at` set, the other 3 start normally, and the eval run has status `running` with `failedItems: 2`

#### Scenario: The starter cannot be started
- **WHEN** starting the eval run starter fails
- **THEN** every run has status `failed` and `completed_at` set, the eval run has status `failed`, `failedItems` equal to `totalItems`, and `completedAt` set, and the endpoint still returns 202
