## MODIFIED Requirements

### Requirement: Graph validation
The system SHALL validate a pipeline graph before allowing saves. Trigger nodes and the edges connected to them MUST be excluded from validation. The remaining graph MUST NOT contain cycles, MUST NOT exceed 50 nodes, and MUST NOT contain edges that reference a node missing from the graph. Every condition node MUST have outgoing edges with at least two distinct non-null source_handles. Any node without incoming edges (after trigger edges are excluded) is an entry node; a node MUST NOT be rejected for having no incoming edges. Any violation MUST reject the save.

#### Scenario: Reject cycle
- **WHEN** a user adds an edge that creates a cycle (A → B → C → A)
- **THEN** the system rejects the save with a validation error indicating the cycle

#### Scenario: Condition node with single output
- **WHEN** a condition node has only one outgoing edge, or several edges that share one source_handle
- **THEN** the system rejects the save with a validation error stating that the condition node needs at least 2 distinct output handles

#### Scenario: Edge to a missing node
- **WHEN** an edge references a target node id that is not in the graph
- **THEN** the system rejects the save with a validation error naming the edge

#### Scenario: Trigger node ignored
- **WHEN** a graph contains a trigger node with edges to two step nodes and is otherwise valid
- **THEN** the trigger node and its edges do not cause validation errors and do not count toward the 50-node limit

#### Scenario: Nodes without incoming edges are entry nodes
- **WHEN** a graph has edge A → C and two more nodes B and D with no edges, and is otherwise valid
- **THEN** A, B and D are entry nodes and the save is accepted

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
