import { stringifyYaml } from "obsidian";
import type {
  AutoIncludeMode,
  BoardSettings,
  CardColor,
  EdgeArrowhead,
  EdgeLabelSize,
  GridStyle,
  StrokeStyle,
  ViewportState,
  WhiteboardCard,
  WhiteboardEdge,
  WhiteboardModel,
  WhiteboardPluginSettings
} from "../../types";
import { defaultCardPosition } from "./layout";
import { firstHeading, splitFrontmatter } from "./markdown";
import {
  basename,
  makeCardId,
  makeEdgeId,
  parentPath,
  resolveWikiTarget,
  whiteboardTitleFromPath,
  wikiLinkForPath
} from "./path";

const LAYOUT_START = "%% whiteboard-layout";
const LAYOUT_END = "%%";
const LAYOUT_BLOCK_RE = /%%\s*whiteboard-layout\s*([\s\S]*?)%%/m;

interface MarkdownCardLink {
  path: string;
  id?: string;
  alias?: string;
}

interface MarkdownConnection {
  fromPath: string;
  toPath: string;
  label?: string;
}

export type WhiteboardLinkResolver = (target: string, sourcePath: string, folderPath: string) => string;

export interface ParseWhiteboardOptions {
  resolveLinkTarget?: WhiteboardLinkResolver;
}

interface LayoutPayload {
  version?: number;
  cards?: LayoutCardState[];
  edges?: LayoutEdgeState[];
  viewport?: ViewportState;
}

type LayoutCardState = Partial<WhiteboardCard> & { id: string };
type LayoutEdgeState = Partial<WhiteboardEdge> & {
  from: string;
  to: string;
  directed?: boolean;
  fromArrow?: boolean;
  toArrow?: boolean;
};

export function createEmptyWhiteboardContent(filePath: string, settings: WhiteboardPluginSettings): string {
  const folderPath = parentPath(filePath);
  const title = whiteboardTitleFromPath(filePath);
  const model: WhiteboardModel = {
    version: 2,
    filePath,
    folderPath,
    title,
    cards: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    settings: defaultBoardSettings(settings)
  };
  return serializeWhiteboard("", model);
}

export function parseWhiteboard(
  content: string,
  filePath: string,
  globalSettings: WhiteboardPluginSettings,
  options: ParseWhiteboardOptions = {}
): WhiteboardModel {
  const folderPath = parentPath(filePath);
  const split = splitFrontmatter(content);
  const bodyWithoutLayout = removeLayoutBlock(split.body);
  const layout = parseLayout(split.body);
  const settings = boardSettingsFromFrontmatter(split.frontmatter, globalSettings);
  const title = firstHeading(bodyWithoutLayout) ?? whiteboardTitleFromPath(filePath);
  const resolveLinkTarget = options.resolveLinkTarget ?? defaultLinkResolver;

  const markdownCards = parseCardsSection(bodyWithoutLayout, filePath, folderPath, resolveLinkTarget);
  const layoutCards = Array.isArray(layout.cards) ? layout.cards.filter(isLayoutCard) : [];
  const cards = reconcileCards(markdownCards, layoutCards, settings);

  const markdownConnections = parseConnectionsSection(bodyWithoutLayout, filePath, folderPath, resolveLinkTarget);
  const layoutEdges = Array.isArray(layout.edges) ? layout.edges.filter(isLayoutEdge) : [];
  const edges = reconcileEdges(markdownConnections, layoutEdges, cards, settings);

  return {
    version: 2,
    filePath,
    folderPath,
    title,
    cards,
    edges,
    viewport: normalizeViewport(layout.viewport),
    settings
  };
}

export function serializeWhiteboard(existingContent: string, model: WhiteboardModel): string {
  const split = splitFrontmatter(existingContent);
  const originalBody = removeLayoutBlock(split.body).trimEnd();
  let body = originalBody.length > 0 ? originalBody : `# ${model.title}`;

  if (!firstHeading(body)) {
    body = `# ${model.title}\n\n${body}`;
  }

  body = replaceSection(body, "Cards", serializeCardsSection(model));
  body = replaceSection(body, "Connections", serializeConnectionsSection(model));
  body = `${body.trimEnd()}\n\n${serializeLayoutBlock(model)}\n`;

  const frontmatter = stringifyYaml(boardSettingsToFrontmatter(model.settings)).trimEnd();
  return `---\n${frontmatter}\n---\n${body}`;
}

