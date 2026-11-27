## ADDED Requirements

### Requirement: Task list status filter

`GET /api/pipelines/[id]/tasks` SHALL accept `?status=pending` or `?status=completed` and return only tasks with that status, with `totalCount` counting only those tasks. Any other `status` value MUST be ignored.

#### Scenario: Filter by status

- **WHEN** a pipeline has 3 pending and 2 completed tasks and a user requests `GET /api/pipelines/[id]/tasks?status=pending`
- **THEN** `data` holds the 3 pending tasks and `totalCount` is 3

#### Scenario: Unknown status value

- **WHEN** a user requests `GET /api/pipelines/[id]/tasks?status=archived`
- **THEN** all of the pipeline's tasks are returned

## MODIFIED Requirements

### Requirement: Task list API

The system SHALL provide a `GET /api/pipelines/[id]/tasks` endpoint that returns the pipeline's tasks, newest first, using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include task id, runId, nodeId, status, reviewerIndex, reviewedBy, reviewerName (or null), createdAt, and completedAt. The endpoint MUST require authentication and MUST return 404 when the pipeline is not in the user's active organization.

#### Scenario: List pending tasks

- **WHEN** a user requests tasks for a pipeline that has 3 pending and 2 completed tasks
- **THEN** the API returns all 5 tasks in `data` with their status, ordered by creation date descending, and `totalCount: 5`

#### Scenario: Unauthorized access

- **WHEN** a user not belonging to the pipeline's organization requests tasks
- **THEN** the API returns 404 with `{ "error": "Pipeline not found" }`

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
4. Atomically update the task only if it is still `pending`: set `status` to `completed`, `response` to the submission, `reviewedBy` to the authenticated user's ID, and `completedAt` to now; if the task is no longer pending, return 409
5. Call `resumeHook(task.hookToken, payload)` to resume the suspended workflow with the reviewer's data
6. Return 200 with `{ id, status: "completed", reviewedBy, completedAt }`

#### Scenario: Valid submission

- **WHEN** a user submits `{ scores: { accuracy: 4, tone: 3 }, notes: "Solid response" }` for a pending task with rubric fields `accuracy` (rating 1-5), `tone` (rating 1-5), and `notes` (text)
- **THEN** the task is marked completed, the workflow hook is resumed, and the API returns 200 with the task id, status `completed`, reviewer id, and completion time

#### Scenario: Submission for completed task

- **WHEN** a user submits a valid review for a task with status `completed`
- **THEN** the API returns 409 Conflict with message "Task already completed"

#### Scenario: Concurrent submissions

- **WHEN** two reviewers submit valid reviews for the same pending task at the same time
- **THEN** exactly one submission succeeds with 200, the other receives 409, and the hook is resumed once

#### Scenario: Invalid score value

- **WHEN** a user submits a rating of 6 for a rubric field with `max: 5`
- **THEN** the API returns 400 Bad Request with a validation error

#### Scenario: Missing rubric field

- **WHEN** a user submits a review missing the required `accuracy` field
- **THEN** the API returns 400 Bad Request indicating the missing field
