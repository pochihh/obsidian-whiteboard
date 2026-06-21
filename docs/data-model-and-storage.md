# Data Model and Storage

Implementation status updated: 2026-06-21

## Folder Model

Example:

```text
Research Topic/
  Research Topic.whiteboard.md
  Main question.md
  Source notes.md
  Concept A.md
  Literature Review/
    Literature Review.whiteboard.md
    Paper 1.md
```

Rules:

- A whiteboard is a Markdown file ending in `.whiteboard.md`.
- The default whiteboard for a folder is folder-name based.
- Default behavior is one primary whiteboard per folder.
- Subfolders with their own `.whiteboard.md` can be represented as sub-whiteboard cards.
- Notes created from a whiteboard are created in the same folder by default.
- The model permits notes outside the folder, but the default UX encourages local notes.

## Whiteboard File Responsibilities

The `.whiteboard.md` file must:

- Open in the plugin's whiteboard view by default.
- Remain readable as Markdown if the plugin is disabled.
- Contain graph-visible links to all note cards.
- Contain graph-visible links for explicit visual connections.
- Store layout metadata in a machine-readable block.
- Store board-level settings in frontmatter.

## Note File Responsibilities

Each note card is a normal `.md` file:

- The card content is rendered through an embedded Obsidian Markdown view.
- The plugin does not add a special title block above the note content.
- A first `# Heading` appears only because it is part of the note.
- If the note has no H1, the plugin does not synthesize one.
- The backing file name is shown in a hover/focus control row.
- Renaming the file is explicit and separate from editing note content.
- Note links remain ordinary Obsidian wikilinks.

Optional reusable note defaults:

```yaml
---
whiteboard_card:
  color: "#df7b7b"
  width: 360
  height: 240
  strokeWidth: 1
  strokeColor: "#e03131"
  strokeStyle: solid
---
```

## Override Model

Storage layers, highest priority first:

1. Card instance overrides in `.whiteboard.md`.
2. Note defaults in `whiteboard_card` frontmatter.
3. Board defaults in `.whiteboard.md`.
4. Global plugin settings.

Rules:

- Position, z-order, explicit edges, edge labels, viewport, and grid state always live in `.whiteboard.md`.
- Card creation does not write note frontmatter.
- Resize, fill, and stroke changes are board-instance overrides by default.
- `Set card style as default` writes the current card width, height, fill color hash, stroke width, stroke color hash, and stroke style into the note's `whiteboard_card` frontmatter.
- Future UI should offer `Clear board override`.

## Markdown Format

Frontmatter example:

```yaml
---
whiteboard: true
whiteboard_version: 2
grid:
  size: 24
  snap: true
  show: true
  style: dot
  line_width: 1
  major_line_width: 1.5
  major_every: 5
  hide_small_below_zoom: 0.55
  canvas_color: "#153e75"
  color: "#9dd6ff"
default_card:
  width: 360
  height: 240
  color: default
  fill_color: default
  stroke_width: 0
  stroke_color: default
  stroke_style: solid
default_edge:
  color: default
  stroke_width: 2
  stroke_style: solid
  label_size: medium
  from_arrowhead: none
  to_arrowhead: arrow
auto_include: off
mention_edges: false
mention_edge_style:
  color: default
  stroke_width: 1.5
  stroke_style: solid
---
```

Human-readable sections:

```markdown
# Research Topic

## Cards

- [[Main question]] ^wb-card-main-question-a1b2c3
- [[Source notes]] ^wb-card-source-notes-b2c3d4

## Connections

- [[Main question]]: expands into [[Concept A]] ^edge-main-concept-a
```

The wikilink is the canonical card path. The block ID is the canonical card identity. This lets Obsidian update links on file rename while the plugin keeps layout stable by card ID.

