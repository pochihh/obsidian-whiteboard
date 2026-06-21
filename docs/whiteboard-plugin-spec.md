# Obsidian Whiteboard Plugin Spec

Research date: 2026-06-13
Implementation status updated: 2026-06-21

This is the short entry point. Detailed reference material lives in the split docs listed in [README](./README.md). Ongoing progress lives only in [Current Focus](./current-focus.md).

## Product Thesis

Build a Heptabase-like visual note-taking system inside Obsidian where the primary workflow happens in whiteboards, while the underlying knowledge remains ordinary Markdown notes with ordinary Obsidian links.

The plugin is note-taking first, not drawing first. Drawing, frames, shapes, and flowchart tools can come later after note cards feel fast and dependable.

## Core Principles

1. Markdown files are the source of knowledge.
2. A `.whiteboard.md` file is the board entry point.
3. Every note card is directly editable in place.
4. Spatial layout is metadata, not note content.
5. Visual links should be graph-visible through Markdown links in the whiteboard file.
6. Sub-whiteboards are ordinary folders with their own `.whiteboard.md`.
7. No hidden persisted state. Board state lives in `.whiteboard.md`, note display defaults may live in note frontmatter, and global defaults live in plugin settings.

## Current V1 Shape

- Whiteboard files use the `.whiteboard.md` suffix.
- The default whiteboard for a folder is folder-name based, for example `Research Topic/Research Topic.whiteboard.md`.
- Opening a whiteboard opens a custom view, with source Markdown still accessible.
- Notes created from a whiteboard are ordinary Markdown files in the same folder by default.
- Cards render note content directly through embedded Obsidian Markdown views.
- There is no special title block. A first `# Heading` is just note content.
- Card modes are Live Preview and Source.
- Per-card Reading mode is intentionally removed. Any Reading mode should be whiteboard-wide later.
- The backing file name is shown only in the hover/focus row and can be renamed there.
- Layout, membership, viewport, grid state, explicit edges, and board overrides are persisted in the `.whiteboard.md` file.
- Explicit edges use independent endpoint arrowhead types, not a semantic direction field.
- Cards and explicit edges have board-instance styling controls.
- Canvas appearance, grid details, and inferred note-link styling are board-level settings.
- Global defaults now cover canvas, cards, explicit edges, and note links with live previews.

## Implemented User Surface

- Create/open whiteboards from commands and folder context menu.
- Right-click empty canvas to create a note card.
- Add existing notes through command, modal, File Explorer menu, or drag/drop.
- Create and open sub-whiteboards.
- Move, resize, select, multi-select, delete, zoom, pan, and snap cards.
- Toggle snap and note links from the floating toolbar.
- Edit zoom percentage directly from the floating toolbar.
- Configure canvas color, grid color, grid/dot style, spacing, major interval, line/dot size, and fine-grid visibility from canvas settings.
- Configure note-link color, stroke style, and stroke width from canvas settings or global defaults.
- Create explicit edges from selected/focused card anchors.
- Select, multi-select, label, reconnect, style, choose endpoint arrowhead types, and delete explicit edges.
- Select cards and edges together and apply shared stroke styling from one toolbox.
- Style cards with stroke color, stroke width, stroke style, and fill color.
- Configure reusable card, edge, note-link, and canvas defaults in plugin settings.
- Show card menu from `...` or right-clicking a multi-selection.
- Keep native Obsidian editor context menu inside card note content.
- Disable embedded pane menu options that do not make sense inside cards.

## Remaining V1 Work

- Harden embedded Live Preview and Source mode editing.
- Finish style/canvas UI polish after manual QA.
- Add settings UI for the stored template path setting.
- Add mentioned-note, linked-note, and backlink materialization commands.
- Add promote-note-link behavior.
- Add alignment and tidy commands.
- Add board override cleanup for reusable note defaults.
- Performance-test many embedded cards and add lazy mounting if needed.

## Reference

- [Product and Research](./product-and-research.md)
- [Data Model and Storage](./data-model-and-storage.md)
- [UX and Commands](./ux-and-commands.md)
- [Implementation Roadmap](./implementation-roadmap.md)
- [Current Focus](./current-focus.md)