export function syncModelLinksFromWhiteboardMarkdown(
  existingContent: string,
  model: WhiteboardModel,
  options: ParseWhiteboardOptions = {}
): boolean {
  const split = splitFrontmatter(existingContent);
  const bodyWithoutLayout = removeLayoutBlock(split.body);
  const resolveLinkTarget = options.resolveLinkTarget ?? defaultLinkResolver;
  const markdownCards = parseCardsSection(bodyWithoutLayout, model.filePath, model.folderPath, resolveLinkTarget);
  if (markdownCards === null) {
    return false;
  }

  const before = modelLinkFingerprint(model);
  model.cards = reconcileCards(markdownCards, model.cards, model.settings);
  const cardIds = new Set(model.cards.map((card) => card.id));
  model.edges = model.edges.filter((edge) => cardIds.has(edge.from) && cardIds.has(edge.to));

  const markdownConnections = parseConnectionsSection(bodyWithoutLayout, model.filePath, model.folderPath, resolveLinkTarget);
  if (markdownConnections !== null) {
    model.edges = reconcileEdges(markdownConnections, model.edges, model.cards, model.settings);
  }
  return before !== modelLinkFingerprint(model);
}

export function defaultBoardSettings(settings: WhiteboardPluginSettings): BoardSettings {
  return {
    gridSize: settings.gridSize,
    gridMajorEvery: settings.gridMajorEvery,
    gridMinorLineWidth: settings.gridMinorLineWidth,
    gridMajorLineWidth: settings.gridMajorLineWidth,
    gridStyle: settings.gridStyle,
    gridMinorMinZoom: settings.gridMinorMinZoom,
    canvasColor: settings.canvasColor,
    gridColor: settings.gridColor,
    gridSnap: settings.snapToGrid,
    gridShow: settings.showGrid,
    defaultCardWidth: settings.defaultCardWidth,
    defaultCardHeight: settings.defaultCardHeight,
    defaultCardColor: settings.defaultCardColor,
    defaultCardFillColor: settings.defaultCardFillColor,
    defaultCardStrokeWidth: settings.defaultCardStrokeWidth,
    defaultCardStrokeColor: settings.defaultCardStrokeColor,
    defaultCardStrokeStyle: settings.defaultCardStrokeStyle,
    defaultEdgeColor: settings.defaultEdgeColor,
    defaultEdgeStrokeWidth: settings.defaultEdgeStrokeWidth,
    defaultEdgeStrokeStyle: settings.defaultEdgeStrokeStyle,
    defaultEdgeLabelSize: settings.defaultEdgeLabelSize,
    defaultEdgeFromArrowhead: settings.defaultEdgeFromArrowhead,
    defaultEdgeToArrowhead: settings.defaultEdgeToArrowhead,
    autoInclude: settings.autoIncludeFolderNotes,
    mentionEdges: settings.mentionEdgesEnabled,
    mentionEdgeColor: settings.defaultNoteLinkColor,
    mentionEdgeStrokeWidth: settings.defaultNoteLinkStrokeWidth,
    mentionEdgeStrokeStyle: settings.defaultNoteLinkStrokeStyle
  };
}

