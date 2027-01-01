# pipeline-graph-model Specification

## Purpose
Define how pipelines, their nodes and edges, their runs and each run's step results are stored, and what makes a pipeline graph valid.

## Requirements

### Requirement: Pipeline entity
The system SHALL store pipelines with an id, name, slug (not null), optional description, trigger_schema (jsonb, default `{}`), organization_id, created_by user reference (nullable), and timestamps (created_at, updated_at). A pipeline belongs to its organization: when the person who made it is deleted, it MUST stay, with its runs, and `created_by` becomes null. Pipeline slugs MUST be unique within an organization, enforced by a unique index on (slug, organization_id). Pipeline names are not constrained on their own; two names that slugify to the same slug conflict.

#### Scenario: Create a pipeline
- **WHEN** a user creates a pipeline with name "GPT-4o Eval" in their organization
- **THEN** the system persists a pipeline row with a generated id, the given name, the slug `gpt-4o-eval`, the user's organization_id, the user's id as created_by, and current timestamps

#### Scenario: The person who made it is deleted
- **WHEN** a member who made a pipeline is deleted
- **THEN** the organization keeps the pipeline and its runs, and the pipeline's created_by is null

#### Scenario: Duplicate name within organization
- **WHEN** a user creates a pipeline with a name that already exists in the same organization
- **THEN** the system rejects the creation with a conflict error, because both names produce the same slug

#### Scenario: Different names with the same slug
- **WHEN** an organization has a pipeline named "My Eval" and a user creates one named "my eval!"
- **THEN** the system rejects the creation with a conflict error, because both names produce the slug `my-eval`

#### Scenario: Same slug in different organizations
- **WHEN** organizations A and B each create a pipeline named "GPT-4o Eval"
- **THEN** both pipelines are created, each with slug `gpt-4o-eval`

### Requirement: Pipeline nodes
The system SHALL store pipeline nodes with an id, pipeline_id (foreign key), type enum, label, slug (nullable text), config (jsonb), position_x (real), and position_y (real). The type enum MUST include `api_request`, `ai_sdk`, `sandbox`, `condition`, `transform`, `metric_capture`, `human_review`, and the UI-only `trigger`. Deleting a pipeline MUST cascade-delete its nodes. Non-null slugs MUST be unique within a pipeline, enforced by a partial unique index (`WHERE slug IS NOT NULL`).

#### Scenario: Add a node to a pipeline
- **WHEN** a node of type `ai_sdk` is added with label `"Generator"`, slug `"generator"`, config `{ "model": "gpt-4o", "provider": "openai" }` and position (200, 100)
- **THEN** the system persists the node linked to its pipeline with the given type, label, slug, config, and position

#### Scenario: Store trigger and human review nodes
- **WHEN** a pipeline graph containing a `trigger` node and a `human_review` node is saved
- **THEN** both nodes are persisted with their respective types

#### Scenario: Delete pipeline cascades to nodes
- **WHEN** a pipeline with 5 nodes is deleted
- **THEN** all 5 nodes are deleted

#### Scenario: Slug uniqueness within a pipeline
- **WHEN** two nodes in the same pipeline are assigned slug `"generator"`
- **THEN** the database rejects the insert/update with a unique constraint violation

#### Scenario: Null slugs do not conflict
- **WHEN** three nodes in the same pipeline all have slug `null`
- **THEN** the database allows all three (partial unique index excludes nulls)

#### Scenario: Same slug in different pipelines
- **WHEN** pipeline A has a node with slug `"generator"` and pipeline B also has a node with slug `"generator"`
- **THEN** both are allowed (uniqueness is scoped to pipeline_id)

### Requirement: Pipeline edges
The system SHALL store pipeline edges with an id, pipeline_id (foreign key), source_node_id (foreign key to pipeline_nodes), source_handle (nullable text), target_node_id (foreign key to pipeline_nodes), target_handle (nullable text), and label (nullable text). Deleting a node MUST cascade-delete all edges connected to it.

#### Scenario: Connect two nodes
- **WHEN** an edge is created from node A (source_handle: null) to node B (target_handle: null)
- **THEN** the system persists the edge with both node references

#### Scenario: Conditional edge with handle
- **WHEN** an edge is created from a condition node (source_handle: "true") to node C
- **THEN** the system persists the edge with source_handle "true"

#### Scenario: Delete node cascades to edges
- **WHEN** a node that is the source of 3 edges is deleted
- **THEN** all 3 edges are deleted

### Requirement: Pipeline runs
The system SHALL store pipeline runs with an id, pipeline_id (foreign key), status enum (`pending`, `running`, `completed`, `failed`, `cancelled`, `awaiting_review`), trigger_payload (jsonb), graph_snapshot (nullable jsonb), eval_run_id (nullable foreign key to eval_run, cascade delete), workflow_run_id (nullable text for Vercel Workflow tracking), started_at, completed_at, and created_at. The graph_snapshot MUST contain the executable graph as it existed at the moment the run was triggered: every non-trigger node with id, type, label, slug, config, and position, and every edge with id, source/target node ids, handles, and label. Trigger nodes and the edges connected to them MUST be excluded from the snapshot. A run that belongs to an eval run MAY leave its graph_snapshot empty: the eval run then has the snapshot for all of its runs. The database MUST refuse any other run without a graph_snapshot. A pipeline MUST support multiple concurrent runs.

