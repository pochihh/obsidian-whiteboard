# Obsidian Whiteboard Plugin Spec

Research date: 2026-06-13

## 1. Product thesis

Build a Heptabase-like visual note-taking system inside Obsidian where the primary workflow happens in whiteboards, but the data remains ordinary Markdown notes with ordinary Obsidian links.

The plugin should not be a drawing app first. It should be a note-taking app with spatial organization. Drawing, frames, shapes, and flowchart features can come later, but the first release must make note cards fast enough that the user naturally writes inside the board instead of opening side panes.

## 2. What existing tools teach us

### 2.1 Native Obsidian Canvas

Obsidian Canvas already provides an infinite 2D surface, cards, file embeds, web embeds, groups, move/resize, panning, zooming, and connection lines. It stores data as `.canvas` files using JSON Canvas.

Useful lessons:

- The core interaction model is familiar to Obsidian users.
- JSON Canvas is a good interchange target because it is open, readable, and designed for ownership and interoperability.
- Native Canvas has useful interaction patterns: add cards from right-click, move/resize, connection handles, groups, color, labels, zoom-to-fit, zoom-to-selection.

Gaps for this project:

- Text-only cards do not appear in backlinks unless converted to files.
- Editing is not Heptabase-like: double-clicking and switching state creates friction.
- The board file is `.canvas`, not Markdown, so graph-visible relationships need help.
- It is a general layout tool, not a folder-scoped note-taking system.

Sources:

- Obsidian Canvas help: https://obsidian.md/help/plugins/canvas
- JSON Canvas: https://jsoncanvas.org/

### 2.2 Advanced Canvas

Advanced Canvas extends native Canvas with metadata cache support, frontmatter support, node styles, edge styles, auto file node edges, portals, collapsible groups, presentation mode, z-ordering, search, commands, and graph/backlink integration.

Useful lessons:

- Metadata cache integration is not a nice-to-have. Visual relationships need to participate in Obsidian's link ecosystem.
- Canvas files benefit from frontmatter and properties.
- Node and edge styling should be model-level data, not CSS hacks.
- Portals and "encapsulate selection" map closely to sub-whiteboards.
- Pulling outgoing links/backlinks onto the canvas is a strong workflow.

Gaps for this project:

- It enhances `.canvas`; it does not make the board itself a Markdown note.
- It still follows the native Canvas card interaction model.
- Its scope is broad; this plugin should begin narrower and more opinionated.

Source:

- Advanced Canvas README: https://github.com/Developer-Mike/obsidian-advanced-canvas

### 2.3 Excalidraw for Obsidian

Excalidraw gives Obsidian a mature drawing surface with shapes, handwriting, custom styles, embeds, links, scripting, exports, and visual PKM workflows.

Useful lessons:

- A good canvas tool needs polished visual controls, keyboard shortcuts, export options, and deep local-first behavior.
- Drawing, shapes, arrow routing, color palettes, embeds, and links are valuable later.
- A powerful canvas can become intimidating if all capabilities are exposed up front.

Gaps for this project:

- Excalidraw is drawing-first and canvas-file-first.
- It is optimized around one drawing surface rather than a folder of linked Markdown cards.
- The MVP here should avoid importing the complexity of a full illustration tool.

Source:

- Excalidraw plugin README: https://github.com/zsviczian/obsidian-excalidraw-plugin

### 2.4 Canvas Loom, Cardify, and Canvas Card-Materializer

These plugins point at a common pain: users want to move between text, cards, and files. Canvas Loom splits, merges, sorts, previews, badges, and cleans up Canvas text cards. Cardify materializes blocks into Markdown files. Canvas Card-Materializer materializes Canvas cards into organized Markdown files while preserving connections and colors.

Useful lessons:

- Card materialization should not be an afterthought.
- Sorting cards by visual position is useful for turning a board into a linear document.
- Badges, ordering, and clean layout commands matter once boards become writing systems.

Project decision:

- In this plugin, every primary note card is a Markdown file from the beginning. There should be no "convert to file" tax.

Sources:

- Canvas Loom README: https://github.com/woxin667/Canvas-Loom
- Obsidian community plugin registry: https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json

### 2.5 Canvas Node Linker and node-level linking

Canvas Node Linker copies wikilinks to specific Canvas nodes or groups, using headings or labels as display text. Advanced Canvas supports linking or embedding a single Canvas node.

Useful lessons:

- Stable node/card IDs matter.
- Users need copyable links to visual objects, not just files.
- A future version should support links like `[[My Board.whiteboard#card-id|Card title]]`.

Source:

- Canvas Node Linker README: https://github.com/Mvstro/canvas-node-linker

### 2.6 Link Exploder, Canvas Mindmap, ZettelFlow, and graph-derived boards

The plugin registry includes tools that create canvases from backlinks/outgoing links, make Canvas behave like a mindmap, or manage Zettelkasten flows through Canvas.

Useful lessons:

- "Show linked notes around this card" should be a core command.
- Visual edges and textual links must be kept in sync enough that the board does not become decorative.
- Board creation from an existing note graph is useful, but it should come after manual note-card creation feels excellent.

Source:

- Obsidian community plugin registry: https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json

### 2.7 tldraw, draw.io, Draw in Canvas, and diagram tools

The ecosystem includes separate drawing/diagram tools and drawing overlays. Draw in Canvas stores a drawing layer inside `.canvas` while preserving standard JSON Canvas data.

Useful lessons:

