/**
 * A measured effort: how far a move has got, sampled at evenly spaced times
 * through the beat. Austen asked for one on 2026-12-17: "we should put an
 * easing curve that actually matches the video". It is read off filmed
 * footage, so it can be any shape a performer moves in: slow out of a
 * landing, a wind-up below 0, an overshoot past 1.
 *
 * The first sample is the start of the move (0) and the last its landing (1),
 * so every beat still lands exactly on its pictograph. Between the samples the
 * curve runs a monotone cubic (Fritsch and Carlson, 1980): smooth, and never
 * bulging past two neighbouring samples, so a measured curve that only rises
 * never steps back.
 */

import { applyEffort } from "./effort-easing-unified";
import type { EffortId } from "./effort-types";

/** Eased progress at t = i / (length - 1), first 0 and last 1. */
export type EffortCurve = readonly number[];

export const EFFORT_CURVE_MIN_SAMPLES = 3;
export const EFFORT_CURVE_MAX_SAMPLES = 241;
/** How far the first and last samples may sit from 0 and 1. */
const ENDPOINT_TOLERANCE = 1e-6;

/** Whether a value is a usable measured curve. */
export function isEffortCurve(value: unknown): value is EffortCurve {
  if (!Array.isArray(value)) return false;
  if (
    value.length < EFFORT_CURVE_MIN_SAMPLES ||
    value.length > EFFORT_CURVE_MAX_SAMPLES
  )
    return false;
  if (!value.every((sample) => Number.isFinite(sample))) return false;
  return (
    Math.abs(value[0] as number) <= ENDPOINT_TOLERANCE &&
    Math.abs((value[value.length - 1] as number) - 1) <= ENDPOINT_TOLERANCE
  );
}

const slopesByCurve = new WeakMap<EffortCurve, Float64Array>();

/** The curve's slope at each sample, in progress per unit of beat time. */
function slopesOf(curve: EffortCurve): Float64Array {
  const cached = slopesByCurve.get(curve);
  if (cached) return cached;
  const count = curve.length;
  const spacing = 1 / (count - 1);
  const secants = new Float64Array(count - 1);
  for (let i = 0; i < count - 1; i += 1)
    secants[i] = (curve[i + 1]! - curve[i]!) / spacing;
  const slopes = new Float64Array(count);
  slopes[0] = secants[0]!;
  slopes[count - 1] = secants[count - 2]!;
  for (let i = 1; i < count - 1; i += 1) {
    const before = secants[i - 1]!;
    const after = secants[i]!;
    slopes[i] = before * after <= 0 ? 0 : (before + after) / 2;
  }
  // Pull in any slope steep enough to overshoot its interval.
  for (let i = 0; i < count - 1; i += 1) {
    const secant = secants[i]!;
    if (secant === 0) {
      slopes[i] = 0;
      slopes[i + 1] = 0;
      continue;
    }
    const a = slopes[i]! / secant;
    const b = slopes[i + 1]! / secant;
    const length = a * a + b * b;
    if (length > 9) {
      const scale = 3 / Math.sqrt(length);
      slopes[i] = scale * a * secant;
      slopes[i + 1] = scale * b * secant;
    }
  }
  slopesByCurve.set(curve, slopes);
  return slopes;
}

/** Eased progress at `t` (0 to 1 through the beat) along a measured curve. */
export function applyEffortCurve(curve: EffortCurve, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const count = curve.length;
  const spacing = 1 / (count - 1);
  const along = t * (count - 1);
  const i = Math.min(count - 2, Math.floor(along));
  const u = along - i;
  const slopes = slopesOf(curve);
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * curve[i]! +
    (u3 - 2 * u2 + u) * spacing * slopes[i]! +
    (-2 * u3 + 3 * u2) * curve[i + 1]! +
    (u3 - u2) * spacing * slopes[i + 1]!
  );
}

/**
 * Eased progress through one beat: the measured curve when there is one,
 * else the named effort. Every animator that eases a beat goes through here,
 * so a clip's curve reaches all of its performers the same way.
 */
export function easeBeat(
  effort: EffortId,
  curve: EffortCurve | null | undefined,
  t: number
): number {
  return curve ? applyEffortCurve(curve, t) : applyEffort(effort, t);
}