Layout block:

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
      "fillColor": "#df7b7b",
      "strokeColor": "#e03131",
      "strokeWidth": 1,
      "strokeStyle": "solid",
      "z": 1,
      "mode": "live-preview"
    }
  ],
  "edges": [
    {
      "id": "edge-main-concept-a",
      "from": "wb-card-main-question-a1b2c3",
      "to": "wb-card-concept-a-c3d4e5",
      "label": "expands into",
      "fromArrowhead": "none",
      "toArrowhead": "arrow",
      "style": "solid",
      "color": "#e03131",
      "strokeWidth": 2,
      "labelSize": "medium",
      "graphMode": "whiteboard-only"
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

## TypeScript Shape

```ts
interface WhiteboardModel {
  version: 2;
  filePath: string;
  folderPath: string;
  title: string;
  cards: WhiteboardCard[];
  edges: WhiteboardEdge[];
  viewport: ViewportState;
  settings: BoardSettings;
}

interface WhiteboardCard {
  id: string;
  type: "note" | "whiteboard" | "text" | "media";
  path?: string;
  title?: string;
  x: number;
  y: number;
  z: number;
  width?: number;
  height?: number;
  color?: CardColor;
  fillColor?: string;
  strokeWidth?: number;
  strokeColor?: string;
  strokeStyle?: "solid" | "dashed" | "dotted";
  mode?: "live-preview" | "source" | "preview";
  collapsed?: boolean;
  showTitle?: boolean;
  missing?: boolean;
}

interface WhiteboardEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: "top" | "right" | "bottom" | "left" | "auto";
  toSide?: "top" | "right" | "bottom" | "left" | "auto";
  label?: string;
  fromArrowhead?: "none" | "arrow" | "triangle" | "triangle-outline";
  toArrowhead?: "none" | "arrow" | "triangle" | "triangle-outline";
  style?: "solid" | "dashed" | "dotted";
  color?: string;
  strokeWidth?: number;
  labelSize?: "small" | "medium" | "large" | "xlarge";
  graphMode?: "whiteboard-only" | "source-note-link";
}
```

Legacy `mode: "preview"` values are coerced to Live Preview at runtime.

Edge endpoint semantics:

- `from` and `to` identify stable endpoints and serialization order. They do not define a semantic direction.
- `fromArrowhead` controls the arrowhead type pointing into the `from` card.
- `toArrowhead` controls the arrowhead type pointing into the `to` card.
- `none` means no endpoint arrowhead. `arrow`, `triangle`, and `triangle-outline` are visual endpoint arrowhead styles.
- A single non-`none` endpoint visually marks that end as the destination. Matching non-`none` arrowheads at both endpoints create a bidirectional edge.
- Legacy `directed: true` edge values migrate to `fromArrowhead: "none"` and `toArrowhead: "arrow"`.
- Legacy `directed: false` edge values migrate to both endpoint arrowheads set to `"none"`.

Style persistence:

- Card fill/stroke values are board-instance overrides in `.whiteboard.md`.
- `Set card style as default` can promote a card's current width, height, fill hash, stroke width, stroke color hash, and stroke style into reusable note frontmatter defaults.
- Edge color, stroke width, stroke style, label size, and arrowhead types are board-instance edge fields.
- Canvas color, grid color, grid style, spacing, major interval, line/dot width, fine-grid visibility, and snap/show toggles are board settings.
- Note-link display and style are board settings: `mention_edges` plus `mention_edge_style`.
- Note frontmatter defaults are reusable card size and style defaults. Legacy preset card colors such as `yellow` still parse, but new saved defaults use a concrete color hash.

## Persistence Rule

All user-visible persisted state must be exposed in one of three places:

1. Board-level state in `.whiteboard.md`.
2. Optional note-card defaults in note frontmatter.
3. Global defaults in plugin settings.

The plugin must not persist required board state in IndexedDB, local storage, hidden sidecar files, or private caches.

Allowed caches:

- Ephemeral render caches.
- Derived metadata that can be recomputed from Markdown, frontmatter, metadata cache, or the whiteboard file.
- Obsidian's plugin settings file for global defaults.

## Compatibility

Obsidian compatibility:

- Wikilinks, Markdown links, tags, and frontmatter remain normal.
- Notes can be edited outside the plugin.
- The whiteboard file links to every card note through `## Cards`.
- Explicit visual edges link notes through `## Connections` by default.

JSON Canvas compatibility:

- Do not build import/export in v1.
- Keep names and semantics close to JSON Canvas concepts: nodes/cards, edges, positions, sizes, labels, colors, and groups.

Excalidraw compatibility:

- Do not attempt full scene compatibility in v1.
- Keep styling concepts compatible where practical for later export or embed work.
