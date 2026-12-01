import {
  Color,
  DoubleSide,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";

import { sampleAutumnLanternFlicker } from "../../scenes/autumn/runtime/lighting/autumn-lantern-flicker";
import type { AutumnSun } from "./autumn-sun";

/**
 * Runtime shading for the Blender-built clearing (static/models/autumn/
 * autumn-clearing.glb), found by material name.
 *
 * - Leaves: the payoff. Light passing through the canopy glows orange, red and
 *   gold where the camera looks toward the sun, brightest on the side of each
 *   crown that faces it (the canopy normals point out from the crown's centre,
 *   authored in Blender). Crowns sway a little.
 * - Bark, logs and roots: grooved bark from noise, no textures.
 * - Terrain and fallen leaves: leaf litter speckle over the authored colours.
 * - Cabin window and porch lamp: warm, the lamp just coming on.
 */
export interface AutumnClearingMaterials {
  update(deltaSeconds: number): void;
  setMotionScale(scale: number): void;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

const NOISE_CHUNK = /* glsl */ `
  float autumnHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float autumnNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(autumnHash(i), autumnHash(i + vec2(1.0, 0.0)), f.x),
               mix(autumnHash(i + vec2(0.0, 1.0)), autumnHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float autumnFbm(vec2 p) {
    float total = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      total += autumnNoise(p) * amplitude;
      p *= 2.03;
      amplitude *= 0.5;
    }
    return total;
  }
`;

interface Shared {
  time: { value: number };
  sunDirection: AutumnSun["direction"];
  sunColor: AutumnSun["color"];
}

function instanceAwareModel(): string {
  return /* glsl */ `
    mat4 autumnModel = modelMatrix;
    #ifdef USE_INSTANCING
      autumnModel = modelMatrix * instanceMatrix;
    #endif
  `;
}

function patchLeaves(material: MeshStandardMaterial, shared: Shared): void {
  material.side = DoubleSide;
  material.alphaTest = 0.42;
  material.transparent = false;
  material.vertexColors = true;
  material.roughness = 0.8;
  material.userData.autumnSunDirection = shared.sunDirection;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAutumnTime = shared.time;
    shader.uniforms.uSunDirection = shared.sunDirection;
    shader.uniforms.uSunColor = shared.sunColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uAutumnTime;
        varying vec3 vAutumnWorld;
        varying vec3 vAutumnNormal;
        varying vec3 vAutumnTint;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${instanceAwareModel()}
        vec3 autumnRoot = autumnModel[3].xyz;
        float autumnPhase = dot(autumnRoot.xz, vec2(0.37, 0.61));
        // Crowns sway a little; the trunk end of each sprig stays put.
        float autumnReach = smoothstep(0.25, 1.0, position.y);
        float autumnSway = sin(uAutumnTime * 0.9 + autumnPhase) * 0.6
          + sin(uAutumnTime * 2.3 + autumnPhase * 1.7 + position.x * 9.0) * 0.4;
        transformed.x += autumnSway * 0.008 * autumnReach;
        transformed.z += cos(uAutumnTime * 0.7 + autumnPhase) * 0.005 * autumnReach;
        // Each tree leans a little toward red, orange or gold.
        float autumnPick = fract(sin(autumnPhase * 12.9898) * 43758.5453);
        vAutumnTint = mix(vec3(1.06, 0.86, 0.8), vec3(0.98, 1.06, 1.1), autumnPick);`
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vAutumnWorld = (autumnModel * vec4(transformed, 1.0)).xyz;
        vAutumnNormal = normalize(mat3(autumnModel) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uSunDirection;
        uniform vec3 uSunColor;
        varying vec3 vAutumnWorld;
        varying vec3 vAutumnNormal;
        varying vec3 vAutumnTint;`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb *= vAutumnTint;`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          vec3 viewToLeaf = normalize(vAutumnWorld - cameraPosition);
          float facingSun = max(dot(viewToLeaf, uSunDirection), 0.0);
          // Light passing through: strongest looking into the sun, brightest
          // on the crown's sun-facing edge, never zero in the crown's depth.
          float through = pow(facingSun, 5.0) * 1.15 + pow(facingSun, 40.0) * 1.4;
          float edge = 0.28 + 0.72 * smoothstep(-0.3, 0.75, dot(normalize(vAutumnNormal), uSunDirection));
          // The band straight behind the performer, up to about ten metres,
          // stays shaded woodland so the trails read against it. The glow
          // keeps the crowns overhead and to either side.
          vec2 fromStage = vAutumnWorld.xz;
          float behind = smoothstep(0.0, 6.0, -fromStage.y);
          float centred = 1.0 - smoothstep(0.22, 0.48, abs(fromStage.x) / max(-fromStage.y, 0.001));
          float low = 1.0 - smoothstep(9.0, 13.0, vAutumnWorld.y);
          float band = behind * centred * low;
          vec3 glow = diffuseColor.rgb * uSunColor * through * edge * 2.6 * (1.0 - 0.85 * band);
          // Deep and rich on the shaded side, not black.
          vec3 depthColor = diffuseColor.rgb * vec3(0.16, 0.07, 0.03) * (1.0 - 0.6 * band);
          totalEmissiveRadiance += glow + depthColor;
        }`
      );
  };
  material.customProgramCacheKey = () => "autumn-clearing-leaves-v2";
  material.needsUpdate = true;
}

