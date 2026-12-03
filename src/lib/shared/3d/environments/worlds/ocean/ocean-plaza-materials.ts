import {
  Color,
  DoubleSide,
  MeshStandardMaterial,
  Vector2,
  type WebGLProgramParametersWithUniforms,
} from "three";

/**
 * Shading for the sunken plaza. The authored set carries no textures: each
 * named material in ocean-plaza.glb is replaced here by a MeshStandardMaterial
 * whose colour varies with world position (sand ripples, rock grain, coral
 * mottling, algae on the slabs). Sunlight is not painted on: the caustic net
 * is the sun's own light (ocean-sunlight.ts), so it falls on the performer too.
 *
 * Kelp and sea fans bend in one slow surge. Its clock is shared by every
 * swaying material and only advances with motion on.
 */

export type OceanSurfaceKind =
  | "sand"
  | "rock"
  | "limestone"
  | "slab"
  | "mosaic"
  | "coralOrange"
  | "coralPink"
  | "coralViolet"
  | "seaFan"
  | "kelp"
  | "clamShell"
  | "clamMantle"
  | "hull"
  | "ray";

/** Authored material name to surface. */
export const OCEAN_SURFACE_BY_MATERIAL: Readonly<Record<string, OceanSurfaceKind>> = {
  OP_Sand: "sand",
  OP_Rock: "rock",
  OP_Limestone: "limestone",
  OP_CoralOrange: "coralOrange",
  OP_CoralPink: "coralPink",
  OP_CoralViolet: "coralViolet",
  OP_SeaFan: "seaFan",
  OP_Kelp: "kelp",
  OP_ClamShell: "clamShell",
  OP_ClamMantle: "clamMantle",
  OP_BoatHull: "hull",
  OP_RaySkin: "ray",
};

interface SurfaceLook {
  color: string;
  roughness: number;
  /** Second colour the noise mixes towards. */
  accent: string;
  /** Noise frequency per metre and mix amount. */
  grain: number;
  mix: number;
  sway?: boolean;
  doubleSided?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  fog?: boolean;
}

/**
 * Albedos are kept below about 0.6 so sunlit sand lands as a mid-tone once
 * the caustic light has been added, leaving the prop trails the brightest
 * moving thing in frame.
 */
const LOOKS: Record<OceanSurfaceKind, SurfaceLook> = {
  sand: { color: "#9c8565", accent: "#8f7a5c", roughness: 0.96, grain: 0.35, mix: 0.45 },
  rock: { color: "#3d4d48", accent: "#58485a", roughness: 0.92, grain: 0.6, mix: 0.5 },
  limestone: { color: "#999282", accent: "#8f7f86", roughness: 0.88, grain: 1.4, mix: 0.45 },
  slab: { color: "#8c8574", accent: "#6f6a5c", roughness: 0.9, grain: 1.1, mix: 0.4 },
  mosaic: { color: "#a39985", accent: "#8a8170", roughness: 0.75, grain: 2.0, mix: 0.2 },
  coralOrange: { color: "#d9642c", accent: "#f0a050", roughness: 0.8, grain: 3.0, mix: 0.45 },
  coralPink: { color: "#d8708c", accent: "#f2b0b8", roughness: 0.8, grain: 3.0, mix: 0.45 },
  coralViolet: { color: "#8a5cc4", accent: "#c59ae0", roughness: 0.8, grain: 3.0, mix: 0.45 },
  seaFan: { color: "#c2456e", accent: "#e8805a", roughness: 0.8, grain: 2.0, mix: 0.35, sway: true, doubleSided: true },
  kelp: { color: "#6f6a22", accent: "#9a8a30", roughness: 0.65, grain: 0.8, mix: 0.4, sway: true, doubleSided: true, emissive: "#3c3a10", emissiveIntensity: 0.25 },
  clamShell: { color: "#b9b29c", accent: "#8d8f78", roughness: 0.7, grain: 2.5, mix: 0.35 },
  clamMantle: { color: "#2e5cc2", accent: "#33c0b8", roughness: 0.45, grain: 4.0, mix: 0.6, emissive: "#1c3c90", emissiveIntensity: 0.35 },
  hull: { color: "#0b0d10", accent: "#151a1e", roughness: 0.9, grain: 0.5, mix: 0.2, doubleSided: true },
  ray: { color: "#2a2c2e", accent: "#3a3c3a", roughness: 0.7, grain: 1.0, mix: 0.2, doubleSided: true },
};

