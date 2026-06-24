import { App, Component, Plugin, PluginSettingTab, Setting } from "obsidian";
import { VIEW_TYPE_WHITEBOARD } from "./types";
import type {
  AutoIncludeMode,
  EdgeArrowhead,
  EdgeLabelSize,
  GridStyle,
  StrokeStyle,
  WhiteboardPluginSettings
} from "./types";
import {
  EDGE_LABEL_LINE_HEIGHT,
  EDGE_LABEL_MASK_RADIUS,
  edgeLabelDisplayText,
  edgeLabelFontSize,
  edgeLabelLayout
} from "./features/whiteboard/edge-label";
import { renderArrowheadPicker, type EdgeEndpoint } from "./features/whiteboard/arrowhead-control";

type GridUiStyle = "none" | "grid" | "dot";
type StrokeTypeOption = StrokeStyle | "none";

interface ColorPresetOption {
  label: string;
  value: string | null;
  swatch: string;
}

interface ChoiceOption<T> {
  label: string;
  value: T;
}

interface CanvasPreset {
  label: string;
  subtitle: string;
  canvasColor: string;
  gridColor: string;
  gridStyle: GridStyle;
  gridSize: number;
  gridMajorEvery: number;
  gridMinorLineWidth: number;
  gridMajorLineWidth: number;
  gridMinorMinZoom: number;
  showGrid: boolean;
}

const DEFAULT_GRID_COLOR = "#808080";
const DEFAULT_EDGE_COLOR = "";
const DEFAULT_NOTE_LINK_COLOR = "";
const DEFAULT_CARD_FILL_COLOR = "";
const DEFAULT_CARD_STROKE_COLOR = "";
const DEFAULT_EXTERNAL_CARD_STROKE_COLOR = "";
const DEFAULT_EXTERNAL_CARD_STROKE_FALLBACK = "#8b5cf6";
const SETTINGS_EDGE_PREVIEW_LABEL = "Label";
const SETTINGS_PREVIEW_WIDTH = 640;
const SETTINGS_PREVIEW_HEIGHT = 360;
const SETTINGS_PREVIEW_CARD_A_CENTER = { x: 165, y: 122 };
const SETTINGS_PREVIEW_CARD_B_CENTER = { x: 485, y: 238 };
const SETTINGS_EDGE_PREVIEW_START = { x: 240, y: 122 };
const SETTINGS_EDGE_PREVIEW_END = { x: 410, y: 238 };
const SETTINGS_EDGE_PREVIEW_LABEL_POINT = { x: 325, y: 180 };

const SHARED_STROKE_WIDTH_OPTIONS = [0.5, 1, 2, 4];
const EDGE_STROKE_WIDTH_OPTIONS = [0.5, 1, 2, 4];
const NOTE_LINK_STROKE_WIDTH_OPTIONS = [0.75, 1.5, 2.5, 4];
const EXTERNAL_CARD_STROKE_WIDTH_OPTIONS = [0.5, 1, 2, 4];

const STROKE_STYLE_OPTIONS: Array<ChoiceOption<StrokeTypeOption>> = [
  { label: "None", value: "none" },
  { label: "Solid", value: "solid" },
  { label: "Dashed", value: "dashed" },
  { label: "Dotted", value: "dotted" }
];

const NOTE_LINK_STROKE_STYLE_OPTIONS: Array<ChoiceOption<StrokeStyle>> = [
  { label: "Solid", value: "solid" },
  { label: "Dashed", value: "dashed" },
  { label: "Dotted", value: "dotted" }
];

const EDGE_LABEL_SIZE_OPTIONS: Array<ChoiceOption<EdgeLabelSize>> = [
  { label: "S", value: "small" },
  { label: "M", value: "medium" },
  { label: "L", value: "large" },
  { label: "XL", value: "xlarge" }
];

const CANVAS_GRID_STYLE_OPTIONS: Array<ChoiceOption<GridUiStyle>> = [
  { label: "None", value: "none" },
  { label: "Grid", value: "grid" },
  { label: "Dot", value: "dot" }
];

const CANVAS_GRID_SIZE_OPTIONS: Array<ChoiceOption<number>> = [
  { label: "16", value: 16 },
  { label: "24", value: 24 },
  { label: "32", value: 32 },
  { label: "48", value: 48 }
];

const CANVAS_DOT_SIZE_OPTIONS: Array<ChoiceOption<number>> = [
  { label: "16", value: 16 },
  { label: "24", value: 24 },
  { label: "32", value: 32 },
  { label: "40", value: 40 }
];

const CANVAS_GRID_MAJOR_OPTIONS: Array<ChoiceOption<number>> = [
  { label: "4x", value: 4 },
  { label: "5x", value: 5 },
  { label: "6x", value: 6 },
  { label: "8x", value: 8 }
];

const CANVAS_FINE_GRID_VISIBILITY_OPTIONS: Array<ChoiceOption<number>> = [
  { label: "0%", value: 0 },
  { label: "45%", value: 0.45 },
  { label: "55%", value: 0.55 },
  { label: "70%", value: 0.7 }
];

const CANVAS_LINE_WEIGHT_OPTIONS = [
  { label: "S", minorLineWidth: 0.5, majorLineWidth: 1 },
  { label: "M", minorLineWidth: 1, majorLineWidth: 1.5 },
  { label: "L", minorLineWidth: 1.5, majorLineWidth: 2.5 },
  { label: "XL", minorLineWidth: 2, majorLineWidth: 3 }
];

const CANVAS_DOT_WEIGHT_OPTIONS = [
  { label: "S", minorLineWidth: 1, majorLineWidth: 1.75 },
  { label: "M", minorLineWidth: 1.4, majorLineWidth: 2.4 },
  { label: "L", minorLineWidth: 1.8, majorLineWidth: 3 },
  { label: "XL", minorLineWidth: 2.3, majorLineWidth: 3.8 }
];

const CANVAS_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Theme", value: null, swatch: "var(--background-primary)" },
  { label: "Paper", value: "#ffffff", swatch: "#ffffff" },
  { label: "Charcoal", value: "#18181b", swatch: "#18181b" },
  { label: "Slate", value: "#1e293b", swatch: "#1e293b" },
  { label: "Blueprint", value: "#153e75", swatch: "#153e75" },
  { label: "Deep teal", value: "#123c3c", swatch: "#123c3c" },
  { label: "Plum", value: "#312244", swatch: "#312244" }
];

const CANVAS_GRID_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Default", value: DEFAULT_GRID_COLOR, swatch: DEFAULT_GRID_COLOR },
  { label: "Light gray", value: "#cbd5e1", swatch: "#cbd5e1" },
  { label: "Slate", value: "#64748b", swatch: "#64748b" },
  { label: "Blueprint line", value: "#9dd6ff", swatch: "#9dd6ff" },
  { label: "Blue", value: "#60a5fa", swatch: "#60a5fa" },
  { label: "Teal", value: "#2dd4bf", swatch: "#2dd4bf" },
  { label: "Violet", value: "#8b5cf6", swatch: "#8b5cf6" }
];

