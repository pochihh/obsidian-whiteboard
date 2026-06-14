import type { BoardSettings, ViewportState, WhiteboardCard } from "../../types";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export function snap(value: number, gridSize: number): number {
  if (gridSize <= 1) {
    return Math.round(value);
  }
  return Math.round(value / gridSize) * gridSize;
}

export function snapPoint(point: Point, settings: BoardSettings, force = false): Point {
  if (!settings.gridSnap && !force) {
    return point;
  }
  return {
    x: snap(point.x, settings.gridSize),
    y: snap(point.y, settings.gridSize)
  };
}

export function snapSize(size: Size, settings: BoardSettings): Size {
  if (!settings.gridSnap) {
    return size;
  }
  return {
    width: Math.max(settings.gridSize * 8, snap(size.width, settings.gridSize)),
    height: Math.max(settings.gridSize * 5, snap(size.height, settings.gridSize))
  };
}

export function defaultCardPosition(index: number, settings: BoardSettings): Point {
  const columns = 3;
  const gap = settings.gridSize * 2;
  const width = settings.defaultCardWidth;
  const height = settings.defaultCardHeight;
  const column = index % columns;
  const row = Math.floor(index / columns);
  return snapPoint(
    {
      x: column * (width + gap),
      y: row * (height + gap)
    },
    settings,
    true
  );
}

export function findOpenPosition(cards: WhiteboardCard[], settings: BoardSettings, viewport?: ViewportState): Point {
  const width = settings.defaultCardWidth;
  const height = settings.defaultCardHeight;
  const gap = settings.gridSize * 2;

  let start: Point;
  if (cards.length === 0) {
    start = viewport
      ? {
          x: (-viewport.x + 80) / viewport.zoom,
          y: (-viewport.y + 80) / viewport.zoom
        }
      : { x: 0, y: 0 };
  } else {
    const box = boardBounds(cards, settings);
    start = {
      x: box.maxX + gap,
      y: box.minY
    };
  }

  start = snapPoint(start, settings, true);

  const maxColumns = 4;
  for (let row = 0; row < 100; row += 1) {
    for (let column = 0; column < maxColumns; column += 1) {
      const candidate = {
        x: start.x + column * (width + gap),
        y: start.y + row * (height + gap)
      };
      if (!overlapsAny(candidate, { width, height }, cards, settings, gap / 2)) {
        return candidate;
      }
    }
  }

  return {
    x: start.x,
    y: start.y + (height + gap) * cards.length
  };
}

export function cardSize(card: WhiteboardCard, settings: BoardSettings, fallback?: Partial<Size>): Size {
  return {
    width: card.width ?? fallback?.width ?? settings.defaultCardWidth,
    height: card.height ?? fallback?.height ?? settings.defaultCardHeight
  };
}

export function boardBounds(cards: WhiteboardCard[], settings: BoardSettings): { minX: number; minY: number; maxX: number; maxY: number } {
  if (cards.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const card of cards) {
    const size = cardSize(card, settings);
    minX = Math.min(minX, card.x);
    minY = Math.min(minY, card.y);
    maxX = Math.max(maxX, card.x + size.width);
    maxY = Math.max(maxY, card.y + size.height);
  }

  return { minX, minY, maxX, maxY };
}

function overlapsAny(point: Point, size: Size, cards: WhiteboardCard[], settings: BoardSettings, padding: number): boolean {
  const left = point.x - padding;
  const top = point.y - padding;
  const right = point.x + size.width + padding;
  const bottom = point.y + size.height + padding;

  return cards.some((card) => {
    const existing = cardSize(card, settings);
    return !(
      right <= card.x ||
      left >= card.x + existing.width ||
      bottom <= card.y ||
      top >= card.y + existing.height
    );
  });
}
