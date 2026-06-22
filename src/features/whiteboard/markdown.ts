import { parseYaml } from "obsidian";
import type { CardColor, NoteCardDefaults, NoteDocument, StrokeStyle } from "../../types";

export interface FrontmatterSplit {
  frontmatter: Record<string, unknown>;
  frontmatterText: string;
  body: string;
  bodyStart: number;
}

export function splitFrontmatter(content: string): FrontmatterSplit {
  if (!content.startsWith("---\n")) {
    return {
      frontmatter: {},
      frontmatterText: "",
      body: content,
      bodyStart: 0
    };
  }

  const end = content.indexOf("\n---", 4);
  if (end === -1) {
    return {
      frontmatter: {},
      frontmatterText: "",
      body: content,
      bodyStart: 0
    };
  }

  const delimiterEnd = content.indexOf("\n", end + 4);
  const bodyStart = delimiterEnd === -1 ? content.length : delimiterEnd + 1;
  const frontmatterText = content.slice(4, end);
  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed: unknown = parseYaml(frontmatterText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  } catch {
    frontmatter = {};
  }

  return {
    frontmatter,
    frontmatterText,
    body: content.slice(bodyStart),
    bodyStart
  };
}

export function firstHeading(body: string): string | null {
  const lines = body.split("\n");
  for (const line of lines) {
    const match = /^#\s+(.+?)\s*$/.exec(line);
    if (match) {
      return match[1];
    }
  }
  return null;
}

export function replaceFirstHeading(content: string, title: string): string {
  const split = splitFrontmatter(content);
  const lines = split.body.split("\n");
  const headingIndex = lines.findIndex((line) => /^#\s+.+?\s*$/.test(line));
  if (headingIndex === -1) {
    const body = split.body.trimStart();
    return `${content.slice(0, split.bodyStart)}# ${title}${body ? `\n\n${body}` : "\n"}`;
  }

  lines[headingIndex] = `# ${title}`;
  return `${content.slice(0, split.bodyStart)}${lines.join("\n")}`;
}

export function parseNoteDocument(path: string, content: string): NoteDocument {
  const split = splitFrontmatter(content);

  return {
    path,
    content,
    preContent: content.slice(0, split.bodyStart),
    body: content.slice(split.bodyStart),
    defaults: parseNoteDefaults(split.frontmatter)
  };
}

export function serializeNoteDocument(note: NoteDocument): string {
  return `${note.preContent}${note.body}`;
}

export function parseNoteDefaults(frontmatter: Record<string, unknown>): NoteCardDefaults {
  const raw = frontmatter.whiteboard_card;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const defaults = raw as Record<string, unknown>;
  const color = toCardColor(defaults.color);
  return {
    width: toPositiveNumber(defaults.width),
    height: toPositiveNumber(defaults.height),
    color,
    fillColor: color ? undefined : toCssColor(defaults.color),
    strokeWidth: toNonNegativeNumber(defaults.strokeWidth ?? defaults.stroke_width),
    strokeColor: toCssColor(defaults.strokeColor ?? defaults.stroke_color),
    strokeStyle: toStrokeStyle(defaults.strokeStyle ?? defaults.stroke_style)
  };
}

function toPositiveNumber(value: unknown): number | undefined {
  const numberValue = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : undefined;
}

function toCardColor(value: unknown): CardColor | undefined {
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
  return undefined;
}

function toNonNegativeNumber(value: unknown): number | undefined {
  const numberValue = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(numberValue) && numberValue >= 0 ? numberValue : undefined;
}

function toCssColor(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function toStrokeStyle(value: unknown): StrokeStyle | undefined {
  if (value === "solid" || value === "dashed" || value === "dotted") {
    return value;
  }
  return undefined;
}
