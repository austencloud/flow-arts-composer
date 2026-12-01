/**
 * Lays out the page of marked steps: every tile at once, as large as the room
 * allows, in rows that come out even. Where the tiles travel there from the
 * list, rows that let them keep clear of each other come first.
 */

import { calculateFitSize } from "./option-grid-fit-calculator";

export interface TileBox {
  left: number;
  top: number;
  size: number;
}

export interface MarkedPageFit {
  size: number;
  columns: number;
  width: number;
  height: number;
}

/** Below this a tile reads better larger than neatly placed. */
const EASY_TILE = 72;
/** A last row one tile short is worth it only for tiles a third larger. */
const UNEVEN_WORTH = 0.75;
/** Between arrangements that fit equally well, the one nearest Construct's. */
const USUAL_COLUMNS = 4;
/** Tiles may end this much smaller so that none has to cross another. */
const CALM_WORTH = 0.78;
/** A last row shorter than this leaves a step alone under a long row. */
const MOST_SHORT = 3;
/** A difference in crossing, in tiles, that the eye would not catch. */
const CALM_STEP = 0.1;
const MIN_TILE = 24;

export function fitMarkedPage(room: {
  count: number;
  width: number;
  height: number;
  gap: number;
  maxSize: number;
  /** Where each tile comes from, if it is in sight now. */
  from?: readonly (TileBox | undefined)[];
  /** The list starts its rows at the right, as in Arabic. */
  fromRight?: boolean;
}): MarkedPageFit {
  const { count, gap, from = [], fromRight = false } = room;
  const fits: (MarkedPageFit & { short: number; worth: number })[] = [];
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const short = rows * columns - count;
    const { pictographSize: size } = calculateFitSize({
      itemCount: count,
      columnCount: columns,
      availableWidth: room.width,
      availableHeight: room.height,
      gridGap: gap,
      maxSize: room.maxSize,
      minSize: MIN_TILE,
    });
    fits.push({
      size,
      columns,
      width: columns * size + (columns - 1) * gap,
      height: rows * size + (rows - 1) * gap,
      short,
      worth: short && size > EASY_TILE ? size * UNEVEN_WORTH : size,
    });
  }
  const unusual = (fit: MarkedPageFit) => Math.abs(fit.columns - USUAL_COLUMNS);
  fits.sort((a, b) => b.worth - a.worth || unusual(a) - unusual(b));

  const largest = fits.find((fit) => fit.short <= 1);
  if (!largest) return { size: 0, columns: 1, width: 0, height: 0 };
  const smallest = Math.max(
    largest.size * CALM_WORTH,
    Math.min(largest.size, EASY_TILE)
  );
  let best: MarkedPageFit = largest;
  let least = crossing(from, best, gap, fromRight);
  for (const fit of fits) {
    if (fit.size < smallest || fit.short > MOST_SHORT) continue;
    const crossed = crossing(from, fit, gap, fromRight);
    if (crossed >= least - CALM_STEP) continue;
    best = fit;
    least = crossed;
  }
  const { size, columns, width, height } = best;
  return { size, columns, width, height };
}

/** How much the tiles lie over each other on their way, counted in tiles. */
function crossing(
  from: readonly (TileBox | undefined)[],
  fit: MarkedPageFit,
  gap: number,
  fromRight: boolean
): number {
  const to = markedPageBoxes(fit, {
    count: from.length,
    left: 0,
    top: 0,
    gap,
    fromRight,
  });
  let crossed = 0;
  for (const along of [0.25, 0.5, 0.75]) {
    const part = (a: number, b: number) => a + (b - a) * along;
    const tiles = from.flatMap((start, index) => {
      const end = to[index];
      return start && end
        ? [
            {
              left: part(start.left, end.left),
              top: part(start.top, end.top),
              size: part(start.size, end.size),
            },
          ]
        : [];
    });
    tiles.forEach((tile, index) => {
      for (const other of tiles.slice(index + 1)) {
        const wide =
          Math.min(tile.left + tile.size, other.left + other.size) -
          Math.max(tile.left, other.left);
        const high =
          Math.min(tile.top + tile.size, other.top + other.size) -
          Math.max(tile.top, other.top);
        if (wide > 0 && high > 0) crossed += (wide * high) / tile.size ** 2;
      }
    });
  }
  return crossed;
}

/** Where each tile stands, with a short last row in the middle. */
export function markedPageBoxes(
  fit: MarkedPageFit,
  place: {
    count: number;
    left: number;
    top: number;
    gap: number;
    fromRight?: boolean;
  }
): TileBox[] {
  const pitch = fit.size + place.gap;
  return Array.from({ length: place.count }, (_, index) => {
    const row = Math.floor(index / fit.columns);
    const inRow = Math.min(fit.columns, place.count - row * fit.columns);
    const inset = ((fit.columns - inRow) * pitch) / 2;
    const along = index % fit.columns;
    const column = place.fromRight ? inRow - 1 - along : along;
    return {
      left: place.left + inset + column * pitch,
      top: place.top + row * pitch,
      size: fit.size,
    };
  });
}
