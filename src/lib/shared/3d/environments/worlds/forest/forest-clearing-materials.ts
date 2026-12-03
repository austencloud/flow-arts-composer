import {
  Color,
  DoubleSide,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";

/**
 * Runtime shading for the Blender-built clearing
 * (static/models/forest/forest-clearing.glb), found by material name.
 *
 * - Leaves and ferns: alpha-cut sprigs painted by vertex colour; crowns and
 *   fronds stir a little in the clearing's breeze (none with reduced motion).
 * - Bark: the oak bark texture, darkened to old wet bark so the firelit side
 *   reads warm against the moonlit side.
 * - Embers, charred logs and lantern glass glow with the fire's flicker.
 */
export interface ForestClearingMaterials {
  update(
    deltaSeconds: number,
    fireFlicker: number,
    lanternFlicker: number
  ): void;
  setMotionScale(scale: number): void;
  dispose(): void;
}

const WIND_CHUNK = /* glsl */ `
  uniform float uForestTime;
  uniform float uForestWind;
`;

function instanceAwareModel(): string {
  return /* glsl */ `
    mat4 forestModel = modelMatrix;
    #ifdef USE_INSTANCING
      forestModel = modelMatrix * instanceMatrix;
    #endif
  `;
}

function patchSway(
  material: MeshStandardMaterial,
  shared: { time: { value: number }; wind: { value: number } },
  kind: "crown" | "fern"
): void {
  material.side = DoubleSide;
  material.alphaTest = kind === "crown" ? 0.42 : 0;
  material.transparent = false;
  material.vertexColors = true;
  material.roughness = 0.82;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uForestTime = shared.time;
    shader.uniforms.uForestWind = shared.wind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND_CHUNK}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${instanceAwareModel()}
        vec3 forestRoot = forestModel[3].xyz;
        float forestPhase = dot(forestRoot.xz, vec2(0.37, 0.61));
        ${
          kind === "crown"
            ? `float forestReach = smoothstep(0.3, 1.0, position.y);
               float forestSway = sin(uForestTime * 0.8 + forestPhase) * 0.6
                 + sin(uForestTime * 2.1 + forestPhase * 1.7 + position.x * 9.0) * 0.4;
               transformed.x += forestSway * 0.006 * forestReach * uForestWind;
               transformed.z += cos(uForestTime * 0.6 + forestPhase) * 0.004 * forestReach * uForestWind;`
            : `float forestReach = clamp(length(position.xz) / 0.9, 0.0, 1.0);
               float forestSway = sin(uForestTime * 1.3 + forestPhase + position.x * 3.0) * 0.7
                 + sin(uForestTime * 2.9 + forestPhase * 2.3) * 0.3;
               transformed.y += forestSway * 0.025 * forestReach * forestReach * uForestWind;
               transformed.xz += normalize(position.xz + 1e-4) * forestSway * 0.015 * forestReach * uForestWind;`
        }`
      );
  };
  material.customProgramCacheKey = () => `forest-clearing-${kind}-v1`;
  material.needsUpdate = true;
}

function patchMossStone(
  material: MeshStandardMaterial,
  {
    colour = "#6e6a62",
    moss: mossAmount = 0.85,
    key = "moss-stone-v1",
    vertexColours = true,
  } = {}
): void {
  material.vertexColors = vertexColours;
  material.roughness = 1;
  material.metalness = 0;
  material.color = new Color(colour);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vForestUp;
        varying vec3 vForestPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${instanceAwareModel()}
        vForestUp = normalize(mat3(forestModel) * objectNormal).y;
        vForestPos = (forestModel * vec4(position, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vForestUp;
        varying vec3 vForestPos;
        float stoneHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float stoneNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(stoneHash(i), stoneHash(i + vec3(1,0,0)), f.x),
                         mix(stoneHash(i + vec3(0,1,0)), stoneHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(stoneHash(i + vec3(0,0,1)), stoneHash(i + vec3(1,0,1)), f.x),
                         mix(stoneHash(i + vec3(0,1,1)), stoneHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          float speckle = stoneNoise(vForestPos * 26.0);
          float blotch = stoneNoise(vForestPos * 5.0 + 3.0);
          diffuseColor.rgb *= 0.72 + 0.35 * speckle;
          float moss = smoothstep(0.15, 0.7, vForestUp + (blotch - 0.5) * 0.7);
          vec3 mossColour = mix(vec3(0.05, 0.085, 0.03), vec3(0.1, 0.14, 0.045), speckle);
          diffuseColor.rgb = mix(diffuseColor.rgb, mossColour, moss * ${mossAmount.toFixed(2)});
          diffuseColor.rgb *= 0.85 + 0.15 * smoothstep(0.0, 1.0, vForestUp);
        }`
      );
  };
  material.customProgramCacheKey = () => `forest-clearing-${key}`;
  material.needsUpdate = true;
}