- Drawing should be optional and layered.
- Handwriting and freehand marks should not pollute the note-card data model.
- If a future drawing layer exists, it should be a secondary layer that can be hidden, exported, or ignored.

Sources:

- Draw in Canvas README: https://github.com/xRyul/draw-in-canvas
- Canvas Export README: https://github.com/rmoff/obsidian-canvas-export

### 2.8 Heptabase

Heptabase positions itself around visual knowledge work: whiteboards, cards, bidirectional links, sources, and notes in one connected knowledge base.

Useful lessons:

- The core value is not shape drawing. It is staying in flow while arranging thoughts spatially.
- Cards must feel like notes, not embedded previews.
- The board is the working memory surface.

Source:

- Heptabase homepage: https://heptabase.com/

## 3. Product principles

1. Markdown files are the source of knowledge.
2. The whiteboard file is a Markdown entry point.
3. Every note card is directly editable in place.
4. Spatial layout is metadata, not the content itself.
5. Visual links should create graph-visible Markdown links.
6. Sub-whiteboards should be ordinary folders.
7. The MVP should be narrower than Canvas and Excalidraw, but faster for note creation.
8. Advanced drawing and diagramming features should be layered later, not baked into the first data model.
9. No hidden persisted state. Board state belongs in the `.whiteboard.md` file, note-specific display defaults may live in note frontmatter, and global defaults belong in plugin settings.

## 4. Folder and file model

### 4.1 Folder convention

Example:

```text
Research Topic/
  Research Topic.whiteboard.md
  Main question.md
  Source notes.md
  Concept A.md
  Concept B.md
  Literature Review/
    Literature Review.whiteboard.md
    Paper 1.md
    Paper 2.md
```

Rules:

- A whiteboard is a Markdown file ending in `.whiteboard.md`.
- The default whiteboard for a folder is the file whose basename matches the folder name, for example `Research Topic/Research Topic.whiteboard.md`.
- Default behavior is one primary whiteboard per folder.
- A subfolder that contains a `.whiteboard.md` file can be represented as a sub-whiteboard card.
- Notes created from a whiteboard are created in the same folder as that whiteboard by default.
- A whiteboard can contain notes outside its folder, but the default UX should encourage local notes.

Secondary whiteboards:

- The data model should allow multiple `.whiteboard.md` files in the same folder, for example `Research Topic/Research Topic.whiteboard.md` and `Research Topic/Timeline.whiteboard.md`.
- The folder-name whiteboard is treated as the default board when opening a folder or creating a sub-whiteboard.
- Creating a second whiteboard is not part of the MVP's main flow, but should not be blocked by file format assumptions.
- When secondary whiteboards are supported, creation should be available through registered commands and the Files tab folder context menu.

### 4.2 Whiteboard file responsibilities

The `.whiteboard.md` file must:

- Open in the plugin's whiteboard view by default.
- Remain readable as Markdown if the plugin is disabled.
- Contain graph-visible links to all note cards.
- Contain graph-visible links for visual connections.
- Store layout metadata in a machine-readable block.
- Store board-level settings in frontmatter.

### 4.3 Note file responsibilities

Each note card is a normal `.md` file:

- The card display title is the first level-1 Markdown heading in the note, for example `# My idea`.
- If the note has no level-1 heading, the card falls back to the file basename as display title.
- The card body is the note file content.
- The file name is shown as a smaller metadata/control row when the user hovers the card.
- Editing the visible title updates the first level-1 heading, not the file name.
- Renaming the file is an explicit action from the hover row or context menu.
- Card appearance can use reusable defaults from note frontmatter.
- Note links such as `[[Other Note]]` remain ordinary Obsidian wikilinks.

Recommended optional frontmatter:

```yaml
---
whiteboard_card:
  color: yellow
  width: 360
  height: 240
---
```

The board layout overrides frontmatter for position and instance-specific card settings. Note frontmatter is for defaults that should follow the note across boards.

### 4.4 Card reuse and override model

The plugin must distinguish between a note file and a card instance:

- A note file is reusable content, for example `Concept A.md`.
- A card instance is that note's appearance and role on one specific whiteboard.
- The same note may eventually appear on multiple whiteboards or multiple times on one whiteboard.

Storage layers:

1. Global plugin settings define defaults for all new cards.
2. Note frontmatter defines reusable card defaults for that note.
3. The `.whiteboard.md` layout block defines per-board card-instance overrides.

Precedence:

```text
card instance override in .whiteboard.md
  -> note frontmatter default
  -> board default in .whiteboard.md
  -> global plugin default
```

Examples:

- Position, z-order, explicit edges, and edge labels are always board-instance state and must live in `.whiteboard.md`.
- Card color and typical size may live in `whiteboard_card` frontmatter because they can be meaningful across boards.
- A specific board can override color or size for one card instance without changing the note file.
- Card creation does not write `whiteboard_card` frontmatter.
- If a note has no `whiteboard_card.width` or `whiteboard_card.height`, the first user resize writes those values as note defaults.
- If a note has no `whiteboard_card.color`, the first user color change writes that value as the note default.
- After a note default exists, later resize or color changes on a board write board-instance overrides by default.
- The UI should offer an explicit "set as note default" action for users who want the current size or color to replace the reusable note default.

This model keeps reusable notes clean while still allowing a card to have a stable visual identity across boards.

## 5. Whiteboard Markdown format

### 5.1 Frontmatter

```yaml
---
whiteboard: true
whiteboard_version: 2
grid:
  size: 24
  snap: true
  show: true
default_card:
  width: 360
  height: 240
  color: default
---
```