/** The surge: one slow push and pull every few seconds, shared by all. */
export const oceanSurgeUniforms = {
  uSurgeTime: { value: 0 },
  uSurgeDirection: { value: new Vector2(0.8, -0.6).normalize() },
};

/** Advance the shared surge clock; scaled by motion so reduced motion holds still. */
export function advanceOceanSurge(deltaSeconds: number, motionScale: number): void {
  oceanSurgeUniforms.uSurgeTime.value += deltaSeconds * Math.max(0, motionScale);
}

export const OCEAN_NOISE_GLSL = /* glsl */ `
  float opHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float opNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = opHash(i);
    float b = opHash(i + vec2(1.0, 0.0));
    float c = opHash(i + vec2(0.0, 1.0));
    float d = opHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float opFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += opNoise(p) * a;
      p = r * p * 2.03 + 11.7;
      a *= 0.5;
    }
    return v;
  }
`;

const SURGE_VERTEX = /* glsl */ `
  {
    vec3 base = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
    float height = max(0.0, transformed.y);
    float bend = pow(clamp(height / 5.0, 0.0, 1.0), 1.4) * 5.0;
    float phase = dot(base.xz, uSurgeDirection) * 0.12;
    float surge = sin(uSurgeTime * 0.85 + phase) * 0.6
      + sin(uSurgeTime * 2.1 + phase * 2.3 + transformed.y * 0.7) * 0.12;
    vec3 worldPush = vec3(uSurgeDirection.x, 0.0, uSurgeDirection.y) * surge * bend * 0.09;
    mat3 m3 = mat3(modelMatrix);
    vec3 invScaleSq = vec3(
      1.0 / max(dot(m3[0], m3[0]), 1e-6),
      1.0 / max(dot(m3[1], m3[1]), 1e-6),
      1.0 / max(dot(m3[2], m3[2]), 1e-6)
    );
    transformed += (transpose(m3) * worldPush) * invScaleSq;
  }
`;

/** The blue the water turns where the shelf drops away. */
export const OCEAN_DEEP_WATER = "#0a3352";
/** Ground direction (x, z) of the drop-off: bearing 235 degrees in the build. */
export const OCEAN_DROP_DIRECTION = new Vector2(
  Math.sin((235 * Math.PI) / 180),
  Math.cos((235 * Math.PI) / 180)
);

/**
 * Water instead of plain fog. Below the shelf the water darkens towards the
 * deep, so the drop-off reads as a darker side. Reef rock never quite
 * vanishes: its haze stops short of the water colour, nearer heads sooner,
 * so the reef and arch read as darker shapes and the far heads paler ones.
 */
function waterFog(kind: OceanSurfaceKind): string {
  const cap =
    kind === "rock" ? "mix(0.72, 0.93, smoothstep(28.0, 75.0, vFogDepth))" : "1.0";
  return /* glsl */ `
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      fogFactor = min(fogFactor, ${cap});
      float sink = smoothstep(1.0, 14.0, uOpGroundY - opWorld.y);
      // The side where the shelf drops away is darker water.
      vec2 across = opWorld.xz - uOpCentre;
      float towardsDrop = smoothstep(0.55, 0.95, dot(normalize(across + 1e-4), uOpDropDir))
        * smoothstep(16.0, 40.0, length(across));
      vec3 water = mix(fogColor, uOpDeep, max(sink, towardsDrop * 0.7));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, water, fogFactor);
    #endif
  `;
}

