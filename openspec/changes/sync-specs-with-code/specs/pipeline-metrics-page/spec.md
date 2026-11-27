## ADDED Requirements

### Requirement: Eval run trend views
When the pipeline has at least two eval runs with finished item runs, the page SHALL show sparkline cards and an "Eval Run Trends" line chart above the metric trends chart. Each eval run becomes one data point holding the mean of each numeric metric over its completed runs, ordered by eval run creation date. Both views MUST show at most the first 5 metric names in alphabetical order.

#### Scenario: Two or more eval runs
- **WHEN** a pipeline has 3 eval runs with completed runs capturing "relevance"
- **THEN** the page shows a "relevance" sparkline card with the latest eval run's mean, its change from the previous eval run, and the count "3 eval runs", plus an "Eval Run Trends" chart with one point per eval run labelled by date

#### Scenario: Fewer than two eval runs
- **WHEN** a pipeline has only ad-hoc runs or a single eval run
- **THEN** neither the sparkline cards nor the "Eval Run Trends" chart is shown

## MODIFIED Requirements

### Requirement: Metrics page route
The system SHALL serve a page at `/pipelines/:id/metrics` that displays aggregate metric visualizations for the pipeline. The page MUST fetch `GET /api/pipelines/:id/runs/metrics?scope=all` (ad-hoc and eval-run runs), `GET /api/pipelines/:id/eval-runs`, and `GET /api/datasets`. A user who is not signed in or cannot access the pipeline MUST be redirected away from the page.

#### Scenario: Navigate to metrics page
- **WHEN** an authenticated user navigates to `/pipelines/:id/metrics`
- **THEN** the page loads and displays chart components populated with data from the metrics API

#### Scenario: Pipeline with no runs
- **WHEN** a user views the metrics page for a pipeline with no finished runs
- **THEN** the page displays a "No metrics yet" empty state

#### Scenario: No access
- **WHEN** a user opens the metrics page of a pipeline outside their active organization
- **THEN** they are redirected to `/pipelines`

### Requirement: Stat cards
The page SHALL display a row of four stat cards: "Total Runs" (number of terminal runs: completed, failed, and cancelled), "Pass Rate" (completed runs as a percentage of those runs, one decimal), "Avg <metric>" (mean of the alphabetically first metric that has numeric values, shown as an integer or with 4 decimals), and "Avg Duration" (mean run duration). Each stat card MUST show a label and a formatted value, or "—" when no value exists.

#### Scenario: Stat cards with data
- **WHEN** a pipeline has 47 completed runs and 4 failed runs, an average "score" of 7.25, and an average duration of 4.8s
- **THEN** the stat cards show "51" (Total Runs), "92.2%" (Pass Rate), "7.2500" (Avg score), and "4.8s" (Avg Duration)

#### Scenario: No numeric metric
- **WHEN** no run has captured a numeric metric
- **THEN** the metric card is labelled "Avg Metric" and shows "—"

### Requirement: Metric trends chart
The page SHALL display a "Metric Trends" line chart of numeric metric values across runs whenever at least one metric has a numeric value. Each distinct numeric metric MUST be rendered as a separate series with its own color and legend entry. The chart MUST include a tooltip showing values on hover.

#### Scenario: Multiple metrics plotted
- **WHEN** a pipeline has runs with metrics "relevance" and "coherence"
- **THEN** the line chart displays two series, each with a distinct color and legend entry

#### Scenario: Non-numeric metric values skipped
- **WHEN** a metric value is a string or null for a given run
- **THEN** that data point is omitted and the line connects the surrounding points

#### Scenario: No numeric metrics
- **WHEN** runs exist but none captured a numeric metric
- **THEN** the metric trends chart is not shown

### Requirement: X-axis toggle
The metric trends chart MUST support toggling the x-axis between "By run" and "By time". The toggle MUST be a `ToggleGroup` control above the chart, and the default MUST be "By run". "By run" plots one point per run against its 1-based index. "By time" plots ad-hoc runs individually and collapses each eval run into a single point at its earliest run time, holding the mean of its completed runs.

#### Scenario: Toggle to time-based axis
- **WHEN** a user selects "By time" on the toggle
- **THEN** the x-axis shows timestamps, ad-hoc runs appear as individual points, and each eval run appears as one averaged point labelled "Eval (N items)" in the tooltip

#### Scenario: Toggle to run-based axis
- **WHEN** a user selects "By run" on the toggle
- **THEN** the x-axis updates to show sequential run indices with equal spacing

## REMOVED Requirements

### Requirement: Score distribution chart
**Reason**: The histogram was deleted from the metrics page on 2026-03-19 and is no longer rendered.
**Migration**: None. Per-run metric values are visible in the Metric Trends chart; eval-run means appear in the eval run trend views.

### Requirement: Step duration chart
**Reason**: The per-step average duration chart was deleted from the metrics page on 2026-03-19 and is no longer rendered.
**Migration**: None. Per-step durations remain available in `steps` of the metrics API response and in the run viewer's step details.

### Requirement: Recent runs table
**Reason**: The recent runs table was deleted from the metrics page on 2026-03-19 and is no longer rendered.
**Migration**: Use the Runs page at `/pipelines/:id/runs`, reachable from the pipeline sub-navigation.
