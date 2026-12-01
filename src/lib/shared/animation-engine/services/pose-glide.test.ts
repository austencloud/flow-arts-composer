import { describe, expect, it } from "vitest";
import { PoseGlide, blendPropState, type PoseGlideProps } from "./pose-glide";
import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";

const DEG = Math.PI / 180;

function pose(center: number, staff: number): PropState {
  return { centerPathAngle: center * DEG, staffRotationAngle: staff * DEG };
}

function frame(left: PropState | null, right: PropState | null = null) {
  return { leftProp: left, rightProp: right } satisfies PoseGlideProps;
}

function degrees(radians: number): number {
  return Math.round(((radians / DEG) % 360) + 360) % 360;
}

describe("blendPropState", () => {
  it("turns the short way around the grid and the staff", () => {
    const out = blendPropState(pose(350, 340), pose(10, 20), 0.5, pose(0, 0));
    expect(degrees(out.centerPathAngle)).toBe(0);
    expect(degrees(out.staffRotationAngle)).toBe(0);
    expect(out.x).toBeUndefined();
  });

  it("moves in a straight line when either end is off the hand points", () => {
    const dash: PropState = { ...pose(0, 0), x: 0, y: 0 };
    const out = blendPropState(pose(0, 0), dash, 0.5, pose(0, 0));
    expect(out.x).toBeCloseTo(0.5);
    expect(out.y).toBeCloseTo(0);
  });
});

describe("PoseGlide", () => {
  it("blends from the drawn pose to the live one, then lets go", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0)), 0, true);
    glide.start(100, 200);

    const early = frame(pose(90, 90));
    expect(glide.apply(early, 150, true)).toBe(true);
    const mid = degrees(early.leftProp!.centerPathAngle);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(90);

    const late = frame(pose(90, 90));
    expect(glide.apply(late, 400, true)).toBe(false);
    expect(degrees(late.leftProp!.centerPathAngle)).toBe(90);
    expect(glide.active).toBe(false);
  });

  it("snaps when nothing was drawn or motion is reduced", () => {
    const fresh = new PoseGlide();
    fresh.start(0, 200);
    expect(fresh.active).toBe(false);

    const reduced = new PoseGlide();
    reduced.apply(frame(pose(0, 0)), 0, true);
    reduced.start(0, 0);
    expect(reduced.active).toBe(false);
  });

  // Between two loads the player shows a blank pose with no sequence. The
  // glide has to start from the pose the visitor saw, not that one.
  it("starts from the last pose drawn with a sequence", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(45, 0)), 0, true);
    glide.apply(frame(pose(0, 0)), 10, false);
    glide.start(20, 200);

    const first = frame(pose(135, 0));
    glide.apply(first, 20, true);
    expect(degrees(first.leftProp!.centerPathAngle)).toBe(45);
  });

  it("restarts a running glide from where the props are", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0)), 0, true);
    glide.start(0, 200);
    const shown = frame(pose(90, 0));
    glide.apply(shown, 100, true);
    const shownAngle = degrees(shown.leftProp!.centerPathAngle);

    glide.start(100, 200);
    const next = frame(pose(180, 0));
    glide.apply(next, 100, true);
    expect(degrees(next.leftProp!.centerPathAngle)).toBe(shownAngle);
  });
});

describe("PoseGlide per hand", () => {
  it("returns a hand it was not asked to move exactly as given", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0), pose(0, 0)), 0, true);
    glide.startHands(0, { left: { durationMs: 200 } });

    const right = pose(90, 45);
    const shown = frame(pose(90, 0), right);
    expect(glide.apply(shown, 100, true)).toBe(true);
    expect(shown.rightProp).toBe(right);
    expect(degrees(shown.rightProp!.centerPathAngle)).toBe(90);
    expect(degrees(shown.leftProp!.centerPathAngle)).toBeLessThan(90);
    expect(glide.glidingHands).toEqual({ left: true, right: false });
  });

  it("holds the drawn pose through the delay, then glides", () => {
    const glide = new PoseGlide();
    glide.apply(frame(null, pose(30, 0)), 0, true);
    glide.startHands(0, { right: { durationMs: 200, delayMs: 100 } });

    const held = frame(null, pose(120, 0));
    glide.apply(held, 80, true);
    expect(degrees(held.rightProp!.centerPathAngle)).toBe(30);

    const moving = frame(null, pose(120, 0));
    glide.apply(moving, 200, true);
    const angle = degrees(moving.rightProp!.centerPathAngle);
    expect(angle).toBeGreaterThan(30);
    expect(angle).toBeLessThan(120);

    const landed = frame(null, pose(120, 0));
    expect(glide.apply(landed, 400, true)).toBe(false);
    expect(degrees(landed.rightProp!.centerPathAngle)).toBe(120);
  });

  it("restarts one hand mid-glide without touching the other's glide", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0), pose(0, 0)), 0, true);
    glide.startHands(0, {
      left: { durationMs: 200 },
      right: { durationMs: 400 },
    });
    const shown = frame(pose(90, 0), pose(90, 0));
    glide.apply(shown, 100, true);
    const leftShown = degrees(shown.leftProp!.centerPathAngle);

    glide.startHands(100, { left: { durationMs: 200 } });
    const next = frame(pose(180, 0), pose(90, 0));
    glide.apply(next, 100, true);
    expect(degrees(next.leftProp!.centerPathAngle)).toBe(leftShown);
    expect(glide.glidingHands.right).toBe(true);

    // The right hand lands on its own clock, untouched by the left restart.
    const late = frame(pose(180, 0), pose(90, 0));
    glide.apply(late, 500, true);
    expect(degrees(late.rightProp!.centerPathAngle)).toBe(90);
    expect(glide.glidingHands.right).toBe(false);
  });

  // Fuse's swap re-initialises the sequence, and that frame ran ~100 ms late.
  // The glide's clock had started at the swap, so its first drawn frame was
  // already a third of the way across: the prop jumped, then glided.
  it("draws the first frame after a stalled start one frame into the glide", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0), pose(0, 0)), 0, true);
    glide.startHands(10, { left: { durationMs: 350 } });

    const first = frame(pose(90, 0), pose(0, 0));
    glide.apply(first, 117, true);
    expect(degrees(first.leftProp!.centerPathAngle)).toBeLessThanOrEqual(3);

    // From there it runs its full length on the frame clock.
    const half = frame(pose(90, 0), pose(0, 0));
    glide.apply(half, 117 + 175, true);
    const halfway = degrees(half.leftProp!.centerPathAngle);
    expect(halfway).toBeGreaterThan(30);
    expect(halfway).toBeLessThan(80);
    expect(glide.apply(frame(pose(90, 0), null), 117 + 320, true)).toBe(true);
  });

  it("snaps a named hand under reduced motion and says so", () => {
    const glide = new PoseGlide();
    glide.apply(frame(pose(0, 0)), 0, true);
    expect(glide.startHands(0, { left: { durationMs: 0 } })).toBe(false);
    expect(glide.active).toBe(false);
  });
});
