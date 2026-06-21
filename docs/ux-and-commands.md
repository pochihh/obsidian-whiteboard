# UX and Commands

Implementation status updated: 2026-06-21

## Opening Whiteboards

- Opening `*.whiteboard.md` opens the custom whiteboard view.
- Opening the same whiteboard should reuse the existing tab when possible.
- Source Markdown remains accessible through `Open source Markdown` and the file context menu.
- If the plugin is disabled, the file remains readable Markdown.

## Note Cards

Current behavior:

- One click inside note content focuses the embedded editor at the click position.
- Cards default to Live Preview.
- Cards can switch between Live Preview and Source mode.
- Source mode uses Obsidian's Markdown source state, not a textarea.
- Card-level Reading mode is not supported.
- The full note content is rendered inside the card.
- The plugin does not create a separate title block.
- The backing file name is hidden until hover/focus.
- Rename happens by editing the hover filename in place.

Interaction split:

- Click note content to edit.
- Drag from card background/chrome outside editable note content.
- Resize from handles.
- `Esc` unfocuses editing and clears active state.
- `Cmd/Ctrl+Enter` opens the note in a normal Obsidian pane.

## Creating Cards

New note card flow:

1. Right-click empty canvas.
2. Choose `New note card`.
3. A note is created at the mouse world position.
4. The note starts with the configured default heading, currently `# A new card` by default.
5. Focus moves into the note body.

Default naming:

- `Untitled.md`
- `Untitled 2.md`
- `Untitled 3.md`

Existing note flow:

- Drag an existing Markdown note into the whiteboard.
- Use `Add existing note`.
- Use `Add selected file as card`.
- Right-click a Markdown file while a whiteboard is active and choose `Add to active whiteboard`.

## Sub-Whiteboards

- Right-click empty canvas and choose `New sub-whiteboard`.
- A subfolder and matching `.whiteboard.md` are created.
- A sub-whiteboard card is inserted at the mouse position.
- Double-click opens the sub-whiteboard.

## Selection, Movement, and Resize

Implemented:

- Single click selects a card.
- Cmd/Ctrl-click toggles a card in the current selection.
- Shift-click adds a card to the current selection.
- Click an edge path or label selects an edge.
- Cmd/Ctrl-click toggles cards or edges in the current selection.
- Shift-click adds cards or edges to the current selection.
- Drag-select selects cards and edges in a rectangle.
- Shift-drag-select adds region cards and edges to the current selection.
- Drag selected cards to move them together.
- Resize from edge and corner handles.
- A larger bottom-right resize affordance appears inside the card.
- Delete removes selected cards and explicit edges.
- Empty created notes are moved to trash when their card is deleted.

Current visual decision:

- Connection anchor dots are hidden during normal note-taking.
- Selected or focused cards show connection anchors.
- If multiple cards are selected, all selected cards show anchors.
- There is no persistent connection mode. Connecting is a temporary state entered from an anchor.

## Canvas Navigation

Mouse defaults:

- Wheel zooms around the pointer.
- If hovering a scrollable card, wheel scrolls that card instead.
- Right-click drag pans from empty canvas or non-editable chrome.
- Middle-click drag pans.
- Left-drag on empty canvas creates a selection rectangle.

Trackpad defaults:

- Two-finger drag pans.
- Pinch zooms around the gesture center.

Keyboard:

- Arrow keys move selected cards by one grid unit.
- Shift + arrow moves by five grid units.
- Cmd/Ctrl + `+` zooms in.
- Cmd/Ctrl + `-` zooms out.
- Cmd/Ctrl + `0` zooms to 100%.
- Cmd/Ctrl + `1` zooms to fit.

Floating toolbar:

- Bottom-right status shows the number of cards.
- The current zoom percentage is directly editable between `-` and `+` controls.
- Zoom to fit, snap, note links, and canvas settings are available from the bottom-right toolbar.
- Grid display is configured inside canvas settings instead of as a top-level toolbar button.

Canvas settings:

- Canvas settings open from the bottom-right gear.
- Grid style can be `None`, `Grid`, or `Dot`.
- Canvas color and grid color use compact presets plus a custom color input.
- Grid mode exposes spacing, major interval, line width, and fine-grid visibility.
- Dot mode exposes dot spacing, major interval, dot size, and fine-dot visibility.
- Dot-size presets are scaled one visual step larger than the first implementation.
- Note-link style controls live at the end of canvas settings and cover stroke color, stroke style, and stroke width.
- Snap is a movement/resize behavior only; toggling it does not reflow existing cards.

## Edges and Note Links

Implemented:

- Explicit edge data parses, serializes, and renders when already present.
- `## Connections` creates graph-visible whiteboard-to-note links.
- Note links can be toggled.
- Note links are inferred from Obsidian metadata cache when both endpoint cards are visible.
- Note links render as straight center-to-center lines behind cards and explicit edges.
- Note links remain visually separate from explicit edges and are not hidden when an explicit edge exists between the same cards.
- Selected/focused cards show connection anchors.
- Click or drag from an anchor enters a temporary connecting state with a live preview edge.
- Destination cards reveal anchors while connecting.
- Dropping on a destination anchor uses that exact endpoint.
- Dropping on a card body snaps to the nearest side.
- `Esc`, empty-canvas click, or right-click cancels a pending connection.
- Newly created edges select the involved cards.
- Click an edge path or label to select the edge.
- Cmd/Ctrl-click toggles an edge in a mixed card/edge selection.
- Shift-click adds an edge to the current selection.
- A selected edge shows endpoint handles and a center label affordance.
- Click the center label affordance to edit inline.
- Empty labels render as a small center affordance only while selected.
- Edge labels render as text over a masked cutout in the edge line.
- Edge label edit mode previews the same cutout layout as the final label.
- Drag either endpoint handle to another card or anchor to reconnect it.
- Selected edges can be styled from the bottom-left style toolbox.
- The style toolbox controls edge color, stroke style, stroke width, label size, and each endpoint's arrowhead type.
- Endpoint handles are for dragging/reconnecting; arrowhead state is configured in the toolbox.
- Right-click the edge path or label opens edge actions such as edit label and delete.
- Delete removes selected explicit edges.

