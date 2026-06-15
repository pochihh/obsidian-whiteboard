import { App, Component, MarkdownView, TFile, WorkspaceLeaf, WorkspaceSplit } from "obsidian";

export type EmbeddedNoteMode = "live-preview" | "source";
export interface EmbeddedNoteFocusPoint {
  clientX: number;
  clientY: number;
}

type ConstructableWorkspaceSplit = new (workspace: App["workspace"], direction: string) => WorkspaceSplit;

type PatchedWorkspaceSplit = WorkspaceSplit & {
  containerEl?: HTMLElement;
  getRoot(): unknown;
  getContainer(): unknown;
};

interface MountedNoteLeaf {
  cardId: string;
  file: TFile;
  rootSplit: PatchedWorkspaceSplit;
  leaf: WorkspaceLeaf;
  containerEl: HTMLElement;
  mode: EmbeddedNoteMode;
}

export class EmbeddedNoteLeafManager {
  private mounted = new Map<string, MountedNoteLeaf>();
  private pendingWrites = new Map<string, Promise<void>>();

  constructor(private readonly app: App) {}

  async mount(
    cardId: string,
    file: TFile,
    containerEl: HTMLElement,
    ownerDocument: Document,
    scope: Component,
    mode: EmbeddedNoteMode
  ): Promise<boolean> {
    this.remove(cardId);
    await this.awaitPendingWrite(file.path);

    try {
      const rootSplit = this.createDetachedRootSplit(ownerDocument);
      const leaf = this.app.workspace.createLeafInParent(rootSplit, 0);
      await leaf.openFile(file, {
        active: false,
        state: this.markdownEditState(mode)
      });
      await leaf.loadIfDeferred?.();

      const rootEl = rootSplit.containerEl;
      if (!rootEl || !containerEl.isConnected) {
        leaf.detach();
        return false;
      }

      rootEl.addClasses(["whiteboard-embedded-note-root", "mod-visible"]);
      containerEl.appendChild(rootEl);

      const mounted: MountedNoteLeaf = {
        cardId,
        file,
        rootSplit,
        leaf,
        containerEl,
        mode
      };
      this.mounted.set(cardId, mounted);
      this.prepareMountedLeaf(mounted);
      scope.register(() => this.remove(cardId));
      return true;
    } catch (error) {
      console.error("Failed to mount embedded note", error);
      return false;
    }
  }

  has(cardId: string): boolean {
    return this.mounted.has(cardId);
  }

  hasMarkdownView(view: MarkdownView): boolean {
    return Array.from(this.mounted.values()).some((mounted) => mounted.leaf.view === view);
  }

  mountedCardIds(): string[] {
    return Array.from(this.mounted.keys());
  }

  async setMode(cardId: string, mode: EmbeddedNoteMode, focus: boolean, focusPoint?: EmbeddedNoteFocusPoint | null): Promise<boolean> {
    const mounted = this.mounted.get(cardId);
    if (!mounted) {
      return false;
    }

    if (mounted.mode !== mode) {
      await this.flushMounted(mounted);
      await this.applyMarkdownEditState(mounted, mode);
      mounted.mode = mode;
      this.prepareMountedLeaf(mounted);
    }

    if (focus) {
      await this.focusEditor(mounted, focusPoint);
    }
    return true;
  }

  blur(cardId: string): boolean {
    const mounted = this.mounted.get(cardId);
    const view = mounted?.leaf.view;
    if (!(view instanceof MarkdownView) || !view.editor) {
      return false;
    }
    view.editor.blur();
    return true;
  }

  async flush(cardId: string): Promise<boolean> {
    const mounted = this.mounted.get(cardId);
    if (!mounted) {
      return false;
    }
    return this.flushMounted(mounted);
  }

  async flushAll(): Promise<void> {
    for (const cardId of Array.from(this.mounted.keys())) {
      await this.flush(cardId);
    }
    await this.awaitAllPendingWrites();
  }

  remove(cardId: string): void {
    const mounted = this.mounted.get(cardId);
    if (!mounted) {
      return;
    }
    void this.flushMounted(mounted).catch((error) => {
      console.error("Failed to save embedded note", error);
    });
    this.mounted.delete(cardId);
    mounted.rootSplit.containerEl?.detach();
    mounted.leaf.detach();
  }

  purge(): void {
    for (const cardId of Array.from(this.mounted.keys())) {
      this.remove(cardId);
    }
  }

  destroy(): void {
    this.purge();
  }

  private async flushMounted(mounted: MountedNoteLeaf): Promise<boolean> {
    const view = mounted.leaf.view;
    if (!(view instanceof MarkdownView)) {
      return false;
    }
    const content = view.getViewData();
    if (typeof content !== "string") {
      return false;
    }
    return this.saveContent(mounted.file, content);
  }

