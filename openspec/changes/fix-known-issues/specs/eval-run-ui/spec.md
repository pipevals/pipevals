## MODIFIED Requirements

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