/** World-space mottling every surface shares, tuned by its look. */
function surfaceFragment(kind: OceanSurfaceKind): string {
  const extra =
    kind === "sand"
      ? /* glsl */ `
        // Ripples across the sand, and a deeper blue where the shelf falls away.
        float ripple = sin(dot(opWorld.xz, vec2(0.85, 0.53)) * 7.0 + opFbm(opWorld.xz * 0.6) * 5.0);
        diffuseColor.rgb *= 0.92 + 0.08 * ripple;
        float depth = clamp((uOpGroundY - 0.5 - opWorld.y) / 22.0, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.12, 0.2), depth);
      `
      : kind === "slab"
        ? /* glsl */ `
        // Worn slabs: darker joints, coralline pink and green algae patches,
        // sand drifted in towards the rim.
        float joint = 1.0 - smoothstep(0.0, 0.06, vOpEdge);
        diffuseColor.rgb *= 1.0 - 0.35 * joint;
        float coralline = smoothstep(0.62, 0.78, opFbm(opWorld.xz * 0.9 + 4.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.42, 0.5), coralline * 0.55);
        float algae = smoothstep(0.6, 0.8, opFbm(opWorld.xz * 1.3 - 9.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.42, 0.2), algae * 0.5);
        float rim = smoothstep(uOpPlazaRadius - 1.6, uOpPlazaRadius, length(opWorld.xz - uOpCentre));
        float drift = smoothstep(0.35, 0.75, opFbm(opWorld.xz * 0.7) + rim * 0.55 + joint * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.71, 0.6, 0.45), drift * 0.85);
        diffuseColor.rgb *= vOpTint;
      `
        : kind === "mosaic"
          ? /* glsl */ `
        // The remains of a mosaic: small tesserae in rings round a compass
        // star, many lost to the sand.
        vec2 local = opWorld.xz - uOpCentre;
        // Small stone tesserae laid in staggered rows, like real opus
        // tessellatum, so the grid never reads as screen pixels.
        const float TESSERA = 0.036;
        vec2 q = local / TESSERA;
        float row = floor(q.y);
        q.x += mod(row, 2.0) * 0.5 + (opHash(vec2(row, 3.1)) - 0.5) * 0.3;
        vec2 cell = floor(q);
        vec2 centre = (cell + 0.5) * TESSERA;
        centre.x -= (mod(row, 2.0) * 0.5) * TESSERA;
        float r = length(centre);
        float a = atan(centre.x, centre.y);
        // Uneven, chipped stones: each sits a little off its slot.
        vec2 f = fract(q) - 0.5 + (vec2(opHash(cell), opHash(cell + 7.7)) - 0.5) * 0.14;
        float g = 0.5 - max(abs(f.x), abs(f.y));
        float grout = smoothstep(0.02, 0.1, g);
        // Far away the joints blur into the stone instead of shimmering.
        grout = mix(grout, 0.82, smoothstep(0.18, 0.45, fwidth(q.x)));
        // Whole patches lost to the sand, single stones missing, and a
        // ragged outer edge where the work has broken away.
        float patchLost = smoothstep(0.66, 0.74, opNoise(centre * 2.4) * 0.6 + opNoise(centre * 0.7 + 3.0) * 0.55);
        float oneLost = step(0.93, opHash(cell + 1.3));
        float rimEdge = 1.38 + (opNoise(vec2(a * 2.6, 1.0)) - 0.5) * 0.34 + (opHash(cell) - 0.5) * 0.06;
        float lost = max(max(patchLost, oneLost), step(rimEdge, r));
        float star = abs(cos(a * 4.0));
        float points = step(r / 1.25 - pow(star, 6.0) * 0.85 - 0.12, 0.0);
        float ringA = step(1.12, r) * step(r, 1.22);
        float ringB = step(0.3, r) * step(r, 0.37);
        float waves = step(0.5, sin(a * 18.0 + r * 9.0)) * step(1.22, r) * step(r, 1.4);
        vec3 cream = vec3(0.58, 0.55, 0.47);
        vec3 deep = vec3(0.07, 0.2, 0.4);
        vec3 terracotta = vec3(0.5, 0.2, 0.12);
        vec3 ochre = vec3(0.6, 0.46, 0.25);
        vec3 tessera = cream;
        tessera = mix(tessera, deep, max(ringA, ringB));
        tessera = mix(tessera, terracotta, points);
        tessera = mix(tessera, ochre, waves);
        // Centuries of sand: faded, worn towards one grey-cream.
        float wear = opNoise(centre * 3.0 + 5.0);
        tessera = mix(tessera, vec3(0.5, 0.48, 0.42), 0.04 + 0.14 * wear);
        tessera *= 0.8 + 0.32 * opHash(cell + 2.2);
        vec3 sand = vec3(0.6, 0.51, 0.37) * (0.9 + 0.2 * opNoise(local * 9.0));
        vec3 groutColour = mix(sand * 0.75, vec3(0.3, 0.29, 0.26), 0.5);
        vec3 laidColour = mix(groutColour, tessera, grout);
        diffuseColor.rgb = mix(sand, laidColour, 1.0 - lost);
        r = length(local);
        float edgeSand = smoothstep(1.35, 1.6, r);
        diffuseColor.rgb = mix(diffuseColor.rgb, sand, edgeSand);
      `
          : "";
  return /* glsl */ `
    {
      float grain = opFbm(opWorld.xz * uOpGrain + opWorld.y * uOpGrain * 0.7);
      diffuseColor.rgb = mix(diffuseColor.rgb, uOpAccent, smoothstep(0.35, 0.75, grain) * uOpMix);
      ${extra}
    }
  `;
}

