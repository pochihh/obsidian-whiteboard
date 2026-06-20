import { MarkdownView, Menu, Notice, Plugin, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import type { ViewState, ViewStateResult } from "obsidian";
import { around } from "monkey-around";
import { WhiteboardSettingTab, DEFAULT_SETTINGS } from "./settings";
import type { WhiteboardPluginSettings } from "./types";
import { VIEW_TYPE_WHITEBOARD } from "./types";
import { WhiteboardView } from "./features/whiteboard/view";
import {
  defaultWhiteboardPathForFolder,
  ensureFolder,
  getFile,
  isMarkdownFile,
  isWhiteboardFile,
  isWhiteboardPath,
  joinVaultPath,
  parentPath
} from "./features/whiteboard/path";
import { createEmptyWhiteboardContent } from "./features/whiteboard/parser";

export default class WhiteboardPlugin extends Plugin {
  settings: WhiteboardPluginSettings = { ...DEFAULT_SETTINGS };

  private sourceMarkdownOpenPaths = new Set<string>();
  private whiteboardLeafModes: Record<string, "whiteboard" | "markdown"> = {};

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_WHITEBOARD, (leaf) => new WhiteboardView(leaf, this));
    this.registerWhiteboardFileOpenPatch();
    this.registerWhiteboardPaneMenuPatch();
    this.registerWhiteboardChromeSync();
    this.addSettingTab(new WhiteboardSettingTab(this.app, this));
    this.registerCommands();
    this.registerFileMenu();
    this.app.workspace.onLayoutReady(() => {
      this.switchMarkdownWhiteboardsToWhiteboard();
      this.syncWhiteboardChrome();
    });
  }

  onunload(): void {
    this.setWhiteboardChromeActive(false);
  }

  async loadSettings(): Promise<void> {
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...((await this.loadData()) as Partial<WhiteboardPluginSettings> | null)
    };
    if ((this.settings.defaultEditMode as string) === "preview") {
      this.settings.defaultEditMode = "live-preview";
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private registerWhiteboardFileOpenPatch(): void {
    const plugin = this;

    this.register(
      around(WorkspaceLeaf.prototype, {
        detach(next) {
          return function (this: WorkspaceLeaf) {
            plugin.clearLeafModes(this);
            return next.apply(this);
          };
        },
        setViewState(next) {
          return function (this: WorkspaceLeaf, state: ViewState, ...rest: [ViewStateResult?]) {
            const filePath = typeof state.state?.file === "string" ? state.state.file : "";
            if (!filePath || state.type !== "markdown" || !isWhiteboardPath(filePath)) {
              return next.apply(this, [state, ...rest]);
            }

            if (plugin.sourceMarkdownOpenPaths.has(filePath)) {
              plugin.whiteboardLeafModes[plugin.leafModeKey(this, filePath)] = "markdown";
              return next.apply(this, [state, ...rest]);
            }

            if (plugin.getWhiteboardLeafMode(this, filePath) === "markdown") {
              return next.apply(this, [state, ...rest]);
            }

            if (plugin.leafShowsWhiteboardFile(this, filePath)) {
              plugin.whiteboardLeafModes[plugin.leafModeKey(this, filePath)] = "whiteboard";
              if (state.active) {
                plugin.app.workspace.setActiveLeaf(this, { focus: true });
              }
              return Promise.resolve();
            }

            plugin.whiteboardLeafModes[plugin.leafModeKey(this, filePath)] = "whiteboard";
            return next.apply(this, [{ ...state, type: VIEW_TYPE_WHITEBOARD }, ...rest]);
          };
        }
      })
    );
  }

  private registerWhiteboardPaneMenuPatch(): void {
    const plugin = this;

    this.register(
      around(MarkdownView.prototype, {
        onPaneMenu(next) {
          return function (this: MarkdownView, menu: Menu, _source: string) {
            const file = this.file;
            if (file instanceof TFile && isWhiteboardPath(file.path)) {
              menu.addItem((item) => {
                item
                  .setTitle("Open whiteboard view")
                  .setIcon("layout-dashboard")
                  .setSection("open")
                  .onClick(() => {
                    void plugin.openWhiteboardFile(file);
                  });
              });
            }
            next.apply(this, [menu, _source]);
          };
        }
      })
    );
  }

  private registerWhiteboardChromeSync(): void {
    const doc = this.app.workspace.containerEl.ownerDocument;
    this.registerDomEvent(doc, "pointerdown", (event) => this.syncWhiteboardChrome(event.target), { capture: true });
    this.registerDomEvent(doc, "focusin", (event) => this.syncWhiteboardChrome(event.target), { capture: true });
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.syncWhiteboardChrome()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.syncWhiteboardChrome()));
  }

  private syncWhiteboardChrome(target?: EventTarget | null): void {
    const doc = this.app.workspace.containerEl.ownerDocument;
    const activeView = this.app.workspace.getActiveViewOfType(WhiteboardView);
    const activeElement = doc.activeElement;
    this.setWhiteboardChromeActive(
      Boolean(activeView) || this.isWhiteboardChromeTarget(target) || this.isWhiteboardChromeTarget(activeElement)
    );
  }

  private setWhiteboardChromeActive(active: boolean): void {
    this.app.workspace.containerEl.ownerDocument.body.toggleClass("whiteboard-active-view", active);
  }

  private isWhiteboardChromeTarget(target?: EventTarget | null): boolean {
    if (!target) {
      return false;
    }
    const doc = this.app.workspace.containerEl.ownerDocument;
    const ElementCtor = doc.defaultView?.Element;
    if (!ElementCtor || !(target instanceof ElementCtor)) {
      return false;
    }
    return Boolean(target.closest(".whiteboard-view-container, .whiteboard-view-content, .whiteboard-embedded-note-root"));
  }

  async openWhiteboardFile(file: TFile): Promise<void> {
    if (!isWhiteboardPath(file.path)) {
      new Notice("That file is not a whiteboard.");
      return;
    }

    const existingLeaf = this.findRootWhiteboardLeafForFile(file);
    if (existingLeaf) {
      this.whiteboardLeafModes[this.leafModeKey(existingLeaf, file.path)] = "whiteboard";
      await this.app.workspace.revealLeaf(existingLeaf);
      this.app.workspace.setActiveLeaf(existingLeaf, { focus: true });
      return;
    }

    const leaf = this.getTargetNoteLeaf();
    this.whiteboardLeafModes[this.leafModeKey(leaf, file.path)] = "whiteboard";
    await leaf.openFile(file, { active: true });
  }

  async openSourceMarkdown(file: TFile): Promise<void> {
    this.sourceMarkdownOpenPaths.add(file.path);
    const leaf = this.getTargetNoteLeaf();
    this.whiteboardLeafModes[this.leafModeKey(leaf, file.path)] = "markdown";
    await leaf.setViewState({
      type: "markdown",
      active: true,
      state: {
        file: file.path,
        mode: "source"
      }
    });
    const win = this.app.workspace.containerEl.ownerDocument.defaultView;
    win?.setTimeout(() => this.sourceMarkdownOpenPaths.delete(file.path), 1000);
  }

  async createOrOpenWhiteboardForFolder(folderPath: string): Promise<TFile> {
    await ensureFolder(this.app, folderPath);
    const path = defaultWhiteboardPathForFolder(
      folderPath,
      this.settings.fixedWhiteboardFilename,
      this.settings.defaultWhiteboardFilenameMode
    );
    const existing = getFile(this.app, path);
    if (existing) {
      await this.openWhiteboardFile(existing);
      return existing;
    }

    const file = await this.app.vault.create(path, createEmptyWhiteboardContent(path, this.settings));
    await this.openWhiteboardFile(file);
    return file;
  }

  getActiveWhiteboardView(): WhiteboardView | null {
    return this.app.workspace.getActiveViewOfType(WhiteboardView) ?? null;
  }

  private registerCommands(): void {
    this.addCommand({
      id: "create-board-current-folder",
      name: "Create board in current folder",
      callback: () => {
        void this.createOrOpenWhiteboardForFolder(this.activeFolderPath());
      }
    });

    this.addCommand({
      id: "open-current-board",
      name: "Open current board",
      callback: () => {
        void this.openCurrentWhiteboard();
      }
    });

    this.addCommand({
      id: "open-source-markdown",
      name: "Open source Markdown",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view?.file) {
          return false;
        }
        if (!checking) {
          void view.openSourceMarkdown();
        }
        return true;
      }
    });

    this.addCommand({
      id: "new-note-card",
      name: "New note card",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.createNoteCardAt();
        }
        return true;
      }
    });

    this.addCommand({
      id: "new-sub-board",
      name: "New sub-board",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          view.openSubWhiteboardModal();
        }
        return true;
      }
    });

    this.addCommand({
      id: "add-existing-note",
      name: "Add existing note",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          view.openAddExistingNoteModal();
        }
        return true;
      }
    });

    this.addCommand({
      id: "add-selected-file-card",
      name: "Add selected file as card",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        const file = this.app.workspace.getActiveFile();
        if (!view || !file || !isMarkdownFile(file) || isWhiteboardPath(file.path)) {
          return false;
        }
        if (!checking) {
          void view.addExistingFileCard(file);
        }
        return true;
      }
    });

    this.addCommand({
      id: "auto-add-folder-notes",
      name: "Import all notes from current folder",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.autoAddFolderNotes();
        }
        return true;
      }
    });

    this.addCommand({
      id: "toggle-auto-include-current-folder",
      name: "Toggle auto-include current folder",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.toggleAutoIncludeCurrentFolder();
        }
        return true;
      }
    });

    this.addCommand({
      id: "toggle-mention-edges",
      name: "Toggle mention edges",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.toggleMentionEdges();
        }
        return true;
      }
    });

    this.addCommand({
      id: "toggle-grid",
      name: "Toggle grid",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.toggleGrid();
        }
        return true;
      }
    });

    this.addCommand({
      id: "toggle-snap-grid",
      name: "Toggle snap to grid",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          void view.toggleSnap();
        }
        return true;
      }
    });

    this.addCommand({
      id: "zoom-fit",
      name: "Zoom to fit",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          view.zoomToFit();
        }
        return true;
      }
    });

    this.addCommand({
      id: "zoom-selection",
      name: "Zoom to selection",
      checkCallback: (checking) => {
        const view = this.getActiveWhiteboardView();
        if (!view) {
          return false;
        }
        if (!checking) {
          view.zoomToFit();
        }
        return true;
      }
    });
  }

  private registerFileMenu(): void {
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile, source: string, leaf?: WorkspaceLeaf) => {
        if (file instanceof TFolder) {
          menu.addItem((item) => {
            item.setTitle("Create/open whiteboard").setIcon("layout-dashboard").onClick(() => {
              void this.createOrOpenWhiteboardForFolder(file.path);
            });
          });
          menu.addItem((item) => {
            item.setTitle("Create sub-whiteboard").setIcon("folder-plus").onClick(() => {
              void this.createOrOpenWhiteboardForFolder(joinVaultPath(file.path, "New whiteboard"));
            });
          });
          return;
        }

        if (!(file instanceof TFile)) {
          return;
        }

        if (isWhiteboardFile(file)) {
          const isWhiteboardPaneMenu =
            leaf?.view.getViewType() === VIEW_TYPE_WHITEBOARD ||
            (leaf?.view.getViewType() === "markdown" && this.leafViewFilePath(leaf) === file.path);
          if (isWhiteboardPaneMenu || source === "more-options" || source === "tab-header") {
            return;
          }
          menu.addItem((item) => {
            item.setTitle("Open whiteboard view").setIcon("layout-dashboard").onClick(() => {
              void this.openWhiteboardFile(file);
            });
          });
          menu.addItem((item) => {
            item.setTitle("Open as Markdown").setIcon("file-code-2").onClick(() => {
              void this.openSourceMarkdown(file);
            });
          });
          return;
        }

        const view = this.getActiveWhiteboardView();
        if (view && isMarkdownFile(file)) {
          menu.addItem((item) => {
            item.setTitle("Add to active whiteboard").setIcon("file-plus-2").onClick(() => {
              void view.addExistingFileCard(file);
            });
          });
        }
      })
    );
  }

  private async openCurrentWhiteboard(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile && isWhiteboardPath(activeFile.path)) {
      await this.openWhiteboardFile(activeFile);
      return;
    }

    await this.createOrOpenWhiteboardForFolder(this.activeFolderPath());
  }

  private activeFolderPath(): string {
    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile) {
      return parentPath(activeFile.path);
    }
    return "";
  }

  private getTargetNoteLeaf(preferActive = true): WorkspaceLeaf {
    const activeLeaf = this.app.workspace.activeLeaf;
    if (preferActive && activeLeaf && this.isRootLeaf(activeLeaf) && this.canReplaceWithNoteView(activeLeaf)) {
      return activeLeaf;
    }
    return this.app.workspace.getLeaf("tab");
  }

  private leafModeKey(leaf: WorkspaceLeaf, filePath: string): string {
    const leafId = (leaf as WorkspaceLeaf & { id?: string }).id;
    return `${leafId ?? "file"}:${filePath}`;
  }

  private getWhiteboardLeafMode(leaf: WorkspaceLeaf, filePath: string): "whiteboard" | "markdown" | undefined {
    return this.whiteboardLeafModes[this.leafModeKey(leaf, filePath)];
  }

  private clearLeafModes(leaf: WorkspaceLeaf): void {
    const leafId = (leaf as WorkspaceLeaf & { id?: string }).id;
    if (!leafId) {
      return;
    }
    const prefix = `${leafId}:`;
    for (const key of Object.keys(this.whiteboardLeafModes)) {
      if (key.startsWith(prefix)) {
        delete this.whiteboardLeafModes[key];
      }
    }
  }

  private isRootLeaf(targetLeaf: WorkspaceLeaf): boolean {
    let result = false;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (leaf === targetLeaf) {
        result = true;
      }
    });
    return result;
  }

  private canReplaceWithNoteView(leaf: WorkspaceLeaf): boolean {
    const viewType = leaf.view.getViewType();
    return viewType === "markdown" || viewType === VIEW_TYPE_WHITEBOARD;
  }

  private findRootWhiteboardLeafForFile(file: TFile): WorkspaceLeaf | null {
    let result: WorkspaceLeaf | null = null;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (result || leaf.view.getViewType() !== VIEW_TYPE_WHITEBOARD) {
        return;
      }
      if (this.leafViewFilePath(leaf) === file.path) {
        result = leaf;
      }
    });
    return result;
  }

  private switchMarkdownWhiteboardsToWhiteboard(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const viewState = leaf.getViewState();
      const filePath = typeof viewState.state?.file === "string" ? viewState.state.file : "";
      if (!isWhiteboardPath(filePath) || this.getWhiteboardLeafMode(leaf, filePath) === "markdown") {
        continue;
      }
      this.whiteboardLeafModes[this.leafModeKey(leaf, filePath)] = "whiteboard";
      void leaf.setViewState({ ...viewState, type: VIEW_TYPE_WHITEBOARD });
    }
  }

  private leafShowsWhiteboardFile(leaf: WorkspaceLeaf, filePath: string): boolean {
    const viewState = leaf.getViewState();
    return (
      viewState.type === VIEW_TYPE_WHITEBOARD &&
      (viewState.state?.file === filePath || this.leafViewFilePath(leaf) === filePath)
    );
  }

  private leafViewFilePath(leaf: WorkspaceLeaf): string | null {
    const file = (leaf.view as { file?: TFile | null }).file;
    return file instanceof TFile ? file.path : null;
  }
}