const EDGE_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Theme", value: null, swatch: "var(--interactive-accent)" },
  { label: "Red", value: "#e03131", swatch: "#e03131" },
  { label: "Orange", value: "#f08c00", swatch: "#f08c00" },
  { label: "Yellow", value: "#f2c94c", swatch: "#f2c94c" },
  { label: "Green", value: "#2f9e44", swatch: "#2f9e44" },
  { label: "Blue", value: "#1c7ed6", swatch: "#1c7ed6" },
  { label: "Purple", value: "#7950f2", swatch: "#7950f2" }
];

const CARD_FILL_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Theme", value: null, swatch: "var(--background-primary)" },
  { label: "Yellow", value: "#f5d76e", swatch: "#f5d76e" },
  { label: "Green", value: "#76c893", swatch: "#76c893" },
  { label: "Blue", value: "#74a7d8", swatch: "#74a7d8" },
  { label: "Red", value: "#df7b7b", swatch: "#df7b7b" },
  { label: "Purple", value: "#a58bd8", swatch: "#a58bd8" },
  { label: "Gray", value: "#94a3b8", swatch: "#94a3b8" }
];

const NOTE_LINK_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Theme", value: null, swatch: "var(--text-faint)" },
  { label: "Gray", value: "#7c8794", swatch: "#7c8794" },
  { label: "Slate", value: "#64748b", swatch: "#64748b" },
  { label: "Blue", value: "#60a5fa", swatch: "#60a5fa" },
  { label: "Teal", value: "#2dd4bf", swatch: "#2dd4bf" },
  { label: "Violet", value: "#8b5cf6", swatch: "#8b5cf6" },
  { label: "Red", value: "#ef4444", swatch: "#ef4444" }
];

const EXTERNAL_CARD_COLOR_OPTIONS: ColorPresetOption[] = [
  { label: "Theme", value: null, swatch: "var(--interactive-accent)" },
  { label: "Gray", value: "#7c8794", swatch: "#7c8794" },
  { label: "Slate", value: "#64748b", swatch: "#64748b" },
  { label: "Blue", value: "#60a5fa", swatch: "#60a5fa" },
  { label: "Teal", value: "#2dd4bf", swatch: "#2dd4bf" },
  { label: "Violet", value: "#8b5cf6", swatch: "#8b5cf6" },
  { label: "Red", value: "#ef4444", swatch: "#ef4444" }
];

const CANVAS_PRESETS: CanvasPreset[] = [
  {
    label: "Theme",
    subtitle: "Use Obsidian colors",
    canvasColor: "",
    gridColor: DEFAULT_GRID_COLOR,
    gridStyle: "lines",
    gridSize: 24,
    gridMajorEvery: 5,
    gridMinorLineWidth: 1,
    gridMajorLineWidth: 1.5,
    gridMinorMinZoom: 0.55,
    showGrid: true
  },
  {
    label: "Blueprint",
    subtitle: "Blue grid workspace",
    canvasColor: "#153e75",
    gridColor: "#9dd6ff",
    gridStyle: "lines",
    gridSize: 24,
    gridMajorEvery: 5,
    gridMinorLineWidth: 1,
    gridMajorLineWidth: 1.5,
    gridMinorMinZoom: 0.45,
    showGrid: true
  },
  {
    label: "Dark dots",
    subtitle: "Quiet dotted canvas",
    canvasColor: "#1e293b",
    gridColor: "#64748b",
    gridStyle: "dots",
    gridSize: 24,
    gridMajorEvery: 5,
    gridMinorLineWidth: 1.4,
    gridMajorLineWidth: 2.4,
    gridMinorMinZoom: 0.55,
    showGrid: true
  },
  {
    label: "Clean",
    subtitle: "Light paper grid",
    canvasColor: "#ffffff",
    gridColor: "#cbd5e1",
    gridStyle: "lines",
    gridSize: 24,
    gridMajorEvery: 5,
    gridMinorLineWidth: 0.5,
    gridMajorLineWidth: 1,
    gridMinorMinZoom: 0.7,
    showGrid: true
  }
];

export const DEFAULT_SETTINGS: WhiteboardPluginSettings = {
  defaultWhiteboardFilenameMode: "folder-name",
  fixedWhiteboardFilename: "whiteboard.whiteboard.md",
  defaultCardWidth: 360,
  defaultCardHeight: 240,
  defaultCardColor: "default",
  defaultCardFillColor: DEFAULT_CARD_FILL_COLOR,
  defaultCardStrokeWidth: 0,
  defaultCardStrokeColor: DEFAULT_CARD_STROKE_COLOR,
  defaultCardStrokeStyle: "solid",
  defaultEdgeColor: DEFAULT_EDGE_COLOR,
  defaultEdgeStrokeWidth: 2,
  defaultEdgeStrokeStyle: "solid",
  defaultEdgeLabelSize: "medium",
  defaultEdgeFromArrowhead: "none",
  defaultEdgeToArrowhead: "arrow",
  showBackingFileOnHover: true,
  cardRenderer: "obsidian",
  defaultEditMode: "live-preview",
  gridSize: 24,
  gridMajorEvery: 5,
  gridMinorLineWidth: 1,
  gridMajorLineWidth: 1.5,
  gridStyle: "lines",
  gridMinorMinZoom: 0.55,
  canvasColor: "",
  gridColor: DEFAULT_GRID_COLOR,
  showGrid: true,
  snapToGrid: true,
  autoIncludeFolderNotes: "off",
  saveDebounceMs: 600,
  newNoteTemplatePath: "",
  newNoteNamingPattern: "Untitled",
  newCardDefaultHeading: "A new card",
  mentionEdgesEnabled: false,
  defaultNoteLinkColor: DEFAULT_NOTE_LINK_COLOR,
  defaultNoteLinkStrokeWidth: 1.5,
  defaultNoteLinkStrokeStyle: "solid",
  externalCardStrokeColor: DEFAULT_EXTERNAL_CARD_STROKE_COLOR,
  externalCardStrokeWidth: 1
};

type SettingsHost = Plugin & {
  settings: WhiteboardPluginSettings;
  saveSettings(): Promise<void>;
};

export class WhiteboardSettingTab extends PluginSettingTab {
  private readonly host: SettingsHost;
  private renderScope: Component | null = null;

  constructor(app: App, host: SettingsHost) {
    super(app, host);
    this.host = host;
  }

