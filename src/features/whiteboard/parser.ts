import { stringifyYaml } from "obsidian";
import type {
  AutoIncludeMode,
  BoardSettings,
  CardColor,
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
  pathToWikiTarget,
  resolveWikiTarget,
  whiteboardTitleFromPath,
  wikiLinkForPath
} from "./path";

const LAYOUT_START = "%% whiteboard-layout";
const LAYOUT_END = "%%";
const LAYOUT_BLOCK_RE = /%%\s*whiteboard-layout\s*([\s\S]*?)%%/m;

interface MarkdownCardLink {
  path: string;
  alias?: string;
}

interface MarkdownConnection {
  fromPath: string;
  toPath: string;
  label?: string;
}

interface LayoutPayload {
  version?: number;
  cards?: WhiteboardCard[];
  edges?: WhiteboardEdge[];
  viewport?: ViewportState;
}

export function createEmptyWhiteboardContent(filePath: string, settings: WhiteboardPluginSettings): string {
  const folderPath = parentPath(filePath);
  const title = whiteboardTitleFromPath(filePath);
  const model: WhiteboardModel = {
    version: 1,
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

export function parseWhiteboard(content: string, filePath: string, globalSettings: WhiteboardPluginSettings): WhiteboardModel {
  const folderPath = parentPath(filePath);
  const split = splitFrontmatter(content);
  const bodyWithoutLayout = removeLayoutBlock(split.body);
  const layout = parseLayout(split.body);
  const settings = boardSettingsFromFrontmatter(split.frontmatter, globalSettings);
  const title = firstHeading(bodyWithoutLayout) ?? whiteboardTitleFromPath(filePath);

  const markdownCards = parseCardsSection(bodyWithoutLayout, folderPath);
  const layoutCards = Array.isArray(layout.cards) ? layout.cards.filter(isLayoutCard) : [];
  const cards = reconcileCards(markdownCards, layoutCards, settings);

  const markdownConnections = parseConnectionsSection(bodyWithoutLayout, folderPath);
  const layoutEdges = Array.isArray(layout.edges) ? layout.edges.filter(isLayoutEdge) : [];
  const edges = reconcileEdges(markdownConnections, layoutEdges, cards);

  return {
    version: 1,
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

export function defaultBoardSettings(settings: WhiteboardPluginSettings): BoardSettings {
  return {
    gridSize: settings.gridSize,
    gridSnap: settings.snapToGrid,
    gridShow: settings.showGrid,
    defaultCardWidth: settings.defaultCardWidth,
    defaultCardHeight: settings.defaultCardHeight,
    defaultCardColor: settings.defaultCardColor,
    autoInclude: settings.autoIncludeFolderNotes,
    mentionEdges: settings.mentionEdgesEnabled
  };
}

function boardSettingsFromFrontmatter(frontmatter: Record<string, unknown>, globalSettings: WhiteboardPluginSettings): BoardSettings {
  const defaults = defaultBoardSettings(globalSettings);
  const grid = objectValue(frontmatter.grid);
  const defaultCard = objectValue(frontmatter.default_card);

  return {
    gridSize: numberValue(grid.size, defaults.gridSize),
    gridSnap: booleanValue(grid.snap, defaults.gridSnap),
    gridShow: booleanValue(grid.show, defaults.gridShow),
    defaultCardWidth: numberValue(defaultCard.width, defaults.defaultCardWidth),
    defaultCardHeight: numberValue(defaultCard.height, defaults.defaultCardHeight),
    defaultCardColor: cardColorValue(defaultCard.color, defaults.defaultCardColor),
    autoInclude: autoIncludeValue(frontmatter.auto_include, defaults.autoInclude),
    mentionEdges: booleanValue(frontmatter.mention_edges, defaults.mentionEdges)
  };
}

function boardSettingsToFrontmatter(settings: BoardSettings): Record<string, unknown> {
  return {
    whiteboard: true,
    whiteboard_version: 1,
    grid: {
      size: settings.gridSize,
      snap: settings.gridSnap,
      show: settings.gridShow
    },
    default_card: {
      width: settings.defaultCardWidth,
      height: settings.defaultCardHeight,
      color: settings.defaultCardColor
    },
    auto_include: settings.autoInclude,
    mention_edges: settings.mentionEdges
  };
}

function parseLayout(body: string): LayoutPayload {
  const match = LAYOUT_BLOCK_RE.exec(body);
  if (!match) {
    return {};
  }

  try {
    const parsed = JSON.parse(match[1]) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as LayoutPayload) : {};
  } catch {
    return {};
  }
}

function removeLayoutBlock(body: string): string {
  return body.replace(LAYOUT_BLOCK_RE, "").trimEnd();
}

function parseCardsSection(body: string, folderPath: string): MarkdownCardLink[] {
  const section = extractSection(body, "Cards");
  if (!section) {
    return [];
  }

  const links: MarkdownCardLink[] = [];
  const linkRe = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  for (const line of section.split("\n")) {
    let match = linkRe.exec(line);
    while (match) {
      links.push({
        path: resolveWikiTarget(match[1], folderPath),
        alias: match[2]
      });
      match = linkRe.exec(line);
    }
  }
  return links;
}

function parseConnectionsSection(body: string, folderPath: string): MarkdownConnection[] {
  const section = extractSection(body, "Connections");
  if (!section) {
    return [];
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
      fromPath: resolveWikiTarget(matches[0][1], folderPath),
      toPath: resolveWikiTarget(matches[1][1], folderPath),
      label: normalizeLabel(labelMatch?.[1])
    });
  }
  return connections;
}

function reconcileCards(markdownCards: MarkdownCardLink[], layoutCards: WhiteboardCard[], settings: BoardSettings): WhiteboardCard[] {
  const existingIds = new Set<string>();
  const byPath = new Map<string, WhiteboardCard>();
  for (const card of layoutCards) {
    if (!card.path) {
      continue;
    }
    const id = card.id || makeCardId(card.path, existingIds);
    existingIds.add(id);
    byPath.set(card.path, {
      ...card,
      id,
      type: card.type ?? (card.path.endsWith(".whiteboard.md") ? "whiteboard" : "note")
    });
  }

  const sourceCards = markdownCards.length > 0 ? markdownCards : layoutCards.map((card) => ({ path: card.path ?? "", alias: card.title }));
  const cards: WhiteboardCard[] = [];

  for (const [index, link] of sourceCards.entries()) {
    if (!link.path) {
      continue;
    }
    const existing = byPath.get(link.path);
    if (existing) {
      cards.push(existing);
      continue;
    }

    const position = defaultCardPosition(index, settings);
    cards.push({
      id: makeCardId(link.path, existingIds),
      type: link.path.endsWith(".whiteboard.md") ? "whiteboard" : "note",
      path: link.path,
      title: link.alias,
      x: position.x,
      y: position.y,
      z: index + 1
    });
  }

  return cards;
}

function reconcileEdges(markdownConnections: MarkdownConnection[], layoutEdges: WhiteboardEdge[], cards: WhiteboardCard[]): WhiteboardEdge[] {
  const cardsByPath = new Map<string, WhiteboardCard>();
  for (const card of cards) {
    if (card.path) {
      cardsByPath.set(card.path, card);
    }
  }

  const existingIds = new Set<string>();
  const edgeByPair = new Map<string, WhiteboardEdge>();
  for (const edge of layoutEdges) {
    const id = edge.id || makeEdgeId(edge.from, edge.to, existingIds);
    existingIds.add(id);
    edgeByPair.set(edgePair(edge.from, edge.to), {
      ...edge,
      id,
      directed: edge.directed !== false,
      graphMode: edge.graphMode ?? "whiteboard-only"
    });
  }

  if (markdownConnections.length === 0) {
    return layoutEdges
      .filter((edge) => cards.some((card) => card.id === edge.from) && cards.some((card) => card.id === edge.to))
      .map((edge) => ({
        ...edge,
        directed: edge.directed !== false,
        graphMode: edge.graphMode ?? "whiteboard-only"
      }));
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
        directed: true,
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
      const alias = card.type === "whiteboard" ? basename(card.path ?? "") : undefined;
      return `- ${wikiLinkForPath(card.path ?? "", model.folderPath, alias)}`;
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
    const label = edge.label?.trim() || "relates to";
    return `- ${wikiLinkForPath(from.path, model.folderPath)}: ${label} ${wikiLinkForPath(to.path, model.folderPath)}`;
  });
  return lines.length > 0 ? lines.join("\n") : "";
}

function serializeLayoutBlock(model: WhiteboardModel): string {
  const layout = {
    version: 1,
    cards: model.cards.map((card) => ({
      id: card.id,
      type: card.type,
      path: card.path,
      title: card.title,
      x: card.x,
      y: card.y,
      width: card.width,
      height: card.height,
      color: card.color,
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

function isLayoutCard(value: WhiteboardCard): value is WhiteboardCard {
  return !!value && typeof value === "object" && typeof value.id === "string";
}

function isLayoutEdge(value: WhiteboardEdge): value is WhiteboardEdge {
  return !!value && typeof value === "object" && typeof value.from === "string" && typeof value.to === "string";
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberValue(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function cardColorValue(value: unknown, fallback: CardColor): CardColor {
  if (
    value === "default" ||
    value === "yellow" ||
    value === "green" ||
    value === "blue" ||
    value === "red" ||
    value === "purple"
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
  if (!normalized || normalized === "relates to") {
    return undefined;
  }
  return normalized;
}
