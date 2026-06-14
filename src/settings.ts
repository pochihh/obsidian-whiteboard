import { App, DropdownComponent, Plugin, PluginSettingTab, Setting } from "obsidian";
import type { WhiteboardPluginSettings, AutoIncludeMode, CardColor } from "./types";

export const DEFAULT_SETTINGS: WhiteboardPluginSettings = {
  defaultWhiteboardFilenameMode: "folder-name",
  fixedWhiteboardFilename: "whiteboard.whiteboard.md",
  defaultCardWidth: 360,
  defaultCardHeight: 240,
  defaultCardColor: "default",
  showBackingFileOnHover: true,
  cardRenderer: "obsidian",
  defaultEditMode: "live-preview",
  gridSize: 24,
  showGrid: true,
  snapToGrid: true,
  autoIncludeFolderNotes: "off",
  saveDebounceMs: 600,
  newNoteTemplatePath: "",
  newNoteNamingPattern: "Untitled",
  newCardDefaultHeading: "A wonderful new card",
  mentionEdgesEnabled: false
};

type SettingsHost = Plugin & {
  settings: WhiteboardPluginSettings;
  saveSettings(): Promise<void>;
};

export class WhiteboardSettingTab extends PluginSettingTab {
  private readonly host: SettingsHost;

  constructor(app: App, host: SettingsHost) {
    super(app, host);
    this.host = host;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Whiteboard files").setHeading();

    new Setting(containerEl)
      .setName("Default filename mode")
      .setDesc("Choose how new folder whiteboards are named.")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("folder-name", "Folder name")
          .addOption("fixed", "Fixed name")
          .setValue(this.host.settings.defaultWhiteboardFilenameMode)
          .onChange(async (value) => {
            this.host.settings.defaultWhiteboardFilenameMode = value as "folder-name" | "fixed";
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Fixed whiteboard filename")
      .setDesc("Used only when filename mode is fixed.")
      .addText((text) => {
        text
          .setPlaceholder("whiteboard.whiteboard.md")
          .setValue(this.host.settings.fixedWhiteboardFilename)
          .onChange(async (value) => {
            this.host.settings.fixedWhiteboardFilename = value.trim() || "whiteboard.whiteboard.md";
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl).setName("Cards").setHeading();

    new Setting(containerEl)
      .setName("Default card width")
      .addText((text) => {
        text
          .setValue(String(this.host.settings.defaultCardWidth))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (Number.isFinite(parsed)) {
              this.host.settings.defaultCardWidth = Math.max(180, parsed);
              await this.host.saveSettings();
            }
          });
      });

    new Setting(containerEl)
      .setName("Default card height")
      .addText((text) => {
        text
          .setValue(String(this.host.settings.defaultCardHeight))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (Number.isFinite(parsed)) {
              this.host.settings.defaultCardHeight = Math.max(120, parsed);
              await this.host.saveSettings();
            }
          });
      });

    new Setting(containerEl)
      .setName("Default card color")
      .addDropdown((dropdown) => {
        addColorOptions(dropdown)
          .setValue(this.host.settings.defaultCardColor)
          .onChange(async (value) => {
            this.host.settings.defaultCardColor = value as CardColor;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Card renderer")
      .setDesc("Use Obsidian embeds for note cards, or the legacy textarea renderer.")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("obsidian", "Obsidian embed")
          .addOption("legacy", "Legacy")
          .setValue(this.host.settings.cardRenderer)
          .onChange(async (value) => {
            this.host.settings.cardRenderer = value as WhiteboardPluginSettings["cardRenderer"];
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Default card mode")
      .setDesc("Mode used for note cards that do not have a per-card mode in the whiteboard layout.")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("live-preview", "Live preview")
          .addOption("source", "Source")
          .addOption("preview", "Reading")
          .setValue(this.host.settings.defaultEditMode)
          .onChange(async (value) => {
            this.host.settings.defaultEditMode = value as WhiteboardPluginSettings["defaultEditMode"];
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Show backing file on hover")
      .addToggle((toggle) => {
        toggle
          .setValue(this.host.settings.showBackingFileOnHover)
          .onChange(async (value) => {
            this.host.settings.showBackingFileOnHover = value;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("New card default heading")
      .addText((text) => {
        text
          .setPlaceholder("A wonderful new card")
          .setValue(this.host.settings.newCardDefaultHeading)
          .onChange(async (value) => {
            this.host.settings.newCardDefaultHeading = value.trim() || "A wonderful new card";
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl).setName("Grid and navigation").setHeading();

    new Setting(containerEl)
      .setName("Grid size")
      .addText((text) => {
        text
          .setValue(String(this.host.settings.gridSize))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (Number.isFinite(parsed)) {
              this.host.settings.gridSize = Math.max(8, parsed);
              await this.host.saveSettings();
            }
          });
      });

    new Setting(containerEl)
      .setName("Show grid")
      .addToggle((toggle) => {
        toggle
          .setValue(this.host.settings.showGrid)
          .onChange(async (value) => {
            this.host.settings.showGrid = value;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Snap to grid")
      .addToggle((toggle) => {
        toggle
          .setValue(this.host.settings.snapToGrid)
          .onChange(async (value) => {
            this.host.settings.snapToGrid = value;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl).setName("Folder sync").setHeading();

    new Setting(containerEl)
      .setName("Auto-include folder notes")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("off", "Off")
          .addOption("current-folder", "Current folder")
          .setValue(this.host.settings.autoIncludeFolderNotes)
          .onChange(async (value) => {
            this.host.settings.autoIncludeFolderNotes = value as AutoIncludeMode;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Mention edges")
      .addToggle((toggle) => {
        toggle
          .setValue(this.host.settings.mentionEdgesEnabled)
          .onChange(async (value) => {
            this.host.settings.mentionEdgesEnabled = value;
            await this.host.saveSettings();
          });
      });

    new Setting(containerEl).setName("Saving").setHeading();

    new Setting(containerEl)
      .setName("Save debounce")
      .setDesc("Milliseconds to wait before saving card edits.")
      .addText((text) => {
        text
          .setValue(String(this.host.settings.saveDebounceMs))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value, 10);
            if (Number.isFinite(parsed)) {
              this.host.settings.saveDebounceMs = Math.max(150, parsed);
              await this.host.saveSettings();
            }
          });
      });
  }
}

function addColorOptions(dropdown: DropdownComponent): DropdownComponent {
  return dropdown
    .addOption("default", "Default")
    .addOption("yellow", "Yellow")
    .addOption("green", "Green")
    .addOption("blue", "Blue")
    .addOption("red", "Red")
    .addOption("purple", "Purple");
}
