# guest-read-only-ui Specification

## Purpose
Make the interface read-only for guest members by disabling every control that would change data or start work.

## Requirements

### Requirement: Mutation buttons disabled for guests
All pages SHALL render mutation controls (create, edit, delete, submit buttons) as `disabled` when the active member's role is `"guest"`.

#### Scenario: Guest sees disabled "New Pipeline" button
- **WHEN** a guest visits `/pipelines`
- **THEN** the "New Pipeline" button is rendered as disabled

#### Scenario: Member sees enabled "New Pipeline" button
- **WHEN** a member visits `/pipelines`
- **THEN** the "New Pipeline" button is rendered as enabled and clickable

### Requirement: Pipeline editor disabled for guests
The pipeline editor page SHALL disable save, add node, and delete controls when the active member's role is `"guest"`.

#### Scenario: Guest views pipeline editor
- **WHEN** a guest visits `/pipelines/[id]`
- **THEN** the save button, node addition controls, and delete actions are disabled

### Requirement: Dataset mutation controls disabled for guests
The datasets list and detail pages SHALL disable create, edit, delete, and add-item controls when the active member's role is `"guest"`.

#### Scenario: Guest views datasets list
- **WHEN** a guest visits `/datasets`
- **THEN** the "New Dataset" button is disabled

#### Scenario: Guest views dataset detail
- **WHEN** a guest visits `/datasets/[id]`
- **THEN** edit name, add item, and delete item controls are disabled

### Requirement: Run and eval-run trigger controls disabled for guests
Pages with run or eval-run trigger buttons SHALL disable those controls when the active member's role is `"guest"`. On the Runs page this MUST cover the whole trigger split button: the "Trigger Run" button and the menu button that opens "Trigger Run", "Trigger with payload…" and "Run against dataset…". The run viewer's "Cancel" button and the eval run page's "Cancel eval run" button MUST also be disabled for guests.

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

### Requirement: Task submit disabled for guests
The task review page SHALL disable the submit/review button when the active member's role is `"guest"`.

#### Scenario: Guest views task detail
- **WHEN** a guest visits a task detail page
- **THEN** the submit/review button is disabled
