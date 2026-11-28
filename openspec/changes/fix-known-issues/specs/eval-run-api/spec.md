## MODIFIED Requirements

### Requirement: Trigger eval run
The system SHALL expose `POST /api/pipelines/:id/eval-runs` to trigger an evaluation run. The request body MUST include `datasetId` (string); a missing or non-string `datasetId` MUST be rejected with 400. The endpoint SHALL accept authentication via either session cookies or a valid `x-api-key` header. With an API key, the organization MUST be the pipeline's own, and the key's user MUST be a member of it; otherwise the endpoint MUST return 404. The endpoint SHALL require write permission and return 403 for guest users, whichever way they authenticate. The endpoint MUST:
1. Load the pipeline with its current graph and triggerSchema
2. Load the dataset (scoped to the user's organization) and all its items; reject with 404 if the dataset is not found and 400 if it has no items
3. Validate that the dataset schema keys exactly match the pipeline triggerSchema keys, treating a stored triggerSchema that is not a plain JSON object as `{}`; reject with 400 if they do not match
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

### Requirement: Eval run workflow start
The eval run trigger SHALL start the item runs' workflows in sequential batches of `max(1, floor(DB_POOL_MAX / 3))` runs, with `DB_POOL_MAX` defaulting to 10. A run whose workflow fails to start MUST be set to `failed` with `completed_at` set, like a single run whose workflow fails to start, while the other runs continue. Afterwards the eval run MUST get `startedAt`, `failedItems` equal to the number of start failures, and status `running`, or status `failed` with `completedAt` when every start failed.

#### Scenario: Default batch size
- **WHEN** `DB_POOL_MAX` is unset and an eval run has 7 items
- **THEN** workflows start in batches of 3, 3, and 1, each batch after the previous one has finished starting

#### Scenario: Some starts fail
- **WHEN** 2 of 5 item workflows fail to start
- **THEN** those 2 runs have status `failed` and `completed_at` set, the other 3 start normally, and the eval run has status `running` with `failedItems: 2`

#### Scenario: All starts fail
- **WHEN** every item workflow fails to start
- **THEN** every run has status `failed` and `completed_at` set, the eval run has status `failed`, `failedItems` equal to `totalItems`, and `completedAt` set, and the endpoint still returns 202
