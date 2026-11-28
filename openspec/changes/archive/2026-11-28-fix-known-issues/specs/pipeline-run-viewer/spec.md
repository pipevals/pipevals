## MODIFIED Requirements

### Requirement: Cancel run from the run viewer

The run summary bar SHALL show a "Cancel" button while the run is `pending`, `running` or `awaiting_review`, and MUST NOT show it for `completed`, `failed`, or `cancelled` runs. Clicking it MUST call `POST /api/pipelines/:id/runs/:runId/cancel`, disable the button, and label it "Cancelling…" until the request settles. A `cancelled` run MUST show a "Cancelled" status pill.

#### Scenario: Cancel a running run

- **WHEN** a user viewing a `running` run clicks "Cancel"
- **THEN** the cancel endpoint is called, the button reads "Cancelling…" while the request is in flight, and once the run is cancelled the status pill shows "Cancelled", the Cancel button disappears, and polling stops

#### Scenario: Cancel a run awaiting review

- **WHEN** a user views a run in `awaiting_review` status
- **THEN** the summary shows the "Cancel" button next to the awaiting-review status, and clicking it cancels the run like a running one

#### Scenario: Finished run has no Cancel button

- **WHEN** a user views a `completed` run
- **THEN** no Cancel button is shown
