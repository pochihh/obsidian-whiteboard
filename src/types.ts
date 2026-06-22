export const VIEW_TYPE_WHITEBOARD = "whiteboard-view";

export type CardType = "note" | "whiteboard" | "text" | "media";
export type AutoIncludeMode = "off" | "current-folder" | "recursive";
export type CardColor = "default" | "yellow" | "green" | "blue" | "red" | "purple" | "gray";
export type EdgeArrowhead = "none" | "arrow" | "triangle" | "triangle-outline";
export type EdgeLabelSize = "small" | "medium" | "large" | "xlarge";
export type GridStyle = "lines" | "dots";
export type StrokeStyle = "solid" | "dashed" | "dotted";

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

export interface BoardSettings {
  gridSize: number;
  gridMajorEvery: number;
  gridMinorLineWidth: number;
  gridMajorLineWidth: number;
  gridStyle: GridStyle;
  gridMinorMinZoom: number;
  canvasColor: string;
  gridColor: string;
  gridSnap: boolean;
  gridShow: boolean;
  defaultCardWidth: number;
  defaultCardHeight: number;
  defaultCardColor: CardColor;
  defaultCardFillColor: string;
  defaultCardStrokeWidth: number;
  defaultCardStrokeColor: string;
  defaultCardStrokeStyle: StrokeStyle;
  defaultEdgeColor: string;
  defaultEdgeStrokeWidth: number;
  defaultEdgeStrokeStyle: StrokeStyle;
  defaultEdgeLabelSize: EdgeLabelSize;
  defaultEdgeFromArrowhead: EdgeArrowhead;
  defaultEdgeToArrowhead: EdgeArrowhead;
  autoInclude: AutoIncludeMode;
  mentionEdges: boolean;
  mentionEdgeColor: string;
  mentionEdgeStrokeWidth: number;
  mentionEdgeStrokeStyle: StrokeStyle;
}

export interface WhiteboardCard {
  id: string;
  type: CardType;
  path?: string;
  title?: string;
  x: number;
  y: number;
  z: number;
  width?: number;
  height?: number;
  color?: CardColor;
  fillColor?: string;
  strokeWidth?: number;
  strokeColor?: string;
  strokeStyle?: StrokeStyle;
  mode?: "live-preview" | "source" | "preview";
  collapsed?: boolean;
  showTitle?: boolean;
  missing?: boolean;
}

export interface WhiteboardEdge {
  id: string;
  from: string;
  to: string;
  fromSide?: "top" | "right" | "bottom" | "left" | "auto";
  toSide?: "top" | "right" | "bottom" | "left" | "auto";
  label?: string;
  fromArrowhead?: EdgeArrowhead;
  toArrowhead?: EdgeArrowhead;
  style?: StrokeStyle;
  color?: string;
  strokeWidth?: number;
  labelSize?: EdgeLabelSize;
  graphMode?: "whiteboard-only" | "source-note-link";
}

export interface WhiteboardModel {
  version: 2;
  filePath: string;
  folderPath: string;
  title: string;
  cards: WhiteboardCard[];
  edges: WhiteboardEdge[];
  viewport: ViewportState;
  settings: BoardSettings;
}

export interface NoteCardDefaults {
  width?: number;
  height?: number;
  color?: CardColor;
  fillColor?: string;
  strokeWidth?: number;
  strokeColor?: string;
  strokeStyle?: StrokeStyle;
}

export interface NoteDocument {
  path: string;
  content: string;
  preContent: string;
  body: string;
  defaults: NoteCardDefaults;
}

export interface WhiteboardPluginSettings {
  defaultWhiteboardFilenameMode: "folder-name" | "fixed";
  fixedWhiteboardFilename: string;
  defaultCardWidth: number;
  defaultCardHeight: number;
  defaultCardColor: CardColor;
  defaultCardFillColor: string;
  defaultCardStrokeWidth: number;
  defaultCardStrokeColor: string;
  defaultCardStrokeStyle: StrokeStyle;
  defaultEdgeColor: string;
  defaultEdgeStrokeWidth: number;
  defaultEdgeStrokeStyle: StrokeStyle;
  defaultEdgeLabelSize: EdgeLabelSize;
  defaultEdgeFromArrowhead: EdgeArrowhead;
  defaultEdgeToArrowhead: EdgeArrowhead;
  showBackingFileOnHover: boolean;
  cardRenderer: "legacy" | "obsidian";
  defaultEditMode: "live-preview" | "source";
  gridSize: number;
  gridMajorEvery: number;
  gridMinorLineWidth: number;
  gridMajorLineWidth: number;
  gridStyle: GridStyle;
  gridMinorMinZoom: number;
  canvasColor: string;
  gridColor: string;
  showGrid: boolean;
  snapToGrid: boolean;
  autoIncludeFolderNotes: AutoIncludeMode;
  saveDebounceMs: number;
  newNoteTemplatePath: string;
  newNoteNamingPattern: string;
  newCardDefaultHeading: string;
  mentionEdgesEnabled: boolean;
  defaultNoteLinkColor: string;
  defaultNoteLinkStrokeWidth: number;
  defaultNoteLinkStrokeStyle: StrokeStyle;
  externalCardStrokeColor: string;
  externalCardStrokeWidth: number;
}
