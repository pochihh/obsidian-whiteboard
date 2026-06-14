import fs from "fs";
import path from "path";
import process from "process";

const vaultPath = process.argv[2] ?? "/Users/toby/Test Vault";
const obsidianDir = path.join(vaultPath, ".obsidian");
const workspacePath = path.join(obsidianDir, "workspace.json");
const qaFolder = path.join(vaultPath, "Whiteboard Plugin QA");
const subFolder = path.join(qaFolder, "Sub Board");

repairWorkspace();
seedWhiteboardQa();

function repairWorkspace() {
  const raw = fs.readFileSync(workspacePath, "utf8");
  const workspace = JSON.parse(raw);
  const hasFiles = JSON.stringify(workspace.left ?? {}).includes('"type":"file-explorer"');

  if (hasFiles) {
    console.log("Files tab already exists.");
    return;
  }

  const backupPath = path.join(obsidianDir, `workspace.whiteboard-backup-${Date.now()}.json`);
  fs.copyFileSync(workspacePath, backupPath);

  if (!workspace.left) {
    workspace.left = {
      id: "whiteboard-left-split",
      type: "split",
      children: [],
      direction: "horizontal",
      width: 300
    };
  }

  if (!Array.isArray(workspace.left.children)) {
    workspace.left.children = [];
  }

  let tabs = workspace.left.children.find((child) => child?.type === "tabs");
  if (!tabs) {
    tabs = {
      id: "whiteboard-files-tabs",
      type: "tabs",
      children: []
    };
    workspace.left.children.unshift(tabs);
  }

  if (!Array.isArray(tabs.children)) {
    tabs.children = [];
  }

  tabs.children.unshift({
    id: `whiteboard-files-${Date.now()}`,
    type: "leaf",
    state: {
      type: "file-explorer",
      state: {
        sortOrder: "alphabetical"
      },
      icon: "lucide-folder-closed",
      title: "Files"
    }
  });
  tabs.currentTab = 0;

  fs.writeFileSync(workspacePath, `${JSON.stringify(workspace, null, 2)}\n`);
  console.log(`Restored Files tab. Backup: ${backupPath}`);
}

