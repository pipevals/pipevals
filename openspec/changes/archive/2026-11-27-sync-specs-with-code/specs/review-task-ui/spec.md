## ADDED Requirements

### Requirement: Task queue refresh

While the tasks page is open, the system SHALL re-fetch the pipeline's task list every 5 seconds and update the task queue sidebar with the result, so tasks created by newly suspended runs and reviews submitted by other users appear without a page reload.

#### Scenario: New task appears

- **WHEN** a run reaches a `human_review` step while a user has the tasks page open
- **THEN** the new pending task appears in the sidebar within about 5 seconds

#### Scenario: Another reviewer submits

- **WHEN** another user completes a task that is listed in the sidebar
- **THEN** the task shows as completed within about 5 seconds
