import {
  AdditiveBlending,
  AmbientLight,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Object3D,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from "three";

import type { BlossomSceneConfig } from "../../domain/models/scene-configs";
import type { BlossomRuntimeConfig } from "../../scenes/cherry-blossom/blossom-runtime";
import {
  BLOSSOM_HUNG_LANTERNS,
  BLOSSOM_KEY_LANTERN_INDEX,
  BLOSSOM_KEY_TARGET_HEIGHT,
  BLOSSOM_MOON_DIRECTION,
  BLOSSOM_STONE_LANTERNS,
  BLOSSOM_TERRACE_TOP,
} from "./blossom-garden-layout";
import type { BlossomLanternUniforms } from "./blossom-materials";

/**
 * Lantern light and moonlight for the lifted garden (Jace, 2026-12-02).
 *
 * - The key is a warm spot in the fire box of the stone lantern nearest the
 *   performer, front right of the opening view. It is the scene's one
 *   shadow-casting light, on the high tier only. Its intensity follows the
 *   square of its distance to the terrace centre, so the centre of a large
 *   stage gets the same light as a solo's.
 * - The moon is a cool directional fill and rim from BLOSSOM_MOON_DIRECTION,
 *   the same vector the sky's disc and the pond's glade read.
 * - Other stone lanterns and the hung lanterns get real point lights by tier;
 *   the rest are painted by the surface shaders (uLanterns w > 0).
 *
 * Positions are garden-local: the rig is a child of the garden group.
 */

export interface BlossomLightingRig {
  object: Group;
  key: SpotLight;
  moon: DirectionalLight;
  /** Soft camera-facing glow round every lantern fire. */
  halos: InstancedMesh;
  /** Re-aims the key and moves every lantern light; writes uLanterns. */
  sync(
    stoneFires: readonly Vector3[],
    hungLanterns: readonly Vector3[],
    pathFires?: readonly Vector3[]
  ): void;
  dispose(): void;
}

export interface BlossomLightingOptions {
  config: BlossomSceneConfig;
  runtime: BlossomRuntimeConfig;
  lanterns: BlossomLanternUniforms;
}

/** Illuminance the key puts on the performer, in lux-like three units. */
export const BLOSSOM_KEY_ILLUMINANCE = 5;
const STONE_PAINT = 0.38;
const PATH_PAINT = 0.3;
/** Halo diameters in metres for stone, hung and path lanterns. */
const HALO_SIZE = { stone: 1.5, hung: 1.25, path: 0.7 } as const;
export const BLOSSOM_MAX_HALOS = 48;
const HUNG_PAINT = 0.75;
/** Which stone lanterns get real point lights first (the key has the spot). */
const STONE_LIGHT_ORDER = [1, 3, 2, 5, 4];
const HUNG_LIGHT_ORDER = [0, 1, 3, 2];
export const BLOSSOM_HUNG_LANTERN_SLOT = BLOSSOM_STONE_LANTERNS.length;
export const BLOSSOM_PATH_LANTERN_SLOT =
  BLOSSOM_HUNG_LANTERN_SLOT + BLOSSOM_HUNG_LANTERNS.length;

/**
 * Camera-facing additive glow quads. Each instance's matrix carries the
 * fire's position and the halo's diameter as a uniform scale, so the quad is
 * built in view space and always faces the camera.
 */
function createHalos(): InstancedMesh {
  const material = new ShaderMaterial({
    uniforms: { uColor: { value: new Color("#ffb873") } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float size = length(instanceMatrix[0].xyz);
        vec4 centre = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        centre.xy += position.xy * size;
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        float glow = 0.32 * exp(-d * d * 3.5) + 0.55 * exp(-d * d * 30.0);
        glow *= 1.0 - smoothstep(0.75, 1.0, d);
        gl_FragColor = vec4(uColor * glow, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const halos = new InstancedMesh(new PlaneGeometry(1, 1), material, BLOSSOM_MAX_HALOS);
  halos.name = "blossom-lantern-halos";
  halos.frustumCulled = false;
  halos.renderOrder = 5;
  halos.count = 0;
  return halos;
}

function hungLightCount(tier: BlossomRuntimeConfig["tier"]): number {
  return tier === "high" ? 3 : tier === "medium" ? 1 : 0;
}

export function createBlossomLightingRig(
  options: BlossomLightingOptions
): BlossomLightingRig {
  const { runtime, lanterns } = options;
  const root = new Group();
  root.name = "blossom-lighting";

  const keyTarget = new Object3D();
  keyTarget.name = "blossom-key-target";
  keyTarget.position.set(0, BLOSSOM_TERRACE_TOP + BLOSSOM_KEY_TARGET_HEIGHT - 0.35, 0);
  root.add(keyTarget);
  const key = new SpotLight("#ffb56b", BLOSSOM_KEY_ILLUMINANCE, 0, 1.0, 1.0, 0);
  key.name = "blossom-lantern-key";
  key.target = keyTarget;
  key.castShadow = runtime.effects.shadows;
  key.shadow.mapSize.set(runtime.effects.shadowMapSize, runtime.effects.shadowMapSize);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 4;
  key.shadow.intensity = 0.72;
  key.shadow.camera.near = 0.4;
  root.add(key);

  const moonTarget = new Object3D();
  moonTarget.name = "blossom-moon-target";
  root.add(moonTarget);
  const moonIntensity = (options.config.moonLight?.intensity ?? 3.4) * 0.55;
  const moon = new DirectionalLight("#9fb4e8", moonIntensity);
  moon.name = "blossom-moon-key";
  moon.target = moonTarget;
  moon.castShadow = false;
  moon.position.copy(BLOSSOM_MOON_DIRECTION).multiplyScalar(40);
  root.add(moon);

  const hemisphere = new HemisphereLight(
    "#56698f",
    "#191c16",
    runtime.lights.hemisphere * 0.75
  );
  hemisphere.name = "blossom-hemisphere-light";
  root.add(hemisphere);
  const ambient = new AmbientLight("#4b5d78", 0.05);
  ambient.name = "blossom-ambient-light";
  root.add(ambient);

  const stoneLights = STONE_LIGHT_ORDER.slice(0, runtime.effects.lanternLights).map(
    (index) => {
      const light = new PointLight("#ffa65c", 3, 10, 2);
      light.name = `blossom-lantern-light-${index}`;
      root.add(light);
      return { index, light };
    }
  );
  const hungLights = HUNG_LIGHT_ORDER.slice(0, hungLightCount(runtime.tier)).map(
    (index) => {
      const light = new PointLight("#ffb46e", 7, 10, 2);
      light.name = `blossom-hung-lantern-light-${index}`;
      root.add(light);
      return { index, light };
    }
  );

  const halos = createHalos();
  root.add(halos);
  const haloMatrix = new Matrix4();
  const haloScale = new Vector3();
  const haloRotation = new Matrix4().identity();
  let haloCount = 0;
  function addHalo(at: Vector3, size: number): void {
    if (haloCount >= BLOSSOM_MAX_HALOS) return;
    haloMatrix.copy(haloRotation).scale(haloScale.setScalar(size)).setPosition(at);
    halos.setMatrixAt(haloCount, haloMatrix);
    haloCount += 1;
  }

  function sync(
    stoneFires: readonly Vector3[],
    hungLanterns: readonly Vector3[],
    pathFires: readonly Vector3[] = []
  ): void {
    const keyFire = stoneFires[BLOSSOM_KEY_LANTERN_INDEX];
    if (keyFire) {
      key.position.copy(keyFire);
      // Just in front of the paper, towards the stage.
      key.position.x *= 0.96;
      key.position.z *= 0.96;
      const distance = key.position.distanceTo(keyTarget.position);
      // No distance falloff (decay 0): the ground by the lantern gets no
      // more than the terrace centre, so a large stage reads evenly warm
      // instead of one torch with a hot spot.
      key.intensity = BLOSSOM_KEY_ILLUMINANCE;
      key.shadow.camera.far = distance * 2 + 6;
      key.shadow.camera.updateProjectionMatrix();
    }
    const slots = lanterns.uLanterns.value;
    for (const slot of slots) slot.set(0, -100, 0, 0);
    stoneFires.forEach((fire, index) => {
      const real = stoneLights.some((entry) => entry.index === index);
      slots[index]?.set(fire.x, fire.y, fire.z, real ? 0 : STONE_PAINT);
    });
    for (const { index, light } of stoneLights) {
      const fire = stoneFires[index];
      if (fire) light.position.copy(fire);
    }
    hungLanterns.forEach((lantern, index) => {
      const real = hungLights.some((entry) => entry.index === index);
      slots[BLOSSOM_HUNG_LANTERN_SLOT + index]?.set(
        lantern.x,
        lantern.y,
        lantern.z,
        real ? 0 : HUNG_PAINT
      );
    });
    for (const { index, light } of hungLights) {
      const lantern = hungLanterns[index];
      if (lantern) light.position.copy(lantern);
    }
    pathFires.forEach((fire, index) => {
      slots[BLOSSOM_PATH_LANTERN_SLOT + index]?.set(fire.x, fire.y, fire.z, PATH_PAINT);
    });

    haloCount = 0;
    stoneFires.forEach((fire, index) =>
      addHalo(fire, HALO_SIZE.stone * (BLOSSOM_STONE_LANTERNS[index]?.scale ?? 1))
    );
    hungLanterns.forEach((lantern) => addHalo(lantern, HALO_SIZE.hung));
    pathFires.forEach((fire) => addHalo(fire, HALO_SIZE.path));
    halos.count = haloCount;
    halos.instanceMatrix.needsUpdate = true;
  }

  return {
    object: root,
    key,
    moon,
    halos,
    sync,
    dispose() {
      halos.geometry.dispose();
      (halos.material as ShaderMaterial).dispose();
      halos.dispose();
      key.shadow.map?.dispose();
      key.dispose();
      moon.dispose();
      root.clear();
    },
  };
}

export const BLOSSOM_HUNG_LANTERN_COUNT = BLOSSOM_HUNG_LANTERNS.length;
