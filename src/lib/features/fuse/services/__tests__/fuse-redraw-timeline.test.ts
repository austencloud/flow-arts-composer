import { describe, expect, it } from "vitest";
import {
  FuseRedrawTimeline,
  fuseChangedHands,
  fuseClockStep,
  type FuseRedrawTimings,
} from "../fuse-redraw-timeline";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

const T: FuseRedrawTimings = {
  unwindMs: 200,
  glideMs: 300,
  drawInMs: 500,
  followerLagMs: 100,
};
const INSTANT: FuseRedrawTimings = {
  unwindMs: 0,
  glideMs: 0,
  drawInMs: 0,
  followerLagMs: 0,
};

const LEFT = { left: true, right: false };
const BOTH = { left: true, right: true };

function timeline(timings = T) {
  return new FuseRedrawTimeline(() => timings);
}

describe("FuseRedrawTimeline", () => {
  it("unwinds, waits for the swap, then draws in and goes idle", () => {
    const line = timeline();
    line.begin(0, LEFT, null);

    const unwinding = line.sample(100)!;
    expect(unwinding.right).toBeUndefined();
    expect(unwinding.left!.to).toBe(1);
    expect(unwinding.left!.from).toBeGreaterThan(0);
    expect(unwinding.left!.from).toBeLessThan(1);
    expect(line.canSwap(100)).toBe(false);

    // Unwound: hidden until the new sequence arrives, however late.
    expect(line.canSwap(200)).toBe(true);
    expect(line.sample(400)!.left).toEqual({ from: 1, to: 1 });

    const glides = line.swap(400);
    expect(glides).toEqual({ left: { durationMs: 300 } });

    const drawing = line.sample(500)!.left!;
    expect(drawing.from).toBe(0);
    expect(drawing.to).toBeGreaterThan(0);
    expect(drawing.to).toBeLessThan(1);
    expect(drawing.emphasis).toBeGreaterThan(0);

    expect(line.sample(900)).toBeNull();
    expect(line.idle).toBe(true);
  });

  it("starts the line thick and settles it to the normal guide", () => {
    const line = timeline();
    line.begin(0, LEFT, null);
    line.swap(200);
    const early = line.sample(201)!.left!.emphasis!;
    const late = line.sample(650)!.left!.emphasis!;
    expect(early).toBeGreaterThan(0.9);
    expect(late).toBeLessThan(early);
  });

  // Linked: both hands unwind together so the swap is one moment; only the
  // follower's draw-in waits, and its glide takes the longer run.
  it("staggers the follower's draw-in and lengthens its glide", () => {
    const line = timeline();
    line.begin(0, BOTH, "right");
    expect(line.canSwap(199)).toBe(false);
    expect(line.canSwap(200)).toBe(true);

    expect(line.swap(200)).toEqual({
      right: { durationMs: 300 },
      left: { durationMs: 400 },
    });
    const at = line.sample(250)!;
    expect(at.right!.to).toBeGreaterThan(0);
    expect(at.left).toEqual({ from: 0, to: 0 });
    expect(line.sample(350)!.left!.to).toBeGreaterThan(0);
  });

  it("draws both hands together when nothing leads", () => {
    const line = timeline();
    line.begin(0, BOTH, null);
    expect(line.swap(200)).toEqual({
      left: { durationMs: 300 },
      right: { durationMs: 300 },
    });
  });

  it("keeps unwinding when pressed again mid-unwind", () => {
    const line = timeline();
    line.begin(0, LEFT, null);
    const before = line.sample(100)!.left!.from;
    line.begin(100, LEFT, null);
    expect(line.sample(100)!.left!.from).toBe(before);
    expect(line.canSwap(200)).toBe(true);
  });

  it("unwinds what is visible when pressed again mid-draw-in", () => {
    const line = timeline();
    line.begin(0, LEFT, null);
    line.swap(200);
    const shown = line.sample(400)!.left!;
    expect(shown.to).toBeGreaterThan(0.5);

    line.begin(400, LEFT, null);
    const start = line.sample(400)!.left!;
    expect(start.from).toBeCloseTo(0);
    expect(start.to).toBeCloseTo(shown.to);
    // A part-drawn path unwinds in its share of the time.
    const unwound = 400 + 200 * shown.to + 1e-6;
    expect(line.canSwap(400 + 150 * shown.to)).toBe(false);
    expect(line.canSwap(unwound)).toBe(true);
    expect(line.sample(unwound)!.left).toEqual({ from: 1, to: 1 });
  });

  it("leaves a hand drawing in alone when the other hand changes", () => {
    const line = timeline();
    line.begin(0, LEFT, null);
    line.swap(200);
    line.begin(300, { left: false, right: true }, null);
    const at = line.sample(400)!;
    expect(at.left!.from).toBe(0);
    expect(at.right!.to).toBe(1);
    expect(line.swap(500)).toEqual({ right: { durationMs: 300 } });
  });

  it("swaps at once and moves nothing under reduced motion", () => {
    const line = timeline(INSTANT);
    line.begin(0, LEFT, null);
    expect(line.sample(0)).toBeNull();
    expect(line.canSwap(0)).toBe(true);
    expect(line.swap(0)).toEqual({ left: { durationMs: 0 } });
    expect(line.idle).toBe(true);
  });

  it("swaps at once when no path changed", () => {
    const line = timeline();
    line.begin(0, { left: false, right: false }, null);
    expect(line.canSwap(0)).toBe(true);
    expect(line.swap(0)).toEqual({});
    expect(line.idle).toBe(true);
  });
});