### 5.2 Human-readable body

The plugin maintains an index section with ordinary wikilinks.

```markdown
# Research Topic

## Cards

- [[Main question]] ^wb-card-main-question-a1b2c3
- [[Source notes]] ^wb-card-source-notes-b2c3d4
- [[Concept A]] ^wb-card-concept-a-c3d4e5
- [[Concept B]] ^wb-card-concept-b-d4e5f6
- [[Literature Review/Literature Review.whiteboard|Literature Review]] ^wb-card-literature-review-e5f6g7

## Connections

- [[Main question]]: expands into [[Concept A]] ^edge-main-concept-a
- [[Concept A]]: contrasts with [[Concept B]] ^edge-concept-a-b
- [[Source notes]]: supports [[Main question]] ^edge-source-main
```

These links are intentionally outside code blocks and comments so Obsidian can index them. The wikilink is the canonical card path, and the block ID is the canonical card identity. This lets Obsidian update links on file rename while the plugin preserves layout by stable card ID.

### 5.3 Machine-readable layout block

The plugin stores layout in an Obsidian comment block near the bottom of the file.

```markdown
%% whiteboard-layout
{
  "version": 2,
  "cards": [
    {
      "id": "wb-card-main-question-a1b2c3",
      "x": 0,
      "y": 0,
      "width": 360,
      "height": 240,
      "color": "yellow",
      "z": 1
    }
  ],
  "edges": [
    {
      "id": "edge-main-concept-a",
      "from": "wb-card-main-question-a1b2c3",
      "to": "wb-card-concept-a-c3d4e5",
      "label": "expands into",
      "style": "solid",
      "directed": true
    }
  ],
  "viewport": {
    "x": 0,
    "y": 0,
    "zoom": 1
  }
}
%%
```

Rationale:

- Frontmatter stays small and user-friendly.
- The card and connection lists keep Obsidian graph behavior natural.
- The JSON block preserves precise coordinates and style, keyed by card ID. It does not repeat note paths.
- If the JSON block is missing or invalid, the plugin can reconstruct a board from the `## Cards` and `## Connections` sections.

### 5.4 Persistence rule

All user-visible settings and persisted state must be exposed in one of three places:

1. Board-level state in the `.whiteboard.md` file.
2. Optional note-card defaults in the note's frontmatter.
3. Global defaults in the plugin settings UI and plugin settings file.

The plugin must not persist hidden board state in IndexedDB, local storage, unlisted sidecar files, or private in-memory caches that are needed to reconstruct the board.

Allowed caches:

- Ephemeral render caches for performance.
- Derived metadata that can be recomputed from Markdown files, frontmatter, Obsidian metadata cache, or the whiteboard file.
- Obsidian's own plugin settings file for global defaults.

Preferred storage:

- Prefer the `.whiteboard.md` file for board membership, coordinates, explicit edges, viewport, grid state, mode state, and per-board or per-instance overrides.
- Use note frontmatter sparingly for note-level display preferences that should follow the note across boards.

## 6. Data model

### 6.1 Board

```ts
interface WhiteboardModel {
  version: 2;
  filePath: string;
  folderPath: string;
  cards: WhiteboardCard[];
  edges: WhiteboardEdge[];
  freeText: WhiteboardText[];
  frames: WhiteboardFrame[];
  viewport: ViewportState;
  settings: BoardSettings;
}
```

### 6.2 Card

```ts
interface WhiteboardCard {
  /** Stable id for this appearance of the card on this board. */
  id: string;
  type: "note" | "whiteboard" | "text" | "media";
  /** Resolved from the canonical wikilink in the Cards section. */
  path?: string;
  /** Optional title override for non-note card types. Note card titles come from the first H1. */
  title?: string;
  x: number;
  y: number;
  z: number;
  width?: number;
  height?: number;
  color?: string;
  collapsed?: boolean;
  showTitle?: boolean;
}
```

For note cards, `width`, `height`, `color`, `collapsed`, and `showTitle` are board-instance overrides when present. If omitted, the renderer resolves them from note frontmatter, board defaults, then global defaults.

MVP card types:

- `note`: editable Markdown file card.
- `whiteboard`: subfolder/sub-whiteboard card that opens another `.whiteboard.md`.
- `text`: canvas-only text element for labels. This is lower priority than note cards.

Later card types:

- `media`: image/PDF/audio/embed card.
- `shape`: flowchart symbol.
- `excalidraw`: embedded drawing fragment.

### 6.3 Edge

```ts
interface WhiteboardEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: "top" | "right" | "bottom" | "left" | "auto";
  toSide?: "top" | "right" | "bottom" | "left" | "auto";
  label?: string;
  directed: boolean;
  style?: "solid" | "dashed" | "dotted";
  color?: string;
  graphMode?: "whiteboard-only" | "source-note-link";
}
```

`graphMode` defaults to `"whiteboard-only"`. In v1, explicit edges update only the `.whiteboard.md` file. A future opt-in source-note link mode may write managed links into source notes, but that must never be the default.

## 7. Core UX requirements

### 7.1 Open whiteboard

When a user opens `*.whiteboard.md`, the plugin opens a custom whiteboard view.

The Markdown source remains accessible through:

- Command: `Whiteboard: Open source Markdown`
- Context menu: `Open as Markdown`
- Setting: default open mode for `.whiteboard.md`

### 7.2 Directly editable note cards

Requirement:

