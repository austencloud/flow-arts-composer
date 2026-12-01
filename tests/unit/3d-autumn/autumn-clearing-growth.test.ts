import { Group, Matrix4, Object3D, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  getAddedPerformerStageGrowth,
  getCanonicalPerformerStageBounds,
} from "#lib/shared/3d/environments/domain/performer-stage-bounds";
import {
  AUTUMN_CLEARING_LAYOUT,
  AUTUMN_EDGE_NODES,
  AUTUMN_FIXED_CLEARANCE,
  AUTUMN_FLAT_GROUND_RADIUS,
  AUTUMN_HABITAT_SPOTS,
  autumnEdgePlacement,
  autumnFixedItemReach,
  autumnLanternPosts,
} from "#lib/shared/3d/environments/worlds/autumn/autumn-clearing-layout";
import {
  autumnFloorRadius,
  createAutumnFloor,
} from "#lib/shared/3d/environments/worlds/autumn/autumn-floor";
import { placeAutumnEdgeItems } from "#lib/shared/3d/environments/worlds/autumn/autumn-edge-items";

/** The floor radius the worker gives a canonical cast of `count`. */
function floorRadiusForCast(count: number): number {
  const half =
    getCanonicalPerformerStageBounds(count).radius +
    getAddedPerformerStageGrowth(count);
  return autumnFloorRadius(half * 2, half * 2);
}

const RIMS = [3.2, 5, 8, 10.5, 12.5];
const { edge, fixed } = AUTUMN_CLEARING_LAYOUT;

describe("Autumn clearing grows with the cast", () => {
  it("keeps the largest canonical cast inside the space the fixed items leave", () => {
    const solo = floorRadiusForCast(1);
    const largest = floorRadiusForCast(8);
    expect(solo).toBeLessThan(4);
    expect(largest).toBeGreaterThan(solo + 3);
    expect(largest).toBeLessThan(AUTUMN_FIXED_CLEARANCE - 3);
  });

  it("keeps every edge item at its own distance from the rim", () => {
    for (const [id, item] of Object.entries(edge)) {
      if (id === "lanterns") continue;
      for (const rim of RIMS) {
        const at = autumnEdgePlacement(item, rim);
        expect(Math.hypot(at.x, at.z) - rim, `${id} at rim ${rim}`).toBeCloseTo(
          item.rimOffset,
          6
        );
      }
    }
  });

  it("keeps both lantern posts at the string's distance from the rim and its length", () => {
    for (const rim of RIMS) {
      const { start, end } = autumnLanternPosts(rim);
      expect(Math.hypot(...start) - rim).toBeCloseTo(edge.lanterns.rimOffset, 6);
      expect(Math.hypot(...end) - rim).toBeCloseTo(edge.lanterns.rimOffset, 6);
      expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeCloseTo(
        edge.lanterns.span,
        6
      );
    }
  });

  it("moves the Blender edge nodes to their placements", () => {
    const environment = new Group();
    for (const name of Object.values(AUTUMN_EDGE_NODES)) {
      const node = new Object3D();
      node.name = name;
      environment.add(node);
    }
    for (const rim of [3.4, 12.5]) {
      placeAutumnEdgeItems(environment, rim);
      for (const [id, name] of Object.entries(AUTUMN_EDGE_NODES)) {
        const node = environment.getObjectByName(name)!;
        const item = edge[id as keyof typeof AUTUMN_EDGE_NODES];
        expect(Math.hypot(node.position.x, node.position.z) - rim).toBeCloseTo(
          item.rimOffset,
          6
        );
        expect(node.position.y).toBe(0);
      }
    }
  });

  it("keeps the floor's leaf drifts at a fixed distance from the rim", () => {
    const offsets = (width: number) => {
      const floor = createAutumnFloor({ groundY: 0, width, depth: width });
      const leaves = floor.object.getObjectByName("autumn-floor-leaves") as
        | (Object3D & { count: number; getMatrixAt(i: number, m: Matrix4): void })
        | undefined;
      expect(leaves).toBeDefined();
      const matrix = new Matrix4();
      const position = new Vector3();
      const result: number[] = [];
      for (let index = 0; index < leaves!.count; index += 1) {
        leaves!.getMatrixAt(index, matrix);
        position.setFromMatrixPosition(matrix);
        result.push(Math.hypot(position.x, position.z) - floor.radius);
      }
      const radius = floor.radius;
      floor.dispose();
      return { result, radius };
    };
    const small = offsets(6);
    const large = offsets(24);
    expect(large.radius).toBeGreaterThan(small.radius + 8);
    large.result.forEach((offset, index) => {
      expect(offset).toBeCloseTo(small.result[index]!, 4);
    });
  });

  it("keeps every fixed item clear of a 16 m stage radius", () => {
    for (const { name, distance } of autumnFixedItemReach()) {
      expect(distance, name).toBeGreaterThanOrEqual(AUTUMN_FIXED_CLEARANCE);
    }
  });

  it("keeps the ground flat wherever an edge item can stand", () => {
    const furthest = Math.max(
      ...Object.values(edge).map((item) => item.rimOffset)
    );
    expect(12.5 + furthest + 1).toBeLessThanOrEqual(AUTUMN_FLAT_GROUND_RADIUS);
  });

  it("never walks an edge item into a fixed one as the floor grows", () => {
    const fixedPoints = [
      ...fixed.nearTrees.map((tree) => ({
        name: `near tree ${tree.angle}`,
        x: Math.sin((tree.angle * Math.PI) / 180) * tree.radius,
        z: Math.cos((tree.angle * Math.PI) / 180) * tree.radius,
        clear: 2,
      })),
      { name: "great tree", x: fixed.greatTree.x, z: fixed.greatTree.z, clear: 5 },
      { name: "cabin", x: fixed.cabin.x, z: fixed.cabin.z, clear: 7 },
    ];
    const pond = fixed.pond;
    for (let rim = 3.2; rim <= 12.5; rim += 0.5) {
      const spots: { name: string; x: number; z: number }[] = [];
      for (const [id, item] of Object.entries(edge)) {
        if (id === "lanterns") continue;
        const at = autumnEdgePlacement(item, rim);
        spots.push({ name: id, x: at.x, z: at.z });
      }
      const posts = autumnLanternPosts(rim);
      spots.push({ name: "lantern post", x: posts.start[0], z: posts.start[1] });
      spots.push({ name: "lantern post", x: posts.end[0], z: posts.end[1] });
      for (const spot of spots) {
        for (const point of fixedPoints) {
          expect(
            Math.hypot(spot.x - point.x, spot.z - point.z),
            `${spot.name} vs ${point.name} at rim ${rim}`
          ).toBeGreaterThan(point.clear);
        }
        const pondDistance = Math.hypot(
          (spot.x - pond.x) / pond.radiusX,
          (spot.z - pond.z) / pond.radiusZ
        );
        expect(pondDistance, `${spot.name} vs pond at rim ${rim}`).toBeGreaterThan(1.3);
      }
    }
  });

  it("moves the glowing mushrooms with the items they grow on", () => {
    const ring = AUTUMN_HABITAT_SPOTS.find((spot) => spot.id === "champignon")!;
    for (const rim of RIMS) {
      const [x, z] = ring.at(rim);
      expect(Math.hypot(x, z) - rim).toBeCloseTo(edge.fairyRing.rimOffset, 6);
    }
    const roots = AUTUMN_HABITAT_SPOTS.find((spot) => spot.id === "amethyst-roots")!;
    expect(roots.at(3.2)).toEqual(roots.at(12.5));
  });
});