function boardSettingsFromFrontmatter(frontmatter: Record<string, unknown>, globalSettings: WhiteboardPluginSettings): BoardSettings {
  const defaults = defaultBoardSettings(globalSettings);
  const grid = objectValue(frontmatter.grid);
  const defaultCard = objectValue(frontmatter.default_card);
  const defaultEdge = objectValue(frontmatter.default_edge);
  const mentionEdgeStyle = objectValue(frontmatter.mention_edge_style);

  return {
    gridSize: clampNumber(numberValue(grid.size, defaults.gridSize), 4, 256),
    gridMajorEvery: clampNumber(numberValue(grid.major_every, defaults.gridMajorEvery), 2, 20),
    gridMinorLineWidth: clampNumber(numberValue(grid.line_width, defaults.gridMinorLineWidth), 0.5, 4),
    gridMajorLineWidth: clampNumber(numberValue(grid.major_line_width, defaults.gridMajorLineWidth), 0.5, 6),
    gridStyle: gridStyleValue(grid.style, defaults.gridStyle),
    gridMinorMinZoom: clampNumber(numberValue(grid.hide_small_below_zoom, defaults.gridMinorMinZoom), 0, 2),
    canvasColor: cssColorValue(grid.canvas_color, defaults.canvasColor),
    gridColor: cssColorValue(grid.color, defaults.gridColor) || "#808080",
    gridSnap: booleanValue(grid.snap, defaults.gridSnap),
    gridShow: booleanValue(grid.show, defaults.gridShow),
    defaultCardWidth: numberValue(defaultCard.width, defaults.defaultCardWidth),
    defaultCardHeight: numberValue(defaultCard.height, defaults.defaultCardHeight),
    defaultCardColor: cardColorValue(defaultCard.color, defaults.defaultCardColor),
    defaultCardFillColor: cssColorValue(defaultCard.fill_color ?? defaultCard.fillColor, defaults.defaultCardFillColor),
    defaultCardStrokeWidth: clampNumber(numberValue(defaultCard.stroke_width ?? defaultCard.strokeWidth, defaults.defaultCardStrokeWidth), 0, 8),
    defaultCardStrokeColor: cssColorValue(defaultCard.stroke_color ?? defaultCard.strokeColor, defaults.defaultCardStrokeColor),
    defaultCardStrokeStyle: strokeStyleValue(defaultCard.stroke_style ?? defaultCard.strokeStyle, defaults.defaultCardStrokeStyle),
    defaultEdgeColor: cssColorValue(defaultEdge.color, defaults.defaultEdgeColor),
    defaultEdgeStrokeWidth: clampNumber(numberValue(defaultEdge.stroke_width ?? defaultEdge.strokeWidth, defaults.defaultEdgeStrokeWidth), 0, 8),
    defaultEdgeStrokeStyle: strokeStyleValue(defaultEdge.stroke_style ?? defaultEdge.strokeStyle, defaults.defaultEdgeStrokeStyle),
    defaultEdgeLabelSize: edgeLabelSizeValue(defaultEdge.label_size ?? defaultEdge.labelSize) ?? defaults.defaultEdgeLabelSize,
    defaultEdgeFromArrowhead: edgeArrowheadValue(defaultEdge.from_arrowhead ?? defaultEdge.fromArrowhead) ?? defaults.defaultEdgeFromArrowhead,
    defaultEdgeToArrowhead: edgeArrowheadValue(defaultEdge.to_arrowhead ?? defaultEdge.toArrowhead) ?? defaults.defaultEdgeToArrowhead,
    autoInclude: autoIncludeValue(frontmatter.auto_include, defaults.autoInclude),
    mentionEdges: booleanValue(frontmatter.mention_edges, defaults.mentionEdges),
    mentionEdgeColor: cssColorValue(mentionEdgeStyle.color, defaults.mentionEdgeColor),
    mentionEdgeStrokeWidth: clampNumber(numberValue(mentionEdgeStyle.stroke_width, defaults.mentionEdgeStrokeWidth), 0.5, 8),
    mentionEdgeStrokeStyle: strokeStyleValue(mentionEdgeStyle.stroke_style, defaults.mentionEdgeStrokeStyle)
  };
}

function boardSettingsToFrontmatter(settings: BoardSettings): Record<string, unknown> {
  return {
    whiteboard: true,
    whiteboard_version: 2,
    grid: {
      size: settings.gridSize,
      major_every: settings.gridMajorEvery,
      line_width: settings.gridMinorLineWidth,
      major_line_width: settings.gridMajorLineWidth,
      style: settings.gridStyle === "lines" ? "grid" : "dot",
      hide_small_below_zoom: settings.gridMinorMinZoom,
      canvas_color: settings.canvasColor,
      color: settings.gridColor,
      snap: settings.gridSnap,
      show: settings.gridShow
    },
    default_card: {
      width: settings.defaultCardWidth,
      height: settings.defaultCardHeight,
      color: settings.defaultCardColor,
      fill_color: settings.defaultCardFillColor || "default",
      stroke_width: settings.defaultCardStrokeWidth,
      stroke_color: settings.defaultCardStrokeColor || "default",
      stroke_style: settings.defaultCardStrokeStyle
    },
    default_edge: {
      color: settings.defaultEdgeColor || "default",
      stroke_width: settings.defaultEdgeStrokeWidth,
      stroke_style: settings.defaultEdgeStrokeStyle,
      label_size: settings.defaultEdgeLabelSize,
      from_arrowhead: settings.defaultEdgeFromArrowhead,
      to_arrowhead: settings.defaultEdgeToArrowhead
    },
    auto_include: settings.autoInclude,
    mention_edges: settings.mentionEdges,
    mention_edge_style: {
      color: settings.mentionEdgeColor || "default",
      stroke_width: settings.mentionEdgeStrokeWidth,
      stroke_style: settings.mentionEdgeStrokeStyle
    }
  };
}

