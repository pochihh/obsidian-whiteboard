# Implementation Roadmap

Implementation status updated: 2026-06-21

## Architecture

Build a custom Obsidian view for `.whiteboard.md` files instead of patching native Canvas internals.

Rationale:

- Direct note editing inside cards is the core requirement.
- Native Canvas internals are not the right dependency for this behavior.
- A custom view lets the Markdown whiteboard file be the first-class format.
- The syntax should remain compatible with future JSON Canvas import/export, but import/export is not v1.

## Components

`WhiteboardPlugin`

- Registers file view.
- Registers commands.
- Registers settings tab.
- Handles file-open routing.
- Adds File Explorer context menu actions.

`WhiteboardView`

- Owns lifecycle for one `.whiteboard.md`.
- Loads/parses model.
- Renders board.
- Saves model changes.
- Handles canvas input, selection, menus, drag/drop, and viewport.

`WhiteboardParser`

- Reads frontmatter.
- Reads `## Cards` and `## Connections`.
- Reads `%% whiteboard-layout ... %%`.
- Reconciles Markdown links with layout JSON.
- Serializes updates back to Markdown.

`EmbeddedNoteLeaf`

- Mounts embedded Obsidian Markdown views inside cards.
- Supports Live Preview and Source state.
- Disables pane menu options that do not make sense inside cards.

`LayoutService`

- Generates new card positions.
- Computes non-overlapping positions for auto-included notes.
- Snaps position and size to grid.
- Future: tidy layout and alignment commands.

`LinkSyncService`

- Keeps `## Cards` and `## Connections` graph-visible.
- Uses Obsidian metadata cache for inferred note links.
- Future: materialize mentioned notes, linked notes, and backlinks.

## Rendering Approach

Layered DOM:

```text
whiteboard-root
  toolbar
  board-viewport
    grid background
    note-link svg
    edge-layer svg
    card-layer
    overlay-layer
```

Cards are DOM elements positioned by CSS transform. Edges are SVG paths in board coordinates and transformed with the viewport.

Current performance strategy:

- Preserve embedded Obsidian Markdown views across chrome/layout updates when possible.
- Append newly inserted cards instead of remounting the full board.
- Resize, rename, and local note-frontmatter writes refresh only affected cards when possible.
- Style and canvas-setting changes update cards/edges without remounting embedded note views.
- Debounce board saves.
- Recompute edges during drag without remounting cards.
- Edge SVG uses a viewport viewBox so paths and labels stay crisp while zooming.

Future performance strategy:

- Test 100-card and 300-card boards.
- Add viewport-aware lazy mounting or virtualization only if needed.

## Implemented Scope

- Custom file view and smooth whiteboard file opening.
- Source Markdown fallback.
- Folder and file context menus.
- Board parser and serializer.
- Note card creation.
- Existing note insertion by command, modal, File Explorer, and drag/drop.
- Sub-whiteboard creation and opening.
- Embedded Obsidian Markdown cards.
- Live Preview and Source card modes.
- Card movement, resizing, selection, multi-selection, and deletion.
- Empty created note cleanup on delete.
- Grid, snap, zoom, pan, and keyboard nudging.
- Auto-include current-folder notes.
- Note-link toggle and styling.
- Explicit edge render from existing data.
- Contextual connection anchors and temporary connecting state.
- Explicit edge create/delete, center labels, endpoint dragging, and endpoint arrowhead type controls.
- Multi-select for cards and edges, including mixed card/edge selections.
- Bottom-left style toolbox for card and edge styling.
- Card stroke and fill styling.
- Single-card fit-to-content action.
- Explicit note-default action for card width, height, fill hash, stroke color hash, stroke width, and stroke style.
- Edge stroke color, stroke style, stroke width, label size, and arrowhead type styling.
- Bottom-right floating toolbar with card count, editable zoom percentage, zoom controls, zoom to fit, snap, note links, and canvas settings.
- Board-level canvas color, grid color, grid/dot style, spacing, major interval, line/dot size, and fine-grid visibility.
- Global canvas/card/edge/note-link default settings with live previews.
- Organized canvas/card/multi-card/native-note menus.
- Incremental rendering for common card updates.

## Remaining V1 Work

