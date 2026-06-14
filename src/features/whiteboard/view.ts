import {
  Component,
  ItemView,
  MarkdownRenderer,
  Menu,
  Notice,
  setIcon,
  TFile,
  TFolder,
  type WorkspaceLeaf,
  type ViewStateResult
} from "obsidian";
import type WhiteboardPlugin from "../../main";
import type { CardColor, NoteDocument, ViewportState, WhiteboardCard, WhiteboardEdge, WhiteboardModel } from "../../types";
import { VIEW_TYPE_WHITEBOARD } from "../../types";
import { boardBounds, cardSize, findOpenPosition, snapPoint, snapSize, type Point, type Size } from "./layout";
import { parseNoteDocument, serializeNoteDocument } from "./markdown";
import { createEmptyWhiteboardContent, parseWhiteboard, serializeWhiteboard } from "./parser";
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
      moved: boolean;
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
    };

type ResizeHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
type CardEditMode = "live-preview" | "source" | "preview";

interface RenderedEdge {
  from: string;
  to: string;
  label?: string;
  mention?: boolean;
}

export class WhiteboardView extends ItemView {
  readonly plugin: WhiteboardPlugin;
  file: TFile | null = null;

  private model: WhiteboardModel | null = null;
  private notes = new Map<string, NoteDocument>();
  private renderScope: Component | null = null;
  private rootEl: HTMLElement | null = null;
  private viewportEl: HTMLElement | null = null;
  private stageEl: HTMLElement | null = null;
  private cardLayerEl: HTMLElement | null = null;
  private edgeSvgEl: SVGSVGElement | null = null;
  private cardElements = new Map<string, HTMLElement>();
  private selectedCardId: string | null = null;
  private activeEditorCardId: string | null = null;
  private pendingFocusCardId: string | null = null;
  private renamingCardId: string | null = null;
  private pendingRenameCardId: string | null = null;
  private pendingEdgeFromId: string | null = null;
  private dragState: DragState | null = null;
  private boardSaveTimer: number | null = null;
  private noteSaveTimers = new Map<string, number>();
  private pendingWheelPan = { x: 0, y: 0 };
  private pendingWheelZoomDelta = 0;
  private pendingWheelZoomPoint: { x: number; y: number } | null = null;
  private wheelFrame: number | null = null;
  private spaceDown = false;
  private suppressNextContextMenu = false;