- One click inside a note card body focuses the card editor.
- The user can type immediately.
- Cards default to a Live Preview-like editing mode.
- Users can switch a card between Live Preview, source Markdown, and reading/preview modes, similar to a normal Obsidian note page.
- The card autosaves to the underlying Markdown file.
- The first level-1 heading is shown as the card title.
- The file name is hidden by default and appears as a smaller hover control at the top of the card.

Interaction split:

- Drag the card by empty border, card chrome, or a dedicated drag handle.
- Resize from handles.
- Click content to edit.
- Click the title heading to edit the first `# Heading`.
- Hover the card to reveal the file name and file actions.
- `Esc` exits focused editing but keeps the card selected.
- `Cmd/Ctrl+Enter` opens the note in a normal Obsidian pane.

Implementation note:

- MVP should use an embedded CodeMirror editor per active card, backed by `app.vault.read` and debounced `app.vault.modify`.
- Inactive cards can render Markdown preview for performance.
- A focused card swaps into editor mode.
- Future work can add richer Live Preview behavior if Obsidian APIs allow it cleanly.

Acceptance criteria:

- Creating a card and typing content creates/updates an ordinary `.md` file.
- Editing the card title updates the note's first level-1 heading.
- Renaming the backing file is separate from editing the title.
- The same note can be opened in Obsidian and shows the same content.
- No modal is required for normal card editing.

### 7.3 Move and resize cards

Requirement:

- Drag selected cards around the board.
- Resize selected cards using handles.
- Persist `x`, `y`, `width`, `height`, and `z`.
- Snap to grid by default.
- Hold `Space` or configured modifier to temporarily disable snapping.

Acceptance criteria:

- Reloading Obsidian preserves layout.
- Moving multiple cards preserves relative positions.
- Resizing does not corrupt note content.

### 7.4 Canvas navigation

Requirement:

- Navigation must work well with both mouse and trackpad.
- The plugin should distinguish wheel, drag, and gesture input where the platform exposes enough information.

Mouse defaults:

- Mouse wheel scroll zooms in and out around the pointer.
- If the pointer is hovering a card with scrollable overflow content, mouse wheel scrolls inside that card instead of zooming the canvas.
- Right-click drag pans the canvas when started on empty canvas or non-editable card chrome.
- Middle-click drag or scrollbar drag pans the canvas.
- Left-click drag on empty canvas creates a selection rectangle.
- Left-click drag on a card moves the selected card or selection.

Trackpad defaults:

- Two-finger drag pans the canvas.
- Pinch gesture zooms in and out around the gesture center.
- Tap/click behavior remains focused on selection and editing, not panning.

Keyboard modifiers:

- Space + drag pans the canvas.
- Cmd/Ctrl + `+` zooms in.
- Cmd/Ctrl + `-` zooms out.
- Cmd/Ctrl + `0` zooms to 100%.
- Cmd/Ctrl + `1` zooms to fit.

Implementation notes:

- Prevent browser page scroll while the pointer is over the whiteboard surface.
- Use pointer-centered zoom so users keep spatial context.
- For v1, wheel events over the whiteboard zoom the canvas except when the pointer is hovering a card that has scrollable overflow content.
- Cards shorter than their content show an internal scrollbar.
- Hovering a scrollable card gives wheel events to the card until the pointer leaves the card.
- Store viewport `x`, `y`, and `zoom` in the `.whiteboard.md` layout block.

### 7.5 Create note card with zero friction

Primary flow:

1. Right-click empty canvas.
2. Select `New note card`.
3. A new note is created at the mouse world position.
4. The card is focused in the note body and ready for typing.

Default naming:

- `Untitled.md`
- `Untitled 2.md`
- `Untitled 3.md`

Fast title flow:

- A new blank card starts with a configurable first level-1 heading, defaulting to `# A wonderful new card`.
- After creation, the cursor starts in the note body below the heading.
- The backing file keeps an automatically unique name unless the user explicitly renames it.
- Clicking the heading edits the card title.
- If the user presses `Cmd/Ctrl+R` or uses the hover file row, they can rename the note file.
- Optional setting: prompt for title before card creation.

File creation rules:

- New notes are created beside the active whiteboard.
- If the active whiteboard is a sub-whiteboard, notes are created inside that subfolder.
- If a template is configured, apply it before focusing the editor.

Existing note flow:

- Drag an existing Markdown note from Obsidian onto the whiteboard to add it as a card at the drop position.
- Dropping multiple notes places them near the same drop point with grid-spaced offsets.
- Dropping a note already on the board selects the existing card instead of creating a duplicate.

### 7.6 Create sub-whiteboard

Primary flow:

1. Right-click empty canvas.
2. Select `New sub-whiteboard`.
3. User enters a folder/whiteboard name.
4. Plugin creates a subfolder and a matching `.whiteboard.md`.
5. Plugin adds a sub-whiteboard card at the mouse position.

Example:

```text
Research Topic/
  Research Topic.whiteboard.md
  Methods/
    Methods.whiteboard.md
```

Click behavior:

- Single click selects the card.
- Double click opens the sub-whiteboard.
- `Enter` opens the sub-whiteboard when the card is selected.

### 7.7 Connect cards

Definition:

- A visual edge is the visible connection line between two cards on the whiteboard.
- An explicit edge is a visual edge that the user created or promoted.
- A mention edge is a visual relationship inferred from existing wikilinks inside notes.

Requirement:

- User can drag from one card connector to another card.
- Plugin creates an explicit visual edge.
- Plugin updates the whiteboard Markdown `## Connections` section.
- Edge label is optional and editable.

Default Markdown output:

```markdown
- [[Concept A]]: relates to [[Concept B]]
```

