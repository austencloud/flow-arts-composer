import {
  Color,
  DoubleSide,
  MeshStandardMaterial,
  Vector3,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { CLOUD_DECK_Y, TERRACE_FLOOR_TOP } from "./celestial-terrace-layout";

/**
 * Shading shared by every Celestial surface. One sun uniform feeds all of it,
 * so the sky's glow, the haze on the far spires, the cloud tops and the stone
 * all agree on where the light comes from.
 *
 * Colours are linear; each shader ends with three's tone mapping, so the sky
 * and the lit surfaces share one exposure.
 */

/** GLSL value noise and the sky colour for a direction. Needs `uSunDir`. */
export const CELESTIAL_SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
float ctHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float ctNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(ctHash(i), ctHash(i + vec3(1, 0, 0)), f.x),
        mix(ctHash(i + vec3(0, 1, 0)), ctHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(ctHash(i + vec3(0, 0, 1)), ctHash(i + vec3(1, 0, 1)), f.x),
        mix(ctHash(i + vec3(0, 1, 1)), ctHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float ctFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * ctNoise(p);
    p = p * 2.07 + vec3(1.7, 9.2, 3.1);
    amp *= 0.5;
  }
  return sum;
}
// The dawn sky for a view direction: gold at the cloud horizon, pale rose
// above it, deep clear blue overhead. Warmer and brighter toward the sun's
// side of the sky. Below the horizon it is the haze the cloud sea fades into.
vec3 celestialSky(vec3 dir) {
  vec3 sun = normalize(uSunDir);
  float h = dir.y;
  vec2 around = dir.xz / max(length(dir.xz), 1e-4);
  float side = dot(around, normalize(sun.xz)) * 0.5 + 0.5;
  side = side * side * side * side;
  vec3 gold = mix(vec3(0.6, 0.42, 0.4), vec3(1.2, 0.68, 0.34), side);
  vec3 rose = mix(vec3(0.4, 0.31, 0.44), vec3(0.78, 0.47, 0.42), side);
  vec3 upper = vec3(0.17, 0.26, 0.55);
  vec3 zenith = vec3(0.03, 0.07, 0.24);
  float e = max(h, 0.0);
  vec3 c = mix(gold, rose, smoothstep(0.0, 0.06, e));
  c = mix(c, upper, smoothstep(0.05, 0.24, e));
  c = mix(c, zenith, smoothstep(0.2, 0.8, e));
  float below = smoothstep(0.0, -0.25, h);
  c = mix(c, gold * vec3(0.8, 0.8, 0.92), below);
  float facing = max(dot(dir, sun), 0.0);
  c += vec3(1.0, 0.72, 0.38) * (pow(facing, 8.0) * 0.22 + pow(facing, 48.0) * 0.55);
  return c;
}
`;

/** How much the air between the camera and a point hides it. */
export const CELESTIAL_HAZE_GLSL = /* glsl */ `
float celestialHaze(float reach) {
  return 1.0 - exp(-pow(max(reach - 30.0, 0.0) / 330.0, 1.3));
}
// Stone sinking into the cloud deck turns to cloud before its edge shows.
vec3 celestialCloudColour(vec3 dir) {
  vec3 sun = normalize(uSunDir);
  vec2 around = dir.xz / max(length(dir.xz), 1e-4);
  float side = dot(around, normalize(sun.xz)) * 0.5 + 0.5;
  return mix(vec3(0.62, 0.66, 0.86), vec3(1.05, 0.86, 0.78), side * side);
}
vec3 celestialAir(vec3 colour, vec3 worldPos) {
  vec3 toPoint = worldPos - cameraPosition;
  float reach = length(toPoint);
  vec3 dir = toPoint / max(reach, 1e-4);
  float sink = smoothstep(${(CLOUD_DECK_Y + 3).toFixed(1)}, ${(CLOUD_DECK_Y - 7).toFixed(1)}, worldPos.y - uWorldBase);
  colour = mix(colour, celestialCloudColour(dir), sink * 0.92);
  vec3 skyDir = normalize(vec3(dir.x, clamp(dir.y, -0.04, 0.12), dir.z));
  return mix(colour, celestialSky(skyDir), celestialHaze(reach));
}
`;

export interface CelestialSharedUniforms {
  uSunDir: { value: Vector3 };
  /** World height of the terrace's local zero (groundY + worldYOffset). */
  uWorldBase: { value: number };
}

export function createCelestialSharedUniforms(
  sunDirection: Readonly<Vector3>
): CelestialSharedUniforms {
  return {
    uSunDir: { value: new Vector3().copy(sunDirection) },
    uWorldBase: { value: 0 },
  };
}

const WORLD_VARYINGS = /* glsl */ `
varying vec3 vCtWorld;
varying vec3 vCtNormal;
`;

function injectWorldVaryings(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${WORLD_VARYINGS}`)
    .replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
      vCtWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #ifdef USE_INSTANCING
        vCtWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #endif
      vCtNormal = normalize(mat3(modelMatrix) * objectNormal);`
    );
}

function injectAir(shader: WebGLProgramParametersWithUniforms, body = ""): void {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>\n${WORLD_VARYINGS}\nuniform float uWorldBase;\n${CELESTIAL_SKY_GLSL}\n${CELESTIAL_HAZE_GLSL}\n${body}`
    )
    .replace(
      "#include <tonemapping_fragment>",
      `gl_FragColor.rgb = celestialAir(gl_FragColor.rgb, vCtWorld);
      #include <tonemapping_fragment>`
    );
}