Arrow model:

- Edges do not store a semantic direction.
- Each endpoint independently stores an arrowhead type: `none`, `arrow`, `triangle`, or `triangle-outline`.
- A non-`none` endpoint arrowhead always points from the edge into that endpoint's card.
- Showing only one endpoint arrowhead visually marks that end as the destination.
- Showing `none` at both endpoints creates an undirected edge.
- Showing non-`none` arrowheads at both endpoints creates a bidirectional edge.
- Arrowhead editing happens in the selected-edge toolbox, not through a global edge direction toggle.

## Style Toolbox

Current behavior:

- Selecting cards, edges, or a mixed card/edge selection shows the style toolbox at the bottom left.
- Shared stroke controls apply to both selected cards and selected edges.
- If a mixed selection has different values for one property, no option is selected until the user assigns a new value.
- Stroke color uses theme color plus color presets and a custom color input.
- Stroke style supports `None`, `Solid`, `Dashed`, and `Dotted`.
- Stroke width supports `Extra thin`, `Thin`, `Medium`, and `Thick`.
- Edge-only controls include endpoint arrowhead type and label font size.
- Card-only controls include fill color.
- Card fill uses theme/default plus six color presets and a custom color input.
- Card resize, fill, and stroke edits stay as board-instance overrides.
- `Set card style as default` writes current card width, height, fill color hash, stroke width, stroke color hash, and stroke style to the note's `whiteboard_card` frontmatter.
- `Fit card to content` grows a single note card vertically until its content no longer needs internal scrolling.
- Whiteboard-owned tooltips are based on the specific hovered control, not group labels.

Not implemented yet:

- Promoting note links into explicit edges.
- Adding mentioned notes, linked notes, or backlinks as cards.

Default graph mode:

- Explicit visual edges update only the whiteboard file by default.
- Writing managed links into source notes is future opt-in behavior.

## Auto-Include Folder Notes

Implemented modes:

- `off`
- `current-folder`

Rules:

- Exclude the `.whiteboard.md` file itself.
- Exclude other `.whiteboard.md` files unless secondary whiteboard cards are supported later.
- Do not duplicate existing cards.
- Do not move existing cards.
- Persist newly computed positions immediately.

Current placement:

- Scan notes in sorted path order.
- If board is empty, place near the visible viewport origin.
- Otherwise, place to the right of the current bounding box.
- Search right and then down for a grid-aligned non-overlapping position.

## Menus

Canvas menu:

- Opens only on empty canvas when no cards are selected.
- Contains `New note card`, `Add existing note`, `New sub-whiteboard`, and `Import all notes from current folder`.

Single-card menu:

- Opens from the card `...` button.
- Contains open note/whiteboard, Live Preview, Source mode, fit card to content, set card style as default, delete, and a future placeholder.

Multi-card menu:

- Opens from right-clicking while multiple cards are selected.
- Contains selected count, Live Preview, Source mode, delete selected, and a future placeholder.

Native note menu:

- Single-card right-click inside embedded note content is left to Obsidian's editor menu.
- The embedded pane menu with `Readable line length`, `Line numbers`, and `Inline title` is disabled inside cards.

Menu rule:

- Only one whiteboard-owned menu should be open at a time.

## Commands

Implemented:

- `Create board in current folder`
- `Open current board`
- `Open source Markdown`
- `New note card`
- `New sub-board`
- `Add existing note`
- `Add selected file as card`
- `Import all notes from current folder`
- `Toggle auto-include current folder`
- `Toggle mention edges`
- `Toggle grid`
- `Toggle snap to grid`
- `Zoom to fit`
- `Zoom to selection`

Planned:

- `Create board in selected folder`
- `Add linked notes from selected card`
- `Add backlinks to selected card`
- `Show mentioned notes for selected card`
- `Add mentioned notes to board`
- `Promote note link`
- `Align selected cards`
- `Tidy selection`

## Settings

Current settings UI:

- Canvas defaults, with presets and a live preview.
- Card defaults, with size, heading, fill/stroke style, and a live preview.
- Edge defaults, with arrowhead, stroke, label-size controls, and a live preview.
- Note-link defaults, with toggle/stroke controls and a live preview.
- Default whiteboard filename mode.
- Fixed whiteboard filename.
- Default card width.
- Default card height.
- Default card color.
- Default card fill color.
- Default card stroke color, width, and style.
- Default edge stroke color, width, style, endpoint arrowheads, and label size.
- Default note-link stroke color, width, and style.
- Card renderer: Obsidian embed or legacy fallback.
- Default card mode: Live Preview or Source.
- Show backing file on hover.
- New card default heading.
- New note naming pattern.
- Grid size.
- Grid style.
- Minor and major grid line width.
- Fine-grid visibility threshold.
- Canvas color.
- Grid color.
- Show grid.
- Snap to grid.
- Auto-include folder notes.
- Note links.
- Save debounce.

Stored settings still needing UI exposure:

- New note template path.

Future settings:

- Alternate navigation styles.
- Managed source-note link behavior.
- Recursive auto-include.
- Whiteboard-wide reading/presentation mode.