export interface OceanSurfaceOptions {
  /** World y of the plaza's groundY, for the sand's depth tint. */
  groundY?: { value: number };
  plazaRadius?: { value: number };
}

/** One material per surface kind; the plaza floor's two read its radius. */
export function createOceanSurfaceMaterial(
  kind: OceanSurfaceKind,
  options: OceanSurfaceOptions = {}
): MeshStandardMaterial {
  const look = LOOKS[kind];
  const material = new MeshStandardMaterial({
    color: new Color(look.color),
    roughness: look.roughness,
    metalness: 0,
  });
  if (look.doubleSided) material.side = DoubleSide;
  if (look.emissive) {
    material.emissive = new Color(look.emissive);
    material.emissiveIntensity = look.emissiveIntensity ?? 1;
  }
  material.name = `OceanSurface_${kind}`;
  material.userData.oceanSurface = kind;
  const uniforms = {
    uOpAccent: { value: new Color(look.accent) },
    uOpGrain: { value: look.grain },
    uOpMix: { value: look.mix },
    uOpGroundY: options.groundY ?? { value: 0 },
    uOpPlazaRadius: options.plazaRadius ?? { value: 5 },
    uOpCentre: { value: new Vector2(0, 0) },
    uOpDeep: { value: new Color(OCEAN_DEEP_WATER) },
    uOpDropDir: { value: OCEAN_DROP_DIRECTION.clone() },
  };
  material.userData.oceanUniforms = uniforms;
  const slab = kind === "slab";
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    if (look.sway) Object.assign(shader.uniforms, oceanSurgeUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 opWorld;
        ${slab ? "attribute float aEdge; attribute float aTint; varying float vOpEdge; varying float vOpTint;" : ""}
        ${look.sway ? "uniform float uSurgeTime; uniform vec2 uSurgeDirection;" : ""}`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        ${look.sway ? SURGE_VERTEX : ""}
        ${slab ? "vOpEdge = aEdge; vOpTint = aTint;" : ""}`
      )
      .replace(
        "#include <project_vertex>",
        `opWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #include <project_vertex>`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 opWorld;
        ${slab ? "varying float vOpEdge; varying float vOpTint;" : ""}
        uniform vec3 uOpAccent;
        uniform float uOpGrain;
        uniform float uOpMix;
        uniform float uOpGroundY;
        uniform float uOpPlazaRadius;
        uniform vec2 uOpCentre;
        uniform vec3 uOpDeep;
        uniform vec2 uOpDropDir;
        ${OCEAN_NOISE_GLSL}`
      )
      .replace("#include <fog_fragment>", waterFog(kind))
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        ${surfaceFragment(kind)}`
      );
  };
  material.customProgramCacheKey = () => `ocean-plaza-${kind}`;
  return material;
}

/** True for surfaces that bend in the surge. */
export function oceanSurfaceSways(kind: OceanSurfaceKind): boolean {
  return LOOKS[kind].sway === true;
}