/** Joint lines with anti-aliasing: 1 on a joint, 0 on the face. */
const JOINT_GLSL = /* glsl */ `
float ctLine(float coord, float width) {
  float f = abs(fract(coord) - 0.5);
  float w = fwidth(coord);
  float line = 1.0 - smoothstep(0.5 - width - w, 0.5 - width + w, 0.5 - f);
  return line * (1.0 - smoothstep(0.25, 0.5, w));
}
`;

export type CelestialSurface = "stone" | "far" | "marble" | "floor";

export interface CelestialSurfaceOptions {
  shared: CelestialSharedUniforms;
  envMap: Texture | null;
  /** The terrace rim (floor only); the material reads it live. */
  rim?: { value: number };
  /**
   * The palace's hanging lamps in the terrace's local frame (stone only),
   * CELESTIAL_LAMP_SLOTS long; unused slots sit far away.
   */
  lamps?: { value: Vector3[] };
}

/** How many lamps the stone shader lights its arches with. */
export const CELESTIAL_LAMP_SLOTS = 8;

export function createCelestialLampUniform(): { value: Vector3[] } {
  return {
    value: Array.from({ length: CELESTIAL_LAMP_SLOTS }, () => new Vector3(0, -1e4, 0)),
  };
}

function stoneMaterial(options: CelestialSurfaceOptions, far: boolean): MeshStandardMaterial {
  const lamps = options.lamps ?? createCelestialLampUniform();
  const material = new MeshStandardMaterial({
    name: far ? "celestial-far-stone" : "celestial-stone",
    color: far ? new Color(0.8, 0.76, 0.7) : new Color(0.86, 0.79, 0.68),
    roughness: 0.86,
    metalness: 0,
    envMap: options.envMap,
    envMapIntensity: 0.18,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, options.shared, { uLamps: lamps });
    injectWorldVaryings(shader);
    injectAir(
      shader,
      `${JOINT_GLSL}
      uniform vec3 uLamps[${CELESTIAL_LAMP_SLOTS}];
      // Light the stone gets besides sun and sky: warm bounce off the sunlit
      // cloud on the lower courses, and each hanging lamp on the arch round it.
      vec3 ctStoneGlow(vec3 albedo, vec3 p, vec3 n) {
        ${far ? "return vec3(0.0);" : ""}
        float h = p.y - uWorldBase;
        float low = 1.0 - smoothstep(-6.0, 5.0, h);
        float sideways = 0.55 + 0.45 * (1.0 - max(n.y, 0.0));
        vec3 glow = vec3(0.26, 0.15, 0.07) * low * sideways;
        for (int i = 0; i < ${CELESTIAL_LAMP_SLOTS}; i++) {
          vec3 d = p - (uLamps[i] + vec3(0.0, uWorldBase, 0.0));
          float d2 = dot(d, d);
          float facing = max(dot(n, -d * inversesqrt(max(d2, 1e-4))), 0.0);
          glow += vec3(1.0, 0.56, 0.22) * 2.4 * facing / (1.0 + d2 * 1.6);
        }
        return albedo * glow;
      }
      // Ashlar: courses 0.56 m high, blocks 1.15 m long, every other course
      // offset by half a block, each block its own shade of warm white.
      vec3 ctStone(vec3 base, vec3 p, vec3 n) {
        ${far ? "return base * (0.94 + ctNoise(p * 0.05) * 0.12);" : ""}
        float course = p.y / 0.56;
        float row = floor(course);
        float along = abs(n.x) > abs(n.z) ? p.z : p.x;
        float block = along / 1.15 + mod(row, 2.0) * 0.5;
        vec3 id = vec3(row, floor(block), floor(abs(n.x) > abs(n.z) ? p.x : p.z));
        float tone = ctHash(id + 3.1);
        vec3 c = base * (0.94 + tone * 0.08);
        c *= mix(vec3(1.0), vec3(1.03, 0.99, 0.94), ctHash(id + 7.7));
        c *= 0.92 + ctFbm(p * vec3(0.9, 2.4, 0.9)) * 0.14;
        float vertical = 1.0 - smoothstep(0.55, 0.8, abs(n.y));
        float joints = max(ctLine(course, 0.035), ctLine(block, 0.017)) * vertical;
        float slab = max(ctLine(p.x / 1.15, 0.017), ctLine(p.z / 1.15, 0.017)) * (1.0 - vertical);
        // Fine joints fade out before they alias into a brick pattern.
        float near = 1.0 - smoothstep(0.12, 0.4, fwidth(course));
        c *= 1.0 - max(joints, slab) * 0.28 * near;
        // Weathering darkens the lower courses a little.
        c *= 0.9 + 0.1 * smoothstep(-6.0, 6.0, p.y - uWorldBase);
        return c;
      }`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      diffuseColor.rgb = ctStone(diffuseColor.rgb, vCtWorld, normalize(vCtNormal));`
    ).replace(
      "#include <opaque_fragment>",
      `outgoingLight += ctStoneGlow(diffuseColor.rgb, vCtWorld, normalize(vCtNormal));
      #include <opaque_fragment>`
    );
  };
  material.customProgramCacheKey = () => (far ? "celestial-far-stone" : "celestial-stone");
  return material;
}

