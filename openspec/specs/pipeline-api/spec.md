# pipeline-api Specification

## Purpose
Expose REST endpoints to create, read, update and delete pipelines, and to trigger, cancel and inspect their runs.

## Requirements

### Requirement: Create pipeline
The system SHALL expose `POST /api/pipelines` to create a new pipeline. The request body MUST include `name` and optional `description`. The request body MAY include an optional `templateId` (string). The server MUST generate a slug from the name using the `slugify` utility and enforce slug uniqueness per organization via a DB constraint. When `templateId` is provided, the system SHALL:
1. Fetch the template and verify it is visible to the user (built-in or same org)
2. Hold the template's `graphSnapshot` to the same checks as `PUT /api/pipelines/:id`, because a template can be older than a check
3. Copy the template's `triggerSchema` into the new pipeline
4. Generate fresh UUIDs for all nodes and edges from the template's `graphSnapshot`, remapping edge `sourceNodeId` and `targetNodeId` references to the new node UUIDs
5. Insert the pipeline, nodes, and edges atomically in a single transaction

The response MUST return the created pipeline with its id and slug. The pipeline MUST be scoped to the authenticated user's active organization. The endpoint SHALL require write permission and return 403 for guest users.

#### Scenario: Guest tries to create pipeline
- **WHEN** a guest user sends `POST /api/pipelines`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Create pipeline from template
- **WHEN** an authenticated user sends `POST /api/pipelines` with `{ "name": "My Eval", "templateId": "abc-123" }` and template `abc-123` exists and is visible
- **THEN** the system returns 201 with the created pipeline, pre-populated with the template's nodes, edges, and trigger schema (all with fresh UUIDs)

#### Scenario: Create pipeline with invalid template ID
- **WHEN** an authenticated user sends `POST /api/pipelines` with a `templateId` that does not exist or is not visible to the user
- **THEN** the system returns 404 with an error message

#### Scenario: Create pipeline from a template that the editor would refuse
- **WHEN** the `graphSnapshot` of template `abc-123` has edges that form a cycle, or isn't an object with `nodes` and `edges`
- **THEN** the system returns 400 with the reason and no pipeline is created

#### Scenario: Create pipeline without template
- **WHEN** an authenticated user sends `POST /api/pipelines` with `{ "name": "GPT-4o Eval" }` and no `templateId`
- **THEN** the system returns 201 with an empty pipeline (no nodes or edges), same as current behavior

#### Scenario: Create pipeline with colliding slug
- **WHEN** an authenticated user sends `POST /api/pipelines` with a name whose slug already exists in the org
- **THEN** the system returns 409 with an error message

#### Scenario: Unauthenticated request
- **WHEN** a request is sent without valid authentication
- **THEN** the system returns 401

#### Scenario: Fresh UUIDs in created pipeline
- **WHEN** a pipeline is created from a template and another pipeline is created from the same template
- **THEN** both pipelines have completely different node and edge IDs with no collisions

### Requirement: List pipelines
The system SHALL expose `GET /api/pipelines` to list pipelines in the authenticated user's active organization. The endpoint takes no query parameters and MUST return a plain JSON array (no pagination envelope) of at most 200 pipelines, ordered by `updatedAt` descending. Each item MUST include the pipeline's id, name, slug, description, triggerSchema, organizationId, createdBy, and timestamps.

#### Scenario: List pipelines
- **WHEN** an authenticated user sends `GET /api/pipelines` and their organization has 3 pipelines
- **THEN** the system returns 200 with an array of 3 pipeline objects each containing a `slug` field

#### Scenario: Most recently updated first
- **WHEN** pipeline A was saved after pipeline B
- **THEN** pipeline A appears before pipeline B in the array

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

### Requirement: Update pipeline graph
The system SHALL expose `PUT /api/pipelines/:id` to update a pipeline's metadata and full graph. The request body MUST accept name, description, nodes array, edges array, and an optional `triggerSchema` field (`Record<string, unknown>`). Each node in the nodes array MAY include an optional `slug` field (string or null). The system MUST validate that `triggerSchema`, if provided, is a plain JSON object (not an array). Node IDs MUST be client-generated and stable. The system MUST validate the graph is a valid DAG before persisting. The system MUST validate node slugs using the shared `validateNodeSlugs` function — returning 400 with error details on failure. The update MUST be atomic. The system MUST execute independent database queries in parallel using `Promise.all`. The endpoint SHALL require write permission and return 403 for guest users.

#### Scenario: Guest tries to update pipeline
- **WHEN** a guest user sends `PUT /api/pipelines/[id]`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Save pipeline graph
- **WHEN** a user sends a PUT with updated nodes and edges that form a valid DAG
- **THEN** the system atomically upserts nodes and edges for that pipeline and returns 200

