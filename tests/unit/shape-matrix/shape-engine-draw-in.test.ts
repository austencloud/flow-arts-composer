import { describe, expect, it } from "vitest";
import { DURATION, STAGGER } from "@austencloud/motion";
import {
  MAX_DRAW_IN_FRAME_MS,
  SHAPE_MATRIX_DRAWN,
  SHAPE_MATRIX_DRAW_IN,
  createShapeMatrixDrawInTimeline,
  shapeMatrixDrawInDelay,
  shapeMatrixDrawPose,
  shapeMatrixOldLine,
  shapeMatrixOldLineCarried,
  shapeMatrixRollDrawnAt,
} from "@tka/shape-engine/services/shape-matrix-draw-in.js";
import { defaultShapeMatrixPair } from "@tka/shape-engine/app/state/shape-matrix-default-pair.js";
import { SHAPE_MATRIX_DEFAULT_TURN } from "@tka/shape-domain";

/** A hand-cranked requestAnimationFrame: `frame(now)` paints one. */
function handCrankedFrames() {
  let next = 0;
  const waiting = new Map<number, (now: number) => void>();
  return {
    frames: {
      request: (step: (now: number) => void) => {
        waiting.set(++next, step);
        return next;
      },
      cancel: (id: number) => void waiting.delete(id),
    },
    frame: (now: number) => {
      const due = [...waiting.values()];
      waiting.clear();
      due.forEach((step) => step(now));
    },
    waiting: () => waiting.size,
  };
}

describe("Shape Engine first fill", () => {
  it("draws from the corner outward, one diagonal at a time", () => {
    // The first row and column headers start together, next to the corner.
    expect(shapeMatrixDrawInDelay(0, 1)).toBe(0);
    expect(shapeMatrixDrawInDelay(1, 0)).toBe(0);
    // Every tile on one diagonal starts together, a stagger after the last.
    expect(shapeMatrixDrawInDelay(1, 1)).toBe(STAGGER.relaxed);
    expect(shapeMatrixDrawInDelay(2, 0)).toBe(STAGGER.relaxed);
    expect(shapeMatrixDrawInDelay(3, 4)).toBe(6 * STAGGER.relaxed);
  });

  it("starts on the first painted frame, however late that is", () => {
    const { frames, frame } = handCrankedFrames();
    const timeline = createShapeMatrixDrawInTimeline(frames);
    const seen: number[] = [];
    timeline.subscribe((elapsed) => seen.push(elapsed) > 0);
    frame(9000);
    frame(9016);
    expect(seen).toEqual([0, 16]);
  });

  it("does not count a stall that painted nothing", () => {
    const { frames, frame } = handCrankedFrames();
    const timeline = createShapeMatrixDrawInTimeline(frames);
    timeline.subscribe(() => true);
    frame(1000);
    frame(1016);
    // The page blocks for 1.4 s, longer than the whole fill.
    frame(2416);
    expect(timeline.elapsed()).toBe(16 + MAX_DRAW_IN_FRAME_MS);
  });

  it("shares one clock and one frame loop between tiles", () => {
    const { frames, frame, waiting } = handCrankedFrames();
    const timeline = createShapeMatrixDrawInTimeline(frames);
    const late: number[] = [];
    timeline.subscribe(() => true);
    frame(0);
    frame(40);
    timeline.subscribe((elapsed) => late.push(elapsed) > 0);
    expect(waiting()).toBe(1);
    frame(56);
    expect(late).toEqual([56]);
  });

  it("carries on from where it was when a tile restarts its drawing", () => {
    const { frames, frame } = handCrankedFrames();
    const timeline = createShapeMatrixDrawInTimeline(frames);
    const stop = timeline.subscribe(() => true);
    frame(0);
    frame(40);
    stop();
    timeline.subscribe(() => true);
    expect(timeline.elapsed()).toBe(40);
  });

  it("is over for good once every tile has finished", () => {
    const { frames, frame, waiting } = handCrankedFrames();
    const timeline = createShapeMatrixDrawInTimeline(frames);
    timeline.subscribe((elapsed) => elapsed < 30);
    frame(0);
    frame(40);
    expect(waiting()).toBe(0);
    // A tile that mounts later, however far from the corner, is past its turn.
    const lastTurn = shapeMatrixDrawInDelay(9, 9) + SHAPE_MATRIX_DRAW_IN.tileMs;
    expect(timeline.elapsed()).toBeGreaterThan(lastTurn);
  });

  it("uses the motion package's tokens, not its own milliseconds", () => {
    expect(SHAPE_MATRIX_DRAW_IN.tileMs).toBe(DURATION.scene);
    expect(SHAPE_MATRIX_DRAW_IN.diagonalMs).toBe(STAGGER.relaxed);
    expect(SHAPE_MATRIX_DRAW_IN.unwindMs).toBe(DURATION.normal);
  });

  it("opens a first visit on a cell, not an empty stage", () => {
    const pair = defaultShapeMatrixPair(
      SHAPE_MATRIX_DEFAULT_TURN,
      SHAPE_MATRIX_DEFAULT_TURN
    );
    expect(pair).not.toBeNull();
    expect(pair!.left).toBeDefined();
    expect(pair!.right).toBeDefined();
  });
});

