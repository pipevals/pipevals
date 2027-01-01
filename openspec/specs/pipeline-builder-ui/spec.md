# pipeline-builder-ui Specification

## Purpose
Provide the visual canvas where users compose a pipeline from nodes and edges, configure each step, and save the graph.

## Requirements

### Requirement: Pipeline canvas
The system SHALL render an xyflow canvas where users can view and interact with pipeline nodes and edges. The canvas MUST support pan, zoom, and minimap navigation. The canvas MUST load its state from the database and persist changes on save. The canvas component MUST be dynamically imported with SSR disabled to avoid including ReactFlow in the initial page bundle.

#### Scenario: Load pipeline into canvas
- **WHEN** a user navigates to a pipeline's editor page
- **THEN** a loading skeleton is shown while the canvas component loads, then the canvas renders all nodes at their stored positions with edges connecting them

#### Scenario: Pan and zoom
- **WHEN** a user scrolls or pinches on the canvas
- **THEN** the viewport zooms in/out and the user can pan to navigate large pipelines

### Requirement: Node palette

The system SHALL provide a sidebar palette listing all available step types organized into categories:
- **Execute**: API Request, AI SDK, Sandbox
- **Flow**: Condition, Transform
- **Measure**: Metric Capture
- **Review**: Human Review

Users MUST be able to drag a step type from the palette onto the canvas to create a new node of that type. Each category MUST have a visual separator or heading.

#### Scenario: Drag node from palette

- **WHEN** a user drags "AI SDK" from the palette onto the canvas at position (300, 200)
- **THEN** a new AI SDK node is created at that position with default config and a default label

#### Scenario: Palette lists all step types in categories

- **WHEN** the palette is rendered
- **THEN** it displays all seven step types organized into four categories: Execute (3), Flow (2), Measure (1), Review (1)

#### Scenario: Drag human review from palette

- **WHEN** a user drags "Human Review" from the Review category onto the canvas
- **THEN** a new human_review node is created with default config (empty display, empty rubric, requiredReviewers: 1)

### Requirement: Node connection

The system SHALL allow users to draw edges between nodes by dragging from an output handle to an input handle. Condition nodes MUST display labeled output handles (e.g., "true"/"false" or custom labels). The system MUST prevent connections that would create a cycle. Condition node output handle arrays MUST be memoized to prevent unnecessary re-renders during canvas interactions. Upon creating a new connection, the system MUST automatically populate the target node's config by reading the source step type's output port declarations and the target step type's input port declarations from the step registry. The auto-wire algorithm MUST:

1. Look up the source type's output ports. If the outputs array is empty, skip auto-wire entirely.
2. Use the first output port's key to construct the dot-path (`steps.<sourceLabel>.<key>` or `trigger.<firstSchemaKey>`).
3. Look up the target type's input ports. Use the first input port.
4. Apply the port's mode: `scalar` sets the config field if empty, `additive` merges a new entry, `template` calls the generate function if empty.

This auto-wire MUST NOT overwrite existing non-empty string fields (for scalar and template modes). The resulting behavior MUST be identical to the current per-type auto-wire rules.

#### Scenario: Draw an edge between two nodes

- **WHEN** a user drags from node A's output handle to node B's input handle
- **THEN** an edge is created connecting A to B

#### Scenario: Prevent cycle creation

- **WHEN** a user attempts to draw an edge that would create a cycle
- **THEN** the connection is rejected and the edge is not created

#### Scenario: Condition node handles

- **WHEN** a condition node is on the canvas
- **THEN** it displays distinct output handles labeled with the branch names (e.g., "true", "false")

#### Scenario: Auto-wire ai_sdk target from ai_sdk source

- **WHEN** a user connects an ai_sdk node with label "llm" to another ai_sdk node whose promptTemplate is empty
- **THEN** the target node's promptTemplate is set to `steps.llm.text` (derived from ai_sdk's output port key "text" and ai_sdk's scalar input port on "promptTemplate")

#### Scenario: Auto-wire api_request body from ai_sdk source

- **WHEN** a user connects an ai_sdk node with label "llm" to an api_request node
- **THEN** a new bodyTemplate entry with value `steps.llm.text` and an empty key is added (derived from api_request's additive input port on "bodyTemplate")

#### Scenario: Auto-wire sandbox code from ai_sdk source

- **WHEN** a user connects an ai_sdk node with label "llm" to a sandbox node whose code is empty
- **THEN** the sandbox node's code is set to a starter template that reads `input["steps"]["llm"]["text"]` (derived from sandbox's template input port on "code")

