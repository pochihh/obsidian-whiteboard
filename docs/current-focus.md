# Current Focus Progress

Last updated: 2026-06-21

This is the single working progress record. Use it for what is true in the current build, what is actively being hardened, and what should happen next.

## Current Focus

Polish and document the card, edge, note-link, canvas, and global-default styling experience after the embedded note-card baseline.

The current target is a Heptabase-like visual note-taking surface:

- Card content is the note itself, mounted as an embedded Obsidian Markdown view.
- Default card mode is Live Preview.
- Source mode is available per card through the card menu.
- Per-card Reading mode is removed. If Reading mode returns, it should be whiteboard-wide.
- There is no special title block. Any `# Heading` is ordinary note content.
- The backing file name appears only in the hover/focus row and is renamed separately.
- Cards and explicit edges share a compact styling toolbox when selected.
- Note links are inferred from wikilinks between visible cards and have one board-level style.
- Canvas settings live in a bottom-right floating settings panel.
- Global defaults have settings sections with live previews for canvas, card, explicit edge, and note-link defaults.

## Implemented Now

- `.whiteboard.md` files open in a custom whiteboard view.
- Opening the same whiteboard behaves like a native file and reuses the existing tab when possible.
- Source Markdown remains available through command and file menu.
- Folder context menu can create/open a default folder whiteboard.
- Folder context menu can create a sub-whiteboard.
- Whiteboard files have a special File Explorer treatment without replacing the Files tab.
- Right-click empty canvas can create a note card at the mouse position.
- Existing Markdown notes can be added from command, modal, File Explorer menu, or drag/drop.
- Dropped notes are inserted at the drop position.
- New cards default to `# A new card`, configurable from global card defaults.
- Note cards use embedded Obsidian Markdown views by default.
- Card mode supports Live Preview and Source.
- Embedded Markdown pane menu options like `Readable line length`, `Line numbers`, and `Inline title` are disabled inside cards.
- Single-card right-click inside note content is left to Obsidian's native editor context menu.
- Canvas menu, card menu, multi-card menu, and native editor menu are separated.
- Only one whiteboard-owned menu is open at a time.
- Card `...` menu supports open note/whiteboard, Live Preview, Source mode, and delete.
- Multi-card menu supports mode changes and delete.
- Mode menus only show the useful conversion action when selected note cards share one mode. Mixed Live Preview/Source selections show both actions.
- Cards can be moved, resized, selected, multi-selected, and deleted.
- Cmd/Ctrl-click toggles a card in the selection.
- Shift-click adds a card to the selection.
- Drag-select selects a region.
- Empty created notes are trashed when their card is deleted.
- Resize and new-card insertion avoid remounting all cards.
- Rename and local frontmatter writes refresh only affected cards when possible.
- Grid display, snap, keyboard nudging, zoom, pan, and trackpad navigation are in place.
- Auto-add current-folder notes is implemented.
- Note links can be toggled for visible note-to-note wikilinks.
- Note links render as straight center-to-center lines behind cards and explicit edges.
- Note-link style supports stroke color, stroke width, and stroke style.
- Explicit edge data parses, serializes, and renders when present.
- Connection UX direction is settled as contextual anchors, not a persistent toolbar mode.
- Selected/focused cards show connection anchors. Multi-selected cards all show anchors.
- Starting from an anchor enters a temporary connecting state with a live preview edge and destination anchors.
- Edge arrowheads are independent endpoint type settings. There is no semantic edge direction field.
- Explicit edges can be created from anchors, selected, deleted, labeled inline, reconnected by endpoint dragging, and edited from edge menus.
- Cards and edges can be selected together.
- Drag-select includes cards and edges.
- Selected cards and edges show a bottom-left style toolbox.
- Shared stroke controls apply to cards and edges together.
- Card styling supports stroke color, stroke width, stroke style, and fill color.
- Single note-card menu supports fitting the card height to its content.
- Single note-card menu supports setting size, fill color hash, stroke width, stroke color hash, and stroke style as note defaults.
- Resize, card fill, and card stroke edits remain board-instance overrides unless explicitly saved as note defaults.
- Edge styling supports color, stroke width, stroke style, label size, and independent endpoint arrowhead types.
- Edge labels render without a visible chip by masking the edge behind the text.
- Edge label editing uses the same in-place visual treatment as the final label.
- Edge SVG rendering uses a viewport viewBox so edges stay crisp when zoomed.
- The bottom-right floating toolbar shows card count, zoom controls with direct percentage input, zoom to fit, snap, note links, and canvas settings.
- Canvas settings support canvas color, grid color, grid/dot style, spacing, major interval, line/dot size, and fine-grid visibility.
- Dot-size presets are intentionally one visual step larger than the original implementation.
- Canvas and style color controls use compact default-plus-six palettes and custom color inputs.
- Global settings expose canvas defaults, card defaults, edge defaults, and note-link defaults with live previews that reuse the real whiteboard visual primitives where practical.
- Global settings expose the new note naming pattern.
- Whiteboard-owned tooltips use actual control labels only; duplicate custom tooltip layers were removed.
- Empty-canvas click, right-click, or `Esc` cancels a pending connection.

## Current Gaps

- Source mode needs continued manual QA inside cards after embedded view-state hardening.
- Card, edge, note-link, canvas, and global default controls need more manual QA across light/dark themes.
- `Clear board override` is not implemented.
- Style presets, text object styling, and frame styling are not implemented.
- Embedded note editing needs performance testing with many cards.
- Add-mentioned-notes, add-linked-notes, and add-backlinks commands are not implemented.
- Promoting inferred note links into explicit edges is not implemented.
- Alignment and tidy commands are not implemented.
- Stored setting for new note template path still needs settings UI exposure.
- Large-board virtualization is not implemented.

## Next Steps

1. Manually QA the current styling, canvas-settings, and global-defaults surfaces in Obsidian after reload.
2. Harden remaining card, edge, note-link, and settings-preview details that feel off in real use.
3. Add board override cleanup for card defaults.
4. Harden Live Preview and Source mode editing in embedded note cards.
5. Add settings UI for new note template path.
6. Add command surfaces for mentioned notes, backlinks, and outlinks.
7. Add promote-note-link behavior.
8. Add alignment and tidy commands that never automatically reflow existing boards.
9. Performance-test many embedded note cards before adding virtualization.

## Testing Notes

- Test vault path: `/Users/toby/Test Vault`.
- Install through the existing symlink workflow.
- Do not operate the user's Obsidian app from automation. Ask the user to reload and test manually.

## Recent Doc Split

The old monolithic `whiteboard-plugin-spec.md` was split into focused docs:

- `whiteboard-plugin-spec.md`: concise entry point.
- `product-and-research.md`: product direction and related-tool lessons.
- `data-model-and-storage.md`: storage format and data model.
- `ux-and-commands.md`: current and planned user interactions.
- `implementation-roadmap.md`: architecture, milestones, risks, and remaining work.
