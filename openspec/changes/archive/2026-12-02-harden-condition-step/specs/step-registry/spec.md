## MODIFIED Requirements

### Requirement: Condition step

The system SHALL provide a `condition` step type that evaluates a boolean expression (see "Condition expression language") against its input and selects one of exactly two branches. Config MUST include an expression string and `handles`, two labels: the true branch's, then the false branch's. The handler MUST return `{ "branch": handles[0] }` when the expression is true and `{ "branch": handles[1] }` when it is false. The `condition` type MUST be registered with `branches: true`.

#### Scenario: Condition evaluates true

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.85
- **THEN** the handler returns `{ "branch": "true" }`

#### Scenario: Condition evaluates false

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.3
- **THEN** the handler returns `{ "branch": "false" }`

#### Scenario: Custom handle names

- **WHEN** a condition step has handles `["pass", "fail"]` and its expression evaluates to false
- **THEN** the handler returns `{ "branch": "fail" }`

#### Scenario: Stored config with extra handles

- **WHEN** a condition step saved before this change has handles `["a", "b", "c"]` and its expression is true
- **THEN** the handler returns `{ "branch": "a" }` and the third handle is never chosen

## ADDED Requirements

### Requirement: Condition expression language

A condition expression SHALL be parsed by a tokenizer and parser, never evaluated as code. It MUST support comparisons (`==`, `!=`, `>`, `<`, `>=`, `<=`), `&&`, `||`, `!`, parentheses, number and quoted string literals, `true`, `false`, `null`, and `steps.…` or `trigger.…` paths in dot or bracket form. A bare operand MUST be a boolean. A path that does not resolve MUST fail the step with a dot-path error.

#### Scenario: Combined conditions

- **WHEN** the expression is `steps.judge.object.score >= 4 && steps.judge.object.verdict == "pass"` and the judge returned score 4 and verdict "pass"
- **THEN** the expression is true

#### Scenario: Operator inside a string

- **WHEN** the expression is `steps.parse.op == ">="` and `steps.parse.op` is `">="`
- **THEN** the expression is parsed as one equality and is true

#### Scenario: Missing path

- **WHEN** the expression references `steps.judge.object.missing`
- **THEN** the step fails with a dot-path error naming that path

### Requirement: Condition operand types

Equality (`==`, `!=`) SHALL be strict, with no type coercion. Ordering comparisons MUST require two numbers or two strings, and `&&`, `||` and `!` MUST require booleans. Any other combination MUST fail the step without retrying, with a message naming both operand types and the expression.

#### Scenario: No coercion

- **WHEN** the expression is `steps.a.count == "1"` and `steps.a.count` is the number 1
- **THEN** the expression is false

#### Scenario: Mismatched types

- **WHEN** the expression is `steps.a.label > 0.5` and `steps.a.label` is a string
- **THEN** the step fails once, without retries, with an error saying a string cannot be compared with a number
