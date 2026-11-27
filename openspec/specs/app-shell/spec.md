# app-shell Specification

## Purpose
Define the shared application chrome: the app header, theme switching, and the shadcn/ui component library the interface is built on.

## Requirements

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

### Requirement: Theme switching
The system SHALL support light and dark themes. Theme state MUST be managed via `next-themes` using the `ThemeProvider` component. The `ThemeProvider` MUST wrap the root layout. The default theme MUST be `system`. The theme toggle MUST be accessible from the user dropdown in the app header.

#### Scenario: System theme on first load
- **WHEN** a user visits the app for the first time with no saved theme preference
- **THEN** the app renders in the user's OS-preferred color scheme

#### Scenario: Manual theme override
- **WHEN** a user selects "Light" or "Dark" from the theme toggle
- **THEN** the theme switches immediately and the preference is persisted across page reloads

#### Scenario: No flash on load
- **WHEN** a user has a saved dark theme preference and reloads the page
- **THEN** the page does not flash white before applying the dark theme (next-themes handles this via suppressHydrationWarning)

### Requirement: shadcn/ui component library
The system SHALL use shadcn/ui as the base component library, built on Radix UI primitives with Tailwind CSS. All interactive UI primitives (dialogs, dropdowns, tables, breadcrumbs) MUST be sourced from the shadcn registry and placed under `components/ui/`. Custom application components MAY compose these primitives but MUST NOT re-implement them from scratch.

#### Scenario: Delete confirmation dialog
- **WHEN** a user clicks "Delete" on a pipeline
- **THEN** an `AlertDialog` from `components/ui/alert-dialog.tsx` opens asking for confirmation before the delete is executed

#### Scenario: Navigation breadcrumbs
- **WHEN** a user is on the run history page or the pipeline builder
- **THEN** a `Breadcrumb` component from `components/ui/breadcrumb.tsx` renders the current location in the hierarchy (e.g. Pipelines > Pipeline Name > Runs)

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
