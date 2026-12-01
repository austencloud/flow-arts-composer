/**
 * Pose glide
 *
 * A transform (mirror, flip, swap, reset or a turn change) replaces the
 * sequence while the player keeps its place, so the props would jump to their
 * new pose in one frame. The workspace pictographs glide their props on the
 * same edits; this is the canvas twin. While it runs, each frame blends from
 * the pose last drawn to the live pose: around the grid for props on the hand
 * points, in a straight line when either end sits off them (dashes), with the
 * staff turning the short way.
 *
 * FrameSystem applies it before the grid join shift, so the blend happens on
 * each hand's own grid. Tunnel copies (additional layers) are not blended.
 *
 * A host that replaces one hand's path (Fuse's redraw) starts the glide per
 * hand instead (`startHands`): only the hands it names are blended, each on
 * its own clock, and the other hand is drawn exactly as the sequence has it.
 */

import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
import { DURATION } from "#lib/shared/transitions/transitions.js";
import { cssCubicBezier } from "#lib/shared/transitions/ws-ease.js";
import { lerp, lerpAngle } from "./angle-calculator";

/** The workspace props' glide: `--duration-normal` on CSS `ease`. */
export const POSE_GLIDE_MS = DURATION.normal;
const poseGlideEase = cssCubicBezier(0.25, 0.1, 0.25, 1);
/**
 * How far into its glide a hand may be on the first frame drawn after the
 * start: one frame at 60 fps. The swap that starts a glide re-initialises the
 * sequence, and that frame can run long; counting the stall would land the
 * first frame a third of the way across, which reads as a jump.
 */
const FIRST_FRAME_MS = 1000 / 60;

export interface PoseGlideProps {
  leftProp: PropState | null;
  rightProp: PropState | null;
}

function blankPose(): PropState {
  return { centerPathAngle: 0, staffRotationAngle: 0 };
}

function copyPose(source: PropState, out: PropState): PropState {
  out.centerPathAngle = source.centerPathAngle;
  out.staffRotationAngle = source.staffRotationAngle;
  out.x = source.x;
  out.y = source.y;
  return out;
}

/** The pose `k` of the way from `from` to `to`, written into `out`. */
export function blendPropState(
  from: PropState,
  to: PropState,
  k: number,
  out: PropState
): PropState {
  out.centerPathAngle = lerpAngle(from.centerPathAngle, to.centerPathAngle, k);
  out.staffRotationAngle = lerpAngle(
    from.staffRotationAngle,
    to.staffRotationAngle,
    k
  );
  const offPoints =
    (from.x !== undefined && from.y !== undefined) ||
    (to.x !== undefined && to.y !== undefined);
  if (offPoints) {
    out.x = lerp(
      from.x ?? Math.cos(from.centerPathAngle),
      to.x ?? Math.cos(to.centerPathAngle),
      k
    );
    out.y = lerp(
      from.y ?? Math.sin(from.centerPathAngle),
      to.y ?? Math.sin(to.centerPathAngle),
      k
    );
  } else {
    out.x = undefined;
    out.y = undefined;
  }
  return out;
}

/** One hand's glide in a per-hand start (see `PoseGlide.startHands`). */
export interface PoseGlideHandTiming {
  durationMs: number;
  /** Hold the pose drawn last this long before gliding. Default 0. */
  delayMs?: number;
}

/** The hands a per-hand start moves. A hand left out is not touched. */
export interface PoseGlideHands {
  left?: PoseGlideHandTiming;
  right?: PoseGlideHandTiming;
}

type Hand = "left" | "right";

class HandGlide {
  readonly last = blankPose();
  hasLast = false;
  readonly from = blankPose();
  readonly out = blankPose();
  running = false;
  startMs = 0;
  /** Set by `start`; the first frame drawn after it fixes the clock. */
  clockPending = false;
  delayMs = 0;
  durationMs = 0;
  /** Whether this frame drew the hand part way. */
  gliding = false;

  /** Starts from the pose drawn last; false when there is none to start from. */
  start(nowMs: number, durationMs: number, delayMs: number): boolean {
    if (durationMs <= 0 || !this.hasLast) {
      this.running = false;
      return false;
    }
    copyPose(this.last, this.from);
    this.startMs = nowMs;
    this.clockPending = true;
    this.delayMs = Math.max(0, delayMs);
    this.durationMs = durationMs;
    this.running = true;
    return true;
  }

