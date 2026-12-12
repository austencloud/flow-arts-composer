/**
 * Other colours for a second copy of the same person: their coat, trousers and
 * hat change, their face does not. Plain garments take a new colour; checked,
 * striped and printed ones keep their pattern and take another colour such
 * cloth is sold in.
 *
 * A December evening crowd is mostly dark: grown-ups' second coats are black,
 * charcoal, navy, olive and brown, with a bright one now and then. Children's
 * stay bright, as children's coats are.
 */

import { Color } from "three";
import type { DressColours } from "./crowd-person-file";

/** Per garment: a colour over the old one's brightness and 1, or a turned hue (cos, sin, gain) and -1. 0 leaves it alone. */
export type Redress = [number, number, number, number];
/** Top, trousers, hat, scarf and gloves. */
export const GARMENTS = 4;

/** Twelve of sixteen are dark or muted. */
export const TOPS = ["#1c1d21", "#2d3038", "#1f2a3e", "#26324a", "#3a3f47", "#4a4f3a", "#5a4030", "#3b2f2a", "#5d6066", "#5e1f28", "#2f4a36", "#7a6e60", "#b98a58", "#a33b3b", "#c9922e", "#e7ddc8"];
export const CHILD_TOPS = ["#c8322c", "#2b5fa8", "#e0a92c", "#2fa39b", "#d9718c", "#4f8f3a", "#26324a", "#e27d2b", "#9a86c6", "#1d1f24", "#7c2230", "#3e6a68"];
const TROUSERS = ["#2a2a2e", "#4a4640", "#2e3a4e", "#5a5346", "#39393d", "#7a6a4c", "#1d2128"];
const KNITS = ["#c98a1e", "#8d3440", "#e8dfcc", "#2d4b40", "#9c2f2b", "#27425e", "#b7662b", "#6a6e74", "#3e6a68", "#d9b7a6", "#1f2024", "#3a3d42"];
/** What a check, stripe or print may become: red, green, navy, brown or grey. */
export const CLOTH = ["#a32620", "#1f3d2c", "#2c4668", "#6b4a2c", "#55585e"];
const DENIM = [1, 0.6, 1.5, 0.8, 1.9, 0.45];

const linear = (hex: string): [number, number, number] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

const brightness = (c: readonly number[]) => Math.max(0.004, 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!);

/** How unlike two colours are, with dark ones counted as the eye sees them. */
function unlike(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(...a.map((v, i) => Math.cbrt(v) - Math.cbrt(b[i]!)));
}

// Hue is a turn about the grey line, as the crowd's material turns it.
const K = 1 / Math.sqrt(3);
const E1 = [2 / Math.sqrt(6), -1 / Math.sqrt(6), -1 / Math.sqrt(6)] as const;
const E2 = [0, 1 / Math.sqrt(2), -1 / Math.sqrt(2)] as const;
const grey = (c: readonly number[]) => (c[0]! + c[1]! + c[2]!) * K;
const across = (c: readonly number[]) => {
  const g = grey(c) * K;
  const d = [c[0]! - g, c[1]! - g, c[2]! - g];
  return [d[0]! * E1[0] + d[1]! * E1[1] + d[2]! * E1[2], d[0]! * E2[0] + d[1]! * E2[1] + d[2]! * E2[2]] as const;
};
export const hueOf = (c: readonly number[]) => Math.atan2(across(c)[1], across(c)[0]);
export const chromaOf = (c: readonly number[]) => Math.hypot(...across(c));

function pick(palette: readonly string[], from: readonly number[], turn: number): Redress {
  const colours = palette.map(linear).filter((c) => unlike(c, from) > 0.22);
  const to = colours[turn % colours.length]!;
  const over = 1 / brightness(from);
  return [to[0] * over, to[1] * over, to[2] * over, 1];
}

/** A patterned garment turned and toned until its main colour is one such cloth comes in. */
function cloth(from: readonly number[], turn: number): Redress {
  const choices = CLOTH.map(linear).filter((c) => unlike(c, from) > 0.22);
  const to = choices[turn % choices.length]!;
  const gain = Math.min(1.5, Math.max(0.6, brightness(to) / brightness(from)));
  const have = chromaOf(from);
  if (have < 0.01) return [1, 0, gain, -1];
  const keep = Math.min(1.2, Math.max(0.12, chromaOf(to) / have));
  const angle = hueOf(to) - hueOf(from);
  return [keep * Math.cos(angle), keep * Math.sin(angle), gain, -1];
}

export function redress(dress: DressColours, outfit: number, seed: number): Redress[] {
  const own: Redress = [1, 1, 1, 0];
  if (outfit === 0) return [own, own, own, own];
  const turn = outfit * 5 + seed;
  const top: Redress = dress.pattern ? cloth(dress.top, turn) : pick(dress.child ? CHILD_TOPS : TOPS, dress.top, turn);
  const gain = DENIM[turn % DENIM.length]!;
  // A denim gain is a hue turned by nothing: cos 1, sin 0.
  const bottom: Redress = dress.denim ? [1, 0, gain, -1] : pick(TROUSERS, dress.bottom, turn);
  return [top, bottom, dress.hat ? pick(KNITS, dress.hat, turn + 1) : own, dress.scarf ? pick(KNITS, dress.scarf, turn + 4) : own];
}

/** What a turned colour comes out as: the crowd material's own sum, for tests and tools. */
export function turned(c: readonly number[], [x, y, gain]: Redress): number[] {
  const k = [K, K, K];
  const cross = [k[1]! * c[2]! - k[2]! * c[1]!, k[2]! * c[0]! - k[0]! * c[2]!, k[0]! * c[1]! - k[1]! * c[0]!];
  const along = (c[0]! + c[1]! + c[2]!) * K;
  return c.map((v, i) => (v * x + cross[i]! * y + k[i]! * along * (1 - x)) * gain);
}
