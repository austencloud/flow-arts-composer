/**
 * The one quiet line at eye level: how far the spot you stand on is from the
 * nearest edge of the stage, in whole feet, so you can judge where the
 * audience stands.
 */

import { insidePolygon } from "#lib/features/flow-fest-sim/domain/flow-fest-jam-layout.js";
import { FEET_TO_METRES, type Pt } from "./site-walk-plan";

/** Metres from a point to the nearest edge of an outline; 0 inside it. */
export function distanceToOutline(p: Pt, outline: readonly Pt[]): number {
  if (outline.length < 2) return Infinity;
  if (outline.length >= 3 && insidePolygon(p, outline as Pt[])) return 0;
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    const t = length2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)));
  }
  return best;
}

/** The line itself: "62 ft to the stage", or "On the stage". */
export function stageReadout(p: Pt, stage: readonly Pt[]): string {
  const metres = distanceToOutline(p, stage);
  if (!Number.isFinite(metres)) return "";
  const feet = Math.round(metres / FEET_TO_METRES);
  return feet === 0 ? "On the stage" : `${feet} ft to the stage`;
}