  /** The blended pose for this frame, or `live` once the glide has landed. */
  apply(live: PropState | null, nowMs: number): PropState | null {
    this.gliding = false;
    if (!this.running) return live;
    if (this.clockPending) {
      // However late this frame is, it is at most one frame into the glide.
      this.clockPending = false;
      this.startMs = Math.max(this.startMs, nowMs - FIRST_FRAME_MS);
    }
    const t = (nowMs - this.startMs - this.delayMs) / this.durationMs;
    if (t >= 1) {
      this.running = false;
      return live;
    }
    this.gliding = true;
    if (!live) return live;
    // During the delay the hand holds the pose it was drawn in.
    return blendPropState(
      this.from,
      live,
      poseGlideEase(Math.max(0, t)),
      this.out
    );
  }

  record(drawn: PropState | null): void {
    this.hasLast = drawn !== null;
    if (drawn) copyPose(drawn, this.last);
  }
}

export class PoseGlide {
  private readonly hands: Record<Hand, HandGlide> = {
    left: new HandGlide(),
    right: new HandGlide(),
  };
  private readonly handsGliding = { left: false, right: false };
  private perHandStart = false;

  /**
   * Whether the glide running was started per hand. A both-hands glide
   * pauses both trails as it always has; a per-hand one only the moving hand.
   */
  get perHand(): boolean {
    return this.perHandStart && this.active;
  }

  get active(): boolean {
    return this.hands.left.running || this.hands.right.running;
  }

  /** Which hands the last `apply` drew part way. Reused between frames. */
  get glidingHands(): { readonly left: boolean; readonly right: boolean } {
    return this.handsGliding;
  }

  /**
   * Glides both hands from the pose drawn last, so a glide that is still
   * running restarts from where the props are. Nothing drawn yet, or a zero
   * duration (reduced motion), leaves nothing running and the props snap.
   */
  start(nowMs: number, durationMs: number): void {
    const hasLeft = this.hands.left.hasLast;
    const hasRight = this.hands.right.hasLast;
    if (durationMs <= 0 || (!hasLeft && !hasRight)) {
      this.stop();
      return;
    }
    this.perHandStart = false;
    // Both hands share one clock, as they always have.
    for (const hand of ["left", "right"] as const) {
      if (!this.hands[hand].start(nowMs, durationMs, 0)) {
        this.hands[hand].running = false;
      }
    }
  }

  /**
   * Glides only the hands named, each with its own duration and delay, from
   * the pose drawn last. A hand not named keeps whatever it was doing: drawn
   * as the sequence has it, or still landing a glide started earlier. A
   * named hand with a zero duration (reduced motion) or no pose drawn snaps.
   * Returns false when a named hand that had been drawn could not glide, so
   * the caller knows that hand will jump.
   */
  startHands(nowMs: number, hands: PoseGlideHands): boolean {
    let allGlide = true;
    this.perHandStart = true;
    for (const hand of ["left", "right"] as const) {
      const timing = hands[hand];
      if (!timing) continue;
      const slot = this.hands[hand];
      const hadPose = slot.hasLast;
      if (
        !slot.start(nowMs, timing.durationMs, timing.delayMs ?? 0) &&
        hadPose
      ) {
        allGlide = false;
      }
    }
    return allGlide;
  }

  /** Ends every glide on the live pose. */
  stop(): void {
    this.hands.left.running = false;
    this.hands.right.running = false;
  }

  /** Forgets the drawn pose, as when the canvas starts over. */
  reset(): void {
    this.stop();
    this.hands.left.hasLast = false;
    this.hands.right.hasLast = false;
  }

  /**
   * Replaces this frame's live props with the blended pose while a glide
   * runs, and remembers what will be drawn when `record` is set (a frame with
   * a sequence; the blank pose a host shows between two loads is skipped).
   * Returns true while any hand glides.
   */
  apply(props: PoseGlideProps, nowMs: number, record: boolean): boolean {
    props.leftProp = this.hands.left.apply(props.leftProp, nowMs);
    props.rightProp = this.hands.right.apply(props.rightProp, nowMs);
    this.handsGliding.left = this.hands.left.gliding;
    this.handsGliding.right = this.hands.right.gliding;
    if (record) {
      this.hands.left.record(props.leftProp);
      this.hands.right.record(props.rightProp);
    }
    return this.handsGliding.left || this.handsGliding.right;
  }
}
