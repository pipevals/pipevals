# Tasks

## 1. Release

- [x] 1.1 Publish `@pipevals/workflow-walker@0.1.0` from `pipevals/workflow-walker`; verified by `npm view @pipevals/workflow-walker version` returning `0.1.0`

## 2. Pipevals

- [x] 2.1 Replace `"workspace:*"` with `"^0.1.0"`, remove the root `workspaces` field, `packages/workflow-walker/` and the `[install] linker` setting; verified by `bun install --frozen-lockfile` and `node_modules/@pipevals/workflow-walker` containing `dist/`
- [x] 2.2 Make the `check` script type-check only the app; verified by `bun check` passing
- [x] 2.3 Verify the app against the published package; `bun test` and `next build` pass

## Workflow follow-up

- Archive with `openspec archive consume-published-walker` once the tasks are done.