function patchBark(material: MeshStandardMaterial, cacheKey: string): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBarkLocal;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBarkLocal = position;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBarkLocal;
        ${NOISE_CHUNK}`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          float around = atan(vBarkLocal.x, vBarkLocal.z);
          vec2 barkUv = vec2(around * 7.0, vBarkLocal.y * 22.0);
          float ridges = autumnFbm(vec2(barkUv.x * 2.2, barkUv.y * 0.35));
          float grooves = smoothstep(0.38, 0.62, ridges);
          diffuseColor.rgb *= 0.55 + 0.6 * grooves;
          float lichen = smoothstep(0.62, 0.8, autumnFbm(barkUv * 0.6 + 7.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.22, 0.12), lichen * 0.45);
        }`
      );
  };
  material.customProgramCacheKey = () => cacheKey;
  material.needsUpdate = true;
}

/**
 * The cabin's sun-facing wall and roof slab catch a little of the last sun.
 * A 7-degree sun through the haze barely lights them, so the catch is added
 * as warm light on faces turned toward the sun.
 */
function patchSunCatch(material: MeshStandardMaterial, shared: Shared, cacheKey: string): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDirection = shared.sunDirection;
    shader.uniforms.uSunColor = shared.sunColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vCatchNormal;`
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        vCatchNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uSunDirection;
        uniform vec3 uSunColor;
        varying vec3 vCatchNormal;`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          float catchSun = smoothstep(0.15, 0.7, dot(normalize(vCatchNormal), uSunDirection));
          totalEmissiveRadiance += diffuseColor.rgb * uSunColor * catchSun * 1.6;
        }`
      );
  };
  material.customProgramCacheKey = () => cacheKey;
  material.needsUpdate = true;
}

function patchGround(material: MeshStandardMaterial): void {
  material.vertexColors = true;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGroundWorld;`
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vGroundWorld;
        ${NOISE_CHUNK}`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec2 p = vGroundWorld.xz;
          float broad = autumnFbm(p * 0.35);
          float fine = autumnFbm(p * 3.1);
          diffuseColor.rgb *= 0.72 + 0.32 * broad + 0.22 * (fine - 0.5);
          // Leaf litter: small leaf-sized cells, each a red, orange, gold or
          // brown leaf, scattered over the soil and moss.
          vec2 cell = floor(p * 5.5);
          vec2 local = fract(p * 5.5) - 0.5;
          float pick = autumnHash(cell);
          float leaf = 1.0 - smoothstep(0.18, 0.36, length(local * vec2(1.0, 1.6) + (pick - 0.5) * 0.3));
          vec3 leafColor = mix(vec3(0.5, 0.13, 0.04), vec3(0.62, 0.36, 0.07), autumnHash(cell + 3.1));
          leafColor = mix(leafColor, vec3(0.28, 0.16, 0.08), step(0.7, autumnHash(cell + 9.4)));
          float density = smoothstep(0.25, 0.75, autumnFbm(p * 0.5 + 4.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, leafColor, leaf * density * step(pick, 0.75) * 0.8);
        }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = 0.92;`
      );
  };
  material.customProgramCacheKey = () => "autumn-clearing-ground-v1";
  material.needsUpdate = true;
}

