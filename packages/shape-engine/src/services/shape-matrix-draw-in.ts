/**
 * The grid drawing itself: every header and tile draws with the engine's own
 * reveal (renderCell's twin), corner outward one diagonal at a time. The
 * reveal's last frame is the tile's picture, so the drawing hands over to the
 * still with nothing to swap.
 *
 * The first fill draws onto empty tiles. A Surprise roll redraws a full grid:
 * on its turn each tile's old line unwinds back along its length and the new
 * one draws on behind it, the way Fuse redraws a changed path.
 */
import { cubicIn, cubicInOut } from "svelte/easing";
import { DURATION, STAGGER, motionDuration } from "@austencloud/motion";
import type { MandalaGuideRevealFrame } from "#lib/shared/mandala/services/mandala-guide-image.js";
import type { MandalaPaths } from "#lib/shared/mandala/domain/mandala-types.js";

export const SHAPE_MATRIX_DRAW_IN = {
  /** One tile's stroke, start to finish. */
  tileMs: DURATION.scene,
  /** The wait between one diagonal and the next. */
  diagonalMs: STAGGER.relaxed,
  /** On a roll, the old line going back the way it came. */
  unwindMs: DURATION.normal,
} as const;

/**
 * When the tile at (row, column) starts drawing, with the header row and the
 * header column at index 0. The two headers beside the corner start at once.
 */
export function shapeMatrixDrawInDelay(row: number, column: number): number {
  return Math.max(0, row + column - 1) * SHAPE_MATRIX_DRAW_IN.diagonalMs;
}

/** A line a roll found on a tile, on its way out. */
export interface ShapeMatrixOldLine {
  /** How much of it there was: part of one if the roll caught it mid-draw. */
  from: number;
  /** When it starts back, in the fill's time. Below zero, it already has. */
  at: number;
}

/**
 * An old line as the roll that meets it finds it. A whole one waits for the
 * wave to reach its tile; a part-drawn one goes back at once rather than hold
 * still until then.
 */
export function shapeMatrixOldLine(
  from: number,
  delayMs: number
): ShapeMatrixOldLine {
  return { from, at: from < 1 ? 0 : delayMs };
}

/**
 * The same old line when another roll lands `elapsed` into the fill it was
 * going out in. It keeps the time it has served: a wait begun again with every
 * press would hold it up for as long as presses came faster than the wave.
 */
export function shapeMatrixOldLineCarried<T extends ShapeMatrixOldLine>(
  old: T,
  elapsed: number
): T {
  return { ...old, at: old.at - elapsed };
}

/** One tile's turn within a fill. */
export interface ShapeMatrixDrawTurn {
  delayMs: number;
  /** The time kept for an old line to go back; none on the first fill. */
  unwindMs: number;
  /** The line to unwind first; none on an empty tile. */
  old: ShapeMatrixOldLine | null;
}

/** What a tile shows at one moment of a fill. */
export type ShapeMatrixDrawPose =
  | { line: "old"; progress: number }
  | { line: "new"; progress: number }
  | { line: "none" };

/**
 * A tile's line `elapsed` milliseconds into its fill. The new line keeps the
 * wave's pace whatever the old one did, so a diagonal draws together. Between
 * the two a tile is empty: a stroke of no length would still leave its round
 * cap, a dot.
 */
export function shapeMatrixDrawPose(
  elapsed: number,
  { delayMs, unwindMs, old }: ShapeMatrixDrawTurn
): ShapeMatrixDrawPose {
  if (old) {
    const unwound = elapsed - old.at;
    if (unwound < unwindMs)
      return {
        line: "old",
        progress: old.from * (1 - cubicIn(Math.max(0, unwound) / unwindMs)),
      };
  }
  const drawn = elapsed - delayMs - unwindMs;
  if (drawn <= 0) return { line: "none" };
  return {
    line: "new",
    progress: cubicInOut(Math.min(1, drawn / SHAPE_MATRIX_DRAW_IN.tileMs)),
  };
}

/** When a fill has finished the tile whose turn this is. */
export function shapeMatrixDrawTurnEnd(
  turn: Pick<ShapeMatrixDrawTurn, "delayMs" | "unwindMs">
): number {
  return turn.delayMs + turn.unwindMs + SHAPE_MATRIX_DRAW_IN.tileMs;
}

/** When a roll has redrawn the crossing at (row, column) of its two axes. */
export function shapeMatrixRollDrawnAt(row: number, column: number): number {
  return shapeMatrixDrawTurnEnd({
    delayMs: shapeMatrixDrawInDelay(row + 1, column + 1),
    unwindMs: SHAPE_MATRIX_DRAW_IN.unwindMs,
  });
}

/** Whether a grid draws at all: never under reduced motion. */
export function shapeMatrixDraws(): boolean {
  return motionDuration(SHAPE_MATRIX_DRAW_IN.tileMs) > 0;
}

/**
 * The most one painted frame moves a fill along. A slow but steady page (ten
 * frames a second) still draws at its own pace; only a stall is not counted.
 */
export const MAX_DRAW_IN_FRAME_MS = 100;