If the edge has a label:

```markdown
- [[Concept A]]: depends on [[Concept B]]
```

Future opt-in source-note link mode:

- The source note receives or updates a managed link block:

```markdown
<!-- whiteboard-links:start -->
- depends on [[Concept B]]
<!-- whiteboard-links:end -->
```

This is not part of the default v1 behavior because cards are reusable across folders and boards, and board-specific visual relationships should not pollute reusable note files.

Terminology for future design:

- Edge-level source-note linking means the user chooses one specific visual edge and writes that one relationship into the source note.
- Board-level source-note linking means the board has a mode where all new explicit edges, or all selected edges, write managed note-to-note links.
- If this is implemented later, start with edge-level explicit actions first. Board-level mode should be an advanced opt-in only.

Graph behavior:

- Default mode creates whiteboard-to-note graph links through the `## Connections` section.
- Explicit visual edges do not create or modify note-to-note links by default.
- Future source-note link mode can create actual note-to-note graph links, but only after explicit user action.

### 7.8 Mentions and inferred relationships

Definition:

- A mention is a wikilink found inside a note card's Markdown body.

Requirements:

- The plugin reads Obsidian metadata cache for outgoing links from visible cards.
- If `Note A` mentions `Note B` and both cards are visible, show a faint mention edge when mention edges are enabled.
- If `Note A` mentions a note not on the board, show it in a `Mentioned notes` command surface.
- User can materialize a mentioned note as a card near the source card.

Mention edge behavior:

- Mention edges are visually distinct from explicit edges.
- They are not written to `## Connections` unless the user promotes them.
- Promoting a mention edge creates an explicit edge.

Commands:

- `Whiteboard: Show mentioned notes for selected card`
- `Whiteboard: Add mentioned notes to board`
- `Whiteboard: Toggle mention edges`
- `Whiteboard: Promote mention edge`

### 7.9 Auto-include folder cards

Requirement:

- A whiteboard can optionally auto-include Markdown notes from its folder.
- This is a per-board setting stored in `.whiteboard.md`, with a global default in plugin settings.
- Auto-included cards are still real card instances once placed; their position is stored in the layout block.

Modes:

- `off`: only explicitly added cards appear.
- `current-folder`: include Markdown notes directly beside the active `.whiteboard.md`.
- `recursive`: future mode for including notes from subfolders too, excluding sub-whiteboard internals by default.

V1 scope:

- Support `off` and `current-folder`.
- Do not support recursive auto-include in v1.
- Do not auto-include notes from sub-whiteboards in v1.

Rules:

- Exclude the `.whiteboard.md` file itself.
- Exclude other `.whiteboard.md` files unless the user enables secondary whiteboard cards.
- Do not duplicate a note that is already represented on the board.
- Do not move existing card instances when new notes are auto-added.
- If a file is deleted or moved away, mark the card as missing before removing it automatically.
- The auto-include scan writes newly added cards into the `.whiteboard.md` layout block so state remains visible.

Positioning logic:

- New auto-included cards are placed in the nearest free grid cells in an insertion zone near the current viewport center.
- If the board is empty, start at world coordinate `(0, 0)`.
- If the board already has cards, start to the right of the current bounding box with a grid-aligned gap.
- Use a deterministic row layout based on sorted file path, default card size, and grid size.
- If the initial placement overlaps existing cards, search right, then down, then start a new row.
- Persist the computed position immediately so the same note does not jump on reload.

Commands:

- `Whiteboard: Auto-add notes from folder`
- `Whiteboard: Toggle auto-include current folder`
- `Whiteboard: Re-scan folder for missing cards`

### 7.10 Grid and alignment

Requirements:

- Show a visual grid behind cards.
- Snap card position and size to grid.
- Provide alignment guides when moving cards near other cards.
- Provide commands to align selected cards.
- Provide keyboard nudging.

Defaults:

- Grid size: 24 px.
- Minor grid opacity adapts to theme.
- Major grid every 5 minor lines.
- Snap enabled.

Commands:

- `Align left`
- `Align center`
- `Align right`
- `Align top`
- `Align middle`
- `Align bottom`
- `Distribute horizontally`
- `Distribute vertically`
- `Tidy selection`
- `Resize selected cards to content`

Keyboard:

- Arrow key: move selected card by 1 grid unit.
- Shift + arrow: move by 5 grid units.
- Cmd/Ctrl + arrow: resize by 1 grid unit.

### 7.11 Card customization

MVP options:

- Show/hide file name.
- Card color.
- Width and height.
- Collapsed state.
- Z-order.

Storage priority:

1. Board layout block for instance-specific settings.
2. Note frontmatter for reusable card defaults.
3. Plugin defaults.

Default write behavior:

- Moving a card always writes to the board layout block.
- Card creation does not write card style frontmatter.
- First resize writes `whiteboard_card.width` and `whiteboard_card.height` if the note has no reusable size default yet.
- First color change writes `whiteboard_card.color` if the note has no reusable color default yet.
- If the corresponding note default already exists, resizing or changing color writes a board-instance override to the layout block.
- The card style menu should include `Set as note default` for size and color, which writes to `whiteboard_card` frontmatter.
- The card style menu should include `Clear board override`, which reveals the note default or global default again.

Reasoning:

- The same note can appear on multiple boards with different spatial roles.
- The note can still carry a reusable visual identity through frontmatter.
- Fresh notes imported from outside the whiteboard gain reusable card defaults only after the user actually styles them.
- A board can intentionally override that identity without mutating the note file.

