# Proposal

## Why

The benchmarks in `docs/benchmarks.md` found one bottleneck. `POST /api/pipelines/:id/eval-runs` starts every item's workflow before it responds, three at a time, at about 29 ms per item locally. A 500-item eval run made the request wait 14.6 s, and the items finished almost as soon as it returned. The wait grows with the dataset. On Vercel each `start()` is a network call, so somewhere in the thousands of items the request would pass the function's 300 s limit. The items it had not started yet would then stay pending forever.

## What Changes

- The POST creates the eval run and its item runs as before, starts one **eval run starter** workflow, and returns 202. It no longer waits for the items.
- The starter starts the items in durable passes. Each pass is one Workflow step that takes the next 50 items still `pending` with no workflow, starts their workflows ten at a time, and records each workflow id. A pass that finds no items ends the loop, and the starter then saves the eval run's status and counters.
- **Failures:** an item whose workflow fails to start is failed, as before. If the starter itself cannot be started, every item is failed and the eval run fails, as when every item fails to start today.
- **Cancelled items:** an item cancelled before its pass is skipped, because it is no longer `pending`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `eval-run-api`: the trigger starts one starter workflow instead of every item's, and "Eval run starter" replaces "Eval run workflow start".

## Impact

- `app/api/pipelines/[id]/eval-runs/route.ts`, a new `lib/pipeline/walker/eval-run-starter.ts` (the starter workflow and its steps) with the database work in `lib/pipeline/eval-run-items.ts`, and the eval-run API tests.
- No schema change. Eval runs started before the change were already fully started by their request.
