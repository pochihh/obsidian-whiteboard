# UX and Commands

Implementation status updated: 2026-06-14

## Opening Whiteboards

- Opening `*.whiteboard.md` opens the custom whiteboard view.
- Opening the same whiteboard should reuse the existing tab when possible.
- Source Markdown remains accessible through `Whiteboard: Open source Markdown` and the file context menu.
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
4. The note starts with the configured default heading.
5. Focus moves into the note body.

Default naming:

- `Untitled.md`
- `Untitled 2.md`
- `Untitled 3.md`

Existing note flow:

- Drag an existing Markdown note into the whiteboard.
- Use `Whiteboard: Add existing note`.
- Use `Whiteboard: Add selected file as card`.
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
- Drag-select selects cards in a rectangle.
- Shift-drag-select adds region cards to the current selection.
- Drag selected cards to move them together.
- Resize from edge and corner handles.
- A larger bottom-right resize affordance appears inside the card.
- Delete removes selected cards.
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

## Edges and Mentions

Implemented:

- Explicit edge data parses, serializes, and renders when already present.
- `## Connections` creates graph-visible whiteboard-to-note links.
- Mention edges can be toggled.
- Mention edges are inferred from Obsidian metadata cache when both endpoint cards are visible.
- Selected/focused cards show connection anchors.
- Click or drag from an anchor enters a temporary connecting state with a live preview edge.
- Destination cards reveal anchors while connecting.
- Dropping on a destination anchor uses that exact endpoint.
- Dropping on a card body snaps to the nearest side.
- `Esc`, empty-canvas click, or right-click cancels a pending connection.
- Newly created edges select the involved cards.
- Click an edge path or label to select the edge.
- A selected edge shows endpoint handles and a center label affordance.
- Click the center label affordance to edit inline.
- Empty labels render as a small center affordance only while selected.
- Drag either endpoint handle to another card or anchor to reconnect it.
- Selected edges show a floating toolbox near the edge midpoint.
- The toolbox controls edge color and each endpoint's arrow visibility.
- Endpoint handles are for dragging/reconnecting; arrow state is configured in the toolbox.
- Right-click the edge path or label opens edge actions such as edit label and delete.
- Delete removes the selected edge.

Arrow model:

- Edges do not store a semantic direction.
- Each endpoint independently stores whether an arrowhead is visible.
- An endpoint arrow always points from the edge into that endpoint's card.
- Showing only one endpoint arrow visually marks that end as the destination.
- Showing neither endpoint creates an undirected edge.
- Showing both endpoint arrows creates a bidirectional edge.
- Arrow editing happens in the selected-edge toolbox, not through a global edge direction toggle.

Not implemented yet:

- Promoting mention edges.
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
- Contains `New note card`, `Add existing note`, `New sub-whiteboard`, and `Auto-add notes from folder`.

Single-card menu:

- Opens from the card `...` button.
- Contains open note/whiteboard, Live Preview, Source mode, delete, and a future placeholder.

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

- `Whiteboard: Create new whiteboard in current folder`
- `Whiteboard: Open current whiteboard`
- `Whiteboard: Open source Markdown`
- `Whiteboard: New note card`
- `Whiteboard: New sub-whiteboard`
- `Whiteboard: Add existing note`
- `Whiteboard: Add selected file as card`
- `Whiteboard: Auto-add notes from folder`
- `Whiteboard: Toggle auto-include current folder`
- `Whiteboard: Re-scan folder for missing cards`
- `Whiteboard: Toggle mention edges`
- `Whiteboard: Toggle grid`
- `Whiteboard: Toggle snap to grid`
- `Whiteboard: Zoom to fit`
- `Whiteboard: Zoom to selection`

Planned:

- `Whiteboard: Create new whiteboard in selected folder`
- `Whiteboard: Add linked notes from selected card`
- `Whiteboard: Add backlinks to selected card`
- `Whiteboard: Show mentioned notes for selected card`
- `Whiteboard: Add mentioned notes to board`
- `Whiteboard: Promote mention edge`
- `Whiteboard: Align selected cards`
- `Whiteboard: Tidy selection`

## Settings

Current settings UI:

- Default whiteboard filename mode.
- Fixed whiteboard filename.
- Default card width.
- Default card height.
- Default card color.
- Card renderer: Obsidian embed or legacy fallback.
- Default card mode: Live Preview or Source.
- Show backing file on hover.
- New card default heading.
- Grid size.
- Show grid.
- Snap to grid.
- Auto-include folder notes.
- Mention edges.
- Save debounce.

Stored settings still needing UI exposure:

- New note template path.
- New note naming pattern.

Future settings:

- Alternate navigation styles.
- Managed source-note link behavior.
- Recursive auto-include.
- Whiteboard-wide reading/presentation mode.
