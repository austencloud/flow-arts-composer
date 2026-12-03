import { describe, expect, it } from "vitest";

import {
  FOREST_CLEARING_LAYOUT,
  FOREST_FIRE_DIRECTION,
  FOREST_FIXED_CLEARANCE,
  FOREST_GREAT_TREES,
  forestEdgePlacements,
  forestEdgeRimDistances,
  forestFirePosition,
  forestFixedItemReach,
  forestFloorRadius,
  forestMoonDirection,
  forestMoonGapContains,
} from "#lib/shared/3d/environments/worlds/forest/forest-clearing-layout.js";

const RIMS = [forestFloorRadius(6, 6), 6.5, 12];

describe("Forest clearing layout: the stage grows with the cast", () => {
  it("keeps every edge item at its own distance from the rim at any size", () => {
    const solo = forestEdgeRimDistances(RIMS[0]!);
    for (const rim of RIMS) {
      const distances = forestEdgeRimDistances(rim, 1.5);
      for (const { id, distance } of distances) {
        const reference = solo.find((entry) => entry.id === id)!.distance;
        // Benches stand in the fire's frame, so their offset from the rim
        // changes only by the chord of a fixed local offset.
        const tolerance = id.startsWith("bench") ? 0.45 : 1e-9;
        expect(Math.abs(distance - reference)).toBeLessThanOrEqual(tolerance);
        expect(distance).toBeGreaterThan(0.5);
      }
    }
    for (const [id, item] of Object.entries(FOREST_CLEARING_LAYOUT.edge)) {
      const at12 = forestEdgeRimDistances(12).find((entry) => entry.id === id)!;
      expect(at12.distance).toBeCloseTo(item.rimOffset, 9);
    }
  });

  it("keeps the camp together: benches stay the same distance from the fire", () => {
    const gaps = RIMS.map((rim) => {
      const p = forestEdgePlacements(rim);
      return [
        Math.hypot(p.benchA.x - p.firePit.x, p.benchA.z - p.firePit.z),
        Math.hypot(p.benchB.x - p.firePit.x, p.benchB.z - p.firePit.z),
      ];
    });
    for (const [a, b] of gaps) {
      expect(a).toBeCloseTo(gaps[0]![0]!, 9);
      expect(b).toBeCloseTo(gaps[0]![1]!, 9);
    }
  });

  it("stands nothing fixed inside a 16 m stage radius", () => {
    expect(FOREST_FIXED_CLEARANCE).toBe(16);
    for (const { name, distance } of forestFixedItemReach()) {
      expect(distance, name).toBeGreaterThanOrEqual(FOREST_FIXED_CLEARANCE);
    }
  });

  it("grows the floor with the stage and never shrinks it below a small clearing", () => {
    expect(forestFloorRadius(1, 1)).toBe(
      FOREST_CLEARING_LAYOUT.floor.minimumRadius
    );
    expect(forestFloorRadius(24, 20)).toBeCloseTo(
      12 + FOREST_CLEARING_LAYOUT.floor.rimPadding
    );
  });
});

describe("Forest clearing layout: two light vectors", () => {
  it("places the fire along its one direction, low and left of the opening view", () => {
    for (const rim of RIMS) {
      const fire = forestFirePosition(rim);
      const placed = forestEdgePlacements(rim).firePit;
      expect(placed.x).toBeCloseTo(fire.x, 9);
      expect(placed.z).toBeCloseTo(fire.z, 9);
      const length = Math.hypot(fire.x, fire.z);
      expect(fire.x / length).toBeCloseTo(FOREST_FIRE_DIRECTION.x, 9);
      expect(fire.z / length).toBeCloseTo(FOREST_FIRE_DIRECTION.z, 9);
    }
    // The opening camera looks from +z toward -z: screen left is -x. The fire
    // sits behind the performer's line, so from the opening view its flames
    // stand in the left of the frame rather than beside the camera.
    expect(FOREST_FIRE_DIRECTION.x).toBeLessThan(-0.8);
    expect(FOREST_FIRE_DIRECTION.z).toBeLessThan(-0.4);
  });

  it("puts the moon high, behind the performer and to the other side", () => {
    const moon = forestMoonDirection();
    expect(moon.length()).toBeCloseTo(1, 9);
    expect(moon.z).toBeLessThan(-0.7);
    expect(moon.x).toBeGreaterThan(0.3);
    expect(Math.sign(moon.x)).toBe(-Math.sign(FOREST_FIRE_DIRECTION.x));
    expect(moon.y).toBeGreaterThan(Math.sin((12 * Math.PI) / 180));
  });

  it("keeps the canopy gap toward the moon clear of great trunks and the fire", () => {
    const moon = forestMoonDirection();
    // A point far along the moon's ray is in the gap; the centre is not.
    expect(forestMoonGapContains(moon.x * 40, moon.z * 40, moon)).toBe(true);
    expect(forestMoonGapContains(0, 0, moon)).toBe(false);
    expect(forestMoonGapContains(-moon.x * 40, -moon.z * 40, moon)).toBe(false);
    for (const tree of FOREST_GREAT_TREES) {
      expect(forestMoonGapContains(tree.x, tree.z, moon), tree.id).toBe(false);
    }
    // The fire and its smoke stay out of it; the lanterns are low enough to
    // stand under the line of sight.
    for (const rim of RIMS) {
      const pit = forestEdgePlacements(rim).firePit;
      expect(forestMoonGapContains(pit.x, pit.z, moon)).toBe(false);
    }
  });

  it("keeps a great trunk straight behind the performer, not the moon", () => {
    const behind = FOREST_GREAT_TREES.filter(
      (tree) => tree.z < 0 && Math.abs(tree.x) < tree.girth * 2
    );
    expect(behind.length).toBeGreaterThan(0);
  });
});
