## MODIFIED Requirements

### Requirement: Display data panel

The system SHALL render the task's resolved display data in the main panel above the scoring form. Each entry in the `displayData` object MUST be shown with its label and value, rendered with the JSON viewer: string values as formatted prose, known step output shapes as summaries, and other JSON values as a collapsible JSON tree. Long text MUST be shown in full, not folded. If there are exactly two display entries, they SHOULD be rendered side-by-side in a comparison layout.

#### Scenario: Single display field

- **WHEN** a task has `displayData: { "AI Response": "The quarterly report shows..." }`
- **THEN** the panel shows a section labeled "AI Response" with the text content

#### Scenario: Two display fields side-by-side

- **WHEN** a task has `displayData: { "Baseline": "Response A...", "Candidate": "Response B..." }`
- **THEN** the panel renders two columns side-by-side with labels "Baseline" and "Candidate"

#### Scenario: JSON display value

- **WHEN** a task has `displayData: { "Payload": { "status": "ok", "items": [1, 2] } }`
- **THEN** the panel shows a collapsible JSON tree for the value

#### Scenario: AI step output as display value

- **WHEN** a task has `displayData: { "Answer": { "text": "…", "usage": { … }, "latencyMs": 1693 } }`
- **THEN** the panel shows the answer as prose with its token and latency chips

#### Scenario: Long answer

- **WHEN** a display value is a 1,200-character answer
- **THEN** the panel shows all of it, with no "Show all" control
