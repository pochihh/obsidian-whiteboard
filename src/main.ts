import { Menu, Notice, Plugin, setIcon, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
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
  private routingFileOpen = false;
  private routeTimer: number | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_WHITEBOARD, (leaf) => new WhiteboardView(leaf, this));
    this.registerWhiteboardFileOpenPatch();
    this.addSettingTab(new WhiteboardSettingTab(this.app, this));
    this.registerCommands();
    this.registerFileMenu();
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.scheduleRouteWhiteboardFileOpen(file);
      })
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.scheduleRouteActiveWhiteboardLeaf();
      })
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.decorateFileExplorer();
        this.scheduleRouteActiveWhiteboardLeaf();
      })
    );
    this.registerEvent(this.app.vault.on("create", () => this.decorateFileExplorer()));
    this.registerEvent(this.app.vault.on("rename", () => this.decorateFileExplorer()));
    const win = this.app.workspace.containerEl.ownerDocument.defaultView;
    if (win) {
      this.registerInterval(win.setInterval(() => {
        this.decorateFileExplorer();
      }, 1500));
    }
    this.app.workspace.onLayoutReady(() => {
      this.decorateFileExplorer();
      this.scheduleRouteActiveWhiteboardLeaf();
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...((await this.loadData()) as Partial<WhiteboardPluginSettings> | null)
    };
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

            const existingLeaf = plugin.findRootWhiteboardLeafForPath(filePath, this);
            if (existingLeaf) {
              return plugin.revealExistingWhiteboardLeaf(existingLeaf, this);
            }

            plugin.whiteboardLeafModes[plugin.leafModeKey(this, filePath)] = "whiteboard";
            return next.apply(this, [{ ...state, type: VIEW_TYPE_WHITEBOARD }, ...rest]);
          };
        }
      })
    );
  }

  async openWhiteboardFile(file: TFile): Promise<void> {
    if (!isWhiteboardPath(file.path)) {
      new Notice("That file is not a whiteboard.");
      return;
    }

    const existingLeaf = this.findRootWhiteboardLeafForPath(file.path);
    if (existingLeaf) {
      await this.revealExistingWhiteboardLeaf(existingLeaf);
      return;
    }

    const leaf = this.getTargetNoteLeaf();
    this.whiteboardLeafModes[this.leafModeKey(leaf, file.path)] = "whiteboard";
    await leaf.setViewState({
      type: VIEW_TYPE_WHITEBOARD,
      active: true,
      state: { file: file.path }
    });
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
      id: "create-whiteboard-current-folder",
      name: "Create new whiteboard in current folder",
      callback: () => {
        void this.createOrOpenWhiteboardForFolder(this.activeFolderPath());
      }
    });

    this.addCommand({
      id: "open-current-whiteboard",
      name: "Open current whiteboard",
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
      id: "new-sub-whiteboard",
      name: "New sub-whiteboard",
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
      name: "Auto-add notes from folder",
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
      id: "rescan-folder-cards",
      name: "Re-scan folder for missing cards",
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
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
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
          menu.addItem((item) => {
            item.setTitle("Open as whiteboard").setIcon("layout-dashboard").onClick(() => {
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

  private scheduleRouteWhiteboardFileOpen(file: TFile | null): void {
    this.scheduleRoute(() => this.routeWhiteboardFileOpen(file));
  }

  private scheduleRouteActiveWhiteboardLeaf(): void {
    this.scheduleRoute(() => this.routeActiveWhiteboardLeaf());
  }

  private scheduleRoute(callback: () => Promise<void>): void {
    const win = this.app.workspace.containerEl.ownerDocument.defaultView;
    if (!win) {
      return;
    }
    if (this.routeTimer !== null) {
      win.clearTimeout(this.routeTimer);
    }
    this.routeTimer = win.setTimeout(() => {
      this.routeTimer = null;
      void callback();
    }, 50);
  }

  private async routeWhiteboardFileOpen(file: TFile | null): Promise<void> {
    if (!file || !isWhiteboardPath(file.path) || this.routingFileOpen) {
      return;
    }

    if (this.sourceMarkdownOpenPaths.has(file.path)) {
      return;
    }

    const existingLeaf = this.findRootWhiteboardLeafForPath(file.path);
    if (existingLeaf) {
      await this.revealExistingWhiteboardLeaf(existingLeaf);
      return;
    }

    const targetLeaf = this.findRootMarkdownLeafForFile(file) ?? this.getTargetNoteLeaf(false);
    if (this.getWhiteboardLeafMode(targetLeaf, file.path) === "markdown") {
      return;
    }

    this.routingFileOpen = true;
    try {
      this.whiteboardLeafModes[this.leafModeKey(targetLeaf, file.path)] = "whiteboard";
      await targetLeaf.setViewState({
        type: VIEW_TYPE_WHITEBOARD,
        active: true,
        state: { file: file.path }
      });
    } finally {
      this.routingFileOpen = false;
    }
  }

  private async routeActiveWhiteboardLeaf(): Promise<void> {
    if (this.routingFileOpen) {
      return;
    }

    const activeLeaf = this.app.workspace.activeLeaf;
    if (!activeLeaf || !this.isRootLeaf(activeLeaf)) {
      return;
    }

    const viewState = activeLeaf.getViewState();
    const filePath = typeof viewState.state?.file === "string" ? viewState.state.file : "";
    const file = getFile(this.app, filePath);
    if (!file || !isWhiteboardPath(file.path) || viewState.type === VIEW_TYPE_WHITEBOARD) {
      return;
    }
    if (this.getWhiteboardLeafMode(activeLeaf, file.path) === "markdown") {
      return;
    }

    await this.routeWhiteboardFileOpen(file);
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

  private findRootMarkdownLeafForFile(file: TFile): WorkspaceLeaf | null {
    let result: WorkspaceLeaf | null = null;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (result) {
        return;
      }
      const viewState = leaf.getViewState();
      if (viewState.type === "markdown" && viewState.state?.file === file.path) {
        result = leaf;
      }
    });
    return result;
  }

  private findRootWhiteboardLeafForPath(filePath: string, excludeLeaf?: WorkspaceLeaf): WorkspaceLeaf | null {
    let result: WorkspaceLeaf | null = null;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (result || leaf === excludeLeaf) {
        return;
      }
      const viewState = leaf.getViewState();
      if (viewState.type === VIEW_TYPE_WHITEBOARD && viewState.state?.file === filePath) {
        result = leaf;
      }
    });
    return result;
  }

  private async revealExistingWhiteboardLeaf(existingLeaf: WorkspaceLeaf, duplicateLeaf?: WorkspaceLeaf): Promise<void> {
    await this.app.workspace.revealLeaf(existingLeaf);
    this.app.workspace.setActiveLeaf(existingLeaf, { focus: true });
    if (
      duplicateLeaf &&
      duplicateLeaf !== existingLeaf &&
      this.isRootLeaf(duplicateLeaf) &&
      duplicateLeaf.view.getViewType() === "empty"
    ) {
      duplicateLeaf.detach();
    }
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

  private decorateFileExplorer(): void {
    const doc = this.app.workspace.containerEl.ownerDocument;
    const titles = doc.querySelectorAll<HTMLElement>(".nav-file-title[data-path$='.whiteboard.md']");
    for (const title of Array.from(titles)) {
      title.addClass("whiteboard-file-explorer-title");
      title.parentElement?.addClass("whiteboard-file-explorer-item");
      if (title.querySelector(".whiteboard-file-explorer-icon")) {
        continue;
      }
      const icon = title.createSpan({ cls: "whiteboard-file-explorer-icon" });
      setIcon(icon, "layout-dashboard");
      title.prepend(icon);
    }
  }
}
