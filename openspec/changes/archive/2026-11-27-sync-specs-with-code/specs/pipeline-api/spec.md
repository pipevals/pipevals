## ADDED Requirements

### Requirement: Paginated list parameters
Paginated list endpoints SHALL read `limit` and `offset` query parameters. `limit` MUST default to 200, MUST be clamped to at most 1000, and MUST fall back to 200 when it is not a number or is below 1. `offset` MUST default to 0 and MUST fall back to 0 when it is not a number or is negative. Endpoints that use the paginated envelope MUST respond with `{ data: T[], totalCount: number }`, where `totalCount` counts every matching row regardless of `limit` and `offset`.

#### Scenario: Defaults
- **WHEN** a client calls `GET /api/pipelines/:id/runs` without `limit` or `offset`
- **THEN** the endpoint returns at most 200 items starting at the first one, plus `totalCount`

#### Scenario: Limit above maximum
- **WHEN** a client sends `?limit=5000`
- **THEN** the endpoint returns at most 1000 items

#### Scenario: Invalid values
- **WHEN** a client sends `?limit=abc&offset=-5`
- **THEN** the endpoint behaves as if `limit=200&offset=0` were sent

#### Scenario: Total count independent of page
- **WHEN** a pipeline has 250 ad-hoc runs and a client sends `GET /api/pipelines/:id/runs?limit=10&offset=20`
- **THEN** the response contains 10 items in `data` and `totalCount: 250`

### Requirement: Pipeline update response and ID conflicts
`PUT /api/pipelines/:id` SHALL respond `200` with `{ "success": true }` after a successful save, and every successful save MUST set the pipeline's `updatedAt` to the current time. Before writing, the endpoint MUST reject with `409` any request whose node or edge IDs already belong to a different pipeline, returning `{ error, ids }` with the conflicting IDs.

#### Scenario: Successful save response
- **WHEN** a user saves a valid graph
- **THEN** the system returns 200 with `{ "success": true }`

#### Scenario: Graph-only save bumps updatedAt
- **WHEN** a user saves only node position changes without changing the name or description
- **THEN** the pipeline's `updatedAt` is set to the time of the save

#### Scenario: Node ID owned by another pipeline
- **WHEN** a PUT for pipeline A includes a node whose ID already exists in pipeline B
- **THEN** the system returns 409 with `{ "error": "Node IDs conflict with another pipeline", "ids": [<that id>] }` and persists nothing

#### Scenario: Edge ID owned by another pipeline
- **WHEN** a PUT for pipeline A includes an edge whose ID already exists in pipeline B
- **THEN** the system returns 409 with `{ "error": "Edge IDs conflict with another pipeline", "ids": [<that id>] }` and persists nothing

### Requirement: Trigger payload validation
`POST /api/pipelines/:id/runs` SHALL validate the request body against the pipeline's `triggerSchema` before creating a run. Every schema key MUST be present, with a type that follows its placeholder: `""` string, `0` number, `false` boolean, `[]` array, `{}` object, `null` any value. Keys not in the schema MUST be allowed. A missing or unparseable body MUST be treated as `{}`. On failure the endpoint MUST return 400 with the first validation message.

#### Scenario: Payload matches schema
- **WHEN** a pipeline has `triggerSchema: { "prompt": "" }` and a client posts `{ "prompt": "hi", "source": "ui" }`
- **THEN** the run is created with that payload and the endpoint returns 202

#### Scenario: Missing required key
- **WHEN** a pipeline has `triggerSchema: { "prompt": "" }` and a client posts `{}`
- **THEN** the endpoint returns 400 with an error message and no run is created

#### Scenario: Wrong type
- **WHEN** a pipeline has `triggerSchema: { "temperature": 0 }` and a client posts `{ "temperature": "hot" }`
- **THEN** the endpoint returns 400 with an error message and no run is created

### Requirement: Run start failure handling
When `POST /api/pipelines/:id/runs` has created a run but cannot start its workflow, the system SHALL set that run to `failed` with `completed_at` set, and MUST respond `502` with `{ "error": "Failed to start pipeline workflow", "runId": <id> }`. On success the run's `workflow_run_id` MUST be stored before the endpoint responds 202.

#### Scenario: Workflow start fails
- **WHEN** a user triggers a run and the workflow service rejects the start
- **THEN** the endpoint returns 502 with the error and the run id, and that run has status `failed`

#### Scenario: Workflow start succeeds
- **WHEN** a user triggers a run and the workflow starts
- **THEN** the run's `workflow_run_id` is stored and the endpoint returns 202 with `{ "runId": "..." }`

