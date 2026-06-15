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
import type { CardColor, NoteDocument, ViewportState, WhiteboardCard, WhiteboardEdge, WhiteboardModel } from "../../types";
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
import { NotePathModal, TextInputModal } from "./modals";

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

interface RenderedEdge {
  from: string;
  to: string;
  label?: string;
  mention?: boolean;
}

type DroppedFile = File & { path?: string };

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
  private selectionBoxEl: HTMLElement | null = null;
  private cardElements = new Map<string, HTMLElement>();
  private cardChromeScopes = new Map<string, Component>();
  private selectedCardIds = new Set<string>();
  private activeEditorCardId: string | null = null;
  private pendingFocusCardId: string | null = null;
  private pendingFocusPoint: EmbeddedNoteFocusPoint | null = null;
  private renamingCardId: string | null = null;
  private pendingRenameCardId: string | null = null;
  private pendingEdgeFromId: string | null = null;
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
  private spaceDown = false;
  private suppressNextContextMenu = false;

  constructor(leaf: WorkspaceLeaf, plugin: WhiteboardPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.embeddedNoteLeaves = new EmbeddedNoteLeafManager(plugin.app);
    this.registerEvent(this.app.vault.on("modify", (file) => this.handleVaultModify(file)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.handleVaultRename(file, oldPath)));
    this.registerEvent(this.app.vault.on("delete", (file) => this.handleVaultDelete(file)));
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, _editor, info) => this.handleEmbeddedEditorMenu(menu, info)));
  }

  private get selectedCardId(): string | null {
    return this.selectedCardIds.values().next().value ?? null;
  }

  private set selectedCardId(cardId: string | null) {
    this.selectedCardIds.clear();
    if (cardId) {
      this.selectedCardIds.add(cardId);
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
    this.unloadRenderScope();
    this.embeddedNoteLeaves.destroy();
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

  openAddExistingNoteModal(): void {
    new NotePathModal(this.app, async (file) => this.addExistingFileCard(file)).open();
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
    this.render();
  }

  async toggleGrid(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.gridShow = !this.model.settings.gridShow;
    await this.saveBoardNow();
    this.render();
  }

  async toggleSnap(): Promise<void> {
    if (!this.model) {
      return;
    }
    this.model.settings.gridSnap = !this.model.settings.gridSnap;
    await this.saveBoardNow();
    this.render();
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

    if (!this.file || !this.model) {
      this.contentEl.createDiv({ cls: "whiteboard-empty", text: "Open a .whiteboard.md file." });
      return;
    }

    const scope = new Component();
    this.renderScope = scope;
    scope.load();

    this.rootEl = this.contentEl.createDiv({ cls: "whiteboard-root" });
    this.rootEl.tabIndex = 0;
    this.renderToolbar(scope, this.rootEl);

    this.viewportEl = this.rootEl.createDiv({ cls: "whiteboard-viewport" });
    this.viewportEl.toggleClass("whiteboard-grid-hidden", !this.model.settings.gridShow);
    this.stageEl = this.viewportEl.createDiv({ cls: "whiteboard-stage" });
    this.edgeSvgEl = createSvgElement(this.contentEl, "svg");
    this.edgeSvgEl.addClass("whiteboard-edge-layer");
    this.stageEl.appendChild(this.edgeSvgEl);
    this.cardLayerEl = this.stageEl.createDiv({ cls: "whiteboard-card-layer" });
    this.selectionBoxEl = this.stageEl.createDiv({ cls: "whiteboard-selection-box" });

    this.applyViewport();
    this.renderCards(scope);
    this.renderEdges();
    this.registerSurfaceEvents(scope);
    this.applySelectionClasses();
  }

  private renderToolbar(scope: Component, root: HTMLElement): void {
    if (!this.model) {
      return;
    }

    const toolbar = root.createDiv({ cls: "whiteboard-toolbar" });
    this.addToolbarButton(scope, toolbar, "square-pen", "New note card", () => this.createNoteCardAt());
    this.addToolbarButton(scope, toolbar, "file-plus-2", "Add existing note", () => this.openAddExistingNoteModal());
    this.addToolbarButton(scope, toolbar, "folder-plus", "New sub-whiteboard", () => this.openSubWhiteboardModal());
    this.addToolbarButton(scope, toolbar, "folder-sync", "Auto-add notes from folder", () => this.autoAddFolderNotes());
    this.addToolbarButton(scope, toolbar, "message-square-more", "Toggle mention edges", () => this.toggleMentionEdges());
    this.addToolbarButton(scope, toolbar, "grid-2x2", "Toggle grid", () => this.toggleGrid());
    this.addToolbarButton(scope, toolbar, "magnet", "Toggle snap", () => this.toggleSnap());
    this.addToolbarButton(scope, toolbar, "maximize", "Zoom to fit", () => this.zoomToFit());
    this.addToolbarButton(scope, toolbar, "file-code-2", "Open source Markdown", () => this.openSourceMarkdown());

    const status = toolbar.createDiv({ cls: "whiteboard-toolbar-status" });
    status.setText(`${this.model.cards.length} cards`);

    const colorSelect = toolbar.createEl("select", {
      cls: "whiteboard-color-select",
      attr: { "aria-label": "Selected card color" }
    });
    for (const color of ["default", "yellow", "green", "blue", "red", "purple"] as CardColor[]) {
      colorSelect.createEl("option", { value: color, text: color });
    }
    colorSelect.value = this.selectedColorValue();
    colorSelect.disabled = this.selectedCardIds.size === 0;
    scope.registerDomEvent(colorSelect, "change", () => {
      void this.setSelectedCardColor(colorSelect.value as CardColor);
    });
  }

  private addToolbarButton(scope: Component, parent: HTMLElement, icon: string, label: string, callback: () => void | Promise<void>): void {
    const button = parent.createEl("button", {
      cls: "whiteboard-toolbar-button",
      attr: {
        type: "button",
        title: label,
        "aria-label": label
      }
    });
    setIcon(button, icon);
    scope.registerDomEvent(button, "click", () => {
      void callback();
    });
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
      attr: { type: "button", title: "Card menu", "aria-label": "Card menu" }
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
    let mounted = false;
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
    scope.registerDomEvent(this.rootEl.ownerDocument, "contextmenu", () => this.closeActiveMenu(), { capture: true });
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointermove", (event) => this.handlePointerMove(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointerup", (event) => this.handlePointerUp(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keydown", (event) => this.handleKeyDown(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keyup", (event) => this.handleKeyUp(event));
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
      return;
    }

    const dx = event.clientX - this.dragState.startClientX;
    const dy = event.clientY - this.dragState.startClientY;
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      this.dragState.moved = true;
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

  private handlePointerUp(_event: PointerEvent): void {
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
        this.pendingEdgeFromId = null;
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
      this.pendingEdgeFromId = null;
      void this.deselectAll();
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
        this.openAddExistingNoteModal();
      });
    });
    menu.addItem((item) => {
      item.setTitle("New sub-whiteboard").setIcon("folder-plus").onClick(() => {
        this.openSubWhiteboardModal(point);
      });
    });
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle("Auto-add notes from folder").setIcon("folder-sync").onClick(() => {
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
  }

  private renderEdges(): void {
    if (!this.model || !this.edgeSvgEl) {
      return;
    }

    this.edgeSvgEl.empty();
    const defs = createSvgElement(this.contentEl, "defs");
    const marker = createSvgElement(this.contentEl, "marker");
    marker.setAttr("id", "whiteboard-arrowhead");
    marker.setAttr("markerWidth", "10");
    marker.setAttr("markerHeight", "10");
    marker.setAttr("refX", "9");
    marker.setAttr("refY", "3");
    marker.setAttr("orient", "auto");
    marker.setAttr("markerUnits", "strokeWidth");
    const arrowPath = createSvgElement(this.contentEl, "path");
    arrowPath.setAttr("d", "M0,0 L0,6 L9,3 z");
    arrowPath.addClass("whiteboard-edge-arrow");
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    this.edgeSvgEl.appendChild(defs);

    for (const edge of this.renderedEdges()) {
      this.drawEdge(edge);
    }
  }

  private renderedEdges(): RenderedEdge[] {
    if (!this.model) {
      return [];
    }

    const explicit = this.model.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      label: edge.label
    }));

    if (!this.model.settings.mentionEdges) {
      return explicit;
    }

    const explicitPairs = new Set(explicit.map((edge) => `${edge.from}->${edge.to}`));
    const mentions = this.mentionEdges().filter((edge) => !explicitPairs.has(`${edge.from}->${edge.to}`));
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
    for (const card of this.model.cards) {
      if (!card.path || card.type !== "note") {
        continue;
      }
      const file = getFile(this.app, card.path);
      if (!file) {
        continue;
      }
      const cache = this.app.metadataCache.getFileCache(file);
      for (const link of cache?.links ?? []) {
        const target = this.app.metadataCache.getFirstLinkpathDest(link.link, file.path);
        if (!target) {
          continue;
        }
        const targetCard = cardsByPath.get(target.path);
        if (targetCard && targetCard.id !== card.id) {
          edges.push({ from: card.id, to: targetCard.id, mention: true });
        }
      }
    }
    return edges;
  }

  private drawEdge(edge: RenderedEdge): void {
    if (!this.model || !this.edgeSvgEl) {
      return;
    }
    const from = this.findCard(edge.from);
    const to = this.findCard(edge.to);
    if (!from || !to) {
      return;
    }

    const fromSize = this.resolveCardSize(from);
    const toSize = this.resolveCardSize(to);
    const start = { x: from.x + fromSize.width, y: from.y + fromSize.height / 2 };
    const end = { x: to.x, y: to.y + toSize.height / 2 };
    const dx = Math.max(80, Math.abs(end.x - start.x) * 0.45);
    const path = createSvgElement(this.contentEl, "path");
    path.addClass(edge.mention ? "whiteboard-edge whiteboard-edge-mention" : "whiteboard-edge");
    path.setAttr("d", `M ${start.x} ${start.y} C ${start.x + dx} ${start.y}, ${end.x - dx} ${end.y}, ${end.x} ${end.y}`);
    if (!edge.mention) {
      path.setAttr("marker-end", "url(#whiteboard-arrowhead)");
    }
    this.edgeSvgEl.appendChild(path);

    if (edge.label) {
      const text = createSvgElement(this.contentEl, "text");
      text.addClass("whiteboard-edge-label");
      text.setAttr("x", String((start.x + end.x) / 2));
      text.setAttr("y", String((start.y + end.y) / 2 - 8));
      text.setText(edge.label);
      this.edgeSvgEl.appendChild(text);
    }
  }

  private async handleConnectorClick(card: WhiteboardCard): Promise<void> {
    if (!this.model) {
      return;
    }

    if (!this.pendingEdgeFromId) {
      this.pendingEdgeFromId = card.id;
      this.selectedCardId = card.id;
      this.render();
      return;
    }

    const from = this.pendingEdgeFromId;
    this.pendingEdgeFromId = null;
    if (from === card.id) {
      this.render();
      return;
    }

    if (this.model.edges.some((edge) => edge.from === from && edge.to === card.id)) {
      new Notice("Cards are already connected.");
      this.render();
      return;
    }

    const existingIds = new Set(this.model.edges.map((edge) => edge.id));
    this.model.edges.push({
      id: makeEdgeId(from, card.id, existingIds),
      from,
      to: card.id,
      directed: true,
      graphMode: "whiteboard-only"
    });
    await this.saveBoardNow();
    this.render();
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
      this.pendingEdgeFromId = null;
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
      this.pendingEdgeFromId = null;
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
    if (this.activeEditorCardId) {
      const card = this.findCard(this.activeEditorCardId);
      if (card?.path) {
        await this.flushCardNote(card);
      }
      this.embeddedNoteLeaves.blur(this.activeEditorCardId);
    }
    const hadState = this.selectedCardIds.size > 0 || this.activeEditorCardId || this.pendingEdgeFromId || this.renamingCardId;
    this.selectedCardIds.clear();
    this.activeEditorCardId = null;
    this.pendingEdgeFromId = null;
    this.renamingCardId = null;
    this.pendingRenameCardId = null;
    this.pendingFocusPoint = null;
    if (hadState) {
      if (shouldRender) {
        this.render();
      } else {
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
    this.viewportEl.style.setProperty("--whiteboard-grid-size", `${this.model.settings.gridSize * viewport.zoom}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-x", `${viewport.x}px`);
    this.viewportEl.style.setProperty("--whiteboard-grid-y", `${viewport.y}px`);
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
    this.selectedCardIds = new Set(cardIds.filter((cardId) => Boolean(this.findCard(cardId))));
  }

  private isCardSelected(cardId: string): boolean {
    return this.selectedCardIds.has(cardId);
  }

  private isToggleSelectionEvent(event: MouseEvent): boolean {
    return event.metaKey || event.ctrlKey;
  }

  private shouldEditCardOnClick(card: WhiteboardCard, hadMultipleSelection: boolean): boolean {
    return card.type === "note" && Boolean(card.path) && !card.missing && !hadMultipleSelection && this.activeEditorCardId !== card.id;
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
    this.rootEl.querySelector(".whiteboard-toolbar-status")?.setText(`${this.model.cards.length} cards`);
    const colorSelect = this.rootEl.querySelector(".whiteboard-color-select");
    if (colorSelect instanceof HTMLSelectElement) {
      colorSelect.value = this.selectedColorValue();
      colorSelect.disabled = this.selectedCardIds.size === 0;
    }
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
    for (const [cardId, element] of this.cardElements) {
      element.toggleClass("is-selected", this.isCardSelected(cardId));
      element.toggleClass("is-editing", cardId === this.activeEditorCardId || cardId === this.renamingCardId);
      element.toggleClass("is-edge-source", cardId === this.pendingEdgeFromId);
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
    this.cardElements.clear();
    this.cardChromeScopes.clear();
  }
}

function isEditableTarget(target: HTMLElement): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable ||
    Boolean(target.closest(".cm-editor, .markdown-source-view"))
  );
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(owner: HTMLElement, tag: K): SVGElementTagNameMap[K] {
  return owner.ownerDocument.createElementNS("http://www.w3.org/2000/svg", tag);
}