function forEachMaterial(
  root: Object3D,
  visit: (material: MeshStandardMaterial, mesh: Mesh) => void
): void {
  const seen = new Set<Material>();
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      if (seen.has(material)) continue;
      seen.add(material);
      if ((material as MeshStandardMaterial).isMeshStandardMaterial) {
        visit(material as MeshStandardMaterial, mesh);
      }
    }
  });
}

export function createForestClearingMaterials(options: {
  clearing: Object3D;
  motionScale?: number;
  shadows: boolean;
}): ForestClearingMaterials {
  const time = { value: 0 };
  const wind = { value: Math.max(0, options.motionScale ?? 1) };
  let motionScale = wind.value;
  const glowing: {
    material: MeshStandardMaterial;
    base: number;
    source: "fire" | "lantern";
  }[] = [];

  forEachMaterial(options.clearing, (material) => {
    switch (material.name) {
      case "Forest_Leaves":
        patchSway(material, { time, wind }, "crown");
        break;
      case "Forest_Fern":
        patchSway(material, { time, wind }, "fern");
        material.roughness = 0.75;
        break;
      case "Forest_Bark":
        // Old bark in the damp night: darker and cooler than the daylight
        // scan, so the fire's warmth on one side is what you notice.
        material.color = new Color("#6f675f");
        material.roughness = 0.95;
        if (material.normalMap) material.normalScale.set(1.4, 1.4);
        break;
      case "Forest_SawnWood":
        material.roughness = 0.82;
        break;
      case "Forest_Stone":
        material.vertexColors = true;
        material.roughness = 0.95;
        material.color = new Color("#8c867c");
        break;
      case "Forest_MossStone":
        // The rim stones: darker, rough, and mossed over their tops, so the
        // lantern catches texture rather than a smooth pale shell.
        patchMossStone(material);
        break;
      case "Forest_CueStone":
        // The flat direction cues: still a shade paler than the rim stones so
        // they read as markers, but weathered stone, not a smooth pale disc.
        patchMossStone(material, {
          colour: "#5f5a52",
          moss: 0.35,
          key: "cue-stone-v1",
          vertexColours: false,
        });
        break;
      case "Forest_Embers":
        material.emissive = new Color("#ff5a14");
        glowing.push({ material, base: 2.6, source: "fire" });
        break;
      case "Forest_Char":
        // Burnt black: the flames, not the logs, are what reads at the fire.
        material.color = new Color("#16110e");
        material.roughness = 1;
        material.emissive = new Color("#ff4a10");
        glowing.push({ material, base: 0.12, source: "fire" });
        break;
      case "Forest_LanternGlass":
        material.emissive = new Color("#ffb45e");
        glowing.push({ material, base: 3.2, source: "lantern" });
        break;
      default:
        break;
    }
  });

  return {
    update(deltaSeconds, fireFlicker, lanternFlicker) {
      time.value += Math.max(0, deltaSeconds) * motionScale;
      for (const entry of glowing) {
        const flicker = entry.source === "fire" ? fireFlicker : lanternFlicker;
        entry.material.emissiveIntensity = entry.base * flicker;
      }
    },
    setMotionScale(scale) {
      motionScale = Math.max(0, scale);
      wind.value = motionScale;
    },
    dispose() {
      glowing.length = 0;
    },
  };
}
