# auth-hardening Specification

## Purpose
Harden the Better Auth setup with a list of open routes, rate limiting, secret length validation, organization plugin limits and tree-shaken plugin imports, keep the values of a failed query, such as a session token, out of the log, and keep nothing about a sign-in for longer than it is of use.

## Requirements

### Requirement: Only the routes that the app uses are open
Better Auth and its plugins mount their routes whether or not the app calls them. The handler at `/api/auth` SHALL answer only on the routes that the app's pages call, and where GitHub and the library send people: `/sign-in/social`, `/callback/github`, `/error`, `/sign-out`, `/api-key/list`, `/api-key/create` and `/api-key/delete`. Outside production it SHALL also answer on `/sign-in/email`. Every other path MUST get 404, and the library MUST NOT see the request.

#### Scenario: A page calls the library
- **WHEN** a page uses a call of the auth client
- **THEN** the call's route is on the list

#### Scenario: Another route of the library
- **WHEN** anyone, signed in or not, requests a route that isn't on the list, such as `/api/auth/update-user`
- **THEN** the system returns 404

#### Scenario: A path that isn't spelled as in the list
- **WHEN** a request's path names an open route with an escaped letter, a second slash or a slash at its end
- **THEN** the system returns 404

#### Scenario: The server's own calls
- **WHEN** the server calls the library itself, through `auth.api`
- **THEN** the list does not apply

### Requirement: Auth rate limiting
The system SHALL enforce rate limiting on all Better Auth endpoints. The rate limiter MUST allow a maximum of 10 requests per 60-second window per IP address. The rate limiter MUST use in-memory storage.

#### Scenario: Requests within limit
- **WHEN** a client sends 10 sign-in requests within 60 seconds
- **THEN** all 10 requests are processed normally

#### Scenario: Requests exceed limit
- **WHEN** a client sends an 11th sign-in request within the same 60-second window
- **THEN** the system returns 429 Too Many Requests

### Requirement: Secret length validation
The system SHALL validate at module load time that the `BETTER_AUTH_SECRET` environment variable is set and at least 32 characters long. If validation fails, the system MUST throw an error that prevents the application from starting.

#### Scenario: Valid secret
- **WHEN** the application starts with a `BETTER_AUTH_SECRET` of 32 or more characters
- **THEN** the auth module initializes successfully

#### Scenario: Missing secret
- **WHEN** the application starts without `BETTER_AUTH_SECRET` set
- **THEN** the auth module throws an error and the application does not start

#### Scenario: Short secret
- **WHEN** the application starts with a `BETTER_AUTH_SECRET` shorter than 32 characters
- **THEN** the auth module throws an error and the application does not start

### Requirement: Organization plugin limits
The system SHALL configure the Better Auth organization plugin with explicit limits: a maximum of 5 organizations per user and 100 members per organization. The default organization `demo` SHALL have no limit, because everybody who signs in on an allowed host joins it.

#### Scenario: Organization limit enforced
- **WHEN** a user who already has 5 organizations attempts to create a 6th
- **THEN** the system rejects the request

#### Scenario: Membership limit enforced
- **WHEN** an organization other than `demo` with 100 members attempts to add a 101st
- **THEN** the system rejects the request

#### Scenario: Room for everybody in the demo
- **WHEN** a user registers on an allowed host and the `demo` org has 100 members or more
- **THEN** the user becomes its `guest`

### Requirement: Plugin tree-shaking imports
The system SHALL import Better Auth plugins from their dedicated sub-paths (e.g., `better-auth/plugins/organization`) rather than the barrel export (`better-auth/plugins`).

#### Scenario: Production bundle excludes unused plugin code
- **WHEN** the application is built for production
- **THEN** only the code for configured plugins is included in the server bundle

### Requirement: A failed query's values stay out of the log
When a query fails, the server's log SHALL name the statement with its placeholders, and Postgres's code, constraint and sentence. It SHALL hold neither the values that the statement was sent with nor the row that Postgres repeats when it refuses one. Next.js and Better Auth log an error without asking the app, so the error itself MUST leave the values out.

#### Scenario: The database is away while a visitor is signed in
- **WHEN** a signed-in visitor opens a page and the database cannot be reached
- **THEN** the log names the session lookup and why it failed, but not the session token

#### Scenario: Postgres refuses a secret's row
- **WHEN** a constraint refuses a row that holds an encrypted secret
- **THEN** the log names the code and the statement, and none of the row's values

### Requirement: No key of a sign-in service is kept
GitHub hands over a key at each sign-in that acts in the person's name until a year has passed without use. The app uses it for the sign-in alone. So an `account` row SHALL NOT hold an access token, a refresh token, an ID token or their dates, neither after a first sign-in nor after a later one.

#### Scenario: A first sign-in with GitHub
- **WHEN** a person signs in with GitHub for the first time
- **THEN** they are signed in, and their `account` row holds none of the keys

#### Scenario: A later sign-in
- **WHEN** a person signs in again whose `account` row holds a key from before
- **THEN** the same person is signed in, and the row holds none of the keys

### Requirement: Nightly clean-up
Every night the schedule `housekeeping` in `vercel.json` SHALL delete the sign-ins that ended more than 30 days ago, each with its IP address and browser, and SHALL empty the keys of sign-in services that `account` rows still hold. A sign-in that is still valid MUST stay, and so MUST every account. A night that fails MUST be logged and tried again after ten minutes, at most four times.

#### Scenario: A sign-in that ended long ago
- **WHEN** the clean-up runs and a sign-in ended 31 days ago, another one 29 days ago, and a third is still valid
- **THEN** the first one is deleted, and the other two stay

#### Scenario: An account with a key from before
- **WHEN** the clean-up runs and an `account` row holds a key
- **THEN** the key and its date are empty, and the rest of the row stays as it was

#### Scenario: The database is away at night
- **WHEN** the clean-up fails
- **THEN** the log says so, and the queue delivers the message again after ten minutes, until the fifth delivery has failed
