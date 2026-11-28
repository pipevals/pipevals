# Proposal

## Why

The sandbox step is built, but the palette shows it as "Coming soon", and it isn't ready:

- **The editor and the handler disagree.** The editor's placeholder says `module.exports = async (input) => …`, but the handler pastes your code in as the *body* of a function. Code written to the placeholder returns nothing.
- **Output parsing is fragile.** The result is read from the last line of stdout, so any `console.log` or `print` breaks it. Python code is indented line by line, which breaks multi-line strings.
- **It retries code errors.** Workflow retries a failed step up to 3 times, so a bug in your code starts 4 billable sandboxes. `SandboxTimeoutError` is declared but never thrown.
- **Isolation is incomplete.** Sandboxes get the default network access, and code has no safe way to receive credentials.
- **Cost is unbounded.** Each run of the step starts a Vercel Sandbox, so a 1,000-item eval run starts 1,000 of them.

## What Changes

- **A clear contract:**
  - Node code exports `export default async function (input) { … }`. Python code defines `def main(input)`, sync or async.
  - Fixed wrappers read `input.json`, call your function and write `result.json`. The step reads that file, so stdout is free for logs.
  - The output is the returned object, or `{ value }` for anything else.
- **Isolation:**
  - Network is `deny-all` by default, with an optional `allowDomains` list.
  - `env` passes environment variables whose values can use `{{secrets.NAME}}` (from the org secrets change).
- **Time:** `timeout`, in milliseconds (default 30 s, at most 5 minutes), bounds your code with an abort signal. Overrunning it stops the sandbox and fails with `SandboxTimeoutError`, without retrying.
- **Retries:**
  - Errors in your code and timeouts fail at once, with the last 4 KB of stderr and stdout.
  - Failures to create or reach a sandbox are retried.
- **Availability:** the step only runs when the deployment sets `SANDBOX_STEPS=enabled`. Otherwise it fails with a message saying sandbox steps are disabled, and the palette shows it as unavailable.
- **Editor:** a runtime-specific code template, timeout, allowed domains and environment variables with a secret menu.

## Capabilities

### New Capabilities

### Modified Capabilities
- `step-registry`: the sandbox step's contract, isolation, time limit, retries and availability.
- `pipeline-builder-ui`: the sandbox config panel and its palette state.

## Impact

- `lib/pipeline/sandbox-runner.ts` (the step's logic, which `steps/sandbox.ts` calls from its `"use step"` body), `SandboxFields`, the palette, and a new `SANDBOX_STEPS` environment variable.
- This depends on the org secrets change, for `env`.
- The editor never offered this step, so stored sandbox configs are unlikely. One written in the old function-body style fails with a message asking for a default export.
- Running locally needs Vercel credentials (`vercel env pull` provides `VERCEL_OIDC_TOKEN`); on Vercel they come from the deployment automatically.
