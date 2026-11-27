# trigger-run-payload-ui Specification

## Purpose
Let users supply a JSON payload when triggering a run from the UI, while keeping a one-click trigger.

## Requirements

### Requirement: Trigger with payload dialog

The Runs page trigger menu SHALL include a "Trigger with payload…" item that opens a dialog with a JSON textarea. The submit button MUST be disabled while the content is not valid JSON. On submit, the system MUST merge the parsed payload with `{ "source": "ui" }` and send it as the body of `POST /api/pipelines/:id/runs`. After success the dialog MUST close and the run list MUST refresh; on failure the dialog MUST stay open and show the error inline.

#### Scenario: Open dialog

- **WHEN** the user chooses "Trigger with payload…" for a pipeline with an empty trigger schema and no previously submitted payload
- **THEN** a dialog opens with a JSON textarea pre-filled with `{}`

#### Scenario: Submit valid payload

- **WHEN** the user enters valid JSON (e.g., `{ "prompt": "hello" }`) and clicks "Trigger"
- **THEN** the system calls the API with body `{ "prompt": "hello", "source": "ui" }`, closes the dialog, and refreshes the run list

#### Scenario: Submit empty object

- **WHEN** the pipeline's trigger schema has no fields, the user leaves the textarea as `{}`, and clicks "Trigger"
- **THEN** the system calls the API with body `{ "source": "ui" }` and the run is created successfully

#### Scenario: Server rejects payload

- **WHEN** the API responds 400 because the payload does not match the trigger schema
- **THEN** the dialog stays open and shows the API's error message

#### Scenario: Invalid JSON disables submit

- **WHEN** the user enters text that is not valid JSON (e.g., `{ bad json }`)
- **THEN** the submit button is disabled and an inline error message is shown

#### Scenario: Invalid JSON error message

- **WHEN** the textarea contains invalid JSON
- **THEN** an inline error message such as "Invalid JSON" is displayed below the textarea

#### Scenario: Cancel dialog

- **WHEN** the user clicks "Cancel" or presses Escape
- **THEN** the dialog closes without triggering a run

### Requirement: Preserve fast-trigger button

The Runs page SHALL show a primary "Trigger Run" button, with the trigger menu attached as a split button. When the pipeline's trigger schema has no fields, clicking "Trigger Run" MUST immediately fire a run with `{ "source": "ui" }` as the request body, with no dialog. When the trigger schema has fields, clicking it MUST open the "Trigger with payload" dialog instead. The trigger menu MUST also contain a "Trigger Run" item with the same behaviour.

#### Scenario: Fast trigger still works

- **WHEN** the pipeline's trigger schema has no fields and the user clicks "Trigger Run"
- **THEN** the run is triggered immediately with body `{ "source": "ui" }`, without opening any dialog

#### Scenario: Schema with fields opens the dialog

- **WHEN** the pipeline's trigger schema is `{ "prompt": "" }` and the user clicks "Trigger Run"
- **THEN** the "Trigger with payload" dialog opens instead of triggering immediately

#### Scenario: Busy state

- **WHEN** a trigger request is in flight
- **THEN** the "Trigger Run" button reads "Triggering…" and the button and menu toggle are disabled

### Requirement: Payload dialog pre-fill

The payload textarea SHALL be pre-filled with the last payload successfully triggered from the dialog for this pipeline in this browser. When there is none, it MUST be pre-filled with the pipeline's trigger schema object if the schema has fields, and with `{}` otherwise.

#### Scenario: Pre-filled from trigger schema

- **WHEN** the pipeline's trigger schema is `{ "prompt": "" }` and no payload was previously submitted
- **THEN** the textarea is pre-filled with `{ "prompt": "" }`

#### Scenario: Last payload remembered

- **WHEN** the user previously triggered `{ "prompt": "hello" }` from the dialog for this pipeline and opens it again in the same browser
- **THEN** the textarea is pre-filled with `{ "prompt": "hello" }`