function seedWhiteboardQa() {
  fs.mkdirSync(subFolder, { recursive: true });

  writeFile(
    path.join(qaFolder, "README - Whiteboard Manual Test Cases.md"),
    `# Whiteboard Manual Test Cases

Use this folder to test the whiteboard plugin without touching other vault content.

## Files pane recovery

1. Open the vault.
2. Confirm the Files tab is visible in the left sidebar.
3. Open \`Whiteboard Plugin QA.whiteboard.md\`.
4. Expected: the whiteboard opens in the note/workspace area, not inside the Files tab.
5. Expected: \`*.whiteboard.md\` files are visually marked as whiteboard files in the Files tab.

## Whiteboard file opening

1. Close any open \`Whiteboard Plugin QA.whiteboard.md\` tabs.
2. Open \`Whiteboard Plugin QA/Whiteboard Plugin QA.whiteboard.md\` from the Files tab.
3. Expected: it opens directly as a whiteboard, without first rendering the Markdown note.
4. Click the same file in the Files tab several more times.
5. Expected: Obsidian focuses the existing whiteboard tab instead of opening duplicate whiteboard tabs.

## Folder right-click whiteboard creation

1. In the Files tab, right-click \`Whiteboard Plugin QA/Right Click Target\`.
2. Choose \`Create/open whiteboard\`.
3. Expected: \`Right Click Target/Right Click Target.whiteboard.md\` is created and opened as a whiteboard in the note area.

## Existing whiteboard rendering

1. Open \`Whiteboard Plugin QA/Whiteboard Plugin QA.whiteboard.md\`.
2. Expected: five cards render, including the \`Sub Board\` whiteboard card.
3. Expected: two explicit edges render from the \`## Connections\` section.
4. Expected: mention edges can be toggled with the toolbar button.

## Native note card embedding

1. Open \`Whiteboard Plugin QA/Whiteboard Plugin QA.whiteboard.md\`.
2. Click inside a regular note card.
3. Expected: the card becomes selected and the embedded note can be edited in-place without opening a separate Markdown tab.
4. Open the card's three-dot menu and switch between \`Live preview\`, \`Source mode\`, and \`Reading mode\`.
5. Expected: reading mode renders like a native Markdown note preview, and edit modes keep Obsidian editor behavior inside the card.

## Zero-friction note creation

1. Right-click empty canvas space.
2. Choose \`New note card\`.
3. Expected: a new \`Untitled*.md\` note is created in this folder.
4. Expected: the card is focused with the cursor in the note body.

## Selection clearing

1. Click a card so it is selected.
2. Click empty canvas space.
3. Expected: no card remains selected.
4. Click a card again, then press \`Esc\`.
5. Expected: no card remains selected and any active card editor exits.

## Inline card editing

1. Click the \`Question\` card and edit the Markdown directly.
2. Add, remove, or edit the opening \`# Heading\`.
3. Expected: the card renders exactly the note Markdown content. There is no separate title block.
4. Expected: the file name does not change unless renamed from the hover filename.

## Move, resize, and visible state

1. Drag a card and resize it from each side and corner handle.
2. Expected: dragging does not create a duplicate visual copy of the card.
3. Reload the whiteboard.
4. Expected: position and size persist in the \`%% whiteboard-layout ... %%\` block.

## Smooth navigation

1. Use a trackpad two-finger gesture over the canvas.
2. Expected: the canvas pans smoothly without page-scroll bounce.
3. Use a mouse wheel over empty canvas.
4. Expected: the canvas zooms around the pointer.
5. Hover a scrollable card and scroll.
6. Expected: the card content scrolls instead of the canvas zooming.

## Card menu and deletion

1. Hover a card.
2. Expected: the file name appears transparently at the top of the card and the three-dot menu appears at the right with no button background.
3. Click the file name.
4. Expected: file rename happens inline on the filename itself.
5. Create a new card and do not type body content.
6. Use the three-dot menu or \`Delete\` key to delete it.
7. Expected: the card is removed from the board and the empty backing note is moved to trash.
8. Delete a non-empty card.
9. Expected: the card is removed from the board, but the backing note remains in the vault.

## Sub-whiteboard navigation

1. Double-click the \`Sub Board\` card.
2. Expected: \`Sub Board/Sub Board.whiteboard.md\` opens as a whiteboard.
`
  );

  writeFile(
    path.join(qaFolder, "Question.md"),
    `# What should this whiteboard do?

This card links to [[Concept A]] and mentions [[Reusable Card]].

Use this card to test inline note editing from the whiteboard.
`
  );

  writeFile(
    path.join(qaFolder, "Concept A.md"),
    `---
whiteboard_card:
  color: yellow
  width: 380
  height: 260
---
# Concept A

This card has reusable frontmatter defaults.

It links back to [[Question]] so mention edges can be toggled.
`
  );

  writeFile(
    path.join(qaFolder, "Reusable Card.md"),
    `# Reusable Card

This note has no whiteboard frontmatter yet. Resize or recolor it first to test default seeding.
`
  );

  writeFile(
    path.join(qaFolder, "Empty Imported Note.md"),
    `# Empty Imported Note

This represents an existing note that can be auto-added or manually added as a card.
`
  );

  writeFile(
    path.join(subFolder, "Nested idea.md"),
    `# Nested idea

This note lives inside the sub-whiteboard folder.
`
  );

  writeFile(
    path.join(subFolder, "Sub Board.whiteboard.md"),
    `---
whiteboard: true
whiteboard_version: 1
grid:
  size: 24
  snap: true
  show: true
default_card:
  width: 360
  height: 240
  color: default
auto_include: off
mention_edges: false
---
# Sub Board

## Cards

- [[Nested idea]]

## Connections

%% whiteboard-layout
{
  "version": 1,
  "cards": [
    {
      "id": "card-nested-idea",
      "type": "note",
      "path": "Whiteboard Plugin QA/Sub Board/Nested idea.md",
      "x": 0,
      "y": 0,
      "z": 1
    }
  ],
  "edges": [],
  "viewport": {
    "x": 80,
    "y": 80,
    "zoom": 1
  }
}
%%
`
  );

  writeFile(
    path.join(qaFolder, "Whiteboard Plugin QA.whiteboard.md"),
    `---
whiteboard: true
whiteboard_version: 1
grid:
  size: 24
  snap: true
  show: true
default_card:
  width: 360
  height: 240
  color: default
auto_include: off
mention_edges: true
---
# Whiteboard Plugin QA

## Cards

- [[Question]]
- [[Concept A]]
- [[Reusable Card]]
- [[Empty Imported Note]]
- [[Sub Board/Sub Board.whiteboard|Sub Board]]

## Connections

- [[Question]]: expands into [[Concept A]]
- [[Concept A]]: depends on [[Reusable Card]]

%% whiteboard-layout
{
  "version": 1,
  "cards": [
    {
      "id": "card-question",
      "type": "note",
      "path": "Whiteboard Plugin QA/Question.md",
      "x": 0,
      "y": 0,
      "z": 1
    },
    {
      "id": "card-concept-a",
      "type": "note",
      "path": "Whiteboard Plugin QA/Concept A.md",
      "x": 432,
      "y": 0,
      "z": 2
    },
    {
      "id": "card-reusable",
      "type": "note",
      "path": "Whiteboard Plugin QA/Reusable Card.md",
      "x": 864,
      "y": 0,
      "z": 3
    },
    {
      "id": "card-empty-imported",
      "type": "note",
      "path": "Whiteboard Plugin QA/Empty Imported Note.md",
      "x": 0,
      "y": 312,
      "z": 4
    },
    {
      "id": "card-sub-board",
      "type": "whiteboard",
      "path": "Whiteboard Plugin QA/Sub Board/Sub Board.whiteboard.md",
      "title": "Sub Board",
      "x": 432,
      "y": 312,
      "z": 5
    }
  ],
  "edges": [
    {
      "id": "edge-question-concept",
      "from": "card-question",
      "to": "card-concept-a",
      "label": "expands into",
      "directed": true,
      "graphMode": "whiteboard-only"
    },
    {
      "id": "edge-concept-reusable",
      "from": "card-concept-a",
      "to": "card-reusable",
      "label": "depends on",
      "directed": true,
      "graphMode": "whiteboard-only"
    }
  ],
  "viewport": {
    "x": 120,
    "y": 120,
    "zoom": 0.9
  }
}
%%
`
  );

  fs.mkdirSync(path.join(qaFolder, "Right Click Target"), { recursive: true });
  console.log(`Seeded QA whiteboard folder: ${qaFolder}`);
}

function writeFile(filePath, content) {
  fs.writeFileSync(filePath, content);
}