const MARBLE_GLSL = /* glsl */ `
// Pale marble: cloudy grey-white with thin grey-blue veins that wander.
vec3 ctMarble(vec3 base, vec3 p, vec3 offset) {
  vec3 q = p * 0.55 + offset;
  float warp = ctFbm(q * 0.9) * 3.2;
  float vein = abs(sin((q.x * 0.8 + q.z * 0.45 + q.y * 0.3 + warp) * 2.6));
  float fine = abs(sin((q.x * 0.3 - q.z * 0.9 + warp * 1.7) * 5.1));
  float veins = (1.0 - smoothstep(0.0, 0.07, vein)) * 0.55 + (1.0 - smoothstep(0.0, 0.035, fine)) * 0.3;
  vec3 c = base * (0.93 + ctFbm(q * 0.35) * 0.12);
  return mix(c, base * vec3(0.62, 0.64, 0.7), clamp(veins, 0.0, 1.0) * 0.5);
}
`;

function marbleMaterial(options: CelestialSurfaceOptions): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: "celestial-marble",
    color: new Color(0.84, 0.82, 0.78),
    roughness: 0.42,
    metalness: 0,
    envMap: options.envMap,
    envMapIntensity: 0.35,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, options.shared);
    injectWorldVaryings(shader);
    injectAir(shader, MARBLE_GLSL);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      diffuseColor.rgb = ctMarble(diffuseColor.rgb, vCtWorld, vec3(0.0));`
    );
  };
  material.customProgramCacheKey = () => "celestial-marble";
  return material;
}

/**
 * The terrace floor: polished pale marble in slabs of a constant size, laid
 * in rings round the compass, every ring ending in a band of darker stone. A
 * bigger floor gets more rings, never larger slabs. Worn smooth where people
 * stand, with fine dark joints.
 */
function floorMaterial(options: CelestialSurfaceOptions): MeshStandardMaterial {
  const rim = options.rim ?? { value: 5.2 };
  const material = new MeshStandardMaterial({
    name: "celestial-floor",
    color: new Color(0.74, 0.72, 0.69),
    roughness: 0.64,
    metalness: 0,
    envMap: options.envMap,
    envMapIntensity: 0.3,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, options.shared, { uRim: rim });
    injectWorldVaryings(shader);
    injectAir(
      shader,
      `${MARBLE_GLSL}
      ${JOINT_GLSL}
      uniform float uRim;
      float ctFloorJoint;
      float ctFloorWear;
      vec3 ctFloor(vec3 base, vec3 p) {
        float r = length(p.xz);
        float theta = atan(p.x, p.z) / 6.2831853 + 0.5;
        float ringPos = (r - ${(1.75).toFixed(2)}) / ${(1.6).toFixed(2)};
        float ring = floor(ringPos);
        float inRing = fract(ringPos);
        float band = step(${(1 - 0.32 / 1.6).toFixed(4)}, inRing) * step(0.0, ringPos);
        float mid = ${(1.75).toFixed(2)} + (ring + 0.5) * ${(1.6).toFixed(2)};
        float slabs = max(6.0, floor(6.2831853 * mid / ${(1.15).toFixed(2)} + 0.5));
        if (band > 0.5) slabs = max(8.0, floor(6.2831853 * mid / 0.6 + 0.5));
        if (ringPos < 0.0) { ring = -1.0; slabs = 8.0; }
        float slabCoord = theta * slabs;
        vec3 id = vec3(ring, floor(slabCoord), band);
        vec3 c = ctMarble(base, p, vec3(ctHash(id) * 40.0, 0.0, ctHash(id + 2.3) * 40.0));
        c *= 0.95 + ctHash(id + 5.1) * 0.08;
        c = mix(c, c * vec3(0.5, 0.48, 0.5), band * 0.85);
        // Joints: round each ring and band edge, and across each slab.
        float jr = 1.0 - smoothstep(0.0, 0.012 + fwidth(r), abs(fract(ringPos + 0.5) - 0.5) * ${(1.6).toFixed(2)});
        float jb = 1.0 - smoothstep(0.0, 0.012 + fwidth(r), abs(fract(ringPos + ${(0.32 / 1.6).toFixed(4)} + 0.5) - 0.5) * ${(1.6).toFixed(2)});
        float arc = abs(fract(slabCoord + 0.5) - 0.5) * 6.2831853 * r / slabs;
        float ja = 1.0 - smoothstep(0.0, 0.01 + fwidth(arc) * 1.0, arc);
        if (ringPos < 0.0) { jr = 0.0; jb = 0.0; }
        ctFloorJoint = clamp(max(max(jr, jb), ja), 0.0, 1.0) * (1.0 - smoothstep(0.03, 0.09, fwidth(r)));
        c *= 1.0 - ctFloorJoint * 0.55;
        // Worn: a soft polish where feet go, dust toward the rim.
        float wear = ctFbm(p * 0.6 + 4.0);
        ctFloorWear = wear;
        c *= 0.97 + wear * 0.06;
        float edge = smoothstep(uRim - 1.6, uRim - 0.2, r);
        c *= 1.0 - edge * 0.1;
        c = mix(c, c * vec3(1.02, 0.98, 0.92), edge * 0.5);
        return c;
      }
      `
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = ctFloor(diffuseColor.rgb, vCtWorld);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * (0.8 + ctFloorWear * 0.5), 0.9, ctFloorJoint);`
      )
      .replace(
        "#include <opaque_fragment>",
        `// Toward the low sun the polish catches a broad glare. A soft shoulder
        // holds sunlit marble at a light mid-tone; the shadows, well below
        // it, keep their full depth.
        float ctLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        float ctKnee = 0.36;
        if (ctLum > ctKnee) {
          float over = ctLum - ctKnee;
          outgoingLight *= (ctKnee + over / (1.0 + over / 0.16)) / ctLum;
        }
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => "celestial-floor";
  return material;
}

/** The materials the terrace owns, by surface kind. */
export function createCelestialSurfaceMaterial(
  kind: CelestialSurface,
  options: CelestialSurfaceOptions
): MeshStandardMaterial {
  switch (kind) {
    case "stone":
      return stoneMaterial(options, false);
    case "far":
      return stoneMaterial(options, true);
    case "marble":
      return marbleMaterial(options);
    case "floor":
      return floorMaterial(options);
  }
}

/** Gilded and brass metal: they need the sky's reflection to read as metal. */
export function createCelestialMetal(
  kind: "gold" | "brass" | "far-gold",
  options: CelestialSurfaceOptions
): MeshStandardMaterial {
  const colour =
    kind === "brass" ? new Color(0.78, 0.55, 0.26) : new Color(1.0, 0.74, 0.34);
  const material = new MeshStandardMaterial({
    name: `celestial-${kind}`,
    color: colour,
    roughness: kind === "brass" ? 0.32 : kind === "far-gold" ? 0.45 : 0.24,
    metalness: 1,
    envMap: options.envMap,
    envMapIntensity: 1.1,
    side: DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, options.shared);
    injectWorldVaryings(shader);
    injectAir(shader);
  };
  material.customProgramCacheKey = () => `celestial-metal-air`;
  return material;
}

export { TERRACE_FLOOR_TOP };
