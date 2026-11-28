## MODIFIED Requirements

### Requirement: Task queue sidebar

The system SHALL render a left sidebar on the tasks page listing all tasks for the pipeline. Each task item MUST show:
- The run reference (truncated run ID)
- The node label of the `human_review` step
- A truncated preview of the first display data value
- The review progress: "N/M reviewed" where N is completed tasks and M is total tasks for that step/run combination, or "Cancelled" for a task whose run was cancelled
- Avatars or initials of users who have already submitted reviews for sibling tasks

The sidebar MUST indicate the currently selected task with a left border accent. Tasks MUST be filterable by status (all, pending, completed, cancelled). Clicking a task MUST select it and display its details in the main panel.

The sidebar MUST load tasks in pages of 200, newest first. When the pipeline has more tasks than are loaded, the sidebar MUST show a "Load more" button below the task list that fetches the next page and appends it. The button MUST be disabled while that page loads and MUST NOT be shown once every task is loaded. The status filter, pending count and review progress apply to the loaded tasks.

#### Scenario: View task queue with mixed statuses

- **WHEN** a pipeline has 4 tasks: 2 pending and 2 completed
- **THEN** the sidebar shows all 4, with completed tasks showing reviewer avatars and pending tasks showing "0/N reviewed"

#### Scenario: Cancelled task in the queue

- **WHEN** a task's run was cancelled before the review was submitted
- **THEN** the task shows "Cancelled" with a muted status dot instead of its review progress, and it is listed under the "cancelled" filter

#### Scenario: Select a task

- **WHEN** a user clicks a pending task in the sidebar
- **THEN** the task is highlighted with a left border accent and its details appear in the main panel

#### Scenario: Filter to pending only

- **WHEN** a user selects the "Pending" filter
- **THEN** only pending tasks are shown in the sidebar

#### Scenario: More tasks than one page

- **WHEN** a pipeline has 250 tasks and the user opens the tasks page
- **THEN** the sidebar lists the 200 newest tasks and shows a "Load more" button

#### Scenario: Load the next page

- **WHEN** the user clicks "Load more" with 200 of 250 tasks listed
- **THEN** the button is disabled while the next page loads, the remaining 50 tasks are appended below the first 200, and the button is no longer shown

#### Scenario: Every task fits on one page

- **WHEN** a pipeline has 200 tasks or fewer
- **THEN** no "Load more" button is shown

### Requirement: Task queue refresh

While the tasks page is open, the system SHALL re-fetch every loaded page of the pipeline's task list every 5 seconds and update the task queue sidebar with the result, so tasks created by newly suspended runs and reviews submitted by other users appear without a page reload.

#### Scenario: New task appears

- **WHEN** a run reaches a `human_review` step while a user has the tasks page open
- **THEN** the new pending task appears in the sidebar within about 5 seconds

#### Scenario: Another reviewer submits

- **WHEN** another user completes a task that is listed in the sidebar
- **THEN** the task shows as completed within about 5 seconds

#### Scenario: Tasks on later pages stay current

- **WHEN** the user has loaded a second page of tasks and another user completes a task on it
- **THEN** that task shows as completed within about 5 seconds

### Requirement: Scoring form

The system SHALL render an interactive scoring form based on the task's rubric definition. Each rubric field MUST be rendered as the appropriate input control:
- `rating`: A row of selectable score buttons from `min` to `max`, with the current selection highlighted. MUST display the field label and selected value.
- `boolean`: A toggle or radio group with "Yes" and "No" options
- `text`: A textarea input with optional placeholder
- `select`: A dropdown with the defined options

All rubric fields MUST be required. The form MUST NOT be submittable until all fields have values. The submit button MUST be labeled "Submit Review". A task with status `cancelled` MUST NOT show the form; the panel MUST say that the review was cancelled because its run was cancelled.

#### Scenario: Fill out rating field

- **WHEN** a reviewer clicks score "4" on the "Accuracy" rating field (min: 1, max: 5)
- **THEN** the "4" button is highlighted, the field shows "4/5", and a progress bar fills to 80%

#### Scenario: Submit complete review

- **WHEN** a reviewer has filled all rubric fields and clicks "Submit Review"
- **THEN** the form submits via POST to `/api/tasks/[id]/submit` with the field values

#### Scenario: Incomplete form prevents submission

- **WHEN** a reviewer has filled 2 of 3 rubric fields
- **THEN** the "Submit Review" button is disabled

#### Scenario: Cancelled task

- **WHEN** a reviewer selects a task whose run was cancelled
- **THEN** the panel shows "Review cancelled" and an explanation, with no scoring form and no "Submit Review" button
