## MODIFIED Requirements

### Requirement: Run and eval-run trigger controls disabled for guests
Pages with run or eval-run trigger buttons SHALL disable those controls when the active member's role is `"guest"`. On the Runs page this MUST cover the whole trigger split button: the "Trigger Run" button and the menu button that opens "Trigger Run", "Trigger with payload…" and "Run against dataset…". The run viewer's "Cancel" button MUST also be disabled for guests.

#### Scenario: Guest views pipeline with run trigger
- **WHEN** a guest views a pipeline page that has a "Run" or "Eval Run" trigger button
- **THEN** those trigger buttons are disabled

#### Scenario: Guest views the Runs page
- **WHEN** a guest visits `/pipelines/[id]/runs`
- **THEN** the "Trigger Run" button and the "More trigger options" menu button are disabled, so "Trigger with payload…" and "Run against dataset…" cannot be chosen

#### Scenario: Member views the Runs page
- **WHEN** a member visits `/pipelines/[id]/runs`
- **THEN** the "Trigger Run" button and the "More trigger options" menu button are enabled

#### Scenario: Guest views a cancellable run
- **WHEN** a guest opens the run viewer for a run that can be cancelled
- **THEN** the "Cancel" button is shown but disabled
