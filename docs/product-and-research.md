# Product and Research

Research date: 2026-06-13
Implementation notes updated: 2026-06-21

## Product Direction

The goal is a Heptabase-like note-taking experience inside Obsidian:

- Whiteboards are the main workspace.
- Cards are real Markdown notes.
- Spatial organization helps thinking without trapping content in a proprietary canvas.
- Obsidian links, backlinks, graph, tags, and frontmatter should continue to work naturally.

The plugin should start narrower than Obsidian Canvas and Excalidraw. The first release should make note creation, editing, linking, and layout excellent before adding drawing tools.

## Product Principles

1. Markdown files are the source of knowledge.
2. The whiteboard file is a Markdown entry point.
3. Every note card is directly editable in place.
4. Spatial layout is metadata, not the content itself.
5. Visual links should create graph-visible Markdown links.
6. Inferred note links from ordinary wikilinks should stay visually distinct from explicit whiteboard edges.
7. Sub-whiteboards should be ordinary folders.
8. The MVP should be narrower than Canvas and Excalidraw, but faster for note creation.
9. Drawing and diagramming features should be layered later.
10. No hidden persisted state.

## Lessons From Existing Tools

### Native Obsidian Canvas

Useful lessons:

- Users already understand infinite canvas navigation, cards, files, groups, colors, labels, zoom-to-fit, and connections.
- JSON Canvas is a good future interchange target.

Gaps for this plugin:

- Canvas files are not Markdown entry points.
- Text cards are not ordinary notes unless converted.
- Editing has more friction than the desired Heptabase-like flow.

Sources:

- https://obsidian.md/help/plugins/canvas
- https://jsoncanvas.org/

### Advanced Canvas

Useful lessons:

- Metadata cache integration and graph/backlink integration matter.
- Node and edge styles should be model-level data.
- Portals and encapsulation map well to sub-whiteboards.
- Pulling outgoing links and backlinks onto a canvas is a strong workflow.

Gap:

- It extends `.canvas`; it does not make the board itself a Markdown note.

Source:

- https://github.com/Developer-Mike/obsidian-advanced-canvas

### Excalidraw for Obsidian

Useful lessons:

- Mature canvas tools need polished controls, shortcuts, exports, styling, embeds, and robust file opening behavior.
- Its embedded-note behavior is a useful reference for cards that should behave like real notes.

Gap:

- Excalidraw is drawing-first and canvas-file-first.

Source:

- https://github.com/zsviczian/obsidian-excalidraw-plugin

### Card Materialization Plugins

Canvas Loom, Cardify, and Canvas Card-Materializer show that users want to move between cards and files.

Project decision:

- Every primary note card is a Markdown file from the beginning. There should be no "convert to file" tax.

Sources:

- https://github.com/woxin667/Canvas-Loom
- https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json

### Node-Level Linking and Graph-Derived Boards

Canvas Node Linker, Link Exploder, Canvas Mindmap, and related tools point to future needs:

- Stable card IDs.
- Copyable links to visual objects.
- Commands to add linked notes, backlinks, and mentioned notes.
- Mention-derived visual edges that can be promoted to explicit edges.
- User-facing copy should prefer "note links" for inferred wiki-link edges and "edges" for explicit whiteboard connections.

Source:

- https://github.com/Mvstro/canvas-node-linker

### Drawing and Diagram Tools

tldraw, draw.io integrations, Draw in Canvas, and Canvas Export show that drawing should be optional and layered.

Future direction:

- Handwriting, frames, shapes, flowchart symbols, and freeform drawing should be separate layers or card types, not core note-card state.

Sources:

- https://github.com/xRyul/draw-in-canvas
- https://github.com/rmoff/obsidian-canvas-export
