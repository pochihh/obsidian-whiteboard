import {
  Component,
  FileView,
  type MarkdownFileInfo,
  MarkdownRenderer,
  MarkdownView,
  Menu,
  Notice,
  normalizePath,
  setIcon,
  TAbstractFile,
  TFile,
  TFolder,
  type WorkspaceLeaf
} from "obsidian";
import type WhiteboardPlugin from "../../main";
import { DEFAULT_SETTINGS } from "../../settings";
import type { BoardSettings, CardColor, GridStyle, NoteDocument, WhiteboardCard, WhiteboardEdge, WhiteboardModel } from "../../types";
import { VIEW_TYPE_WHITEBOARD } from "../../types";
import { boardBounds, cardSize, findOpenPosition, snapPoint, snapSize, type Point, type Size } from "./layout";
import { parseNoteDocument, serializeNoteDocument } from "./markdown";
import { EmbeddedNoteLeafManager, type EmbeddedNoteFocusPoint } from "./embedded-note-leaf";
import { createEmptyWhiteboardContent, parseWhiteboard, serializeWhiteboard, syncModelLinksFromWhiteboardMarkdown } from "./parser";
import {
  basename,
  defaultWhiteboardPathForFolder,
  ensureFolder,
  getFile,
  isMarkdownFile,
  isWhiteboardPath,
  joinVaultPath,
  makeCardId,
  makeEdgeId,
  parentPath,
  resolveWikiTarget,
  sanitizeFileName,
  uniqueMarkdownPath,
  whiteboardTitleFromPath
} from "./path";
import { NoteSuggestModal, TextInputModal } from "./modals";

type DragState =
  | {
      kind: "move";
      cardId: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      cardOrigins: Array<{
        cardId: string;
        startX: number;
        startY: number;
      }>;
      moved: boolean;
      editOnClick: boolean;
    }
  | {
      kind: "resize";
      cardId: string;
      handle: ResizeHandle;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      startWidth: number;
      startHeight: number;
      moved: boolean;
    }
  | {
      kind: "connect";
      fromCardId: string;
      fromSide: ConnectionSide;
      previousPendingFromId: string | null;
      previousPendingFromSide: ConnectionSide | null;
      startClientX: number;
      startClientY: number;
      currentClientX: number;
      currentClientY: number;
      targetCardId: string | null;
      targetSide: ConnectionSide | null;
      moved: boolean;
    }
  | {
      kind: "edge-endpoint";
      edgeId: string;
      endpoint: EdgeEndpoint;
      movingCardId: string;
      movingSide: ConnectionSide;
      fixedCardId: string;
      fixedSide: ConnectionSide;
      anchorClientX: number;
      anchorClientY: number;
      startClientX: number;
      startClientY: number;
      currentClientX: number;
      currentClientY: number;
      targetCardId: string | null;
      targetSide: ConnectionSide | null;
      moved: boolean;
    }
  | {
      kind: "pan";
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: "select";
      startClientX: number;
      startClientY: number;
      currentClientX: number;
      currentClientY: number;
      addToSelection: boolean;
      initialSelection: string[];
      moved: boolean;
    };

type ResizeHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
type CardEditMode = "live-preview" | "source";
type ConnectionSide = "top" | "right" | "bottom" | "left";
type EdgeEndpoint = "from" | "to";

interface RenderedEdge {
  id?: string;
  from: string;
  to: string;
  label?: string;
  mention?: boolean;
  fromSide?: ConnectionSide | "auto";
  toSide?: ConnectionSide | "auto";
  fromArrow?: boolean;
  toArrow?: boolean;
  color?: string;
}

type DroppedFile = File & { path?: string };

const EDGE_ENDPOINT_EFFECTIVE_RADIUS = 40;
const EDGE_LABEL_FONT_SIZE = 12;
const EDGE_LABEL_LINE_HEIGHT = 1.1;
const EDGE_LABEL_MAX_WIDTH = 160;
const EDGE_LABEL_MIN_WIDTH = 18;
const EDGE_LABEL_MIN_HEIGHT = 18;
const EDGE_LABEL_PADDING_X = 8;
const EDGE_LABEL_PADDING_Y = 3;
const DEFAULT_GRID_COLOR = "#808080";
const EDGE_COLOR_OPTIONS: Array<{ label: string; value: string | null; swatch: string | null }> = [
  { label: "Theme color", value: null, swatch: null },
  { label: "Red", value: "#e03131", swatch: "#e03131" },
  { label: "Orange", value: "#f08c00", swatch: "#f08c00" },
  { label: "Yellow", value: "#f2c94c", swatch: "#f2c94c" },
  { label: "Green", value: "#2f9e44", swatch: "#2f9e44" },
  { label: "Blue", value: "#1c7ed6", swatch: "#1c7ed6" },
  { label: "Purple", value: "#7950f2", swatch: "#7950f2" }
];

export class WhiteboardView extends FileView {
  readonly plugin: WhiteboardPlugin;

  private model: WhiteboardModel | null = null;
  private lastBoardContent: string | null = null;
  private readonly embeddedNoteLeaves: EmbeddedNoteLeafManager;
  private notes = new Map<string, NoteDocument>();
  private renderScope: Component | null = null;
  private rootEl: HTMLElement | null = null;
  private viewportEl: HTMLElement | null = null;
  private stageEl: HTMLElement | null = null;
  private cardLayerEl: HTMLElement | null = null;
  private edgeSvgEl: SVGSVGElement | null = null;
  private edgeOverlayEl: HTMLElement | null = null;
  private edgeToolboxLayerEl: HTMLElement | null = null;
  private selectionBoxEl: HTMLElement | null = null;
  private cardElements = new Map<string, HTMLElement>();
  private cardChromeScopes = new Map<string, Component>();
  private cardConnectorScopes = new Map<string, Component>();
  private selectedCardIds = new Set<string>();
  private activeEditorCardId: string | null = null;
  private pendingFocusCardId: string | null = null;
  private pendingFocusPoint: EmbeddedNoteFocusPoint | null = null;
  private renamingCardId: string | null = null;
  private pendingRenameCardId: string | null = null;
  private pendingEdgeFromId: string | null = null;
  private pendingEdgeFromSide: ConnectionSide | null = null;
  private selectedEdgeId: string | null = null;
  private editingEdgeLabelId: string | null = null;
  private pendingEdgeLabelFocusId: string | null = null;
  private readonly edgeMarkerId = `whiteboard-arrowhead-${Math.random().toString(36).slice(2)}`;
  private edgePreviewEl: SVGPathElement | null = null;
  private mountingEmbeddedCardIds = new Set<string>();
  private dragState: DragState | null = null;
  private boardSaveTimer: number | null = null;
  private noteSaveTimers = new Map<string, number>();
  private noteDraftVersions = new Map<string, number>();
  private noteSaveChains = new Map<string, Promise<void>>();
  private localNoteMetadataWriteVersions = new Map<string, number>();
  private localNoteMetadataWriteVersion = 0;
  private boardDiskSyncTimer: number | null = null;
  private pendingWheelPan = { x: 0, y: 0 };
  private pendingWheelZoomDelta = 0;
  private pendingWheelZoomPoint: { x: number; y: number } | null = null;
  private wheelFrame: number | null = null;
  private activeMenu: Menu | null = null;
  private activeMenuCleanup: (() => void) | null = null;
  private canvasSettingsPanelEl: HTMLElement | null = null;
  private canvasSettingsButtonEl: HTMLElement | null = null;
  private spaceDown = false;
  private suppressNextContextMenu = false;

