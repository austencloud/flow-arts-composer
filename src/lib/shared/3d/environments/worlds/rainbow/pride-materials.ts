import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshStandardMaterial,
  ShaderMaterial,
  Vector3,
  type IUniform,
} from "three";
import { PRIDE_HASH_GLSL, PRIDE_SKY_GLSL } from "./pride-world-shaders";

/**
 * Material treatments for the authored lakeside. The model carries plain
 * colours and vertex tints; these add what has to be computed: the sails'
 * glow from their up-lights, wind on cloth, reeds and bunting, wood grain and
 * confetti on the deck, and the haze on the far shore.
 */

type Uniform<T> = IUniform<T>;

/** World-space wind offset, applied after the model matrix so quantised
 * positions in the optimised model never scale the motion. */
function windVertex(amplitude: number, kind: "cloth" | "plant"): string {
  const offset =
    kind === "cloth"
      ? `vec3(sin(uSwayTime * 0.9 + phase) * ${amplitude.toFixed(3)},
              sin(uSwayTime * 1.3 + phase * 1.7) * ${(amplitude * 0.85).toFixed(3)},
              cos(uSwayTime * 0.7 + phase) * ${amplitude.toFixed(3)})`
      : `vec3(sin(uSwayTime * 1.7 + phase) + 0.45 * sin(uSwayTime * 3.1 + phase * 2.3) + 0.6,
              0.0,
              cos(uSwayTime * 1.3 + phase * 1.4) * 0.6) * ${amplitude.toFixed(3)}`;
  return /* glsl */ `
    vec4 prideWorld = modelMatrix * vec4(transformed, 1.0);
    float phase = prideWorld.x * 0.21 + prideWorld.z * 0.17;
    prideWorld.xyz += _sway * ${offset};
    vPrideWorld = prideWorld.xyz;
    vec4 mvPosition = viewMatrix * prideWorld;
    gl_Position = projectionMatrix * mvPosition;
  `;
}

