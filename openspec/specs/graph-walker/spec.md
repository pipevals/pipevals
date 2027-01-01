# graph-walker Specification

## Purpose
Execute a pipeline run durably by walking its graph snapshot in topological order on Vercel Workflow, resolving each step's inputs, following conditional branches and recording every step's result.

## Requirements

### Requirement: Graph loading from snapshot
The system SHALL load the pipeline graph from the run's `graph_snapshot` column, or from its eval run's when the run has none (not from the live `pipeline_nodes`/`pipeline_edges` tables). The loaded graph MUST include each node's type, config, and all edges with their source/target handles. This ensures the walker always executes the graph as it existed when the run was triggered, regardless of subsequent edits to the pipeline.

#### Scenario: Load graph from run snapshot
- **WHEN** a pipeline run is triggered for pipeline "abc-123"
- **THEN** the walker reads the graph from the run's graph_snapshot, not from pipeline_nodes/edges

#### Scenario: Walker unaffected by concurrent edits
- **WHEN** a user edits the pipeline while a run is in progress
- **THEN** the walker continues executing the original graph from the snapshot

### Requirement: Topological execution order
The system SHALL compute a topological ordering of the pipeline graph and execute nodes level-by-level. Nodes with no unresolved upstream dependencies at the same level MUST be eligible for parallel execution. A node MUST NOT execute until all its active incoming edges' source nodes have completed.

#### Scenario: Linear pipeline
- **WHEN** a pipeline has nodes A → B → C
- **THEN** the walker executes A, then B, then C in sequence

#### Scenario: Fan-out parallelism
- **WHEN** node A has edges to B, C, and D with no dependencies between B, C, D
- **THEN** the walker executes A, then B, C, and D in parallel

#### Scenario: Fan-in waits for all upstream
- **WHEN** node D depends on B and C, and B finishes before C
- **THEN** D does not execute until both B and C have completed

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
The system SHALL treat every node whose step type is registered with `branches: true` as a branching node. When a branching node's output contains a string `branch`, only its outgoing edges whose source_handle equals that value are active. When the output has no string `branch`, all of the node's outgoing edges stay active. A node with at least one incoming edge from a branching node MUST execute only if at least one of those edges is active and its source is reachable; its other incoming edges only carry data and ordering. Any other node MUST NOT execute when it is reachable only through inactive edges. A node with several incoming edges MUST wait only for its active, reachable incoming edges.

#### Scenario: True branch taken
- **WHEN** a condition node evaluates to branch "true" and has edges "true" → X and "false" → Y
- **THEN** node X executes and node Y does not execute

#### Scenario: Convergence after condition
- **WHEN** both branches of a condition eventually merge at node Z, and only the "true" branch is active
- **THEN** node Z executes once the "true" branch path to Z is complete, without waiting for the inactive "false" path

#### Scenario: Branch node with an extra data edge
- **WHEN** a condition node C evaluates to branch "false", node X has edges "true" from C and a plain edge from an upstream node P that completed
- **THEN** node X does not execute, and nothing that depends only on X executes

#### Scenario: Branch node fed by both handles
- **WHEN** a condition node C has edges "true" → X and "false" → X, and C evaluates to either branch
- **THEN** node X executes once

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

### Requirement: Step result recording

The system SHALL record step execution state via the `PersistenceAdapter` interface methods rather than direct database calls. The adapter's `recordStepRunning` SHALL be called when execution begins, `recordStepCompleted` with output and duration on success, and `recordStepFailed` with error and duration on failure.

Pipevals SHALL implement these adapter methods with its existing Drizzle queries against the `step_results` table, preserving identical database behavior.

#### Scenario: Record running status

- **WHEN** a node begins execution
- **THEN** the walker calls `persistence.recordStepRunning(runId, nodeId)` and pipevals' adapter inserts a step_result row with status `running`

#### Scenario: Record completion

- **WHEN** a node finishes successfully with output `{ "score": 0.9 }`
- **THEN** the walker calls `persistence.recordStepCompleted(runId, nodeId, input, output, durationMs)` and pipevals' adapter updates the row

#### Scenario: Record failure

- **WHEN** a node throws an error during execution
- **THEN** the walker calls `persistence.recordStepFailed(runId, nodeId, input, error, durationMs)` and pipevals' adapter updates the row with the serialized error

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

### Requirement: A cancelled run goes no further

Before each step begins, pipevals' adapters SHALL ask the database whether the run was cancelled. If it was, they MUST end the run's workflow with the error "The run was cancelled", without another attempt, without a step result and without asking anybody for a review. This MUST NOT depend on the workflow service, which may fail to stop the workflow, or on the workflow's id, which is saved only after the workflow has started. Review tasks MUST be stored in the transaction that sets the run to `awaiting_review`, so that a cancel finds either none of them or all of them.

#### Scenario: Cancelled before its first step

- **WHEN** a run is cancelled while its workflow is being started
- **THEN** the workflow ends before the first step, no step result is stored, and the run stays `cancelled`

#### Scenario: Cancelled during a review

- **WHEN** a run is cancelled while it waits for a review, the workflow service doesn't stop it, and the review still arrives
- **THEN** the steps after the review don't begin

#### Scenario: Cancelled just before the review tasks are stored

- **WHEN** a run is cancelled after its review step has begun and before its tasks are stored
- **THEN** no tasks are stored

### Requirement: Graph size limit
The system SHALL enforce a maximum of 50 nodes per pipeline to stay within Vercel Workflow step limits. Pipelines exceeding this limit MUST be rejected at save time with a clear error.

#### Scenario: Pipeline within limit
- **WHEN** a user saves a pipeline with 30 nodes
- **THEN** the save succeeds

#### Scenario: Pipeline exceeds limit
- **WHEN** a user attempts to save a pipeline with 55 nodes
- **THEN** the save is rejected with an error indicating the 50-node limit
