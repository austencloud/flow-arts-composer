import type { Object3D } from "three";

import {
  AUTUMN_CLEARING_LAYOUT,
  AUTUMN_EDGE_NODES,
  autumnEdgePlacement,
} from "./autumn-clearing-layout";

/**
 * Moves the clearing's movable things (the fallen log, the small log, the
 * stump with its owl, the fairy ring) to their places round a floor of the
 * given radius. The Blender model authors each one about its own origin on
 * flat ground; this only sets where it stands and which way it faces.
 */
export function placeAutumnEdgeItems(environment: Object3D, rimRadius: number): void {
  for (const [id, name] of Object.entries(AUTUMN_EDGE_NODES)) {
    const node = environment.getObjectByName(name);
    if (!node) continue;
    const item =
      AUTUMN_CLEARING_LAYOUT.edge[id as keyof typeof AUTUMN_EDGE_NODES];
    const placement = autumnEdgePlacement(item, rimRadius);
    node.position.set(placement.x, 0, placement.z);
    node.rotation.set(0, placement.yaw, 0);
    node.updateMatrixWorld(true);
  }
}
