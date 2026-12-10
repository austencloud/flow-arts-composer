/**
 * Fuse on a short, wide window: the result takes the left column at the full
 * height that is left and the two path rows stack in a column beside it, in
 * place of the result being squeezed into a strip above two wide rows.
 *
 * The choice is arithmetic on measured sizes, the way the row's own actions
 * switch is: how big the result would be in each arrangement, from the room the
 * workspace has, the header's height, what the stage spends on its own heading
 * and controls, and what the two rows need in this language. It is not a
 * breakpoint.
 */
import {
  FUSE_ROW_COLUMN_GAP,
  FUSE_ROW_COLUMN_MAX_CELL,
  FUSE_ROW_IDENTITY_W,
  FUSE_ROW_MIN_CELL,
  FUSE_ROW_SIDE_CELLS,
  fuseRowStacksActions,
  resolveFuseRowGrid,
} from "./fuse-row-grid";

/** A row's own padding above and below, its name line and the gaps between its
 * name, steps and actions, in px (FuseSourceCard). */
export const FUSE_ROW_PAD = 12;
export const FUSE_ROW_NAME_H = 20;
export const FUSE_ROW_INNER_GAP = 6;
/** The actions in one line, or Regenerate over Edit path and More in two. */
export const FUSE_ROW_ACTIONS_ONE = 48;
export const FUSE_ROW_ACTIONS_TWO = 102;

/** The right column is never wider than this; the rest goes to the result. */
export const FUSE_SIDE_COLUMN_MAX = 560;
/** A result under this is no reason to move the paths aside. */
export const FUSE_SIDE_MIN_FRAME = 240;
/** Beside when it makes the result at least this much bigger, in px... */
export const FUSE_SIDE_GAIN = 60;
/** ...and by at least this share. Once beside, it stays while beside is not
 * the smaller of the two. There is no size at which a stacked result counts as
 * big enough: on a 1920x1080 window a cap of 400px kept a 467px result in a
 * 1800px-wide stage when beside made it 768px (layout law, Hero first). */
export const FUSE_SIDE_GAIN_SHARE = 1.25;
const FUSE_SIDE_STEP = 8;
/** The stage's controls fall to two lines under this inner width until the
 * stage has measured the buttons in the language on screen. */
export const FUSE_STAGE_NARROW = 620;
const CONTROLS_GAP = 10;

export interface FuseStageChrome {
  /** The stage's padding and border, both sides, in px. */
  x: number;
  /** Everything in the stage's height but the frame track and the control
   * row: padding, heading and the gaps between them. */
  base: number;
  /** The control row's height as it stands. */
  controls: number;
  /** The frame track's width as it stands. */
  wrapWidth: number;
  /** The width under which the control row takes two lines: all four buttons
   * at their own natural widths in a line. */
  singleNeed: number;
  /** The narrowest the stage's frame track can be before a button's label is
   * cut, with the controls in two lines. */
  twoNeed: number;
}

/** Shown before the stage has been measured, so the first layout is already
 * the right one. */
export const FUSE_STAGE_CHROME_FALLBACK: FuseStageChrome = {
  x: 34,
  base: 116,
  controls: 54,
  wrapWidth: 0,
  singleNeed: FUSE_STAGE_NARROW,
  twoNeed: 0,
};

/** The control row's height in a stage whose frame track is `wrapWidth` wide. */
export function fuseStageControlsHeight(
  chrome: FuseStageChrome,
  wrapWidth: number
): number {
  const measuredTwo =
    chrome.wrapWidth > 0 && chrome.wrapWidth < chrome.singleNeed;
  const one = measuredTwo
    ? (chrome.controls - CONTROLS_GAP) / 2
    : chrome.controls;
  return wrapWidth < chrome.singleNeed ? 2 * one + CONTROLS_GAP : one;
}

/** The room a column row's name, gaps, actions and padding take; its steps get
 * the rest of the height it is given. */
export function fuseColumnRowChrome(width: number, flowWidth: number): number {
  const actions =
    flowWidth > 0 && width >= flowWidth
      ? FUSE_ROW_ACTIONS_ONE
      : FUSE_ROW_ACTIONS_TWO;
  return FUSE_ROW_PAD + FUSE_ROW_NAME_H + 2 * FUSE_ROW_INNER_GAP + actions;
}

interface RowNeeds {
  /** Steps in the path, Start included. */
  steps: number;
  gap: number;
  actionsWidth: number;
  flowWidth: number;
}

type StackedRowNeeds = RowNeeds & { width: number; budget: number };