/** One fill's shared clock, counted in frames that were painted. */
export interface ShapeMatrixDrawInTimeline {
  /** How far the fill has come, in milliseconds. */
  elapsed: () => number;
  /**
   * Calls `onFrame` with `elapsed` on each painted frame, until it returns
   * false. The returned stop ends it early.
   */
  subscribe: (onFrame: (elapsed: number) => boolean) => () => void;
}

/**
 * One fill's timeline, the first or a roll's. It starts at zero on the first
 * frame painted after a tile subscribes, and every tile shares it. It counts
 * painted time, not the wall clock: the first fill runs while the rest of the
 * page is still starting, and a block of that work (half a second and more on
 * a busy machine) would otherwise use up the drawing without a frame of it
 * showing. A hidden tab paints nothing, so a fill opened there waits to be
 * seen. A tile that mounts after the fill (scrolled into view on a tall grid,
 * or a new level's) finds the timeline already past it.
 */
export function createShapeMatrixDrawInTimeline(
  frames: {
    request: (step: (now: number) => void) => number;
    cancel: (id: number) => void;
  } = {
    request: (step) => requestAnimationFrame(step),
    cancel: (id) => cancelAnimationFrame(id),
  }
): ShapeMatrixDrawInTimeline {
  const drawing = new Set<(elapsed: number) => boolean>();
  let elapsed = 0;
  let lastFrame: number | null = null;
  let pending: number | null = null;

  function rest(): void {
    if (pending !== null) frames.cancel(pending);
    pending = null;
    lastFrame = null;
  }
  function step(now: number): void {
    pending = null;
    if (lastFrame !== null)
      elapsed += Math.min(MAX_DRAW_IN_FRAME_MS, Math.max(0, now - lastFrame));
    lastFrame = now;
    for (const onFrame of [...drawing])
      if (!onFrame(elapsed)) drawing.delete(onFrame);
    if (drawing.size > 0) {
      pending ??= frames.request(step);
      return;
    }
    // Every tile has finished: this fill is over for good.
    elapsed = Infinity;
    rest();
  }

  return {
    elapsed: () => elapsed,
    subscribe: (onFrame) => {
      drawing.add(onFrame);
      pending ??= frames.request(step);
      return () => {
        drawing.delete(onFrame);
        if (drawing.size === 0) rest();
      };
    },
  };
}

/** A fill that was over before it began: a grid opened on its pictures. */
export const SHAPE_MATRIX_DRAWN: ShapeMatrixDrawInTimeline = {
  elapsed: () => Infinity,
  subscribe: () => () => {},
};

/** What a ShapeMatrixMandalaArt needs to draw its picture on. */
export interface MandalaArtDrawIn {
  /**
   * The fill this is: 0 the first, then one more per roll. A change of it
   * redraws the art; a change of flower without one crossfades.
   */
  run: number;
  /**
   * The reveal twin of the still this art paints, at `sizePx`. With
   * `redraws` it draws only that hand's line and shows the other whole.
   */
  frame: (
    canvas: HTMLCanvasElement,
    sizePx: number,
    redraws?: "left" | "right"
  ) => MandalaGuideRevealFrame | null;
  /**
   * Whether the grid is on screen yet. Read reactively: the art waits, blank,
   * until it turns true, and only then joins the timeline.
   */
  shown: () => boolean;
  /** The fill this art belongs to, and its own turn within it. */
  timeline: ShapeMatrixDrawInTimeline;
  delayMs: number;
  unwindMs: number;
  /**
   * The one hand this fill redraws, its old line unwinding and the new one
   * drawing on, while the other hand's line stays whole from start to end:
   * a ratio edit to one axis. Absent, the whole picture redraws.
   */
  redraws?: "left" | "right";
}

/** One drawing of a whole grid: the first fill, then one per roll. */
export interface ShapeMatrixFill {
  run: number;
  timeline: ShapeMatrixDrawInTimeline;
  /** The one hand a fill that changed one axis redraws in each tile. */
  redraws?: "left" | "right";
}

/**
 * The turn of the header or tile at (row, column) in a fill, with the header
 * row and the header column at index 0: everything a MandalaArtDrawIn needs
 * but the reveal frame, which is the art's own. The Matrix grid and the Create
 * front door's Shape preview both draw their grids with it.
 */
export function shapeMatrixFillTurn(
  fill: ShapeMatrixFill,
  row: number,
  column: number,
  shown: () => boolean
): Omit<MandalaArtDrawIn, "frame"> {
  return {
    run: fill.run,
    timeline: fill.timeline,
    shown,
    delayMs: shapeMatrixDrawInDelay(row, column),
    unwindMs: fill.run > 0 ? SHAPE_MATRIX_DRAW_IN.unwindMs : 0,
    redraws: fill.redraws,
  };
}

/**
 * The paths a host's own tile painter paints from, with the tip its extent
 * fit uses: what the grid's draw-in reveals for a grid whose tiles are not
 * the flower data's.
 */
export interface ShapeMatrixDrawGeometry<TAxis> {
  header: (
    item: TAxis,
    hand: "left" | "right"
  ) => { paths: MandalaPaths; tipDx: number } | null;
  cell: (
    left: TAxis,
    right: TAxis
  ) => { left: MandalaPaths; right: MandalaPaths; tipDx: number } | null;
}
