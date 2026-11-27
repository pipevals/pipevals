## MODIFIED Requirements

### Requirement: Input resolution via dot-path
The system SHALL resolve each node's inputs from the outputs of its completed direct predecessors only (the sources of its incoming edges) and the run's trigger payload. Each predecessor's output MUST be available as `steps.<nodeId>` and, when it has a slug, also as `steps.<slug>`; the payload MUST be available as `trigger`. Dot-path expressions in the node's config are evaluated against this context, and an unresolvable path MUST fail the step with an error naming the path.

#### Scenario: Resolve single upstream reference
- **WHEN** a node's config references `steps.nodeA.response.text`, nodeA is a direct predecessor, and nodeA's output is `{ "response": { "text": "hello" } }`
- **THEN** the expression resolves to `"hello"`

#### Scenario: Resolve upstream reference by slug
- **WHEN** a node's direct predecessor has slug `generator` and output `{ "text": "hi" }`, and the node's config references `steps.generator.text`
- **THEN** the expression resolves to `"hi"`

#### Scenario: Resolve trigger payload
- **WHEN** a node's config references `trigger.prompt` and the run was triggered with `{ "prompt": "test" }`
- **THEN** the expression resolves to `"test"`

#### Scenario: Non-adjacent upstream node is not in context
- **WHEN** a pipeline is A → B → C and C's config references `steps.A.text`
- **THEN** the path does not resolve and step C fails with an error naming the path

#### Scenario: Unresolvable path
- **WHEN** a node's config references `steps.nodeA.nonexistent.field` and nodeA's output lacks that path
- **THEN** the step fails with an error indicating the unresolvable path

### Requirement: Conditional branching
The system SHALL treat every node whose step type is registered with `branches: true` as a branching node. When a branching node's output contains a string `branch`, only its outgoing edges whose source_handle equals that value are active. When the output has no string `branch`, all of the node's outgoing edges stay active. Nodes reachable only through inactive edges MUST NOT execute. A node with several incoming edges MUST wait only for its active, reachable incoming edges.

#### Scenario: True branch taken
- **WHEN** a condition node evaluates to branch "true" and has edges "true" → X and "false" → Y
- **THEN** node X executes and node Y does not execute

#### Scenario: Convergence after condition
- **WHEN** both branches of a condition eventually merge at node Z, and only the "true" branch is active
- **THEN** node Z executes once the "true" branch path to Z is complete, without waiting for the inactive "false" path

#### Scenario: Branching node without a branch value
- **WHEN** a node of a branching step type completes with an output that has no string `branch` field
- **THEN** all of its outgoing edges remain active and every downstream node executes

#### Scenario: Custom branching step type
- **WHEN** a consumer registers a `router` step type with `branches: true` whose handler returns `{ "branch": "b" }`
- **THEN** only the router's outgoing edges with source_handle `b` are active, with no change to the walker package

### Requirement: Durable execution via Vercel Workflow

The system SHALL run each pipeline run as a Vercel Workflow. Pipevals SHALL wrap the orchestration function returned by `createWalker` from `@pipevals/workflow-walker` in its own exported `"use workflow"` function, passing a Drizzle-backed `PersistenceAdapter`, its walker step registry, and a `HookAdapter`. Durable step boundaries SHALL come from the `"use step"` directive on each persistence adapter method and each step handler; there are no named `step.run()` calls. On replay after a crash or suspension, completed steps MUST return their recorded results and execution MUST resume at the first step that has not completed.

For suspendable nodes (identified by the `HookAdapter.shouldSuspend()` predicate), the walker SHALL call `HookAdapter.executeSuspendable()` at the workflow level instead of the normal execution path. Pipevals' `HookAdapter` SHALL return true for `human_review` nodes and implement the three-phase suspension (create tasks in a step → create hooks at workflow level → aggregate results in a step). All other node types MUST execute through the step registry.

#### Scenario: Normal execution

- **WHEN** a non-suspendable node runs successfully
- **THEN** three durable steps are recorded for it: marking the step running, the handler call, and marking the step completed

#### Scenario: Resume after crash

- **WHEN** a workflow crashes after nodes A and B have completed but before node C has completed
- **THEN** on replay the recorded results for A's and B's steps are returned without re-running them, and execution resumes with node C

#### Scenario: Human review node suspends workflow

- **WHEN** the walker reaches a `human_review` node at a given topological level
- **THEN** the hook adapter's `shouldSuspend` returns true, and `executeSuspendable` creates task records via a step, creates hooks at workflow level, and the workflow suspends until all hooks are resumed

#### Scenario: Mixed level with human review and regular nodes

- **WHEN** a topological level contains both a `human_review` node and a regular `ai_sdk` node
- **THEN** both execute in parallel via `Promise.allSettled` — the `ai_sdk` node runs through the step registry and the `human_review` node runs through the hook adapter

### Requirement: Run status management

The walker SHALL set the run to `running` via `PersistenceAdapter.updateRunStatus()` when it starts and to `completed` or `failed` when it finishes. When a node fails, the rest of its level MUST settle, later levels MUST NOT start, the run MUST be set to `failed`, and the first error MUST be rethrown. Pipevals also sets `awaiting_review` and `running` around human review, `cancelled` on cancel, and `failed` when a workflow cannot be started.

#### Scenario: Successful run

- **WHEN** all nodes in the pipeline execute successfully
- **THEN** the walker calls `persistence.updateRunStatus(runId, "completed")`

#### Scenario: Failed run

- **WHEN** a node fails at some topological level
- **THEN** the other nodes of that level settle, no later level runs, the walker calls `persistence.updateRunStatus(runId, "failed")`, and the first error is rethrown

#### Scenario: Run waits for human review

- **WHEN** a `human_review` node creates its tasks
- **THEN** the run status becomes `awaiting_review`, and it returns to `running` after the reviews are aggregated

#### Scenario: Workflow fails to start

- **WHEN** the workflow for a newly created run cannot be started
- **THEN** the run status is set to `failed` without the walker ever running
