/**
 * Fuse redraw timeline
 *
 * Regenerate replaces one hand's path (or both, in Linked) while the shared
 * Fuse clock keeps playing. Instead of swapping in one frame, the changed
 * hand's old guide unwinds along its length while the old sequence still
 * plays, the sequence swaps, that hand's prop glides to its new place, and the
 * new guide draws in, starting a little thick and bright. In Linked the
 * follower draws in a beat after the leader. The hand that did not change is
 * never named here, so the painter and the glide leave it alone.
 *
 * Pure: the caller hands in the clock (`performance.now()` in the app) and
 * reads back each hand's guide span, the moment the sequence may swap, and
 * each hand's glide. FuseAnimationPreview drives it from one rAF loop.
 */

import type {
  MandalaHandReveal,
  MandalaHandRevealMap,
} from "#lib/shared/mandala/domain/mandala-overlay-types.js";
import type { PoseGlideHands } from "#lib/shared/animation-engine/services/pose-glide.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import {
  EASE_STANDARD,
  EASE_STANDARD_IN,
  motionDuration,
} from "#lib/shared/transitions/motion.js";
import { DURATION, STAGGER } from "#lib/shared/transitions/transitions.js";
import { cssCubicBezier } from "#lib/shared/transitions/ws-ease.js";

// ── Tuning (Kuba's knobs) ───────────────────────────────────────────────────
// Starting values follow the sketch Austen picked (unwind 240 ms ease-in,
// glide 380 ms, draw-in 560 ms ease-out, follower 170 ms behind), rounded to
// the nearest motion tokens. Filmed on the real flower, the sketch's sharp
// ease-out drew most of a long path inside 70 ms and read as a pop, so the
// draw-in runs longer on the standard curve: the line is seen travelling.

/** The old path erasing along its length. */
const UNWIND_MS = DURATION.emphasis;
/** The changed prop moving from its old pose to its new one. */
const GLIDE_MS = DURATION.dramatic;
/** The new path drawing in along its length. */
const DRAW_IN_MS = DURATION.dramatic * 2;
/** How far the follower's draw-in trails the leader's in Linked. Its glide
 *  runs this much longer instead of waiting, so it never holds still. */
const FOLLOWER_LAG_MS = DURATION.fast + STAGGER.micro;
/** The new line's weight and brightness as it starts drawing (0..1), settling
 *  to the normal guide by the end of the draw-in. */
const DRAW_IN_EMPHASIS = 1;

