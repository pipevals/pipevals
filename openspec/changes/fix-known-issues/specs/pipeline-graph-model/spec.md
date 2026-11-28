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