function addWind(
  material: MeshStandardMaterial,
  time: Uniform<number>,
  amplitude: number,
  kind: "cloth" | "plant",
  cacheKey: string,
  extraVertexPars = "",
  extraVertexMain = "",
  fragment?: (shader: { fragmentShader: string }) => void,
  extraUniforms: Record<string, IUniform> = {}
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = time;
    Object.assign(shader.uniforms, extraUniforms);
    shader.vertexShader =
      `uniform float uSwayTime;\nattribute float _sway;\nvarying vec3 vPrideWorld;\n${extraVertexPars}\n` +
      shader.vertexShader
        .replace("#include <project_vertex>", windVertex(amplitude, kind))
        .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
${extraVertexMain}`);
    shader.fragmentShader = `varying vec3 vPrideWorld;\n` + shader.fragmentShader;
    fragment?.(shader);
  };
  material.customProgramCacheKey = () => cacheKey;
}

export interface PrideSailMaterial {
  material: MeshStandardMaterial;
  glowCentre: Uniform<Vector3>;
  upLight: Uniform<Vector3>;
  glowGain: Uniform<number>;
}

/**
 * Thin cloth lit from below. The model's vertex colours carry two cues: red is
 * the distance from the hem (0 at the edge) and green the crease (darker in a
 * fold's valley). The cloth is brightest in its belly on the up-light's side
 * and falls off towards the tips, the hem and the creases; cloth facing the
 * lamp lets more light through than cloth edge-on to it, so the folds show.
 */
export function createPrideSailMaterial(
  colour: Color,
  time: Uniform<number>,
  glow: number
): PrideSailMaterial {
  const material = new MeshStandardMaterial({
    color: colour.clone().multiplyScalar(0.22),
    roughness: 0.82,
    metalness: 0,
    side: DoubleSide,
    vertexColors: true,
  });
  material.name = "PR_SailCloth";
  const glowCentre = { value: new Vector3() };
  const upLight = { value: new Vector3() };
  const glowGain = { value: glow };
  const sailColour = { value: colour.clone() };
  addWind(
    material,
    time,
    0.14,
    "cloth",
    "pride-sail-v2",
    "varying vec3 vSailNormal;",
    `vSailNormal = normalize(mat3(modelMatrix) * objectNormal);`,
    (shader) => {
      shader.fragmentShader =
        `uniform vec3 uGlowCentre;
uniform vec3 uUpLight;
uniform float uGlowGain;
uniform vec3 uSailColour;
varying vec3 vSailNormal;
` +
        shader.fragmentShader
          // The vertex colours are shading cues, not a tint on the cloth.
          .replace("#include <color_fragment>", "")
          .replace(
            "#include <emissivemap_fragment>",
            /* glsl */ `#include <emissivemap_fragment>
          {
            float hem = vColor.r;
            float crease = vColor.g;
            vec3 toLight = uUpLight - vPrideWorld;
            float dl = length(toLight);
            float ref = max(distance(uUpLight, uGlowCentre), 0.5);
            // Inverse-square from the up-light, relative to the belly.
            float fall = clamp((ref * ref) / (dl * dl), 0.18, 1.5);
            float facing = abs(dot(normalize(vSailNormal), toLight / dl));
            float through = 0.22 + 0.78 * facing;
            float edge = mix(0.3, 1.0, smoothstep(0.0, 0.75, hem));
            float glow = (0.06 + 0.94 * fall) * through * edge * crease;
            // A hot core in the belly where the beam passes through the cloth.
            glow += 0.35 * pow(fall, 3.0) * facing * edge;
            diffuseColor.rgb *= edge * crease;
            totalEmissiveRadiance = uSailColour * glow * uGlowGain;
          }`
          );
    },
    {
      uGlowCentre: glowCentre,
      uUpLight: upLight,
      uGlowGain: glowGain,
      uSailColour: sailColour,
    }
  );
  return { material, glowCentre, upLight, glowGain };
}

/** Reeds and grass bend from their roots; bunting flaps on its rope. */
export function addPridePlantWind(
  material: MeshStandardMaterial,
  time: Uniform<number>,
  amplitude: number,
  cacheKey: string
): void {
  material.side = DoubleSide;
  addWind(material, time, amplitude, "plant", cacheKey);
}

/**
 * Plank grain along the boards, a little wear and confetti, all in world
 * metres, so they keep their size however far the deck reaches.
 */
export function addPrideDeckGrain(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 vDeckWorld;\n" +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        /* glsl */ `#include <worldpos_vertex>
        {
          vec4 deckWorld = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            deckWorld = instanceMatrix * deckWorld;
          #endif
          vDeckWorld = (modelMatrix * deckWorld).xyz;
        }`
      );
    shader.fragmentShader =
      `varying vec3 vDeckWorld;\n${PRIDE_HASH_GLSL}\n` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          /* glsl */ `#include <color_fragment>
          {
            vec2 g = vDeckWorld.xz;
            float wobble = sin(g.x * 1.7 + g.y * 13.0) * 0.6 + sin(g.x * 0.37) * 1.3;
            float grain = sin((g.y + wobble * 0.012) * 420.0) * 0.5 + 0.5;
            float fine = prideHash12(floor(vec2(g.x * 3.0, g.y * 140.0)));
            diffuseColor.rgb *= 0.86 + 0.1 * grain + 0.06 * fine;
            // Worn paler where feet go, around the middle of the deck.
            diffuseColor.rgb *= 1.0 + 0.1 * exp(-dot(g, g) * 0.12);
            vec2 cell = floor(g * 7.0);
            float pick = prideHash12(cell);
            if (pick > 0.955) {
              vec2 centre = (cell + 0.25 + 0.5 * vec2(prideHash12(cell + 3.1), prideHash12(cell + 7.7))) / 7.0;
              vec2 offset = g - centre;
              float angle = pick * 40.0;
              offset = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * offset;
              float flake = step(abs(offset.x), 0.011) * step(abs(offset.y), 0.0065);
              float hue = fract(pick * 31.0);
              vec3 confetti = hue < 0.17 ? vec3(0.9, 0.08, 0.12)
                : hue < 0.34 ? vec3(1.0, 0.42, 0.05)
                : hue < 0.5 ? vec3(1.0, 0.8, 0.1)
                : hue < 0.67 ? vec3(0.1, 0.65, 0.25)
                : hue < 0.84 ? vec3(0.12, 0.3, 0.95) : vec3(0.5, 0.18, 0.85);
              diffuseColor.rgb = mix(diffuseColor.rgb, confetti, flake);
            }
          }`
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor - 0.08 * exp(-dot(vDeckWorld.xz, vDeckWorld.xz) * 0.12), 0.0, 1.0);"
        );
  };
  material.customProgramCacheKey = () => "pride-deck-grain-v1";
}

/**
 * The far shore: unlit silhouettes, each layer a little hazier, with the
 * crests catching the warm band. Layer 0 is the tree line.
 */
export function createPrideFarShoreMaterial(
  layer: number,
  sunset: Vector3
): ShaderMaterial {
  const bases = [
    new Color(0.006, 0.008, 0.016),
    new Color(0.018, 0.022, 0.055),
    new Color(0.036, 0.038, 0.095),
    new Color(0.058, 0.052, 0.13),
  ];
  const material = new ShaderMaterial({
    name: `PR_FarShore_${layer}`,
    uniforms: {
      uBase: { value: bases[Math.min(layer, bases.length - 1)]! },
      uCrest: { value: new Color(0.55, 0.2, 0.22).multiplyScalar(0.14 + layer * 0.05) },
      uSunset: { value: sunset.clone() },
      uLayer: { value: layer },
    },
    vertexColors: true,
    side: DoubleSide,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vFarWorld;
      varying float vCrest;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vCrest = color.g;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vFarWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase;
      uniform vec3 uCrest;
      uniform float uLayer;
      varying vec3 vFarWorld;
      varying float vCrest;
      #include <logdepthbuf_pars_fragment>
      ${PRIDE_SKY_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec3 dir = normalize(vFarWorld - cameraPosition);
        float warm = prideWarmth(dir);
        vec3 c = uBase * (0.75 + 0.35 * vCrest);
        c += uCrest * pow(vCrest, 6.0) * (0.25 + 1.6 * warm);
        // Haze towards the horizon colour, more for the further layers.
        vec3 haze = prideSkyBase(vec3(dir.x, 0.02, dir.z));
        c = mix(c, haze, clamp(0.04 + uLayer * 0.24, 0.0, 0.8) * (1.0 - vCrest * 0.25));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return material;
}

/** Soft round glows, sized in metres, for bulbs, camp lights and fireflies. */
export function createPrideHaloMaterial(
  colour: Color,
  sizeMetres: number,
  time?: Uniform<number>
): ShaderMaterial {
  return new ShaderMaterial({
    name: "PR_Halo",
    uniforms: {
      uColour: { value: colour.clone() },
      uSize: { value: sizeMetres },
      uScale: { value: 600 },
      uTime: time ?? { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uSize;
      uniform float uScale;
      uniform float uTime;
      attribute float aPhase;
      varying float vPulse;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * uScale / max(-mv.z, 0.1), 1.0, 26.0);
        float p = 0.5 + 0.5 * sin(uTime * 1.1 + aPhase);
        vPulse = aPhase < 0.0 ? 1.0 : 0.3 + 0.7 * p * p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-d * d * 9.0);
        float glow = exp(-d * d * 2.6) * 0.35;
        float a = (core + glow) * (1.0 - smoothstep(0.85, 1.0, d));
        gl_FragColor = vec4(uColour * a * vPulse, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
