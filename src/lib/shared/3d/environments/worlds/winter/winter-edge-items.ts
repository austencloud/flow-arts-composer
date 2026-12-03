import {
  Color,
  Group,
  PointLight,
  Vector3,
  type Object3D,
} from "three";
import { QualityTier } from "../../../effects/types";
import { VolumetricFireMesh } from "../../../effects/fire/volumetric-fire-mesh";
import { winterEdgeSpots, type WinterEdgeKind } from "./winter-pond-layout";
import { WINTER_FIRE_COLOR } from "./winter-ground-light";

/**
 * The pond's movable pieces: two iron fire baskets with live flames, lanterns
 * on short posts and split-log benches with a blanket. The Blender model
 * carries one template of each, authored about its own origin on flat ground;
 * this clones them onto their spots and moves them out with the rim.
 */

export const WINTER_EDGE_TEMPLATES: Readonly<Record<WinterEdgeKind, string>> = {
  fireBasket: "Winter_Edge_FireBasket",
  lantern: "Winter_Edge_Lantern",
  bench: "Winter_Edge_Bench",
};

/** Where the flame sits above a basket's feet. */
const FLAME_BASE = 0.98;
const FLAME_SIZE = new Vector3(0.62, 1.05, 0.62);
const FIRE_LIGHT_HEIGHT = 1.45;

export interface WinterEdgeItems {
  object: Group;
  /** Fire basket flame positions in world space, two of them. */
  firePositions: Vector3[];
  fireLights: PointLight[];
  setRim(rimRadius: number): void;
  setGroundY(groundY: number): void;
  setSeating(visible: boolean): void;
  update(deltaSeconds: number, motionScale: number): number;
  dispose(): void;
}

export function createWinterEdgeItems(options: {
  environment: Object3D;
  groundY: number;
  rimRadius: number;
  fireTier: QualityTier;
  castShadows: boolean;
}): WinterEdgeItems {
  const object = new Group();
  object.name = "winter-pond-edge";
  object.position.y = options.groundY;
  const templates = new Map<WinterEdgeKind, Object3D>();
  for (const [kind, name] of Object.entries(WINTER_EDGE_TEMPLATES)) {
    const template = options.environment.getObjectByName(name);
    if (!template) continue;
    template.removeFromParent();
    template.position.set(0, 0, 0);
    template.traverse((child) => {
      const mesh = child as Object3D & {
        castShadow?: boolean;
        receiveShadow?: boolean;
      };
      if ("isMesh" in child) {
        mesh.castShadow = options.castShadows;
        mesh.receiveShadow = true;
        // The embers glow under the flame; they must not outshine it.
        const material = (child as Object3D & { material?: { name?: string; emissiveIntensity?: number } }).material;
        if (material?.name === "Basket embers") material.emissiveIntensity = 2.2;
      }
    });
    templates.set(kind as WinterEdgeKind, template);
  }

  const spots = winterEdgeSpots(options.rimRadius);
  const pieces: { node: Object3D; index: number; kind: WinterEdgeKind }[] = [];
  const fires: VolumetricFireMesh[] = [];
  const fireLights: PointLight[] = [];
  const firePositions = [new Vector3(), new Vector3()];
  spots.forEach((spot, index) => {
    const template = templates.get(spot.kind);
    const node = template ? template.clone(true) : new Group();
    node.name = `winter-edge-${spot.kind}-${index}`;
    node.userData.winterEdgeKind = spot.kind;
    node.userData.winterRimOffset = spot.rimOffset;
    object.add(node);
    pieces.push({ node, index, kind: spot.kind });
    if (spot.kind === "fireBasket") {
      const fire = new VolumetricFireMesh({
        preset: "classic",
        qualityTier: options.fireTier,
        boxScale: FLAME_SIZE.clone(),
      });
      fire.name = "winter-basket-flame";
      fire.setIntensity(1.25);
      fire.setTurbulence(1.2);
      fire.setScrollSpeed(1.3);
      fire.setWarp(0.9);
      fire.setErosion(0.42);
      fire.setEmission(2.6);
      fire.setFlameRadius(0.7);
      fire.position.set(0, FLAME_BASE + FLAME_SIZE.y / 2, 0);
      node.add(fire);
      fires.push(fire);
      const light = new PointLight(new Color(WINTER_FIRE_COLOR), 16, 11, 1.6);
      light.name = "winter-basket-light";
      light.position.set(0, FIRE_LIGHT_HEIGHT, 0);
      node.add(light);
      fireLights.push(light);
    }
  });

  let groundY = options.groundY;
  let time = 0;

  function place(rim: number): void {
    const next = winterEdgeSpots(rim);
    let fireIndex = 0;
    for (const piece of pieces) {
      const spot = next[piece.index]!;
      piece.node.position.set(spot.x, 0, spot.z);
      piece.node.rotation.set(0, spot.yaw, 0);
      if (piece.kind === "fireBasket" && fireIndex < 2) {
        firePositions[fireIndex]!.set(spot.x, groundY + FLAME_BASE, spot.z);
        fireIndex += 1;
      }
    }
  }
  place(options.rimRadius);

  return {
    object,
    firePositions,
    fireLights,
    setRim: place,
    setGroundY(next) {
      groundY = next;
      object.position.y = next;
      for (const p of firePositions) p.y = next + FLAME_BASE;
    },
    setSeating(visible) {
      for (const piece of pieces)
        if (piece.kind === "bench") piece.node.visible = visible;
    },
    update(deltaSeconds, motionScale) {
      time += Math.min(Math.max(deltaSeconds, 0), 1 / 15) * motionScale;
      for (const fire of fires) fire.setTime(time);
      // A slow, uneven flicker; held steady with motion off.
      const flicker =
        motionScale > 0
          ? 0.86 +
            0.08 * Math.sin(time * 7.3) +
            0.06 * Math.sin(time * 12.9 + 1.3)
          : 0.92;
      fireLights.forEach((light, i) => {
        light.intensity = 16 * (flicker + (i ? 0.03 * Math.sin(time * 5.1) : 0));
      });
      return flicker;
    },
    dispose() {
      for (const fire of fires) fire.dispose();
      for (const light of fireLights) light.dispose();
      object.clear();
    },
  };
}
