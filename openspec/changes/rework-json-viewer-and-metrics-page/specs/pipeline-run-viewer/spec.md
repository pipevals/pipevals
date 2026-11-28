## MODIFIED Requirements

### Requirement: Node result inspection
The system SHALL allow users to click a node in the run viewer to see its execution details. The detail panel MUST show the node's resolved input, output, error (if any), duration, and timestamps. The input, output, error and the run's trigger payload MUST be rendered with the JSON viewer. The output's keys MUST copy dot-paths rooted at `steps.<slug>` (the node id when the node has no slug), the input's keys paths from its own root, and the trigger payload's keys paths rooted at `trigger`. Each section MUST keep a button that copies its whole value as JSON.

#### Scenario: Inspect completed node
- **WHEN** a user clicks a completed node in the run viewer
- **THEN** a panel shows the node's input, output, and duration, with known output shapes such as AI text shown as summaries

#### Scenario: Inspect failed node
- **WHEN** a user clicks a failed node
- **THEN** a panel shows the node's input, the error's name and message with its stack trace folded, and the timestamp of failure

#### Scenario: Copy an output path
- **WHEN** a user copies the `score` key in the output of a node with slug `judge`
- **THEN** the clipboard holds `steps.judge.object.score`
