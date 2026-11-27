## MODIFIED Requirements

### Requirement: Step handler interface

Every step handler SHALL have the signature `(config, input: StepInput) => Promise<StepOutput>`, compatible with the `StepHandler` type of the `@pipevals/workflow-walker` package. Pipevals handlers MAY declare a typed config (for example `AiSdkConfig`) and are registered in the walker registry as package `StepHandler`s. `StepInput` is `{ steps, trigger }`: `steps` holds each direct predecessor's output keyed by node id and, when the predecessor has a slug, also by slug.

#### Scenario: Handler receives resolved inputs

- **WHEN** a handler is invoked for a node whose direct predecessors are A (slug `gen`) and B (no slug)
- **THEN** the input object contains `{ steps: { [nodeAId]: outputA, gen: outputA, [nodeBId]: outputB }, trigger: <trigger payload> }`

#### Scenario: Handler returns JSON-serializable output

- **WHEN** a handler completes execution
- **THEN** it returns a plain JSON object compatible with the package's `StepOutput` type

### Requirement: Condition step

The system SHALL provide a `condition` step type that evaluates a boolean expression against its input and selects an output branch. Config MUST include an expression string and a list of named handles. The handler MUST return `{ "branch": handles[0] }` if the expression is true, else `{ "branch": handles[1] }`. The expression MUST support dot-path references and basic comparison operators (`==`, `!=`, `>`, `<`, `>=`, `<=`). The `condition` type MUST be registered with `branches: true`.

#### Scenario: Condition evaluates true

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.85
- **THEN** the handler returns `{ "branch": "true" }`

#### Scenario: Condition evaluates false

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.3
- **THEN** the handler returns `{ "branch": "false" }`

#### Scenario: Custom handle names

- **WHEN** a condition step has handles `["pass", "fail"]` and its expression evaluates to false
- **THEN** the handler returns `{ "branch": "fail" }`

### Requirement: Step registry extensibility

The system SHALL construct a walker `StepRegistry` at the application level and pass it to `createWalker()`. Adding a new step type SHALL only require: creating a handler function, and adding it to the registry object — the walker package does not need modification. Branching step types MUST set `branches: true`.

The pipevals-specific `StepDefinition` type (which includes `ports`) SHALL remain in pipevals, in a separate builder UI registry. The walker's `StepRegistry` needs only `handler`.

#### Scenario: Add a new step type

- **WHEN** a developer adds a new "webhook" step type to pipevals
- **THEN** they create the handler function, add it to the registry passed to `createWalker()`, and add port declarations to pipevals' local port registry — the walker package is unmodified

#### Scenario: Add a new branching step type

- **WHEN** a developer adds a "router" step type whose handler returns `{ "branch": "..." }`
- **THEN** they register it with `branches: true`, and the walker routes the router's outgoing edges by that branch

#### Scenario: Consumer in another project registers custom steps

- **WHEN** another project needs only `condition`, `transform`, and a custom `validator` step
- **THEN** they construct a registry with three entries and pass it to `createWalker()` — no unused handler code is loaded

### Requirement: Human review step registration

The system SHALL register a `human_review` entry in the builder UI step registry (the `StepDefinition` registry). The entry MUST include a handler function and port declarations. The `human_review` type MUST be added to `stepTypeEnum` and `pipelineNodeTypeEnum` in the database schema. The walker step registry passed to `createWalker()` SHALL NOT contain `human_review`; those nodes are executed by the hook adapter.

The handler in the UI registry SHALL be a no-op placeholder (throwing an error if called directly) because `human_review` execution is handled at the workflow level. The entry exists so that port declarations, default configs, and type validation work consistently with all other step types.

#### Scenario: Registry includes human review

- **WHEN** the builder UI step registry is loaded
- **THEN** it contains an entry for `human_review` with port declarations and a placeholder handler

#### Scenario: Walker registry excludes human review

- **WHEN** the walker step registry is loaded
- **THEN** it has entries for `ai_sdk`, `api_request`, `sandbox`, `condition`, `transform`, and `metric_capture`, and none for `human_review`

#### Scenario: Direct handler invocation throws

- **WHEN** the `human_review` handler is called directly (bypassing the workflow-level path)
- **THEN** it throws an error indicating that human_review must be executed at the workflow level
