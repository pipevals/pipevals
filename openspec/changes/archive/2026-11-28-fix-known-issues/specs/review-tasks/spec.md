## MODIFIED Requirements

### Requirement: Tasks database table

The system SHALL create a `tasks` table with the following columns:
- `id`: UUID primary key
- `pipelineId`: foreign key to `pipelines` table (CASCADE on delete)
- `runId`: foreign key to `pipelineRuns` table (CASCADE on delete)
- `nodeId`: text, the ID of the `human_review` node in the graph
- `hookToken`: text, unique, the token for `resumeHook`
- `status`: text enum (`pending`, `completed`, `cancelled`), default `pending`; `cancelled` means the task's run was cancelled before the task was reviewed
- `rubric`: JSONB storing the rubric field definitions (copied from step config at task creation)
- `displayData`: JSONB storing the resolved upstream data snapshot
- `response`: JSONB storing the reviewer's submitted scores and text (nullable, populated on completion)
- `reviewerIndex`: integer (0-based index for N-reviewer support)
- `reviewedBy`: text, foreign key to `users` table (nullable, set on completion)
- `createdAt`: timestamp with default now
- `completedAt`: timestamp (nullable, set on completion)

The table MUST have indexes on `runId` and `pipelineId`. The `hookToken` column MUST have a unique index. The `status` column is plain text with no check constraint, so adding a status needs no migration.

#### Scenario: Task created during workflow execution

- **WHEN** a `human_review` step with `requiredReviewers: 2` begins execution
- **THEN** 2 task rows are inserted with `status: pending`, `reviewerIndex: 0` and `reviewerIndex: 1`, each with a unique `hookToken`, and the resolved `displayData` and `rubric` from the step config

#### Scenario: Pending tasks cancelled with their run

- **WHEN** a run awaiting review with one completed and one pending task is cancelled
- **THEN** the pending task gets `status: cancelled` with `response`, `reviewedBy` and `completedAt` left null, and the completed task is unchanged

#### Scenario: Cascade delete on run deletion

- **WHEN** a pipeline run is deleted
- **THEN** all associated task rows are also deleted

### Requirement: Task submission API

The system SHALL provide a `POST /api/tasks/[id]/submit` endpoint that accepts a review submission. The endpoint SHALL require write permission. It MUST:

1. Return 404 when the task does not exist or its pipeline is not in the user's active organization
2. Return 400 when the body is not a JSON object
3. Validate the submission against the task's rubric schema, returning 400 with `{ error: "Validation failed", details }` on failure:
   - Rating fields MUST have a numeric value between `min` and `max`
   - Boolean fields MUST have a boolean value
   - Text fields MUST have a string value
   - Select fields MUST have a value from the defined `options`
   - All rubric fields MUST be present in the submission
4. Atomically update the task only if it is still `pending`: set `status` to `completed`, `response` to the submission, `reviewedBy` to the authenticated user's ID, and `completedAt` to now; if the task is no longer pending, return 409 with `{ "error": "Task was cancelled" }` when it is `cancelled` and `{ "error": "Task already completed" }` otherwise, without resuming the hook
5. Call `resumeHook(task.hookToken, payload)` to resume the suspended workflow with the reviewer's data
6. Return 200 with `{ id, status: "completed", reviewedBy, completedAt }`

#### Scenario: Valid submission

- **WHEN** a user submits `{ scores: { accuracy: 4, tone: 3 }, notes: "Solid response" }` for a pending task with rubric fields `accuracy` (rating 1-5), `tone` (rating 1-5), and `notes` (text)
- **THEN** the task is marked completed, the workflow hook is resumed, and the API returns 200 with the task id, status `completed`, reviewer id, and completion time

#### Scenario: Submission for completed task

- **WHEN** a user submits a valid review for a task with status `completed`
- **THEN** the API returns 409 Conflict with message "Task already completed"

#### Scenario: Submission for cancelled task

- **WHEN** a user submits a valid review for a task whose run was cancelled, so the task has status `cancelled`
- **THEN** the API returns 409 Conflict with message "Task was cancelled", the task stays `cancelled`, and the hook is not resumed

#### Scenario: Concurrent submissions

- **WHEN** two reviewers submit valid reviews for the same pending task at the same time
- **THEN** exactly one submission succeeds with 200, the other receives 409, and the hook is resumed once

#### Scenario: Invalid score value

- **WHEN** a user submits a rating of 6 for a rubric field with `max: 5`
- **THEN** the API returns 400 Bad Request with a validation error

#### Scenario: Missing rubric field

- **WHEN** a user submits a review missing the required `accuracy` field
- **THEN** the API returns 400 Bad Request indicating the missing field

### Requirement: Task list status filter

`GET /api/pipelines/[id]/tasks` SHALL accept `?status=pending`, `?status=completed` or `?status=cancelled` and return only tasks with that status, with `totalCount` counting only those tasks. Any other `status` value MUST be ignored.

#### Scenario: Filter by status

- **WHEN** a pipeline has 3 pending and 2 completed tasks and a user requests `GET /api/pipelines/[id]/tasks?status=pending`
- **THEN** `data` holds the 3 pending tasks and `totalCount` is 3

#### Scenario: Filter cancelled tasks

- **WHEN** a pipeline has 1 pending, 1 completed and 1 cancelled task and a user requests `GET /api/pipelines/[id]/tasks?status=cancelled`
- **THEN** `data` holds the cancelled task and `totalCount` is 1

#### Scenario: Unknown status value

- **WHEN** a user requests `GET /api/pipelines/[id]/tasks?status=archived`
- **THEN** all of the pipeline's tasks are returned
