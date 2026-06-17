import { App, FuzzySuggestModal, Modal, Setting, TFile } from "obsidian";
import { isWhiteboardPath, sanitizeFileName } from "./path";

export class TextInputModal extends Modal {
  private value: string;
  private readonly title: string;
  private readonly placeholder: string;
  private readonly onSubmit: (value: string) => void | Promise<void>;

  constructor(app: App, title: string, placeholder: string, initialValue: string, onSubmit: (value: string) => void | Promise<void>) {
    super(app);
    this.title = title;
    this.placeholder = placeholder;
    this.value = initialValue;
    this.onSubmit = onSubmit;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: this.title });

    new Setting(contentEl)
      .setName(this.title)
      .addText((text) => {
        text
          .setPlaceholder(this.placeholder)
          .setValue(this.value)
          .onChange((value) => {
            this.value = value;
          });
        text.inputEl.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void this.submit();
          }
        });
        text.inputEl.focus();
        text.inputEl.select();
      });

    new Setting(contentEl).addButton((button) => {
      button
        .setButtonText("Create")
        .setCta()
        .onClick(() => {
          void this.submit();
        });
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async submit(): Promise<void> {
    const value = sanitizeFileName(this.value);
    this.close();
    await this.onSubmit(value);
  }
}

export class NoteSuggestModal extends FuzzySuggestModal<TFile> {
  private readonly files: TFile[];
  private readonly onSubmit: (file: TFile) => void | Promise<void>;

  constructor(app: App, excludePaths: Set<string>, onSubmit: (file: TFile) => void | Promise<void>) {
    super(app);
    this.onSubmit = onSubmit;
    this.files = app.vault
      .getMarkdownFiles()
      .filter((file) => !isWhiteboardPath(file.path) && !excludePaths.has(file.path))
      .sort((a, b) => a.path.localeCompare(b.path));
    this.setPlaceholder("Search notes");
    this.emptyStateText = "No notes available";
  }

  getItems(): TFile[] {
    return this.files;
  }

  getItemText(file: TFile): string {
    return `${file.basename} ${file.path}`;
  }

  renderSuggestion(result: { item: TFile }, el: HTMLElement): void {
    const file = result.item;
    el.createDiv({ cls: "suggestion-title", text: file.basename });
    el.createDiv({ cls: "suggestion-note", text: file.path });
  }

  async onChooseItem(file: TFile): Promise<void> {
    await this.onSubmit(file);
  }
}