describe("Shape Engine Surprise roll", () => {
  const { tileMs, unwindMs } = SHAPE_MATRIX_DRAW_IN;
  const turn = { delayMs: 240, unwindMs };
  const at = (
    elapsed: number,
    from = 1,
    old = shapeMatrixOldLine(from, turn.delayMs)
  ): [string, number] => {
    const pose = shapeMatrixDrawPose(elapsed, { ...turn, old });
    return [pose.line, pose.line === "none" ? 0 : pose.progress];
  };

  it("holds the old line until its turn, unwinds it, then draws the new one", () => {
    expect(at(0)).toEqual(["old", 1]);
    expect(at(turn.delayMs)).toEqual(["old", 1]);
    const [line, left] = at(turn.delayMs + unwindMs / 2);
    expect(line).toBe("old");
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(1);
    // Between the two the tile is empty, with no round cap left as a dot.
    expect(at(turn.delayMs + unwindMs)).toEqual(["none", 0]);
    const [next, drawn] = at(turn.delayMs + unwindMs + tileMs / 2);
    expect(next).toBe("new");
    expect(drawn).toBeCloseTo(0.5);
    expect(at(turn.delayMs + unwindMs + tileMs)).toEqual(["new", 1]);
    expect(at(Infinity)).toEqual(["new", 1]);
  });

  it("takes a part-drawn line back at once, and keeps the wave's pace after it", () => {
    expect(at(0, 0.4)).toEqual(["old", 0.4]);
    expect(at(unwindMs / 2, 0.4)[1]).toBeLessThan(0.4);
    expect(at(unwindMs, 0.4)).toEqual(["none", 0]);
    // The new line starts when a full tile's would: a diagonal draws together.
    expect(at(turn.delayMs + unwindMs, 0.4)).toEqual(["none", 0]);
    expect(at(turn.delayMs + unwindMs + 400, 0.4)).toEqual(
      at(turn.delayMs + unwindMs + 400)
    );
  });

  it("lets an old line go on its first roll's schedule, however fast the presses", () => {
    // Presses closer together than this tile's wait: the line still starts
    // back, and is gone, when the first press said it would be.
    const press = 100;
    let old = shapeMatrixOldLine(1, turn.delayMs);
    for (let since = 0; since < 5 * press; since += press) {
      for (const elapsed of [0, 30, 60, 90])
        expect(at(elapsed, 1, old)).toEqual(
          since + elapsed < turn.delayMs + unwindMs
            ? at(since + elapsed)
            : ["none", 0]
        );
      old = shapeMatrixOldLineCarried(old, press);
    }
    // The new line takes the newest press's wave.
    expect(at(turn.delayMs + unwindMs + tileMs / 2, 1, old)[0]).toBe("new");
  });

  it("draws the first fill onto an empty tile with nothing to unwind", () => {
    const first = { delayMs: 0, unwindMs: 0, old: null };
    expect(shapeMatrixDrawPose(0, first)).toEqual({ line: "none" });
    expect(shapeMatrixDrawPose(tileMs, first)).toEqual({
      line: "new",
      progress: 1,
    });
  });

  it("names a crossing as soon as its own tile is drawn", () => {
    // The first crossing of the axes sits one in from both header lines.
    expect(shapeMatrixRollDrawnAt(0, 0)).toBe(
      shapeMatrixDrawInDelay(1, 1) + unwindMs + tileMs
    );
    expect(shapeMatrixRollDrawnAt(3, 3)).toBeGreaterThan(
      shapeMatrixRollDrawnAt(0, 3)
    );
  });

  it("treats a grid opened on its pictures as a fill already over", () => {
    expect(SHAPE_MATRIX_DRAWN.elapsed()).toBe(Infinity);
    let called = false;
    SHAPE_MATRIX_DRAWN.subscribe(() => (called = true))();
    expect(called).toBe(false);
  });
});
