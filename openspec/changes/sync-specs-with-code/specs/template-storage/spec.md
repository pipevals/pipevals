## MODIFIED Requirements

### Requirement: Graph snapshot shape
The `graphSnapshot` column SHALL store a JSON object with `nodes` and `edges` arrays. Each node object SHALL include `id`, `type`, `label`, `slug`, `config`, `positionX`, and `positionY`. Each edge object SHALL include `id`, `sourceNodeId`, `sourceHandle`, `targetNodeId`, and `targetHandle`. Unlike a run's graph snapshot, a template snapshot MUST keep the trigger node and its edges, so a pipeline created from the template starts with its trigger wiring in place.

#### Scenario: Valid graph snapshot stored
- **WHEN** a template is created with a `graphSnapshot` containing 4 nodes and 3 edges
- **THEN** the stored snapshot preserves the full structure of all nodes and edges

#### Scenario: Node slugs preserved
- **WHEN** a pipeline whose `ai_sdk` node has slug `generator` is saved as a template
- **THEN** that node's entry in the template snapshot has `slug: "generator"`

#### Scenario: Trigger node kept
- **WHEN** a pipeline with a trigger node wired to a step is saved as a template
- **THEN** the template snapshot contains the trigger node and the edge from it to the step
