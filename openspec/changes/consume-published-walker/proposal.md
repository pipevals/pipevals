# Proposal

## Why

The walker is generic infrastructure that other projects can reuse, so it now lives in its own repository, [pipevals/workflow-walker](https://github.com/pipevals/workflow-walker), with its history, a compiled build and CI. Pipevals should consume the published package instead of a second, diverging copy in `packages/workflow-walker`.

## What Changes

- Pipevals depends on `@pipevals/workflow-walker` from npm (`^0.1.0`) instead of the `workspace:*` package.
- `packages/workflow-walker`, the root `workspaces` field and the `linker = "hoisted"` setting that the workspace needed are removed. The walker's own tests move with it to its repository.
- The `check` script only type-checks the app.
- The package publishes compiled ESM from `dist/` (with `.js` import specifiers, declarations and source maps), so it loads in plain Node.js as well as in bundlers. `workflow` is an optional peer dependency, compatible with `^4 || ^5`.
- **BREAKING** for development: walker changes are now made in its repository, released, and upgraded here.

## Capabilities

### New Capabilities

### Modified Capabilities
- `walker-package`: The build output and peer dependency requirements change, workspace consumption is removed, and consumption of the published package is added.

## Impact

- `package.json`, `bun.lock`, `bunfig.toml`, and removal of `packages/workflow-walker/`.
- No change to pipevals' adapters, step registry or behaviour: the published 0.1.0 has the same source as the workspace copy at the time of the move. Before the switch, `bun check`, all 513 app tests and `next build` passed against the packed tarball.
