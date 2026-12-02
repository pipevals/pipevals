## MODIFIED Requirements

### Requirement: API request step

The system SHALL provide an `api_request` step type that makes an HTTP request. Config MUST include url, method, headers (optional), body template (optional), `timeoutMs` (optional, default 30000, at most 120000) and `failOnErrorStatus` (optional, default true). The body template MUST support dot-path expressions referencing upstream outputs. The handler MUST return the response body, parsed as JSON when possible, along with the HTTP status code.

#### Scenario: Successful API call

- **WHEN** an api_request step is configured with `POST https://api.example.com/check` and body `{ "text": "steps.nodeA.response" }`
- **THEN** the handler resolves the dot-path, sends the request, and returns `{ "status": 200, "body": { ... } }`

#### Scenario: API call failure

- **WHEN** an api_request step with `failOnErrorStatus` on receives a 404 response
- **THEN** the handler fails once, without retrying, with an error that includes the status code and response body

#### Scenario: Error status as output

- **WHEN** an api_request step with `failOnErrorStatus` off receives a 404 response
- **THEN** the handler returns `{ "status": 404, "body": { ... } }`

## ADDED Requirements

### Requirement: API request destinations

The API request step SHALL only connect to public addresses over HTTPS. Plain HTTP MUST be allowed only for `localhost` outside production. A hostname that resolves to any loopback, private, link-local, carrier-grade NAT, multicast or metadata address MUST be refused without retrying, and the connection MUST use the address that was checked. Each redirect target, at most 5, MUST be checked the same way.

#### Scenario: Metadata address
- **WHEN** the URL is `http://169.254.169.254/latest/meta-data`
- **THEN** the step fails without sending a request, naming the refused address

#### Scenario: Redirect to a private address
- **WHEN** a public URL answers with a redirect to `https://10.0.0.5/admin`
- **THEN** the step fails without following the redirect

### Requirement: API request limits and retries

The API request step SHALL abort after `timeoutMs` and when the response body exceeds 1 MB. Network errors, timeouts, 429 and 5xx responses MUST be retried, honouring `Retry-After`. Other failures MUST fail without retrying. Requests other than GET MUST carry an `Idempotency-Key` header equal to the Workflow step id.

#### Scenario: Rate limited
- **WHEN** the API answers 429 with `Retry-After: 10`
- **THEN** the step is retried after about 10 seconds

#### Scenario: Retried POST
- **WHEN** a POST times out and is retried
- **THEN** both attempts carry the same `Idempotency-Key`

### Requirement: API request secrets

The API request step SHALL resolve `{{secrets.NAME}}` references in its URL, headers and body template, as described in "Secret references", and redact resolved values from its output and errors.

#### Scenario: Bearer token
- **WHEN** a header is `Authorization: Bearer {{secrets.SEARCH_KEY}}`
- **THEN** the request carries the secret's value and the saved step output never contains it
