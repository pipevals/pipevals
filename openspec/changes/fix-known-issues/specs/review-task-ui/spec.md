## MODIFIED Requirements

### Requirement: Task queue sidebar

The system SHALL render a left sidebar on the tasks page listing all tasks for the pipeline. Each task item MUST show:
- The run reference (truncated run ID)
- The node label of the `human_review` step
- A truncated preview of the first display data value
- The review progress: "N/M reviewed" where N is completed tasks and M is total tasks for that step/run combination
- Avatars or initials of users who have already submitted reviews for sibling tasks

The sidebar MUST indicate the currently selected task with a left border accent. Tasks MUST be filterable by status (all, pending, completed). Clicking a task MUST select it and display its details in the main panel.

The sidebar MUST load tasks in pages of 200, newest first. When the pipeline has more tasks than are loaded, the sidebar MUST show a "Load more" button below the task list that fetches the next page and appends it. The button MUST be disabled while that page loads and MUST NOT be shown once every task is loaded. The status filter, pending count and review progress apply to the loaded tasks.

#### Scenario: View task queue with mixed statuses

- **WHEN** a pipeline has 4 tasks: 2 pending and 2 completed
- **THEN** the sidebar shows all 4, with completed tasks showing reviewer avatars and pending tasks showing "0/N reviewed"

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
