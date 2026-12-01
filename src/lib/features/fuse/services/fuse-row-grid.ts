/**
 * Layout B's path row: a path's steps as square cells in as few lines as it
 * takes to keep them readable. A longer path wraps to a second line rather than
 * shrinking its cells below the floor.
 */

export const FUSE_ROW_MIN_CELL = 72;
export const FUSE_ROW_MAX_CELL = 110;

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
  minCell = FUSE_ROW_MIN_CELL,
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