  display(): void {
    this.renderScope?.unload();
    const scope = new Component();
    this.renderScope = scope;
    scope.load();

    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("whiteboard-settings-tab");

    const refreshers: Array<() => void> = [];
    const refreshAll = () => {
      for (const refresh of refreshers) {
        refresh();
      }
    };
    const save = async () => {
      await this.host.saveSettings();
      refreshAll();
    };

    const defaultsGrid = containerEl.createDiv({ cls: "whiteboard-settings-defaults-grid" });
    this.renderCanvasDefaults(scope, defaultsGrid, save, refreshers);
    this.renderCardDefaults(scope, defaultsGrid, save, refreshers);
    this.renderEdgeDefaults(scope, defaultsGrid, save, refreshers);
    this.renderNoteLinkDefaults(scope, defaultsGrid, save, refreshers);
    this.renderExternalCardDefaults(scope, defaultsGrid, save, refreshers);

    new Setting(containerEl).setName("Files").setHeading();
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

    new Setting(containerEl).setName("Note cards").setHeading();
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
      .setName("New note naming pattern")
      .addText((text) => {
        text
          .setPlaceholder("Untitled")
          .setValue(this.host.settings.newNoteNamingPattern)
          .onChange(async (value) => {
            this.host.settings.newNoteNamingPattern = value.trim() || "Untitled";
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

  private renderCanvasDefaults(
    scope: Component,
    parent: HTMLElement,
    save: () => Promise<void>,
    refreshers: Array<() => void>
  ): void {
    const panel = this.createDefaultsPanel(parent, "Canvas defaults", "Used when creating a new whiteboard.");
    panel.addClass("whiteboard-settings-canvas-default-panel");
    const presetStrip = panel.createDiv({ cls: "whiteboard-settings-preset-strip" });
    this.renderPresetButtons(scope, presetStrip, CANVAS_PRESETS, async (preset) => {
      this.host.settings.canvasColor = preset.canvasColor;
      this.host.settings.gridColor = preset.gridColor;
      this.host.settings.gridStyle = preset.gridStyle;
      this.host.settings.gridSize = preset.gridSize;
      this.host.settings.gridMajorEvery = preset.gridMajorEvery;
      this.host.settings.gridMinorLineWidth = preset.gridMinorLineWidth;
      this.host.settings.gridMajorLineWidth = preset.gridMajorLineWidth;
      this.host.settings.gridMinorMinZoom = preset.gridMinorMinZoom;
      this.host.settings.showGrid = preset.showGrid;
      await save();
      this.display();
    });
    const preview = panel.createDiv({ cls: "whiteboard-settings-canvas-preview whiteboard-settings-preview-canvas-surface" });

    const controls = panel.createDiv({ cls: "whiteboard-settings-panel-controls" });
    this.renderColorControl(scope, controls, "Canvas color", () => this.host.settings.canvasColor, "#ffffff", CANVAS_COLOR_OPTIONS, async (value) => {
      this.host.settings.canvasColor = value ?? "";
      await save();
    });
    const gridStyleRow = this.renderChoiceControl<GridUiStyle>(
      scope,
      controls,
      "Grid style",
      CANVAS_GRID_STYLE_OPTIONS,
      () => currentGridUiStyle(this.host.settings),
      async (value) => {
        this.host.settings.showGrid = value !== "none";
        if (value === "grid") {
          this.host.settings.gridStyle = "lines";
        }
        if (value === "dot") {
          this.host.settings.gridStyle = "dots";
        }
        await save();
        this.display();
      }
    );
    gridStyleRow.addClass("whiteboard-settings-grid-style-row");
    this.renderColorControl(scope, controls, "Grid color", () => this.host.settings.gridColor, DEFAULT_GRID_COLOR, CANVAS_GRID_COLOR_OPTIONS, async (value) => {
      this.host.settings.gridColor = value || DEFAULT_GRID_COLOR;
      await save();
    });
    this.renderChoiceControl<number>(
      scope,
      controls,
      () => (this.host.settings.gridStyle === "dots" ? "Dot spacing" : "Cell size"),
      () => (this.host.settings.gridStyle === "dots" ? CANVAS_DOT_SIZE_OPTIONS : CANVAS_GRID_SIZE_OPTIONS),
      () => this.host.settings.gridSize,
      async (value) => {
        this.host.settings.gridSize = value;
        await save();
      }
    );
    this.renderChoiceControl<number>(
      scope,
      controls,
      "Major interval",
      CANVAS_GRID_MAJOR_OPTIONS,
      () => this.host.settings.gridMajorEvery,
      async (value) => {
        this.host.settings.gridMajorEvery = value;
        await save();
      }
    );
    this.renderGridWeightControl(scope, controls, save);
    this.renderChoiceControl<number>(
      scope,
      controls,
      () => (this.host.settings.gridStyle === "dots" ? "Show fine dots above" : "Show fine grid above"),
      CANVAS_FINE_GRID_VISIBILITY_OPTIONS,
      () => this.host.settings.gridMinorMinZoom,
      async (value) => {
        this.host.settings.gridMinorMinZoom = value;
        await save();
      }
    );
    this.renderToggleControl(scope, controls, "Snap to grid", () => this.host.settings.snapToGrid, async (value) => {
      this.host.settings.snapToGrid = value;
      await save();
    });
    refreshers.push(() => {
      this.applySettingsCanvasPreview(preview);
    });
    refreshers[refreshers.length - 1]();
  }

  private renderCardDefaults(
    scope: Component,
    parent: HTMLElement,
    save: () => Promise<void>,
    refreshers: Array<() => void>
  ): void {
    const panel = this.createDefaultsPanel(parent, "Card defaults", "Used by new whiteboards unless a note or board overrides them.");
    const preview = panel.createDiv({ cls: "whiteboard-settings-card-preview whiteboard-settings-preview-canvas-surface" });
    const card = preview.createDiv({ cls: "whiteboard-settings-card-preview-card" });
    card.createDiv({ cls: "whiteboard-settings-card-preview-title", text: this.host.settings.newCardDefaultHeading });
    const list = card.createEl("ul");
    list.createEl("li", { text: "Editable note content" });
    list.createEl("li", { text: "Markdown preview" });

    const controls = panel.createDiv({ cls: "whiteboard-settings-panel-controls" });
    this.renderTextControl(scope, controls, "Default heading", () => this.host.settings.newCardDefaultHeading, "A new card", async (value) => {
      this.host.settings.newCardDefaultHeading = value.trim() || "A new card";
      await save();
    });
    this.renderNumberControl(scope, controls, "Width", () => this.host.settings.defaultCardWidth, "px", 180, 1200, 10, async (value) => {
      this.host.settings.defaultCardWidth = value;
      await save();
    });
    this.renderNumberControl(scope, controls, "Height", () => this.host.settings.defaultCardHeight, "px", 120, 1200, 10, async (value) => {
      this.host.settings.defaultCardHeight = value;
      await save();
    });
    this.renderColorControl(scope, controls, "Stroke", () => this.host.settings.defaultCardStrokeColor, "#000000", EDGE_COLOR_OPTIONS, async (value) => {
      this.host.settings.defaultCardStrokeColor = value ?? "";
      await save();
    });
    this.renderStrokeTypeControl(
      scope,
      controls,
      "Stroke style",
      () => (this.host.settings.defaultCardStrokeWidth === 0 ? "none" : this.host.settings.defaultCardStrokeStyle),
      async (value) => {
        if (value === "none") {
          this.host.settings.defaultCardStrokeWidth = 0;
        } else {
          this.host.settings.defaultCardStrokeStyle = value;
          if (this.host.settings.defaultCardStrokeWidth === 0) {
            this.host.settings.defaultCardStrokeWidth = 1;
          }
        }
        await save();
      }
    );
    this.renderStrokeWidthControl(scope, controls, "Stroke width", SHARED_STROKE_WIDTH_OPTIONS, () => this.host.settings.defaultCardStrokeWidth, async (value) => {
      this.host.settings.defaultCardStrokeWidth = value;
      await save();
    });
    this.renderColorControl(scope, controls, "Fill color", () => this.host.settings.defaultCardFillColor, "#ffffff", CARD_FILL_COLOR_OPTIONS, async (value) => {
      this.host.settings.defaultCardFillColor = value ?? "";
      this.host.settings.defaultCardColor = "default";
      await save();
    });

    refreshers.push(() => {
      const settings = this.host.settings;
      this.applySettingsCanvasPreview(preview);
      card.style.setProperty("--whiteboard-settings-card-fill", settings.defaultCardFillColor || "var(--background-primary)");
      card.style.setProperty("--whiteboard-settings-card-stroke-color", settings.defaultCardStrokeColor || "var(--interactive-accent)");
      card.style.setProperty("--whiteboard-settings-card-stroke-width", `${settings.defaultCardStrokeWidth}px`);
      card.style.setProperty("--whiteboard-settings-card-stroke-style", settings.defaultCardStrokeStyle);
      const title = card.querySelector(".whiteboard-settings-card-preview-title");
      if (title) {
        title.textContent = settings.newCardDefaultHeading;
      }
    });
    refreshers[refreshers.length - 1]();
  }

  private renderEdgeDefaults(
    scope: Component,
    parent: HTMLElement,
    save: () => Promise<void>,
    refreshers: Array<() => void>
  ): void {
    const panel = this.createDefaultsPanel(parent, "Edge defaults", "Used when creating new explicit card connections.");
    const preview = panel.createDiv({ cls: "whiteboard-settings-edge-preview whiteboard-settings-preview-canvas-surface" });
    const left = preview.createDiv({ cls: "whiteboard-settings-edge-preview-node whiteboard-settings-preview-node-a" });
    const right = preview.createDiv({ cls: "whiteboard-settings-edge-preview-node whiteboard-settings-preview-node-b" });
    left.createSpan({ text: "Card A" });
    right.createSpan({ text: "Card B" });
    const svg = preview.createSvg("svg", {
      cls: "whiteboard-settings-preview-svg",
      attr: {
        viewBox: `0 0 ${SETTINGS_PREVIEW_WIDTH} ${SETTINGS_PREVIEW_HEIGHT}`,
        preserveAspectRatio: "xMidYMid meet",
        "aria-hidden": "true"
      }
    });
    const defs = svg.createSvg("defs");
    this.renderSettingsPreviewMarkerDefs(defs, "whiteboard-settings-edge-preview");
    const mask = defs.createSvg("mask", {
      attr: {
        id: "whiteboard-settings-edge-label-mask",
        maskUnits: "userSpaceOnUse",
        x: "-1000000",
        y: "-1000000",
        width: "2000000",
        height: "2000000"
      }
    });
    mask.createSvg("rect", {
      attr: {
        x: "-1000000",
        y: "-1000000",
        width: "2000000",
        height: "2000000",
        fill: "white"
      }
    });
    const labelCutout = mask.createSvg("rect", {
      attr: {
        fill: "black"
      }
    });
    const line = svg.createSvg("path", {
      cls: "whiteboard-edge",
      attr: {
        d: `M${SETTINGS_EDGE_PREVIEW_START.x} ${SETTINGS_EDGE_PREVIEW_START.y} C320 122 330 238 ${SETTINGS_EDGE_PREVIEW_END.x} ${SETTINGS_EDGE_PREVIEW_END.y}`,
        mask: "url(#whiteboard-settings-edge-label-mask)"
      }
    });
    line.addClass("whiteboard-settings-preview-path");
    const label = preview.createEl("button", {
      cls: "whiteboard-edge-label-control",
      text: SETTINGS_EDGE_PREVIEW_LABEL,
      attr: {
        type: "button",
        tabindex: "-1",
        "aria-hidden": "true"
      }
    });
    label.addClass("whiteboard-settings-preview-edge-label");

    const controls = panel.createDiv({ cls: "whiteboard-settings-panel-controls" });
    this.renderArrowheadsControl(scope, controls, save);
    this.renderColorControl(scope, controls, "Stroke", () => this.host.settings.defaultEdgeColor, "#7c3aed", EDGE_COLOR_OPTIONS, async (value) => {
      this.host.settings.defaultEdgeColor = value ?? "";
      await save();
    });
    this.renderStrokeTypeControl(
      scope,
      controls,
      "Stroke style",
      () => (this.host.settings.defaultEdgeStrokeWidth === 0 ? "none" : this.host.settings.defaultEdgeStrokeStyle),
      async (value) => {
        if (value === "none") {
          this.host.settings.defaultEdgeStrokeWidth = 0;
        } else {
          this.host.settings.defaultEdgeStrokeStyle = value;
          if (this.host.settings.defaultEdgeStrokeWidth === 0) {
            this.host.settings.defaultEdgeStrokeWidth = 2;
          }
        }
        await save();
      }
    );
    this.renderStrokeWidthControl(scope, controls, "Stroke width", EDGE_STROKE_WIDTH_OPTIONS, () => this.host.settings.defaultEdgeStrokeWidth, async (value) => {
      this.host.settings.defaultEdgeStrokeWidth = value;
      await save();
    });
    this.renderChoiceControl<EdgeLabelSize>(
      scope,
      controls,
      "Label size",
      EDGE_LABEL_SIZE_OPTIONS,
      () => this.host.settings.defaultEdgeLabelSize,
      async (value) => {
        this.host.settings.defaultEdgeLabelSize = value;
        await save();
      }
    );

    refreshers.push(() => {
      const settings = this.host.settings;
      this.applySettingsCanvasPreview(preview);
      line.style.stroke = settings.defaultEdgeColor || "var(--interactive-accent)";
      line.style.setProperty("--whiteboard-edge-stroke-width", `${settings.defaultEdgeStrokeWidth}px`);
      preview.style.setProperty("--whiteboard-settings-preview-edge-color", settings.defaultEdgeColor || "var(--interactive-accent)");
      preview.style.setProperty("--whiteboard-settings-preview-edge-width", `${settings.defaultEdgeStrokeWidth}px`);
      applySettingsPreviewStrokeStyle(line, settings.defaultEdgeStrokeStyle, settings.defaultEdgeStrokeWidth);
      this.applySettingsPreviewMarker(line, "marker-start", "whiteboard-settings-edge-preview", settings.defaultEdgeFromArrowhead);
      this.applySettingsPreviewMarker(line, "marker-end", "whiteboard-settings-edge-preview", settings.defaultEdgeToArrowhead);
      this.applySettingsEdgeLabelPreview(label, labelCutout, settings.defaultEdgeLabelSize);
      preview.setAttr("data-edge-style", settings.defaultEdgeStrokeStyle);
      preview.setAttr("data-from-arrow", settings.defaultEdgeFromArrowhead);
      preview.setAttr("data-to-arrow", settings.defaultEdgeToArrowhead);
      preview.setAttr("data-label-size", settings.defaultEdgeLabelSize);
    });
    refreshers[refreshers.length - 1]();
  }

  private renderNoteLinkDefaults(
    scope: Component,
    parent: HTMLElement,
    save: () => Promise<void>,
    refreshers: Array<() => void>
  ): void {
    const panel = this.createDefaultsPanel(parent, "Note link defaults", "Used for inferred wiki links between visible cards.");
    const preview = panel.createDiv({ cls: "whiteboard-settings-note-link-preview whiteboard-settings-preview-canvas-surface" });
    const left = preview.createDiv({ cls: "whiteboard-settings-edge-preview-node whiteboard-settings-preview-node-a" });
    const right = preview.createDiv({ cls: "whiteboard-settings-edge-preview-node whiteboard-settings-preview-node-b" });
    left.createSpan({ text: "Source" });
    right.createSpan({ text: "Target" });
    const svg = preview.createSvg("svg", {
      cls: "whiteboard-settings-preview-svg",
      attr: {
        viewBox: `0 0 ${SETTINGS_PREVIEW_WIDTH} ${SETTINGS_PREVIEW_HEIGHT}`,
        preserveAspectRatio: "xMidYMid meet",
        "aria-hidden": "true"
      }
    });
    const line = svg.createSvg("path", {
      cls: "whiteboard-edge",
      attr: {
        d: `M${SETTINGS_PREVIEW_CARD_A_CENTER.x} ${SETTINGS_PREVIEW_CARD_A_CENTER.y} L${SETTINGS_PREVIEW_CARD_B_CENTER.x} ${SETTINGS_PREVIEW_CARD_B_CENTER.y}`
      }
    });
    line.addClass("whiteboard-edge-mention");
    line.addClass("whiteboard-settings-preview-path");

    const controls = panel.createDiv({ cls: "whiteboard-settings-panel-controls" });
    this.renderToggleControl(scope, controls, "Show note links", () => this.host.settings.mentionEdgesEnabled, async (value) => {
      this.host.settings.mentionEdgesEnabled = value;
      await save();
    });
    this.renderColorControl(scope, controls, "Stroke", () => this.host.settings.defaultNoteLinkColor, "#666666", NOTE_LINK_COLOR_OPTIONS, async (value) => {
      this.host.settings.defaultNoteLinkColor = value ?? "";
      await save();
    });
    this.renderChoiceControl<StrokeStyle>(
      scope,
      controls,
      "Stroke style",
      NOTE_LINK_STROKE_STYLE_OPTIONS,
      () => this.host.settings.defaultNoteLinkStrokeStyle,
      async (value) => {
        this.host.settings.defaultNoteLinkStrokeStyle = value;
        await save();
      }
    );
    this.renderStrokeWidthControl(
      scope,
      controls,
      "Stroke width",
      NOTE_LINK_STROKE_WIDTH_OPTIONS,
      () => this.host.settings.defaultNoteLinkStrokeWidth,
      async (value) => {
        this.host.settings.defaultNoteLinkStrokeWidth = value;
        await save();
      }
    );

    refreshers.push(() => {
      const settings = this.host.settings;
      this.applySettingsCanvasPreview(preview);
      line.style.stroke = settings.defaultNoteLinkColor || "var(--text-faint)";
      line.style.setProperty("--whiteboard-edge-stroke-width", `${settings.defaultNoteLinkStrokeWidth}px`);
      preview.style.setProperty("--whiteboard-settings-preview-edge-color", settings.defaultNoteLinkColor || "var(--text-faint)");
      preview.style.setProperty("--whiteboard-settings-preview-edge-width", `${settings.defaultNoteLinkStrokeWidth}px`);
      applySettingsPreviewStrokeStyle(line, settings.defaultNoteLinkStrokeStyle, settings.defaultNoteLinkStrokeWidth);
      preview.setAttr("data-edge-style", settings.defaultNoteLinkStrokeStyle);
      preview.toggleClass("is-disabled", !settings.mentionEdgesEnabled);
    });
    refreshers[refreshers.length - 1]();
  }

  private renderExternalCardDefaults(
    scope: Component,
    parent: HTMLElement,
    save: () => Promise<void>,
    refreshers: Array<() => void>
  ): void {
    const panel = this.createDefaultsPanel(
      parent,
      "External cards",
      "Marks cards and whiteboards whose source is outside the current whiteboard folder."
    );
    const preview = panel.createDiv({ cls: "whiteboard-settings-external-card-preview whiteboard-settings-preview-canvas-surface" });
    const card = preview.createDiv({ cls: "whiteboard-settings-external-card-preview-card" });
    card.createSpan({ text: "External card" });
    const controls = panel.createDiv({ cls: "whiteboard-settings-panel-controls" });
    const saveExternalCardSettings = async () => {
      await save();
      this.refreshOpenWhiteboardExternalCardMarkers();
    };
    this.renderColorControl(
      scope,
      controls,
      "Stroke",
      () => this.host.settings.externalCardStrokeColor,
      DEFAULT_EXTERNAL_CARD_STROKE_FALLBACK,
      EXTERNAL_CARD_COLOR_OPTIONS,
      async (value) => {
        this.host.settings.externalCardStrokeColor = value ?? "";
        await saveExternalCardSettings();
      }
    );
    this.renderStrokeWidthControl(
      scope,
      controls,
      "Stroke width",
      EXTERNAL_CARD_STROKE_WIDTH_OPTIONS,
      () => this.host.settings.externalCardStrokeWidth,
      async (value) => {
        this.host.settings.externalCardStrokeWidth = value;
        await saveExternalCardSettings();
      }
    );

    refreshers.push(() => {
      const settings = this.host.settings;
      this.applySettingsCanvasPreview(preview);
      preview.style.setProperty(
        "--whiteboard-settings-external-card-stroke-color",
        settings.externalCardStrokeColor || "var(--interactive-accent)"
      );
      preview.style.setProperty("--whiteboard-settings-external-card-stroke-width", `${settings.externalCardStrokeWidth}px`);
    });
    refreshers[refreshers.length - 1]();
  }

  private refreshOpenWhiteboardExternalCardMarkers(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_WHITEBOARD)) {
      const view = leaf.view;
      if (canRefreshExternalCardMarkers(view)) {
        view.refreshExternalCardMarkers();
      }
    }
  }

  private applySettingsCanvasPreview(preview: HTMLElement): void {
    const settings = this.host.settings;
    const canvasColor = settings.canvasColor.trim();
    const gridColor = settings.gridColor.trim() || DEFAULT_GRID_COLOR;
    const minorLineWidth = clampNumber(settings.gridMinorLineWidth, 0.5, 4);
    const majorLineWidth = clampNumber(settings.gridMajorLineWidth, 0.5, 6);
    const smallGridVisible = settings.gridMinorMinZoom <= 1;
    if (canvasColor) {
      preview.style.setProperty("--whiteboard-canvas-color", canvasColor);
    } else {
      preview.style.removeProperty("--whiteboard-canvas-color");
    }
    preview.style.setProperty("--whiteboard-grid-color", gridColor);
    preview.style.setProperty(
      "--whiteboard-grid-minor-color",
      smallGridVisible ? "color-mix(in srgb, var(--whiteboard-grid-color) 34%, transparent)" : "transparent"
    );
    preview.style.setProperty("--whiteboard-grid-size", `${settings.gridSize}px`);
    preview.style.setProperty("--whiteboard-grid-major-size", `${settings.gridSize * settings.gridMajorEvery}px`);
    preview.style.setProperty("--whiteboard-grid-line-width", `${minorLineWidth}px`);
    preview.style.setProperty("--whiteboard-grid-major-line-width", `${majorLineWidth}px`);
    preview.style.setProperty("--whiteboard-grid-dot-size", `${Math.max(1, minorLineWidth * 0.85)}px`);
    preview.style.setProperty("--whiteboard-grid-major-dot-size", `${Math.max(1.5, majorLineWidth * 0.9)}px`);
    preview.toggleClass("whiteboard-grid-hidden", !settings.showGrid);
    preview.toggleClass("whiteboard-grid-style-lines", settings.gridStyle === "lines");
    preview.toggleClass("whiteboard-grid-style-dots", settings.gridStyle === "dots");
  }

  private createDefaultsPanel(parent: HTMLElement, title: string, desc: string): HTMLElement {
    const panel = parent.createDiv({ cls: "whiteboard-settings-default-panel" });
    const header = panel.createDiv({ cls: "whiteboard-settings-default-panel-header" });
    header.createDiv({ cls: "whiteboard-settings-default-panel-title", text: title });
    header.createDiv({ cls: "whiteboard-settings-default-panel-desc", text: desc });
    return panel;
  }

  private renderSettingsPreviewMarkerDefs(defs: SVGDefsElement, prefix: string): void {
    this.renderSettingsPreviewMarkerDef(defs, prefix, "arrow");
    this.renderSettingsPreviewMarkerDef(defs, prefix, "triangle");
    this.renderSettingsPreviewMarkerDef(defs, prefix, "triangle-outline");
  }

  private renderSettingsPreviewMarkerDef(defs: SVGDefsElement, prefix: string, arrowhead: Exclude<EdgeArrowhead, "none">): void {
    const marker = defs.createSvg("marker");
    marker.setAttr("id", this.settingsPreviewMarkerId(prefix, arrowhead));
    marker.setAttr("markerWidth", "10");
    marker.setAttr("markerHeight", "10");
    marker.setAttr("viewBox", "0 0 10 10");
    marker.setAttr("orient", "auto-start-reverse");
    marker.setAttr("markerUnits", "strokeWidth");

    if (arrowhead === "arrow") {
      marker.setAttr("refX", "8");
      marker.setAttr("refY", "5");
      const arrowPath = marker.createSvg("path");
      arrowPath.setAttr("d", "M2,1.5 L8,5 L2,8.5");
      arrowPath.addClass("whiteboard-edge-arrowhead-stroke");
      marker.appendChild(arrowPath);
    } else if (arrowhead === "triangle") {
      marker.setAttr("refX", "9");
      marker.setAttr("refY", "5");
      const arrowPath = marker.createSvg("path");
      arrowPath.setAttr("d", "M1,1 L9,5 L1,9 z");
      arrowPath.addClass("whiteboard-edge-arrowhead-fill");
      marker.appendChild(arrowPath);
    } else {
      marker.setAttr("refX", "9");
      marker.setAttr("refY", "5");
      const arrowPath = marker.createSvg("path");
      arrowPath.setAttr("d", "M1,1 L9,5 L1,9 z");
      arrowPath.addClass("whiteboard-edge-arrowhead-outline");
      marker.appendChild(arrowPath);
    }

    defs.appendChild(marker);
  }

  private applySettingsPreviewMarker(
    path: SVGPathElement,
    attribute: "marker-start" | "marker-end",
    prefix: string,
    arrowhead: EdgeArrowhead
  ): void {
    if (arrowhead === "none") {
      path.removeAttribute(attribute);
      return;
    }
    path.setAttr(attribute, `url(#${this.settingsPreviewMarkerId(prefix, arrowhead)})`);
  }

  private settingsPreviewMarkerId(prefix: string, arrowhead: Exclude<EdgeArrowhead, "none">): string {
    return `${prefix}-${arrowhead}`;
  }

  private applySettingsEdgeLabelPreview(label: HTMLElement, cutout: SVGRectElement, labelSize: EdgeLabelSize): void {
    const size = edgeLabelLayout(SETTINGS_EDGE_PREVIEW_LABEL, labelSize);
    label.setText(edgeLabelDisplayText(SETTINGS_EDGE_PREVIEW_LABEL, labelSize));
    label.style.setProperty("--whiteboard-edge-overlay-x", `${(SETTINGS_EDGE_PREVIEW_LABEL_POINT.x / SETTINGS_PREVIEW_WIDTH) * 100}%`);
    label.style.setProperty("--whiteboard-edge-overlay-y", `${(SETTINGS_EDGE_PREVIEW_LABEL_POINT.y / SETTINGS_PREVIEW_HEIGHT) * 100}%`);
    label.style.setProperty("--whiteboard-edge-label-width", `${size.width}px`);
    label.style.setProperty("--whiteboard-edge-label-height", `${size.height}px`);
    label.style.setProperty("--whiteboard-edge-label-font-size", `${edgeLabelFontSize(labelSize)}px`);
    label.style.setProperty("--whiteboard-edge-label-line-height", String(EDGE_LABEL_LINE_HEIGHT));
    cutout.setAttr("x", String(SETTINGS_EDGE_PREVIEW_LABEL_POINT.x - size.width / 2));
    cutout.setAttr("y", String(SETTINGS_EDGE_PREVIEW_LABEL_POINT.y - size.height / 2));
    cutout.setAttr("width", String(size.width));
    cutout.setAttr("height", String(size.height));
    cutout.setAttr("rx", String(Math.min(EDGE_LABEL_MASK_RADIUS, size.height / 2)));
    cutout.setAttr("ry", String(Math.min(EDGE_LABEL_MASK_RADIUS, size.height / 2)));
  }

  private renderPresetButtons(
    scope: Component,
    parent: HTMLElement,
    presets: CanvasPreset[],
    onSelect: (preset: CanvasPreset) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: "Presets" });
    const group = row.createDiv({ cls: "whiteboard-settings-preset-group" });
    for (const preset of presets) {
      const button = group.createEl("button", {
        cls: "whiteboard-settings-preset-button",
        attr: {
          type: "button",
          "aria-label": preset.label
        }
      });
      button.createSpan({ cls: "whiteboard-settings-preset-title", text: preset.label });
      button.createSpan({ cls: "whiteboard-settings-preset-subtitle", text: preset.subtitle });
      scope.registerDomEvent(button, "click", (event) => {
        event.preventDefault();
        void onSelect(preset);
      });
    }
  }

  private renderColorControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    getValue: () => string,
    fallbackColor: string,
    options: ColorPresetOption[],
    onChange: (value: string | null) => Promise<void>
  ): void {
    const group = parent.createDiv({ cls: "whiteboard-settings-control whiteboard-style-toolbox-color-group" });
    const header = group.createDiv({ cls: "whiteboard-color-editor-header" });
    header.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const controls = header.createDiv({ cls: "whiteboard-color-editor-controls" });
    const colorInput = controls.createEl("input", {
      cls: "whiteboard-color-editor-picker",
      attr: {
        type: "color",
        value: colorInputValue(getValue(), fallbackColor),
        "aria-label": `${label} picker`
      }
    });
    const textInput = controls.createEl("input", {
      cls: "whiteboard-color-editor-input",
      attr: {
        type: "text",
        value: colorTextValue(getValue(), fallbackColor),
        "aria-label": label
      }
    });
    const presets = group.createDiv({ cls: "whiteboard-style-color-presets" });
    const swatches: Array<{ button: HTMLButtonElement; value: string | null }> = [];
    const sync = (nextValue = getValue()): void => {
      colorInput.value = colorInputValue(nextValue, fallbackColor);
      textInput.value = colorTextValue(nextValue, fallbackColor);
      for (const { button, value } of swatches) {
        button.toggleClass("is-active", colorPresetIsActive(nextValue, value));
      }
    };

    for (const option of options) {
      const swatch = presets.createEl("button", {
        cls: "whiteboard-style-color-swatch",
        attr: {
          type: "button",
          "aria-label": option.label
        }
      });
      swatch.style.setProperty("--whiteboard-style-swatch", option.swatch);
      swatches.push({ button: swatch, value: option.value });
      scope.registerDomEvent(swatch, "click", (event) => {
        event.preventDefault();
        sync(option.value ?? "");
        void onChange(option.value);
      });
    }

    scope.registerDomEvent(colorInput, "input", () => {
      sync(colorInput.value);
      void onChange(colorInput.value);
    });
    scope.registerDomEvent(textInput, "input", () => {
      const parsed = parseColorTextValue(textInput.value);
      if (parsed === undefined) {
        return;
      }
      sync(parsed ?? "");
      void onChange(parsed);
    });
    sync();
  }

