# Design

## Context

The UI lab built the four variants on shared fixtures in `lib/lab/fixtures.ts`. The chosen ones already sit in `components/lab/json/` (`shape-summary`, `json-tree`, `json-value`, `dot-path`) and `components/lab/metrics/` (`analyst-grid`, `analyst-grid-data`, `metric-shaping`, `viz-parts`), with tests. This change moves them into the app and wires them in.

## Decisions

### A shape matches only when the object has no other keys

`detectShape` recognises a step output only when its keys are exactly the ones the shape expects, such as `text`, `usage` and `latencyMs` for AI text. An object with an extra key falls back to the tree, so a summary never hides data. Errors are the exception: any key beyond `name`, `message` and `stack` shows as a detail row. The Raw toggle always shows the full tree.

### Dot-paths use the walker's syntax

A key's path is built the way the walker resolves it: dot notation for word characters and hyphens (`steps.judge.object.score`), `[n]` for array items, and `["…"]` for other keys. In the result panel:
- the output's root is the node's slug (`steps.judge`), or its id when the node has no slug
- the input's root is empty, because its keys are already `steps` and `trigger`
- the trigger's root is `trigger`

Display data in a review task has no source path, so it shows no path copy.

### Rank shading for the heatmap

Each heatmap cell is shaded by the run's rank within its metric, in four steps, so a darker cell always means better. That holds whether the metric should go up or down: latency, cost, token and error metrics count lower as better. Four steps, not five, because two of the five chart tokens are too close to tell apart. Better or worse is never told by colour alone: the eval-run table uses an icon shape and a word.

### Shift detection is shared

`findMetricShifts` finds one change point across all metrics, then reports each metric's level before and after it. Per-metric detection moved with single noisy runs. The histograms split at the shift, and the heatmap marks it.

### Eval-run points carry ISO dates

`EvalRunDataPoint.date` becomes the eval run's ISO `createdAt`. The view formats it, so two eval runs on the same day no longer collide, and runs sort by time.

### recharts 3.10.1, pinned

The histograms are the only recharts chart left. 3.11.x is under two weeks old, so the change pins 3.10.1, the latest 3.10 release, and takes shadcn's recharts 3 `chart` component. recharts 3 turns its accessibility layer on by default. The histograms keep it, so each one is a tab stop whose arrow keys move the tooltip between bars. Each chart gets a `title` for its accessible name, and the tooltip card is a polite live region so screen readers hear each bar.

### Keep the lab as a harness

`/lab` stays, still 404 on production, and shows the shipped components on the fixtures, including the empty and young-pipeline cases. It is where the next round of variants (the builder) will go.

## Risks

- **Step outputs that almost match a shape show as a tree.** That is safe, but some outputs may look plainer than expected. Adding a shape is one rule in `detectShape`.
- **Large pipelines.** The heatmap has one column per run in the API's 200-run window. At 1,440px that is about 4px per column; the "Show table" view lists every run.
