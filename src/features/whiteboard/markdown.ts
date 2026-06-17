import { parseYaml } from "obsidian";
import type { CardColor, NoteCardDefaults, NoteDocument } from "../../types";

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
  return {
    width: toPositiveNumber(defaults.width),
    height: toPositiveNumber(defaults.height),
    color: toCardColor(defaults.color)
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
    value === "purple"
  ) {
    return value;
  }
  return undefined;
}
