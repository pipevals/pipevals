# walker-package Specification

## Purpose
Package the durable DAG walker as `@pipevals/workflow-walker`, with a `createWalker` factory, its entry points, peer dependencies and build output.

## Requirements

### Requirement: Package exports and entry points

The package SHALL export the following from a single main entry point:
- `createWalker` factory function
- All core types: `WalkerNode`, `WalkerEdge`, `PipelineGraph`, `GraphSnapshot`, `StepInput`, `StepOutput`, `StepHandler`, `WalkerConfig`
- All adapter interfaces: `PersistenceAdapter`, `StepRegistry`, `HookAdapter`
- Pure graph utilities: `loadGraph`, `topologicalSort`, `BranchResolver`, `resolveInputs`
- Dot-path utilities: `resolveDotPath`, `resolveTemplate`, `DotPathError`

The package SHALL NOT export step handler implementations. Consumers bring their own handlers via the `StepRegistry` type.

#### Scenario: Consumer imports core and types

- **WHEN** a consumer imports `{ createWalker, type StepHandler, type PersistenceAdapter, type WalkerConfig }` from the main entry point
- **THEN** all types and the factory are available with no additional sub-path imports needed

#### Scenario: Consumer uses graph utilities standalone

- **WHEN** a consumer imports `{ loadGraph, topologicalSort }` from the main entry point
- **THEN** they can load and sort a graph without using the full walker factory

### Requirement: createWalker factory function

The package SHALL export a `createWalker` function that accepts a configuration object with `persistence` (required), `steps` (required), and `hooks` (optional) properties, and returns an async orchestration function. The factory SHALL derive the set of branching step types from the registry entries that set `branches: true`.

The returned function SHALL NOT carry the `"use workflow"` directive. The consumer SHALL wrap the returned function in their own exported function with `"use workflow"` in their source tree. This is required because the Vercel Workflow SWC plugin only transforms `"use workflow"` on statically exported functions — it cannot set `workflowId` on dynamically returned functions.

The package SHALL NOT contain any `"use step"` directive. Durable step boundaries are the consumer's responsibility: the consumer marks its persistence adapter methods and step handlers with `"use step"`, while `HookAdapter.executeSuspendable` runs at the workflow level.

#### Scenario: Create walker with minimal config

- **WHEN** `createWalker({ persistence: myAdapter, steps: myRegistry })` is called
- **THEN** it returns a function `(runId: string) => Promise<Record<string, Record<string, unknown>>>` that the consumer wraps with `"use workflow"`

#### Scenario: Consumer wraps with "use workflow"

- **WHEN** the consumer defines `export async function run(id: string) { "use workflow"; return orchestrate(id); }` using the returned function
- **THEN** `start(run, [id])` works because the SWC plugin sets `workflowId` on the consumer's exported function

#### Scenario: Step boundaries come from the consumer

- **WHEN** a consumer's adapter methods and handlers carry `"use step"`
- **THEN** each adapter call and each handler call runs as its own workflow step, and the package itself declares no steps

#### Scenario: Create walker with hook adapter

- **WHEN** `createWalker({ persistence, steps, hooks: myHookAdapter })` is called
- **THEN** the returned orchestration function delegates suspendable nodes to `hooks.executeSuspendable()` instead of the normal step execution path

#### Scenario: Walker without hook adapter skips suspension

- **WHEN** `createWalker` is called without a `hooks` property
- **THEN** all nodes are executed through the normal step registry path; no suspension occurs

### Requirement: Package peer dependencies

The package SHALL declare `workflow` as an optional peer dependency compatible with `^4 || ^5`; the package itself does not import it. The package SHALL declare `lodash.get` as a direct dependency. The package SHALL NOT depend on `drizzle-orm`, `postgres`, `better-auth`, `ai`, `@vercel/sandbox`, or any pipevals-specific or handler-specific package.

#### Scenario: Consumer installs package

- **WHEN** a consumer installs the package in a project that has `workflow` 4 or 5 installed
- **THEN** no peer dependency warnings are raised

### Requirement: Package build output

The package SHALL publish compiled output: the `main`, `types`, and `exports["."]` fields MUST point at `./dist/index.js` and `./dist/index.d.ts`. The `build` script SHALL emit ESM JavaScript with declaration files and source maps to `dist/` from a build configuration that excludes tests. Relative imports in the source MUST carry `.js` extensions so the output loads in plain Node.js. The published files SHALL include `dist/`, the source without tests, the README and the license.

#### Scenario: Consumer in a Next.js project

- **WHEN** a Next.js app with `withWorkflow()` in its config imports the package
- **THEN** the app's build uses the package's compiled `dist/` output together with the app's own `"use workflow"` and `"use step"` functions

#### Scenario: Plain Node.js import

- **WHEN** a Node.js ESM program imports the package without a bundler
- **THEN** every export loads

#### Scenario: Build script

- **WHEN** `bun run build` is run in the package repository
- **THEN** `tsc` writes ESM output, `.d.ts` declaration files, and source maps to `dist/`, without the tests

### Requirement: Published package consumption

Pipevals SHALL depend on `@pipevals/workflow-walker` as a published npm package. The package's source, tests and releases SHALL live in the `pipevals/workflow-walker` repository, and pipevals SHALL NOT keep a copy of the package.

#### Scenario: Install uses the published package

- **WHEN** `bun install` runs at the pipevals repository root
- **THEN** `@pipevals/workflow-walker` is installed from the npm registry at the version range in `package.json`

#### Scenario: Walker change

- **WHEN** the walker needs a change
- **THEN** it is made, tested and released in `pipevals/workflow-walker`, and pipevals upgrades its dependency to the new version