  private renderChoiceControl<T>(
    scope: Component,
    parent: HTMLElement,
    label: string | (() => string),
    options: Array<ChoiceOption<T>> | (() => Array<ChoiceOption<T>>),
    getValue: () => T,
    onChange: (value: T) => Promise<void>
  ): HTMLElement {
    const row = parent.createDiv({ cls: "whiteboard-settings-choice-row whiteboard-canvas-settings-row whiteboard-canvas-settings-choice-row" });
    const labelEl = row.createDiv({ cls: "whiteboard-canvas-settings-label", text: typeof label === "function" ? label() : label });
    const group = row.createDiv({ cls: "whiteboard-canvas-settings-choice-group" });
    const buttons: Array<{ button: HTMLButtonElement; value: T }> = [];
    const syncActiveButtons = (): void => {
      for (const { button, value } of buttons) {
        button.toggleClass("is-active", valuesEqual(getValue(), value));
      }
    };
    const renderOptions = (): void => {
      group.empty();
      buttons.length = 0;
      labelEl.setText(typeof label === "function" ? label() : label);
      for (const option of typeof options === "function" ? options() : options) {
        const button = group.createEl("button", {
          cls: "whiteboard-canvas-settings-choice",
          attr: {
            type: "button",
            "aria-label": option.label
          }
        });
        button.toggleClass("is-active", valuesEqual(getValue(), option.value));
        buttons.push({ button, value: option.value });
        button.createSpan({ cls: "whiteboard-canvas-settings-choice-label", text: option.label });
        scope.registerDomEvent(button, "click", (event) => {
          event.preventDefault();
          void onChange(option.value).then(syncActiveButtons);
        });
      }
    };
    renderOptions();
    return row;
  }

