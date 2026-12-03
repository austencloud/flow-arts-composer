/**
 * How the standing guests stand: which of the repo's Mixamo standing idles each
 * one plays, and which few are turned a little toward a neighbour, the way
 * people at a show talk between acts. Pure, so the same crowd always stands the
 * same way.
 */

import { JAM_STANDING_IDLE_URL } from "../flow-fest-jam/flow-fest-jam-crowd";
import { yawToward, type GuestFigure } from "./site-walk-plan";

/** Three different Mixamo standing idles already in `static/animations/`: the Flow Fest crowd's, and two others. */
export const GUEST_IDLES = [JAM_STANDING_IDLE_URL, "/animations/neutral-idle.glb", "/animations/idle.glb"] as const;

/** Which idle a character plays: each character one of them, so neighbours, who wear different characters, differ. */
export const idleFor = (characterIndex: number): string => GUEST_IDLES[characterIndex % GUEST_IDLES.length]!;

/** About one guest in this many turns toward a neighbour. */
const TALKERS = 6;
/** How near a neighbour has to be to be talked to (m), and how far round toward them a guest turns (share of the way). */
const NEAR = 1.6;
const SHARE = 0.55;

const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The facing each guest stands at: the stage, or for a few of them part of the
 * way round toward the nearest neighbour within reach.
 */
export function guestFacings(figures: readonly GuestFigure[]): number[] {
  return figures.map((figure, i) => {
    const pick = Math.sin(i * 78.233 + 1.7) * 43758.5453;
    if (Math.floor((pick - Math.floor(pick)) * TALKERS) !== 0) return figure.yaw;
    let best: GuestFigure | null = null;
    let bestDistance = NEAR;
    figures.forEach((other, k) => {
      if (k === i) return;
      const d = Math.hypot(other.x - figure.x, other.z - figure.z);
      if (d < bestDistance) {
        bestDistance = d;
        best = other;
      }
    });
    if (!best) return figure.yaw;
    const toward = yawToward(figure, best);
    return figure.yaw + shortest(toward - figure.yaw) * SHARE;
  });
}
