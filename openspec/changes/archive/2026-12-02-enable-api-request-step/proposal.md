# Proposal

## Why

The API request step is built, but the palette shows it as "Coming soon", and it isn't safe to offer:

- **It requests any URL from pipevals' servers.** Anyone who can edit a pipeline could reach loopback, private-network or cloud-metadata addresses. That's a server-side request forgery (SSRF) hole.
- **Credentials sit in plain text** in the node config, copied into every run's snapshot.
- **No request limits:** no timeout, and no limit on response size or redirects.
- **Wrong retries:** Workflow retries a failed step up to 3 times, so a POST that failed with 400 is sent 4 times, and a 4xx that can never succeed is retried anyway.

The palette spec already lists API Request as available.

## What Changes

- **Destinations:**
  - HTTPS only. Plain HTTP is allowed only for `localhost` outside production.
  - The hostname is resolved, and a request to a loopback, private, link-local, carrier-grade NAT, multicast or cloud metadata address is refused.
  - The connection uses the checked address, so DNS rebinding can't change it.
  - Redirects are followed by hand, at most 5, and each target is checked the same way.
- **Limits:** a timeout (`timeoutMs`, default 30 s, at most 120 s) and a 1 MB limit on the response body.
- **Retries:**
  - Network errors, timeouts, 429 and 5xx are retried, honouring `Retry-After`.
  - Other 4xx responses and refused destinations fail at once.
  - POST, PUT, PATCH and DELETE requests carry an `Idempotency-Key` header with the Workflow step id, which stays the same across retries.
- **Non-2xx responses:** a `failOnErrorStatus` option, on by default. When it's off, 4xx and 5xx responses become output `{ status, body }` instead of failing.
- **Secrets:** URL, headers and body accept `{{secrets.NAME}}` (from the org secrets change). The editor offers the organization's secret names.
- **Palette:** API Request is offered.

## Capabilities

### New Capabilities

### Modified Capabilities
- `step-registry`: the API request step's destinations, limits, retries and secrets.
- `pipeline-builder-ui`: the API request config panel.

## Impact

- `lib/pipeline/steps/api-request.ts`, a new `lib/pipeline/net/safe-fetch.ts`, `ApiRequestFields` and the palette.
- This depends on the org secrets change.
- Existing configs keep working; a missing `timeoutMs` means 30 s. A config that targets plain HTTP or a private address will now fail, on purpose.
