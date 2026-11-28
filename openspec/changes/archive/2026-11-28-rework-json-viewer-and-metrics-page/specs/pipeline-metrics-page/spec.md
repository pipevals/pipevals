## MODIFIED Requirements

### Requirement: Metrics page route
The system SHALL serve a page at `/pipelines/:id/metrics` that displays aggregate metric visualizations for the pipeline. The page MUST fetch `GET /api/pipelines/:id/runs/metrics?scope=all` (ad-hoc and eval-run runs), `GET /api/pipelines/:id/eval-runs`, and `GET /api/datasets`. Each eval run with finished item runs becomes one point that holds the mean of each numeric metric over its completed runs, its dataset name, and its ISO creation time. A user who is not signed in or cannot access the pipeline MUST be redirected away from the page.

#### Scenario: Navigate to metrics page
- **WHEN** an authenticated user navigates to `/pipelines/:id/metrics`
- **THEN** the page loads and displays the run figures, the run heatmap and the eval-run table populated with data from the metrics API

#### Scenario: Pipeline with no runs
- **WHEN** a user views the metrics page for a pipeline with no finished runs
- **THEN** the page displays a "No metrics yet" empty state

#### Scenario: No access
- **WHEN** a user opens the metrics page of a pipeline outside their active organization
- **THEN** they are redirected to `/pipelines`

## ADDED Requirements

### Requirement: Run figures
The page SHALL show a row of figures for the runs it loaded:
- "Runs": the number of terminal runs
- "Completed": the share of those runs that completed, with one decimal, and "N of M" below it
- "Failed": the number of failed runs, with the number of cancelled runs below it when there are any
- "Median duration" and "95th percentile": durations over completed runs, or "—" when there are none
- "Eval runs": the number of eval runs, with the number of datasets below it

#### Scenario: Figures with data
- **WHEN** a pipeline has 44 completed and 4 failed runs, and 6 eval runs on 2 datasets
- **THEN** the figures show "48" runs, "91.7%" completed with "44 of 48", "4" failed, and "6" eval runs with "2 datasets"

### Requirement: Metric direction
The page SHALL treat a metric whose name says latency, duration (`…Ms`, `…_ms`), cost, tokens, errors, loss or failures as better when lower, and every other metric as better when higher. Metric names MUST be shown as words, such as "Judge score" for `judgeScore` and "Latency" for `latencyMs`.

#### Scenario: Latency is better when lower
- **WHEN** the page compares two `latencyMs` values
- **THEN** it counts the lower one as better and labels the metric "Latency"

### Requirement: Run heatmap
The page SHALL show an "Every run, every metric" heatmap: one column per run, oldest first, and one row per metric that has a numeric value. A status row above the metrics MUST mark failed runs with a cross and eval-run items with a ring. Each cell MUST be shaded by the run's rank within its metric in four steps from worse to better, following the metric's direction. A run with no value MUST show an empty cell. When a shift in level is detected, the heatmap MUST mark it.

#### Scenario: Latency shading
- **WHEN** two runs have `latencyMs` values of 900 and 2400
- **THEN** the 900ms run's cell is shaded darker, as the better value

#### Scenario: Failed run
- **WHEN** a run failed before capturing metrics
- **THEN** its status cell shows a cross and its metric cells are empty

### Requirement: Heatmap readout and table
The heatmap MUST be reachable with the keyboard, arrow keys MUST move between cells, and the hovered or focused cell's run, time and value MUST be shown in a readout under the grid. A "Show table" control MUST list every run with its status, time and metric values.

#### Scenario: Keyboard readout
- **WHEN** a user focuses the heatmap and presses the right arrow key
- **THEN** focus moves to the next run and the readout shows that run's id, time and value

### Requirement: Metric distributions
The page SHALL show a histogram per numeric metric of how many runs fall in each value range. When a shift in level is detected across metrics, each histogram MUST stack the runs before the shift and the runs after it in two distinct fills, with a legend. Otherwise it MUST show the median and the run count.

#### Scenario: Quality improved on a date
- **WHEN** accuracy runs moved from around 0.64 to around 0.78 on Nov 14
- **THEN** the accuracy histogram shows the earlier runs in the "Before the shift" fill at lower values and the later runs in the "After the shift" fill at higher values, labelled "Shift on Nov 14"

### Requirement: Step durations
The page SHALL show a "Step durations" table with a row per step label across completed steps: the median duration, a whisker to the 95th percentile, both values, and the step's share of the summed average step times.

#### Scenario: Two slow steps
- **WHEN** runs spend a median of 1.81s in "Generate" and 1.05s in "Judge"
- **THEN** the table lists "Generate" first with its median and 95th percentile, and both shares add up to about 100% with "Capture metrics"

### Requirement: Eval runs table
The page SHALL show an "Eval runs" table, newest first, with each eval run's dataset, date and the mean of each metric. Each value MUST show its change against the previous eval run on the same dataset, with an icon and a word for better or worse that follows the metric's direction. A dataset's first eval run MUST be marked "first". With no eval runs, the table MUST be replaced by a sentence explaining how eval runs appear.

#### Scenario: Same-dataset comparison
- **WHEN** "Support Tickets" eval runs on Nov 19 and Nov 27 have accuracy 0.74 and 0.79, and a "General Knowledge Prompts" eval run on Nov 23 sits between them
- **THEN** the Nov 27 row shows accuracy 0.79 with a change of +0.05, marked better, against the Nov 19 run

#### Scenario: Latency went up
- **WHEN** an eval run's mean latency is 260ms higher than the previous one on its dataset
- **THEN** the change shows "+260 ms" marked worse

## REMOVED Requirements

### Requirement: Stat cards
**Reason**: "Pass Rate" was the completion rate, and "Avg <metric>" averaged runs from before and after a change, so both misled.
**Migration**: The run figures show completion, failures, median and 95th-percentile durations, and eval-run counts.

### Requirement: Metric trends chart
**Reason**: All metrics shared one y-axis, so metrics between 0 and 1 drew as a flat line under latency.
**Migration**: The run heatmap shades each metric on its own scale, and the histograms show each metric's spread.

### Requirement: X-axis toggle
**Reason**: Removed with the metric trends chart.
**Migration**: The heatmap orders runs by time, and its readout gives each run's time.

### Requirement: Eval run trend views
**Reason**: The sparkline deltas compared eval runs on different datasets and coloured a latency increase as better.
**Migration**: The eval runs table compares each eval run with the previous one on the same dataset, following each metric's direction.