#### Scenario: Save pipeline with trigger schema
- **WHEN** a user sends a PUT with `{ nodes, edges, triggerSchema: { "prompt": "", "temperature": 0 } }`
- **THEN** the system persists `triggerSchema` and returns 200

#### Scenario: Reject array trigger schema
- **WHEN** a user sends a PUT with `triggerSchema: [{ "name": "prompt" }]`
- **THEN** the system returns 400 with a validation error

#### Scenario: Omit trigger schema preserves existing
- **WHEN** a user sends a PUT without a `triggerSchema` field
- **THEN** the existing `trigger_schema` in the database is preserved unchanged

#### Scenario: Stable node IDs across edits
- **WHEN** a user changes a node's config but keeps the same node ID
- **THEN** the node row is updated in place, preserving its ID

#### Scenario: Reject invalid graph
- **WHEN** a user sends a PUT with edges that form a cycle
- **THEN** the system returns 400 with a validation error and no changes are persisted

#### Scenario: Reject oversized graph
- **WHEN** a user sends a PUT with more than 50 nodes
- **THEN** the system returns 400 with an error indicating the node limit

#### Scenario: Parallel conflict detection
- **WHEN** the system checks for node ID and edge ID conflicts during upsert
- **THEN** both queries execute concurrently rather than sequentially

#### Scenario: Reject duplicate node slugs
- **WHEN** a user sends a PUT with two nodes both having slug `"generator"`
- **THEN** the system returns 400 with an error indicating the duplicate slug

#### Scenario: Reject invalid slug format
- **WHEN** a user sends a PUT with a node having slug `"Model A"` (invalid format)
- **THEN** the system returns 400 with an error indicating the invalid slug format

#### Scenario: Accept null slugs
- **WHEN** a user sends a PUT with nodes that have null slugs
- **THEN** the system accepts the request without slug validation errors

#### Scenario: Node slug is persisted
- **WHEN** a user sends a PUT with a node having slug `"scorer"`
- **THEN** the node's slug is persisted in the database and returned in subsequent GET responses

### Requirement: Delete pipeline
The system SHALL expose `DELETE /api/pipelines/:id` to delete a pipeline and all its nodes, edges, runs, and step results via cascade. The endpoint SHALL require write permission and return 403 for guest users.

#### Scenario: Guest tries to delete pipeline
- **WHEN** a guest user sends `DELETE /api/pipelines/[id]`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Delete pipeline
- **WHEN** an authenticated user sends `DELETE /api/pipelines/:id`
- **THEN** the pipeline and all related data are deleted and the system returns 204

### Requirement: Trigger pipeline run
The system SHALL expose `POST /api/pipelines/:id/runs` to trigger a new pipeline run. The request body MUST accept an optional trigger payload (JSON object). The endpoint MUST load the current pipeline graph, serialize it as the run's graph_snapshot, create a pipeline_run row, invoke the Vercel Workflow, and return the run id immediately (async execution). The graph_snapshot MUST capture the complete graph at trigger time so the run is isolated from subsequent pipeline edits. The endpoint SHALL accept authentication via either session cookies or a valid `x-api-key` header. The endpoint SHALL require write permission and return 403 for guest users.

#### Scenario: Guest tries to start run
- **WHEN** a guest user sends `POST /api/pipelines/[id]/runs`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Trigger a run
- **WHEN** a user sends `POST /api/pipelines/:id/runs` with payload `{ "prompt": "explain quantum computing" }`
- **THEN** the system snapshots the current graph, creates a run with status `pending` and the snapshot, triggers the workflow, and returns 202 with `{ "runId": "..." }`

#### Scenario: Trigger run on empty pipeline
- **WHEN** a user triggers a run on a pipeline with no nodes
- **THEN** the system returns 400 indicating the pipeline has no nodes to execute

#### Scenario: Trigger run via API key
- **WHEN** an external client sends `POST /api/pipelines/:id/runs` with a valid `x-api-key` header and the API key user is a non-guest member of the pipeline's organization
- **THEN** the system authenticates via API key, snapshots the graph, creates the run, and returns 202

#### Scenario: Trigger run via API key with invalid key
- **WHEN** an external client sends `POST /api/pipelines/:id/runs` with an invalid `x-api-key` header
- **THEN** the system returns 401

### Requirement: Runs a day
The system SHALL let an organization start at most 2,000 runs in a day. A single run counts as one, and so does each item of an eval run, whether it is triggered in the app or with an API key; they count for the pipeline's organization. The day is the one in UTC by the database's clock. The system MUST count the runs in the transaction that stores them, on one row for each organization, so that triggers at the same moment cannot pass the limit together.

