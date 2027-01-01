# review-task-ui Specification

## Purpose
Give reviewers a task queue where they read the data under review, score it and submit their review.

## Requirements

### Requirement: Tasks page navigation

The system SHALL add a "Tasks" link to the pipeline sub-navigation alongside Editor, Metrics, and Runs. The route MUST be `/pipelines/[id]/tasks`. The Tasks link MUST display a badge count of pending tasks when there are any.

#### Scenario: Navigate to tasks page

- **WHEN** a user clicks "Tasks" in the pipeline sub-navigation
- **THEN** the browser navigates to `/pipelines/[id]/tasks` and the Tasks link shows as active

#### Scenario: Pending task badge

- **WHEN** a pipeline has 3 pending review tasks
- **THEN** the Tasks sub-navigation link displays a badge with "3"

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

### Requirement: Display data panel

The system SHALL render the task's resolved display data in the main panel above the scoring form. Each entry in the `displayData` object MUST be shown with its label and value, rendered with the JSON viewer: string values as formatted prose, known step output shapes as summaries, and other JSON values as a collapsible JSON tree. Text MUST NOT be folded; the JSON viewer shows up to 50,000 characters at once, and more on a click. If there are exactly two display entries, they SHOULD be rendered side-by-side in a comparison layout.

#### Scenario: Single display field

- **WHEN** a task has `displayData: { "AI Response": "The quarterly report shows..." }`
- **THEN** the panel shows a section labeled "AI Response" with the text content

#### Scenario: Two display fields side-by-side

- **WHEN** a task has `displayData: { "Baseline": "Response A...", "Candidate": "Response B..." }`
- **THEN** the panel renders two columns side-by-side with labels "Baseline" and "Candidate"

#### Scenario: JSON display value

- **WHEN** a task has `displayData: { "Payload": { "status": "ok", "items": [1, 2] } }`
- **THEN** the panel shows a collapsible JSON tree for the value

#### Scenario: AI step output as display value

- **WHEN** a task has `displayData: { "Answer": { "text": "…", "usage": { … }, "latencyMs": 1693 } }`
- **THEN** the panel shows the answer as prose with its token and latency chips

#### Scenario: Long answer

- **WHEN** a display value is a 1,200-character answer
- **THEN** the panel shows all of it, with no "Show all" control

### Requirement: Scoring form

The system SHALL render an interactive scoring form based on the task's rubric definition. Each rubric field MUST be rendered as the appropriate input control:
- `rating`: A row of selectable score buttons from `min` to `max`, with the current selection highlighted. MUST display the field label and selected value.
- `boolean`: A toggle or radio group with "Yes" and "No" options
- `text`: A textarea input with optional placeholder
- `select`: A dropdown with the defined options

All rubric fields MUST be required. The form MUST NOT be submittable until all fields have values. The submit button MUST be labeled "Submit Review". A task with status `cancelled` MUST NOT show the form; the panel MUST say that the review was cancelled because its run was cancelled. Neither MUST a pending task of a step that the user has already reviewed; the panel MUST say that another person has to do this review.

When a submission is refused or fails, the panel MUST show the API's reason, and MUST keep the values so that they can be sent again.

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

#### Scenario: Second review of a step

- **WHEN** a reviewer who has completed one of a step's two tasks selects the other one
- **THEN** the panel shows the display data and "Waiting for Another Reviewer", with no scoring form and no "Submit Review" button

#### Scenario: Submission fails

- **WHEN** a reviewer submits a review and the API answers 503 with an error message
- **THEN** the panel shows that message, the form keeps its values, and "Submit Review" sends them again

### Requirement: Submitted reviews display

The system SHALL display previously submitted reviews below the scoring form for completed sibling tasks (tasks with the same runId and nodeId but different reviewerIndex). Each submitted review MUST show the reviewer's name or initials, their scores, and the submission timestamp. Submitted reviews MUST be read-only.

#### Scenario: View other reviewer's submission

- **WHEN** a task has 2 sibling tasks, one of which is completed by user "JD" with scores `{ accuracy: 5, tone: 4 }`
- **THEN** below the scoring form, a read-only section shows "JD" with their scores and timestamp

#### Scenario: All reviews complete

- **WHEN** all sibling tasks for a run/node are completed
- **THEN** the scoring form is replaced with a read-only view of all submitted reviews and the aggregated scores

### Requirement: Task completion feedback

The system SHALL show a success state after a review is submitted. The task's status in the sidebar MUST update to reflect the completion. If this was the last required review, the system MUST indicate that the pipeline run has resumed.

#### Scenario: Submit final review

- **WHEN** a reviewer submits the last required review for a human_review step (e.g., review 3 of 3)
- **THEN** a success message indicates "Pipeline run resumed" and the sidebar updates the task progress to "3/3 reviewed"

#### Scenario: Submit non-final review

- **WHEN** a reviewer submits review 1 of 3
- **THEN** a success message confirms the submission and the sidebar updates to "1/3 reviewed"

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
