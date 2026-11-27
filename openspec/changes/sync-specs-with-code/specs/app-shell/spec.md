## ADDED Requirements

### Requirement: Client data fetching
The root layout SHALL wrap the app in an SWR provider with a global fetcher and `revalidateOnFocus: false`, so client components fetch data with SWR keyed by API URL. The fetcher MUST return the parsed JSON body for a successful response. For a non-2xx response it MUST throw an `Error` whose message is the body's `error` field, or `Request failed: <status>` when the body has none.

#### Scenario: Successful fetch
- **WHEN** a client component requests `/api/pipelines/abc/runs` through SWR and the API responds 200
- **THEN** the component receives the parsed response body

#### Scenario: API error message surfaced
- **WHEN** the API responds 404 with `{ "error": "Pipeline not found" }`
- **THEN** SWR reports an error whose message is "Pipeline not found"

#### Scenario: Error without message
- **WHEN** the API responds 500 with a body that has no `error` field
- **THEN** SWR reports an error whose message is "Request failed: 500"

#### Scenario: No refetch on focus
- **WHEN** a user switches back to the browser tab
- **THEN** data is not re-fetched just because the window regained focus

## MODIFIED Requirements

### Requirement: App header
The system SHALL render a persistent `AppHeader` component at the top of all authenticated pages. The header MUST display the Pipevals logo mark (no wordmark) linking to `/`, navigation links to Pipelines (`/pipelines`), Datasets (`/datasets`), and Settings (`/settings`), and a user profile dropdown. A nav link MUST appear active when the current path starts with its href. The `AppHeader` component MUST be a client component.

#### Scenario: Header visible on all pages
- **WHEN** a user navigates to any authenticated page (pipelines list, pipeline builder, run history)
- **THEN** the app header is rendered at the top with the logo, the Pipelines, Datasets, and Settings links, and the user avatar

#### Scenario: Active nav link
- **WHEN** the user is on `/pipelines/abc/runs`
- **THEN** the Pipelines link shows as active and the Datasets and Settings links do not

#### Scenario: User dropdown
- **WHEN** a user clicks their avatar in the header
- **THEN** a dropdown menu opens showing the user's name, their organization role when known, their email, a theme toggle, and a sign-out action