A trigger with more runs than the organization has left MUST be refused as a whole, with nothing stored and nothing counted: with 429, a `Retry-After` header holding the seconds until 00:00 UTC, and an error that says how many runs are left; or with 400 and no `Retry-After` when it has more than 2,000 runs, which no day has. Deleting a pipeline or a dataset, which deletes their runs, MUST NOT lower the count.

#### Scenario: The last run of the day
- **WHEN** an organization has started 1,999 runs today and a member triggers two more, one after the other
- **THEN** the first returns 202 and the second returns 429 with `{ "error": "This would start 1 run, but your organization has none of today's 2,000 left. The count begins again at 00:00 UTC." }`

#### Scenario: An eval run with more items than are left
- **WHEN** an organization has started 1,998 runs today and a member triggers an eval run with 3 items
- **THEN** the system returns 429, stores neither the eval run nor any of its runs, and still counts 1,998

#### Scenario: A dataset larger than a day
- **WHEN** a member triggers an eval run for a dataset with 2,001 items
- **THEN** the system returns 400 with an error that names the limit

#### Scenario: A new day
- **WHEN** an organization started 2,000 runs yesterday (UTC) and a member triggers one today
- **THEN** the system returns 202 and counts 1 for today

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

### Requirement: Get run status
The system SHALL expose `GET /api/pipelines/:pipelineId/runs/:runId` to retrieve a run's status, graph snapshot, and all step results. The response MUST include the run's id, pipelineId, status, triggerPayload, graphSnapshot (its eval run's when the run has none of its own), evalRunId, workflowRunId, timestamps, a `stepResults` array with each node's status, input, output, error, and duration, and the pipeline's current `triggerSchema`, normalised like the one in `GET /api/pipelines/:id`: `{}` when the stored value is null, an array, or any other non-object value. The system MUST return 404 when the run does not exist in that pipeline.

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

### Requirement: Server-side pipeline list fetching
The system SHALL fetch the pipeline list on the server in the pipelines page component and pass the data as props to the client component. The page MUST NOT rely on client-side `useEffect` fetching for the initial pipeline list.

#### Scenario: Pipeline list renders with data on first paint
- **WHEN** a user navigates to the pipelines page
- **THEN** the pipeline list is rendered with data from the server without a client-side fetch waterfall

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

### Requirement: Run start failure handling
When `POST /api/pipelines/:id/runs` has created a run but cannot start its workflow, the system SHALL set that run to `failed` with `completed_at` set, and MUST respond `502` with `{ "error": "Failed to start pipeline workflow", "runId": <id> }`. On success the run's `workflow_run_id` MUST be stored before the endpoint responds 202.

#### Scenario: Workflow start fails
- **WHEN** a user triggers a run and the workflow service rejects the start
- **THEN** the endpoint returns 502 with the error and the run id, and that run has status `failed`

#### Scenario: Workflow start succeeds
- **WHEN** a user triggers a run and the workflow starts
- **THEN** the run's `workflow_run_id` is stored and the endpoint returns 202 with `{ "runId": "..." }`

### Requirement: Cancellation effects
Cancelling a run SHALL, in one transaction, set the run to `cancelled` with `completed_at`, set the run's `running` and `awaiting_review` step results to `failed` with `completed_at`, and set the run's `pending` review tasks to `cancelled`. Only then SHALL it ask the workflow service to cancel the run's workflow, ignoring any error it returns, and respond 200 `{ "status": "cancelled" }`. Completed step results and completed tasks MUST be left unchanged. A workflow that the service doesn't stop ends by itself (see "A cancelled run goes no further" in `graph-walker`).

#### Scenario: Cancel a running run
- **WHEN** a member cancels a run in `running` status
- **THEN** the system cancels its workflow, marks the run `cancelled` with `completed_at`, marks its `running` steps `failed`, and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Cancel a run awaiting review
- **WHEN** a member cancels an `awaiting_review` run whose human_review step has one completed and two pending tasks
- **THEN** the system cancels its workflow, marks the run `cancelled` with `completed_at`, marks the `awaiting_review` step `failed` with `completed_at`, sets the two pending tasks to `cancelled`, leaves the completed task unchanged, and returns 200 with `{ "status": "cancelled" }`

#### Scenario: Workflow already gone
- **WHEN** a member cancels a `pending` run whose workflow cannot be found by the workflow service
- **THEN** the run is still marked `cancelled` and the endpoint returns 200

#### Scenario: The workflow service is slow
- **WHEN** a member cancels a run and the workflow service takes a minute to answer
- **THEN** the run is marked `cancelled` before the service is asked, so none of its steps begins during that minute
