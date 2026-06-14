import { App, Modal, Setting, TFile } from "obsidian";
import { getFile, sanitizeFileName } from "./path";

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

export class NotePathModal extends Modal {
  private path = "";
  private readonly onSubmit: (file: TFile) => void | Promise<void>;

  constructor(app: App, onSubmit: (file: TFile) => void | Promise<void>) {
    super(app);
    this.onSubmit = onSubmit;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Add existing note" });

    new Setting(contentEl)
      .setName("Note path")
      .setDesc("Enter a Markdown file path in the vault.")
      .addText((text) => {
        text
          .setPlaceholder("Folder/Note.md")
          .onChange((value) => {
            this.path = value.trim();
          });
        text.inputEl.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void this.submit();
          }
        });
        text.inputEl.focus();
      });

    new Setting(contentEl).addButton((button) => {
      button
        .setButtonText("Add")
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
    const requestedPath = this.path.endsWith(".md") ? this.path : `${this.path}.md`;
    const file = getFile(this.app, requestedPath);
    if (!file) {
      return;
    }
    this.close();
    await this.onSubmit(file);
  }
}

