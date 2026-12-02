## MODIFIED Requirements

### Requirement: Settings layout with sidebar navigation
The system SHALL provide a settings layout at `/settings` with a sidebar listing available settings pages. The sidebar MUST include links to "API Keys" and "Secrets". Navigating to `/settings` MUST redirect to `/settings/api-keys`.

#### Scenario: Navigate to settings
- **WHEN** a user navigates to `/settings`
- **THEN** the system redirects to `/settings/api-keys`

#### Scenario: Settings sidebar is visible
- **WHEN** a user is on any `/settings/*` page
- **THEN** a sidebar with navigation links is visible, with "API Keys" highlighted as active

#### Scenario: Unauthenticated user
- **WHEN** an unauthenticated user navigates to `/settings/api-keys`
- **THEN** the system redirects to `/sign-in`

#### Scenario: Secrets link
- **WHEN** a user is on `/settings/secrets`
- **THEN** the sidebar shows "Secrets" highlighted as active
