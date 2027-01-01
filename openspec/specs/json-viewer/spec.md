# json-viewer Specification

## Purpose
Show step inputs, outputs, errors and review data as readable summaries of the shapes pipevals' steps produce, with a JSON tree for everything else and dot-paths a step config can use.

## Requirements

### Requirement: Shape detection
The system SHALL provide a JSON viewer that recognises the values pipevals' steps produce. A shape other than an error MUST match only when the object has no keys beyond the ones it names, and its fields have the types its summary shows: a review's id is text, and each score and metric is a single value. Any other value MUST render as the JSON tree, and so MUST a value that is too long for its summary (see "Long values"). A null or missing value MUST render as "No <label>".

#### Scenario: Extra key falls back to the tree
- **WHEN** the viewer gets `{ "text": "Hi", "usage": {}, "model": "mistral-small" }`
- **THEN** it shows the JSON tree, so the `model` key stays visible

#### Scenario: Look-alike falls back to the tree
- **WHEN** the viewer gets `{ "reviews": [{ "reviewerId": 7 }], "scores": {} }`
- **THEN** it shows the JSON tree

### Requirement: Text and AI result summaries
The JSON viewer SHALL render a string as formatted prose, an AI text result (`text`, `usage`, optional `latencyMs`) as prose with token and latency chips, and an AI structured result (`object`, `usage`, optional `latencyMs`) as a field list with the same chips.

#### Scenario: AI text output
- **WHEN** the viewer gets `{ "text": "The capital is **Canberra**.", "usage": { "inputTokens": 412, "outputTokens": 168, "totalTokens": 580 }, "latencyMs": 1693 }`
- **THEN** it shows the text as prose with "Canberra" in bold, and the chips "In 412", "Out 168" and "Took 1.693s"

### Requirement: Step result summaries
The JSON viewer SHALL render an HTTP result (`status`, `body`) as the status and the body, a metric capture result (`metrics`) as a table, a human review result (`reviews`, `scores`) as the mean scores and one card per reviewer, and a condition result (`branch`) as the branch name.

#### Scenario: Captured metrics
- **WHEN** the viewer gets `{ "metrics": { "accuracy": 0.85, "passed": true } }`
- **THEN** it shows a table with a row for "accuracy" and a row for "passed"

### Requirement: Error summary
The JSON viewer SHALL render an error (`name`, `message`, optional `stack`) as its name, its message with any quoted dot-path set as code, and a collapsed stack trace. Keys beyond `name`, `message` and `stack` MUST show as detail rows.

#### Scenario: Error with a dot-path
- **WHEN** the viewer gets an error named "DotPathError" whose message mentions `"steps.generate.output.text"`
- **THEN** it shows "DotPathError", the message with the path set as code, and a collapsed "Stack trace" control

### Requirement: Raw toggle
A recognised shape MUST offer a "Raw" toggle that switches between the summary and the full JSON tree of the same value.

#### Scenario: Show the raw value
- **WHEN** a user presses "Raw" on a structured AI output
- **THEN** the summary is replaced by the JSON tree of the whole output, including `usage`

### Requirement: JSON tree
The JSON tree SHALL render objects and arrays as collapsible rows with the key, a type-coloured value, and an item count for collapsed containers. Containers MUST start open to a depth of two. Strings longer than 96 characters MUST be clipped with a control that shows the rest. Each toggle MUST be a button with `aria-expanded`.

#### Scenario: Collapse a node
- **WHEN** a user activates the toggle of an open object row
- **THEN** its children are hidden and the row shows how many keys it holds, such as "3 keys"

### Requirement: Long values
The JSON viewer SHALL open any stored value without drawing all of it, because an API's answer can have hundreds of thousands of entries:
- Each object and array in the JSON tree MUST show its first 200 entries, and 1,000 more with each click on a button that names how many are shown, such as "Show 1,000 more entries (200 of 50,000 shown)".
- Prose MUST show its first 50,000 characters, and 50,000 more with each click on a button of the same kind. Folded prose MUST draw only its beginning.
- A summary MUST be used only when it has at most 2,000 rows, with the entries of the lists and objects in it, of which a list counts at most 200. The texts of a structured result, and the message and stack of an error, MUST NOT have more than 50,000 characters together.

#### Scenario: List of 50,000 entries
- **WHEN** the viewer gets a list of 50,000 numbers
- **THEN** it shows the first 200 and the button "Show 1,000 more entries (200 of 50,000 shown)", and a click on it shows 1,200

#### Scenario: Structured result with too many fields
- **WHEN** the viewer gets `{ "object": { … }, "usage": {} }` whose `object` has 100,000 fields
- **THEN** it shows the JSON tree

#### Scenario: Text of a million characters
- **WHEN** a reviewer opens a text of 1,000,000 characters
- **THEN** the first 50,000 are shown, with the button "Show 50,000 more characters (50,000 of 1,000,000 shown)"

### Requirement: Dot-path copy
When the viewer is given a root path, each key MUST offer to copy its dot-path in the walker's syntax: dot notation for word characters and hyphens, `[n]` for array items, and `["…"]` for other keys. A copy MUST be confirmed through a polite live region. Without a root path, the viewer MUST NOT offer path copying.

#### Scenario: Copy a nested path
- **WHEN** a user copies the `score` key inside `object` of the output of the step with slug `judge`
- **THEN** the clipboard holds `steps.judge.object.score` and the screen reader hears that the path was copied

#### Scenario: Array item path
- **WHEN** a user copies the `title` key of the first item in `body.results` of the `search` step's output
- **THEN** the clipboard holds `steps.search.body.results[0].title`
