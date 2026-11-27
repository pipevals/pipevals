## MODIFIED Requirements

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
