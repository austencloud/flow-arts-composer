import {
  DataTexture,
  DynamicDrawUsage,
  InstancedMesh,
  LinearFilter,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
} from "three";

import { AUTUMN_FLOOR_TOP } from "./autumn-floor";

/**
 * A soft shadow at each performer's feet, laid along the low sun.
 *
 * The sun sits 7 degrees up, so it reaches a level floor at a grazing angle
 * and the floor is lit mostly by the sky. A real shadow map takes away only
 * that small share of light, and the worker draws shadow maps on the high
 * tier alone, so a performer on an ordinary desktop stood on the boards with
 * nothing under them. This streak is drawn on every tier: one draw call for
 * the whole cast, dark at the feet and fading out over a few metres toward
 * the camera side, the way a last-sun shadow runs.
 */
export interface AutumnPerformerShadows {
  readonly object: InstancedMesh;
  setPerformers(performers: readonly { x: number; z: number }[]): void;
  setSunDirection(direction: Vector3): void;
  dispose(): void;
}

/** Metres from the feet to where the streak has faded out. */
const SHADOW_LENGTH = 5.2;
/** The streak starts a little behind the heels so the contact pool is whole. */
const SHADOW_BEHIND = 0.32;
const SHADOW_WIDTH = 0.95;
const SHADOW_OPACITY = 0.92;
/** Just above the boards, below anything a performer's feet could touch. */
const SHADOW_HEIGHT = AUTUMN_FLOOR_TOP + 0.004;

function shadowTexture(): DataTexture {
  const width = 32;
  const height = 128;
  const data = new Uint8Array(width * height * 4);
  const feet = SHADOW_BEHIND / (SHADOW_LENGTH + SHADOW_BEHIND);
  for (let row = 0; row < height; row += 1) {
    const v = (row + 0.5) / height;
    const fromFeet = Math.max(0, (v - feet) / (1 - feet));
    // The body's shadow: narrow at the feet, a little wider where the torso
    // and staffs fall, fading to nothing at the far end.
    const along = Math.pow(1 - fromFeet, 1.6) * Math.min(1, v / (feet * 0.9));
    const spread = 0.16 + 0.16 * Math.min(1, fromFeet * 2.2);
    // The dark pool right under the feet that grounds them.
    const pool = Math.exp(-Math.pow((v - feet) / (feet * 0.75), 2));
    for (let column = 0; column < width; column += 1) {
      const u = (column + 0.5) / width - 0.5;
      const across = Math.exp(-Math.pow(u / spread, 2));
      const poolAcross = Math.exp(-Math.pow(u / 0.2, 2));
      const alpha = Math.min(1, along * across + pool * poolAcross);
      // alphaMap reads the green channel; fill all four to be plain.
      data.fill(Math.round(alpha * 255), (row * width + column) * 4, (row * width + column) * 4 + 4);
    }
  }
  const texture = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createAutumnPerformerShadows(options: {
  sunDirection: Vector3;
  performers?: readonly { x: number; z: number }[];
}): AutumnPerformerShadows {
  const geometry = new PlaneGeometry(SHADOW_WIDTH, SHADOW_LENGTH + SHADOW_BEHIND);
  // Flat on the ground, the far end along local +z, the feet near the origin.
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, (SHADOW_LENGTH + SHADOW_BEHIND) / 2 - SHADOW_BEHIND);
  const alphaMap = shadowTexture();
  // The plane's v runs from its far end (0) to its near end (1) after the
  // rotation; flip so the texture's first rows sit at the feet.
  alphaMap.flipY = false;
  alphaMap.repeat.set(1, -1);
  alphaMap.offset.set(0, 1);
  const material = new MeshBasicMaterial({
    name: "Autumn Performer Shadow",
    color: "#120804",
    alphaMap,
    transparent: true,
    opacity: SHADOW_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  let capacity = Math.max(8, options.performers?.length ?? 0);
  let mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = "autumn-performer-shadows";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const holder = new Object3D();
  const sun = options.sunDirection.clone();
  let performers: readonly { x: number; z: number }[] = options.performers ?? [];

  function layOut(): void {
    const away = new Vector3(-sun.x, 0, -sun.z);
    const yaw = away.lengthSq() > 1e-6 ? Math.atan2(away.x, away.z) : 0;
    performers.forEach((performer, index) => {
      holder.position.set(performer.x, SHADOW_HEIGHT, performer.z);
      holder.rotation.set(0, yaw, 0);
      holder.updateMatrix();
      mesh.setMatrixAt(index, holder.matrix);
    });
    mesh.count = performers.length;
    mesh.instanceMatrix.needsUpdate = true;
  }

  const shadows: AutumnPerformerShadows = {
    get object() {
      return mesh;
    },
    setPerformers(next) {
      performers = next.slice();
      if (performers.length > capacity) {
        capacity = Math.max(performers.length, capacity * 2);
        const parent = mesh.parent;
        const grown = new InstancedMesh(geometry, material, capacity);
        grown.name = mesh.name;
        grown.instanceMatrix.setUsage(DynamicDrawUsage);
        grown.frustumCulled = false;
        grown.renderOrder = mesh.renderOrder;
        parent?.remove(mesh);
        mesh.dispose();
        mesh = grown;
        parent?.add(mesh);
      }
      layOut();
    },
    setSunDirection(direction) {
      sun.copy(direction);
      layOut();
    },
    dispose() {
      mesh.parent?.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      alphaMap.dispose();
    },
  };
  layOut();
  return shadows;
}
