## ADDED Requirements

### Requirement: Undo and redo
The builder SHALL keep an undo history of up to 50 snapshots of the nodes, edges, and trigger schema. A snapshot MUST be recorded before each edit: adding, connecting, or deleting nodes and edges, editing a node's config, label, or slug, editing the trigger schema, and pasting. Undo and redo MUST mark the pipeline dirty. Loading a pipeline MUST clear the history. A new edit after an undo MUST clear the redo stack.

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

#### Scenario: Reload clears history
- **WHEN** a pipeline is loaded into the builder
- **THEN** there is nothing to undo or redo

### Requirement: Undo and redo shortcuts
The canvas SHALL map Mod+Z (Cmd on macOS, Ctrl elsewhere) to undo and Mod+Shift+Z to redo. The shortcuts MUST be ignored while focus is in an input, textarea, select, or content-editable element. There are no toolbar buttons for undo or redo.

#### Scenario: Shortcut while typing
- **WHEN** focus is in the node label input and the user presses Mod+Z
- **THEN** the builder's undo is not triggered

#### Scenario: Shortcut on the canvas
- **WHEN** focus is on the canvas and the user presses Mod+Z
- **THEN** the builder undoes the last edit

### Requirement: Drag edits are not recorded per frame
While nodes are being dragged, the builder SHALL NOT record an undo snapshot for intermediate position updates; at most one snapshot MUST be recorded when the drag ends.

#### Scenario: Long drag
- **WHEN** a user drags a node across the canvas, producing many position updates
- **THEN** the undo history grows by at most one snapshot for the drag

### Requirement: Copy and paste nodes
Mod+C SHALL copy the selected nodes, never the trigger node, plus the edges whose source and target are both selected. Mod+V SHALL paste them with fresh node and edge IDs, a deep-cloned config, and positions offset by 50px times the paste count on both axes. Pasted nodes MUST become selected and previously selected nodes deselected. Pasting MUST be undoable and mark the pipeline dirty. Both shortcuts MUST be ignored while typing.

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
