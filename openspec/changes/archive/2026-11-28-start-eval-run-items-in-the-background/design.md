# Design

## Context

Workflow 5 can start runs from a step. The cookbook's advice for large fan-out is to start them in chunks of 10 to 50, and to keep each run's event log well under a few thousand events.

## Decisions

### Passes claim their own items

A pass reads the next items itself instead of getting a list of ids from the workflow. The items are the eval run's runs that are still `pending` and have no `workflowRunId`, oldest first. The workflow's event log then holds only counts, so a 5,000-item eval run takes about 100 passes of a few events each. A retried pass skips the items an earlier attempt already started.

### Ten starts in flight, fifty per pass

A pass starts its items ten at a time. That is about the database pool size, because each start is followed by an update. Fifty items per pass keeps one pass short, so a retry repeats little work.

### Duplicate starts stay possible in one narrow window

If a pass dies after `start()` returns but before it records the workflow id, its retry starts that item again. The request had the same window before this change. `start({ experimental_hook })` could close it, but it is experimental and creates a start hook next to the human review hooks. The persistence adapter's writes are upserts and status updates, so a duplicate run overwrites the same rows.

## Risks

- **Items now start after the POST returns.** A client that read the eval run right away used to see every item started; now it can see items still `pending` while the eval run is `running`. The status derivation already treats a started eval run with queued items as `running`.