1. Manual QA and polish for style toolbox, canvas settings, and theme adaptation.
2. Harden embedded Live Preview and Source editing.
3. Expose the stored template path setting in the settings UI.
4. Add commands for mentioned notes, linked notes, and backlinks.
5. Add promote-note-link behavior.
6. Add alignment and tidy commands.
7. Add board override cleanup for reusable note defaults.
8. Performance-test larger boards.

## Milestones

### Milestone 1: Plugin Skeleton and File Routing

Status: implemented.

Delivered:

- Obsidian plugin scaffold.
- Custom view for `.whiteboard.md`.
- Current-folder whiteboard command.
- Source Markdown fallback.
- File Explorer treatment for whiteboard files.

### Milestone 2: Parser and Static Rendering

Status: implemented.

Delivered:

- Frontmatter, card list, connection list, and layout block parsing.
- Note card rendering.
- Grid rendering.
- Rename reconciliation through canonical wikilinks.

### Milestone 3: Note Card Creation and Editing

Status: implemented, with ongoing hardening.

Delivered:

- Right-click create note card.
- Focus note body after creation.
- Embedded Obsidian Markdown rendering.
- Live Preview and Source card modes.
- Hover filename and in-place file rename.
- Debounced save and layout persistence.

### Milestone 4: Move, Resize, Snap, and Save

Status: implemented.

Delivered:

- Drag cards.
- Resize cards.
- Snap to grid.
- Persist layout.
- Mouse and trackpad navigation.
- Multi-card selection and movement.
- Incremental rendering for resize and insertion.

### Milestone 5: Edges and Graph-Visible Connections

Status: implemented for explicit edge creation/editing; note-link materialization is still future work.

Implemented:

- Parse and serialize `## Connections`.
- Render explicit edges already present in the model.
- Render note links when enabled.
- Hide connector anchors during normal note-taking.
- Selected/focused cards show connection anchors.
- Temporary connecting state starts from an anchor and previews the edge to the cursor.
- Destination cards reveal anchors only while connecting.
- Edge create/delete.
- Edge center labels.
- Endpoint dragging.
- Independent endpoint arrowhead types with no semantic direction field.

Planned:

- Promote note link into an explicit edge.

### Milestone 6: Sub-Whiteboards and Mentions

Status: partially implemented.

Implemented:

- Create subfolder whiteboard.
- Open sub-whiteboard card.
- Auto-include current folder.
- Drag existing notes into the board.
- Toggle note links.

Planned:

- Add mentioned notes command.
- Add linked notes command.
- Add backlinks command.

### Milestone 7: Polish and Compatibility

Status: in progress.

Implemented:

- Card color controls.
- Card fill and stroke controls.
- Fit card to content.
- Set card style as default for size, fill hash, stroke color hash, stroke width, and stroke style.
- Edge color, stroke, arrowhead, and label-size controls.
- Note-link stroke color, width, and style controls.
- Shared card/edge style toolbox.
- Canvas appearance and grid settings panel.
- Global defaults UI for canvas, cards, explicit edges, and note links.
- Organized menu behavior.
- Smooth whiteboard opening.
- Reduced unnecessary remounting.
- Cleaned up duplicate/stale tooltip behavior in plugin-owned controls.

Planned:

- Manual QA pass for the new style, canvas, and global-default controls.
- Alignment commands.
- Tidy selection.
- Board override cleanup actions.
- Syntax review for future JSON Canvas import/export.
- Performance pass.

## Risks

### Embedded Editors

Embedding many Obsidian Markdown views can be slow and may fight Obsidian assumptions. The current mitigation is to preserve mounts and avoid full remounts. Future mitigation is lazy mounting or virtualization.

### Automatic Note Modification

Writing edge links into source note bodies can surprise users. Default behavior must remain whiteboard-only graph-visible links.

### Parser Drift

The whiteboard file has both human-readable Markdown and machine-readable layout. Reconciliation rules must stay deterministic:

- Layout block controls coordinates and style.
- `## Cards` controls membership when conflict exists.
- `## Connections` controls explicit edge existence when conflict exists.
- Missing layout entries are generated.
- Removed Markdown card links should remove cards only after confirmation or explicit plugin action.

### Hidden State Drift

If board state is stored outside Markdown, backups, sync, review, and manual repair become harder. Hidden state is a bug unless it is a disposable cache.

### Auto-Placement Instability

Auto-include should never reflow existing boards without explicit user action. Newly discovered cards must be placed, persisted, and kept stable.

### Mobile

Desktop is the v1 target. Mobile interaction should be a later milestone.