  private renderStrokeTypeControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    getValue: () => StrokeTypeOption,
    onChange: (value: StrokeTypeOption) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const group = row.createDiv({ cls: "whiteboard-style-toolbox-group whiteboard-style-toolbox-stroke-style-group" });
    for (const option of STROKE_STYLE_OPTIONS) {
      const button = group.createEl("button", {
        cls: "whiteboard-style-toolbox-button whiteboard-style-stroke-style-button",
        attr: {
          type: "button",
          "aria-label": option.label,
          "data-stroke-style": option.value
        }
      });
      button.toggleClass("is-active", getValue() === option.value);
      button.createSpan({ cls: "whiteboard-style-stroke-style-sample" });
      scope.registerDomEvent(button, "click", (event) => {
        event.preventDefault();
        for (const child of Array.from(group.children)) {
          child.removeClass("is-active");
        }
        button.addClass("is-active");
        void onChange(option.value);
      });
    }
  }

  private renderStrokeWidthControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    values: number[],
    getValue: () => number,
    onChange: (value: number) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const group = row.createDiv({ cls: "whiteboard-style-toolbox-group whiteboard-style-toolbox-stroke-width-group" });
    for (const value of values) {
      const button = group.createEl("button", {
        cls: "whiteboard-style-toolbox-button whiteboard-style-stroke-width-button",
        attr: {
          type: "button",
          "aria-label": strokeWidthLabel(value)
        }
      });
      button.style.setProperty("--whiteboard-style-stroke-width", `${value}px`);
      button.toggleClass("is-active", getValue() === value);
      button.createSpan({ cls: "whiteboard-style-stroke-width-sample" });
      scope.registerDomEvent(button, "click", (event) => {
        event.preventDefault();
        for (const child of Array.from(group.children)) {
          child.removeClass("is-active");
        }
        button.addClass("is-active");
        void onChange(value);
      });
    }
  }

  private renderArrowheadsControl(scope: Component, parent: HTMLElement, save: () => Promise<void>): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: "Arrowheads" });
    const group = row.createDiv({ cls: "whiteboard-style-toolbox-group whiteboard-style-arrowhead-group" });
    this.renderSettingsArrowheadPicker(scope, group, "from", () => this.host.settings.defaultEdgeFromArrowhead, async (value) => {
      this.host.settings.defaultEdgeFromArrowhead = value;
      await save();
    });
    this.renderSettingsArrowheadPicker(scope, group, "to", () => this.host.settings.defaultEdgeToArrowhead, async (value) => {
      this.host.settings.defaultEdgeToArrowhead = value;
      await save();
    });
  }

  private renderSettingsArrowheadPicker(
    scope: Component,
    parent: HTMLElement,
    endpoint: EdgeEndpoint,
    getValue: () => EdgeArrowhead,
    onChange: (value: EdgeArrowhead) => Promise<void>
  ): void {
    renderArrowheadPicker(parent, endpoint, getValue(), {
      buttonClass: "whiteboard-style-toolbox-button whiteboard-style-arrowhead-button",
      root: this.containerEl,
      onSelect: (arrowhead) => {
        void onChange(arrowhead);
      },
      registerEvent: (element, type, listener) => {
        scope.registerDomEvent(element, type, listener);
      }
    });
  }

  private renderNumberControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    getValue: () => number,
    unit: string,
    min: number,
    max: number,
    step: number,
    onChange: (value: number) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control whiteboard-settings-number-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const controls = row.createDiv({ cls: "whiteboard-settings-number-controls" });
    const input = controls.createEl("input", {
      cls: "whiteboard-settings-number-input",
      attr: {
        type: "number",
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(getValue()),
        "aria-label": label
      }
    });
    controls.createSpan({ cls: "whiteboard-settings-number-unit", text: unit });
    scope.registerDomEvent(input, "change", () => {
      const parsed = Number.parseFloat(input.value);
      if (!Number.isFinite(parsed)) {
        input.value = String(getValue());
        return;
      }
      const value = Math.round(clampNumber(parsed, min, max));
      input.value = String(value);
      void onChange(value);
    });
  }

  private renderTextControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    getValue: () => string,
    placeholder: string,
    onChange: (value: string) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control whiteboard-settings-text-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const input = row.createEl("input", {
      cls: "whiteboard-settings-text-input",
      attr: {
        type: "text",
        value: getValue(),
        placeholder,
        "aria-label": label
      }
    });
    scope.registerDomEvent(input, "change", () => {
      void onChange(input.value);
    });
  }

  private renderToggleControl(
    scope: Component,
    parent: HTMLElement,
    label: string,
    getValue: () => boolean,
    onChange: (value: boolean) => Promise<void>
  ): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-control whiteboard-settings-toggle-control" });
    row.createDiv({ cls: "whiteboard-settings-control-label", text: label });
    const input = row.createEl("input", {
      attr: {
        type: "checkbox",
        "aria-label": label
      }
    });
    input.checked = getValue();
    scope.registerDomEvent(input, "change", () => {
      void onChange(input.checked);
    });
  }

  private renderGridWeightControl(scope: Component, parent: HTMLElement, save: () => Promise<void>): void {
    const row = parent.createDiv({ cls: "whiteboard-settings-choice-row whiteboard-canvas-settings-row whiteboard-canvas-settings-choice-row" });
    const labelEl = row.createDiv({ cls: "whiteboard-canvas-settings-label", text: this.host.settings.gridStyle === "dots" ? "Dot size" : "Line weight" });
    const group = row.createDiv({ cls: "whiteboard-canvas-settings-choice-group" });
    const render = (): void => {
      group.empty();
      labelEl.setText(this.host.settings.gridStyle === "dots" ? "Dot size" : "Line weight");
      const options = this.host.settings.gridStyle === "dots" ? CANVAS_DOT_WEIGHT_OPTIONS : CANVAS_LINE_WEIGHT_OPTIONS;
      for (const option of options) {
        const active =
          numbersEqual(this.host.settings.gridMinorLineWidth, option.minorLineWidth) &&
          numbersEqual(this.host.settings.gridMajorLineWidth, option.majorLineWidth);
        const button = group.createEl("button", {
          cls: "whiteboard-canvas-settings-choice",
          attr: {
            type: "button",
            "aria-label": option.label
          }
        });
        button.toggleClass("is-active", active);
        button.createSpan({ cls: "whiteboard-canvas-settings-choice-label", text: option.label });
        scope.registerDomEvent(button, "click", (event) => {
          event.preventDefault();
          for (const child of Array.from(group.children)) {
            child.removeClass("is-active");
          }
          button.addClass("is-active");
          this.host.settings.gridMinorLineWidth = option.minorLineWidth;
          this.host.settings.gridMajorLineWidth = option.majorLineWidth;
          void save();
        });
      }
    };
    render();
  }
}

