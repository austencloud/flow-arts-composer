import { Color, type MeshStandardMaterial } from "three";
import {
  WINTER_GROUND_LIGHT_GLSL,
  WINTER_SNOW_FRAGMENT_COLOR,
  WINTER_SNOW_FRAGMENT_EMISSIVE,
  WINTER_SNOW_FRAGMENT_SPARKLE,
  type WinterGroundLightUniforms,
} from "./winter-ground-light";

const PATCH_KEY = "winterSnowPatch";

/** Shared world-space varyings for the ground patches. */
export const WINTER_WORLD_VARYINGS_VERTEX = /* glsl */ `
  #include <project_vertex>
  vWinterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vWinterNormal = normalize(mat3(modelMatrix) * objectNormal);
`;

/**
 * Turns the authored snow into blue-hour snow: the lodge's window light laid
 * across it, warm pools by the fire baskets, the trodden path, blue hollows
 * and a sparkle where light grazes it. Idempotent per material.
 */
export function patchWinterSnowMaterial(
  material: MeshStandardMaterial,
  uniforms: WinterGroundLightUniforms
): void {
  if (material.userData[PATCH_KEY]) return;
  material.userData[PATCH_KEY] = true;
  // Lit snow stays a soft mid-tone at blue hour, never white.
  material.color = new Color("#9aa7bd");
  material.roughness = 0.88;
  material.metalness = 0;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWinterWorld;\nvarying vec3 vWinterNormal;"
      )
      .replace("#include <project_vertex>", WINTER_WORLD_VARYINGS_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vWinterWorld;\nvarying vec3 vWinterNormal;\n${WINTER_GROUND_LIGHT_GLSL}`
      )
      .replace("#include <color_fragment>", WINTER_SNOW_FRAGMENT_COLOR)
      .replace("#include <emissivemap_fragment>", WINTER_SNOW_FRAGMENT_EMISSIVE)
      .replace("#include <opaque_fragment>", WINTER_SNOW_FRAGMENT_SPARKLE);
  };
  material.customProgramCacheKey = () => PATCH_KEY;
  material.needsUpdate = true;
}
