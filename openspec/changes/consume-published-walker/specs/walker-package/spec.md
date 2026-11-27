## MODIFIED Requirements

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

### Requirement: Package peer dependencies

The package SHALL declare `workflow` as an optional peer dependency compatible with `^4 || ^5`; the package itself does not import it. The package SHALL declare `lodash.get` as a direct dependency. The package SHALL NOT depend on `drizzle-orm`, `postgres`, `better-auth`, `ai`, `@vercel/sandbox`, or any pipevals-specific or handler-specific package.

#### Scenario: Consumer installs package

- **WHEN** a consumer installs the package in a project that has `workflow` 4 or 5 installed
- **THEN** no peer dependency warnings are raised

## ADDED Requirements

### Requirement: Published package consumption

Pipevals SHALL depend on `@pipevals/workflow-walker` as a published npm package. The package's source, tests and releases SHALL live in the `pipevals/workflow-walker` repository, and pipevals SHALL NOT keep a copy of the package.

#### Scenario: Install uses the published package

- **WHEN** `bun install` runs at the pipevals repository root
- **THEN** `@pipevals/workflow-walker` is installed from the npm registry at the version range in `package.json`

#### Scenario: Walker change

- **WHEN** the walker needs a change
- **THEN** it is made, tested and released in `pipevals/workflow-walker`, and pipevals upgrades its dependency to the new version

## REMOVED Requirements

### Requirement: Workspace package consumption

**Reason**: The package moved to its own repository and is published to npm.

**Migration**: Depend on `@pipevals/workflow-walker` from npm and make walker changes in `pipevals/workflow-walker`.