function currentGridUiStyle(settings: WhiteboardPluginSettings): GridUiStyle {
  if (!settings.showGrid) {
    return "none";
  }
  return settings.gridStyle === "dots" ? "dot" : "grid";
}

function colorInputValue(value: string, fallbackColor: string): string {
  const normalized = normalizedHexColor(value);
  return normalized ?? fallbackColor;
}

function colorTextValue(value: string, fallbackColor: string): string {
  return value.trim() || fallbackColor;
}

function parseColorTextValue(value: string): string | null | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "theme") {
    return null;
  }
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) || /^var\(--[A-Za-z0-9_-]+\)$/.test(trimmed)) {
    return normalizeShortHex(trimmed);
  }
  return undefined;
}

function normalizedHexColor(value: string): string | null {
  const trimmed = value.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) ? normalizeShortHex(trimmed) : null;
}

function normalizeShortHex(value: string): string {
  if (!/^#[0-9a-f]{3}$/i.test(value)) {
    return value;
  }
  const [, red, green, blue] = value;
  return `#${red}${red}${green}${green}${blue}${blue}`;
}

function colorPresetIsActive(activeValue: string, presetValue: string | null): boolean {
  const active = activeValue.trim();
  if (presetValue === null) {
    return active.length === 0;
  }
  return active.toLowerCase() === presetValue.toLowerCase();
}

