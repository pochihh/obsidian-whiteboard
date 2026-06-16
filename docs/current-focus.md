# Current Focus Progress

Last updated: 2026-06-14

This is the single working progress record. Use it for what is true in the current build, what is actively being hardened, and what should happen next.

## Current Focus

Stabilize embedded Obsidian note cards inside the whiteboard.

The current target is a Heptabase-like note card experience:

- Card content is the note itself, mounted as an embedded Obsidian Markdown view.
- Default card mode is Live Preview.
- Source mode is available per card through the card menu.
- Per-card Reading mode is removed. If Reading mode returns, it should be whiteboard-wide.
- There is no special title block. Any `# Heading` is ordinary note content.
- The backing file name appears only in the hover/focus row and is renamed separately.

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
- Mention edges can be toggled for visible note-to-note wikilinks.
- Explicit edge data parses, serializes, and renders when present.
- Connection UX direction is settled as contextual anchors, not a persistent toolbar mode.
- Selected/focused cards show connection anchors. Multi-selected cards all show anchors.
- Starting from an anchor enters a temporary connecting state with a live preview edge and destination anchors.
- Edge arrows are independent endpoint toggles. There is no semantic edge direction field.
- Explicit edges can be created from anchors, selected, deleted, labeled inline, reconnected by endpoint dragging, and edited from edge menus.
- Selected edges show a floating toolbox for color and endpoint arrow toggles.
- Empty-canvas click, right-click, or `Esc` cancels a pending connection.

## Current Gaps

- Source mode needs manual QA inside cards after embedded view-state hardening.
- Embedded note editing needs performance testing with many cards.
- Add-mentioned-notes, add-linked-notes, and add-backlinks commands are not implemented.
- Promoting inferred mention edges into explicit edges is not implemented.
- Alignment and tidy commands are not implemented.
- Card style actions for `Set as note default` and `Clear board override` are not implemented.
- Stored settings for new note template path and naming pattern still need settings UI exposure.
- Large-board virtualization is not implemented.

## Next Steps

1. Harden Live Preview and Source mode editing in embedded note cards.
2. Add settings UI for new note template path and new note naming pattern.
3. Add command surfaces for mentioned notes, backlinks, and outlinks.
4. Add promote-mention-edge behavior.
5. Add alignment and tidy commands that never automatically reflow existing boards.
6. Add card style actions for note defaults and board override cleanup.
7. Performance-test many embedded note cards before adding virtualization.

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
