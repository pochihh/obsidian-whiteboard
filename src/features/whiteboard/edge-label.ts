import type { EdgeLabelSize } from "../../types";
import type { Size } from "./layout";

export const EDGE_LABEL_FONT_SIZE_BY_SIZE: Record<EdgeLabelSize, number> = {
  small: 13,
  medium: 16,
  large: 20,
  xlarge: 24
};

export const DEFAULT_EDGE_LABEL_SIZE: EdgeLabelSize = "medium";
export const EDGE_LABEL_LINE_HEIGHT = 1.1;
export const EDGE_LABEL_MAX_WIDTH = 160;
export const EDGE_LABEL_PADDING_X = 8;
export const EDGE_LABEL_PADDING_Y = 3;
export const EDGE_LABEL_MIN_CONTENT_WIDTH = 28;
export const EDGE_LABEL_MIN_WIDTH = EDGE_LABEL_MIN_CONTENT_WIDTH + EDGE_LABEL_PADDING_X * 2;
export const EDGE_LABEL_MIN_HEIGHT = 18;
export const EDGE_LABEL_MASK_RADIUS = 4;

export function edgeLabelLayout(label: string, labelSize: EdgeLabelSize): Size {
  const text = normalizeEdgeLabelText(label);
  const fontSize = edgeLabelFontSize(labelSize);
  if (!text) {
    return { width: EDGE_LABEL_MIN_WIDTH, height: EDGE_LABEL_MIN_HEIGHT };
  }

  const lines = edgeLabelLines(text, labelSize);
  const longestLine = Math.max(...lines.map((line) => edgeLabelTextWidth(line, fontSize)));
  const measuredWidth = longestLine + edgeLabelWidthBuffer(fontSize) + EDGE_LABEL_PADDING_X * 2;
  return {
    width: Math.min(EDGE_LABEL_MAX_WIDTH, Math.max(EDGE_LABEL_MIN_WIDTH, measuredWidth)),
    height: Math.max(EDGE_LABEL_MIN_HEIGHT, lines.length * fontSize * EDGE_LABEL_LINE_HEIGHT + EDGE_LABEL_PADDING_Y * 2)
  };
}

export function edgeLabelDisplayText(label: string, labelSize: EdgeLabelSize): string {
  return edgeLabelLines(label, labelSize).join("\n");
}

export function edgeLabelLines(label: string, labelSize: EdgeLabelSize): string[] {
  const text = normalizeEdgeLabelText(label);
  if (!text) {
    return [];
  }
  const fontSize = edgeLabelFontSize(labelSize);
  return wrapEdgeLabelText(text, EDGE_LABEL_MAX_WIDTH - EDGE_LABEL_PADDING_X * 2 - edgeLabelWidthBuffer(fontSize), fontSize);
}

export function edgeLabelFontSize(labelSize: EdgeLabelSize): number {
  return EDGE_LABEL_FONT_SIZE_BY_SIZE[labelSize];
}

function normalizeEdgeLabelText(label: string): string {
  return label.trim().replace(/\s+/g, " ");
}

function wrapEdgeLabelText(text: string, maxContentWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  let currentLine = "";
  for (const word of text.split(" ")) {
    const nextLine = currentLine ? `${currentLine} ${word}` : word;
    if (edgeLabelTextWidth(nextLine, fontSize) <= maxContentWidth) {
      currentLine = nextLine;
      continue;
    }
    if (currentLine) {
      lines.push(currentLine);
    }
    if (edgeLabelTextWidth(word, fontSize) <= maxContentWidth) {
      currentLine = word;
    } else {
      const split = splitEdgeLabelWord(word, maxContentWidth, fontSize);
      lines.push(...split.slice(0, -1));
      currentLine = split[split.length - 1] ?? "";
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines.length > 0 ? lines : [text];
}

function splitEdgeLabelWord(word: string, maxContentWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  let currentLine = "";
  for (const char of Array.from(word)) {
    const nextLine = `${currentLine}${char}`;
    if (currentLine && edgeLabelTextWidth(nextLine, fontSize) > maxContentWidth) {
      lines.push(currentLine);
      currentLine = char;
    } else {
      currentLine = nextLine;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

function edgeLabelTextWidth(text: string, fontSize: number): number {
  return Array.from(text).reduce((width, char) => width + edgeLabelCharWidth(char, fontSize), 0);
}

function edgeLabelWidthBuffer(fontSize: number): number {
  return Math.max(4, fontSize * 0.38);
}

function edgeLabelCharWidth(char: string, fontSize: number): number {
  if (/\s/.test(char)) {
    return fontSize * 0.32;
  }
  if (/[\u3400-\u9fff]/.test(char)) {
    return fontSize;
  }
  if (/[MW]/.test(char)) {
    return fontSize * 0.88;
  }
  if (/[A-Z]/.test(char)) {
    return fontSize * 0.72;
  }
  if (/[0-9]/.test(char)) {
    return fontSize * 0.62;
  }
  if (/[mw]/.test(char)) {
    return fontSize * 0.78;
  }
  if (/[.,:;|!'"`]/.test(char)) {
    return fontSize * 0.33;
  }
  return fontSize * 0.56;
}
