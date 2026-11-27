## ADDED Requirements

### Requirement: Cancel run from the run viewer

The run summary bar SHALL show a "Cancel" button while the run is `pending` or `running`, and MUST NOT show it for `completed`, `failed`, or `cancelled` runs. Clicking it MUST call `POST /api/pipelines/:id/runs/:runId/cancel`, disable the button, and label it "Cancelling…" until the request settles. A `cancelled` run MUST show a "Cancelled" status pill.

#### Scenario: Cancel a running run

- **WHEN** a user viewing a `running` run clicks "Cancel"
- **THEN** the cancel endpoint is called, the button reads "Cancelling…" while the request is in flight, and once the run is cancelled the status pill shows "Cancelled", the Cancel button disappears, and polling stops

#### Scenario: Finished run has no Cancel button

- **WHEN** a user views a `completed` run
- **THEN** no Cancel button is shown

## MODIFIED Requirements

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
