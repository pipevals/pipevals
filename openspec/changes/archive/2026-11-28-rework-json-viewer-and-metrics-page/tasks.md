# Tasks

## 1. JSON viewer

- [x] 1.1 Move the shape-aware viewer, the tree, the value parts and the dot-path helpers from `components/lab/json/` to `components/json-viewer/` with their tests; verified by `bun run test`
- [x] 1.2 Render the result panel's trigger payload, input, error and output with the viewer, with output paths rooted at the node's slug; verified by a result panel test that copies `steps.<slug>.…`
- [x] 1.3 Render the review task's display data with the viewer; verified by a display data test for a string, an AI output and a plain object

## 2. Metrics page

- [x] 2.1 Move the analyst grid and its data shaping from `components/lab/metrics/` to `components/pipeline/metrics/` with their tests, dropping helpers only the other variants used; verified by `bun run test`
- [x] 2.2 Pass ISO eval-run dates and the numeric metric names to the view, and render the analyst grid in `MetricsDashboardView`; remove the stat cards and `components/pipeline/charts/`; verified by `metrics-dashboard-view.test.tsx`
- [x] 2.3 Upgrade `recharts` to 3.10.1 and `components/ui/chart.tsx` to shadcn's recharts 3 version; the histograms keep recharts' accessibility layer, with a title and a live-region tooltip; verified by `bun check`, the histogram tests and the page in a browser

## 3. Lab

- [x] 3.1 Remove the variants that weren't picked and `@ui-sdk/*`; the lab pages show the shipped components on the fixtures; verified by `bun check` and `/lab` in a browser

## 4. Verification

- [x] 4.1 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate rework-json-viewer-and-metrics-page --strict` passes
- [x] 4.2 Screenshot the run viewer, the review task and the metrics page before and after on the same seeded data; the real data showed tiny step shares rounding to "0.0%", now shown as "<0.1%"

## Workflow follow-up

- Archive with `openspec archive rework-json-viewer-and-metrics-page` once the tasks are done.