function parseLayout(body: string): LayoutPayload {
  const match = LAYOUT_BLOCK_RE.exec(body);
  if (!match) {
    return {};
  }

  try {
    const parsed = JSON.parse(match[1]) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function removeLayoutBlock(body: string): string {
  return body.replace(LAYOUT_BLOCK_RE, "").trimEnd();
}

function parseCardsSection(
  body: string,
  sourcePath: string,
  folderPath: string,
  resolveLinkTarget: WhiteboardLinkResolver
): MarkdownCardLink[] | null {
  const section = extractSection(body, "Cards");
  if (section === null) {
    return null;
  }

  const links: MarkdownCardLink[] = [];
  const linkRe = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  const blockIdRe = /\^(wb-card-[A-Za-z0-9_-]+)/;
  for (const line of section.split("\n")) {
    const cardId = blockIdRe.exec(line)?.[1];
    linkRe.lastIndex = 0;
    let match = linkRe.exec(line);
    while (match) {
      links.push({
        path: resolveLinkTarget(match[1], sourcePath, folderPath),
        id: cardId,
        alias: match[2]
      });
      match = linkRe.exec(line);
    }
  }
  return links;
}

function parseConnectionsSection(
  body: string,
  sourcePath: string,
  folderPath: string,
  resolveLinkTarget: WhiteboardLinkResolver
): MarkdownConnection[] | null {
  const section = extractSection(body, "Connections");
  if (section === null) {
    return null;
  }

  const connections: MarkdownConnection[] = [];
  const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;

  for (const line of section.split("\n")) {
    const matches = Array.from(line.matchAll(linkRe));
    if (matches.length < 2) {
      continue;
    }
    const labelMatch = /\]\]:\s*(.*?)\s*\[\[/.exec(line);
    connections.push({
      fromPath: resolveLinkTarget(matches[0][1], sourcePath, folderPath),
      toPath: resolveLinkTarget(matches[1][1], sourcePath, folderPath),
      label: normalizeLabel(labelMatch?.[1])
    });
  }
  return connections;
}

function defaultLinkResolver(target: string, _sourcePath: string, folderPath: string): string {
  return resolveWikiTarget(target, folderPath);
}

function reconcileCards(markdownCards: MarkdownCardLink[] | null, layoutCards: LayoutCardState[], settings: BoardSettings): WhiteboardCard[] {
  const reservedIds = new Set<string>();
  const emittedIds = new Set<string>();
  const byId = new Map<string, LayoutCardState>();
  const legacyByPath = new Map<string, LayoutCardState>();
  for (const card of layoutCards) {
    reservedIds.add(card.id);
    byId.set(card.id, card);
    if (card.path) {
      legacyByPath.set(card.path, card);
    }
  }

  const sourceCards: MarkdownCardLink[] =
    markdownCards ?? layoutCards.map((card) => ({ id: card.id, path: card.path ?? "", alias: card.title }));
  const cards: WhiteboardCard[] = [];

  for (const [index, link] of sourceCards.entries()) {
    if (!link.path) {
      continue;
    }
    const existing = (link.id ? byId.get(link.id) : undefined) ?? legacyByPath.get(link.path);
    let id = link.id ?? existing?.id;
    if (!id || emittedIds.has(id)) {
      id = makeCardId(link.path, new Set([...reservedIds, ...emittedIds]));
    }
    emittedIds.add(id);

    const position = defaultCardPosition(index, settings);
    cards.push({
      ...existing,
      id,
      type: link.path.endsWith(".whiteboard.md") ? "whiteboard" : "note",
      path: link.path,
      title: link.alias,
      x: numberValue(existing?.x, position.x),
      y: numberValue(existing?.y, position.y),
      z: numberValue(existing?.z, index + 1)
    });
  }

  return cards;
}

function reconcileEdges(
  markdownConnections: MarkdownConnection[] | null,
  layoutEdges: LayoutEdgeState[],
  cards: WhiteboardCard[],
  settings: BoardSettings
): WhiteboardEdge[] {
  const cardsByPath = new Map<string, WhiteboardCard>();
  for (const card of cards) {
    if (card.path) {
      cardsByPath.set(card.path, card);
    }
  }

  const existingIds = new Set<string>();
  const edgeByPair = new Map<string, WhiteboardEdge>();
  for (const edge of layoutEdges) {
    const normalized = normalizeLayoutEdge(edge, existingIds);
    edgeByPair.set(edgePair(normalized.from, normalized.to), normalized);
  }

  if (markdownConnections === null) {
    return layoutEdges
      .filter((edge) => cards.some((card) => card.id === edge.from) && cards.some((card) => card.id === edge.to))
      .map((edge) => normalizeLayoutEdge(edge));
  }

  const edges: WhiteboardEdge[] = [];
  for (const connection of markdownConnections) {
    const from = cardsByPath.get(connection.fromPath);
    const to = cardsByPath.get(connection.toPath);
    if (!from || !to) {
      continue;
    }
    const existing = edgeByPair.get(edgePair(from.id, to.id));
    edges.push({
      ...(existing ?? {
        id: makeEdgeId(from.id, to.id, existingIds),
        from: from.id,
        to: to.id,
        fromArrowhead: settings.defaultEdgeFromArrowhead,
        toArrowhead: settings.defaultEdgeToArrowhead,
        color: settings.defaultEdgeColor || undefined,
        strokeWidth: settings.defaultEdgeStrokeWidth,
        style: settings.defaultEdgeStrokeStyle,
        labelSize: settings.defaultEdgeLabelSize,
        graphMode: "whiteboard-only" as const
      }),
      label: connection.label
    });
  }
  return edges;
}

function serializeCardsSection(model: WhiteboardModel): string {
  const lines = model.cards
    .filter((card) => card.path)
    .sort((a, b) => a.z - b.z)
    .map((card) => {
      const alias = card.title ?? (card.type === "whiteboard" ? basename(card.path ?? "") : undefined);
      return `- ${wikiLinkForPath(card.path ?? "", model.folderPath, alias)} ^${card.id}`;
    });
  return lines.length > 0 ? lines.join("\n") : "";
}

function serializeConnectionsSection(model: WhiteboardModel): string {
  const cardsById = new Map(model.cards.map((card) => [card.id, card]));
  const lines = model.edges.flatMap((edge) => {
    const from = cardsById.get(edge.from);
    const to = cardsById.get(edge.to);
    if (!from?.path || !to?.path) {
      return [];
    }
    const label = edge.label?.trim() || "label";
    return `- ${wikiLinkForPath(from.path, model.folderPath)}: ${label} ${wikiLinkForPath(to.path, model.folderPath)} ^${edge.id}`;
  });
  return lines.length > 0 ? lines.join("\n") : "";
}

function serializeLayoutBlock(model: WhiteboardModel): string {
  const layout = {
    version: 2,
    cards: model.cards.map((card) => ({
      id: card.id,
      x: card.x,
      y: card.y,
      width: card.width,
      height: card.height,
      color: card.color,
      fillColor: card.fillColor,
      strokeWidth: card.strokeWidth,
      strokeColor: card.strokeColor,
      strokeStyle: card.strokeStyle,
      mode: card.mode,
      z: card.z,
      collapsed: card.collapsed,
      showTitle: card.showTitle
    })),
    edges: model.edges,
    viewport: model.viewport
  };
  return `${LAYOUT_START}\n${JSON.stringify(layout, null, 2)}\n${LAYOUT_END}`;
}

function replaceSection(body: string, heading: string, replacement: string): string {
  const lines = body.split("\n");
  const headingLine = `## ${heading}`;
  const start = lines.findIndex((line) => line.trim() === headingLine);
  const sectionLines = replacement.length > 0 ? [headingLine, "", ...replacement.split("\n")] : [headingLine, ""];

  if (start === -1) {
    const separator = body.trimEnd().length > 0 ? "\n\n" : "";
    return `${body.trimEnd()}${separator}${sectionLines.join("\n")}`;
  }

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }

  const nextLines = [...lines.slice(0, start), ...sectionLines, ...lines.slice(end)];
  return nextLines.join("\n").replace(/\n{4,}/g, "\n\n\n");
}

function extractSection(body: string, heading: string): string | null {
  const lines = body.split("\n");
  const headingLine = `## ${heading}`;
  const start = lines.findIndex((line) => line.trim() === headingLine);
  if (start === -1) {
    return null;
  }

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }

  return lines.slice(start + 1, end).join("\n").trim();
}

