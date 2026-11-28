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
8. Set the eval run's `startedAt` and start one eval run starter workflow for it, as described in "Eval run starter"
9. Return 202 with the eval run id, without waiting for the items' workflows to start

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

## ADDED Requirements

### Requirement: Eval run starter
The eval run starter SHALL start the item runs' workflows in passes. Each pass MUST be one Workflow step that takes the eval run's next 50 runs that are still `pending` and have no workflow id, oldest first, starts their workflows at most 10 at a time, and records each workflow id on its run. When a pass finds no runs, the starter MUST save the eval run's status and counters derived from its runs (see "Eval run status derivation").

#### Scenario: Passes of fifty
- **WHEN** an eval run has 120 queued items
- **THEN** the starter starts 50, then 50, then 20, finds none on the fourth pass, and saves the eval run's status and counters

#### Scenario: A cancelled item is skipped
- **WHEN** an item's run is cancelled before the starter reaches it
- **THEN** the starter does not start a workflow for it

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

## REMOVED Requirements

### Requirement: Eval run workflow start
**Reason**: The trigger request no longer starts the items' workflows itself; doing so made it wait about 29 ms per item.
**Migration**: The eval run starter starts them in durable passes after the request returns (see "Eval run starter").
