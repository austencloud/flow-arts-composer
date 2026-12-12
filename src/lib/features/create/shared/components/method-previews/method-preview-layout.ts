/**
 * Box shapes for Create method previews. The front door's container tiers
 * size each box (spec: Placement), and a scene reads its box and composes
 * for one of three shapes. Thresholds are tuned on the bench
 * (/test/create-method-previews).
 */
import { waveBandAt } from "#lib/shared/create/utils/grid-calculations.js";

export type MethodPreviewShape = "strip" | "roomy" | "square";

/** A box narrower than this (width over height) composes as a square. */
export const SQUARE_MAX_ASPECT = 1.6;

/** A strip at least this tall has room for the roomier composition. */
export const ROOMY_MIN_HEIGHT = 72;

export function classifyPreviewShape(
  width: number,
  height: number
): MethodPreviewShape {
  if (!(width > 0) || !(height > 0)) return "strip";
  if (width / height < SQUARE_MAX_ASPECT) return "square";
  return height >= ROOMY_MIN_HEIGHT ? "roomy" : "strip";
}

/** A card box the board measured, CSS px. */
export interface MeasuredBox {
  width: number;
  height: number;
}

/** How far a still may be scaled to fit a card's box. */
export const STILL_SCALE_RANGE = Object.freeze({ min: 0.85, max: 1.15 });
/** The most of a box's width or height a fitted still may leave empty. */
export const STILL_MAX_SLACK = 0.08;

/** A reference box fitted into a card's box: the scale and the empty share. */
export function fitStill(
  still: { width: number; height: number },
  box: MeasuredBox
): { scale: number; slack: number } {
  const scale = Math.min(box.width / still.width, box.height / still.height);
  const slack = Math.max(
    1 - (still.width * scale) / box.width,
    1 - (still.height * scale) / box.height
  );
  return { scale, slack };
}

/** Whether a still may be shown in a box: the same shape, closely fitted. */
export function stillFitsBox(
  still: { width: number; height: number },
  box: MeasuredBox
): boolean {
  if (
    classifyPreviewShape(box.width, box.height) !==
    classifyPreviewShape(still.width, still.height)
  ) {
    return false;
  }
  const { scale, slack } = fitStill(still, box);
  return (
    scale >= STILL_SCALE_RANGE.min &&
    scale <= STILL_SCALE_RANGE.max &&
    slack <= STILL_MAX_SLACK
  );
}

/**
 * Fit a row of square cells into a strip: cells as tall as the strip, as
 * many as fit up to `max`. When fewer than `min` fit at full height, the
 * cells shrink so `min` still fit. For a sized box `count` never drops below
 * `min`, so a box too narrow for `min` cells and their gaps returns
 * `{ count: min, size: 0 }`.
 */
export function rowOfCells(
  width: number,
  height: number,
  gap: number,
  min: number,
  max: number
): { count: number; size: number } {
  if (!(width > 0) || !(height > 0)) return { count: 0, size: 0 };
  let size = Math.floor(height);
  let count = Math.min(max, Math.floor((width + gap) / (size + gap)));
  if (count < min) {
    count = min;
    size = Math.floor((width - gap * (min - 1)) / min);
  }
  return { count, size: Math.max(0, size) };
}

/** The largest square cell that fits `columns` by `rows` cells and their gaps. */
export function gridCellSize(
  width: number,
  height: number,
  columns: number,
  rows: number,
  gap: number
): number {
  if (!(width > 0) || !(height > 0) || columns < 1 || rows < 1) return 0;
  const byWidth = (width - gap * (columns - 1)) / columns;
  const byHeight = (height - gap * (rows - 1)) / rows;
  return Math.max(0, Math.floor(Math.min(byWidth, byHeight)));
}

/**
 * The wave band of a slot laid out row by row in `columns` columns. The
 * front starts at slot 0, as it does in the step grid.
 */
export function slotWaveBand(slot: number, columns: number): number {
  const width = Math.max(1, Math.floor(columns));
  return waveBandAt(Math.floor(slot / width), slot % width);
}
