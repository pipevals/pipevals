## MODIFIED Requirements

### Requirement: Dataset list page
The system SHALL render a dataset list page at `/datasets`. The page MUST display all datasets in the user's organization as a list with each row showing the dataset name, description (truncated), item count, and creation date. The page MUST include a "New Dataset" button that opens a creation dialog. The page MUST support client-side search filtering by dataset name.

The page MUST load datasets in pages of 200, newest first. When the organization has more datasets than are loaded, the page MUST show a "Load more" button below the list that fetches the next page and appends it. The button MUST be disabled while that page loads and MUST NOT be shown once every dataset is loaded. Search filtering applies to the loaded datasets.

#### Scenario: View dataset list
- **WHEN** an authenticated user navigates to `/datasets` and has 3 datasets
- **THEN** the page shows 3 rows with name, item count, and creation date for each

#### Scenario: Empty state
- **WHEN** the user has no datasets
- **THEN** the page shows an empty state with a prompt to create their first dataset

#### Scenario: Search filtering
- **WHEN** the user types "golden" in the search field and has datasets "Golden Set" and "Edge Cases"
- **THEN** only "Golden Set" is shown

#### Scenario: More datasets than one page
- **WHEN** the organization has 250 datasets and the user opens `/datasets`
- **THEN** the page shows the 200 newest datasets and a "Load more" button

#### Scenario: Load the next page
- **WHEN** the user clicks "Load more" with 200 of 250 datasets shown
- **THEN** the button is disabled while the next page loads, the remaining 50 datasets are appended below the first 200, and the button is no longer shown

#### Scenario: Every dataset fits on one page
- **WHEN** the organization has 200 datasets or fewer
- **THEN** no "Load more" button is shown