function step(left: string, right: string) {
  const motion = (end: string) => ({
    motionType: "pro",
    startLocation: "n",
    endLocation: end,
    rotationDirection: "cw",
    turns: 0,
    startOrientation: "in",
    endOrientation: "in",
  });
  return { motions: { left: motion(left), right: motion(right) } };
}

function seq(...steps: Array<[string, string]>): SequenceData {
  return {
    steps: steps.map(([l, r]) => step(l, r)),
  } as unknown as SequenceData;
}

describe("fuseChangedHands", () => {
  it("names only the hand whose motions differ", () => {
    const before = seq(["e", "s"], ["s", "w"]);
    expect(fuseChangedHands(before, seq(["e", "n"], ["s", "w"]))).toEqual({
      left: false,
      right: true,
    });
    expect(fuseChangedHands(before, before)).toEqual({
      left: false,
      right: false,
    });
  });

  // The shared clock reads step beat % length, so a hand that repeats the
  // same way at every beat is unchanged even when the combined length moved.
  it("compares beat for beat across a new combined length", () => {
    const before = seq(["e", "s"], ["s", "w"]);
    const longer = seq(["e", "n"], ["s", "e"], ["e", "s"], ["s", "w"]);
    expect(fuseChangedHands(before, longer)).toEqual({
      left: false,
      right: true,
    });
  });

  it("redraws everything without a sequence to compare", () => {
    expect(fuseChangedHands(null, seq(["e", "s"]))).toEqual(BOTH);
    const bare = { steps: [{}] } as unknown as SequenceData;
    expect(fuseChangedHands(bare, bare)).toEqual(BOTH);
  });
});

describe("fuseClockStep", () => {
  // A swap mid-beat must land where the clock is, fraction and all: snapping
  // to the start of the beat jumps the hand that did not change.
  it("keeps the position inside the beat across a swap", () => {
    expect(fuseClockStep(13.4, 8)).toBeCloseTo(6.4);
    expect(fuseClockStep(13.4, 4)).toBeCloseTo(2.4);
  });

  it("agrees for the unchanged hand when the length changes", () => {
    // A four-step hand tiled into eight reads the same step either way.
    const before = fuseClockStep(13.4, 4) - 1;
    const after = fuseClockStep(13.4, 8) - 1;
    expect(after % 4).toBeCloseTo(before);
  });
});