function normalizeViewport(viewport: ViewportState | undefined): ViewportState {
  return {
    x: numberValue(viewport?.x, 0),
    y: numberValue(viewport?.y, 0),
    zoom: clamp(numberValue(viewport?.zoom, 1), 0.2, 3)
  };
}

function isLayoutCard(value: unknown): value is LayoutCardState {
  return !!value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string";
}

function isLayoutEdge(value: unknown): value is LayoutEdgeState {
  return !!value && typeof value === "object" && typeof (value as { from?: unknown }).from === "string" && typeof (value as { to?: unknown }).to === "string";
}

function normalizeLayoutEdge(edge: LayoutEdgeState, existingIds?: Set<string>): WhiteboardEdge {
  const id = edge.id || makeEdgeId(edge.from, edge.to, existingIds ?? new Set<string>());
  existingIds?.add(id);

  const explicitFromArrowhead = edgeArrowheadValue(edge.fromArrowhead);
  const explicitToArrowhead = edgeArrowheadValue(edge.toArrowhead);
  const hasEndpointArrowheadState = explicitFromArrowhead !== undefined || explicitToArrowhead !== undefined;
  const hasEndpointArrowState = typeof edge.fromArrow === "boolean" || typeof edge.toArrow === "boolean";
  const legacyDirected = edge.directed !== false;
  const fromArrowhead =
    explicitFromArrowhead ??
    (hasEndpointArrowheadState
      ? "none"
      : typeof edge.fromArrow === "boolean"
        ? booleanArrowhead(edge.fromArrow)
        : "none");
  const toArrowhead =
    explicitToArrowhead ??
    (hasEndpointArrowheadState
      ? "none"
      : typeof edge.toArrow === "boolean"
        ? booleanArrowhead(edge.toArrow)
        : hasEndpointArrowState
          ? "none"
          : booleanArrowhead(legacyDirected));
  return {
    id,
    from: edge.from,
    to: edge.to,
    fromSide: connectionSideValue(edge.fromSide),
    toSide: connectionSideValue(edge.toSide),
    label: typeof edge.label === "string" ? edge.label : undefined,
    fromArrowhead,
    toArrowhead,
    style: edge.style === "dashed" || edge.style === "dotted" || edge.style === "solid" ? edge.style : undefined,
    color: typeof edge.color === "string" ? edge.color : undefined,
    strokeWidth: optionalNumberValue(edge.strokeWidth),
    labelSize: edgeLabelSizeValue(edge.labelSize),
    graphMode: edge.graphMode ?? "whiteboard-only"
  };
}