/** A stacked row with its name in a column at the left and its actions on
 * their own line under the steps. */
function actionsUnderRowHeight({
  width,
  budget,
  steps,
  gap,
  flowWidth,
}: StackedRowNeeds): number {
  const room = width - FUSE_ROW_IDENTITY_W - FUSE_ROW_COLUMN_GAP;
  const grid = resolveFuseRowGrid({
    width: room,
    steps,
    gap,
    maxHeight: budget,
  });
  const actions =
    flowWidth > 0 && room >= flowWidth
      ? FUSE_ROW_ACTIONS_ONE
      : FUSE_ROW_ACTIONS_TWO;
  return FUSE_ROW_PAD + grid.height + FUSE_ROW_INNER_GAP + actions;
}

/** A row with its name and its actions on one line, and the steps under them
 * across the row's whole width. */
function headedRowHeight({
  width,
  budget,
  steps,
  gap,
}: StackedRowNeeds): number {
  const grid = resolveFuseRowGrid({ width, steps, gap, maxHeight: budget });
  return (
    FUSE_ROW_PAD + FUSE_ROW_ACTIONS_ONE + FUSE_ROW_INNER_GAP + grid.height
  );
}

/**
 * An upright tablet: the actions are already on their own line, so the name
 * moves up beside them and the steps get the row's whole width. In the width
 * left beside the name a usual path wrapped to two lines; across the whole row
 * it fits one, and the height that frees goes to the result (the layout law's
 * hero first). Only when the name and the actions share a line in this
 * language, and only when the row comes out shorter: on a wider row the whole
 * width would just grow the cells.
 */
export function fuseRowHeadsActions(needs: StackedRowNeeds): boolean {
  const { width, steps, gap, actionsWidth, flowWidth } = needs;
  if (width <= 0 || flowWidth <= 0) return false;
  if (!fuseRowStacksActions({ width, steps, gap, actionsWidth })) return false;
  if (FUSE_ROW_IDENTITY_W + FUSE_ROW_COLUMN_GAP + flowWidth > width) {
    return false;
  }
  return headedRowHeight(needs) < actionsUnderRowHeight(needs);
}

/** The height of a path's row in today's stacked layout. */
export function fuseStackedRowHeight(needs: StackedRowNeeds): number {
  const { width, budget, steps, gap, actionsWidth } = needs;
  const identity = FUSE_ROW_IDENTITY_W + FUSE_ROW_COLUMN_GAP;
  if (fuseRowStacksActions({ width, steps, gap, actionsWidth })) {
    return fuseRowHeadsActions(needs)
      ? headedRowHeight(needs)
      : actionsUnderRowHeight(needs);
  }
  const room = width - identity - FUSE_ROW_COLUMN_GAP - actionsWidth;
  const grid = resolveFuseRowGrid({
    width: room,
    steps,
    gap,
    maxHeight: budget,
  });
  return FUSE_ROW_PAD + Math.max(grid.height, FUSE_ROW_ACTIONS_TWO);
}

/** The height of a path's row in the right column, and whether it fits the
 * `half` it is given. */
export function fuseColumnRowHeight({
  width,
  half,
  steps,
  gap,
  flowWidth,
}: Pick<RowNeeds, "steps" | "gap" | "flowWidth"> & {
  width: number;
  half: number;
}): { height: number; fits: boolean } {
  const fixed = fuseColumnRowChrome(width, flowWidth);
  const grid = resolveFuseRowGrid({
    width,
    steps,
    gap,
    maxHeight: half - fixed,
    maxCell: FUSE_ROW_COLUMN_MAX_CELL,
  });
  const height = fixed + grid.height;
  return { height, fits: height <= half };
}

export interface FuseSideBySideInput {
  /** The workspace grid's content box, less the recipe column when it is open. */
  width: number;
  height: number;
  headerHeight: number;
  /** The gap between the workspace's rows and columns. */
  gap: number;
  chrome: FuseStageChrome;
  /** Each path's step count, Start included. */
  steps: [number, number];
  /** The tallest a stacked row's steps may be (FuseLayout's rowBudget). */
  rowBudget: number;
  /** The actions' natural width: two lines, and the same four controls in one. */
  actionsWidth: number;
  flowWidth: number;
  /** Beside now: it takes less to stay than to arrive. */
  current: boolean;
  /** Customize is docked in the result's stage, beside the result. */
  customizeDocked?: boolean;
  stepGap?: number;
}

