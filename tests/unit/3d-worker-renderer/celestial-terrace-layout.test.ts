import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ARMILLARY_OFFSET,
  BALUSTRADE_INSET,
  BALUSTRADE_RUN,
  FIXED_CLEAR_STAGE_RADIUS,
  FRONT_OPEN_HALF_ANGLE,
  REAR_LOW_HALF_ANGLE,
  armillaryPlacement,
  balustradePlacements,
  brazierPlacements,
  fillBrazierIndices,
  floorRingAt,
  floorSlabsInRing,
  terraceRadius,
} from "#lib/shared/3d/environments/worlds/celestial/celestial-terrace-layout.js";

const manifest = JSON.parse(
  readFileSync("static/models/celestial/sky-terrace-manifest.json", "utf8")
) as { fixedNearestHorizontalMetres: Record<string, number>; floorTop: number };

/** Bastion disc radius in the Blender builder, which also covers the armillary. */
const BASTION_REACH = 2.1;
const STAGES = [3, 4.2, 7, 12, FIXED_CLEAR_STAGE_RADIUS];

describe("Celestial terrace layout", () => {
  it("keeps every edge item a fixed distance from the rim at every stage", () => {
    for (const stage of STAGES) {
      const rim = terraceRadius(stage);
      for (const post of brazierPlacements(rim)) {
        expect(Math.hypot(post.x, post.z)).toBeCloseTo(rim - BALUSTRADE_INSET, 6);
      }
      // A straight run is a chord: its ends sit on the line, its middle just inside.
      const half = BALUSTRADE_RUN / 2;
      const chordMid = Math.sqrt((rim - BALUSTRADE_INSET) ** 2 - half ** 2);
      for (const run of balustradePlacements(rim)) {
        expect(Math.hypot(run.x, run.z)).toBeCloseTo(chordMid, 6);
      }
      const armillary = armillaryPlacement(rim);
      expect(Math.hypot(armillary.x, armillary.z)).toBeCloseTo(rim + ARMILLARY_OFFSET, 6);
    }
  });

  it("keeps the front open, the back knee-high and the sides full at every stage", () => {
    for (const stage of STAGES) {
      const runs = balustradePlacements(terraceRadius(stage));
      let low = 0;
      let full = 0;
      for (const run of runs) {
        const fromFront = Math.abs(Math.atan2(run.x, run.z));
        expect(fromFront).toBeGreaterThan(FRONT_OPEN_HALF_ANGLE);
        expect(Boolean(run.low)).toBe(Math.PI - fromFront <= REAR_LOW_HALF_ANGLE + 1e-9);
        if (run.low) low += 1;
        else full += 1;
      }
      expect(low, `stage ${stage}`).toBeGreaterThan(0);
      expect(full, `stage ${stage}`).toBeGreaterThan(0);
    }
  });

  it("adds runs and posts as the rim grows instead of stretching them", () => {
    let runs = 0;
    let posts = 0;
    for (const stage of STAGES) {
      const rim = terraceRadius(stage);
      const nextRuns = balustradePlacements(rim).length;
      const nextPosts = brazierPlacements(rim).length;
      expect(nextRuns).toBeGreaterThanOrEqual(runs);
      expect(nextPosts).toBeGreaterThanOrEqual(posts);
      runs = nextRuns;
      posts = nextPosts;
      expect(fillBrazierIndices(brazierPlacements(rim))).toHaveLength(2);
    }
    expect(runs).toBeGreaterThan(balustradePlacements(terraceRadius(3)).length);
    // Floor rings keep their slab length: more slabs further out, same size.
    expect(floorSlabsInRing(8)).toBeGreaterThan(floorSlabsInRing(0));
    expect(floorRingAt(0.5).ring).toBe(-1);
  });

  it("stands every fixed piece beyond the largest stage and its rim", () => {
    const largestRim = terraceRadius(FIXED_CLEAR_STAGE_RADIUS);
    const edgeReach = largestRim + ARMILLARY_OFFSET + BASTION_REACH;
    const fixed = Object.entries(manifest.fixedNearestHorizontalMetres);
    expect(fixed.map(([name]) => name)).toContain("CT_Palace");
    for (const [name, nearest] of fixed) {
      expect(nearest, name).toBeGreaterThan(FIXED_CLEAR_STAGE_RADIUS);
      expect(nearest, name).toBeGreaterThan(edgeReach);
    }
    expect(manifest.floorTop).toBe(0.225);
  });
});
