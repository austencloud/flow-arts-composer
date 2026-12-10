/**
 * Small decisions for the Hand Motions two-board step that a glance at the
 * screen would not catch going wrong: how big a press target is on a small
 * board, what a drag aims at, which board answers a tap on the waiting one,
 * and the count by Next.
 */

/** The grid's own press radius, in its 950-unit square. */
export const POINT_RADIUS = 75;
/** The smallest press target on a phone, in CSS pixels across. */
export const MIN_TARGET_PX = 44;
const GRID_UNITS = 950;
/** Below this a board is still laying out; its size says nothing yet. */
const SMALLEST_BOARD_PX = 128;

/**
 * The press radius, in grid units, that keeps a target at least 44px across
 * on a board `boardPx` wide. The drawing keeps POINT_RADIUS; only the hit
 * area grows (as the Hand Placements lesson sizes its board's targets).
 */
export function pairsHitRadius(boardPx: number): number {
  const board = Math.max(SMALLEST_BOARD_PX, boardPx || 0);
  return Math.max(POINT_RADIUS, (MIN_TARGET_PX * GRID_UNITS) / board / 2);
}

/**
 * What a drag on `hand` shows while it aims at `target`: an arrow to the
 * point, and the pick's ring there unless the hand would stay put (a static
 * move shows its halo instead). Nothing when it is not that hand's turn or
 * the drag aims at no point.
 */
export function dragAim<Hand, Point>(
  turn: Hand | null,
  hand: Hand,
  start: Point,
  target: Point | null
): { to: Point; ring: Point | null } | null {
  if (turn === null || turn !== hand || target === null) return null;
  return { to: target, ring: target === start ? null : target };
}

/** The board a tap on `tapped` points to: the one whose turn it is, if not this one. */
export function waitingBoardAnswer<Hand>(
  turn: Hand | null,
  tapped: Hand
): Hand | null {
  return turn !== null && turn !== tapped ? turn : null;
}

/**
 * The count by Next, numerals only: how many of the combinations are found,
 * counting only ids that are still combinations.
 */
export function pairsCount(
  found: Readonly<Record<string, unknown>>,
  ids: readonly string[]
): string {
  const done = ids.filter((id) => found[id] !== undefined).length;
  return `${done} / ${ids.length}`;
}
