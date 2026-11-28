## MODIFIED Requirements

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
