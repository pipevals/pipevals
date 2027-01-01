# review-tasks Specification

## Purpose
Store the review tasks created by human_review steps and expose endpoints to list, read and submit them.

## Requirements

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
- `reviewedBy`: text, foreign key to `users` table (nullable, set on completion, SET NULL on delete, so that a review stays when its reviewer is deleted)
- `createdAt`: timestamp with default now
- `completedAt`: timestamp (nullable, set on completion)

The table MUST have indexes on `runId` and `pipelineId`. The `hookToken` column MUST have a unique index. The `status` column is plain text with no check constraint, so adding a status needs no migration.

#### Scenario: Task created during workflow execution

- **WHEN** a `human_review` step with `requiredReviewers: 2` begins execution
- **THEN** 2 task rows are inserted with `status: pending`, `reviewerIndex: 0` and `reviewerIndex: 1`, each with a unique `hookToken`, and the resolved `displayData` and `rubric` from the step config

#### Scenario: Pending tasks cancelled with their run

- **WHEN** a run awaiting review with one completed and one pending task is cancelled
- **THEN** the pending task gets `status: cancelled` with `response`, `reviewedBy` and `completedAt` left null, and the completed task is unchanged

#### Scenario: The reviewer is deleted

- **WHEN** a person who completed a task is deleted
- **THEN** the task keeps its `response` and its `status: completed`, and its `reviewedBy` is null

#### Scenario: Cascade delete on run deletion

- **WHEN** a pipeline run is deleted
- **THEN** all associated task rows are also deleted

### Requirement: Task list API

The system SHALL provide a `GET /api/pipelines/[id]/tasks` endpoint that returns the pipeline's tasks, newest first, using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include task id, runId, nodeId, status, reviewerIndex, reviewedBy, reviewerName (or null), createdAt, and completedAt. The endpoint MUST require authentication and MUST return 404 when the pipeline is not in the user's active organization.

#### Scenario: List pending tasks

- **WHEN** a user requests tasks for a pipeline that has 3 pending and 2 completed tasks
- **THEN** the API returns all 5 tasks in `data` with their status, ordered by creation date descending, and `totalCount: 5`

#### Scenario: Unauthorized access

- **WHEN** a user not belonging to the pipeline's organization requests tasks
- **THEN** the API returns 404 with `{ "error": "Pipeline not found" }`

### Requirement: Task detail API

The system SHALL provide a `GET /api/tasks/[id]` endpoint that returns the full task record including `rubric`, `displayData`, `response`, and reviewer information, and `alreadyReviewed`: whether the caller has completed another task of the same step of the run. The endpoint MUST require authentication and verify the user belongs to the task's pipeline's organization.

#### Scenario: Fetch task detail

- **WHEN** a user requests a pending task
- **THEN** the API returns the full task record with rubric definition and resolved display data

#### Scenario: Fetch the second task of a step

- **WHEN** a user who has completed one of a step's two tasks requests the other one
- **THEN** the API returns the task with `alreadyReviewed: true`

### Requirement: Task submission API

The system SHALL provide a `POST /api/tasks/[id]/submit` endpoint that accepts a review submission. The endpoint SHALL require write permission. It MUST:

1. Return 404 when the task does not exist or its pipeline is not in the user's active organization
2. Return 400 when the body is not a JSON object, or has more than 100,000 characters
3. Validate the submission against the task's rubric schema, returning 400 with `{ error: "Validation failed", details }` on failure:
   - Rating fields MUST have a numeric value between `min` and `max`
   - Boolean fields MUST have a boolean value
   - Text fields MUST have a string value
   - Select fields MUST have a value from the defined `options`
   - All rubric fields MUST be present in the submission
4. If the task is no longer `pending`, return 409 with `{ "error": "Task was cancelled" }` when it is `cancelled` and `{ "error": "Task already completed" }` otherwise, without resuming the hook
5. If the user has completed another task of the same step of the run, return 409 and say that another person has to do this review, without resuming the hook
6. Set `status` to `completed`, `response` to the submission's rubric fields, `reviewedBy` to the authenticated user's ID, and `completedAt` to now, and call `resumeHook(task.hookToken, payload)` to resume the suspended workflow with the same fields
7. Return 200 with `{ id, status: "completed", reviewedBy, completedAt }`

Steps 4 to 6 MUST be one transaction that other submissions for the same run, and its cancellation, wait for. When `resumeHook` fails, or hasn't ended after ten seconds, the task MUST stay `pending` and the endpoint MUST return 503, so that the review can be sent again.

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

#### Scenario: Second review by the same person

- **WHEN** a user who has completed one of a step's two tasks submits a valid review for the other one, after the first or at the same time
- **THEN** the API returns 409 Conflict, the task stays `pending` for another person, and the hook is not resumed

#### Scenario: Review that doesn't reach its run

- **WHEN** a user submits a valid review and the workflow service can't be reached
- **THEN** the API returns 503, the task is `pending` without a response, and the same submission succeeds once the service is back

#### Scenario: Field that the rubric doesn't have

- **WHEN** a user submits `{ accuracy: 4, somethingElse: 99 }` for a task whose rubric has `accuracy` only
- **THEN** the stored response and the hook's payload are `{ accuracy: 4 }`

#### Scenario: Invalid score value

- **WHEN** a user submits a rating of 6 for a rubric field with `max: 5`
- **THEN** the API returns 400 Bad Request with a validation error

#### Scenario: Missing rubric field

- **WHEN** a user submits a review missing the required `accuracy` field
- **THEN** the API returns 400 Bad Request indicating the missing field

### Requirement: Awaiting review status

The system SHALL add `"awaiting_review"` to both the `stepResultStatusEnum` and the run status enum. A `human_review` step MUST record its result as `awaiting_review` before it creates its tasks, so that an error on the way is recorded there. The run status MUST transition to `awaiting_review` when a step in the run has created its tasks and is waiting for reviewers. The run status MUST transition back to `running` when the last reviewer submits and the workflow resumes.

#### Scenario: Step enters awaiting review

- **WHEN** a `human_review` step creates its tasks and hooks
- **THEN** the step result status is `awaiting_review`

#### Scenario: Creating the tasks fails

- **WHEN** the tasks of a `human_review` step can't be created
- **THEN** the step result and the run become `failed`, and the step result has the error

#### Scenario: Run enters awaiting review

- **WHEN** a step in the run has created its tasks
- **THEN** the run status transitions from `running` to `awaiting_review`

#### Scenario: Run resumes after all reviews

- **WHEN** the last required reviewer submits their review for a `human_review` step
- **THEN** the run status transitions from `awaiting_review` back to `running` and execution continues with downstream nodes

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
