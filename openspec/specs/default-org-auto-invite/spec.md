# default-org-auto-invite Specification

## Purpose
Add newly registered users on allowed hosts to the default organization with a minimal guest role, without ever blocking registration.

## Requirements

### Requirement: Auto-add new users to default organization on allowed hosts with guest role
When the `BETTER_AUTH_URL` hostname is in the hardcoded allowed hosts list, the system SHALL automatically add every newly registered user as a `guest` of the organization with `slug: "demo"` immediately after user creation.

#### Scenario: New user registers on allowed host
- **WHEN** `BETTER_AUTH_URL` resolves to an allowed hostname (e.g. `localhost`) and a new user completes registration (via any provider)
- **THEN** a row SHALL be inserted into the `member` table with `organizationId` matching the `demo` org, `userId` matching the new user, and `role = "guest"`

#### Scenario: New user registers on disallowed host
- **WHEN** `BETTER_AUTH_URL` resolves to a hostname not in the allowed list and a new user completes registration
- **THEN** no automatic membership row SHALL be created

### Requirement: Allowed hosts are hardcoded
The set of hostnames that enable auto-invite SHALL be defined as a constant in the codebase (not configurable via environment variable). Changing the allowed hosts SHALL require a code change.

#### Scenario: Attempt to enable auto-invite via env var alone
- **WHEN** no code change is made to the allowed hosts list but `BETTER_AUTH_URL` is set to any value
- **THEN** auto-invite SHALL only activate if the hostname matches the hardcoded allowlist

### Requirement: Auto-membership uses databaseHooks
The auto-membership logic SHALL be implemented as a Better Auth `databaseHooks.user.create.after` hook so it fires for all authentication providers (GitHub OAuth, future email/password, etc.).

#### Scenario: User registers via GitHub OAuth
- **WHEN** a user signs up through GitHub OAuth on an allowed host
- **THEN** the `databaseHooks.user.create.after` hook SHALL fire and create the membership

### Requirement: Auto-membership is idempotent
The hook SHALL handle the case where the user is already a member of the default organization (e.g., due to a race condition or retry) without throwing an error.

#### Scenario: Hook fires but membership already exists
- **WHEN** the hook attempts to insert a member row that already exists (same `userId` + `organizationId`)
- **THEN** the insert SHALL be skipped or use conflict resolution, and no error SHALL be thrown

### Requirement: Hook does not block registration on failure
If the default organization does not exist in the database (e.g., seed was not run), the hook SHALL log a warning and allow registration to proceed without error.

#### Scenario: Default organization missing from database
- **WHEN** the app is running on an allowed host but no organization with `slug = "demo"` exists and a user registers
- **THEN** the hook SHALL log a warning and the user SHALL be created successfully without a membership row

### Requirement: A later visit makes up for a failed invitation
When a signed-in user who is a member of no organization opens a page on an allowed host, the system SHALL try to add them to the default organization as after a registration. A user who belongs to another organization SHALL get no second membership, and a banned user none at all. Removing a user from the default organization does not keep them out, because their next visit invites them again; a ban does.

#### Scenario: Invitation failed at registration
- **WHEN** a user whose invitation failed opens `/pipelines`
- **THEN** they SHALL become a `guest` of the `demo` org and the page SHALL render

#### Scenario: Invitation fails again
- **WHEN** the invitation fails at that visit too
- **THEN** the user SHALL be redirected to `/sign-in`, and the next visit SHALL try again

### Requirement: Product updates only for those who ask
On allowed hosts, the sign-in page SHALL offer product updates with a checkbox. It MUST be empty when the page opens, so that only a tick by the person is a yes. Every sign-in SHALL store what the box shows, which also lets a person take back an earlier yes.

#### Scenario: Sign-in without a tick
- **WHEN** a person signs in and leaves the box as it is
- **THEN** their `receive_updates` is false afterwards, also when it was true before

#### Scenario: Sign-in with a tick
- **WHEN** a person ticks the box and signs in
- **THEN** their `receive_updates` is true afterwards

### Requirement: Custom guest role with minimal permissions
The organization plugin SHALL define a `guest` role using Better Auth's static access control (`ac`) system. The library's own roles `owner`, `admin` and `member` MUST keep their rights beside it. The `guest` role SHALL have no permission on the `organization`, `member` and `invitation` resources. What a guest sees of an organization SHALL come from the app's own pages and API.

#### Scenario: Guest user attempts any privileged org API call
- **WHEN** the server calls one of Better Auth's organization calls that require member or invitation permissions (e.g. `inviteMember`, `updateMemberRole`, `removeMember`) with the session of a user with `role = "guest"`
- **THEN** the API SHALL reject the call due to insufficient permissions

#### Scenario: Owner removes a member
- **WHEN** the server calls Better Auth's `removeMember` with the session of an organization's `owner` or `admin`
- **THEN** the member SHALL be removed

#### Scenario: Guest user asks who else is in the organization
- **WHEN** a user with `role = "guest"` requests any route under `/api/auth`
- **THEN** the answer names no other member, neither by name nor by mail address