function edgeArrowheadValue(value: unknown): EdgeArrowhead | undefined {
  return value === "none" || value === "arrow" || value === "triangle" || value === "triangle-outline" ? value : undefined;
}

function booleanArrowhead(enabled: boolean): EdgeArrowhead {
  return enabled ? "arrow" : "none";
}

function edgeLabelSizeValue(value: unknown): EdgeLabelSize | undefined {
  return value === "small" || value === "medium" || value === "large" || value === "xlarge" ? value : undefined;
}

function connectionSideValue(value: unknown): WhiteboardEdge["fromSide"] {
  return value === "top" || value === "right" || value === "bottom" || value === "left" || value === "auto" ? value : undefined;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberValue(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalNumberValue(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function cssColorValue(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed === "default" ? "" : trimmed;
}

function gridStyleValue(value: unknown, fallback: GridStyle): GridStyle {
  if (value === "grid" || value === "lines") {
    return "lines";
  }
  if (value === "dot" || value === "dots") {
    return "dots";
  }
  return fallback;
}

function strokeStyleValue(value: unknown, fallback: StrokeStyle): StrokeStyle {
  return value === "solid" || value === "dashed" || value === "dotted" ? value : fallback;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cardColorValue(value: unknown, fallback: CardColor): CardColor {
  if (
    value === "default" ||
    value === "yellow" ||
    value === "green" ||
    value === "blue" ||
    value === "red" ||
    value === "purple" ||
    value === "gray"
  ) {
    return value;
  }
  return fallback;
}

function autoIncludeValue(value: unknown, fallback: AutoIncludeMode): AutoIncludeMode {
  return value === "current-folder" || value === "recursive" || value === "off" ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function edgePair(from: string, to: string): string {
  return `${from}->${to}`;
}

function normalizeLabel(label: string | undefined): string | undefined {
  const normalized = label?.trim();
  if (!normalized || normalized === "label") {
    return undefined;
  }
  return normalized;
}

function modelLinkFingerprint(model: WhiteboardModel): string {
  return JSON.stringify({
    cards: model.cards.map((card) => ({
      id: card.id,
      path: card.path,
      title: card.title,
      type: card.type
    })),
    edges: model.edges.map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      label: edge.label
    }))
  });
}
