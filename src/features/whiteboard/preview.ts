import { TFile, type App } from "obsidian";
import type { CardColor, WhiteboardCard, WhiteboardPluginSettings } from "../../types";
import { parseWhiteboard } from "./parser";
import { basename, getFile, isWhiteboardPath, resolveWikiTargetWithApp, whiteboardTitleFromPath } from "./path";

export interface WhiteboardPreviewItem {
  id: string;
  type: "note" | "whiteboard";
  label: string;
  color?: CardColor;
  fillColor?: string;
}

export interface WhiteboardPreview {
  path: string;
  title: string;
  noteCount: number;
  whiteboardCount: number;
  items: WhiteboardPreviewItem[];
  state: "loading" | "ready" | "missing" | "empty";
}

export const WHITEBOARD_PREVIEW_ITEM_LIMIT = 15;

export async function loadWhiteboardPreview(
  app: App,
  path: string,
  settings: WhiteboardPluginSettings,
  itemLimit = WHITEBOARD_PREVIEW_ITEM_LIMIT
): Promise<WhiteboardPreview> {
  const file = getFile(app, path);
  if (!file) {
    return missingPreview(path);
  }

  const content = await app.vault.cachedRead(file);
  const model = parseWhiteboard(content, file.path, settings, {
    resolveLinkTarget: (target, sourcePath, folderPath) => resolveWikiTargetWithApp(app, target, sourcePath, folderPath)
  });
  const sortedCards = [...model.cards].sort((a, b) => a.z - b.z);
  const noteCount = sortedCards.filter((card) => card.type === "note").length;
  const whiteboardCount = sortedCards.filter((card) => card.type === "whiteboard").length;
  const items = sortedCards.slice(0, itemLimit).map((card) => previewItemForCard(app, card));

  return {
    path: file.path,
    title: model.title || whiteboardTitleFromPath(file.path),
    noteCount,
    whiteboardCount,
    items,
    state: sortedCards.length > 0 ? "ready" : "empty"
  };
}

function missingPreview(path: string): WhiteboardPreview {
  return {
    path,
    title: whiteboardTitleFromPath(path),
    noteCount: 0,
    whiteboardCount: 0,
    items: [],
    state: "missing"
  };
}

function previewItemForCard(app: App, card: WhiteboardCard): WhiteboardPreviewItem {
  return {
    id: card.id,
    type: card.type === "whiteboard" ? "whiteboard" : "note",
    label: previewLabelForCard(app, card),
    color: card.color,
    fillColor: card.fillColor
  };
}

function previewLabelForCard(app: App, card: WhiteboardCard): string {
  const explicitTitle = card.title?.trim();
  if (explicitTitle) {
    return explicitTitle;
  }

  if (!card.path) {
    return card.type === "whiteboard" ? "Whiteboard" : "Card";
  }

  const file = getFile(app, card.path);
  if (file instanceof TFile) {
    const heading = app.metadataCache.getFileCache(file)?.headings?.find((candidate) => candidate.level === 1)?.heading.trim();
    if (heading) {
      return heading;
    }
  }

  return isWhiteboardPath(card.path) ? whiteboardTitleFromPath(card.path) : basename(card.path);
}
