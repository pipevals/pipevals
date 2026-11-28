## MODIFIED Requirements

### Requirement: Get pipeline with graph
The system SHALL expose `GET /api/pipelines/:id` to retrieve a pipeline with its full graph (nodes and edges). The response MUST include the pipeline metadata (including `slug`) plus `nodes` and `edges` arrays. The response shape MUST be directly consumable by xyflow. The response MUST include a `triggerSchema` field of type `Record<string, unknown>`: the stored value when it is a plain JSON object, and `{}` when the stored value is null, an array (such as a legacy `[{ "name": "prompt" }]` schema), or any other non-object value.

#### Scenario: Get pipeline with nodes and edges
- **WHEN** an authenticated user requests a pipeline that has 4 nodes and 3 edges
- **THEN** the system returns 200 with pipeline metadata including `slug`, a nodes array of 4 items, an edges array of 3 items, and a `triggerSchema` object

#### Scenario: Pipeline with null trigger schema
- **WHEN** a pipeline has `trigger_schema = null` in the database
- **THEN** the response includes `triggerSchema: {}`

#### Scenario: Pipeline with an array trigger schema
- **WHEN** a pipeline has `trigger_schema = [{ "name": "prompt" }]` or `[]` in the database
- **THEN** the response includes `triggerSchema: {}`

#### Scenario: Pipeline with a primitive trigger schema
- **WHEN** a pipeline has a JSON string, number or boolean as `trigger_schema` in the database
- **THEN** the response includes `triggerSchema: {}`

#### Scenario: Pipeline not found
- **WHEN** a user requests a pipeline id that doesn't exist or belongs to another organization
- **THEN** the system returns 404

### Requirement: Get run status
The system SHALL expose `GET /api/pipelines/:pipelineId/runs/:runId` to retrieve a run's status, graph snapshot, and all step results. The response MUST include the run's id, pipelineId, status, triggerPayload, graphSnapshot, evalRunId, workflowRunId, timestamps, a `stepResults` array with each node's status, input, output, error, and duration, and the pipeline's current `triggerSchema`, normalised like the one in `GET /api/pipelines/:id`: `{}` when the stored value is null, an array, or any other non-object value. The system MUST return 404 when the run does not exist in that pipeline.

#### Scenario: Get running pipeline
- **WHEN** a user queries a run that is in progress with 3 of 5 steps completed
- **THEN** the system returns the run with status `running`, the graph_snapshot, 3 step_results with status `completed`, 1 with `running`, and 1 not yet present

#### Scenario: Get completed pipeline
- **WHEN** a user queries a completed run
- **THEN** the system returns the run with status `completed`, the graph_snapshot, and all step_results

#### Scenario: Response includes trigger schema
- **WHEN** a user queries a run of a pipeline whose trigger schema is `{ "prompt": "" }`
- **THEN** the response includes `triggerSchema: { "prompt": "" }`

#### Scenario: Trigger schema that is not an object
- **WHEN** a user queries a run of a pipeline whose stored trigger schema is null, `[]`, `[{ "name": "prompt" }]` or a JSON primitive
- **THEN** the response includes `triggerSchema: {}`

#### Scenario: Run not found
- **WHEN** a user queries a run id that does not belong to the pipeline
- **THEN** the system returns 404

### Requirement: Trigger payload validation
`POST /api/pipelines/:id/runs` SHALL validate the request body against the pipeline's `triggerSchema` before creating a run. A stored `triggerSchema` that is not a plain JSON object MUST be treated as `{}`, as in the pipeline and run responses. Every schema key MUST be present, with a type that follows its placeholder: `""` string, `0` number, `false` boolean, `[]` array, `{}` object, `null` any value. Keys not in the schema MUST be allowed. A missing or unparseable body MUST be treated as `{}`. On failure the endpoint MUST return 400 with the first validation message.

#### Scenario: Payload matches schema
- **WHEN** a pipeline has `triggerSchema: { "prompt": "" }` and a client posts `{ "prompt": "hi", "source": "ui" }`
- **THEN** the run is created with that payload and the endpoint returns 202

#### Scenario: Missing required key
- **WHEN** a pipeline has `triggerSchema: { "prompt": "" }` and a client posts `{}`
- **THEN** the endpoint returns 400 with an error message and no run is created

#### Scenario: Wrong type
- **WHEN** a pipeline has `triggerSchema: { "temperature": 0 }` and a client posts `{ "temperature": "hot" }`
- **THEN** the endpoint returns 400 with an error message and no run is created

#### Scenario: Legacy array schema
- **WHEN** a pipeline's stored trigger schema is `[{ "name": "prompt" }]` and a client posts `{}`
- **THEN** the run is created and the endpoint returns 202

### Requirement: Cancel pipeline run
The system SHALL allow authenticated users to cancel a run via `POST /api/pipelines/:id/runs/:runId/cancel`. The endpoint SHALL require write permission and return 403 for guest users, and MUST return 404 when the run does not exist in that pipeline. Runs in `pending`, `running` or `awaiting_review` status MUST be cancellable; runs in `completed`, `failed`, or `cancelled` status MUST be rejected with 409 `{ "error": "Run is not cancellable" }`, including a run that reaches one of those statuses while the cancellation is in progress.

#### Scenario: Guest tries to cancel run
- **WHEN** a guest user sends `POST /api/pipelines/[id]/runs/[runId]/cancel`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Run awaiting review
- **WHEN** a member cancels a run in `awaiting_review` status
- **THEN** the system cancels it and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Run already finished
- **WHEN** a member cancels a run in `completed` status
- **THEN** the system returns 409 with `{ "error": "Run is not cancellable" }` and the run is unchanged

#### Scenario: Run not found
- **WHEN** a member cancels a run id that does not belong to the pipeline
- **THEN** the system returns 404

### Requirement: Cancellation effects
Cancelling a run SHALL ask the workflow service to cancel the run's workflow, ignoring any error it returns, then, in one transaction, set the run to `cancelled` with `completed_at`, set the run's `running` and `awaiting_review` step results to `failed` with `completed_at`, and set the run's `pending` review tasks to `cancelled`, and respond 200 `{ "status": "cancelled" }`. Completed step results and completed tasks MUST be left unchanged.

#### Scenario: Cancel a running run
- **WHEN** a member cancels a run in `running` status
- **THEN** the system cancels its workflow, marks the run `cancelled` with `completed_at`, marks its `running` steps `failed`, and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Cancel a run awaiting review
- **WHEN** a member cancels an `awaiting_review` run whose human_review step has one completed and two pending tasks
- **THEN** the system cancels its workflow, marks the run `cancelled` with `completed_at`, marks the `awaiting_review` step `failed` with `completed_at`, sets the two pending tasks to `cancelled`, leaves the completed task unchanged, and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Workflow already gone
- **WHEN** a member cancels a `pending` run whose workflow cannot be found by the workflow service
- **THEN** the run is still marked `cancelled` and the endpoint returns 200