  private async saveContent(file: TFile, content: string): Promise<boolean> {
    let wrote = false;
    const path = file.path;
    const previousWrite = this.pendingWrites.get(path) ?? Promise.resolve();
    const write = previousWrite.catch(() => undefined).then(async () => {
      const current = await this.app.vault.read(file);
      if (current !== content) {
        await this.app.vault.modify(file, content);
        wrote = true;
      }
    });
    const tracked = write.finally(() => {
      if (this.pendingWrites.get(path) === tracked) {
        this.pendingWrites.delete(path);
      }
    });
    this.pendingWrites.set(path, tracked);
    await tracked;
    return wrote;
  }

  private async awaitPendingWrite(path: string): Promise<void> {
    const pending = this.pendingWrites.get(path);
    if (!pending) {
      return;
    }
    try {
      await pending;
    } catch (error) {
      console.error("Failed to save embedded note", error);
    }
  }

  private async awaitAllPendingWrites(): Promise<void> {
    await Promise.all(Array.from(this.pendingWrites.keys()).map((path) => this.awaitPendingWrite(path)));
  }

  private createDetachedRootSplit(ownerDocument: Document): PatchedWorkspaceSplit {
    const Split = WorkspaceSplit as unknown as ConstructableWorkspaceSplit;
    const rootSplit = new Split(this.app.workspace, "vertical") as PatchedWorkspaceSplit;
    const workspace = this.app.workspace as App["workspace"] & {
      rootSplit?: WorkspaceSplit;
      floatingSplit?: WorkspaceSplit;
      containerEl?: HTMLElement;
    };
    const appContainer = workspace.containerEl;
    const root =
      appContainer && ownerDocument !== appContainer.ownerDocument
        ? workspace.floatingSplit ?? workspace.rootSplit
        : workspace.rootSplit;
    rootSplit.getRoot = () => root;
    rootSplit.getContainer = () => root?.getContainer?.() ?? this.app.workspace;

    if (rootSplit.containerEl) {
      rootSplit.containerEl.style.width = "100%";
      rootSplit.containerEl.style.height = "100%";
      rootSplit.containerEl.style.borderRadius = "inherit";
      rootSplit.containerEl.style.overflow = "hidden";
    }
    return rootSplit;
  }

  private prepareMountedLeaf(mounted: MountedNoteLeaf): void {
    const rootEl = mounted.rootSplit.containerEl;
    if (!rootEl) {
      return;
    }
    const view = mounted.leaf.view;
    if (view instanceof MarkdownView) {
      view.onPaneMenu = () => undefined;
    }
    rootEl.addClass("is-editing");
    rootEl.toggleClass("is-source-mode", mounted.mode === "source");
    rootEl.toggleClass("is-live-preview-mode", mounted.mode === "live-preview");
    for (const element of Array.from(rootEl.querySelectorAll<HTMLElement>(".view-header, .inline-title"))) {
      element.style.display = "none";
    }
  }

  private async applyMarkdownEditState(mounted: MountedNoteLeaf, mode: EmbeddedNoteMode): Promise<void> {
    const view = mounted.leaf.view;
    const state = this.markdownEditState(mode, mounted.file.path);

    try {
      if (view instanceof MarkdownView) {
        await view.setState({ ...view.getState(), ...state }, { history: false });
      } else {
        await mounted.leaf.setViewState({
          type: "markdown",
          state,
          active: false
        });
      }
    } catch (error) {
      console.error("Failed to switch embedded note mode", error);
      await mounted.leaf.setViewState({
        type: "markdown",
        state,
        active: false
      });
    }
    await mounted.leaf.loadIfDeferred?.();
  }

  private markdownEditState(mode: EmbeddedNoteMode, file?: string): { file?: string; mode: "source"; source: boolean } {
    return {
      ...(file ? { file } : {}),
      mode: "source",
      source: mode === "source"
    };
  }

  private async focusEditor(mounted: MountedNoteLeaf, focusPoint?: EmbeddedNoteFocusPoint | null): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const view = mounted.leaf.view;
      if (view instanceof MarkdownView && view.editor) {
        view.editor.focus();
        const offset = focusPoint ? this.editorOffsetAtPoint(view, focusPoint) : null;
        if (typeof offset === "number") {
          view.editor.setCursor(view.editor.offsetToPos(offset));
        }
        return;
      }
      await sleep(25);
    }
  }

  private editorOffsetAtPoint(view: MarkdownView, focusPoint: EmbeddedNoteFocusPoint): number | null {
    const cm = (view.editor as { cm?: { posAtCoords?: (coords: { x: number; y: number }, precise?: boolean) => number | null } }).cm;
    const offset = cm?.posAtCoords?.({ x: focusPoint.clientX, y: focusPoint.clientY }, false);
    return typeof offset === "number" && Number.isFinite(offset) ? offset : null;
  }
}
