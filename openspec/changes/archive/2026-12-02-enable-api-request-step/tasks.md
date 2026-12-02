# Tasks

## 1. Safe requests

- [x] 1.1 Add `safeFetch` (scheme check, address blocklist, pinned connection, manual redirects, timeout, size limit); verified by unit tests with a stubbed resolver, including IPv4-mapped IPv6 and DNS answers that change
- [x] 1.2 Use it in the API request handler with the retry table, `Idempotency-Key`, `failOnErrorStatus` and secrets; verified by handler tests

## 2. Editor

- [x] 2.1 Update `ApiRequestFields` (headers rows, secret menu, timeout, switch, HTTPS warning) and offer API Request in the palette; verified by component tests and a run against a public test API in a browser

## 3. Verification

- [x] 3.1 `bun check`, `tsc --noEmit`, lint, tests and `next build` pass; `openspec validate enable-api-request-step --strict` passes
