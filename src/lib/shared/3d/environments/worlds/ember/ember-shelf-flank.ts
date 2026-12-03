import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type Material,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from "three";

import { createLavaRiverStripGeometry } from "../../scenes/ember/lava-river-geometry";
import {
  EMBER_RIVER_FRAGMENT_SHADER,
  EMBER_RIVER_VERTEX_SHADER,
} from "./ember-shaders";
import {
  EMBER_LAVA_LIGHT_DIRECTION,
  EMBER_RIVER_HALF_WIDTH,
  EMBER_RIVER_POINTS,
} from "./ember-shelf-layout";
import { EMBER_NIGHT } from "./ember-shelf-sky";

/** Authored node names the runtime relies on. */
export const EMBER_FLANK_NAME = "EMBER_Flank";
export const EMBER_RIDGE_NAMES = [
  "EMBER_RidgeNear",
  "EMBER_RidgeMid",
  "EMBER_RidgeFar",
] as const;
/** How much haze sits in front of each ridge: each layer hazier and redder. */
const RIDGE_HAZE = [0.42, 0.62, 0.8];

export interface EmberFlank {
  /** Restores the authored materials and frees what this owner made. */
  dispose(): void;
  update(seconds: number): void;
}

/**
 * Dresses the authored flank and ridges with runtime materials. The flank's
 * COLOR_0 carries its art data (tone, cooling-flow crust, lava light), so the
 * material reads it as data, not as a colour. Direct light fades with distance
 * from the shelf: the lava lights the shelf and its banks, not the whole
 * mountain; far rock is lit by the haze and by its own seams.
 */
export function dressEmberFlank(authored: Object3D, shadows: boolean): EmberFlank {
  const restore: [Mesh, Mesh["material"], boolean, boolean][] = [];
  const owned: Material[] = [];
  const flankMaterial = createFlankMaterial();
  owned.push(flankMaterial);
  authored.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    restore.push([object, object.material, object.castShadow, object.receiveShadow]);
    const owner = object.name || object.parent?.name || "";
    if (owner.startsWith(EMBER_FLANK_NAME)) {
      object.material = flankMaterial;
      object.castShadow = false;
      object.receiveShadow = shadows;
      return;
    }
    const ridgeIndex = EMBER_RIDGE_NAMES.findIndex((name) => owner.startsWith(name));
    if (ridgeIndex >= 0) {
      const haze = RIDGE_HAZE[ridgeIndex]!;
      const material = new MeshBasicMaterial({
        name: `EmberRidge-${ridgeIndex}`,
        color: new Color(EMBER_NIGHT.ridge).lerp(new Color(EMBER_NIGHT.hazeLit), haze * 0.55),
        fog: false,
        side: DoubleSide,
      });
      owned.push(material);
      object.material = material;
      object.castShadow = false;
      object.receiveShadow = false;
      object.renderOrder = -5 + ridgeIndex;
    }
  });
  return {
    update(seconds) {
      const uniforms = flankMaterial.userData.uniforms as
        | { uTime: { value: number } }
        | undefined;
      if (uniforms) uniforms.uTime.value = seconds;
    },
    dispose() {
      for (const [mesh, material, cast, receive] of restore) {
        mesh.material = material;
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
      }
      for (const material of owned) material.dispose();
    },
  };
}

function createFlankMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: "EmberFlank",
    color: "#2c2724",
    roughness: 0.94,
    metalness: 0,
  });
  const uniforms = { uTime: { value: 0 } };
  material.userData.uniforms = uniforms;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 color;
        varying vec4 vEmberData;
        varying vec3 vEmberLocal;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vEmberData = color;
        vEmberLocal = position;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        varying vec4 vEmberData;
        varying vec3 vEmberLocal;
        float fHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float fNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x),
                     mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        // Distance to the nearest edge of a jittered cell: crust plates.
        float fCracks(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          float first = 8.0;
          float second = 8.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 g = vec2(float(x), float(y));
              vec2 o = vec2(fHash(i + g), fHash(i + g + 17.0));
              float d = length(g + o - f);
              if (d < first) { second = first; first = d; }
              else if (d < second) { second = d; }
            }
          }
          return second - first;
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec2 p = vEmberLocal.xz;
          float tone = vEmberData.r;
          float grain = fNoise(p * 0.9) * 0.5 + fNoise(p * 4.1) * 0.3 + fNoise(p * 13.0) * 0.2;
          vec3 basalt = vec3(0.062, 0.056, 0.053);
          vec3 ash = vec3(0.16, 0.145, 0.135);
          diffuseColor.rgb = mix(basalt, ash, clamp(tone * 0.55 + grain * 0.35 - 0.1, 0.0, 1.0));
          // Cooling flows: darker, glassier crust.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.026, 0.026), vEmberData.g * 0.8);
        }`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        {
          // The lava lights the shelf and the river's banks, not the mountain.
          float reach = 1.0 - smoothstep(28.0, 150.0, length(vEmberLocal.xz));
          reflectedLight.directDiffuse *= mix(0.12, 1.0, max(reach, vEmberData.b));
          reflectedLight.directSpecular *= reach;
        }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          vec2 p = vEmberLocal.xz;
          // Red seams between the crust plates of the cooling flows.
          float plates = fCracks(p * 0.16 + vec2(fNoise(p * 0.05) * 1.7));
          float seam = 1.0 - smoothstep(0.02, 0.12, plates);
          float breathe = 0.75 + 0.25 * sin(uTime * 0.35 + fNoise(p * 0.05) * 9.0);
          float heat = smoothstep(0.35, 0.95, vEmberData.g) * seam * breathe;
          totalEmissiveRadiance += vec3(0.95, 0.2, 0.03) * heat * 1.4;
          // The river and the crater light their own banks.
          float bank = vEmberData.b;
          totalEmissiveRadiance += vec3(0.55, 0.13, 0.025) * bank * bank * 0.55;
        }`
      );
  };
  material.customProgramCacheKey = () => "ember-flank-v1";
  return material;
}

