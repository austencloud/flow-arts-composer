/**
 * Layout B's path row: a path's steps as square cells in as few lines as it
 * takes to keep them readable. A longer path wraps to a second line rather than
 * shrinking its cells below the floor.
 *
 * The floor comes down for a path longer than a usual one. At 72px a 24- or
 * 32-step path wrapped into so many lines that the two rows took the whole
 * window: the result shrank to a thumbnail, and at 1366x768 it vanished with
 * its buttons cut in half. Its cells now keep about the same total area as a
 * usual path's, never under 44px (the layout law's tap size on a computer),
 * so the rows still fit beside the result.
 */

export const FUSE_ROW_MIN_CELL = 72;
export const FUSE_ROW_LONG_MIN_CELL = 44;
export const FUSE_ROW_MAX_CELL = 110;
/** In the column beside the result a step may grow further. A row under the
 * result takes its height from the result, so its cells stop at 110; a column
 * row's height is the column's own, and on a big screen (2560x1440) cells
 * stopped at 110 left an empty band between the two paths. */
export const FUSE_ROW_COLUMN_MAX_CELL = 160;

/** The smallest a cell may be in a path of this many steps, Start included. */
export function fuseRowMinCell(steps: number): number {
  const cells = Math.max(1, Math.floor(steps));
  if (cells <= FUSE_ROW_SIDE_CELLS) return FUSE_ROW_MIN_CELL;
  return Math.max(
    FUSE_ROW_LONG_MIN_CELL,
    Math.floor(FUSE_ROW_MIN_CELL * Math.sqrt(FUSE_ROW_SIDE_CELLS / cells))
  );
}

export interface FuseRowGrid {
  columns: number;
  lines: number;
  cell: number;
  /** Height of the cells' block, gaps included. */
  height: number;
}

export function resolveFuseRowGrid({
  width,
  steps,
  gap,
  maxHeight,
  minCell = fuseRowMinCell(steps),
  maxCell = FUSE_ROW_MAX_CELL,
}: {
  width: number;
  steps: number;
  gap: number;
  /** The tallest the row may be before another line would look better. */
  maxHeight: number;
  minCell?: number;
  maxCell?: number;
}): FuseRowGrid {
  const count = Math.max(1, Math.floor(steps));
  const room = Math.max(0, width);
  const candidates: FuseRowGrid[] = [];

  for (let lines = 1; lines <= count; lines++) {
    const columns = Math.ceil(count / lines);
    const fitted = Math.floor((room - (columns - 1) * gap) / columns);
    // This many lines only counts when the cells fit across at the floor.
    if (fitted < minCell) continue;
    const budgeted = Math.floor((maxHeight - (lines - 1) * gap) / lines);
    const cell = Math.max(minCell, Math.min(maxCell, fitted, budgeted));
    candidates.push({
      columns,
      lines,
      cell,
      height: lines * cell + (lines - 1) * gap,
    });
  }

  if (candidates.length === 0) {
    // No room even at the floor: as many columns as the floor allows.
    const columns = Math.max(
      1,
      Math.min(count, Math.floor((room + gap) / (minCell + gap)))
    );
    const lines = Math.ceil(count / columns);
    return {
      columns,
      lines,
      cell: minCell,
      height: lines * minCell + (lines - 1) * gap,
    };
  }

  // The biggest cells; the shortest block on a tie.
  return candidates.reduce((best, c) =>
    c.cell > best.cell || (c.cell === best.cell && c.height < best.height)
      ? c
      : best
  );
}

/** The row's name column and the gap between its columns, in px. */
export const FUSE_ROW_IDENTITY_W = 118;
export const FUSE_ROW_COLUMN_GAP = 14;
/** A usual path (Start and eight steps): the count the side-by-side layout has
 * to seat on one line. A longer path wraps to a second line instead. */
export const FUSE_ROW_SIDE_CELLS = 9;

/**
 * Whether a row's actions go under its steps. They sit beside the steps only
 * when name + a usual path's steps at the floor size + the actions fit on one
 * line; otherwise they take their own line and the steps get the row's whole
 * width.
 */
export function fuseRowStacksActions({
  width,
  steps,
  gap,
  actionsWidth,
}: {
  width: number;
  steps: number;
  gap: number;
  actionsWidth: number;
}): boolean {
  if (width <= 0) return false;
  const cells = Math.max(1, Math.min(Math.floor(steps), FUSE_ROW_SIDE_CELLS));
  const need = cells * FUSE_ROW_MIN_CELL + (cells - 1) * gap;
  const room =
    width - FUSE_ROW_IDENTITY_W - 2 * FUSE_ROW_COLUMN_GAP - actionsWidth;
  return room < need;
}