function applySettingsPreviewStrokeStyle(path: SVGPathElement, style: StrokeStyle, strokeWidth: number): void {
  if (style === "dashed") {
    path.setAttr("stroke-dasharray", `${Math.max(6, strokeWidth * 4)} ${Math.max(5, strokeWidth * 3)}`);
    path.setAttr("stroke-linecap", "butt");
    return;
  }
  if (style === "dotted") {
    path.setAttr("stroke-dasharray", `0 ${Math.max(5, strokeWidth * 3)}`);
    path.setAttr("stroke-linecap", "round");
    return;
  }
  path.removeAttribute("stroke-dasharray");
  path.removeAttribute("stroke-linecap");
}

interface ExternalCardMarkerRefreshView {
  refreshExternalCardMarkers(): void;
}

function canRefreshExternalCardMarkers(view: unknown): view is ExternalCardMarkerRefreshView {
  return typeof (view as { refreshExternalCardMarkers?: unknown }).refreshExternalCardMarkers === "function";
}

function valuesEqual<T>(left: T, right: T): boolean {
  if (typeof left === "number" && typeof right === "number") {
    return numbersEqual(left, right);
  }
  return left === right;
}

function numbersEqual(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.001;
}

function strokeWidthLabel(width: number): string {
  if (width === 0.5 || width === 0.75) {
    return "Extra thin";
  }
  if (width === 1 || width === 1.5) {
    return "Thin";
  }
  if (width === 2 || width === 2.5) {
    return "Medium";
  }
  if (width === 4) {
    return "Thick";
  }
  return `${width}px`;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