function cssBezier(css: string): (t: number) => number {
  const [x1, y1, x2, y2] = (css.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  return cssCubicBezier(x1 ?? 0, y1 ?? 0, x2 ?? 1, y2 ?? 1);
}

const unwindEase = cssBezier(EASE_STANDARD_IN);
const drawInEase = cssBezier(EASE_STANDARD);

// ─────────────────────────────────────────────────────────────────────────────

export type FuseHand = "left" | "right";
export type FuseChangedHands = Record<FuseHand, boolean>;

export interface FuseRedrawTimings {
  unwindMs: number;
  glideMs: number;
  drawInMs: number;
  followerLagMs: number;
}

/** The tuned timings, each through `motionDuration` (0 under reduced motion). */
export function fuseRedrawTimings(): FuseRedrawTimings {
  return {
    unwindMs: motionDuration(UNWIND_MS),
    glideMs: motionDuration(GLIDE_MS),
    drawInMs: motionDuration(DRAW_IN_MS),
    followerLagMs: motionDuration(FOLLOWER_LAG_MS),
  };
}

const HANDS: readonly FuseHand[] = ["left", "right"];
const HIDDEN: MandalaHandReveal = { from: 1, to: 1 };

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/** `elapsed / duration`, done at once for a zero duration. */
function progress(nowMs: number, startMs: number, durationMs: number): number {
  if (durationMs <= 0) return nowMs >= startMs ? 1 : 0;
  return clamp01((nowMs - startMs) / durationMs);
}

type HandRun =
  | {
      phase: "unwind";
      startMs: number;
      durationMs: number;
      /** The span visible when the unwind began. */
      from: number;
      to: number;
      emphasis: number;
    }
  | { phase: "drawIn"; startMs: number; durationMs: number };

export class FuseRedrawTimeline {
  private readonly runs: Partial<Record<FuseHand, HandRun>> = {};
  private leader: FuseHand | null = null;
  /** Changed hands still to swap; under reduced motion there are no runs. */
  private readonly swapHands = new Set<FuseHand>();
  private timings: FuseRedrawTimings;

  /** `getTimings` is read when a redraw starts from idle, so a change to
   *  reduced motion takes effect on the next Regenerate. */
  constructor(private readonly getTimings: () => FuseRedrawTimings) {
    this.timings = getTimings();
  }

  /** Nothing is unwinding, waiting or drawing in. */
  get idle(): boolean {
    return !this.runs.left && !this.runs.right && this.swapHands.size === 0;
  }

  /** Under reduced motion nothing animates: the swap is instant. */
  private get instant(): boolean {
    return this.timings.unwindMs <= 0 && this.timings.drawInMs <= 0;
  }

  /**
   * A new sequence asks to replace the changed hands' paths. A hand already
   * unwinding keeps unwinding; a hand drawing in unwinds from what is visible;
   * a hand that has finished unwinding stays hidden until the swap. In Linked
   * (a leader named) every changed hand unwinds together, so the swap is one
   * moment.
   */
  begin(
    nowMs: number,
    changed: FuseChangedHands,
    leader: FuseHand | null
  ): void {
    if (this.idle) this.timings = this.getTimings();
    this.leader = leader;
    for (const hand of HANDS) {
      if (!changed[hand]) continue;
      this.swapHands.add(hand);
      if (this.instant) continue;
      const run = this.runs[hand];
      if (run?.phase === "unwind") continue;
      const visible = this.revealFor(hand, nowMs) ?? { from: 0, to: 1 };
      const span = Math.max(0, visible.to - visible.from);
      this.runs[hand] = {
        phase: "unwind",
        startMs: nowMs,
        // A part-drawn path takes its share of the unwind, so the line
        // erases at the same speed however much of it was showing.
        durationMs: this.timings.unwindMs * span,
        from: visible.from,
        to: visible.to,
        emphasis: visible.emphasis ?? 0,
      };
    }
  }

  /** Hands whose old path is erasing or erased, waiting for the swap. */
  private waitingHands(): FuseHand[] {
    return HANDS.filter((hand) => this.runs[hand]?.phase === "unwind");
  }

  /**
   * Whether the sequence may swap now: every unwinding hand has finished.
   * True at once when nothing is unwinding (a sequence that changed no path,
   * or reduced motion).
   */
  canSwap(nowMs: number): boolean {
    for (const hand of this.waitingHands()) {
      const run = this.runs[hand]!;
      if (progress(nowMs, run.startMs, run.durationMs) < 1) return false;
    }
    return true;
  }

  /**
   * The sequence swapped: the waiting hands start drawing in, the follower
   * one lag behind the leader. Returns each moving hand's glide for the
   * engine (`transitionHands`); empty when no hand moves.
   */
  swap(nowMs: number): PoseGlideHands {
    const glides: PoseGlideHands = {};
    if (this.instant) {
      // Reduced motion: the changed props jump, which the engine answers by
      // clearing the trails as it always has.
      for (const hand of this.swapHands) glides[hand] = { durationMs: 0 };
      this.swapHands.clear();
      return glides;
    }
    this.swapHands.clear();
    const waiting = this.waitingHands();
    const staggered = this.leader !== null && waiting.length > 1;
    for (const hand of waiting) {
      const follows = staggered && hand !== this.leader;
      const lag = follows ? this.timings.followerLagMs : 0;
      this.runs[hand] = {
        phase: "drawIn",
        startMs: nowMs + lag,
        durationMs: this.timings.drawInMs,
      };
      glides[hand] = { durationMs: this.timings.glideMs + lag };
    }
    return glides;
  }

  private revealFor(hand: FuseHand, nowMs: number): MandalaHandReveal | null {
    const run = this.runs[hand];
    if (!run) return null;
    if (run.phase === "unwind") {
      const t = progress(nowMs, run.startMs, run.durationMs);
      if (t >= 1) return HIDDEN;
      const k = unwindEase(t);
      return {
        from: run.from + (run.to - run.from) * k,
        to: run.to,
        emphasis: run.emphasis * (1 - k),
      };
    }
    if (nowMs < run.startMs) return { from: 0, to: 0 };
    const t = progress(nowMs, run.startMs, run.durationMs);
    if (t >= 1) return null;
    const k = drawInEase(t);
    return { from: 0, to: k, emphasis: DRAW_IN_EMPHASIS * (1 - k) };
  }

  /**
   * Each moving hand's guide span for this frame; a hand left out is painted
   * whole. Null once every redraw has finished. A finished draw-in is
   * forgotten here, so the timeline goes idle on its own.
   */
  sample(nowMs: number): MandalaHandRevealMap | null {
    let map: MandalaHandRevealMap | null = null;
    for (const hand of HANDS) {
      const reveal = this.revealFor(hand, nowMs);
      if (reveal) {
        map ??= {};
        map[hand] = reveal;
      } else if (this.runs[hand]) {
        delete this.runs[hand];
      }
    }
    return map;
  }

  /** Drops every run: the paths are painted whole. */
  clear(): void {
    delete this.runs.left;
    delete this.runs.right;
    this.swapHands.clear();
    this.leader = null;
  }
}

// ── The shared clock ────────────────────────────────────────────────────────

/**
 * The animator step for a beat of the shared Fuse clock: the beat wrapped to
 * the sequence, keeping its fraction, so a swap lands at the same point
 * inside the beat and the hand that did not change stays where it was.
 */
export function fuseClockStep(beat: number, totalSteps: number): number {
  const length = Math.max(1, totalSteps);
  return (((beat % length) + length) % length) + 1;
}

// ── Which hands changed ─────────────────────────────────────────────────────

function motionKey(step: StepData | undefined, hand: FuseHand): string | null {
  const motion = step?.motions?.[hand];
  if (!motion) return null;
  return [
    motion.motionType,
    motion.startLocation,
    motion.endLocation,
    motion.rotationDirection,
    motion.turns,
    motion.startOrientation,
    motion.endOrientation,
    motion.prefloatMotionType ?? "",
    motion.handPath ?? "",
    motion.skewSteps ?? "",
    motion.skewDir ?? "",
    motion.pathShape ?? "",
    motion.plane ?? "",
  ].join(":");
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Which hands play differently in `next` than in `current`, beat for beat on
 * the shared Fuse clock (which reads step `beat % length`). A hand whose
 * motions repeat the same way at every beat is unchanged, even when the other
 * hand's new length changed the combined sequence's length.
 */
export function fuseChangedHands(
  current: SequenceData | null,
  next: SequenceData
): FuseChangedHands {
  if (!current) return { left: true, right: true };
  const a = current.steps;
  const b = next.steps;
  const result: FuseChangedHands = { left: false, right: false };
  if (a.length === 0 || b.length === 0) {
    return { left: a.length !== b.length, right: a.length !== b.length };
  }
  const span = (a.length / gcd(a.length, b.length)) * b.length;
  for (const hand of HANDS) {
    for (let i = 0; i < span; i++) {
      const before = motionKey(a[i % a.length], hand);
      // A step without motion data cannot be compared: redraw it.
      if (before === null || before !== motionKey(b[i % b.length], hand)) {
        result[hand] = true;
        break;
      }
    }
  }
  return result;
}
