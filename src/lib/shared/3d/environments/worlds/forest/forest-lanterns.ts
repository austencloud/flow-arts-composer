import { Color, Group, PointLight, Vector3, type Object3D } from "three";

import {
  FOREST_EDGE_NODES,
  FOREST_LANTERN_IDS,
  type ForestGroundPlacement,
} from "./forest-clearing-layout";

/**
 * The three lanterns on shepherd's-crook poles, on the side of the clearing
 * away from the fire: soft warm fill for the performer's far side. Their
 * glass glows in the GLB; here each gets a small light at its glass.
 *
 * As the stage grows the fire moves away from the centre and its light falls
 * off, so the lanterns carry more of the fill: their light grows with their
 * distance from the centre to keep roughly the same fill there.
 */
export interface ForestLanterns {
  object: Group;
  readonly flicker: number;
  place(
    placements: Record<(typeof FOREST_LANTERN_IDS)[number], ForestGroundPlacement>,
    stageCentre: { x: number; z: number }
  ): void;
  setGroundY(groundY: number): void;
  setMotionScale(scale: number): void;
  update(deltaSeconds: number): number;
  dispose(): void;
}

export const FOREST_LANTERN_COLOR = "#ffc27a";
const BASE_INTENSITY = 2.6;
const REFERENCE_DISTANCE = 4.4;

/** Where the glass sits in a lantern's own frame (x along the rim, z away). */
const DEFAULT_GLASS = new Vector3(0, 1.48, -0.35);

export function sampleForestLanternFlicker(time: number, seed: number): number {
  return 0.97 + 0.03 * Math.sin(time * 3.1 + seed) + 0.02 * Math.sin(time * 7.7 + seed * 2.3);
}

export function createForestLanterns(options: {
  clearing: Object3D;
  groundY: number;
  motionScale?: number;
}): ForestLanterns {
  const object = new Group();
  object.name = "forest-lanterns";
  let groundY = options.groundY;
  let motionScale = Math.max(0, options.motionScale ?? 1);
  let elapsed = 0;
  let flicker = 1;

  // The glass anchor authored in the GLB, in the lantern's own frame.
  const glass = FOREST_LANTERN_IDS.map((id) => {
    const anchor = options.clearing.getObjectByName(`${FOREST_EDGE_NODES[id]}_Light`);
    return anchor ? anchor.position.clone() : DEFAULT_GLASS.clone();
  });
  const lights = FOREST_LANTERN_IDS.map((id) => {
    const light = new PointLight(new Color(FOREST_LANTERN_COLOR), BASE_INTENSITY, 0, 2);
    light.name = `forest-${id}-light`;
    light.castShadow = false;
    object.add(light);
    return light;
  });
  const bases = lights.map(() => BASE_INTENSITY);
  const spots: { x: number; y: number; z: number }[] = lights.map(() => ({ x: 0, y: 0, z: 0 }));

  function layout(): void {
    lights.forEach((light, index) => {
      const spot = spots[index]!;
      light.position.set(spot.x, groundY + spot.y, spot.z);
    });
  }

  return {
    object,
    get flicker() {
      return flicker;
    },
    place(placements, centre) {
      FOREST_LANTERN_IDS.forEach((id, index) => {
        const p = placements[id];
        const local = glass[index]!;
        const cos = Math.cos(p.yaw);
        const sin = Math.sin(p.yaw);
        spots[index] = {
          x: p.x + local.x * cos + local.z * sin,
          y: local.y,
          z: p.z - local.x * sin + local.z * cos,
        };
        const distance = Math.hypot(spots[index]!.x - centre.x, spots[index]!.z - centre.z);
        bases[index] =
          BASE_INTENSITY * Math.min(9, Math.max(1, (distance / REFERENCE_DISTANCE) ** 2));
      });
      layout();
    },
    setGroundY(next) {
      groundY = next;
      layout();
    },
    setMotionScale(next) {
      motionScale = Math.max(0, next);
    },
    update(deltaSeconds) {
      elapsed += Math.max(0, deltaSeconds) * motionScale;
      let total = 0;
      lights.forEach((light, index) => {
        const f = motionScale > 0 ? sampleForestLanternFlicker(elapsed, index * 1.9) : 1;
        light.intensity = bases[index]! * f;
        total += f;
      });
      flicker = total / lights.length;
      return flicker;
    },
    dispose() {
      for (const light of lights) light.dispose();
      object.clear();
    },
  };
}