Future options:

- Border style.
- Fill style.
- Font size.
- Text alignment.
- Flowchart shape.
- Custom CSS class.

### 7.12 Canvas text

MVP position:

- Defer freeform text until note-card workflows are stable, unless needed for labels.

Future:

- Add canvas-only text nodes for annotations.
- Store them in layout JSON.
- Optionally export them into the whiteboard Markdown body.

## 8. Commands

Initial command set:

- `Whiteboard: Create new whiteboard in current folder`
- `Whiteboard: Create new whiteboard in selected folder`
- `Whiteboard: Open current whiteboard`
- `Whiteboard: Open source Markdown`
- `Whiteboard: New note card`
- `Whiteboard: New sub-whiteboard`
- `Whiteboard: Add selected file as card`
- `Whiteboard: Add existing note`
- `Whiteboard: Auto-add notes from folder`
- `Whiteboard: Toggle auto-include current folder`
- `Whiteboard: Re-scan folder for missing cards`
- `Whiteboard: Add linked notes from selected card`
- `Whiteboard: Add backlinks to selected card`
- `Whiteboard: Toggle mention edges`
- `Whiteboard: Toggle grid`
- `Whiteboard: Toggle snap to grid`
- `Whiteboard: Zoom to fit`
- `Whiteboard: Zoom to selection`

Automation requirement:

- Core actions must be registered as Obsidian commands so users can invoke them from hotkeys, command palette, URI workflows, and automation plugins.
- Folder actions must also be exposed from the Files tab context menu.

Files tab context menu:

- Right-click folder: `Create/Open Whiteboard`.
- Right-click folder: `Create Sub-whiteboard`.
- Right-click Markdown file: `Add to Active Whiteboard` when a whiteboard view is active.
- Right-click `.whiteboard.md`: `Open as Whiteboard` and `Open as Markdown`.

## 9. Architecture

### 9.1 Recommended approach

Build a custom Obsidian view for `.whiteboard.md` files instead of patching native Canvas internals.

Rationale:

- The key requirement is direct note editing inside cards.
- Native Canvas APIs are limited and internal behavior can change.
- A custom view allows the Markdown whiteboard file to be the first-class format.
- The syntax should remain compatible with future JSON Canvas import/export, but import/export is not required for v1.

### 9.2 Components

`WhiteboardPlugin`

- Registers file view.
- Registers commands.
- Registers settings tab.
- Handles file-open routing.

`WhiteboardView`

- Owns lifecycle for a single `.whiteboard.md`.
- Loads/parses model.
- Renders board.
- Saves model changes.

`WhiteboardParser`

- Reads frontmatter.
- Reads `## Cards` and `## Connections`.
- Reads `%% whiteboard-layout ... %%`.
- Reconciles Markdown links with layout JSON.
- Serializes updates back to Markdown.

`BoardSurface`

- Handles pan, zoom, pointer/gesture input, coordinate transforms, selection, grid, drag, resize.
- Renders cards and SVG edges.

`CardEditor`

- Loads note content.
- Focuses editor on click.
- Debounced save to vault.
- Handles external file modifications.

`LinkSyncService`

- Updates `## Cards`.
- Updates `## Connections`.
- Optionally writes managed note-to-note link blocks.
- Uses Obsidian metadata cache for mentions and backlinks.

`FileService`

- Creates notes.
- Creates sub-whiteboards.
- Renames notes.
- Resolves paths.

`LayoutService`

- Generates positions for new cards.
- Computes non-overlapping insertion positions for auto-included notes.
- Snaps to grid.
- Tidy layout.
- Keeps layout data future-compatible with JSON Canvas import/export.

`FolderSyncService`

- Scans the whiteboard folder for notes that should be auto-included.
- Excludes whiteboard files and configured ignore patterns.
- Adds missing notes as card instances without moving existing cards.
- Marks missing files for user review before deletion from the board.

### 9.3 Rendering approach

Use layered DOM:

```text
whiteboard-root
  toolbar
  board-viewport
    grid-layer
    edge-layer svg
    card-layer
    overlay-layer
```

Cards are HTML elements positioned by CSS transform:

```css
transform: translate3d(var(--x), var(--y), 0);
width: var(--w);
height: var(--h);
```

Edges are SVG paths in board coordinates, transformed with the viewport.

### 9.4 Performance strategy

MVP target:

- Smooth for 100 cards.
- Usable for 300 cards.
- Gracefully degraded above that.

Techniques:

- Only focused card uses active editor.
- Non-focused cards use rendered Markdown or cached plain text preview.
- Debounce layout saves.
- Batch edge recomputation during drag.
- Virtualize off-screen cards later if needed.

## 10. Compatibility

### 10.1 Obsidian Markdown compatibility

Required:

- Wiki links remain normal.
- Markdown links remain normal.
- Tags remain normal.
- Frontmatter remains normal.
- Notes can be edited outside the plugin.

### 10.2 Obsidian graph behavior

Default graph links:

- Whiteboard file links to every card note through `## Cards`.
- Whiteboard file links to every connected note through `## Connections`.

Optional graph links:

- Source note links to target note through managed link block.

This distinction should be explicit in settings and UI because users may not want automatic note-body changes. Default v1 behavior is whiteboard-only: the relationship belongs to the board, not to the reusable note.

### 10.3 JSON Canvas compatibility

Native Obsidian Canvas uses `.canvas` files based on JSON Canvas. Import/export means translating between this plugin's `.whiteboard.md` format and native `.canvas` files so users are not locked in.