function forEachMaterial(
  root: Object3D,
  visit: (material: MeshStandardMaterial, mesh: Mesh) => void
): void {
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials as Material[]) {
      if ((material as MeshStandardMaterial).isMeshStandardMaterial) {
        visit(material as MeshStandardMaterial, mesh);
      }
    }
  });
}

const SHADOW_CASTERS = /^(Autumn_GreatTree|Autumn_NearTree|Autumn_Logs|Autumn_Roots|Autumn_Cabin|Autumn_Owl)/;

export function createAutumnClearingMaterials(options: {
  environment: Object3D;
  sun: AutumnSun;
  motionScale: number;
  shadows: boolean;
}): AutumnClearingMaterials {
  const shared: Shared = {
    time: { value: 0 },
    sunDirection: options.sun.direction,
    sunColor: options.sun.color,
  };
  let motionScale = options.motionScale;
  let elapsed = 0;
  const patched = new Set<MeshStandardMaterial>();
  const casters: Object3D[] = [];
  const receivers: Object3D[] = [];
  let lamp: MeshStandardMaterial | null = null;
  let window: MeshStandardMaterial | null = null;

  forEachMaterial(options.environment, (material, mesh) => {
    const ownerName = (() => {
      let current: Object3D | null = mesh;
      while (current && !current.name.startsWith("Autumn_")) {
        current = current.parent;
      }
      return current?.name ?? mesh.name;
    })();
    if (SHADOW_CASTERS.test(ownerName)) casters.push(mesh);
    receivers.push(mesh);
    if (patched.has(material)) return;
    patched.add(material);
    switch (material.name) {
      case "Autumn_Leaves":
        patchLeaves(material, shared);
        break;
      case "Autumn_Litter":
        material.side = DoubleSide;
        material.alphaTest = 0.42;
        material.vertexColors = true;
        material.roughness = 0.9;
        break;
      case "Autumn_Bark":
      case "Autumn_Log":
        patchBark(material, `autumn-clearing-${material.name}-v1`);
        break;
      case "Autumn_Terrain":
        patchGround(material);
        break;
      case "Autumn_Cabin_Logs":
      case "Autumn_Cabin_Roof":
        patchSunCatch(material, shared, `autumn-clearing-${material.name}-sun-v1`);
        break;
      case "Autumn_Cabin_Window":
        material.emissive = new Color("#ff9440");
        material.emissiveIntensity = 5;
        window = material;
        break;
      case "Autumn_Porch_Lamp":
        material.emissive = new Color("#ffb46a");
        material.emissiveIntensity = 3;
        lamp = material;
        break;
      default:
        break;
    }
  });

  function setShadows(enabled: boolean): void {
    for (const mesh of casters) mesh.castShadow = enabled;
    for (const mesh of receivers) mesh.receiveShadow = enabled;
  }
  setShadows(options.shadows);

  return {
    update(deltaSeconds) {
      elapsed += deltaSeconds * motionScale;
      shared.time.value = elapsed;
      const flicker = sampleAutumnLanternFlicker(elapsed);
      if (lamp) lamp.emissiveIntensity = 3 * flicker;
      if (window) window.emissiveIntensity = 5 * (0.97 + 0.03 * flicker);
    },
    setMotionScale(scale) {
      motionScale = Math.max(0, scale);
    },
    setShadows,
    dispose() {
      patched.clear();
      casters.length = 0;
      receivers.length = 0;
    },
  };
}