#### Scenario: Create a run
- **WHEN** a pipeline run is triggered with payload `{ "prompt": "test" }`
- **THEN** a run row is created with status `pending`, the given trigger_payload, and a graph_snapshot containing the current executable pipeline graph

#### Scenario: Snapshot excludes the trigger node
- **WHEN** a pipeline with a trigger node wired to an `ai_sdk` node is triggered
- **THEN** the run's graph_snapshot contains the `ai_sdk` node but neither the trigger node nor the edge from it

#### Scenario: A run of an eval run
- **WHEN** a run is stored without a graph_snapshot and with the id of an eval run
- **THEN** the run executes, and is shown with, the eval run's snapshot

#### Scenario: Run lifecycle
- **WHEN** a run transitions from `pending` to `running` to `completed`
- **THEN** started_at is set when entering `running` and completed_at is set when entering `completed`

#### Scenario: Snapshot isolation from edits
- **WHEN** a pipeline is edited after a run has been triggered
- **THEN** the run's graph_snapshot remains unchanged and the run executes against the original graph

### Requirement: Step results
The system SHALL store step results with an id, run_id (foreign key to pipeline_runs), node_id (a node ID from the run's graph_snapshot, not a foreign key), status enum (`pending`, `running`, `completed`, `failed`, `skipped`, `awaiting_review`), input (jsonb), output (jsonb), error (nullable jsonb), duration_ms (nullable integer), started_at, and completed_at. There MUST be at most one step_result per (run_id, node_id) pair. Cancelling a run MUST fail its `running` and `awaiting_review` step results.

#### Scenario: Record step completion
- **WHEN** a node finishes execution with output `{ "score": 0.85 }` after 1200ms
- **THEN** a step_result row is created/updated with status `completed`, the output, duration_ms 1200, and completed_at timestamp

#### Scenario: Record step failure
- **WHEN** a node execution throws an error
- **THEN** the step_result is updated with status `failed`, the error details in the error column, and completed_at timestamp

#### Scenario: Skipped step on inactive branch
- **WHEN** a conditional branch is not taken and a downstream node is never executed
- **THEN** no step_result row is created for that node (it simply does not appear in results)

#### Scenario: Cancelling a run fails in-flight steps
- **WHEN** a run with one `completed` and one `running` step result is cancelled
- **THEN** the `running` step result becomes `failed` with completed_at set, and the `completed` one is unchanged

#### Scenario: Cancelling a run fails steps awaiting review
- **WHEN** a run with one `completed` and one `awaiting_review` step result is cancelled
- **THEN** the `awaiting_review` step result becomes `failed` with completed_at set, and the `completed` one is unchanged

### Requirement: Graph validation
The system SHALL validate a pipeline graph before allowing saves. Trigger nodes and the edges connected to them MUST be excluded from validation. The remaining graph MUST NOT contain cycles, MUST NOT exceed 50 nodes, and MUST NOT contain edges that reference a node missing from the graph. Every condition node MUST have outgoing edges with at least two distinct non-null source_handles. A human_review node MUST NOT ask for more than 100 reviewers or have a rubric with more than 10,000 scores and options. Any node without incoming edges (after trigger edges are excluded) is an entry node; a node MUST NOT be rejected for having no incoming edges. Any violation MUST reject the save.

#### Scenario: Reject cycle
- **WHEN** a user adds an edge that creates a cycle (A → B → C → A)
- **THEN** the system rejects the save with a validation error indicating the cycle

#### Scenario: Condition node with single output
- **WHEN** a condition node has only one outgoing edge, or several edges that share one source_handle
- **THEN** the system rejects the save with a validation error stating that the condition node needs at least 2 distinct output handles

#### Scenario: Too many reviewers
- **WHEN** a human_review node's config has `requiredReviewers: 101`
- **THEN** the system rejects the save with a validation error naming the node and the limit of 100

#### Scenario: Too many scores and options
- **WHEN** a human_review node's rubric has a rating with `min: 1` and `max: 10001`, or a rating of 5,000 scores and a choice of 5,001 options
- **THEN** the system rejects the save with a validation error naming the node and the limit of 10,000

#### Scenario: Edge to a missing node
- **WHEN** an edge references a target node id that is not in the graph
- **THEN** the system rejects the save with a validation error naming the edge

#### Scenario: Trigger node ignored
- **WHEN** a graph contains a trigger node with edges to two step nodes and is otherwise valid
- **THEN** the trigger node and its edges do not cause validation errors and do not count toward the 50-node limit

#### Scenario: Nodes without incoming edges are entry nodes
- **WHEN** a graph has edge A → C and two more nodes B and D with no edges, and is otherwise valid
- **THEN** A, B and D are entry nodes and the save is accepted

### Requirement: Condition expression validation
Saving a pipeline SHALL be rejected when a condition node's expression does not parse, with an error naming the node and the parse error. Every outgoing edge of a condition node MUST use one of the node's two branch labels as its `source_handle`. The two labels MUST be different texts, or the save is rejected with a validation error.

#### Scenario: Unparsable expression
- **WHEN** a pipeline is saved with a condition node whose expression is `steps.a.score >`
- **THEN** the save is rejected with a validation error naming the node and the missing operand

#### Scenario: Edge from a stale label
- **WHEN** a condition node's labels are `pass` and `fail` and one of its edges has `source_handle` `true`
- **THEN** the save is rejected with a validation error naming the edge

#### Scenario: Labels that are not a list
- **WHEN** a pipeline is saved with a condition node whose config has `handles: 5`
- **THEN** the save is rejected with a validation error saying that the node needs two different branch labels