V1 decision:

- Do not build import/export in v1.
- Design the `.whiteboard.md` syntax so future import/export is straightforward.
- Avoid field names and semantics that conflict with JSON Canvas concepts such as nodes, edges, positions, sizes, labels, colors, and groups.

Export:

- `note` cards become JSON Canvas file nodes.
- `text` cards become text nodes.
- `whiteboard` cards become file nodes pointing at `.whiteboard.md`.
- Edges become JSON Canvas edges.
- Groups/frames can become JSON Canvas groups once implemented.

Import:

- File nodes pointing at Markdown become note cards.
- Text nodes can be imported as canvas-only text or materialized as notes.
- Groups become frames when implemented.

### 10.4 Excalidraw compatibility

Near-term:

- Do not attempt full Excalidraw scene compatibility.
- Keep styling concepts compatible where practical: stroke, fill, roughness-like style later, arrow labels, frames.

Future:

- Export selected cards/edges to Excalidraw or JSON Canvas.
- Embed Excalidraw drawings as cards.
- Optional drawing layer stored separately from note-card layout.

## 11. MVP scope

MVP means the plugin is usable for visual note creation and linking, not a full canvas suite.

Must have:

- Detect and open `.whiteboard.md`.
- Create whiteboard file in current folder.
- Render note cards from whiteboard file.
- Right-click empty canvas to create note card at mouse position.
- Directly edit note card content in Live Preview-like mode.
- Use the first level-1 heading as the card title.
- Show the backing file name only on hover.
- Move and resize cards.
- Save and reload layout.
- Visual grid with snap.
- Add existing note as card.
- Connect two cards with an edge.
- Write card links and connection links into whiteboard Markdown.
- Show note file name on card.
- Basic card color.
- Open sub-whiteboard cards.
- Store all board state in the `.whiteboard.md` file.
- Mouse wheel zoom, right-click/middle-click pan, trackpad pan, and pinch zoom.

Should have:

- Mention edge toggle.
- Add mentioned notes to board.
- Add backlinks/outlinks to board.
- Auto-add notes from the whiteboard folder.
- Rename note from card title.
- Alignment commands.

Could have:

- Markdown preview mode per card.
- Card templates.
- Frames.
- Canvas-only text.
- Minimap.

Not in MVP:

- Handwriting.
- Shape library.
- Flowchart symbols.
- Full Excalidraw compatibility.
- JSON Canvas import/export.
- Real-time collaboration.
- AI features.
- Web publishing.
- Mobile-first optimization.

## 12. Implementation milestones

### Milestone 1: Plugin skeleton and file routing

Deliverables:

- Obsidian plugin scaffold.
- Custom view registered for `*.whiteboard.md`.
- Command to create a whiteboard in current folder.
- Source Markdown fallback command.

Acceptance:

- Opening a `.whiteboard.md` shows the custom view.
- Disabling the plugin leaves a readable Markdown file.

### Milestone 2: Board parser and static rendering

Deliverables:

- Parse frontmatter, card list, connection list, and layout block.
- Render note cards with title and preview.
- Render grid.

Acceptance:

- A hand-written whiteboard file displays cards.
- Missing layout gets default positions.

### Milestone 3: Note card creation and editing

Deliverables:

- Right-click create note at cursor.
- Focus the note body immediately in Live Preview-like mode.
- Create or edit the first level-1 heading as the card title.
- Expose the backing file name on hover.
- Debounced save.
- Add link to `## Cards`.
- Add layout record.

Acceptance:

- User can create a card and start typing with no modal.
- The new note starts with the configured default heading.
- The created note is a normal Markdown file in the folder.
- Editing the title updates `# Heading` without renaming the file.

### Milestone 4: Move, resize, snap, and save

Deliverables:

- Drag cards.
- Resize cards.
- Snap to grid.
- Persist layout block.
- Mouse and trackpad navigation defaults.

Acceptance:

- Reload preserves layout.
- Dragging/editing modes do not conflict.
- Mouse wheel zooms, right-click or middle-click pans, trackpad two-finger drag pans, and pinch zooms.

### Milestone 5: Edges and graph-visible connections

Deliverables:

- Edge handles.
- Create/delete edges.
- Edge labels.
- Update `## Connections`.

Acceptance:

- Connecting cards creates a visible edge and Markdown link entry.

### Milestone 6: Sub-whiteboards and mentions

Deliverables:

- Create subfolder whiteboard.
- Open sub-whiteboard card.
- Mention edge toggle.
- Add mentioned notes command.
- Optional auto-include current folder.
- Deterministic placement for auto-included notes.

Acceptance:

- Nested whiteboards work as folder-based boards.
- Note mentions can be surfaced without manually searching.
- Folder notes can be auto-added without moving manually placed cards.

### Milestone 7: Polish and compatibility

Deliverables:

- Alignment commands.
- Card color controls.
- Syntax review for future JSON Canvas import/export.
- Performance pass.

Acceptance:

- The `.whiteboard.md` layout model maps cleanly to JSON Canvas concepts without implementing import/export.
- 100 cards remain smooth enough for daily use.

## 13. Local development and testing

Development setup:

- Use the existing local Obsidian development plugin workflow.
- Test in `/Users/toby/Test Vault`.
- Install the plugin into the test vault with a symbolic link from this repository's build output, not by copying files manually.
- Keep the symlink setup documented in repo scripts once implementation starts.

Expected test vault target:

```text
/Users/toby/Test Vault/.obsidian/plugins/obsidian-whiteboard
```

Testing workflow:

- Build the plugin from this repository.
- Symlink the plugin folder into the test vault plugin directory.
- Enable or reload the plugin in the test vault.
- Use test whiteboard folders inside `/Users/toby/Test Vault` for manual QA.

## 14. Settings

Initial settings:

- Default whiteboard filename mode:
  - Folder name, for example `Research Topic.whiteboard.md`.
  - Fixed name, for example `whiteboard.whiteboard.md`, available as an advanced option.
- Default card width.
- Default card height.
- Default card color.
- Show card heading by default.
- Show backing file name on hover by default.
- Default card edit mode: Live Preview.
- Grid size.
- Show grid.
- Snap to grid.
- Mouse wheel behavior: zoom canvas.
- Right-click drag behavior: pan canvas.
- Middle-click drag behavior: pan canvas.
- Trackpad two-finger behavior: pan canvas.
- Pinch gesture behavior: zoom canvas.
- Auto-include folder notes default: off.
- Auto-include mode default: current-folder.
- Save debounce interval.
- New note template path.
- New note naming pattern.
- New card default heading text, default `A wonderful new card`.
- Edge graph mode: whiteboard-only.
- Mention edges enabled by default.

Future settings:

- Ask before writing managed source-note links.
- Board-level opt-in to managed source-note links.
- Recursive auto-include subfolders.
- Alternate navigation styles, such as wheel pan plus modifier-key zoom.

Global settings rule:

- Plugin settings define global defaults only.
- Any per-board override must be written into the `.whiteboard.md` file.
- Any per-note display default must be written into note frontmatter.
- The settings UI must expose every setting the plugin persists.

## 15. UX decisions and future questions

Resolved decisions:

1. Default whiteboard naming is folder-name based, for example `Research Topic/Research Topic.whiteboard.md`.
2. The MVP assumes one primary whiteboard per folder, while the data model still permits secondary whiteboards later.
3. The card title is the first level-1 heading in the note. Editing the title edits the heading, not the backing file name.
4. The backing file name appears only as a smaller hover control and can be renamed explicitly.
5. Card editing defaults to Live Preview-like mode.
6. Card mode can switch between Live Preview, source Markdown, and reading/preview.
7. Sub-whiteboards open on double click.
8. All persisted state must be visible in `.whiteboard.md`, note frontmatter, or plugin settings.
9. Explicit visual edges update only the whiteboard file by default.
10. New cards start with a configurable heading, default `# A wonderful new card`, and focus the note body by default.
11. Whiteboard creation and card actions are exposed as registered commands for automation.
12. Folder-level actions are exposed through the Files tab context menu.
13. Native Canvas import/export is not part of v1, but the syntax must remain future-compatible.
14. Card style changes seed note frontmatter only when that note has no reusable default yet; otherwise they write board-instance overrides.
15. Auto-including notes from the current whiteboard folder is a configurable v1 feature, with deterministic placement for newly discovered notes.
16. Mouse navigation uses wheel zoom and right-click or middle-click pan.
17. Trackpad navigation uses two-finger pan and pinch zoom.
18. Recursive auto-include is not part of v1.
19. Secondary whiteboards should eventually be created through both registered commands and Files tab folder menus.
20. Mouse wheel zoom is unconditional for v1. Alternate navigation styles can be added later as settings.

Non-blocking future decisions:

1. Source-note link mode is out of v1. If implemented later, start with edge-level explicit actions and consider board-level opt-in after that.
2. Secondary whiteboard management UI can later add board-level tabs if command and folder-menu workflows are not enough.
3. Alternate navigation styles can later support wheel pan plus modifier-key zoom.

## 16. Risks

### 16.1 Multiple embedded editors

Embedding many active editors can be slow and may fight Obsidian assumptions. The MVP should keep only the focused card in active editor mode.

### 16.2 Automatic note modification

Writing edge links into source note bodies is powerful but can surprise users. Default should be whiteboard-only graph-visible links, with source-note link mode opt-in.

### 16.3 Parser drift

The whiteboard file has both human-readable Markdown and machine-readable layout. The parser must reconcile them deterministically.

Rule:

- Layout block controls coordinates and style.
- `## Cards` controls membership when conflict exists.
- `## Connections` controls explicit edge existence when conflict exists.
- Missing layout entries get generated.
- Removed Markdown card links remove cards only after confirmation or through plugin action.

### 16.4 Native Canvas API instability

Do not depend on private native Canvas internals for core behavior. Keep the format compatible with future JSON Canvas import/export, but do not make native Canvas compatibility part of the v1 critical path.

### 16.5 Mobile

Obsidian mobile support is valuable, but direct manipulation, embedded editors, and right-click creation are desktop-first. Mobile should be a later milestone.

### 16.6 Hidden state drift

If board state is stored outside Markdown, backups, sync, review, and manual repair become harder. The plugin must treat hidden state as a bug unless it is a disposable cache that can be regenerated from visible files.

### 16.7 Auto-placement instability

Auto-include should never reflow an existing board without explicit user action. Newly discovered cards must be placed deterministically, persisted immediately, and kept stable on reload.

## 17. Open design direction

The strongest product direction is:

- Board as folder workspace.
- Cards as real Markdown files.
- One-click editing.
- Layout metadata in `.whiteboard.md`.
- Explicit and mention-derived links visible on the board.
- Syntax designed for future JSON Canvas import/export.
- Drawing and diagramming as later optional layers.

This deliberately avoids competing with Excalidraw on drawing. It competes on speed of thought capture and spatial note development inside Obsidian.
