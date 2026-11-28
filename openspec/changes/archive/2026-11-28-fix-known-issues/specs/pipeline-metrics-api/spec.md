## MODIFIED Requirements

### Requirement: Metrics aggregation endpoint
The system SHALL expose `GET /api/pipelines/:id/runs/metrics` returning metric values and step durations for a pipeline's terminal runs (`completed`, `failed`, `cancelled`); pending, running, and awaiting-review runs MUST be excluded. The endpoint MUST require authentication and access to the pipeline's organization. By default only ad-hoc runs (no `evalRunId`) are included. `?scope=all` MUST include ad-hoc and eval-run runs; `?evalRunId=<id>` MUST include only that eval run's runs. The endpoint MUST accept the shared `limit`/`offset` parameters and MUST respond `{ runs: [...] }` without `totalCount`. The window MUST hold the latest matching runs: `offset` counts back from the newest run (ordered by `createdAt`, then id), and `limit` caps how many runs are returned.

#### Scenario: Fetch metrics for pipeline with completed runs
- **WHEN** an authenticated user requests `GET /api/pipelines/:id/runs/metrics` for a pipeline with 4 completed and 1 failed ad-hoc runs
- **THEN** the response status is 200 and the body contains a `runs` array with 5 entries

#### Scenario: More runs than the limit
- **WHEN** a pipeline has 250 terminal ad-hoc runs and a user requests the endpoint without `limit` or `offset`
- **THEN** the `runs` array holds the 200 most recently created runs, not the 200 oldest

#### Scenario: Offset counts from the newest run
- **WHEN** a pipeline has terminal ad-hoc runs created on days 1 to 5 and a user requests `?limit=2&offset=1`
- **THEN** the `runs` array holds the runs from days 3 and 4

#### Scenario: Default scope excludes eval runs
- **WHEN** a pipeline has 2 finished ad-hoc runs and an eval run with 10 finished runs, and the user requests the endpoint without `scope` or `evalRunId`
- **THEN** the `runs` array has the 2 ad-hoc entries only

#### Scenario: Scope all
- **WHEN** the same user requests `GET /api/pipelines/:id/runs/metrics?scope=all`
- **THEN** the `runs` array has all 12 entries

#### Scenario: Fetch metrics scoped to eval run
- **WHEN** an authenticated user requests `GET /api/pipelines/:id/runs/metrics?evalRunId=eval-123`
- **THEN** the response only includes terminal runs belonging to eval run `eval-123`

#### Scenario: Fetch metrics for pipeline with no completed runs
- **WHEN** a pipeline's only ad-hoc runs are one `running` and one `awaiting_review` run
- **THEN** the response status is 200 and the body contains an empty `runs` array

#### Scenario: Unauthenticated request
- **WHEN** an unauthenticated user requests the endpoint
- **THEN** the response status is 401

#### Scenario: Pipeline not found or unauthorized
- **WHEN** a user requests metrics for a pipeline they don't have access to
- **THEN** the response status is 404

### Requirement: Ordering
The endpoint MUST return the runs of its window ordered by `createdAt` ascending (oldest first) so that chart data is in chronological order. Selecting the window (latest runs first) MUST NOT change this response order.

#### Scenario: Chronological ordering
- **WHEN** a pipeline has runs created at T1, T3, T2
- **THEN** the response returns them in order T1, T2, T3

#### Scenario: Window of the latest runs is still oldest first
- **WHEN** a pipeline has runs created on days 1 to 5 and a user requests `?limit=3`
- **THEN** the response returns the runs from days 3, 4 and 5, in that order