export interface EmberRiver {
  object: Group;
  update(deltaSeconds: number): void;
  dispose(): void;
}

/**
 * The lava river: the shared crust-and-crack river shader on a strip laid
 * exactly in the authored gorge. Dark crust plates drift on the bright flow,
 * brightest in the cracks and at the turns; the crust thickens towards the
 * banks and downstream.
 */
export function createEmberRiver(options: {
  longitudinalSegments: number;
  flowSpeed: number;
}): EmberRiver {
  const root = new Group();
  root.name = "EmberLavaRiver";
  const built = createLavaRiverStripGeometry({
    channel: {
      widthScale: 1,
      points: EMBER_RIVER_POINTS.map(({ x, z, y }) => [x, z, y] as [number, number, number]),
    },
    poolPosition: { x: 0, z: 0 },
    groundY: 0,
    width: EMBER_RIVER_HALF_WIDTH * 2,
    terrain: null,
    source: { enabled: false },
    glow: { enabled: false },
    longitudinalSegments: options.longitudinalSegments,
    lateralSegments: 14,
    lightCount: 0,
  });
  const material = new ShaderMaterial({
    name: "EmberLavaRiverMaterial",
    side: DoubleSide,
    depthWrite: true,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uTime: { value: 0 },
      uBaseColor: { value: new Color("#e63c06") },
      uHotColor: { value: new Color("#ffc552") },
      uCrustColor: { value: new Color("#060303") },
      uLeveeColor: { value: new Color("#1d1210") },
      uWarpIntensity: { value: 0.7 },
      uCrustCoverage: { value: 0.62 },
      uEdgeCooling: { value: 0.36 },
      uBankRadiance: { value: 0.55 },
      uMarginFraction: { value: 0.34 },
      uThermalFalloff: { value: 0.55 },
      uCrustGain: { value: 0.12 },
      uGradeRidges: { value: 0.5 },
      uSourceRadiance: { value: 0 },
      uToeStart: { value: 1 - 0.06 },
    },
    vertexShader: EMBER_RIVER_VERTEX_SHADER,
    fragmentShader: EMBER_RIVER_FRAGMENT_SHADER,
  });
  const surface = new Mesh(built.geometry, material);
  surface.name = "EmberLavaRiverSurface";
  surface.userData.tka_camera_collision = false;
  root.add(surface);
  return {
    object: root,
    update(deltaSeconds) {
      material.uniforms.uTime!.value += deltaSeconds * options.flowSpeed * 10;
    },
    dispose() {
      built.geometry.dispose();
      built.ventGeometry?.dispose();
      built.glowGeometry?.dispose();
      material.dispose();
      root.clear();
    },
  };
}

/** The river point the lava's bank light hangs over, lifted over the gorge. */
export function emberBankLightPosition(): Vector3 {
  const target = new Vector3().copy(EMBER_LAVA_LIGHT_DIRECTION).setY(0).normalize();
  let best = EMBER_RIVER_POINTS[0]!;
  let bestDot = -Infinity;
  for (const point of EMBER_RIVER_POINTS) {
    const length = Math.hypot(point.x, point.z);
    if (length > 40) continue;
    const dot = (point.x * target.x + point.z * target.z) / length;
    if (dot > bestDot) {
      bestDot = dot;
      best = point;
    }
  }
  return new Vector3(best.x, best.y + 2.2, best.z);
}