export interface FuseSideBySide {
  sideBySide: boolean;
  /** The right column's width, 0 when the paths stay stacked. */
  columnWidth: number;
  /** The result's square, in each arrangement, in px. */
  frameBeside: number;
  frameStacked: number;
}

const NO_SIDE: FuseSideBySide = {
  sideBySide: false,
  columnWidth: 0,
  frameBeside: 0,
  frameStacked: 0,
};

export function resolveFuseSideBySide(
  input: FuseSideBySideInput
): FuseSideBySide {
  const {
    width,
    height,
    headerHeight,
    gap,
    chrome,
    steps,
    rowBudget,
    actionsWidth,
    flowWidth,
    current,
  } = input;
  const stepGap = input.stepGap ?? 4;
  if (width <= 0 || height <= 0 || headerHeight <= 0) return NO_SIDE;

  const rowNeeds = (count: number): RowNeeds => ({
    steps: count,
    gap: stepGap,
    actionsWidth,
    flowWidth,
  });

  // Today: header, the result, then a row for each path, a gap between each.
  const stackedRows = steps.reduce(
    (sum, count) =>
      sum +
      fuseStackedRowHeight({
        ...rowNeeds(count),
        width,
        budget: rowBudget,
      }),
    0
  );
  const stackedWrap = width - chrome.x;
  const stackedStage = height - headerHeight - 3 * gap - stackedRows;
  const frameStacked = Math.max(
    0,
    Math.min(
      stackedWrap,
      stackedStage - chrome.base - fuseStageControlsHeight(chrome, stackedWrap)
    )
  );

  // Beside: the header, then the result and a column of two rows sharing the
  // rest of the height.
  const stage = height - headerHeight - gap;
  const half = (stage - gap) / 2;
  const cols = Math.ceil(FUSE_ROW_SIDE_CELLS / 2);
  // A usual path's cells at the usual floor: a long path's smaller floor is
  // no reason to make the column narrower than a usual path needs.
  const least = Math.max(
    actionsWidth,
    cols * FUSE_ROW_MIN_CELL + (cols - 1) * stepGap
  );
  // The result's stage keeps the room its buttons' labels need in this
  // language, or Save result would be cut.
  const most = Math.min(
    FUSE_SIDE_COLUMN_MAX,
    width - gap - chrome.x - Math.max(FUSE_SIDE_MIN_FRAME, chrome.twoNeed)
  );
  if (most < least) return { ...NO_SIDE, frameStacked };

  const frameAt = (column: number): number => {
    const wrap = width - column - gap - chrome.x;
    return Math.max(
      0,
      Math.min(
        wrap,
        stage - chrome.base - fuseStageControlsHeight(chrome, wrap)
      )
    );
  };
  const rowsFit = (column: number): boolean =>
    steps.every(
      (count) =>
        fuseColumnRowHeight({
          width: column,
          half,
          steps: count,
          gap: stepGap,
          flowWidth,
        }).fits
    );

  let column = -1;
  for (let w = Math.ceil(least); w <= most; w += FUSE_SIDE_STEP) {
    if (rowsFit(w)) {
      column = w;
      break;
    }
  }
  if (column < 0) return { ...NO_SIDE, frameStacked };

  // What the square cannot use goes to the column, for bigger cells, as long as
  // the result does not lose by it. Not while Customize is docked beside the
  // result: the dock needs that width, and giving it to the column left the
  // result a 240px square beside the dock at 1280x800 in English.
  let frameBeside = frameAt(column);
  const wrap = width - column - gap - chrome.x;
  const heightLimit =
    stage - chrome.base - fuseStageControlsHeight(chrome, wrap);
  const spare = Math.floor(wrap - heightLimit);
  if (spare > 0 && !input.customizeDocked) {
    const wider = Math.min(most, column + spare);
    const widerFrame = frameAt(wider);
    if (widerFrame >= frameBeside) {
      column = wider;
      frameBeside = widerFrame;
    }
  }

  // It takes less to stay beside than to arrive, so a resize near the line
  // does not flip the paths back and forth.
  const needed = current
    ? frameStacked
    : Math.max(
        frameStacked + FUSE_SIDE_GAIN,
        frameStacked * FUSE_SIDE_GAIN_SHARE
      );
  const sideBySide =
    frameBeside >= FUSE_SIDE_MIN_FRAME && frameBeside >= needed;

  return {
    sideBySide,
    columnWidth: sideBySide ? Math.round(column) : 0,
    frameBeside: Math.round(frameBeside),
    frameStacked: Math.round(frameStacked),
  };
}