  constructor(leaf: WorkspaceLeaf, plugin: WhiteboardPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.embeddedNoteLeaves = new EmbeddedNoteLeafManager(plugin.app);
    this.containerEl.addClass("whiteboard-view-container");
    this.contentEl.addClass("whiteboard-view-content");
    this.registerEvent(this.app.vault.on("modify", (file) => this.handleVaultModify(file)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.handleVaultRename(file, oldPath)));
    this.registerEvent(this.app.vault.on("delete", (file) => this.handleVaultDelete(file)));
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, _editor, info) => this.handleEmbeddedEditorMenu(menu, info)));
  }

  private get selectedCardId(): string | null {
    const selected = this.selectedCardIds.values().next();
    return selected.done ? null : selected.value;
  }

  private set selectedCardId(cardId: string | null) {
    const hadSelectedEdge = Boolean(this.selectedEdgeId || this.editingEdgeLabelId);
    this.selectedCardIds.clear();
    if (cardId) {
      this.selectedCardIds.add(cardId);
    }
    this.selectedEdgeId = null;
    this.editingEdgeLabelId = null;
    this.pendingEdgeLabelFocusId = null;
    if (hadSelectedEdge) {
      this.renderEdges();
    }
  }

  getViewType(): string {
    return VIEW_TYPE_WHITEBOARD;
  }

  getDisplayText(): string {
    return this.file ? whiteboardTitleFromPath(this.file.path) : "Whiteboard";
  }

  getIcon(): string {
    return "layout-dashboard";
  }

  onPaneMenu(menu: Menu, _source: string): void {
    super.onPaneMenu(menu, _source);
    menu.addItem((item) => {
      item.setTitle("Open source Markdown").setIcon("file-code-2").onClick(() => {
        void this.openSourceMarkdown();
      });
    });
  }

  async onLoadFile(file: TFile): Promise<void> {
    await this.loadFile(file);
  }

  async onUnloadFile(): Promise<void> {
    await this.flushAllSaves();
  }

  async onClose(): Promise<void> {
    await this.flushAllSaves();
    this.clearBoardDiskSyncTimer();
    this.closeActiveMenu();
    this.closeCanvasSettingsPanel();
    this.unloadRenderScope();
    this.embeddedNoteLeaves.destroy();
    this.containerEl.removeClass("whiteboard-view-container");
    this.contentEl.removeClass("whiteboard-view-content");
    this.contentEl.empty();
  }

  async loadFile(file: TFile): Promise<void> {
    if (this.file && this.file.path !== file.path) {
      await this.flushAllSaves();
    }
    this.file = file;
    const content = await this.app.vault.read(file);
    this.lastBoardContent = content;
    this.model = parseWhiteboard(content, file.path, this.plugin.settings);
    await this.loadNotes();

    if (this.model.settings.autoInclude === "current-folder") {
      await this.autoAddFolderNotes(false);
    }

    this.render();
  }

  async openSourceMarkdown(): Promise<void> {
    if (!this.file) {
      return;
    }
    await this.flushAllSaves();
    await this.plugin.openSourceMarkdown(this.file);
  }

  private handleVaultModify(file: TAbstractFile): void {
    if (!(file instanceof TFile) || !this.file || !this.model) {
      return;
    }

    if (file.path === this.file.path) {
      this.scheduleBoardDiskSync();
      return;
    }

    const cardPathChanged = this.model.cards.some((card) => card.path === file.path && card.type === "note");
    if (!cardPathChanged) {
      return;
    }

    if (this.localNoteMetadataWriteVersions.has(file.path)) {
      this.localNoteMetadataWriteVersions.delete(file.path);
      void this.reloadNote(file.path).then(() => this.refreshCardsForPath(file.path));
      return;
    }

    const activePath = this.activeEditorCardId ? this.findCard(this.activeEditorCardId)?.path : null;
    if (file.path !== activePath) {
      void this.reloadNote(file.path).then(() => this.render());
    } else if (this.model.settings.mentionEdges) {
      this.scheduleEdgeRedraw();
    }
  }

  private handleVaultRename(file: TAbstractFile, oldPath: string): void {
    if (!this.model) {
      return;
    }

    const newPath = file.path;
    if (this.file?.path === oldPath && file instanceof TFile) {
      this.file = file;
      this.model.filePath = file.path;
      this.model.folderPath = parentPath(file.path);
      this.scheduleBoardDiskSync();
    }

    let changed = false;
    const renamedCardIds: string[] = [];
    for (const card of this.model.cards) {
      const renamedPath = this.renamedPath(card.path, oldPath, newPath);
      if (!renamedPath) {
        continue;
      }
      if (card.type === "note") {
        this.moveNotePathState(card.path as string, renamedPath);
      }
      card.path = renamedPath;
      card.type = isWhiteboardPath(renamedPath) ? "whiteboard" : "note";
      card.missing = false;
      changed = true;
      renamedCardIds.push(card.id);
    }

    if (changed) {
      this.normalizeSelectionAfterModelSync();
      this.scheduleBoardSave();
      if (this.renamingCardId && renamedCardIds.length === 1 && renamedCardIds[0] === this.renamingCardId) {
        const renamedCard = this.findCard(this.renamingCardId);
        if (renamedCard) {
          this.refreshCardChrome(renamedCard);
        }
      } else {
        this.render();
      }
    }
  }

  private handleVaultDelete(file: TAbstractFile): void {
    if (this.file?.path === file.path) {
      this.file = null;
      this.model = null;
      this.lastBoardContent = null;
      this.clearBoardDiskSyncTimer();
      this.render();
      return;
    }

    if (!this.model) {
      return;
    }

    let changed = false;
    for (const card of this.model.cards) {
      if (!this.pathDeleted(card.path, file.path)) {
        continue;
      }
      if (card.path && card.type === "note") {
        this.clearNotePathState(card.path);
      }
      card.missing = true;
      changed = true;
    }

    if (changed) {
      this.render();
    }
  }

  private scheduleEdgeRedraw(): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win) {
      this.renderEdges();
      return;
    }
    win.setTimeout(() => this.renderEdges(), 120);
  }

  async createNoteCardAt(point?: Point): Promise<void> {
    if (!this.file || !this.model) {
      return;
    }

    const baseName = this.plugin.settings.newNoteNamingPattern.trim() || "Untitled";
    const notePath = await uniqueMarkdownPath(this.app, this.model.folderPath, baseName);
    const noteContent = await this.newNoteContent();
    const noteFile = await this.app.vault.create(notePath, noteContent);
    const existingIds = new Set(this.model.cards.map((card) => card.id));
    const position = snapPoint(point ?? this.viewportCenterWorldPoint(), this.model.settings, true);
    const card: WhiteboardCard = {
      id: makeCardId(notePath, existingIds),
      type: "note",
      path: notePath,
      x: position.x,
      y: position.y,
      z: this.nextZ(),
      mode: this.plugin.settings.defaultEditMode
    };

    this.model.cards.push(card);
    this.selectedCardId = card.id;
    this.activeEditorCardId = card.id;
    this.pendingFocusCardId = card.id;
    this.notes.set(notePath, parseNoteDocument(notePath, await this.app.vault.read(noteFile)));
    await this.saveBoardNow();
    this.renderNewCards([card]);
  }

  async addExistingFileCard(file: TFile, point?: Point): Promise<void> {
    if (!this.model || !isMarkdownFile(file) || isWhiteboardPath(file.path)) {
      return;
    }

    if (this.model.cards.some((card) => card.path === file.path)) {
      new Notice("Note is already on this whiteboard.");
      return;
    }

    const existingIds = new Set(this.model.cards.map((card) => card.id));
    const position = snapPoint(point ?? findOpenPosition(this.model.cards, this.model.settings, this.model.viewport), this.model.settings, true);
    const card: WhiteboardCard = {
      id: makeCardId(file.path, existingIds),
      type: "note",
      path: file.path,
      x: position.x,
      y: position.y,
      z: this.nextZ()
    };

    this.model.cards.push(card);
    this.notes.set(file.path, parseNoteDocument(file.path, await this.app.vault.read(file)));
    this.selectedCardId = card.id;
    await this.saveBoardNow();
    this.renderNewCards([card]);
  }

  async addDroppedFileCards(files: TFile[], point: Point): Promise<void> {
    if (!this.model) {
      return;
    }

    this.clearBoardDiskSyncTimer();
    await this.syncBoardFromDisk();
    if (!this.model) {
      return;
    }

    const candidates = files.filter((file) => isMarkdownFile(file) && file.path !== this.file?.path);
    if (candidates.length === 0) {
      new Notice("Drop a Markdown note to add it to this whiteboard.");
      return;
    }

    const existingByPath = new Map(this.model.cards.filter((card) => card.path).map((card) => [card.path as string, card]));
    const existingIds = new Set(this.model.cards.map((card) => card.id));
    const seen = new Set<string>();
    let added = 0;
    let selectedCardId: string | null = null;
    const addedCards: WhiteboardCard[] = [];

    for (const file of candidates) {
      if (seen.has(file.path)) {
        continue;
      }
      seen.add(file.path);

      const existing = existingByPath.get(file.path);
      if (existing) {
        selectedCardId = existing.id;
        continue;
      }

      const position = snapPoint(
        {
          x: point.x + added * this.model.settings.gridSize,
          y: point.y + added * this.model.settings.gridSize
        },
        this.model.settings,
        true
      );
      const card: WhiteboardCard = {
        id: makeCardId(file.path, existingIds),
        type: isWhiteboardPath(file.path) ? "whiteboard" : "note",
        path: file.path,
        title: isWhiteboardPath(file.path) ? basename(file.path) : undefined,
        x: position.x,
        y: position.y,
        z: this.nextZ() + added
      };

      this.model.cards.push(card);
      addedCards.push(card);
      if (card.type === "note") {
        this.notes.set(file.path, parseNoteDocument(file.path, await this.app.vault.read(file)));
      }
      selectedCardId = card.id;
      added += 1;
    }

    if (selectedCardId) {
      this.selectedCardId = selectedCardId;
      this.activeEditorCardId = null;
      this.pendingFocusCardId = null;
    }

    if (added === 0) {
      this.applySelectionClasses();
      new Notice("That note is already on this whiteboard.");
      return;
    }

    await this.saveBoardNow();
    this.renderNewCards(addedCards);
  }

  openAddExistingNoteModal(point?: Point): void {
    if (!this.model) {
      return;
    }
    const existingPaths = new Set(this.model.cards.map((card) => card.path).filter((path): path is string => !!path));
    new NoteSuggestModal(this.app, existingPaths, async (file) => this.addExistingFileCard(file, point)).open();
  }

  openSubWhiteboardModal(point?: Point): void {
    new TextInputModal(this.app, "New sub-whiteboard", "Methods", "New whiteboard", async (name) => {
      await this.createSubWhiteboard(name, point);
    }).open();
  }

  async createSubWhiteboard(name: string, point?: Point): Promise<void> {
    if (!this.file || !this.model) {
      return;
    }

    const folderName = sanitizeFileName(name);
    const subfolderPath = joinVaultPath(this.model.folderPath, folderName);
    await ensureFolder(this.app, subfolderPath);

    const boardPath = defaultWhiteboardPathForFolder(
      subfolderPath,
      this.plugin.settings.fixedWhiteboardFilename,
      "folder-name"
    );
    let boardFile = getFile(this.app, boardPath);
    if (!boardFile) {
      boardFile = await this.app.vault.create(boardPath, createEmptyWhiteboardContent(boardPath, this.plugin.settings));
    }

    if (this.model.cards.some((card) => card.path === boardFile?.path)) {
      await this.plugin.openWhiteboardFile(boardFile);
      return;
    }

    const existingIds = new Set(this.model.cards.map((card) => card.id));
    const position = snapPoint(point ?? findOpenPosition(this.model.cards, this.model.settings, this.model.viewport), this.model.settings, true);
    const card: WhiteboardCard = {
      id: makeCardId(boardFile.path, existingIds),
      type: "whiteboard",
      path: boardFile.path,
      title: folderName,
      x: position.x,
      y: position.y,
      z: this.nextZ()
    };
    this.model.cards.push(card);
    await this.saveBoardNow();
    this.renderNewCards([card]);
  }

  async autoAddFolderNotes(showNotice = true): Promise<void> {
    if (!this.file || !this.model) {
      return;
    }

    const folder = this.file.parent;
    if (!(folder instanceof TFolder)) {
      return;
    }

    const existingPaths = new Set(this.model.cards.map((card) => card.path).filter((path): path is string => !!path));
    const candidates = folder.children
      .filter((child): child is TFile => isMarkdownFile(child) && !isWhiteboardPath(child.path))
      .sort((a, b) => a.path.localeCompare(b.path));

    let added = 0;
    const addedCards: WhiteboardCard[] = [];
    const existingIds = new Set(this.model.cards.map((card) => card.id));
    for (const candidate of candidates) {
      if (existingPaths.has(candidate.path)) {
        continue;
      }
      const position = findOpenPosition(this.model.cards, this.model.settings, this.model.viewport);
      const card: WhiteboardCard = {
        id: makeCardId(candidate.path, existingIds),
        type: "note",
        path: candidate.path,
        x: position.x,
        y: position.y,
        z: this.nextZ()
      };
      this.model.cards.push(card);
      addedCards.push(card);
      this.notes.set(candidate.path, parseNoteDocument(candidate.path, await this.app.vault.read(candidate)));
      existingPaths.add(candidate.path);
      added += 1;
    }

    if (added > 0) {
      await this.saveBoardNow();
      this.renderNewCards(addedCards);
    }

    if (showNotice) {
      new Notice(added === 1 ? "Added 1 note." : `Added ${added} notes.`);
    }
  }

  async toggleAutoIncludeCurrentFolder(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.autoInclude = this.model.settings.autoInclude === "current-folder" ? "off" : "current-folder";
    if (this.model.settings.autoInclude === "current-folder") {
      await this.autoAddFolderNotes(false);
    }
    await this.saveBoardNow();
    this.render();
  }

  async toggleMentionEdges(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.mentionEdges = !this.model.settings.mentionEdges;
    await this.saveBoardNow();
    this.renderEdges();
    this.updateToolbarControls();
  }

  private clearPendingConnection(): void {
    this.pendingEdgeFromId = null;
    this.pendingEdgeFromSide = null;
    this.hideConnectionPreview();
  }

  async toggleGrid(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.gridShow = !this.model.settings.gridShow;
    await this.saveBoardNow();
    this.applyViewport();
    this.updateToolbarControls();
  }

  async toggleSnap(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.gridSnap = !this.model.settings.gridSnap;
    await this.saveBoardNow();
    this.updateToolbarControls();
  }

  zoomToFit(): void {
    if (!this.model || !this.viewportEl) {
      return;
    }
    const bounds = boardBounds(this.model.cards, this.model.settings);
    const rect = this.viewportEl.getBoundingClientRect();
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);
    const zoom = Math.min(1.6, Math.max(0.25, Math.min((rect.width - 120) / width, (rect.height - 120) / height)));
    this.model.viewport.zoom = Number.isFinite(zoom) ? zoom : 1;
    this.model.viewport.x = rect.width / 2 - (bounds.minX + width / 2) * this.model.viewport.zoom;
    this.model.viewport.y = rect.height / 2 - (bounds.minY + height / 2) * this.model.viewport.zoom;
    this.applyViewport();
    this.scheduleBoardSave();
  }

  async setSelectedCardColor(color: CardColor): Promise<void> {
    if (!this.model || this.selectedCardIds.size === 0) {
      return;
    }
    for (const card of this.selectedCards()) {
      const note = card.path ? this.notes.get(card.path) : undefined;
      if (card.type === "note" && card.path && note && !note.defaults.color) {
        await this.updateNoteCardDefaults(card.path, { color });
        card.color = undefined;
        await this.reloadNote(card.path);
      } else {
        card.color = color;
      }
    }
    await this.saveBoardNow();
    this.render();
  }

  private render(): void {
    this.captureActiveEditorDraft();
    this.unloadRenderScope();
    this.contentEl.empty();
    this.canvasSettingsPanelEl = null;
    this.canvasSettingsButtonEl = null;

    if (!this.file || !this.model) {
      this.contentEl.createDiv({ cls: "whiteboard-empty", text: "Open a .whiteboard.md file." });
      return;
    }

    const scope = new Component();
    this.renderScope = scope;
    scope.load();

    this.rootEl = this.contentEl.createDiv({ cls: "whiteboard-root" });
    this.rootEl.tabIndex = 0;

    this.viewportEl = this.rootEl.createDiv({ cls: "whiteboard-viewport" });
    this.edgeSvgEl = createSvgElement(this.contentEl, "svg");
    this.edgeSvgEl.addClass("whiteboard-edge-layer");
    this.edgeSvgEl.setAttr("preserveAspectRatio", "none");
    this.viewportEl.appendChild(this.edgeSvgEl);
    this.stageEl = this.viewportEl.createDiv({ cls: "whiteboard-stage" });
    this.cardLayerEl = this.stageEl.createDiv({ cls: "whiteboard-card-layer" });
    this.selectionBoxEl = this.stageEl.createDiv({ cls: "whiteboard-selection-box" });
    this.edgeOverlayEl = this.viewportEl.createDiv({ cls: "whiteboard-edge-overlay-layer" });
    this.edgeToolboxLayerEl = this.viewportEl.createDiv({ cls: "whiteboard-edge-toolbox-layer" });
    this.renderFloatingToolbar(scope, this.viewportEl);

    this.applyViewport();
    this.renderCards(scope);
    this.renderEdges();
    this.registerSurfaceEvents(scope);
    this.applySelectionClasses();
  }

  private renderFloatingToolbar(scope: Component, root: HTMLElement): void {
    if (!this.model) {
      return;
    }

    const toolbar = root.createDiv({ cls: "whiteboard-floating-toolbar" });
    scope.registerDomEvent(toolbar, "pointerdown", (event) => event.stopPropagation());
    scope.registerDomEvent(toolbar, "contextmenu", (event) => event.stopPropagation());
    const status = toolbar.createDiv({ cls: "whiteboard-floating-toolbar-status" });
    status.setText(`${this.model.cards.length} cards`);
    this.addToolbarButton(scope, toolbar, "maximize", "Zoom to fit", () => this.zoomToFit());
    this.addToolbarButton(scope, toolbar, "magnet", "Toggle snap", () => this.toggleSnap(), {
      action: "snap",
      active: this.model.settings.gridSnap
    });
    this.addToolbarButton(scope, toolbar, "message-square-more", "Toggle mention edges", () => this.toggleMentionEdges(), {
      action: "mention-edges",
      active: this.model.settings.mentionEdges
    });
    this.canvasSettingsButtonEl = this.addToolbarButton(scope, toolbar, "settings", "Canvas settings", () => this.toggleCanvasSettingsPanel(scope, root), {
      action: "canvas-settings"
    });
  }

  private addToolbarButton(
    scope: Component,
    parent: HTMLElement,
    icon: string,
    label: string,
    callback: () => void | Promise<void>,
    options?: { action?: string; active?: boolean }
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      cls: "clickable-icon whiteboard-toolbar-button",
      attr: {
        type: "button",
        "aria-label": label
      }
    });
    if (options?.action) {
      button.setAttr("data-whiteboard-action", options.action);
    }
    button.toggleClass("is-active", options?.active === true);
    setIcon(button, icon);
    scope.registerDomEvent(button, "click", () => {
      void callback();
    });
    return button;
  }

  private toggleCanvasSettingsPanel(scope: Component, root: HTMLElement): void {
    if (this.canvasSettingsPanelEl) {
      this.closeCanvasSettingsPanel();
      return;
    }
    if (!this.model) {
      return;
    }
    this.closeActiveMenu();
    const panel = root.createDiv({ cls: "whiteboard-canvas-settings-panel" });
    this.canvasSettingsPanelEl = panel;
    this.canvasSettingsButtonEl?.addClass("is-active");
    scope.registerDomEvent(panel, "pointerdown", (event) => event.stopPropagation());
    scope.registerDomEvent(panel, "contextmenu", (event) => event.stopPropagation());
    this.renderCanvasSettingsPanel(scope, panel);
  }

  private closeCanvasSettingsPanel(): void {
    this.canvasSettingsPanelEl?.remove();
    this.canvasSettingsPanelEl = null;
    this.canvasSettingsButtonEl?.removeClass("is-active");
  }

  private renderCanvasSettingsPanel(scope: Component, panel: HTMLElement): void {
    if (!this.model) {
      return;
    }
    panel.empty();
    const header = panel.createDiv({ cls: "whiteboard-canvas-settings-header" });
    header.createDiv({ cls: "whiteboard-canvas-settings-title", text: "Canvas settings" });
    const resetButton = header.createEl("button", {
      cls: "whiteboard-canvas-settings-reset",
      attr: {
        type: "button",
        "aria-label": "Reset canvas settings"
      }
    });
    setIcon(resetButton, "rotate-ccw");
    resetButton.createSpan({ text: "Reset" });
    scope.registerDomEvent(resetButton, "click", () => {
      this.resetCanvasSettings();
      this.renderCanvasSettingsPanel(scope, panel);
    });

    panel.createDiv({ cls: "whiteboard-canvas-settings-section", text: "Grid" });
    this.addCanvasToggleControl(scope, panel, "Show grid", this.model.settings.gridShow, (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridShow = value;
      });
    });
    this.addCanvasSelectControl<GridStyle>(
      scope,
      panel,
      "Grid style",
      this.model.settings.gridStyle,
      [
        { label: "Lines", value: "lines" },
        { label: "Dots", value: "dots" }
      ],
      (value) => {
        this.updateCanvasSettings((settings) => {
          settings.gridStyle = value;
        });
      }
    );
    this.addCanvasNumberControl(scope, panel, "Grid spacing", this.model.settings.gridSize, { min: 4, max: 256, step: 1, unit: "px", integer: true }, (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridSize = Math.round(value);
      });
    });
    this.addCanvasNumberControl(scope, panel, "Major grid interval", this.model.settings.gridMajorEvery, { min: 2, max: 20, step: 1, unit: "cells", integer: true }, (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridMajorEvery = Math.round(value);
      });
    });
    this.addCanvasNumberControl(scope, panel, "Minor line width", this.model.settings.gridMinorLineWidth, { min: 0.5, max: 4, step: 0.5, unit: "px" }, (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridMinorLineWidth = value;
      });
    });
    this.addCanvasNumberControl(scope, panel, "Major line width", this.model.settings.gridMajorLineWidth, { min: 0.5, max: 6, step: 0.5, unit: "px" }, (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridMajorLineWidth = value;
      });
    });
    this.addCanvasNumberControl(
      scope,
      panel,
      "Hide minor grid below",
      this.model.settings.gridMinorMinZoom,
      { min: 0, max: 2, step: 0.05, unit: "zoom" },
      (value) => {
        this.updateCanvasSettings((settings) => {
          settings.gridMinorMinZoom = value;
        });
      }
    );

    panel.createDiv({ cls: "whiteboard-canvas-settings-section", text: "Colors" });
    this.addCanvasColorControl(scope, panel, "Canvas color", this.model.settings.canvasColor, "#ffffff", "Theme default", (value) => {
      this.updateCanvasSettings((settings) => {
        settings.canvasColor = value;
      });
    });
    this.addCanvasColorControl(scope, panel, "Grid color", this.model.settings.gridColor, DEFAULT_GRID_COLOR, "#808080", (value) => {
      this.updateCanvasSettings((settings) => {
        settings.gridColor = value || DEFAULT_GRID_COLOR;
      });
    });
  }

  private resetCanvasSettings(): void {
    this.updateCanvasSettings((settings) => {
      settings.gridShow = DEFAULT_SETTINGS.showGrid;
      settings.gridSize = DEFAULT_SETTINGS.gridSize;
      settings.gridMajorEvery = DEFAULT_SETTINGS.gridMajorEvery;
      settings.gridMinorLineWidth = DEFAULT_SETTINGS.gridMinorLineWidth;
      settings.gridMajorLineWidth = DEFAULT_SETTINGS.gridMajorLineWidth;
      settings.gridStyle = DEFAULT_SETTINGS.gridStyle;
      settings.gridMinorMinZoom = DEFAULT_SETTINGS.gridMinorMinZoom;
      settings.canvasColor = DEFAULT_SETTINGS.canvasColor;
      settings.gridColor = DEFAULT_SETTINGS.gridColor;
    });
  }

  private addCanvasToggleControl(scope: Component, parent: HTMLElement, label: string, value: boolean, onChange: (value: boolean) => void): void {
    const row = parent.createDiv({ cls: "whiteboard-canvas-settings-row" });
    row.createDiv({ cls: "whiteboard-canvas-settings-label", text: label });
    const input = row.createEl("input", {
      cls: "whiteboard-canvas-settings-toggle",
      attr: {
        type: "checkbox",
        "aria-label": label
      }
    });
    input.checked = value;
    scope.registerDomEvent(input, "change", () => {
      onChange(input.checked);
    });
  }

  private addCanvasSelectControl<T extends string>(
    scope: Component,
    parent: HTMLElement,
    label: string,
    value: T,
    options: Array<{ label: string; value: T }>,
    onChange: (value: T) => void
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-canvas-settings-row" });
    row.createDiv({ cls: "whiteboard-canvas-settings-label", text: label });
    const select = row.createEl("select", {
      cls: "whiteboard-canvas-settings-select",
      attr: {
        "aria-label": label
      }
    });
    for (const option of options) {
      const optionEl = select.createEl("option", { text: option.label });
      optionEl.value = option.value;
    }
    select.value = value;
    scope.registerDomEvent(select, "change", () => {
      onChange(select.value as T);
    });
  }

  private addCanvasNumberControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    value: number,
    options: { min: number; max: number; step: number; unit: string; integer?: boolean },
    onChange: (value: number) => void
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-canvas-settings-row" });
    row.createDiv({ cls: "whiteboard-canvas-settings-label", text: label });
    const controls = row.createDiv({ cls: "whiteboard-canvas-settings-number-controls" });
    const input = row.createEl("input", {
      cls: "whiteboard-canvas-settings-number",
      attr: {
        type: "number",
        min: String(options.min),
        max: String(options.max),
        step: String(options.step),
        value: formatCanvasNumber(value),
        "aria-label": label
      }
    });
    controls.appendChild(input);
    controls.createSpan({ cls: "whiteboard-canvas-settings-unit", text: options.unit });
    scope.registerDomEvent(input, "input", () => {
      const parsed = Number.parseFloat(input.value);
      if (!Number.isFinite(parsed)) {
        return;
      }
      const nextValue = options.integer ? Math.round(clampCanvasNumber(parsed, options.min, options.max)) : clampCanvasNumber(parsed, options.min, options.max);
      onChange(nextValue);
    });
    scope.registerDomEvent(input, "change", () => {
      const parsed = Number.parseFloat(input.value);
      const nextValue = options.integer ? Math.round(clampCanvasNumber(parsed, options.min, options.max)) : clampCanvasNumber(parsed, options.min, options.max);
      input.value = formatCanvasNumber(nextValue);
      onChange(nextValue);
    });
  }

  private addCanvasColorControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    value: string,
    fallbackColor: string,
    placeholder: string,
    onChange: (value: string) => void
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-canvas-settings-row whiteboard-canvas-settings-color-row" });
    row.createDiv({ cls: "whiteboard-canvas-settings-label", text: label });
    const controls = row.createDiv({ cls: "whiteboard-canvas-settings-color-controls" });
    const colorInput = controls.createEl("input", {
      cls: "whiteboard-canvas-settings-color",
      attr: {
        type: "color",
        value: colorInputValue(value, fallbackColor),
        "aria-label": `${label} picker`
      }
    });
    const textInput = controls.createEl("input", {
      cls: "whiteboard-canvas-settings-text",
      attr: {
        type: "text",
        placeholder,
        value,
        "aria-label": label
      }
    });
    scope.registerDomEvent(colorInput, "input", () => {
      textInput.value = colorInput.value;
      onChange(colorInput.value);
    });
    scope.registerDomEvent(textInput, "input", () => {
      colorInput.value = colorInputValue(textInput.value, fallbackColor);
      onChange(textInput.value.trim());
    });
  }

  private updateCanvasSettings(mutator: (settings: BoardSettings) => void): void {
    if (!this.model) {
      return;
    }
    mutator(this.model.settings);
    this.applyViewport();
    this.updateToolbarControls();
    this.scheduleBoardSave();
  }

  private renderCards(scope: Component): void {
    if (!this.model || !this.cardLayerEl) {
      return;
    }

    this.cardElements.clear();
    const sortedCards = [...this.model.cards].sort((a, b) => a.z - b.z);
    for (const card of sortedCards) {
      this.renderCard(scope, card);
    }

    this.focusPendingEditor();
    this.focusPendingRenameInput();
  }

  private renderNewCards(cards: WhiteboardCard[]): void {
    if (cards.length === 0) {
      this.applySelectionClasses();
      this.updateToolbarControls();
      return;
    }
    if (!this.model || !this.renderScope || !this.cardLayerEl) {
      this.render();
      return;
    }

    const missingCards = cards.filter((card) => !this.cardElements.has(card.id));
    if (missingCards.length !== cards.length) {
      this.applySelectionClasses();
      this.updateToolbarControls();
      return;
    }

    for (const card of [...missingCards].sort((a, b) => a.z - b.z)) {
      this.renderCard(this.renderScope, card);
    }
    this.renderEdges();
    this.applySelectionClasses();
    this.updateToolbarControls();
    this.focusPendingEditor();
    this.focusPendingRenameInput();
  }

  private renderCard(scope: Component, card: WhiteboardCard): void {
    if (!this.cardLayerEl) {
      return;
    }

    const cardEl = this.cardLayerEl.createDiv({ cls: "whiteboard-card" });
    cardEl.setAttr("data-card-id", card.id);
    cardEl.setAttr("data-color", this.resolveCardColor(card));
    cardEl.toggleClass("is-selected", this.isCardSelected(card.id));
    cardEl.toggleClass("is-editing", card.id === this.activeEditorCardId);
    cardEl.toggleClass("is-edge-source", card.id === this.pendingEdgeFromId);
    this.cardElements.set(card.id, cardEl);
    this.applyCardBox(card, cardEl);

    const chromeScope = this.createCardChromeScope(scope, card.id);
    const fileRow = cardEl.createDiv({ cls: "whiteboard-card-file-row" });
    this.renderCardChrome(chromeScope, fileRow, card);
    this.renderCardMenuButton(chromeScope, cardEl, card);

    if (card.type === "whiteboard") {
      this.renderWhiteboardCard(scope, cardEl, card);
    } else {
      this.renderNoteCard(scope, cardEl, card);
    }

    this.renderResizeHandles(scope, cardEl, card);
    this.refreshCardConnectors(card);

    scope.registerDomEvent(cardEl, "pointerdown", (event) => this.handleCardPointerDown(event, card), { capture: true });
    scope.registerDomEvent(cardEl, "contextmenu", (event) => this.handleCardContextMenu(event, card), { capture: true });
    scope.registerDomEvent(cardEl, "dblclick", () => {
      if (card.type === "whiteboard") {
        void this.openWhiteboardCard(card);
      }
    });
  }

  private createCardChromeScope(parent: Component, cardId: string): Component {
    const oldScope = this.cardChromeScopes.get(cardId);
    if (oldScope) {
      parent.removeChild(oldScope);
    }
    const chromeScope = parent.addChild(new Component());
    this.cardChromeScopes.set(cardId, chromeScope);
    return chromeScope;
  }

  private refreshCardChrome(card: WhiteboardCard): void {
    const cardEl = this.cardElements.get(card.id);
    if (!cardEl || !this.renderScope) {
      this.render();
      return;
    }

    const oldScope = this.cardChromeScopes.get(card.id);
    if (oldScope) {
      this.renderScope.removeChild(oldScope);
      this.cardChromeScopes.delete(card.id);
    }
    cardEl.querySelector(".whiteboard-card-file-row")?.remove();
    cardEl.querySelector(".whiteboard-card-menu-button")?.remove();

    const chromeScope = this.createCardChromeScope(this.renderScope, card.id);
    const fileRow = cardEl.createDiv({ cls: "whiteboard-card-file-row" });
    this.renderCardChrome(chromeScope, fileRow, card);
    this.renderCardMenuButton(chromeScope, cardEl, card);
    this.applySelectionClasses();
    this.focusPendingRenameInput();
  }

  private renderCardChrome(scope: Component, row: HTMLElement, card: WhiteboardCard): void {
    const fileName = row.createSpan({
      cls: "whiteboard-card-file-name",
      text: this.renamingCardId === card.id ? "" : card.path ? basename(card.path) : card.title ?? "Card",
      attr: { title: card.type === "note" ? "Rename file" : "Backing file" }
    });
    if (card.path && card.type === "note") {
      if (this.renamingCardId === card.id) {
        const renameInput = fileName.createEl("input", {
          cls: "whiteboard-card-file-rename",
          attr: {
            type: "text",
            value: basename(card.path),
            "aria-label": "Rename file"
          }
        });
        let committed = false;
        const commit = async () => {
          if (committed) {
            return;
          }
          committed = true;
          await this.renameBackingFile(card, renameInput.value);
        };
        scope.registerDomEvent(renameInput, "click", (event) => event.stopPropagation());
        scope.registerDomEvent(renameInput, "pointerdown", (event) => event.stopPropagation());
        scope.registerDomEvent(renameInput, "blur", () => {
          void commit();
        });
        scope.registerDomEvent(renameInput, "keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            renameInput.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            committed = true;
            this.renamingCardId = null;
            this.pendingRenameCardId = null;
            this.refreshCardChrome(card);
          }
        });
      } else {
        scope.registerDomEvent(fileName, "click", (event) => {
          event.stopPropagation();
          void this.startInlineRename(card);
        });
      }
    }

  }

  private renderCardMenuButton(scope: Component, cardEl: HTMLElement, card: WhiteboardCard): void {
    const menuButton = cardEl.createEl("button", {
      cls: "whiteboard-card-menu-button",
      attr: { type: "button", "aria-label": "Card menu" }
    });
    setIcon(menuButton, "ellipsis-vertical");
    scope.registerDomEvent(menuButton, "click", (event) => {
      event.stopPropagation();
      const cards = this.isCardSelected(card.id) && this.selectedCardIds.size > 1 ? this.selectedCards() : [card];
      this.showCardMenu(event, cards);
    });
  }

  private renderResizeHandles(scope: Component, cardEl: HTMLElement, card: WhiteboardCard): void {
    for (const handle of ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as ResizeHandle[]) {
      const resizeHandle = cardEl.createDiv({
        cls: `whiteboard-resize-handle whiteboard-resize-handle-${handle}`,
        attr: { title: "Resize card", "data-resize-handle": handle }
      });
      scope.registerDomEvent(resizeHandle, "pointerdown", (event) => {
        event.stopPropagation();
        this.beginResize(event, card, handle);
      });
    }
  }

  private refreshCardConnectors(card: WhiteboardCard): void {
    const cardEl = this.cardElements.get(card.id);
    if (!cardEl || !this.renderScope) {
      return;
    }

    const oldScope = this.cardConnectorScopes.get(card.id);
    if (oldScope) {
      this.renderScope.removeChild(oldScope);
      this.cardConnectorScopes.delete(card.id);
    }
    for (const connector of Array.from(cardEl.querySelectorAll(".whiteboard-card-connector"))) {
      connector.remove();
    }

    if (!this.canConnectCard(card)) {
      return;
    }

    const connectorScope = this.renderScope.addChild(new Component());
    this.cardConnectorScopes.set(card.id, connectorScope);
    for (const side of ["top", "right", "bottom", "left"] as ConnectionSide[]) {
      const connector = cardEl.createEl("button", {
        cls: `whiteboard-card-connector whiteboard-card-connector-${side}`,
        attr: {
          type: "button",
          "aria-label": `Connect from ${side} side`,
          "data-connection-side": side
        }
      });
      connectorScope.registerDomEvent(connector, "pointerdown", (event) => this.beginConnection(event, card, side));
    }
  }

  private canConnectCard(card: WhiteboardCard): boolean {
    return Boolean(card.path) && !card.missing;
  }

  private renderWhiteboardCard(scope: Component, cardEl: HTMLElement, card: WhiteboardCard): void {
    const content = cardEl.createDiv({ cls: "whiteboard-card-content whiteboard-subboard-card" });
    content.createDiv({ cls: "whiteboard-subboard-kicker", text: "Whiteboard" });
    content.createDiv({ cls: "whiteboard-subboard-title", text: card.title ?? (card.path ? whiteboardTitleFromPath(card.path) : "Sub-whiteboard") });
    content.createDiv({ cls: "whiteboard-subboard-path", text: card.path ?? "" });
    const openButton = content.createEl("button", {
      cls: "whiteboard-subboard-open",
      attr: { type: "button" },
      text: "Open"
    });
    scope.registerDomEvent(openButton, "click", (event) => {
      event.stopPropagation();
      void this.openWhiteboardCard(card);
    });
  }

  private renderNoteCard(scope: Component, cardEl: HTMLElement, card: WhiteboardCard): void {
    const content = cardEl.createDiv({ cls: "whiteboard-card-content" });
    const note = card.path ? this.notes.get(card.path) : undefined;
    const file = card.path ? getFile(this.app, card.path) : null;

    if (!card.path || card.missing || !file || !note) {
      content.createDiv({ cls: "whiteboard-card-title", text: card.path ? basename(card.path) : "Missing note" });
      content.createDiv({ cls: "whiteboard-card-missing", text: "The backing Markdown file is missing." });
      return;
    }

    if (this.plugin.settings.cardRenderer === "obsidian") {
      const host = content.createDiv({ cls: "whiteboard-card-embed whiteboard-card-scroll" });
      scope.registerDomEvent(host, "focusout", () => {
        void this.embeddedNoteLeaves.flush(card.id);
      });
      void this.mountEmbeddedNoteCard(scope, content, host, card, file, note);
      return;
    }

    this.renderFallbackNoteCard(scope, content, card, note);
  }

  private async mountEmbeddedNoteCard(
    scope: Component,
    content: HTMLElement,
    host: HTMLElement,
    card: WhiteboardCard,
    file: TFile,
    note: NoteDocument
  ): Promise<void> {
    const initialMode = this.cardEditMode(card);
    this.mountingEmbeddedCardIds.add(card.id);
    let mounted: boolean;
    try {
      mounted = await this.embeddedNoteLeaves.mount(card.id, file, host, this.contentEl.ownerDocument, scope, initialMode);
    } finally {
      this.mountingEmbeddedCardIds.delete(card.id);
    }
    if (!mounted) {
      host.remove();
      this.renderFallbackNoteCard(scope, content, card, note);
      return;
    }

    if (!host.isConnected) {
      this.embeddedNoteLeaves.remove(card.id);
      return;
    }

    const mode = this.cardEditMode(card);
    await this.embeddedNoteLeaves.setMode(
      card.id,
      mode,
      this.activeEditorCardId === card.id && this.pendingFocusCardId === card.id,
      this.pendingFocusCardId === card.id ? this.pendingFocusPoint : null
    );
    if (this.pendingFocusCardId === card.id) {
      this.pendingFocusCardId = null;
      this.pendingFocusPoint = null;
    }
  }

  private renderFallbackNoteCard(scope: Component, content: HTMLElement, card: WhiteboardCard, note: NoteDocument): void {
    if (this.activeEditorCardId === card.id) {
      this.renderActiveNoteEditor(scope, content, card, note);
      return;
    }

    const preview = content.createDiv({ cls: "whiteboard-card-preview whiteboard-card-scroll markdown-preview-view markdown-rendered" });
    preview.toggleClass("is-empty", note.body.trim().length === 0);
    if (note.body.trim().length === 0) {
      preview.setText("Start writing...");
    } else {
      void MarkdownRenderer.render(this.app, note.body, preview, note.path, scope);
    }
  }

  private renderActiveNoteEditor(scope: Component, content: HTMLElement, card: WhiteboardCard, note: NoteDocument): void {
    const bodyInput = content.createEl("textarea", {
      cls: "whiteboard-card-editor whiteboard-card-scroll",
      attr: {
        "aria-label": "Card Markdown",
        spellcheck: "true"
      }
    });
    bodyInput.value = note.body;
    const captureDraft = () => {
      this.updateNoteDraft(note.path, bodyInput.value);
    };
    scope.registerDomEvent(bodyInput, "input", () => {
      captureDraft();
      this.scheduleNoteSave(note.path);
    });
    scope.registerDomEvent(bodyInput, "blur", () => {
      captureDraft();
      void this.flushNoteSave(note.path);
    });
    scope.registerDomEvent(bodyInput, "keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        captureDraft();
        void this.openBackingFile(card);
      }
    });
  }

  private cardEditMode(card: WhiteboardCard): CardEditMode {
    return card.mode === "source" ? "source" : this.plugin.settings.defaultEditMode === "source" ? "source" : "live-preview";
  }

  private setCardEditMode(card: WhiteboardCard, mode: CardEditMode, focus: boolean): void {
    this.setCardsEditMode([card], mode, focus ? card.id : null);
  }

  private setCardsEditMode(cards: WhiteboardCard[], mode: CardEditMode, focusCardId: string | null): void {
    let needsRender = false;
    for (const card of cards) {
      if (card.type !== "note") {
        continue;
      }
      card.mode = mode;
      const focus = focusCardId === card.id;
      if (focus) {
        this.activeEditorCardId = card.id;
      }
      if (this.embeddedNoteLeaves.has(card.id)) {
        void this.embeddedNoteLeaves.setMode(card.id, mode, focus);
      } else if (this.mountingEmbeddedCardIds.has(card.id)) {
        if (focus) {
          this.pendingFocusCardId = card.id;
          this.pendingFocusPoint = null;
        }
      } else {
        needsRender = true;
        if (focus) {
          this.pendingFocusCardId = card.id;
          this.pendingFocusPoint = null;
        }
      }
    }
    this.applySelectionClasses();
    this.scheduleBoardSave();
    if (needsRender) {
      this.render();
    }
  }

  private async startEmbeddedNoteEditing(card: WhiteboardCard, focus: boolean, focusPoint?: EmbeddedNoteFocusPoint | null): Promise<void> {
    this.selectedCardId = card.id;
    this.activeEditorCardId = card.id;
    card.z = this.nextZ();
    card.mode = this.cardEditMode(card);
    this.applyCardBox(card);
    this.applySelectionClasses();

    if (this.mountingEmbeddedCardIds.has(card.id)) {
      this.pendingFocusCardId = focus ? card.id : null;
      this.pendingFocusPoint = focus ? focusPoint ?? null : null;
      this.scheduleBoardSave();
      return;
    }

    if (!this.embeddedNoteLeaves.has(card.id)) {
      this.pendingFocusCardId = focus ? card.id : null;
      this.pendingFocusPoint = focus ? focusPoint ?? null : null;
      this.render();
      return;
    }

    await this.embeddedNoteLeaves.setMode(card.id, card.mode, focus, focusPoint);
    this.scheduleBoardSave();
  }

  private registerSurfaceEvents(scope: Component): void {
    if (!this.rootEl || !this.viewportEl) {
      return;
    }

    scope.registerDomEvent(this.viewportEl, "wheel", (event) => this.handleWheel(event), { passive: false });
    scope.registerDomEvent(this.viewportEl, "pointerdown", (event) => this.handleViewportPointerDown(event));
    scope.registerDomEvent(this.viewportEl, "contextmenu", (event) => this.showContextMenu(event));
    scope.registerDomEvent(this.viewportEl, "dragenter", (event) => this.handleDragEnter(event));
    scope.registerDomEvent(this.viewportEl, "dragover", (event) => this.handleDragOver(event));
    scope.registerDomEvent(this.viewportEl, "dragleave", (event) => this.handleDragLeave(event));
    scope.registerDomEvent(this.viewportEl, "drop", (event) => this.handleDrop(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "contextmenu", (event) => this.handleDocumentContextMenu(event), { capture: true });
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointerdown", (event) => this.handleDocumentPointerDown(event), { capture: true });
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointermove", (event) => this.handlePointerMove(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointerup", (event) => this.handlePointerUp(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keydown", (event) => this.handleKeyDown(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keyup", (event) => this.handleKeyUp(event));
  }

  private handleDocumentPointerDown(event: PointerEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest(".whiteboard-canvas-settings-panel") || target?.closest('[data-whiteboard-action="canvas-settings"]')) {
      return;
    }
    this.closeCanvasSettingsPanel();
  }

  private handleDocumentContextMenu(event: MouseEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    this.closeActiveMenu();
    if (target?.closest(".whiteboard-canvas-settings-panel") || target?.closest('[data-whiteboard-action="canvas-settings"]')) {
      return;
    }
    this.closeCanvasSettingsPanel();
  }

  private handleDragEnter(event: DragEvent): void {
    if (!this.canAcceptDrop(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    this.viewportEl?.addClass("is-drop-target");
  }

  private handleDragOver(event: DragEvent): void {
    if (!this.canAcceptDrop(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
    this.viewportEl?.addClass("is-drop-target");
  }

  private handleDragLeave(event: DragEvent): void {
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && this.viewportEl?.contains(relatedTarget)) {
      return;
    }
    this.viewportEl?.removeClass("is-drop-target");
  }

  private async handleDrop(event: DragEvent): Promise<void> {
    if (!this.model || !this.viewportEl || !event.dataTransfer) {
      return;
    }

    const files = this.filesFromDataTransfer(event.dataTransfer);
    if (files.length === 0) {
      this.viewportEl.removeClass("is-drop-target");
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.viewportEl.removeClass("is-drop-target");
    const point = this.screenToWorld(event.clientX, event.clientY);
    await this.addDroppedFileCards(files, point);
  }

  private canAcceptDrop(dataTransfer: DataTransfer | null): boolean {
    if (!dataTransfer) {
      return false;
    }
    return Array.from(dataTransfer.types).some(
      (type) => type === "Files" || type.startsWith("text/") || type.includes("json") || type.toLowerCase().includes("obsidian")
    );
  }

  private filesFromDataTransfer(dataTransfer: DataTransfer): TFile[] {
    const paths = new Set<string>();

    for (const file of Array.from(dataTransfer.files) as DroppedFile[]) {
      if (file.path) {
        this.addDroppedPathCandidate(paths, file.path, true);
      }
    }

    for (const type of Array.from(dataTransfer.types)) {
      const value = dataTransfer.getData(type);
      if (!value) {
        continue;
      }
      this.collectDroppedPaths(value, paths, type === "text/plain");
    }

    return Array.from(paths)
      .map((path) => getFile(this.app, path))
      .filter((file): file is TFile => !!file && isMarkdownFile(file));
  }

  private collectDroppedPaths(raw: string, paths: Set<string>, allowLooseText: boolean): void {
    const text = raw.trim();
    if (!text) {
      return;
    }

    const wikiLinkRe = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
    for (const match of text.matchAll(wikiLinkRe)) {
      this.addDroppedPathCandidate(paths, match[1], true);
    }

    const attrRe = /\b(?:href|data-href|data-path|path)=["']([^"']+)["']/gi;
    for (const match of text.matchAll(attrRe)) {
      this.addDroppedPathCandidate(paths, match[1], true);
    }

    const obsidianUrlRe = /obsidian:\/\/[^\s"'<>]+/g;
    for (const match of text.matchAll(obsidianUrlRe)) {
      this.addDroppedPathCandidate(paths, match[0], true);
    }

    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        this.collectDroppedPathsFromJson(JSON.parse(text), paths);
      } catch {
        // Drag payloads are often plain text or HTML; invalid JSON is expected.
      }
    }

    for (const line of text.split(/\r?\n/)) {
      const candidate = line.trim();
      if (!candidate || candidate.includes("<")) {
        continue;
      }
      if (allowLooseText || /\.md(?:$|[#?])/.test(candidate) || candidate.startsWith("file://") || candidate.startsWith("obsidian://")) {
        this.addDroppedPathCandidate(paths, candidate, allowLooseText);
      }
    }
  }

  private collectDroppedPathsFromJson(value: unknown, paths: Set<string>): void {
    if (typeof value === "string") {
      this.collectDroppedPaths(value, paths, false);
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        this.collectDroppedPathsFromJson(item, paths);
      }
      return;
    }

    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string" && /(?:path|file|link|href)$/i.test(key)) {
        this.addDroppedPathCandidate(paths, child, true);
      } else {
        this.collectDroppedPathsFromJson(child, paths);
      }
    }
  }

  private addDroppedPathCandidate(paths: Set<string>, candidate: string, allowWikiResolution: boolean): void {
    const path = this.resolveDroppedPath(candidate, allowWikiResolution);
    if (path) {
      paths.add(path);
    }
  }

  private resolveDroppedPath(candidate: string, allowWikiResolution: boolean): string | null {
    if (!this.model) {
      return null;
    }

    const clean = this.cleanDroppedPathCandidate(candidate);
    if (!clean) {
      return null;
    }

    const fromUrl = this.pathFromDroppedUrl(clean);
    if (fromUrl) {
      return fromUrl;
    }

    const fromSystemPath = this.vaultPathFromSystemPath(clean);
    if (fromSystemPath) {
      return fromSystemPath;
    }

    const normalized = normalizePath(clean);
    const exactFile = getFile(this.app, normalized);
    if (exactFile) {
      return exactFile.path;
    }

    if (allowWikiResolution) {
      const resolved = resolveWikiTarget(clean, this.model.folderPath);
      const resolvedFile = getFile(this.app, resolved);
      if (resolvedFile) {
        return resolvedFile.path;
      }
    }

    return null;
  }

  private cleanDroppedPathCandidate(candidate: string): string {
    let clean = candidate.trim();
    clean = clean.replace(/^[-*]\s+/, "");
    clean = clean.replace(/^["'<]+|[>"']+$/g, "");
    try {
      clean = decodeURIComponent(clean);
    } catch {
      // Keep the original candidate if it is not URI encoded.
    }
    return clean.trim();
  }

  private pathFromDroppedUrl(candidate: string): string | null {
    try {
      const url = new URL(candidate);
      if (url.protocol === "file:") {
        return this.vaultPathFromSystemPath(url.pathname);
      }
      if (url.protocol === "obsidian:") {
        const fileParam = url.searchParams.get("file") ?? url.searchParams.get("path");
        if (fileParam) {
          return this.resolveDroppedPath(fileParam, true);
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  private vaultPathFromSystemPath(candidate: string): string | null {
    const getBasePath = (this.app.vault.adapter as { getBasePath?: () => string }).getBasePath;
    if (!getBasePath) {
      return null;
    }

    const basePath = normalizePath(getBasePath.call(this.app.vault.adapter));
    const normalizedCandidate = normalizePath(candidate);
    if (normalizedCandidate === basePath) {
      return null;
    }
    const prefix = `${basePath}/`;
    if (!normalizedCandidate.startsWith(prefix)) {
      return null;
    }

    const vaultPath = normalizePath(normalizedCandidate.slice(prefix.length));
    const file = getFile(this.app, vaultPath);
    return file ? file.path : null;
  }

  private handleWheel(event: WheelEvent): void {
    if (!this.model || !this.viewportEl) {
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    const scrollable = target?.closest(".whiteboard-card-scroll");
    if (scrollable instanceof HTMLElement && scrollable.scrollHeight > scrollable.clientHeight) {
      return;
    }

    event.preventDefault();
    if (event.ctrlKey || event.metaKey || this.looksLikeMouseWheel(event)) {
      this.pendingWheelZoomDelta += this.normalizedWheelDelta(event.deltaY, event.deltaMode);
      this.pendingWheelZoomPoint = { x: event.clientX, y: event.clientY };
      this.requestWheelFrame();
      return;
    }

    this.pendingWheelPan.x += this.normalizedWheelDelta(event.deltaX, event.deltaMode);
    this.pendingWheelPan.y += this.normalizedWheelDelta(event.deltaY, event.deltaMode);
    this.requestWheelFrame();
  }

  private handleViewportPointerDown(event: PointerEvent): void {
    if (!this.model || !this.viewportEl) {
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest(".whiteboard-card")) {
      return;
    }

    if (event.button === 0 && this.pendingEdgeFromId) {
      event.preventDefault();
      const sourceId = this.pendingEdgeFromId;
      const sourceSide = this.pendingEdgeFromSide;
      const target = this.connectionTargetFromPoint(event.clientX, event.clientY);
      if (sourceSide && target && target.card.id !== sourceId) {
        void this.createExplicitEdge(sourceId, target.card.id, sourceSide, target.side);
      } else {
        this.clearPendingConnection();
        this.applySelectionClasses();
      }
      return;
    }

    if (event.button === 1 || event.button === 2 || (event.button === 0 && this.spaceDown)) {
      event.preventDefault();
      this.dragState = {
        kind: "pan",
        startClientX: event.clientX,
        startClientY: event.clientY,
        startX: this.model.viewport.x,
        startY: this.model.viewport.y,
        moved: false
      };
      return;
    }

    if (event.button === 0) {
      event.preventDefault();
      this.dragState = {
        kind: "select",
        startClientX: event.clientX,
        startClientY: event.clientY,
        currentClientX: event.clientX,
        currentClientY: event.clientY,
        addToSelection: event.shiftKey,
        initialSelection: this.selectedCardIdsArray(),
        moved: false
      };
    }
  }

  private handleCardPointerDown(event: PointerEvent, card: WhiteboardCard): void {
    if (!this.model) {
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    const embeddedHost = target?.closest(".whiteboard-card-embed");
    const activeEmbeddedEditor = embeddedHost && this.activeEditorCardId === card.id;
    if (
      event.button === 0 &&
      this.pendingEdgeFromId &&
      target &&
      !target.closest("button") &&
      !target.closest(".whiteboard-card-file-name") &&
      !target.closest(".whiteboard-card-connector") &&
      !target.closest(".whiteboard-resize-handle") &&
      this.canConnectCard(card)
    ) {
      event.preventDefault();
      event.stopPropagation();
      const sourceId = this.pendingEdgeFromId;
      const sourceSide = this.pendingEdgeFromSide;
      const target = this.connectionTargetFromPoint(event.clientX, event.clientY);
      const targetCard = target?.card ?? card;
      const targetSide = target?.side ?? this.nearestCardSide(card, this.screenToWorld(event.clientX, event.clientY));
      if (sourceId !== targetCard.id) {
        void this.createExplicitEdge(sourceId, targetCard.id, sourceSide, targetSide);
      } else {
        this.clearPendingConnection();
        this.applySelectionClasses();
      }
      return;
    }
    if (
      !target ||
      (!embeddedHost && isEditableTarget(target)) ||
      target.closest("button") ||
      target.closest(".whiteboard-card-file-name") ||
      target.closest(".whiteboard-card-connector") ||
      target.closest(".whiteboard-resize-handle") ||
      activeEmbeddedEditor
    ) {
      return;
    }

    if (event.button === 2) {
      event.preventDefault();
      event.stopPropagation();
      if (!this.isCardSelected(card.id)) {
        this.selectedCardId = card.id;
        this.applySelectionClasses();
      }
      return;
    }

    if (event.button === 1 || (event.button === 0 && this.spaceDown)) {
      event.preventDefault();
      event.stopPropagation();
      this.dragState = {
        kind: "pan",
        startClientX: event.clientX,
        startClientY: event.clientY,
        startX: this.model.viewport.x,
        startY: this.model.viewport.y,
        moved: false
      };
      return;
    }

    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) {
      this.selectedCardIds.add(card.id);
      this.applySelectionClasses();
      return;
    }

    if (this.isToggleSelectionEvent(event)) {
      if (this.isCardSelected(card.id)) {
        this.selectedCardIds.delete(card.id);
      } else {
        this.selectedCardIds.add(card.id);
      }
      this.applySelectionClasses();
      if (event.ctrlKey) {
        this.suppressNextContextMenu = true;
      }
      return;
    }

    const hadMultipleSelection = this.selectedCardIds.size > 1;
    if (!this.isCardSelected(card.id)) {
      this.selectedCardId = card.id;
    }

    const movingCardIds = this.isCardSelected(card.id) ? this.selectedCardIdsArray() : [card.id];
    this.bringCardsToFront(movingCardIds);
    this.applySelectionClasses();
    this.dragState = {
      kind: "move",
      cardId: card.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: card.x,
      startY: card.y,
      cardOrigins: movingCardIds.flatMap((cardId) => {
        const movingCard = this.findCard(cardId);
        return movingCard ? [{ cardId, startX: movingCard.x, startY: movingCard.y }] : [];
      }),
      moved: false,
      editOnClick: this.shouldEditCardOnClick(card, hadMultipleSelection)
    };
  }

  private beginResize(event: PointerEvent, card: WhiteboardCard, handle: ResizeHandle): void {
    if (!this.model) {
      return;
    }
    event.preventDefault();
    this.selectedCardId = card.id;
    const size = this.resolveCardSize(card);
    this.dragState = {
      kind: "resize",
      cardId: card.id,
      handle,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: card.x,
      startY: card.y,
      startWidth: size.width,
      startHeight: size.height,
      moved: false
    };
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.model || !this.dragState) {
      if (this.model && this.pendingEdgeFromId && this.pendingEdgeFromSide) {
        this.updatePendingConnectionPreview(event.clientX, event.clientY);
      }
      return;
    }

    const dx = event.clientX - this.dragState.startClientX;
    const dy = event.clientY - this.dragState.startClientY;
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      this.dragState.moved = true;
    }

    if (this.dragState.kind === "connect") {
      this.dragState.currentClientX = event.clientX;
      this.dragState.currentClientY = event.clientY;
      this.updateConnectionPreview(this.dragState);
      return;
    }

    if (this.dragState.kind === "edge-endpoint") {
      this.dragState.currentClientX = event.clientX;
      this.dragState.currentClientY = event.clientY;
      this.updateEndpointReconnectPreview(this.dragState);
      return;
    }

    if (this.dragState.kind === "pan") {
      this.model.viewport.x = this.dragState.startX + dx;
      this.model.viewport.y = this.dragState.startY + dy;
      this.applyViewport();
      return;
    }

    if (this.dragState.kind === "select") {
      this.dragState.currentClientX = event.clientX;
      this.dragState.currentClientY = event.clientY;
      if (!this.dragState.moved) {
        this.hideSelectionBox();
        return;
      }
      this.updateSelectionBox(this.dragState);
      const selectedIds = this.cardIdsInSelection(this.dragState);
      this.setSelectedCardIds(this.dragState.addToSelection ? [...this.dragState.initialSelection, ...selectedIds] : selectedIds);
      this.applySelectionClasses();
      return;
    }

    const card = this.findCard(this.dragState.cardId);
    if (!card) {
      return;
    }

    if (this.dragState.kind === "move") {
      const primaryPoint = snapPoint(
        {
          x: this.dragState.startX + dx / this.model.viewport.zoom,
          y: this.dragState.startY + dy / this.model.viewport.zoom
        },
        this.model.settings,
        false
      );
      const deltaX = primaryPoint.x - this.dragState.startX;
      const deltaY = primaryPoint.y - this.dragState.startY;
      for (const origin of this.dragState.cardOrigins) {
        const movingCard = this.findCard(origin.cardId);
        if (!movingCard) {
          continue;
        }
        movingCard.x = origin.startX + deltaX;
        movingCard.y = origin.startY + deltaY;
        this.applyCardBox(movingCard);
      }
      this.renderEdges();
      return;
    }

    const deltaX = dx / this.model.viewport.zoom;
    const deltaY = dy / this.model.viewport.zoom;
    const resizable = this.resizeFromHandle(this.dragState, deltaX, deltaY);
    const nextSize = snapSize(resizable.size, this.model.settings);
    card.x = resizable.x + (resizable.size.width - nextSize.width) * (this.dragState.handle.includes("w") ? 1 : 0);
    card.y = resizable.y + (resizable.size.height - nextSize.height) * (this.dragState.handle.includes("n") ? 1 : 0);
    card.width = nextSize.width;
    card.height = nextSize.height;
    this.applyCardBox(card);
    this.renderEdges();
  }

  private async handlePointerUp(event: PointerEvent): Promise<void> {
    if (!this.dragState || !this.model) {
      return;
    }

    const dragState = this.dragState;
    this.dragState = null;

    if (dragState.kind === "pan") {
      if (dragState.moved) {
        this.suppressNextContextMenu = true;
      }
      this.scheduleBoardSave();
      return;
    }

    if (dragState.kind === "connect") {
      this.hideConnectionPreview();
      const target = this.connectionDropTarget(dragState, event.clientX, event.clientY);
      if (target) {
        await this.createExplicitEdge(dragState.fromCardId, target.card.id, dragState.fromSide, target.side);
        return;
      }

      if (dragState.moved) {
        this.clearPendingConnection();
        this.applySelectionClasses();
        return;
      }

      if (dragState.previousPendingFromId && dragState.previousPendingFromId !== dragState.fromCardId) {
        await this.createExplicitEdge(
          dragState.previousPendingFromId,
          dragState.fromCardId,
          dragState.previousPendingFromSide,
          dragState.fromSide
        );
        return;
      }

      this.pendingEdgeFromId = dragState.fromCardId;
      this.pendingEdgeFromSide = dragState.fromSide;
      this.updatePendingConnectionPreview(event.clientX, event.clientY);
      this.applySelectionClasses();
      return;
    }

    if (dragState.kind === "edge-endpoint") {
      this.hideConnectionPreview();
      const target = this.endpointDropTarget(dragState, event.clientX, event.clientY);
      if (target) {
        await this.reconnectEdgeEndpoint(dragState.edgeId, dragState.endpoint, target.card.id, target.side);
        return;
      }

      if (dragState.moved) {
        this.renderEdges();
        this.applySelectionClasses();
        return;
      }

      this.renderEdges();
      this.applySelectionClasses();
      return;
    }

    if (dragState.kind === "select") {
      this.hideSelectionBox();
      if (!dragState.moved) {
        if (!dragState.addToSelection) {
          void this.deselectAll();
        }
        return;
      }
      const selectedIds = this.cardIdsInSelection(dragState);
      this.setSelectedCardIds(dragState.addToSelection ? [...dragState.initialSelection, ...selectedIds] : selectedIds);
      this.applySelectionClasses();
      return;
    }

    if (dragState.kind === "resize") {
      const card = this.findCard(dragState.cardId);
      if (card) {
        void this.commitResize(card);
      }
      return;
    }

    if (dragState.kind === "move") {
      const card = this.findCard(dragState.cardId);
      if (dragState.moved) {
        this.scheduleBoardSave();
        return;
      }
      if (dragState.editOnClick && card) {
        void this.startEmbeddedNoteEditing(card, true, {
          clientX: dragState.startClientX,
          clientY: dragState.startClientY
        });
        return;
      }
      if (card) {
        this.selectedCardId = card.id;
        this.applySelectionClasses();
      }
    }

    this.scheduleBoardSave();
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.model) {
      return;
    }

    if (event.code === "Space") {
      this.spaceDown = true;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && isEditableTarget(target)) {
      if (event.key === "Escape") {
        event.preventDefault();
        this.clearPendingConnection();
        void this.deselectAll();
      }
      return;
    }

    if ((event.metaKey || event.ctrlKey) && ["=", "+", "-", "0", "1"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "=" || event.key === "+") {
        this.zoomAtViewportCenter(this.model.viewport.zoom * 1.1);
      } else if (event.key === "-") {
        this.zoomAtViewportCenter(this.model.viewport.zoom * 0.9);
      } else if (event.key === "0") {
        this.zoomAtViewportCenter(1);
      } else {
        this.zoomToFit();
      }
      return;
    }

    if (event.key === "Escape") {
      this.clearPendingConnection();
      this.editingEdgeLabelId = null;
      void this.deselectAll();
      return;
    }

    if ((event.key === "Backspace" || event.key === "Delete") && this.selectedEdgeId) {
      event.preventDefault();
      void this.deleteEdge(this.selectedEdgeId);
      return;
    }

    if ((event.key === "Backspace" || event.key === "Delete") && this.selectedCardIds.size > 0) {
      event.preventDefault();
      void this.deleteSelectedCard();
      return;
    }

    if (this.selectedCardIds.size > 0 && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const step = this.model.settings.gridSize * (event.shiftKey ? 5 : 1);
      for (const card of this.selectedCards()) {
        if (event.key === "ArrowLeft") {
          card.x -= step;
        } else if (event.key === "ArrowRight") {
          card.x += step;
        } else if (event.key === "ArrowUp") {
          card.y -= step;
        } else {
          card.y += step;
        }
        this.applyCardBox(card);
      }
      this.renderEdges();
      this.scheduleBoardSave();
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    if (event.code === "Space") {
      this.spaceDown = false;
    }
  }

  private showContextMenu(event: MouseEvent): void {
    if (!this.model) {
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest(".whiteboard-card")) {
      return;
    }

    if (this.pendingEdgeFromId) {
      event.preventDefault();
      this.clearPendingConnection();
      this.applySelectionClasses();
      return;
    }

    if (this.suppressNextContextMenu) {
      event.preventDefault();
      this.suppressNextContextMenu = false;
      return;
    }

    if (this.selectedCardIds.size > 1) {
      event.preventDefault();
      this.showCardMenu(event, this.selectedCards());
      return;
    }

    if (this.selectedCardIds.size > 0) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    const point = this.screenToWorld(event.clientX, event.clientY);
    this.showManagedMenu(this.buildCanvasMenu(point), event);
  }

  private handleCardContextMenu(event: MouseEvent, card: WhiteboardCard): void {
    if (!this.model) {
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (this.suppressNextContextMenu) {
      event.preventDefault();
      event.stopPropagation();
      this.suppressNextContextMenu = false;
      return;
    }

    if (this.pendingEdgeFromId) {
      event.preventDefault();
      event.stopPropagation();
      this.clearPendingConnection();
      this.applySelectionClasses();
      return;
    }

    if (this.selectedCardIds.size > 1) {
      event.preventDefault();
      event.stopPropagation();
      this.showCardMenu(event, this.selectedCards());
      return;
    }

    this.closeActiveMenu();
    if (this.isNativeNoteContextTarget(target)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  }

  private showCardMenu(event: MouseEvent, cards: WhiteboardCard[]): void {
    if (cards.length === 0) {
      return;
    }
    if (cards.length === 1 && !this.isCardSelected(cards[0].id)) {
      this.selectedCardId = cards[0].id;
      this.applySelectionClasses();
    }
    this.closeActiveMenu();
    const menuCards = cards.length > 1 ? cards : [cards[0]];
    const highlightedCards = menuCards.filter((card) => this.cardElements.has(card.id));
    for (const highlightedCard of highlightedCards) {
      this.cardElements.get(highlightedCard.id)?.addClass("is-menu-open");
    }
    this.showManagedMenu(this.buildCardMenu(menuCards), event, () => {
      for (const highlightedCard of highlightedCards) {
        this.cardElements.get(highlightedCard.id)?.removeClass("is-menu-open");
      }
    });
  }

  private buildCanvasMenu(point: Point): Menu {
    const menu = new Menu();
    menu.addItem((item) => {
      item.setTitle("New note card").setIcon("square-pen").onClick(() => {
        void this.createNoteCardAt(point);
      });
    });
    menu.addItem((item) => {
      item.setTitle("Add existing note").setIcon("file-plus-2").onClick(() => {
        this.openAddExistingNoteModal(point);
      });
    });
    menu.addItem((item) => {
      item.setTitle("New sub-whiteboard").setIcon("folder-plus").onClick(() => {
        this.openSubWhiteboardModal(point);
      });
    });
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle("Import all notes from current folder").setIcon("folder-sync").onClick(() => {
        void this.autoAddFolderNotes();
      });
    });
    return menu;
  }

  private buildCardMenu(cards: WhiteboardCard[]): Menu {
    return cards.length === 1 ? this.buildSingleCardMenu(cards[0]) : this.buildMultiCardMenu(cards);
  }

  private buildSingleCardMenu(card: WhiteboardCard): Menu {
    const menu = new Menu();
    menu.addItem((item) => {
      item.setTitle(card.type === "whiteboard" ? "Open whiteboard" : "Open note").setIcon("external-link").onClick(() => {
        if (card.type === "whiteboard") {
          void this.openWhiteboardCard(card);
        } else {
          void this.openBackingFile(card);
        }
      });
    });
    if (card.type === "note") {
      this.addModeMenuItems(menu, [card], card.id);
    }
    menu.addItem((item) => {
      item.setTitle("Delete card").setIcon("trash-2").onClick(() => {
        void this.deleteCard(card.id);
      });
    });
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle("More actions later").setDisabled(true);
    });
    return menu;
  }

  private buildMultiCardMenu(cards: WhiteboardCard[]): Menu {
    const menu = new Menu();
    const noteCards = cards.filter((card) => card.type === "note");
    menu.addItem((item) => {
      item.setTitle(`${cards.length} cards selected`).setDisabled(true);
    });
    if (noteCards.length > 0) {
      menu.addSeparator();
      this.addModeMenuItems(menu, noteCards, null);
    }
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle(`Delete ${cards.length} cards`).setIcon("trash-2").onClick(() => {
        void this.deleteCards(cards.map((card) => card.id));
      });
    });
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle("More actions later").setDisabled(true);
    });
    return menu;
  }

  private addModeMenuItems(menu: Menu, noteCards: WhiteboardCard[], focusCardId: string | null): void {
    const modes = new Set(noteCards.map((card) => this.cardEditMode(card)));
    const showLivePreview = modes.size > 1 || !modes.has("live-preview");
    const showSource = modes.size > 1 || !modes.has("source");

    if (showLivePreview) {
      menu.addItem((item) => {
        item.setTitle("Live preview").setIcon("square-pen").onClick(() => {
          this.setCardsEditMode(noteCards, "live-preview", focusCardId);
        });
      });
    }
    if (showSource) {
      menu.addItem((item) => {
        item.setTitle("Source mode").setIcon("code-2").onClick(() => {
          this.setCardsEditMode(noteCards, "source", focusCardId);
        });
      });
    }
  }

  private showManagedMenu(menu: Menu, event: MouseEvent, cleanup?: () => void): void {
    this.closeActiveMenu();
    this.closeCanvasSettingsPanel();
    this.activeMenu = menu;
    this.activeMenuCleanup = cleanup ?? null;
    menu.onHide(() => {
      if (this.activeMenu !== menu) {
        return;
      }
      const activeCleanup = this.activeMenuCleanup;
      this.activeMenu = null;
      this.activeMenuCleanup = null;
      activeCleanup?.();
    });
    menu.showAtMouseEvent(event);
  }

  private closeActiveMenu(): void {
    const menu = this.activeMenu;
    if (!menu) {
      return;
    }
    const cleanup = this.activeMenuCleanup;
    this.activeMenu = null;
    this.activeMenuCleanup = null;
    cleanup?.();
    menu.hide();
  }

  private isNativeNoteContextTarget(target: HTMLElement | null): boolean {
    return Boolean(target?.closest(".whiteboard-card-embed"));
  }

  private handleEmbeddedEditorMenu(_menu: Menu, info: MarkdownView | MarkdownFileInfo): void {
    if (!(info instanceof MarkdownView) || !this.embeddedNoteLeaves.hasMarkdownView(info)) {
      return;
    }
    this.closeActiveMenu();
    this.closeCanvasSettingsPanel();
  }

  private renderEdges(): void {
    if (!this.model || !this.edgeSvgEl) {
      return;
    }

    this.edgeSvgEl.empty();
    this.edgeOverlayEl?.empty();
    this.edgeToolboxLayerEl?.empty();
    const defs = createSvgElement(this.contentEl, "defs");
    const marker = createSvgElement(this.contentEl, "marker");
    marker.setAttr("id", this.edgeMarkerId);
    marker.setAttr("markerWidth", "10");
    marker.setAttr("markerHeight", "10");
    marker.setAttr("refX", "9");
    marker.setAttr("refY", "3");
    marker.setAttr("orient", "auto-start-reverse");
    marker.setAttr("markerUnits", "strokeWidth");
    const arrowPath = createSvgElement(this.contentEl, "path");
    arrowPath.setAttr("d", "M0,0 L0,6 L9,3 z");
    arrowPath.addClass("whiteboard-edge-arrow");
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    this.edgeSvgEl.appendChild(defs);

    for (const edge of this.renderedEdges()) {
      this.drawEdge(edge, defs);
    }
  }

  private renderedEdges(): RenderedEdge[] {
    if (!this.model) {
      return [];
    }

    const explicit = this.model.edges.map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      fromSide: edge.fromSide,
      toSide: edge.toSide,
      fromArrow: edge.fromArrow,
      toArrow: edge.toArrow,
      color: edge.color
    }));

    if (!this.model.settings.mentionEdges) {
      return explicit;
    }

    const explicitPairs = new Set(explicit.map((edge) => this.edgePairKey(edge.from, edge.to)));
    const mentions = this.mentionEdges().filter((edge) => !explicitPairs.has(this.edgePairKey(edge.from, edge.to)));
    return [...explicit, ...mentions];
  }

  private mentionEdges(): RenderedEdge[] {
    if (!this.model) {
      return [];
    }

    const cardsByPath = new Map<string, WhiteboardCard>();
    for (const card of this.model.cards) {
      if (card.path) {
        cardsByPath.set(card.path, card);
      }
    }

    const edges: RenderedEdge[] = [];
    const seen = new Set<string>();
    for (const card of this.model.cards) {
      if (!card.path || card.type !== "note") {
        continue;
      }
      const file = getFile(this.app, card.path);
      if (!file) {
        continue;
      }
      const cache = this.app.metadataCache.getFileCache(file);
      for (const link of [...(cache?.links ?? []), ...(cache?.embeds ?? [])]) {
        const target = this.app.metadataCache.getFirstLinkpathDest(link.link, file.path);
        if (!target) {
          continue;
        }
        const targetCard = cardsByPath.get(target.path);
        if (targetCard && targetCard.id !== card.id) {
          const key = `${card.id}->${targetCard.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            edges.push({ from: card.id, to: targetCard.id, mention: true });
          }
        }
      }
    }
    return edges;
  }

  private drawEdge(edge: RenderedEdge, defs: SVGDefsElement): void {
    if (!this.model || !this.edgeSvgEl) {
      return;
    }
    const from = this.findCard(edge.from);
    const to = this.findCard(edge.to);
    if (!from || !to) {
      return;
    }

    const fromCenter = this.cardCenterPoint(from);
    const toCenter = this.cardCenterPoint(to);
    const fromSide = this.resolveConnectionSide(from, toCenter, edge.fromSide);
    const toSide = this.resolveConnectionSide(to, fromCenter, edge.toSide);
    const start = this.cardSidePoint(from, fromSide);
    const end = this.cardSidePoint(to, toSide);
    const isSelected = !edge.mention && edge.id === this.selectedEdgeId;
    const geometry = this.connectionGeometry(start, end, fromSide, toSide);
    const pathData = geometry.path;
    const maskId =
      edge.id && !edge.mention && (edge.label?.trim() || edge.id === this.editingEdgeLabelId)
        ? this.renderEdgeLabelMask(defs, edge.id, edge.label ?? "", geometry.midpoint)
        : null;

    if (edge.id && !edge.mention) {
      const hitPath = createSvgElement(this.contentEl, "path");
      hitPath.addClass("whiteboard-edge-hit");
      hitPath.setAttr("d", pathData);
      hitPath.setAttr("data-edge-id", edge.id);
      hitPath.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void this.selectEdge(edge.id as string);
      });
      hitPath.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void this.startEdgeLabelEdit(edge.id as string);
      });
      hitPath.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.showEdgeMenu(event, edge.id as string);
      });
      this.edgeSvgEl.appendChild(hitPath);
    }

    const path = createSvgElement(this.contentEl, "path");
    path.addClass(edge.mention ? "whiteboard-edge whiteboard-edge-mention" : "whiteboard-edge");
    path.toggleClass("is-selected", isSelected);
    path.setAttr("d", pathData);
    if (maskId) {
      path.setAttr("mask", `url(#${maskId})`);
    }
    if (!edge.mention && edge.color) {
      path.style.stroke = edge.color;
    }
    if (!edge.mention && edge.fromArrow) {
      path.setAttr("marker-start", `url(#${this.edgeMarkerId})`);
    }
    if (!edge.mention && edge.toArrow) {
      path.setAttr("marker-end", `url(#${this.edgeMarkerId})`);
    }
    this.edgeSvgEl.appendChild(path);

    if (edge.id && !edge.mention) {
      this.renderEdgeLabelControl(edge.id, edge.label, geometry.midpoint, edge.color);
      if (isSelected) {
        this.renderEdgeEndpointControl(edge.id, "from", start, fromSide, edge.fromArrow === true, edge.color);
        this.renderEdgeEndpointControl(edge.id, "to", end, toSide, edge.toArrow === true, edge.color);
        this.renderEdgeToolbox(edge.id, edge, geometry.midpoint);
      }
    }
  }

  private renderEdgeLabelMask(defs: SVGDefsElement, edgeId: string, label: string, point: Point): string {
    const maskId = this.edgeLabelMaskId(edgeId);
    const size = this.edgeLabelMaskSize(label);
    const mask = createSvgElement(this.contentEl, "mask");
    mask.setAttr("id", maskId);
    mask.setAttr("maskUnits", "userSpaceOnUse");
    mask.setAttr("x", "-1000000");
    mask.setAttr("y", "-1000000");
    mask.setAttr("width", "2000000");
    mask.setAttr("height", "2000000");

    const visibleArea = createSvgElement(this.contentEl, "rect");
    visibleArea.setAttr("x", "-1000000");
    visibleArea.setAttr("y", "-1000000");
    visibleArea.setAttr("width", "2000000");
    visibleArea.setAttr("height", "2000000");
    visibleArea.setAttr("fill", "white");
    mask.appendChild(visibleArea);

    const cutout = createSvgElement(this.contentEl, "rect");
    cutout.setAttr("x", String(point.x - size.width / 2));
    cutout.setAttr("y", String(point.y - size.height / 2));
    cutout.setAttr("width", String(size.width));
    cutout.setAttr("height", String(size.height));
    cutout.setAttr("rx", String(size.height / 2));
    cutout.setAttr("ry", String(size.height / 2));
    cutout.setAttr("fill", "black");
    cutout.setAttr("data-edge-label-mask-cutout", edgeId);
    mask.appendChild(cutout);
    defs.appendChild(mask);
    return maskId;
  }

  private updateEdgeLabelMask(edgeId: string, label: string, point: Point): void {
    const cutout =
      Array.from(this.edgeSvgEl?.querySelectorAll<SVGRectElement>("rect[data-edge-label-mask-cutout]") ?? []).find(
        (element) => element.getAttr("data-edge-label-mask-cutout") === edgeId
      ) ?? null;
    if (!cutout) {
      return;
    }
    const size = this.edgeLabelMaskSize(label);
    cutout.setAttr("x", String(point.x - size.width / 2));
    cutout.setAttr("y", String(point.y - size.height / 2));
    cutout.setAttr("width", String(size.width));
    cutout.setAttr("height", String(size.height));
    cutout.setAttr("rx", String(size.height / 2));
    cutout.setAttr("ry", String(size.height / 2));
  }

  private edgeLabelMaskId(edgeId: string): string {
    return `${this.edgeMarkerId}-label-mask-${edgeId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  }

  private edgeLabelMaskSize(label: string): Size {
    return this.edgeLabelLayout(label);
  }

  private renderEdgeLabelControl(edgeId: string, label: string | undefined, point: Point, color: string | undefined): void {
    if (!this.edgeOverlayEl) {
      return;
    }

    const isSelected = edgeId === this.selectedEdgeId;
    const isEditing = edgeId === this.editingEdgeLabelId;
    const visibleLabel = label?.trim() ?? "";
    if (!visibleLabel && !isSelected && !isEditing) {
      return;
    }
    const labelColor = "var(--text-normal)";

    if (isEditing) {
      const inputLabelColor = color ?? labelColor;
      const input = this.edgeOverlayEl.createEl("input", {
        cls: "whiteboard-edge-label-input",
        attr: {
          type: "text",
          value: visibleLabel,
          "aria-label": "Edge label"
        }
      });
      input.style.setProperty("--whiteboard-edge-label-color", inputLabelColor);
      const editWidth = this.edgeLabelEditWidth(visibleLabel);
      input.setAttr("data-whiteboard-edge-label-edit-width-base", String(editWidth));
      input.style.setProperty("--whiteboard-edge-label-edit-width", `${editWidth * this.viewportZoom()}px`);
      this.positionEdgeOverlay(input, point);

      let committed = false;
      const commit = async () => {
        if (committed) {
          return;
        }
        committed = true;
        await this.commitEdgeLabelEdit(edgeId, input.value);
      };
      input.addEventListener("pointerdown", (event) => event.stopPropagation());
      input.addEventListener("click", (event) => event.stopPropagation());
      input.addEventListener("input", () => {
        const nextWidth = this.edgeLabelEditWidth(input.value);
        input.setAttr("data-whiteboard-edge-label-edit-width-base", String(nextWidth));
        input.style.setProperty("--whiteboard-edge-label-edit-width", `${nextWidth * this.viewportZoom()}px`);
        this.updateEdgeLabelMask(edgeId, input.value, point);
      });
      input.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.showEdgeMenu(event, edgeId);
      });
      input.addEventListener("blur", () => {
        void commit();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          committed = true;
          this.editingEdgeLabelId = null;
          this.pendingEdgeLabelFocusId = null;
          this.renderEdges();
        }
      });

      if (this.pendingEdgeLabelFocusId === edgeId) {
        this.pendingEdgeLabelFocusId = null;
        input.focus();
        input.select();
      }
      return;
    }

    const button = this.edgeOverlayEl.createEl("button", {
      cls: "whiteboard-edge-label-control",
      attr: {
        type: "button",
        "aria-label": visibleLabel ? "Edit edge label" : "Add edge label"
      }
    });
    button.toggleClass("is-empty", !visibleLabel);
    button.toggleClass("is-selected", isSelected);
    button.setText(visibleLabel);
    button.style.setProperty("--whiteboard-edge-label-color", labelColor);
    this.positionEdgeOverlay(button, point);
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (this.selectedEdgeId === edgeId) {
        void this.startEdgeLabelEdit(edgeId);
      } else {
        void this.selectEdge(edgeId);
      }
    });
    button.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.startEdgeLabelEdit(edgeId);
    });
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.showEdgeMenu(event, edgeId);
    });
  }

  private edgeLabelEditWidth(label: string): number {
    return this.edgeLabelLayout(label).width;
  }

  private edgeLabelLayout(label: string): Size {
    const text = label.trim().replace(/\s+/g, " ");
    if (!text) {
      return { width: EDGE_LABEL_MIN_WIDTH, height: EDGE_LABEL_MIN_HEIGHT };
    }

    const maxContentWidth = EDGE_LABEL_MAX_WIDTH - EDGE_LABEL_PADDING_X * 2;
    const lines = this.wrapEdgeLabelText(text, maxContentWidth);
    const longestLine = Math.max(...lines.map((line) => this.edgeLabelTextWidth(line)));
    return {
      width: Math.min(EDGE_LABEL_MAX_WIDTH, Math.max(EDGE_LABEL_MIN_WIDTH, longestLine + EDGE_LABEL_PADDING_X * 2)),
      height: Math.max(EDGE_LABEL_MIN_HEIGHT, lines.length * EDGE_LABEL_FONT_SIZE * EDGE_LABEL_LINE_HEIGHT + EDGE_LABEL_PADDING_Y * 2)
    };
  }

  private wrapEdgeLabelText(text: string, maxContentWidth: number): string[] {
    const lines: string[] = [];
    let currentLine = "";
    for (const word of text.split(" ")) {
      const nextLine = currentLine ? `${currentLine} ${word}` : word;
      if (this.edgeLabelTextWidth(nextLine) <= maxContentWidth) {
        currentLine = nextLine;
        continue;
      }
      if (currentLine) {
        lines.push(currentLine);
      }
      if (this.edgeLabelTextWidth(word) <= maxContentWidth) {
        currentLine = word;
      } else {
        const split = this.splitEdgeLabelWord(word, maxContentWidth);
        lines.push(...split.slice(0, -1));
        currentLine = split[split.length - 1] ?? "";
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
    return lines.length > 0 ? lines : [text];
  }

  private splitEdgeLabelWord(word: string, maxContentWidth: number): string[] {
    const lines: string[] = [];
    let currentLine = "";
    for (const char of Array.from(word)) {
      const nextLine = `${currentLine}${char}`;
      if (currentLine && this.edgeLabelTextWidth(nextLine) > maxContentWidth) {
        lines.push(currentLine);
        currentLine = char;
      } else {
        currentLine = nextLine;
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
    return lines;
  }

  private edgeLabelTextWidth(text: string): number {
    return Array.from(text).reduce((width, char) => width + this.edgeLabelCharWidth(char), 0);
  }

  private edgeLabelCharWidth(char: string): number {
    if (/\s/.test(char)) {
      return 3.2;
    }
    if (/[\u3400-\u9fff]/.test(char)) {
      return EDGE_LABEL_FONT_SIZE;
    }
    if (/[A-Z0-9]/.test(char)) {
      return 6.8;
    }
    if (/[.,:;|!'"`]/.test(char)) {
      return 3.4;
    }
    return 6.1;
  }

  private renderEdgeEndpointControl(
    edgeId: string,
    endpoint: EdgeEndpoint,
    point: Point,
    side: ConnectionSide,
    hasArrow: boolean,
    color: string | undefined
  ): void {
    if (!this.edgeOverlayEl) {
      return;
    }

    const handle = this.edgeOverlayEl.createEl("button", {
      cls: `whiteboard-edge-endpoint whiteboard-edge-endpoint-${side}`,
      attr: {
        type: "button",
        "aria-label": hasArrow ? "Hide arrow at this end" : "Show arrow at this end",
        "data-edge-endpoint": endpoint
      }
    });
    if (color) {
      handle.style.setProperty("--whiteboard-edge-control-color", color);
    }
    this.positionEdgeOverlay(handle, point);
    handle.addEventListener("pointerdown", (event) => this.beginEdgeEndpointDrag(event, edgeId, endpoint));
    handle.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.showEdgeEndpointMenu(event, edgeId, endpoint);
    });
  }

  private renderEdgeToolbox(edgeId: string, edge: RenderedEdge, point: Point): void {
    if (!this.edgeToolboxLayerEl) {
      return;
    }

    const toolbox = this.edgeToolboxLayerEl.createDiv({
      cls: "whiteboard-edge-toolbox",
      attr: { "data-edge-id": edgeId }
    });
    const arrowGroup = toolbox.createDiv({ cls: "whiteboard-edge-toolbox-group" });
    this.renderEdgeToolboxArrowButton(arrowGroup, edgeId, "from", edge.fromArrow === true);
    this.renderEdgeToolboxArrowButton(arrowGroup, edgeId, "to", edge.toArrow === true);

    const colorGroup = toolbox.createDiv({ cls: "whiteboard-edge-toolbox-group whiteboard-edge-toolbox-colors" });
    for (const option of EDGE_COLOR_OPTIONS) {
      const swatch = colorGroup.createEl("button", {
        cls: "whiteboard-edge-color-swatch",
        attr: {
          type: "button",
          "aria-label": option.label
        }
      });
      swatch.toggleClass("is-active", (edge.color ?? null) === option.value);
      if (option.swatch) {
        swatch.style.setProperty("--whiteboard-edge-swatch", option.swatch);
      } else {
        swatch.addClass("is-default");
      }
      swatch.addEventListener("pointerdown", (event) => event.stopPropagation());
      swatch.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void this.setEdgeColor(edgeId, option.value);
      });
    }

    toolbox.addEventListener("pointerdown", (event) => event.stopPropagation());
    toolbox.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    this.positionEdgeToolbox(toolbox, point);
  }

  private renderEdgeToolboxArrowButton(parent: HTMLElement, edgeId: string, endpoint: EdgeEndpoint, enabled: boolean): void {
    const button = parent.createEl("button", {
      cls: `whiteboard-edge-toolbox-button whiteboard-edge-toolbox-arrow whiteboard-edge-toolbox-arrow-${endpoint}`,
      attr: {
        type: "button",
        "aria-label": endpoint === "from" ? "Arrow at first end" : "Arrow at second end"
      }
    });
    button.toggleClass("is-active", enabled);
    setIcon(button, endpoint === "from" ? "arrow-left" : "arrow-right");
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.toggleEdgeEndpointArrow(edgeId, endpoint);
    });
  }

  private positionEdgeToolbox(toolbox: HTMLElement, point: Point): void {
    if (!this.viewportEl || !this.model) {
      return;
    }
    const viewportPoint = this.worldToViewportPoint(point);
    const width = this.viewportEl.clientWidth;
    const height = this.viewportEl.clientHeight;
    const x = Math.min(Math.max(viewportPoint.x, 28), Math.max(28, width - 28));
    const y = Math.min(Math.max(viewportPoint.y, 18), Math.max(18, height - 18));
    const shouldFlipAbove = y > height - 72;
    toolbox.style.setProperty("--whiteboard-edge-toolbox-x", `${x}px`);
    toolbox.style.setProperty("--whiteboard-edge-toolbox-y", `${y}px`);
    toolbox.toggleClass("is-above", shouldFlipAbove);
  }

  private positionEdgeOverlay(element: HTMLElement, point: Point): void {
    element.setAttr("data-whiteboard-world-x", String(point.x));
    element.setAttr("data-whiteboard-world-y", String(point.y));
    this.applyEdgeOverlayPosition(element, point);
  }

  private applyEdgeOverlayPosition(element: HTMLElement, point: Point): void {
    const viewportPoint = this.worldToViewportPoint(point);
    element.style.setProperty("--whiteboard-edge-overlay-x", `${viewportPoint.x}px`);
    element.style.setProperty("--whiteboard-edge-overlay-y", `${viewportPoint.y}px`);
  }

  private updateEdgeOverlayPositions(): void {
    if (!this.edgeOverlayEl) {
      return;
    }
    const zoom = this.viewportZoom();
    this.edgeOverlayEl.querySelectorAll<HTMLElement>("[data-whiteboard-world-x][data-whiteboard-world-y]").forEach((element) => {
      const x = Number(element.getAttr("data-whiteboard-world-x"));
      const y = Number(element.getAttr("data-whiteboard-world-y"));
      if (Number.isFinite(x) && Number.isFinite(y)) {
        this.applyEdgeOverlayPosition(element, { x, y });
      }
      const editWidth = Number(element.getAttr("data-whiteboard-edge-label-edit-width-base"));
      if (Number.isFinite(editWidth)) {
        element.style.setProperty("--whiteboard-edge-label-edit-width", `${editWidth * zoom}px`);
      }
    });
  }

  private async selectEdge(edgeId: string): Promise<void> {
    if (!this.findEdge(edgeId)) {
      return;
    }
    if (this.activeEditorCardId) {
      await this.exitActiveEditor();
    }
    this.selectedCardIds.clear();
    this.clearPendingConnection();
    this.selectedEdgeId = edgeId;
    this.editingEdgeLabelId = null;
    this.pendingEdgeLabelFocusId = null;
    this.applySelectionClasses();
    this.renderEdges();
    this.updateToolbarControls();
  }

  private async startEdgeLabelEdit(edgeId: string): Promise<void> {
    if (!this.findEdge(edgeId)) {
      return;
    }
    await this.selectEdge(edgeId);
    this.editingEdgeLabelId = edgeId;
    this.pendingEdgeLabelFocusId = edgeId;
    this.renderEdges();
  }

  private async commitEdgeLabelEdit(edgeId: string, value: string): Promise<void> {
    const edge = this.findEdge(edgeId);
    if (!edge) {
      return;
    }
    const label = value.trim();
    edge.label = label.length > 0 ? label : undefined;
    this.editingEdgeLabelId = null;
    this.pendingEdgeLabelFocusId = null;
    await this.saveBoardNow();
    this.renderEdges();
  }

  private beginEdgeEndpointDrag(event: PointerEvent, edgeId: string, endpoint: EdgeEndpoint): void {
    if (!this.model || event.button !== 0) {
      return;
    }
    const edge = this.findEdge(edgeId);
    if (!edge) {
      return;
    }
    const movingCard = this.findCard(endpoint === "from" ? edge.from : edge.to);
    const fixedCard = this.findCard(endpoint === "from" ? edge.to : edge.from);
    if (!movingCard || !fixedCard) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    handle?.setPointerCapture?.(event.pointerId);

    const fixedSide =
      endpoint === "from"
        ? this.resolveConnectionSide(fixedCard, this.cardCenterPoint(movingCard), edge.toSide)
        : this.resolveConnectionSide(fixedCard, this.cardCenterPoint(movingCard), edge.fromSide);
    const movingSide =
      endpoint === "from"
        ? this.resolveConnectionSide(movingCard, this.cardCenterPoint(fixedCard), edge.fromSide)
        : this.resolveConnectionSide(movingCard, this.cardCenterPoint(fixedCard), edge.toSide);
    const movingAnchorClient = this.worldToClientPoint(this.cardSidePoint(movingCard, movingSide));
    this.selectedCardIds.clear();
    this.selectedEdgeId = edgeId;
    this.editingEdgeLabelId = null;
    this.clearPendingConnection();
    this.dragState = {
      kind: "edge-endpoint",
      edgeId,
      endpoint,
      movingCardId: movingCard.id,
      movingSide,
      fixedCardId: fixedCard.id,
      fixedSide,
      anchorClientX: movingAnchorClient.x,
      anchorClientY: movingAnchorClient.y,
      startClientX: event.clientX,
      startClientY: event.clientY,
      currentClientX: event.clientX,
      currentClientY: event.clientY,
      targetCardId: null,
      targetSide: null,
      moved: false
    };
    this.hideConnectionPreview();
    this.applySelectionClasses();
  }

  private async toggleEdgeEndpointArrow(edgeId: string, endpoint: EdgeEndpoint): Promise<void> {
    const edge = this.findEdge(edgeId);
    if (!edge) {
      return;
    }
    if (endpoint === "from") {
      edge.fromArrow = !edge.fromArrow;
    } else {
      edge.toArrow = !edge.toArrow;
    }
    this.selectedEdgeId = edgeId;
    await this.saveBoardNow();
    this.renderEdges();
    this.applySelectionClasses();
  }

  private async setEdgeColor(edgeId: string, color: string | null): Promise<void> {
    const edge = this.findEdge(edgeId);
    if (!edge) {
      return;
    }
    edge.color = color ?? undefined;
    this.selectedEdgeId = edgeId;
    await this.saveBoardNow();
    this.renderEdges();
    this.applySelectionClasses();
  }

  private async reconnectEdgeEndpoint(
    edgeId: string,
    endpoint: EdgeEndpoint,
    targetCardId: string,
    targetSide: ConnectionSide | null
  ): Promise<void> {
    if (!this.model) {
      return;
    }
    const edge = this.findEdge(edgeId);
    if (!edge) {
      return;
    }
    const otherCardId = endpoint === "from" ? edge.to : edge.from;
    const currentCardId = endpoint === "from" ? edge.from : edge.to;
    const currentSide = endpoint === "from" ? edge.fromSide : edge.toSide;
    if (targetCardId === otherCardId) {
      this.renderEdges();
      this.applySelectionClasses();
      return;
    }
    if (targetCardId === currentCardId && (!targetSide || targetSide === currentSide)) {
      this.renderEdges();
      this.applySelectionClasses();
      return;
    }

    const nextFrom = endpoint === "from" ? targetCardId : edge.from;
    const nextTo = endpoint === "to" ? targetCardId : edge.to;
    if (targetCardId !== currentCardId && this.model.edges.some((candidate) => candidate.id !== edgeId && this.edgePairKey(candidate.from, candidate.to) === this.edgePairKey(nextFrom, nextTo))) {
      new Notice("Cards are already connected.");
      this.renderEdges();
      this.applySelectionClasses();
      return;
    }

    if (endpoint === "from") {
      edge.from = targetCardId;
      edge.fromSide = targetSide ?? undefined;
    } else {
      edge.to = targetCardId;
      edge.toSide = targetSide ?? undefined;
    }
    this.selectedEdgeId = edgeId;
    await this.saveBoardNow();
    this.renderEdges();
    this.applySelectionClasses();
  }

  private showEdgeMenu(event: MouseEvent, edgeId: string): void {
    if (!this.findEdge(edgeId)) {
      return;
    }
    void this.selectEdge(edgeId).then(() => {
      const menu = new Menu();
      menu.addItem((item) => {
        item.setTitle("Edit label").setIcon("text-cursor-input").onClick(() => {
          void this.startEdgeLabelEdit(edgeId);
        });
      });
      menu.addItem((item) => {
        item.setTitle("Delete edge").setIcon("trash-2").onClick(() => {
          void this.deleteEdge(edgeId);
        });
      });
      this.showManagedMenu(menu, event);
    });
  }

  private showEdgeEndpointMenu(event: MouseEvent, edgeId: string, endpoint: EdgeEndpoint): void {
    if (!this.findEdge(edgeId)) {
      return;
    }
    void this.selectEdge(edgeId).then(() => {
      const edge = this.findEdge(edgeId);
      const hasArrow = endpoint === "from" ? edge?.fromArrow === true : edge?.toArrow === true;
      const menu = new Menu();
      menu.addItem((item) => {
        item
          .setTitle(hasArrow ? "Hide arrow here" : "Show arrow here")
          .setIcon(hasArrow ? "minus" : "arrow-big-down")
          .onClick(() => {
            void this.toggleEdgeEndpointArrow(edgeId, endpoint);
          });
      });
      menu.addItem((item) => {
        item.setTitle("Delete edge").setIcon("trash-2").onClick(() => {
          void this.deleteEdge(edgeId);
        });
      });
      this.showManagedMenu(menu, event);
    });
  }

  private beginConnection(event: PointerEvent, card: WhiteboardCard, side: ConnectionSide): void {
    if (!this.model || event.button !== 0 || !this.canConnectCard(card)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.closeActiveMenu();

    const previousPendingFromId = this.pendingEdgeFromId;
    const previousPendingFromSide = this.pendingEdgeFromSide;
    if (previousPendingFromId && previousPendingFromId !== card.id) {
      void this.createExplicitEdge(previousPendingFromId, card.id, previousPendingFromSide, side);
      return;
    }

    const connector = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    connector?.setPointerCapture?.(event.pointerId);

    this.pendingEdgeFromId = card.id;
    this.pendingEdgeFromSide = side;
    this.selectedCardId = card.id;
    this.selectedEdgeId = null;
    this.editingEdgeLabelId = null;
    this.dragState = {
      kind: "connect",
      fromCardId: card.id,
      fromSide: side,
      previousPendingFromId,
      previousPendingFromSide,
      startClientX: event.clientX,
      startClientY: event.clientY,
      currentClientX: event.clientX,
      currentClientY: event.clientY,
      targetCardId: null,
      targetSide: null,
      moved: false
    };
    this.updateConnectionPreview(this.dragState);
    this.applySelectionClasses();
  }

  private async createExplicitEdge(
    from: string,
    to: string,
    fromSide: ConnectionSide | null,
    toSide: ConnectionSide | null
  ): Promise<boolean> {
    const fromCard = this.findCard(from);
    const toCard = this.findCard(to);
    if (!this.model || from === to || !fromCard || !toCard || !this.canConnectCard(fromCard) || !this.canConnectCard(toCard)) {
      this.clearPendingConnection();
      this.applySelectionClasses();
      return false;
    }

    if (this.model.edges.some((edge) => this.edgePairKey(edge.from, edge.to) === this.edgePairKey(from, to))) {
      new Notice("Cards are already connected.");
      this.clearPendingConnection();
      this.applySelectionClasses();
      return false;
    }

    const existingIds = new Set(this.model.edges.map((edge) => edge.id));
    this.model.edges.push({
      id: makeEdgeId(from, to, existingIds),
      from,
      to,
      fromSide: fromSide ?? undefined,
      toSide: toSide ?? undefined,
      fromArrow: false,
      toArrow: true,
      graphMode: "whiteboard-only"
    });
    await this.saveBoardNow();
    this.clearPendingConnection();
    this.setSelectedCardIds([from, to]);
    this.renderEdges();
    this.applySelectionClasses();
    return true;
  }

  private updateConnectionPreview(dragState: Extract<DragState, { kind: "connect" }>): void {
    if (!this.edgeSvgEl) {
      return;
    }
    const from = this.findCard(dragState.fromCardId);
    if (!from) {
      this.hideConnectionPreview();
      return;
    }

    if (!this.edgePreviewEl || !this.edgePreviewEl.isConnected) {
      this.edgePreviewEl = createSvgElement(this.contentEl, "path");
      this.edgePreviewEl.addClass("whiteboard-edge-preview");
      this.edgeSvgEl.appendChild(this.edgePreviewEl);
    }
    this.applyEdgePreviewColor(undefined);

    const start = this.cardSidePoint(from, dragState.fromSide);
    dragState.targetCardId = null;
    dragState.targetSide = null;
    const target = this.connectionTargetFromPoint(dragState.currentClientX, dragState.currentClientY);
    if (target && target.card.id !== dragState.fromCardId) {
      const targetSide = target.side ?? this.resolveConnectionSide(target.card, start);
      dragState.targetCardId = target.card.id;
      dragState.targetSide = targetSide;
      const end = this.cardSidePoint(target.card, targetSide);
      this.edgePreviewEl.setAttr("d", this.connectionPath(start, end, dragState.fromSide, targetSide));
      return;
    }

    const end = this.screenToWorld(dragState.currentClientX, dragState.currentClientY);
    this.edgePreviewEl.setAttr("d", this.connectionPath(start, end, dragState.fromSide, this.oppositeSide(dragState.fromSide)));
  }

  private updatePendingConnectionPreview(clientX: number, clientY: number): void {
    if (!this.pendingEdgeFromId || !this.pendingEdgeFromSide) {
      return;
    }
    this.updateConnectionPreview({
      kind: "connect",
      fromCardId: this.pendingEdgeFromId,
      fromSide: this.pendingEdgeFromSide,
      previousPendingFromId: null,
      previousPendingFromSide: null,
      startClientX: clientX,
      startClientY: clientY,
      currentClientX: clientX,
      currentClientY: clientY,
      targetCardId: null,
      targetSide: null,
      moved: false
    });
  }

  private updateEndpointReconnectPreview(dragState: Extract<DragState, { kind: "edge-endpoint" }>): void {
    if (!this.edgeSvgEl) {
      return;
    }
    if (!dragState.moved) {
      this.hideConnectionPreview();
      return;
    }
    const fixedCard = this.findCard(dragState.fixedCardId);
    if (!fixedCard) {
      this.hideConnectionPreview();
      return;
    }

    if (!this.edgePreviewEl || !this.edgePreviewEl.isConnected) {
      this.edgePreviewEl = createSvgElement(this.contentEl, "path");
      this.edgePreviewEl.addClass("whiteboard-edge-preview");
      this.edgeSvgEl.appendChild(this.edgePreviewEl);
    }
    this.applyEdgePreviewColor(this.findEdge(dragState.edgeId)?.color);

    const fixedPoint = this.cardSidePoint(fixedCard, dragState.fixedSide);
    dragState.targetCardId = null;
    dragState.targetSide = null;
    const withinOriginalAnchorRadius =
      Math.hypot(dragState.currentClientX - dragState.anchorClientX, dragState.currentClientY - dragState.anchorClientY) <=
      EDGE_ENDPOINT_EFFECTIVE_RADIUS;
    if (withinOriginalAnchorRadius) {
      const cursorPoint = this.screenToWorld(dragState.currentClientX, dragState.currentClientY);
      if (dragState.endpoint === "from") {
        this.edgePreviewEl.setAttr("d", this.connectionPath(cursorPoint, fixedPoint, dragState.movingSide, dragState.fixedSide));
      } else {
        this.edgePreviewEl.setAttr("d", this.connectionPath(fixedPoint, cursorPoint, dragState.fixedSide, dragState.movingSide));
      }
      return;
    }

    const target = this.connectionTargetFromPoint(dragState.currentClientX, dragState.currentClientY);
    if (target) {
      const targetSide = target.side ?? this.resolveConnectionSide(target.card, fixedPoint);
      if (!this.isValidEndpointTarget(dragState, target.card.id, targetSide)) {
        const cursorPoint = this.screenToWorld(dragState.currentClientX, dragState.currentClientY);
        if (dragState.endpoint === "from") {
          this.edgePreviewEl.setAttr("d", this.connectionPath(cursorPoint, fixedPoint, this.oppositeSide(dragState.fixedSide), dragState.fixedSide));
        } else {
          this.edgePreviewEl.setAttr("d", this.connectionPath(fixedPoint, cursorPoint, dragState.fixedSide, this.oppositeSide(dragState.fixedSide)));
        }
        return;
      }
      dragState.targetCardId = target.card.id;
      dragState.targetSide = targetSide;
      const targetPoint = this.cardSidePoint(target.card, targetSide);
      if (dragState.endpoint === "from") {
        this.edgePreviewEl.setAttr("d", this.connectionPath(targetPoint, fixedPoint, targetSide, dragState.fixedSide));
      } else {
        this.edgePreviewEl.setAttr("d", this.connectionPath(fixedPoint, targetPoint, dragState.fixedSide, targetSide));
      }
      return;
    }

    const cursorPoint = this.screenToWorld(dragState.currentClientX, dragState.currentClientY);
    if (dragState.endpoint === "from") {
      this.edgePreviewEl.setAttr("d", this.connectionPath(cursorPoint, fixedPoint, this.oppositeSide(dragState.fixedSide), dragState.fixedSide));
    } else {
      this.edgePreviewEl.setAttr("d", this.connectionPath(fixedPoint, cursorPoint, dragState.fixedSide, this.oppositeSide(dragState.fixedSide)));
    }
  }

  private hideConnectionPreview(): void {
    this.edgePreviewEl?.remove();
    this.edgePreviewEl = null;
  }

  private applyEdgePreviewColor(color: string | undefined): void {
    if (!this.edgePreviewEl) {
      return;
    }
    if (color) {
      this.edgePreviewEl.style.stroke = color;
    } else {
      this.edgePreviewEl.style.removeProperty("stroke");
    }
  }

  private connectionDropTarget(
    dragState: Extract<DragState, { kind: "connect" }>,
    clientX: number,
    clientY: number
  ): { card: WhiteboardCard; side: ConnectionSide } | null {
    const fromCard = this.findCard(dragState.fromCardId);
    const start = fromCard ? this.cardSidePoint(fromCard, dragState.fromSide) : null;
    const direct = this.connectionTargetFromPoint(clientX, clientY);
    if (direct && direct.card.id !== dragState.fromCardId) {
      return {
        card: direct.card,
        side: direct.side ?? (start ? this.resolveConnectionSide(direct.card, start) : this.nearestCardSide(direct.card, this.screenToWorld(clientX, clientY)))
      };
    }

    const cached = this.cachedConnectionTarget(dragState.targetCardId, dragState.targetSide);
    return cached && cached.card.id !== dragState.fromCardId ? cached : null;
  }

  private endpointDropTarget(
    dragState: Extract<DragState, { kind: "edge-endpoint" }>,
    clientX: number,
    clientY: number
  ): { card: WhiteboardCard; side: ConnectionSide } | null {
    const fixedCard = this.findCard(dragState.fixedCardId);
    const fixedPoint = fixedCard ? this.cardSidePoint(fixedCard, dragState.fixedSide) : null;
    const direct = this.connectionTargetFromPoint(clientX, clientY);
    if (direct) {
      const side = direct.side ?? (fixedPoint ? this.resolveConnectionSide(direct.card, fixedPoint) : this.nearestCardSide(direct.card, this.screenToWorld(clientX, clientY)));
      if (!this.isValidEndpointTarget(dragState, direct.card.id, side)) {
        return null;
      }
      return {
        card: direct.card,
        side
      };
    }

    const cached = this.cachedConnectionTarget(dragState.targetCardId, dragState.targetSide);
    return cached && this.isValidEndpointTarget(dragState, cached.card.id, cached.side) ? cached : null;
  }

  private isValidEndpointTarget(
    dragState: Extract<DragState, { kind: "edge-endpoint" }>,
    targetCardId: string,
    targetSide: ConnectionSide
  ): boolean {
    if (targetCardId === dragState.fixedCardId) {
      return false;
    }
    return targetCardId !== dragState.movingCardId || targetSide !== dragState.movingSide;
  }

  private cachedConnectionTarget(cardId: string | null, side: ConnectionSide | null): { card: WhiteboardCard; side: ConnectionSide } | null {
    if (!cardId || !side) {
      return null;
    }
    const card = this.findCard(cardId);
    return card && this.canConnectCard(card) ? { card, side } : null;
  }

  private connectionTargetFromPoint(clientX: number, clientY: number): { card: WhiteboardCard; side: ConnectionSide | null } | null {
    const element = this.contentEl.ownerDocument.elementFromPoint(clientX, clientY);
    if (element instanceof HTMLElement) {
      const cardEl = element.closest<HTMLElement>(".whiteboard-card");
      const cardId = cardEl?.getAttr("data-card-id");
      const card = cardId ? this.findCard(cardId) : null;
      if (card && this.canConnectCard(card)) {
        const connectorSide = this.connectionSideFromElement(element);
        const worldPoint = this.screenToWorld(clientX, clientY);
        return { card, side: connectorSide ?? this.nearestCardSide(card, worldPoint) };
      }
    }

    return this.connectionTargetNearAnchor(clientX, clientY);
  }

  private connectionTargetNearAnchor(clientX: number, clientY: number): { card: WhiteboardCard; side: ConnectionSide } | null {
    if (!this.model) {
      return null;
    }

    let best: { card: WhiteboardCard; side: ConnectionSide; distance: number } | null = null;
    for (const card of this.model.cards) {
      if (!this.canConnectCard(card)) {
        continue;
      }
      for (const side of ["top", "right", "bottom", "left"] as ConnectionSide[]) {
        const anchor = this.worldToClientPoint(this.cardSidePoint(card, side));
        const distance = Math.hypot(clientX - anchor.x, clientY - anchor.y);
        if (distance <= EDGE_ENDPOINT_EFFECTIVE_RADIUS && (!best || distance < best.distance)) {
          best = { card, side, distance };
        }
      }
    }

    return best ? { card: best.card, side: best.side } : null;
  }

  private connectionSideFromElement(element: HTMLElement): ConnectionSide | null {
    const connector = element.closest<HTMLElement>(".whiteboard-card-connector");
    const side = connector?.getAttr("data-connection-side");
    return side === "top" || side === "right" || side === "bottom" || side === "left" ? side : null;
  }

  private cardCenterPoint(card: WhiteboardCard): Point {
    const size = this.resolveCardSize(card);
    return {
      x: card.x + size.width / 2,
      y: card.y + size.height / 2
    };
  }

  private cardSidePoint(card: WhiteboardCard, side: ConnectionSide): Point {
    const size = this.resolveCardSize(card);
    if (side === "top") {
      return { x: card.x + size.width / 2, y: card.y };
    }
    if (side === "right") {
      return { x: card.x + size.width, y: card.y + size.height / 2 };
    }
    if (side === "bottom") {
      return { x: card.x + size.width / 2, y: card.y + size.height };
    }
    return { x: card.x, y: card.y + size.height / 2 };
  }

  private resolveConnectionSide(card: WhiteboardCard, toward: Point, preferred?: ConnectionSide | "auto"): ConnectionSide {
    if (preferred && preferred !== "auto") {
      return preferred;
    }
    const center = this.cardCenterPoint(card);
    const dx = toward.x - center.x;
    const dy = toward.y - center.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? "right" : "left";
    }
    return dy >= 0 ? "bottom" : "top";
  }

  private nearestCardSide(card: WhiteboardCard, point: Point): ConnectionSide {
    const size = this.resolveCardSize(card);
    const distances: Array<{ side: ConnectionSide; distance: number }> = [
      { side: "top", distance: Math.abs(point.y - card.y) },
      { side: "right", distance: Math.abs(point.x - (card.x + size.width)) },
      { side: "bottom", distance: Math.abs(point.y - (card.y + size.height)) },
      { side: "left", distance: Math.abs(point.x - card.x) }
    ];
    distances.sort((a, b) => a.distance - b.distance);
    return distances[0].side;
  }

  private connectionGeometry(start: Point, end: Point, fromSide: ConnectionSide, toSide: ConnectionSide): { path: string; midpoint: Point } {
    const fromVector = this.connectionSideVector(fromSide);
    const toVector = this.connectionSideVector(toSide);
    const distance = Math.max(72, Math.min(240, Math.hypot(end.x - start.x, end.y - start.y) * 0.42));
    const c1 = {
      x: start.x + fromVector.x * distance,
      y: start.y + fromVector.y * distance
    };
    const c2 = {
      x: end.x + toVector.x * distance,
      y: end.y + toVector.y * distance
    };
    return {
      path: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
      midpoint: this.cubicBezierHalfLengthPoint(start, c1, c2, end)
    };
  }

  private connectionPath(start: Point, end: Point, fromSide: ConnectionSide, toSide: ConnectionSide): string {
    return this.connectionGeometry(start, end, fromSide, toSide).path;
  }

  private cubicBezierHalfLengthPoint(start: Point, c1: Point, c2: Point, end: Point): Point {
    const samples = 24;
    const points: Point[] = [];
    for (let index = 0; index <= samples; index += 1) {
      points.push(this.cubicBezierPoint(start, c1, c2, end, index / samples));
    }

    let totalLength = 0;
    const segmentLengths: number[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const length = Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
      segmentLengths.push(length);
      totalLength += length;
    }

    const targetLength = totalLength / 2;
    let walked = 0;
    for (let index = 0; index < segmentLengths.length; index += 1) {
      const segmentLength = segmentLengths[index];
      if (walked + segmentLength >= targetLength) {
        const ratio = segmentLength === 0 ? 0 : (targetLength - walked) / segmentLength;
        const a = points[index];
        const b = points[index + 1];
        return {
          x: a.x + (b.x - a.x) * ratio,
          y: a.y + (b.y - a.y) * ratio
        };
      }
      walked += segmentLength;
    }

    return this.cubicBezierPoint(start, c1, c2, end, 0.5);
  }

  private cubicBezierPoint(start: Point, c1: Point, c2: Point, end: Point, t: number): Point {
    const inverse = 1 - t;
    const a = inverse * inverse * inverse;
    const b = 3 * inverse * inverse * t;
    const c = 3 * inverse * t * t;
    const d = t * t * t;
    return {
      x: a * start.x + b * c1.x + c * c2.x + d * end.x,
      y: a * start.y + b * c1.y + c * c2.y + d * end.y
    };
  }

  private connectionSideVector(side: ConnectionSide): Point {
    if (side === "top") {
      return { x: 0, y: -1 };
    }
    if (side === "right") {
      return { x: 1, y: 0 };
    }
    if (side === "bottom") {
      return { x: 0, y: 1 };
    }
    return { x: -1, y: 0 };
  }

  private oppositeSide(side: ConnectionSide): ConnectionSide {
    if (side === "top") {
      return "bottom";
    }
    if (side === "right") {
      return "left";
    }
    if (side === "bottom") {
      return "top";
    }
    return "right";
  }

  private resizeFromHandle(
    dragState: Extract<DragState, { kind: "resize" }>,
    deltaX: number,
    deltaY: number
  ): { x: number; y: number; size: Size } {
    const handle = dragState.handle;
    let x = dragState.startX;
    let y = dragState.startY;
    let width = dragState.startWidth;
    let height = dragState.startHeight;

    if (handle.includes("e")) {
      width = dragState.startWidth + deltaX;
    }
    if (handle.includes("s")) {
      height = dragState.startHeight + deltaY;
    }
    if (handle.includes("w")) {
      x = dragState.startX + deltaX;
      width = dragState.startWidth - deltaX;
    }
    if (handle.includes("n")) {
      y = dragState.startY + deltaY;
      height = dragState.startHeight - deltaY;
    }

    return {
      x,
      y,
      size: {
        width: Math.max(180, width),
        height: Math.max(120, height)
      }
    };
  }

  private async commitResize(card: WhiteboardCard): Promise<void> {
    if (!this.model) {
      return;
    }

    const size = this.resolveCardSize(card);
    if (card.type === "note" && card.path) {
      const note = this.notes.get(card.path);
      if (note && (note.defaults.width === undefined || note.defaults.height === undefined)) {
        await this.flushCardNote(card);
        await this.updateNoteCardDefaults(card.path, {
          width: size.width,
          height: size.height
        });
        card.width = undefined;
        card.height = undefined;
        await this.reloadNote(card.path);
      }
    }

    await this.saveBoardNow();
    this.applyCardBox(card);
    this.renderEdges();
    this.applySelectionClasses();
  }

  private async deleteSelectedCard(): Promise<void> {
    const selectedIds = this.selectedCardIdsArray();
    if (selectedIds.length === 0) {
      return;
    }
    await this.deleteCards(selectedIds);
  }

  private async deleteEdge(edgeId: string): Promise<void> {
    if (!this.model) {
      return;
    }
    const before = this.model.edges.length;
    this.model.edges = this.model.edges.filter((edge) => edge.id !== edgeId);
    if (this.model.edges.length === before) {
      return;
    }
    if (this.selectedEdgeId === edgeId) {
      this.selectedEdgeId = null;
    }
    if (this.editingEdgeLabelId === edgeId) {
      this.editingEdgeLabelId = null;
      this.pendingEdgeLabelFocusId = null;
    }
    await this.saveBoardNow();
    this.renderEdges();
    this.applySelectionClasses();
  }

  private async deleteCard(cardId: string): Promise<void> {
    if (!this.model) {
      return;
    }
    await this.deleteCards([cardId]);
  }

  private async deleteCards(cardIds: string[]): Promise<void> {
    if (!this.model) {
      return;
    }

    const cardIdSet = new Set(cardIds);
    const cards = this.model.cards.filter((card) => cardIdSet.has(card.id));
    if (cards.length === 0) {
      return;
    }

    for (const card of cards) {
      if (card.path) {
        await this.flushCardNote(card);
      }
    }

    this.model.cards = this.model.cards.filter((candidate) => !cardIdSet.has(candidate.id));
    this.model.edges = this.model.edges.filter((edge) => !cardIdSet.has(edge.from) && !cardIdSet.has(edge.to));
    for (const cardId of cardIdSet) {
      this.selectedCardIds.delete(cardId);
    }
    if (this.activeEditorCardId && cardIdSet.has(this.activeEditorCardId)) {
      this.activeEditorCardId = null;
    }
    if (this.pendingEdgeFromId && cardIdSet.has(this.pendingEdgeFromId)) {
      this.clearPendingConnection();
    }
    if (this.selectedEdgeId && !this.findEdge(this.selectedEdgeId)) {
      this.selectedEdgeId = null;
      this.editingEdgeLabelId = null;
      this.pendingEdgeLabelFocusId = null;
    }

    for (const card of cards) {
      if (card.type === "note" && card.path) {
        const note = this.notes.get(card.path);
        const file = getFile(this.app, card.path);
        if (note && file && this.isEmptyCreatedNote(note)) {
          await this.app.fileManager.trashFile(file);
          this.notes.delete(card.path);
        }
      }
    }

    await this.saveBoardNow();
    this.render();
  }

  private isEmptyCreatedNote(note: NoteDocument): boolean {
    const defaultHeading = this.plugin.settings.newCardDefaultHeading.trim() || "A wonderful new card";
    const namingPattern = this.plugin.settings.newNoteNamingPattern.trim() || "Untitled";
    const visibleContent = note.body.trim();
    return (
      visibleContent.length === 0 ||
      (basename(note.path).startsWith(namingPattern) && visibleContent === `# ${defaultHeading}`)
    );
  }

  private async updateNoteCardDefaults(path: string, defaults: { width?: number; height?: number; color?: CardColor }): Promise<void> {
    const file = getFile(this.app, path);
    if (!file) {
      return;
    }
    const writeVersion = this.markLocalNoteMetadataWrite(path);
    try {
      await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
        const current =
          frontmatter.whiteboard_card && typeof frontmatter.whiteboard_card === "object" && !Array.isArray(frontmatter.whiteboard_card)
            ? (frontmatter.whiteboard_card as Record<string, unknown>)
            : {};
        frontmatter.whiteboard_card = {
          ...current,
          ...defaults
        };
      });
    } finally {
      this.scheduleLocalNoteMetadataWriteCleanup(path, writeVersion);
    }
  }

  private markLocalNoteMetadataWrite(path: string): number {
    const writeVersion = ++this.localNoteMetadataWriteVersion;
    this.localNoteMetadataWriteVersions.set(path, writeVersion);
    return writeVersion;
  }

  private scheduleLocalNoteMetadataWriteCleanup(path: string, writeVersion: number): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win) {
      if (this.localNoteMetadataWriteVersions.get(path) === writeVersion) {
        this.localNoteMetadataWriteVersions.delete(path);
      }
      return;
    }
    win.setTimeout(() => {
      if (this.localNoteMetadataWriteVersions.get(path) === writeVersion) {
        this.localNoteMetadataWriteVersions.delete(path);
      }
    }, 2000);
  }

  private async reloadNote(path: string): Promise<void> {
    const file = getFile(this.app, path);
    if (!file) {
      this.notes.delete(path);
      return;
    }
    this.notes.set(path, parseNoteDocument(path, await this.app.vault.read(file)));
  }

  private async loadNotes(): Promise<void> {
    if (!this.model) {
      return;
    }

    this.notes.clear();
    for (const card of this.model.cards) {
      if (!card.path) {
        continue;
      }
      const file = getFile(this.app, card.path);
      card.missing = !file;
      if (file && card.type === "note") {
        this.notes.set(card.path, parseNoteDocument(card.path, await this.app.vault.read(file)));
      }
    }
  }

  private renamedPath(path: string | undefined, oldPath: string, newPath: string): string | null {
    if (!path) {
      return null;
    }
    if (path === oldPath) {
      return newPath;
    }
    const prefix = `${oldPath}/`;
    return path.startsWith(prefix) ? `${newPath}/${path.slice(prefix.length)}` : null;
  }

  private pathDeleted(path: string | undefined, deletedPath: string): boolean {
    if (!path) {
      return false;
    }
    return path === deletedPath || path.startsWith(`${deletedPath}/`);
  }

  private moveNotePathState(oldPath: string, newPath: string): void {
    const note = this.notes.get(oldPath);
    if (note) {
      this.notes.delete(oldPath);
      note.path = newPath;
      this.notes.set(newPath, note);
    }

    const version = this.noteDraftVersions.get(oldPath);
    if (version !== undefined) {
      this.noteDraftVersions.delete(oldPath);
      this.noteDraftVersions.set(newPath, version);
    }

    const timer = this.noteSaveTimers.get(oldPath);
    const win = this.contentEl.ownerDocument.defaultView;
    if (timer !== undefined && win) {
      win.clearTimeout(timer);
      this.noteSaveTimers.delete(oldPath);
      this.scheduleNoteSave(newPath);
    }

    const chain = this.noteSaveChains.get(oldPath);
    if (chain) {
      this.noteSaveChains.delete(oldPath);
      const followUp = chain
        .catch(() => undefined)
        .then(() => this.saveNoteNow(newPath))
        .catch((error) => {
          console.error("Failed to save renamed whiteboard card note", error);
        });
      this.noteSaveChains.set(newPath, followUp);
      void followUp.finally(() => {
        if (this.noteSaveChains.get(newPath) === followUp) {
          this.noteSaveChains.delete(newPath);
        }
      });
    }
  }

  private clearNotePathState(path: string): void {
    this.notes.delete(path);
    this.noteDraftVersions.delete(path);
    this.noteSaveChains.delete(path);

    const timer = this.noteSaveTimers.get(path);
    const win = this.contentEl.ownerDocument.defaultView;
    if (timer !== undefined && win) {
      win.clearTimeout(timer);
    }
    this.noteSaveTimers.delete(path);
  }

  private normalizeSelectionAfterModelSync(): void {
    for (const cardId of this.selectedCardIds) {
      if (!this.findCard(cardId)) {
        this.selectedCardIds.delete(cardId);
      }
    }
    if (this.activeEditorCardId && !this.findCard(this.activeEditorCardId)) {
      this.activeEditorCardId = null;
    }
    if (this.pendingFocusCardId && !this.findCard(this.pendingFocusCardId)) {
      this.pendingFocusCardId = null;
    }
    if (this.renamingCardId && !this.findCard(this.renamingCardId)) {
      this.renamingCardId = null;
    }
    if (this.pendingRenameCardId && !this.findCard(this.pendingRenameCardId)) {
      this.pendingRenameCardId = null;
    }
    if (this.pendingEdgeFromId && !this.findCard(this.pendingEdgeFromId)) {
      this.clearPendingConnection();
    }
    if (this.selectedEdgeId && !this.findEdge(this.selectedEdgeId)) {
      this.selectedEdgeId = null;
      this.editingEdgeLabelId = null;
      this.pendingEdgeLabelFocusId = null;
    }
  }

  private scheduleBoardDiskSync(): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win) {
      return;
    }
    this.clearBoardDiskSyncTimer();
    this.boardDiskSyncTimer = win.setTimeout(() => {
      this.boardDiskSyncTimer = null;
      void this.syncBoardFromDisk();
    }, 150);
  }

  private clearBoardDiskSyncTimer(): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (this.boardDiskSyncTimer !== null && win) {
      win.clearTimeout(this.boardDiskSyncTimer);
    }
    this.boardDiskSyncTimer = null;
  }

  private async syncBoardFromDisk(): Promise<void> {
    if (!this.file || !this.model) {
      return;
    }

    const content = await this.app.vault.read(this.file);
    if (content === this.lastBoardContent) {
      return;
    }

    const changed = await this.syncModelLinksFromContent(content);
    this.lastBoardContent = content;
    if (changed) {
      this.render();
    }
  }

  private async syncModelLinksFromContent(content: string): Promise<boolean> {
    if (!this.model) {
      return false;
    }

    this.captureActiveEditorDraft();
    const activeCardId = this.activeEditorCardId;
    const activeCard = activeCardId ? this.findCard(activeCardId) : null;
    const activeDraft = activeCard?.path ? this.notes.get(activeCard.path)?.body : undefined;

    const changed = syncModelLinksFromWhiteboardMarkdown(content, this.model);
    if (!changed) {
      return false;
    }

    this.normalizeSelectionAfterModelSync();
    await this.loadNotes();

    if (activeCardId && activeDraft !== undefined) {
      const nextActiveCard = this.findCard(activeCardId);
      if (nextActiveCard?.path && nextActiveCard.type === "note") {
        this.updateNoteDraft(nextActiveCard.path, activeDraft);
        this.scheduleNoteSave(nextActiveCard.path);
      }
    }

    return true;
  }

  private async newNoteContent(): Promise<string> {
    const templatePath = this.plugin.settings.newNoteTemplatePath.trim();
    const templateFile = templatePath ? getFile(this.app, templatePath) : null;
    if (templateFile) {
      return this.app.vault.read(templateFile);
    }
    const heading = this.plugin.settings.newCardDefaultHeading.trim() || "A wonderful new card";
    return `# ${heading}\n\n`;
  }

  private async openBackingFile(card: WhiteboardCard): Promise<void> {
    if (!card.path) {
      return;
    }
    const file = getFile(this.app, card.path);
    if (file) {
      await this.flushAllSaves();
      await this.app.workspace.getLeaf("tab").openFile(file);
    }
  }

  private async startInlineRename(card: WhiteboardCard): Promise<void> {
    if (!card.path || card.type !== "note") {
      return;
    }
    await this.flushCardNote(card);
    this.selectedCardId = card.id;
    this.renamingCardId = card.id;
    this.pendingRenameCardId = card.id;
    this.applySelectionClasses();
    this.refreshCardChrome(card);
  }

  private async renameBackingFile(card: WhiteboardCard, name: string): Promise<void> {
    if (!card.path) {
      return;
    }
    const file = getFile(this.app, card.path);
    if (!file) {
      return;
    }

    await this.flushCardNote(card);
    const oldPath = card.path;
    const newPath = joinVaultPath(parentPath(card.path), `${sanitizeFileName(name)}.md`);
    if (newPath === card.path) {
      this.renamingCardId = null;
      this.pendingRenameCardId = null;
      this.refreshCardChrome(card);
      return;
    }
    if (this.app.vault.getAbstractFileByPath(newPath)) {
      new Notice("A file with that name already exists.");
      this.renamingCardId = null;
      this.pendingRenameCardId = null;
      this.refreshCardChrome(card);
      return;
    }
    await this.app.fileManager.renameFile(file, newPath);
    const note = this.notes.get(oldPath) ?? this.notes.get(newPath);
    this.notes.delete(oldPath);
    card.path = newPath;
    if (note) {
      note.path = newPath;
      this.notes.set(newPath, note);
    }
    this.renamingCardId = null;
    this.pendingRenameCardId = null;
    await this.saveBoardNow();
    this.refreshCardChrome(card);
  }

  private async openWhiteboardCard(card: WhiteboardCard): Promise<void> {
    if (!card.path) {
      return;
    }
    const file = getFile(this.app, card.path);
    if (file) {
      await this.plugin.openWhiteboardFile(file);
    }
  }

  private async deselectAll(): Promise<void> {
    const activeCardId = this.activeEditorCardId;
    const shouldRender = this.needsRenderForInteractionStateReset(activeCardId);
    const hadSelectedEdge = Boolean(this.selectedEdgeId || this.editingEdgeLabelId);
    if (this.activeEditorCardId) {
      const card = this.findCard(this.activeEditorCardId);
      if (card?.path) {
        await this.flushCardNote(card);
      }
      this.embeddedNoteLeaves.blur(this.activeEditorCardId);
    }
    const hadState =
      this.selectedCardIds.size > 0 ||
      this.selectedEdgeId ||
      this.editingEdgeLabelId ||
      this.activeEditorCardId ||
      this.pendingEdgeFromId ||
      this.renamingCardId;
    this.selectedCardIds.clear();
    this.selectedEdgeId = null;
    this.editingEdgeLabelId = null;
    this.pendingEdgeLabelFocusId = null;
    this.activeEditorCardId = null;
    this.clearPendingConnection();
    this.renamingCardId = null;
    this.pendingRenameCardId = null;
    this.pendingFocusPoint = null;
    if (hadState) {
      if (shouldRender) {
        this.render();
      } else {
        if (hadSelectedEdge) {
          this.renderEdges();
        }
        this.applySelectionClasses();
      }
    }
  }

  private async exitActiveEditor(): Promise<void> {
    const activeCardId = this.activeEditorCardId;
    const shouldRender = this.needsRenderForInteractionStateReset(activeCardId);
    if (activeCardId) {
      const card = this.findCard(activeCardId);
      if (card?.path) {
        await this.flushCardNote(card);
      }
      this.embeddedNoteLeaves.blur(activeCardId);
    }
    this.activeEditorCardId = null;
    this.pendingFocusPoint = null;
    if (shouldRender) {
      this.render();
    } else {
      this.applySelectionClasses();
    }
  }

  private async flushCardNote(card: WhiteboardCard): Promise<void> {
    if (!card.path) {
      return;
    }
    if (this.embeddedNoteLeaves.has(card.id)) {
      await this.embeddedNoteLeaves.flush(card.id);
      await this.reloadNote(card.path);
      return;
    }
    await this.flushNoteSave(card.path);
  }

  private scheduleNoteSave(path: string): void {
    const oldTimer = this.noteSaveTimers.get(path);
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win) {
      return;
    }
    if (oldTimer !== undefined) {
      win.clearTimeout(oldTimer);
    }
    const timer = win.setTimeout(() => {
      void this.flushNoteSave(path);
    }, this.plugin.settings.saveDebounceMs);
    this.noteSaveTimers.set(path, timer);
  }

  private updateNoteDraft(path: string, body: string): void {
    const note = this.notes.get(path);
    if (!note) {
      return;
    }
    if (note.body === body) {
      return;
    }
    note.body = body;
    this.noteDraftVersions.set(path, (this.noteDraftVersions.get(path) ?? 0) + 1);
  }

  private captureActiveEditorDraft(path?: string): void {
    if (!this.activeEditorCardId) {
      return;
    }
    const card = this.findCard(this.activeEditorCardId);
    if (!card?.path || (path && card.path !== path)) {
      return;
    }
    const editor = this.cardElements.get(card.id)?.querySelector(".whiteboard-card-editor");
    if (editor instanceof HTMLTextAreaElement) {
      this.updateNoteDraft(card.path, editor.value);
    }
  }

  private async flushNoteSave(path: string): Promise<void> {
    this.captureActiveEditorDraft(path);
    const timer = this.noteSaveTimers.get(path);
    const win = this.contentEl.ownerDocument.defaultView;
    if (timer !== undefined && win) {
      win.clearTimeout(timer);
    }
    this.noteSaveTimers.delete(path);

    const previous = this.noteSaveChains.get(path) ?? Promise.resolve();
    const save = previous.catch(() => undefined).then(() => this.saveNoteNow(path));
    this.noteSaveChains.set(path, save);
    try {
      await save;
    } finally {
      if (this.noteSaveChains.get(path) === save) {
        this.noteSaveChains.delete(path);
      }
    }
  }

  private async saveNoteNow(path: string): Promise<void> {
    const note = this.notes.get(path);
    const file = getFile(this.app, path);
    if (!note || !file) {
      return;
    }
    const version = this.noteDraftVersions.get(path) ?? 0;
    const content = serializeNoteDocument(note);
    await this.app.vault.modify(file, content);
    const saved = parseNoteDocument(path, content);
    note.content = saved.content;
    note.preContent = saved.preContent;
    note.defaults = saved.defaults;
    if ((this.noteDraftVersions.get(path) ?? 0) === version) {
      note.body = saved.body;
    }
  }

  private scheduleBoardSave(): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win) {
      return;
    }
    if (this.boardSaveTimer !== null) {
      win.clearTimeout(this.boardSaveTimer);
    }
    this.boardSaveTimer = win.setTimeout(() => {
      void this.saveBoardNow();
    }, this.plugin.settings.saveDebounceMs);
  }

  private async saveBoardNow(): Promise<void> {
    if (!this.file || !this.model) {
      return;
    }
    const timer = this.boardSaveTimer;
    const win = this.contentEl.ownerDocument.defaultView;
    if (timer !== null && win) {
      win.clearTimeout(timer);
    }
    this.boardSaveTimer = null;
    const existing = await this.app.vault.read(this.file);
    let syncedFromDisk = false;
    if (this.lastBoardContent !== null && existing !== this.lastBoardContent) {
      syncedFromDisk = await this.syncModelLinksFromContent(existing);
    }
    const nextContent = serializeWhiteboard(existing, this.model);
    await this.app.vault.modify(this.file, nextContent);
    this.lastBoardContent = nextContent;
    if (syncedFromDisk) {
      this.render();
    }
  }

  private async flushAllSaves(): Promise<void> {
    this.captureActiveEditorDraft();
    await this.embeddedNoteLeaves.flushAll();
    const embeddedPaths = new Set<string>();
    for (const cardId of this.embeddedNoteLeaves.mountedCardIds()) {
      const card = this.findCard(cardId);
      if (card?.path) {
        embeddedPaths.add(card.path);
        await this.reloadNote(card.path);
      }
    }
    const paths = new Set(this.noteSaveTimers.keys());
    for (const path of this.noteSaveChains.keys()) {
      paths.add(path);
    }
    for (const path of embeddedPaths) {
      paths.delete(path);
    }
    if (this.activeEditorCardId) {
      const activeCard = this.findCard(this.activeEditorCardId);
      if (activeCard?.path && !this.embeddedNoteLeaves.has(activeCard.id)) {
        paths.add(activeCard.path);
      }
    }
    for (const path of paths) {
      await this.flushNoteSave(path);
    }
    await this.saveBoardNow();
  }

  private applyViewport(): void {
    if (!this.model || !this.stageEl || !this.viewportEl) {
      return;
    }
    const viewport = this.model.viewport;
    this.stageEl.style.setProperty("--whiteboard-pan-x", `${viewport.x}px`);
    this.stageEl.style.setProperty("--whiteboard-pan-y", `${viewport.y}px`);
    this.stageEl.style.setProperty("--whiteboard-zoom", String(viewport.zoom));
    const settings = this.model.settings;
    const smallGridSize = Math.max(1, settings.gridSize * viewport.zoom);
    const largeGridSize = Math.max(1, settings.gridSize * settings.gridMajorEvery * viewport.zoom);
    const minorLineWidth = clampCanvasNumber(settings.gridMinorLineWidth, 0.5, 4);
    const majorLineWidth = clampCanvasNumber(settings.gridMajorLineWidth, 0.5, 6);
    const canvasColor = settings.canvasColor.trim();
    const gridColor = settings.gridColor.trim() || DEFAULT_GRID_COLOR;
    const smallGridVisible = viewport.zoom >= settings.gridMinorMinZoom;
    this.viewportEl.toggleClass("whiteboard-grid-hidden", !settings.gridShow);
    this.viewportEl.toggleClass("whiteboard-grid-style-lines", settings.gridStyle === "lines");
    this.viewportEl.toggleClass("whiteboard-grid-style-dots", settings.gridStyle === "dots");
    if (canvasColor) {
      this.viewportEl.style.setProperty("--whiteboard-canvas-color", canvasColor);
    } else {
      this.viewportEl.style.removeProperty("--whiteboard-canvas-color");
    }
    this.viewportEl.style.setProperty("--whiteboard-grid-color", gridColor);
    this.viewportEl.style.setProperty(
      "--whiteboard-grid-minor-color",
      smallGridVisible ? "color-mix(in srgb, var(--whiteboard-grid-color) 34%, transparent)" : "transparent"
    );
    this.viewportEl.style.setProperty("--whiteboard-grid-size", `${smallGridSize}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-major-size", `${largeGridSize}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-line-width", `${minorLineWidth}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-major-line-width", `${majorLineWidth}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-dot-size", `${Math.max(1, minorLineWidth * 0.85)}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-major-dot-size", `${Math.max(1.5, majorLineWidth * 0.9)}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-x", `${viewport.x}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-y", `${viewport.y}px`);
    this.applyEdgeViewport();
    this.applyEdgeLabelScale();
    this.updateEdgeOverlayPositions();
    this.updateEdgeToolboxPosition();
  }

  private applyEdgeViewport(): void {
    if (!this.edgeSvgEl || !this.viewportEl || !this.model) {
      return;
    }
    const zoom = this.viewportZoom();
    const width = Math.max(1, this.viewportEl.clientWidth);
    const height = Math.max(1, this.viewportEl.clientHeight);
    const left = -this.model.viewport.x / zoom;
    const top = -this.model.viewport.y / zoom;
    this.edgeSvgEl.setAttr("viewBox", `${left} ${top} ${width / zoom} ${height / zoom}`);
  }

  private applyEdgeLabelScale(): void {
    if (!this.edgeOverlayEl) {
      return;
    }
    const scale = this.viewportZoom();
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-min-width", `${EDGE_LABEL_MIN_WIDTH * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-max-width", `${EDGE_LABEL_MAX_WIDTH * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-edit-min-width", `${EDGE_LABEL_MIN_WIDTH * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-min-height", `${EDGE_LABEL_MIN_HEIGHT * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-padding-y", `${EDGE_LABEL_PADDING_Y * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-padding-x", `${EDGE_LABEL_PADDING_X * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-font-size", `${EDGE_LABEL_FONT_SIZE * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-line-height", String(EDGE_LABEL_LINE_HEIGHT));
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-empty-size", `${16 * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-empty-dot-size", `${4 * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-empty-dot-margin", `${5 * scale}px`);
    this.edgeOverlayEl.style.setProperty("--whiteboard-edge-label-border-width", `${Math.max(1, scale)}px`);
  }

  private applyCardBox(card: WhiteboardCard, element = this.cardElements.get(card.id)): void {
    if (!element) {
      return;
    }
    const size = this.resolveCardSize(card);
    element.style.setProperty("--whiteboard-card-x", `${card.x}px`);
    element.style.setProperty("--whiteboard-card-y", `${card.y}px`);
    element.style.setProperty("--whiteboard-card-width", `${size.width}px`);
    element.style.setProperty("--whiteboard-card-height", `${size.height}px`);
    element.style.setProperty("--whiteboard-card-z", String(card.z));
  }

  private resolveCardSize(card: WhiteboardCard): Size {
    if (!this.model) {
      return { width: 360, height: 240 };
    }
    const defaults = card.path ? this.notes.get(card.path)?.defaults : undefined;
    return cardSize(card, this.model.settings, {
      width: defaults?.width,
      height: defaults?.height
    });
  }

  private resolveCardColor(card: WhiteboardCard): CardColor {
    if (!this.model) {
      return "default";
    }
    return card.color ?? (card.path ? this.notes.get(card.path)?.defaults.color : undefined) ?? this.model.settings.defaultCardColor;
  }

  private refreshCardsForPath(path: string): void {
    if (!this.model) {
      return;
    }
    let changed = false;
    for (const card of this.model.cards) {
      if (card.path !== path) {
        continue;
      }
      const element = this.cardElements.get(card.id);
      if (!element) {
        this.render();
        return;
      }
      element.setAttr("data-color", this.resolveCardColor(card));
      this.applyCardBox(card, element);
      changed = true;
    }
    if (changed) {
      this.renderEdges();
      this.applySelectionClasses();
    }
  }

  private selectedCards(): WhiteboardCard[] {
    if (!this.model) {
      return [];
    }
    return this.selectedCardIdsArray().flatMap((cardId) => {
      const card = this.findCard(cardId);
      return card ? [card] : [];
    });
  }

  private selectedCardIdsArray(): string[] {
    return Array.from(this.selectedCardIds);
  }

  private setSelectedCardIds(cardIds: string[]): void {
    const hadSelectedEdge = Boolean(this.selectedEdgeId || this.editingEdgeLabelId);
    this.selectedCardIds = new Set(cardIds.filter((cardId) => Boolean(this.findCard(cardId))));
    if (this.selectedCardIds.size > 0) {
      this.selectedEdgeId = null;
      this.editingEdgeLabelId = null;
      this.pendingEdgeLabelFocusId = null;
      if (hadSelectedEdge) {
        this.renderEdges();
      }
    }
  }

  private isCardSelected(cardId: string): boolean {
    return this.selectedCardIds.has(cardId);
  }

  private isToggleSelectionEvent(event: MouseEvent): boolean {
    return event.metaKey || event.ctrlKey;
  }

  private shouldEditCardOnClick(card: WhiteboardCard, hadMultipleSelection: boolean): boolean {
    return (
      card.type === "note" &&
      Boolean(card.path) &&
      !card.missing &&
      !hadMultipleSelection &&
      this.activeEditorCardId !== card.id
    );
  }

  private selectedColorValue(): CardColor {
    const selectedCards = this.selectedCards();
    if (selectedCards.length === 0) {
      return "default";
    }

    const firstColor = this.resolveCardColor(selectedCards[0]);
    return selectedCards.every((card) => this.resolveCardColor(card) === firstColor) ? firstColor : "default";
  }

  private updateToolbarControls(): void {
    if (!this.rootEl || !this.model) {
      return;
    }
    this.rootEl.querySelector(".whiteboard-floating-toolbar-status")?.setText(`${this.model.cards.length} cards`);
    this.rootEl
      .querySelector<HTMLElement>('.whiteboard-toolbar-button[data-whiteboard-action="snap"]')
      ?.toggleClass("is-active", this.model.settings.gridSnap);
    this.rootEl
      .querySelector<HTMLElement>('.whiteboard-toolbar-button[data-whiteboard-action="mention-edges"]')
      ?.toggleClass("is-active", this.model.settings.mentionEdges);
    this.rootEl
      .querySelector<HTMLElement>('.whiteboard-toolbar-button[data-whiteboard-action="canvas-settings"]')
      ?.toggleClass("is-active", Boolean(this.canvasSettingsPanelEl));
  }

  private bringCardsToFront(cardIds: string[]): void {
    if (!this.model || cardIds.length === 0) {
      return;
    }

    let z = this.nextZ();
    const cards = cardIds
      .flatMap((cardId) => {
        const card = this.findCard(cardId);
        return card ? [card] : [];
      })
      .sort((a, b) => a.z - b.z);
    for (const card of cards) {
      card.z = z++;
      this.applyCardBox(card);
    }
  }

  private updateSelectionBox(dragState: Extract<DragState, { kind: "select" }>): void {
    if (!this.selectionBoxEl) {
      return;
    }
    const bounds = this.selectionBounds(dragState);
    this.selectionBoxEl.addClass("is-visible");
    this.selectionBoxEl.style.setProperty("--whiteboard-selection-x", `${bounds.x}px`);
    this.selectionBoxEl.style.setProperty("--whiteboard-selection-y", `${bounds.y}px`);
    this.selectionBoxEl.style.setProperty("--whiteboard-selection-width", `${bounds.width}px`);
    this.selectionBoxEl.style.setProperty("--whiteboard-selection-height", `${bounds.height}px`);
  }

  private hideSelectionBox(): void {
    this.selectionBoxEl?.removeClass("is-visible");
  }

  private cardIdsInSelection(dragState: Extract<DragState, { kind: "select" }>): string[] {
    if (!this.model) {
      return [];
    }

    const bounds = this.selectionBounds(dragState);
    return this.model.cards
      .filter((card) => this.cardIntersectsBounds(card, bounds))
      .map((card) => card.id);
  }

  private selectionBounds(dragState: Extract<DragState, { kind: "select" }>): { x: number; y: number; width: number; height: number } {
    const start = this.screenToWorld(dragState.startClientX, dragState.startClientY);
    const current = this.screenToWorld(dragState.currentClientX, dragState.currentClientY);
    const x = Math.min(start.x, current.x);
    const y = Math.min(start.y, current.y);
    return {
      x,
      y,
      width: Math.abs(current.x - start.x),
      height: Math.abs(current.y - start.y)
    };
  }

  private cardIntersectsBounds(card: WhiteboardCard, bounds: { x: number; y: number; width: number; height: number }): boolean {
    const size = this.resolveCardSize(card);
    const cardRight = card.x + size.width;
    const cardBottom = card.y + size.height;
    const boundsRight = bounds.x + bounds.width;
    const boundsBottom = bounds.y + bounds.height;
    return card.x <= boundsRight && cardRight >= bounds.x && card.y <= boundsBottom && cardBottom >= bounds.y;
  }

  private findCard(id: string): WhiteboardCard | null {
    return this.model?.cards.find((card) => card.id === id) ?? null;
  }

  private findEdge(id: string): WhiteboardEdge | null {
    return this.model?.edges.find((edge) => edge.id === id) ?? null;
  }

  private selectedEdgeMidpoint(): Point | null {
    if (!this.selectedEdgeId) {
      return null;
    }
    const edge = this.findEdge(this.selectedEdgeId);
    if (!edge) {
      return null;
    }
    const from = this.findCard(edge.from);
    const to = this.findCard(edge.to);
    if (!from || !to) {
      return null;
    }

    const fromCenter = this.cardCenterPoint(from);
    const toCenter = this.cardCenterPoint(to);
    const fromSide = this.resolveConnectionSide(from, toCenter, edge.fromSide);
    const toSide = this.resolveConnectionSide(to, fromCenter, edge.toSide);
    const start = this.cardSidePoint(from, fromSide);
    const end = this.cardSidePoint(to, toSide);
    return this.connectionGeometry(start, end, fromSide, toSide).midpoint;
  }

  private updateEdgeToolboxPosition(): void {
    const toolbox = this.edgeToolboxLayerEl?.querySelector<HTMLElement>(".whiteboard-edge-toolbox");
    const midpoint = this.selectedEdgeMidpoint();
    if (!toolbox || !midpoint) {
      return;
    }
    this.positionEdgeToolbox(toolbox, midpoint);
  }

  private edgePairKey(from: string, to: string): string {
    return [from, to].sort().join("<->");
  }

  private nextZ(): number {
    return this.model ? Math.max(0, ...this.model.cards.map((card) => card.z)) + 1 : 1;
  }

  private screenToWorld(clientX: number, clientY: number): Point {
    if (!this.viewportEl || !this.model) {
      return { x: 0, y: 0 };
    }
    const rect = this.viewportEl.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.model.viewport.x) / this.model.viewport.zoom,
      y: (clientY - rect.top - this.model.viewport.y) / this.model.viewport.zoom
    };
  }

  private worldToViewportPoint(point: Point): Point {
    if (!this.model) {
      return point;
    }
    return {
      x: this.model.viewport.x + point.x * this.model.viewport.zoom,
      y: this.model.viewport.y + point.y * this.model.viewport.zoom
    };
  }

  private viewportZoom(): number {
    return Math.max(0.01, this.model?.viewport.zoom ?? 1);
  }

  private worldToClientPoint(point: Point): Point {
    const viewportPoint = this.worldToViewportPoint(point);
    const rect = this.viewportEl?.getBoundingClientRect();
    if (!rect) {
      return viewportPoint;
    }
    return {
      x: rect.left + viewportPoint.x,
      y: rect.top + viewportPoint.y
    };
  }

  private viewportCenterWorldPoint(): Point {
    if (!this.viewportEl) {
      return { x: 0, y: 0 };
    }
    const rect = this.viewportEl.getBoundingClientRect();
    return this.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  private zoomAtViewportCenter(zoom: number): void {
    if (!this.viewportEl) {
      return;
    }
    const rect = this.viewportEl.getBoundingClientRect();
    this.zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, zoom);
  }

  private zoomAt(clientX: number, clientY: number, zoom: number): void {
    if (!this.model || !this.viewportEl) {
      return;
    }
    const before = this.screenToWorld(clientX, clientY);
    const rect = this.viewportEl.getBoundingClientRect();
    const nextZoom = Math.min(3, Math.max(0.2, zoom));
    this.model.viewport.zoom = nextZoom;
    this.model.viewport.x = clientX - rect.left - before.x * nextZoom;
    this.model.viewport.y = clientY - rect.top - before.y * nextZoom;
    this.applyViewport();
    this.scheduleBoardSave();
  }

  private requestWheelFrame(): void {
    const win = this.contentEl.ownerDocument.defaultView;
    if (!win || this.wheelFrame !== null) {
      return;
    }

    this.wheelFrame = win.requestAnimationFrame(() => {
      this.wheelFrame = null;
      this.flushWheelFrame();
    });
  }

  private flushWheelFrame(): void {
    if (!this.model) {
      this.pendingWheelPan = { x: 0, y: 0 };
      this.pendingWheelZoomDelta = 0;
      this.pendingWheelZoomPoint = null;
      return;
    }

    const panX = this.pendingWheelPan.x;
    const panY = this.pendingWheelPan.y;
    const zoomDelta = this.pendingWheelZoomDelta;
    const zoomPoint = this.pendingWheelZoomPoint;
    this.pendingWheelPan = { x: 0, y: 0 };
    this.pendingWheelZoomDelta = 0;
    this.pendingWheelZoomPoint = null;

    if (zoomDelta !== 0 && zoomPoint) {
      const factor = Math.exp(-zoomDelta * 0.0012);
      this.zoomAt(zoomPoint.x, zoomPoint.y, this.model.viewport.zoom * factor);
      return;
    }

    if (panX !== 0 || panY !== 0) {
      this.model.viewport.x -= panX;
      this.model.viewport.y -= panY;
      this.applyViewport();
      this.scheduleBoardSave();
    }
  }

  private looksLikeMouseWheel(event: WheelEvent): boolean {
    if (event.deltaMode !== 0) {
      return true;
    }
    return Math.abs(event.deltaX) < 1 && Math.abs(event.deltaY) >= 48;
  }

  private normalizedWheelDelta(delta: number, deltaMode: number): number {
    if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
      return delta * 16;
    }
    if (deltaMode === WheelEvent.DOM_DELTA_PAGE) {
      return delta * 800;
    }
    return Math.max(-120, Math.min(120, delta));
  }

  private applySelectionClasses(): void {
    const isConnecting = Boolean(this.pendingEdgeFromId) || this.dragState?.kind === "connect" || this.dragState?.kind === "edge-endpoint";
    this.rootEl?.toggleClass("is-connecting", isConnecting);
    for (const [cardId, element] of this.cardElements) {
      element.toggleClass("is-selected", this.isCardSelected(cardId));
      element.toggleClass("is-editing", cardId === this.activeEditorCardId || cardId === this.renamingCardId);
      element.toggleClass("is-edge-source", cardId === this.pendingEdgeFromId);
      element.toggleClass("is-connection-candidate", isConnecting && cardId !== this.pendingEdgeFromId);
    }
  }

  private needsRenderForInteractionStateReset(activeCardId: string | null): boolean {
    return Boolean(
      this.renamingCardId ||
        this.pendingRenameCardId ||
        (activeCardId && !this.embeddedNoteLeaves.has(activeCardId))
    );
  }

  private focusPendingEditor(): void {
    if (!this.pendingFocusCardId || !this.cardLayerEl) {
      return;
    }
    const card = this.cardElements.get(this.pendingFocusCardId);
    this.pendingFocusCardId = null;
    const editor = card?.querySelector(".whiteboard-card-editor");
    if (editor instanceof HTMLTextAreaElement) {
      editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    }
  }

  private focusPendingRenameInput(): void {
    if (!this.pendingRenameCardId) {
      return;
    }
    const card = this.cardElements.get(this.pendingRenameCardId);
    this.pendingRenameCardId = null;
    const input = card?.querySelector(".whiteboard-card-file-rename");
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  }

  private unloadRenderScope(): void {
    if (this.renderScope) {
      this.renderScope.unload();
      this.renderScope = null;
    }
    this.selectionBoxEl = null;
    this.edgeOverlayEl = null;
    this.cardElements.clear();
    this.cardChromeScopes.clear();
    this.cardConnectorScopes.clear();
    this.edgePreviewEl = null;
  }
}

function isEditableTarget(target: HTMLElement): boolean {
  const win = target.ownerDocument.defaultView;
  const isTextInput = win ? target.instanceOf(win.HTMLInputElement) || target.instanceOf(win.HTMLTextAreaElement) : false;
  return (
    isTextInput ||
    target.isContentEditable ||
    Boolean(target.closest(".cm-editor, .markdown-source-view"))
  );
}

function clampCanvasNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function formatCanvasNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function colorInputValue(value: string, fallback: string): string {
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(owner: HTMLElement, tag: K): SVGElementTagNameMap[K] {
  return owner.ownerDocument.createElementNS("http://www.w3.org/2000/svg", tag);
}
