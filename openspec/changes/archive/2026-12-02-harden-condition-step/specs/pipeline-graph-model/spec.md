## ADDED Requirements

### Requirement: Condition expression validation
Saving a pipeline SHALL be rejected when a condition node's expression does not parse, with an error naming the node and the parse error. Every outgoing edge of a condition node MUST use one of the node's two branch labels as its `source_handle`.

#### Scenario: Unparsable expression
- **WHEN** a pipeline is saved with a condition node whose expression is `steps.a.score >`
- **THEN** the save is rejected with a validation error naming the node and the missing operand

#### Scenario: Edge from a stale label
- **WHEN** a condition node's labels are `pass` and `fail` and one of its edges has `source_handle` `true`
- **THEN** the save is rejected with a validation error naming the edge