  constructor(leaf: WorkspaceLeaf, plugin: WhiteboardPlugin) {
    super(leaf);
    this.plugin = plugin;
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

  async setState(state: Record<string, unknown>, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const filePath = typeof state.file === "string" ? state.file : "";
    const file = getFile(this.app, filePath);
    if (file) {
      await this.loadFile(file);
    }
  }

  getState(): Record<string, unknown> {
    return {
      file: this.file?.path
    };
  }

  async onClose(): Promise<void> {
    await this.flushAllSaves();
    this.unloadRenderScope();
    this.contentEl.empty();
  }

  async loadFile(file: TFile): Promise<void> {
    this.file = file;
    const content = await this.app.vault.read(file);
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
    this.render();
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
    this.render();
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
    this.model.cards.push({
      id: makeCardId(boardFile.path, existingIds),
      type: "whiteboard",
      path: boardFile.path,
      title: folderName,
      x: position.x,
      y: position.y,
      z: this.nextZ()
    });
    await this.saveBoardNow();
    this.render();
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
    const existingIds = new Set(this.model.cards.map((card) => card.id));
    for (const candidate of candidates) {
      if (existingPaths.has(candidate.path)) {
        continue;
      }
      const position = findOpenPosition(this.model.cards, this.model.settings, this.model.viewport);
      this.model.cards.push({
        id: makeCardId(candidate.path, existingIds),
        type: "note",
        path: candidate.path,
        x: position.x,
        y: position.y,
        z: this.nextZ()
      });
      this.notes.set(candidate.path, parseNoteDocument(candidate.path, await this.app.vault.read(candidate)));
      existingPaths.add(candidate.path);
      added += 1;
    }

    if (added > 0) {
      await this.saveBoardNow();
      this.render();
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
    if (!this.model || !this.selectedCardId) {
      return;
    }
    const card = this.findCard(this.selectedCardId);
    if (!card) {
      return;
    }
    const note = card.path ? this.notes.get(card.path) : undefined;
    if (card.type === "note" && card.path && note && !note.defaults.color) {
      await this.updateNoteCardDefaults(card.path, { color });
      card.color = undefined;
      await this.reloadNote(card.path);
    } else {
      card.color = color;
    }
    await this.saveBoardNow();
    this.render();
  }

  private render(): void {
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
    const selected = this.selectedCardId ? this.findCard(this.selectedCardId) : null;
    colorSelect.value = selected?.color ?? "default";
    colorSelect.disabled = !selected;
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
      const cardEl = this.cardLayerEl.createDiv({ cls: "whiteboard-card" });
      cardEl.setAttr("data-card-id", card.id);
      cardEl.setAttr("data-color", this.resolveCardColor(card));
      cardEl.toggleClass("is-selected", card.id === this.selectedCardId);
      cardEl.toggleClass("is-editing", card.id === this.activeEditorCardId);
      cardEl.toggleClass("is-edge-source", card.id === this.pendingEdgeFromId);
      this.cardElements.set(card.id, cardEl);
      this.applyCardBox(card, cardEl);

      const fileRow = cardEl.createDiv({ cls: "whiteboard-card-file-row" });
      this.renderCardChrome(scope, fileRow, card);

      const connectLeft = cardEl.createDiv({ cls: "whiteboard-card-connector whiteboard-card-connector-left", attr: { title: "Connect card" } });
      const connectRight = cardEl.createDiv({ cls: "whiteboard-card-connector whiteboard-card-connector-right", attr: { title: "Connect card" } });
      scope.registerDomEvent(connectLeft, "click", (event) => {
        event.stopPropagation();
        void this.handleConnectorClick(card);
      });
      scope.registerDomEvent(connectRight, "click", (event) => {
        event.stopPropagation();
        void this.handleConnectorClick(card);
      });

      if (card.type === "whiteboard") {
        this.renderWhiteboardCard(scope, cardEl, card);
      } else {
        this.renderNoteCard(scope, cardEl, card);
      }

      this.renderResizeHandles(scope, cardEl, card);

      scope.registerDomEvent(cardEl, "pointerdown", (event) => this.handleCardPointerDown(event, card));
      scope.registerDomEvent(cardEl, "dblclick", () => {
        if (card.type === "whiteboard") {
          void this.openWhiteboardCard(card);
        }
      });
    }

    this.focusPendingEditor();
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
            this.render();
          }
        });
      } else {
        scope.registerDomEvent(fileName, "click", (event) => {
          event.stopPropagation();
          void this.startInlineRename(card);
        });
      }
    }

    const menuButton = row.createEl("button", {
      cls: "whiteboard-card-menu-button",
      attr: { type: "button", title: "Card menu", "aria-label": "Card menu" }
    });
    setIcon(menuButton, "ellipsis-vertical");
    scope.registerDomEvent(menuButton, "click", (event) => {
      event.stopPropagation();
      this.showCardMenu(event, card);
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

    this.renderFallbackNoteCard(scope, content, card, note);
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
    scope.registerDomEvent(preview, "click", () => {
      this.activeEditorCardId = card.id;
      card.mode = "live-preview";
      this.pendingFocusCardId = card.id;
      this.scheduleBoardSave();
      this.render();
    });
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
    scope.registerDomEvent(bodyInput, "input", () => {
      note.body = bodyInput.value;
      this.scheduleNoteSave(note.path);
    });
    scope.registerDomEvent(bodyInput, "keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void this.openBackingFile(card);
      }
    });
  }

  private cardEditMode(card: WhiteboardCard): CardEditMode {
    return card.mode ?? this.plugin.settings.defaultEditMode;
  }

  private setCardEditMode(card: WhiteboardCard, mode: CardEditMode, focus: boolean): void {
    card.mode = mode;
    this.activeEditorCardId = mode === "preview" ? (this.activeEditorCardId === card.id ? null : this.activeEditorCardId) : card.id;
    if (focus && mode !== "preview") {
      this.pendingFocusCardId = card.id;
    }
    this.applySelectionClasses();
    this.scheduleBoardSave();
    this.render();
  }

  private registerSurfaceEvents(scope: Component): void {
    if (!this.rootEl || !this.viewportEl) {
      return;
    }

    scope.registerDomEvent(this.viewportEl, "wheel", (event) => this.handleWheel(event), { passive: false });
    scope.registerDomEvent(this.viewportEl, "pointerdown", (event) => this.handleViewportPointerDown(event));
    scope.registerDomEvent(this.viewportEl, "contextmenu", (event) => this.showContextMenu(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointermove", (event) => this.handlePointerMove(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "pointerup", (event) => this.handlePointerUp(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keydown", (event) => this.handleKeyDown(event));
    scope.registerDomEvent(this.rootEl.ownerDocument, "keyup", (event) => this.handleKeyUp(event));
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
      void this.deselectAll();
    }
  }

  private handleCardPointerDown(event: PointerEvent, card: WhiteboardCard): void {
    if (!this.model) {
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (
      !target ||
      isEditableTarget(target) ||
      target.closest("button") ||
      target.closest(".whiteboard-card-connector") ||
      target.closest(".whiteboard-card-file-row")
    ) {
      return;
    }

    this.selectedCardId = card.id;
    card.z = this.nextZ();
    this.applyCardBox(card);
    this.applySelectionClasses();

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

    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    this.dragState = {
      kind: "move",
      cardId: card.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: card.x,
      startY: card.y,
      moved: false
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

    const card = this.findCard(this.dragState.cardId);
    if (!card) {
      return;
    }

    if (this.dragState.kind === "move") {
      const point = snapPoint(
        {
          x: this.dragState.startX + dx / this.model.viewport.zoom,
          y: this.dragState.startY + dy / this.model.viewport.zoom
        },
        this.model.settings,
        false
      );
      card.x = point.x;
      card.y = point.y;
      this.applyCardBox(card);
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

    if (dragState.kind === "resize") {
      const card = this.findCard(dragState.cardId);
      if (card) {
        void this.commitResize(card);
      }
      return;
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

    if ((event.key === "Backspace" || event.key === "Delete") && this.selectedCardId) {
      event.preventDefault();
      void this.deleteSelectedCard();
      return;
    }

    if (this.selectedCardId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const card = this.findCard(this.selectedCardId);
      if (!card) {
        return;
      }
      const step = this.model.settings.gridSize * (event.shiftKey ? 5 : 1);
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

    event.preventDefault();
    if (this.suppressNextContextMenu) {
      this.suppressNextContextMenu = false;
      return;
    }

    const point = this.screenToWorld(event.clientX, event.clientY);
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
    menu.showAtMouseEvent(event);
  }

  private showCardMenu(event: MouseEvent, card: WhiteboardCard): void {
    this.selectedCardId = card.id;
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
      menu.addItem((item) => {
        item.setTitle("Live preview").setIcon("square-pen").onClick(() => {
          this.setCardEditMode(card, "live-preview", true);
        });
      });
      menu.addItem((item) => {
        item.setTitle("Source mode").setIcon("file-code-2").onClick(() => {
          this.setCardEditMode(card, "source", true);
        });
      });
      menu.addItem((item) => {
        item.setTitle("Reading mode").setIcon("book-open").onClick(() => {
          this.setCardEditMode(card, "preview", false);
        });
      });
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
    menu.showAtMouseEvent(event);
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
        await this.flushNoteSave(card.path);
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
    this.render();
  }

  private async deleteSelectedCard(): Promise<void> {
    if (!this.selectedCardId) {
      return;
    }
    await this.deleteCard(this.selectedCardId);
  }

  private async deleteCard(cardId: string): Promise<void> {
    if (!this.model) {
      return;
    }

    const card = this.findCard(cardId);
    if (!card) {
      return;
    }

    if (card.path) {
      await this.flushNoteSave(card.path);
      await this.reloadNote(card.path);
    }

    this.model.cards = this.model.cards.filter((candidate) => candidate.id !== cardId);
    this.model.edges = this.model.edges.filter((edge) => edge.from !== cardId && edge.to !== cardId);
    if (this.selectedCardId === cardId) {
      this.selectedCardId = null;
    }
    if (this.activeEditorCardId === cardId) {
      this.activeEditorCardId = null;
    }
    if (this.pendingEdgeFromId === cardId) {
      this.pendingEdgeFromId = null;
    }

    if (card.type === "note" && card.path) {
      const note = this.notes.get(card.path);
      const file = getFile(this.app, card.path);
      if (note && file && this.isEmptyCreatedNote(note)) {
        await this.app.fileManager.trashFile(file);
        this.notes.delete(card.path);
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
    await this.flushNoteSave(card.path);
    this.selectedCardId = card.id;
    this.renamingCardId = card.id;
    this.pendingRenameCardId = card.id;
    this.render();
  }

  private async renameBackingFile(card: WhiteboardCard, name: string): Promise<void> {
    if (!card.path) {
      return;
    }
    const file = getFile(this.app, card.path);
    if (!file) {
      return;
    }

    await this.flushNoteSave(card.path);
    const newPath = joinVaultPath(parentPath(card.path), `${sanitizeFileName(name)}.md`);
    if (newPath === card.path) {
      this.renamingCardId = null;
      this.pendingRenameCardId = null;
      this.render();
      return;
    }
    if (this.app.vault.getAbstractFileByPath(newPath)) {
      new Notice("A file with that name already exists.");
      this.renamingCardId = null;
      this.pendingRenameCardId = null;
      this.render();
      return;
    }
    await this.app.fileManager.renameFile(file, newPath);
    const note = this.notes.get(card.path);
    this.notes.delete(card.path);
    card.path = newPath;
    if (note) {
      note.path = newPath;
      this.notes.set(newPath, note);
    }
    this.renamingCardId = null;
    this.pendingRenameCardId = null;
    await this.saveBoardNow();
    this.render();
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
    if (this.activeEditorCardId) {
      const card = this.findCard(this.activeEditorCardId);
      if (card?.path) {
        await this.flushNoteSave(card.path);
      }
    }
    const hadState = this.selectedCardId || this.activeEditorCardId || this.pendingEdgeFromId || this.renamingCardId;
    this.selectedCardId = null;
    this.activeEditorCardId = null;
    this.pendingEdgeFromId = null;
    this.renamingCardId = null;
    this.pendingRenameCardId = null;
    if (hadState) {
      this.render();
    }
  }

  private async exitActiveEditor(): Promise<void> {
    if (this.activeEditorCardId) {
      const card = this.findCard(this.activeEditorCardId);
      if (card?.path) {
        await this.flushNoteSave(card.path);
      }
    }
    this.activeEditorCardId = null;
    this.render();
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

  private async flushNoteSave(path: string): Promise<void> {
    const timer = this.noteSaveTimers.get(path);
    const win = this.contentEl.ownerDocument.defaultView;
    if (timer !== undefined && win) {
      win.clearTimeout(timer);
    }
    this.noteSaveTimers.delete(path);

    const note = this.notes.get(path);
    const file = getFile(this.app, path);
    if (!note || !file) {
      return;
    }
    const content = serializeNoteDocument(note);
    await this.app.vault.modify(file, content);
    this.notes.set(path, parseNoteDocument(path, content));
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
    await this.app.vault.modify(this.file, serializeWhiteboard(existing, this.model));
  }

  private async flushAllSaves(): Promise<void> {
    const paths = Array.from(this.noteSaveTimers.keys());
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
      element.toggleClass("is-selected", cardId === this.selectedCardId);
      element.toggleClass("is-editing", cardId === this.activeEditorCardId || cardId === this.renamingCardId);
      element.toggleClass("is-edge-source", cardId === this.pendingEdgeFromId);
    }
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
    this.cardElements.clear();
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
