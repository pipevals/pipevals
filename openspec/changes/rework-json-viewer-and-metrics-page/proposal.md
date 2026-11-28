# Proposal

## Why

Two screens read poorly, and the UI lab (`/lab`) compared four designs for each on the same fixture data.

- **JSON viewer.** The run viewer's result panel and the review task show step data as raw `JSON.stringify` text at 11px. Long lines are cut off, an AI answer shows as one escaped string, and an error shows as a red block of escaped JSON.
- **Metrics page.** Every metric shares one y-axis, so latency (around 2,000) flattens scores between 0 and 1 into a line at 0. Tooltips are invisible: their style wraps the OKLCH theme tokens in `hsl()`. Y-axis labels are clipped. The sparkline deltas compare eval runs on different datasets and colour a latency increase green. "Pass Rate" is the completion rate, and "Avg accuracy" averages runs from before and after a change.

The user picked variant D for both: the shape-aware JSON viewer and the analyst grid.

## What Changes

- **JSON viewer.** A new viewer recognises the outputs pipevals' steps produce and shows each as UI:
  - AI text as prose, with token and latency chips
  - structured AI output as fields
  - HTTP responses with their status
  - captured metrics as a table
  - human reviews per reviewer
  - condition branches
  - errors with their name, message and folded stack
- Anything else, and the Raw toggle, shows a collapsible tree whose keys copy their dot-path. The result panel (trigger, input, error, output) and the review task's display data use it.
- **Metrics page.** The analyst grid replaces the stat cards, sparkline cards and both line charts. It has:
  - a row of run figures
  - a heatmap of every run against every metric, shaded by rank within the metric
  - per-metric histograms split at a detected shift
  - a step-duration table
  - an eval-run table that compares each eval run with the previous one on the same dataset
- The page passes ISO eval-run dates to the view instead of preformatted "Nov 5" labels.
- Upgrade `recharts` from 2.15 to 3.10 together with shadcn's `chart` component; the histograms are its only remaining user.
- Remove the variants that weren't picked, and the `@ui-sdk/*` beta that only the ui-sdk tree variant used. The `/lab` route stays as a fixture harness that shows the shipped components.

## Capabilities

### New Capabilities
- `json-viewer`: shape detection, the summaries for each shape, the tree, and dot-path copying.

### Modified Capabilities
- `pipeline-run-viewer`: node result inspection uses the JSON viewer.
- `review-task-ui`: the display data panel uses the JSON viewer.
- `pipeline-metrics-page`: the analyst grid replaces the stat cards, trend charts, x-axis toggle and eval-run trend views.

## Impact

- New `components/json-viewer/`, and `components/pipeline/metrics/` for the grid and its data shaping, both moved from `components/lab/`.
- `components/pipeline/result-panel.tsx`, `task-display-data.tsx` and `metrics-dashboard.tsx`. `components/pipeline/charts/` is removed.
- `package.json` and `bun.lock`: `recharts` 3.10.1; `@ui-sdk/core` and `@ui-sdk/react` removed. `components/ui/chart.tsx` follows shadcn's recharts 3 version.
- No API or database change.