#### Scenario: Auto-wire sandbox code does not overwrite existing code

- **WHEN** a user connects any source node to a sandbox node whose code already contains content
- **THEN** the existing code is preserved and no auto-wire mutation occurs (template mode skips non-empty fields)

#### Scenario: Auto-wire condition expression from api_request source

- **WHEN** a user connects an api_request node with label "fetch" to a condition node whose expression is empty
- **THEN** the target node's expression is set to `steps.fetch.body != null` (derived from condition's scalar input port on "expression", with the ` != null` suffix applied by the port's value transform)

#### Scenario: Auto-wire transform mapping from ai_sdk source

- **WHEN** a user connects an ai_sdk node with label "gen" to a transform node
- **THEN** a new mapping entry with value `steps.gen.text` and an empty key is added (derived from transform's additive input port on "mapping")

#### Scenario: Auto-wire metric_capture from ai_sdk source

- **WHEN** a user connects an ai_sdk node with label "eval" to a metric_capture node
- **THEN** a new metrics entry with value `steps.eval.text` and an empty key is added (derived from metric_capture's additive input port on "metrics")

#### Scenario: Auto-wire target from trigger source

- **WHEN** a user connects the trigger node (schema has key "prompt") to an ai_sdk node whose promptTemplate is empty
- **THEN** the target node's promptTemplate is set to `trigger.prompt`

#### Scenario: Auto-wire does not overwrite existing config

- **WHEN** a user connects node A to an ai_sdk target node whose promptTemplate already has a value
- **THEN** the existing value is preserved and not overwritten (scalar mode skips non-empty fields)

#### Scenario: Auto-wire skips sandbox source

- **WHEN** a user connects a sandbox node to any target node
- **THEN** no auto-wire mutation occurs on the target node's config (sandbox has empty outputs array)

#### Scenario: Auto-wire skips condition source

- **WHEN** a user connects a condition node to any target node
- **THEN** no auto-wire mutation occurs on the target node's config (condition has empty outputs array)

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

### Requirement: Pipeline save and load
The system SHALL persist the full graph state (all nodes with positions and configs, all edges) to the database when the user saves. The system MUST load the persisted state when the user opens a pipeline.

A stored config can be any JSON object. Where a pipeline or a run is opened, a config field whose value is of a kind that its step can't use MUST get the value that a new step of this type has. In a rubric this applies to each part of each rubric field, so that one broken field doesn't cost the others. Every other field MUST come through unchanged: the values of an unfinished step, values that a run accepts but the panel never writes, and fields that the step doesn't know. Opening MUST NOT mark the pipeline as changed or save it.

#### Scenario: Save pipeline
- **WHEN** a user clicks save (or triggers auto-save)
- **THEN** all nodes and edges are persisted to the database, including position and config changes

#### Scenario: Reload preserves layout
- **WHEN** a user closes and reopens a pipeline
- **THEN** all nodes appear at their previously saved positions with their configs intact

#### Scenario: Open a step whose stored settings can't be used
- **WHEN** a user opens a pipeline or a run with a condition step whose stored config is `{ "expression": "trigger.ok", "handles": 5 }`
- **THEN** the step has the branches `true` and `false`, its expression is as stored, and nothing is marked as changed

#### Scenario: Open a step with values that only a run accepts
- **WHEN** a user opens a pipeline with an API request step that has a header value stored as a number and no URL yet
- **THEN** the step's config is as stored

### Requirement: Delete nodes and edges
The system SHALL allow users to select and delete nodes and edges from the canvas. Deleting a node MUST also remove all edges connected to it.

#### Scenario: Delete a node
- **WHEN** a user selects a node and presses delete
- **THEN** the node and all its connected edges are removed from the canvas and marked for deletion on save

#### Scenario: Delete an edge
- **WHEN** a user selects an edge and presses delete
- **THEN** the edge is removed from the canvas

### Requirement: Slug preview in create pipeline form
The system MUST display a read-only slug preview below the name input in the create pipeline inline form. The preview MUST update in real-time as the user types the pipeline name, showing the slugified value that will be assigned. The preview MUST use muted/secondary text styling to distinguish it from the editable name field.

#### Scenario: Slug preview updates as user types
- **WHEN** a user types `"My Evaluation"` into the pipeline name input
- **THEN** a read-only preview shows `"Slug: my-evaluation"` below the input field

#### Scenario: Slug preview for special characters
- **WHEN** a user types `"GPT-4o Test!!"` into the pipeline name input
- **THEN** the preview shows `"Slug: gpt-4o-test"`

#### Scenario: Empty name shows no slug preview
- **WHEN** the pipeline name input is empty
- **THEN** no slug preview is shown

### Requirement: Trigger node wiring in builder
The pipeline builder canvas SHALL prevent users from connecting edges that originate from a step node to the trigger node's input (the trigger node has no input handle). The trigger node MUST only have output handles. When a user successfully wires a trigger handle to a step input, the config panel for the target step MUST reflect the updated value (`trigger.{fieldName}`) immediately.

#### Scenario: Trigger node has no input handle
- **WHEN** a user attempts to draw an edge from a step node's output to the trigger node
- **THEN** the connection is rejected (no input handle is available on the trigger node)

#### Scenario: Config panel updates after wiring
- **WHEN** a user wires the trigger "prompt" handle to an AI SDK node's prompt template input
- **THEN** opening the AI SDK node's config panel shows `"trigger.prompt"` in the prompt template field

### Requirement: Trigger inputs panel
The system SHALL render a Trigger Inputs panel in the pipeline builder sidebar when no step node is selected or when the trigger node is selected. The panel MUST display a `@visual-json/react` `JsonEditor` bound to the pipeline's `triggerSchema` (`Record<string, unknown>`). Changes in the editor MUST immediately update `triggerSchema` in the store (marking the pipeline dirty). The panel MUST also display a collapsible "Import from JSON" section for pasting a sample payload. The previous flat field-list UI (add-by-name inputs, `FieldRow` component, description field) SHALL be removed.

#### Scenario: Open panel with empty schema
- **WHEN** the trigger node is selected and `triggerSchema` is `{}`
- **THEN** the panel shows the JSON editor with an empty object and the Import section collapsed

#### Scenario: Edit schema in panel
- **WHEN** a user adds key `"prompt"` with value `""` in the editor
- **THEN** `triggerSchema` is updated to `{ "prompt": "" }` and the pipeline is marked dirty

#### Scenario: Import replaces schema
- **WHEN** a user pastes a valid JSON sample and clicks Import
- **THEN** the editor updates to show the inferred schema and `triggerSchema` in the store is replaced

### Requirement: Human review config panel

The system SHALL render a config panel for `human_review` nodes with three sections:

**Display Data section**: A key-value editor where keys are display labels (strings) and values are dot-path expressions. Users MUST be able to add and remove display entries.

**Rubric section**: A list editor for rubric fields. Each field row MUST show the field name, type selector (rating, boolean, text, select), and type-specific options:
- For `rating`: min and max number inputs, both marked as invalid with a message while the rating has more than 10,000 scores
- For `boolean`: the label text
- For `text`: optional placeholder
- For `select`: a comma-separated list of options

Users MUST be able to add new rubric fields and remove existing ones. When the fields have more than 10,000 scores and options together, and no rating has as many alone, the section MUST show a message with that limit.

**Reviewers section**: A number input for `requiredReviewers` that takes 1 to 100, and a note that every review has to come from another person. A higher number that is already stored MUST show as it is until the user changes it.

#### Scenario: Add a rating rubric field

- **WHEN** a user clicks "Add field" in the rubric section and configures it as name: "accuracy", type: "rating", min: 1, max: 5
- **THEN** the rubric array in the node's config is updated with the new field

#### Scenario: Set too wide a rating

- **WHEN** a user enters 50100 as the max of a rating whose min is 1
- **THEN** the max stays 50100, and both inputs are marked as invalid with a message that a rating can have at most 10,000 scores

#### Scenario: Too many answers together

- **WHEN** a rubric has a rating of 9,998 scores and a user enters a third option for its choice
- **THEN** the section says that all fields together can have at most 10,000 scores and options

#### Scenario: Move a rating's range

- **WHEN** the user then enters 50000 as the min
- **THEN** both inputs are valid and the message is gone

#### Scenario: Edit display mapping

- **WHEN** a user adds a display entry with label "AI Response" and path "steps.llm.text"
- **THEN** the `display` config is updated to include `{ "AI Response": "steps.llm.text" }`

#### Scenario: Set required reviewers

- **WHEN** a user sets the required reviewers field to 3
- **THEN** the node's `requiredReviewers` config is updated to 3

#### Scenario: Set too many reviewers

- **WHEN** a user enters 250 in the required reviewers field
- **THEN** the node's `requiredReviewers` config is updated to 100

### Requirement: Undo and redo
The builder SHALL keep an undo history of up to 50 snapshots of the nodes, edges, and trigger schema. A snapshot MUST be recorded before each edit: adding, connecting, or deleting nodes and edges, editing a node's config, label, or slug, editing the trigger schema, and pasting. Selecting or deselecting nodes or edges is not an edit: it MUST NOT record a snapshot, clear the redo stack, or mark the pipeline dirty. Undo and redo MUST mark the pipeline dirty. Loading a pipeline MUST clear the history. A new edit after an undo MUST clear the redo stack.

#### Scenario: Undo an edit
- **WHEN** a user adds a node and then presses Mod+Z
- **THEN** the node is removed, the pipeline is marked dirty, and Mod+Shift+Z adds it back

#### Scenario: History limit
- **WHEN** a user makes 60 edits in a row
- **THEN** at most the last 50 edits can be undone

#### Scenario: New edit clears redo
- **WHEN** a user undoes an edit and then changes a node's label
- **THEN** redo has nothing to restore

#### Scenario: Edge selection is not an edit
- **WHEN** a user selects or deselects an edge
- **THEN** no undo snapshot is recorded and the pipeline is not marked dirty

#### Scenario: Node selection is not an edit
- **WHEN** a user selects or deselects a node
- **THEN** no undo snapshot is recorded and the pipeline is not marked dirty

#### Scenario: Selection keeps redo
- **WHEN** a user undoes an edit and then selects a node
- **THEN** Mod+Shift+Z still restores the undone edit

#### Scenario: Reload clears history
- **WHEN** a pipeline is loaded into the builder
- **THEN** there is nothing to undo or redo

### Requirement: Undo and redo shortcuts
The canvas SHALL map Mod+Z (Cmd on macOS, Ctrl elsewhere) to undo and Mod+Shift+Z to redo. The shortcuts MUST match the Z key case-insensitively, so they work whether the browser reports the key as `z` or `Z` (as some do while Shift or Caps Lock is on); whether Shift is held MUST decide between undo and redo. The shortcuts MUST be ignored while focus is in an input, textarea, select, or content-editable element. There are no toolbar buttons for undo or redo.

#### Scenario: Shortcut while typing
- **WHEN** focus is in the node label input and the user presses Mod+Z
- **THEN** the builder's undo is not triggered

#### Scenario: Shortcut on the canvas
- **WHEN** focus is on the canvas and the user presses Mod+Z
- **THEN** the builder undoes the last edit

#### Scenario: Redo reported as upper-case Z
- **WHEN** focus is on the canvas and the user presses Mod+Shift+Z and the browser reports the key as `Z`
- **THEN** the builder redoes the last undone edit

#### Scenario: Undo with Caps Lock on
- **WHEN** focus is on the canvas and the user presses Mod+Z without Shift and the browser reports the key as `Z`
- **THEN** the builder undoes the last edit

### Requirement: Drag edits are not recorded per frame
While nodes are being dragged, the builder SHALL NOT record an undo snapshot for intermediate position updates; at most one snapshot MUST be recorded per drag. That snapshot MUST be recorded when the drag starts, before its first position update is applied, so that it holds the positions from before the drag and a single undo after the drag returns the dragged nodes there. An edit other than a position update made while a drag is in progress MUST still record its own snapshot.

#### Scenario: Long drag
- **WHEN** a user drags a node across the canvas, producing many position updates
- **THEN** the undo history grows by at most one snapshot for the drag

#### Scenario: Undo a drag
- **WHEN** a user drags a node from (0, 0) to (50, 80) and then presses Mod+Z
- **THEN** the node is back at (0, 0) and there is nothing left to undo from the drag

#### Scenario: Drag several nodes at once
- **WHEN** a user drags a selection of two nodes and then presses Mod+Z
- **THEN** both nodes return to their positions from before the drag

#### Scenario: Consecutive drags
- **WHEN** a user drags a node twice and then presses Mod+Z twice
- **THEN** the first undo returns the node to where the second drag started and the second undo to where the first drag started

### Requirement: Copy and paste nodes
Mod+C SHALL copy the selected nodes, never the trigger node, plus the edges whose source and target are both selected. Mod+V SHALL paste them with fresh node and edge IDs, a deep-cloned config, and positions offset by 50px times the paste count on both axes. Pasted nodes MUST become selected and previously selected nodes deselected. Pasting MUST be undoable and mark the pipeline dirty. Both shortcuts MUST be ignored while typing.

A pasted node MUST get a slug that no other node in the graph uses, so the pipeline can still be saved. It SHALL keep its original slug when that slug is free, and otherwise take the first free `<slug>_<n>` for n = 2, 3, …, taking into account the slugs of nodes pasted earlier in the same paste. A node without a slug MUST stay without one. Step references in a pasted node's config (`steps.<ref>` in dot-paths, interpolations and condition expressions, and `["steps"]["<ref>"]` in sandbox code) that name another pasted node by its slug or ID MUST be rewritten to that node's new slug or ID. References to nodes that were not pasted MUST be left unchanged.

#### Scenario: Copy and paste two connected nodes
- **WHEN** a user selects nodes A and B connected by an edge, presses Mod+C, then Mod+V
- **THEN** two new nodes with new IDs appear 50px right and down of A and B, joined by a new edge, and they are selected

#### Scenario: Repeated paste
- **WHEN** the user presses Mod+V a second time
- **THEN** another copy appears offset by 100px from the originals

#### Scenario: Trigger node is never copied
- **WHEN** the trigger node and one step node are selected and the user presses Mod+C then Mod+V
- **THEN** only a copy of the step node is pasted

#### Scenario: Pasted config is independent
- **WHEN** a user edits the config of a pasted node
- **THEN** the original node's config is unchanged

#### Scenario: Edge to unselected node not copied
- **WHEN** node A is selected and connected to unselected node B, and the user copies and pastes
- **THEN** the pasted copy of A has no edge

#### Scenario: Pasted nodes get unique slugs
- **WHEN** a user copies nodes with slugs `generator` and `judge` and presses Mod+V twice
- **THEN** the first copies get the slugs `generator_2` and `judge_2`, the second copies `generator_3` and `judge_3`, and the pipeline saves without a duplicate-slug error

#### Scenario: Slug already in use is skipped
- **WHEN** the graph has nodes with slugs `generator` and `generator_2` and the user copies and pastes the `generator` node
- **THEN** the pasted node gets the slug `generator_3`

#### Scenario: References between pasted nodes follow the new slugs
- **WHEN** a user copies `generator` and `judge`, whose prompt template reads `${steps.generator.text}` and `{{steps.context.text}}`, where `context` is not copied, and pastes them
- **THEN** the pasted judge's prompt template reads `${steps.generator_2.text}` and `{{steps.context.text}}`

### Requirement: Condition expression feedback
The condition config panel SHALL parse the expression on every change with the same parser the step uses, and show the first error with its position under the field. Renaming a branch label MUST update the `sourceHandle` of the node's edges that used the old label.

#### Scenario: Invalid expression
- **WHEN** a user types `steps.judge.object.score >` in the expression field
- **THEN** the field shows an error that an operand is missing at the end of the expression

#### Scenario: Rename a branch
- **WHEN** a user renames the "When true" label from `true` to `pass`
- **THEN** the node's outgoing edges with `sourceHandle` `true` now use `pass`

### Requirement: API request config panel
The API request config panel SHALL show method, URL, headers as key-value rows, a JSON body template (hidden for GET), a timeout, and a "Fail on error status" switch. Header values and the URL MUST offer the organization's secret names, inserting `{{secrets.NAME}}`. The panel MUST warn when the URL is not HTTPS.

#### Scenario: Insert a secret
- **WHEN** a user picks `SEARCH_KEY` from the secret menu in a header value
- **THEN** the value becomes `{{secrets.SEARCH_KEY}}`

#### Scenario: Plain HTTP URL
- **WHEN** a user enters `http://api.example.com`
- **THEN** the panel warns that only HTTPS is allowed outside local development
