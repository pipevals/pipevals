# Design

## safeFetch

`safeFetch(url, init, { timeoutMs, maxBytes, maxRedirects })` makes every request:

1. Parse the URL. Allow `https:` everywhere and `http:` only for `localhost` when `NODE_ENV` isn't production. Reject credentials in the URL (`user:pass@`).
2. Resolve the hostname with `dns.lookup(host, { all: true })`. Reject the request if **any** address falls in these ranges:
   - `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.168/16` and `224/4`
   - `::`, `::1`, `fc00::/7`, `fe80::/10` and `ff00::/8`
   - IPv4-mapped IPv6 forms of all of the above

   This covers `169.254.169.254` and `fd00:ec2::254`.
3. Connect with an undici `Agent` whose `connect.lookup` returns only the checked addresses. A DNS answer that changes between the check and the connection can't redirect the request.
4. Set `redirect: "manual"`. On a 3xx, check the `Location` target with steps 1–3, up to `maxRedirects` (5).
5. Stream the body, and abort once more than `maxBytes` (1 MB) arrive. Abort the whole request after `timeoutMs`.

## Retries and idempotency

| Outcome | Error | Retried |
| --- | --- | --- |
| Network error, timeout, 5xx | `RetryableError` | yes, up to Workflow's 3 retries |
| 429 | `RetryableError` with `retryAfter` from `Retry-After` | yes |
| other 4xx, refused destination, body too large, unknown secret | `FatalError` | no |

`Idempotency-Key: <stepId>` uses `getStepMetadata().stepId`, which Workflow keeps stable across a step's retries. An API that supports the header won't apply a retried POST twice. Workflow documents this pattern under step idempotency.

With `failOnErrorStatus: false`, any final status becomes output and nothing is thrown, except for 429 and 5xx, which are retried first.

## Open questions

- **An allowlist.** Organizations could restrict which domains their pipelines may call, on top of the blocklist. Not needed to ship; it fits a later settings change.
- **Plain HTTP in production.** This design refuses it. Some internal APIs only speak HTTP, but allowing it would also allow cleartext credentials. Recommendation: keep refusing it.