### Requirement: Cancellation effects
Cancelling a run SHALL ask the workflow service to cancel the run's workflow, ignoring any error it returns, then set the run to `cancelled` with `completed_at`, set the run's `running` step results to `failed` with `completed_at`, and respond 200 `{ "status": "cancelled" }`.

#### Scenario: Cancel a running run
- **WHEN** a member cancels a run in `running` status
- **THEN** the system cancels its workflow, marks the run `cancelled` with `completed_at`, marks its `running` steps `failed`, and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Workflow already gone
- **WHEN** a member cancels a `pending` run whose workflow cannot be found by the workflow service
- **THEN** the run is still marked `cancelled` and the endpoint returns 200

## MODIFIED Requirements

### Requirement: List pipelines
The system SHALL expose `GET /api/pipelines` to list pipelines in the authenticated user's active organization. The endpoint takes no query parameters and MUST return a plain JSON array (no pagination envelope) of at most 200 pipelines, ordered by `updatedAt` descending. Each item MUST include the pipeline's id, name, slug, description, triggerSchema, organizationId, createdBy, and timestamps.

#### Scenario: List pipelines
- **WHEN** an authenticated user sends `GET /api/pipelines` and their organization has 3 pipelines
- **THEN** the system returns 200 with an array of 3 pipeline objects each containing a `slug` field

#### Scenario: Most recently updated first
- **WHEN** pipeline A was saved after pipeline B
- **THEN** pipeline A appears before pipeline B in the array

### Requirement: Cancel pipeline run
The system SHALL allow authenticated users to cancel a run via `POST /api/pipelines/:id/runs/:runId/cancel`. The endpoint SHALL require write permission and return 403 for guest users, and MUST return 404 when the run does not exist in that pipeline. Runs in `pending` or `running` status MUST be cancellable; runs in `completed`, `failed`, or `cancelled` status MUST be rejected with 409 `{ "error": "Run is not cancellable" }`.

#### Scenario: Guest tries to cancel run
- **WHEN** a guest user sends `POST /api/pipelines/[id]/runs/[runId]/cancel`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Run already finished
- **WHEN** a member cancels a run in `completed` status
- **THEN** the system returns 409 with `{ "error": "Run is not cancellable" }` and the run is unchanged

#### Scenario: Run not found
- **WHEN** a member cancels a run id that does not belong to the pipeline
- **THEN** the system returns 404

### Requirement: Get run status
The system SHALL expose `GET /api/pipelines/:pipelineId/runs/:runId` to retrieve a run's status, graph snapshot, and all step results. The response MUST include the run's id, pipelineId, status, triggerPayload, graphSnapshot, evalRunId, workflowRunId, timestamps, a `stepResults` array with each node's status, input, output, error, and duration, and the pipeline's current `triggerSchema`. The system MUST return 404 when the run does not exist in that pipeline.

#### Scenario: Get running pipeline
- **WHEN** a user queries a run that is in progress with 3 of 5 steps completed
- **THEN** the system returns the run with status `running`, the graph_snapshot, 3 step_results with status `completed`, 1 with `running`, and 1 not yet present

#### Scenario: Get completed pipeline
- **WHEN** a user queries a completed run
- **THEN** the system returns the run with status `completed`, the graph_snapshot, and all step_results

#### Scenario: Response includes trigger schema
- **WHEN** a user queries a run of a pipeline whose trigger schema is `{ "prompt": "" }`
- **THEN** the response includes `triggerSchema: { "prompt": "" }`

#### Scenario: Run not found
- **WHEN** a user queries a run id that does not belong to the pipeline
- **THEN** the system returns 404

### Requirement: List runs for a pipeline
The system SHALL expose `GET /api/pipelines/:id/runs` to list runs for a pipeline, ordered by `createdAt` descending (newest first), using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include the run's id, status, triggerPayload, startedAt, completedAt, and createdAt. The endpoint MUST accept an optional `evalRunId` query parameter. When `evalRunId` is provided, the response MUST only include runs belonging to that eval run. When `evalRunId` is not provided, the response MUST only include runs where `evalRunId` is null (ad-hoc runs), to avoid mixing eval run items with single-trigger runs.

#### Scenario: List ad-hoc runs only
- **WHEN** a user lists runs for a pipeline without specifying `evalRunId`
- **THEN** the system returns only runs where `evalRunId` is null, ordered by most recent first, with `totalCount` equal to the number of ad-hoc runs

#### Scenario: List runs for an eval run
- **WHEN** a user lists runs with `?evalRunId=eval-123`
- **THEN** the system returns only runs belonging to eval run `eval-123`

#### Scenario: List runs (no ad-hoc runs exist)
- **WHEN** a pipeline has only eval-run-triggered runs and the user lists runs without `evalRunId`
- **THEN** the system returns `{ "data": [], "totalCount": 0 }`
