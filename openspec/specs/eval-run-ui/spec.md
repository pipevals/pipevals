# eval-run-ui Specification

## Purpose
Let users start an eval run against a dataset, list a pipeline's eval runs, and inspect one eval run in detail.

## Requirements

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

The page MUST load ad-hoc runs and eval runs in pages of 200 each. When either list has more items than are loaded, the page MUST show a "Load more" button below the table that loads the next page and appends it. The button MUST be disabled while that page loads and MUST NOT be shown once both lists are fully loaded. The table MUST NOT show an entry older than the oldest loaded entry of a list that still has unloaded pages, so that entries loaded later are only ever appended below the ones shown, never inserted between them; "Load more" loads the list that holds the table back.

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
- **THEN** every loaded page of ad-hoc runs is re-fetched every 3 seconds and every loaded page of eval runs every 5 seconds, each stopping once its listed items are all terminal

#### Scenario: More runs than one page
- **WHEN** a pipeline has 250 ad-hoc runs and the user opens the Runs page
- **THEN** the table shows the 200 newest runs and a "Load more" button

#### Scenario: Load the next page
- **WHEN** the user clicks "Load more" with 200 of 250 ad-hoc runs shown
- **THEN** the button is disabled while the next page loads, the remaining 50 runs are appended below the first 200, and the button is no longer shown

#### Scenario: Older eval runs wait for newer ad-hoc runs
- **WHEN** a pipeline has 201 ad-hoc runs and 2 eval runs older than all of them
- **THEN** the table first shows the 200 newest ad-hoc runs without the eval runs, and after "Load more" it shows the 201st ad-hoc run followed by the 2 eval runs

#### Scenario: Every run fits on one page
- **WHEN** a pipeline has 200 ad-hoc runs or fewer and 200 eval runs or fewer
- **THEN** no "Load more" button is shown

### Requirement: Eval run detail page
The system SHALL render an eval run detail page at `/pipelines/[id]/eval-runs/[evalRunId]`. The page MUST show: the eval run status, dataset name, progress bar (completedItems/totalItems), aggregate metrics (mean of each captured metric across completed runs), and a table of per-item results. Each row in the per-item table MUST show the item's trigger payload (key fields), run status, and captured metrics.

#### Scenario: View completed eval run
- **WHEN** a user navigates to a completed eval run with 10 items and metric "relevance"
- **THEN** the page shows status "completed", aggregate relevance score, and 10 rows with per-item relevance scores

#### Scenario: View in-progress eval run
- **WHEN** a user views an eval run where 3 of 10 items are complete
- **THEN** the page shows a progress bar at 30%, aggregate metrics from the 3 completed items, and 10 rows (3 completed, 1 running, 6 pending)

#### Scenario: Drill down to individual run
- **WHEN** the user clicks on a per-item row
- **THEN** the user navigates to the existing run detail page for that pipeline run

### Requirement: Cancel an eval run from its page
The eval run detail page SHALL show a "Cancel eval run" button until the eval run reaches a terminal status. Clicking it MUST first ask for confirmation, saying how many items haven't finished. Only then SHALL it call `POST /api/pipelines/:id/eval-runs/:evalRunId/cancel`, with the button disabled and labelled "Cancelling…" until the request settles, and re-fetch the eval run. If the request fails, the page MUST show the server's error as a toast. The button MUST be disabled for guests.

#### Scenario: Cancel after confirming
- **WHEN** a member clicks "Cancel eval run" on an eval run with 3 of 10 items done, and confirms
- **THEN** the dialog has named 7 items, the cancel endpoint is called, and the button disappears once the eval run is re-fetched as `failed`

#### Scenario: Keep it running
- **WHEN** a member clicks "Cancel eval run" and then "Keep it running"
- **THEN** nothing is sent

#### Scenario: Finished eval run
- **WHEN** a user opens an eval run with status `completed` or `failed`
- **THEN** no "Cancel eval run" button is shown

### Requirement: Eval run detail live refresh
The eval run detail page SHALL re-fetch the eval run every 3 seconds and its metrics every 5 seconds until the eval run reaches a terminal status (`completed` or `failed`); after that it MUST stop polling.

#### Scenario: In-progress eval run updates
- **WHEN** a user watches an eval run while its items complete
- **THEN** progress and per-item statuses update within about 3 seconds and aggregate metrics within about 5 seconds

#### Scenario: Polling stops when finished
- **WHEN** the eval run status becomes `completed`
- **THEN** the page stops re-fetching the eval run and its metrics
