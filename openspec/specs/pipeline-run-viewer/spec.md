# pipeline-run-viewer Specification

## Purpose
Show a single run on the pipeline canvas with live per-node status, inspectable step results and a run summary.

## Requirements

### Requirement: Run viewer canvas
The system SHALL render the pipeline graph on an xyflow canvas in read-only mode when viewing a run. The graph MUST be loaded from the run's graph_snapshot (not from the live pipeline definition) so it shows the exact graph that was executed. Nodes MUST be positioned according to the snapshot's stored positions. The canvas MUST NOT allow editing (no dragging nodes, no creating/deleting edges). The canvas component MUST be dynamically imported with SSR disabled to avoid including ReactFlow in the initial page bundle.

#### Scenario: Open run viewer
- **WHEN** a user navigates to a specific pipeline run
- **THEN** a loading skeleton is shown while the canvas component loads, then the canvas renders the graph from the run's snapshot with all editing interactions disabled

#### Scenario: Viewer shows executed graph after pipeline edit
- **WHEN** a user views a run that was triggered before the pipeline was edited
- **THEN** the canvas shows the graph as it was at trigger time, not the current pipeline state

### Requirement: Node status badges

The system SHALL display a status badge on each node reflecting its execution state in the current run. Statuses MUST include: pending (not yet reached), running (currently executing), completed (success), failed (error), skipped (on inactive conditional branch), and awaiting_review (waiting for human reviewers). The badge MUST update as new step_results are fetched.

The `awaiting_review` badge MUST use a distinct visual treatment (amber/orange color) to differentiate it from running (blue) and other statuses.

#### Scenario: Node completes

- **WHEN** a step_result for a node transitions to `completed`
- **THEN** the node's badge updates to show a completed indicator

#### Scenario: Node fails

- **WHEN** a step_result for a node transitions to `failed`
- **THEN** the node's badge updates to show a failed indicator with error styling

#### Scenario: Node on inactive branch

- **WHEN** a conditional branch is not taken
- **THEN** nodes on that branch display no badge or a dimmed/skipped indicator

#### Scenario: Node awaiting review

- **WHEN** a step_result for a `human_review` node transitions to `awaiting_review`
- **THEN** the node's badge shows an amber/orange indicator with "Awaiting review" text

### Requirement: Node result inspection
The system SHALL allow users to click a node in the run viewer to see its execution details. The detail panel MUST show the node's resolved input, output, error (if any), duration, and timestamps. The input, output, error and the run's trigger payload MUST be rendered with the JSON viewer. Each section MUST keep a button that copies its whole value as JSON.

#### Scenario: Inspect completed node
- **WHEN** a user clicks a completed node in the run viewer
- **THEN** a panel shows the node's input, output, and duration, with known output shapes such as AI text shown as summaries

#### Scenario: Inspect failed node
- **WHEN** a user clicks a failed node
- **THEN** a panel shows the node's input, the error's name and message with its stack trace folded, and the timestamp of failure

### Requirement: Result panel dot-paths
The result panel's JSON viewer MUST copy dot-paths that resolve in a step config: output keys rooted at `steps.<slug>` (the node id when the node has no slug), input keys from the input's own root, and trigger payload keys rooted at `trigger`.

#### Scenario: Copy an output path
- **WHEN** a user copies the `score` key in the output of a node with slug `judge`
- **THEN** the clipboard holds `steps.judge.object.score`

### Requirement: Live progress polling

The system SHALL poll the run status API while the run is not in a terminal status. The polling interval MUST be 5 seconds while the run is `awaiting_review` and 2 seconds otherwise (`pending`, `running`). Polling MUST stop when the run reaches a terminal status (`completed`, `failed`, or `cancelled`).

#### Scenario: Live update during run

- **WHEN** a run is in progress and a step completes between polls
- **THEN** the next poll fetches updated step_results and the canvas reflects the new status

#### Scenario: Stop polling on completion

- **WHEN** the run transitions to `completed`
- **THEN** polling stops and the final state is displayed

#### Scenario: Stop polling on cancellation

- **WHEN** the run transitions to `cancelled`
- **THEN** polling stops and the run is shown as cancelled

#### Scenario: Slower polling during awaiting review

- **WHEN** the run status is `awaiting_review`
- **THEN** the polling interval increases to 5 seconds since human reviews may take hours

### Requirement: Edge highlighting
The system SHALL highlight active edges in the run viewer to show the data flow path that was taken. Edges on active branches MUST be visually distinct from edges on inactive branches. Edges between completed nodes MUST show as "traversed."

#### Scenario: Active path highlighting
- **WHEN** a run completes with a conditional branch where only the "true" path was taken
- **THEN** edges on the "true" path are highlighted as traversed, edges on the "false" path are dimmed

### Requirement: Run summary

The system SHALL display a summary panel for the run showing overall status, total duration, number of steps completed/failed/skipped/awaiting_review, and captured metrics. Metrics MUST be extracted from metric_capture step results. The run viewer page MUST include a sub-navigation component shared across all pipeline views (Editor, Metrics, Runs, Tasks) to allow users to switch between pipeline pages.

When a run is in `awaiting_review` status, the summary MUST indicate which `human_review` step is blocking and show a link to the tasks page for that pipeline.

#### Scenario: View run summary

- **WHEN** a user views a completed run that captured metrics "accuracy" (0.85) and "latency" (1200ms)
- **THEN** the summary panel shows status: completed, total duration, 7/7 steps completed, and the two metrics with their values

#### Scenario: Sub-navigation visible on run viewer

- **WHEN** a user is on a pipeline run viewer page
- **THEN** a sub-navigation with links to Editor, Metrics, Runs, and Tasks is visible, with Runs shown as the active section

#### Scenario: Run awaiting review summary

- **WHEN** a user views a run in `awaiting_review` status with the "quality_check" human_review step pending
- **THEN** the summary shows status: awaiting review, indicates "Waiting on: quality_check", and provides a link to the pipeline's tasks page

### Requirement: Cancel run from the run viewer

The run summary bar SHALL show a "Cancel" button while the run is `pending`, `running` or `awaiting_review`, and MUST NOT show it for `completed`, `failed`, or `cancelled` runs. Clicking it MUST call `POST /api/pipelines/:id/runs/:runId/cancel`, disable the button, and label it "Cancelling…" until the request settles. If the request fails, the viewer MUST show the server's error as a toast. A `cancelled` run MUST show a "Cancelled" status pill.

#### Scenario: Cancel a running run

- **WHEN** a user viewing a `running` run clicks "Cancel"
- **THEN** the cancel endpoint is called, the button reads "Cancelling…" while the request is in flight, and once the run is cancelled the status pill shows "Cancelled", the Cancel button disappears, and polling stops

#### Scenario: Cancel a run awaiting review

- **WHEN** a user views a run in `awaiting_review` status
- **THEN** the summary shows the "Cancel" button next to the awaiting-review status, and clicking it cancels the run like a running one

#### Scenario: The run can't be cancelled

- **WHEN** a user clicks "Cancel" and the server returns 409
- **THEN** a toast shows the server's error message

#### Scenario: Finished run has no Cancel button

- **WHEN** a user views a `completed` run
- **THEN** no Cancel button is shown
