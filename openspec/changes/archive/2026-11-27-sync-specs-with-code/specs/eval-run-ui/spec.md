## ADDED Requirements

### Requirement: Eval run detail live refresh
The eval run detail page SHALL re-fetch the eval run every 3 seconds and its metrics every 5 seconds until the eval run reaches a terminal status (`completed` or `failed`); after that it MUST stop polling.

#### Scenario: In-progress eval run updates
- **WHEN** a user watches an eval run while its items complete
- **THEN** progress and per-item statuses update within about 3 seconds and aggregate metrics within about 5 seconds

#### Scenario: Polling stops when finished
- **WHEN** the eval run status becomes `completed`
- **THEN** the page stops re-fetching the eval run and its metrics

## MODIFIED Requirements

### Requirement: Run against dataset action
The Runs page trigger menu MUST include a "Run against dataset…" item. Choosing it MUST open a "Run Against Dataset" dialog listing the compatible datasets (those whose schema keys exactly match the pipeline's triggerSchema keys), each with its name and item count. The user MUST select a dataset and click "Run" to trigger an eval run via `POST /api/pipelines/:id/eval-runs`. If the request fails, the system MUST show an error toast and keep the dialog open.

#### Scenario: Open dataset picker
- **WHEN** the user chooses "Run against dataset…" on a pipeline with triggerSchema `{ prompt: "", expected: "" }`
- **THEN** a dialog opens showing only datasets whose schema has keys `["prompt", "expected"]`

#### Scenario: No compatible datasets
- **WHEN** no datasets in the organization have a matching schema
- **THEN** the dialog shows a "No compatible datasets" empty state listing the expected keys and a "Create a dataset" link to `/datasets`

#### Scenario: Trigger eval run
- **WHEN** the user selects "Golden Set" (10 items) and clicks "Run"
- **THEN** the system triggers an eval run, closes the dialog, and navigates to the eval run detail page

### Requirement: Eval runs list on pipeline page
The Runs page MUST show ad-hoc runs and eval runs together in one table, newest first by creation date, with columns Type, Source, Status, Duration, and Created. Each eval run row MUST show a "Dataset" type badge, the dataset name with its item count, a status indicator with progress (completedItems/totalItems, plus the failed count when non-zero), and the creation date, and MUST link to the eval run detail page. Ad-hoc rows MUST show an "Ad-hoc" badge and link to the run viewer.

#### Scenario: View eval runs
- **WHEN** a user views the Runs page of a pipeline that has 2 eval runs and 3 ad-hoc runs
- **THEN** the table shows 5 rows ordered by creation date, the 2 eval run rows each showing dataset name, status, progress, and date

#### Scenario: Failed items shown
- **WHEN** an eval run has 8 completed and 2 failed items out of 10
- **THEN** its row shows "8/10" followed by "(2 failed)"

#### Scenario: No eval runs
- **WHEN** a pipeline has no eval runs
- **THEN** the table lists only ad-hoc runs, and when there are no ad-hoc runs either the page shows a "No runs yet" empty state

#### Scenario: Live refresh while runs are active
- **WHEN** any listed ad-hoc run or eval run has not reached a terminal status
- **THEN** the ad-hoc run list is re-fetched every 3 seconds and the eval run list every 5 seconds, each stopping once its listed items are all terminal
