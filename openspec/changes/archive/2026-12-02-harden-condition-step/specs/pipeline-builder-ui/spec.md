## MODIFIED Requirements

### Requirement: Node configuration panel
The system SHALL display a configuration panel when a node is selected. The panel MUST show type-specific form fields matching the node's config schema. Changes in the panel MUST update the node's config in the store.

#### Scenario: Configure an AI SDK node
- **WHEN** a user selects an AI SDK node
- **THEN** the panel shows fields for provider, model, prompt template, temperature, and max tokens

#### Scenario: Configure a condition node
- **WHEN** a user selects a condition node
- **THEN** the panel shows an expression field and two branch labels, "When true" and "When false", with no way to add a third

#### Scenario: Configure an API request node
- **WHEN** a user selects an API request node
- **THEN** the panel shows fields for URL, HTTP method, headers, and body template with dot-path expression support

## ADDED Requirements

### Requirement: Condition expression feedback
The condition config panel SHALL parse the expression on every change with the same parser the step uses, and show the first error with its position under the field. Renaming a branch label MUST update the `sourceHandle` of the node's edges that used the old label.

#### Scenario: Invalid expression
- **WHEN** a user types `steps.judge.object.score >` in the expression field
- **THEN** the field shows an error that an operand is missing at the end of the expression

#### Scenario: Rename a branch
- **WHEN** a user renames the "When true" label from `true` to `pass`
- **THEN** the node's outgoing edges with `sourceHandle` `true` now use `pass`
