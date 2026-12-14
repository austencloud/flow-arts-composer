import {
  Color,
  DoubleSide,
  MeshStandardMaterial,
  RepeatWrapping,
  Vector2,
  Vector3,
  type Texture,
  type WebGLProgramParametersWithUniforms,
  ShaderChunk,
} from "three";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";
import { OCEAN_CAUSTIC_GLSL, oceanCausticUniforms } from "./ocean-sunlight";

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
  slab: { color: "#a08b6c", accent: "#86735a", roughness: 0.9, grain: 1.1, mix: 0.4 },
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

/** The light map's state and the shared net, for the sand beyond the map. */
const CAUSTIC_SAND_HEAD = /* glsl */ `
  uniform mat4 uCausticMatrix;
  uniform float uCausticTime;
  uniform float uCausticCoverage;
  uniform vec2 uCausticDrift;
  uniform float uCausticPeriod;
  uniform float uCausticBase;
  uniform float uCausticPeak;
  uniform float uCausticFadeStart;
  ${OCEAN_CAUSTIC_GLSL}
`;

/**
 * Soft sand ripples: crests about 0.6 m apart whose line wanders and breaks,
 * strong in some patches and gone in others. Returns the slope (xy) and how
 * near a crest this point is (z). Where the crests come closer on screen
 * than a few pixels they fade, so they never crawl as the camera moves.
 * Under them, gentle dunes several metres long cross at an angle.
 */
const RIPPLE_GLSL = /* glsl */ `
  vec3 opRipple(vec2 p) {
    float turn = (opFbm(p * 0.045 + 2.0) - 0.5) * 1.6;
    vec2 dir = vec2(cos(0.6 + turn), sin(0.6 + turn));
    float warp = opFbm(p * 0.21 + 9.0) * 7.0 + opFbm(p * 0.7 - 3.0) * 1.2;
    float phase = dot(p, dir) * 10.5 + warp;
    float strength = smoothstep(0.32, 0.68, opFbm(p * 0.08 - 5.0));
    strength *= 1.0 - smoothstep(0.9, 2.6, fwidth(phase));
    float crest = 0.5 + 0.5 * sin(phase);
    vec2 slope = dir * cos(phase) * 0.26 * strength;
    return vec3(slope, (crest - 0.5) * strength);
  }
  vec3 opDune(vec2 p) {
    float turn = (opFbm(p * 0.03 + 7.0) - 0.5) * 1.2;
    vec2 dir = vec2(cos(2.1 + turn), sin(2.1 + turn));
    float phase = dot(p, dir) * 0.9 + opFbm(p * 0.06 + 1.0) * 5.0;
    float amp = 0.45 + 0.55 * opFbm(p * 0.04 - 2.0);
    return vec3(dir * cos(phase) * 0.15 * amp, sin(phase) * amp);
  }
`;

const SAND_NORMAL = /* glsl */ `
  {
    vec2 sandSlope = opRipple(opWorld.xz).xy + opDune(opWorld.xz).xy;
    #ifdef OP_SAND_TEX
      vec2 sandUvA = opWorld.xz / 2.6;
      vec2 sandUvB = mat2(0.8, -0.6, 0.6, 0.8) * opWorld.xz / 4.1 + 0.37;
      float sandPick = smoothstep(0.35, 0.65, opFbm(opWorld.xz * 0.11));
      vec2 grainA = texture2D(uSandNormal, sandUvA).xy * 2.0 - 1.0;
      vec2 grainB = texture2D(uSandNormal, sandUvB).xy * 2.0 - 1.0;
      sandSlope += mix(grainA, grainB, sandPick) * uSandBump;
    #endif
    // Tilt the surface's own world normal by the slope, then back to view.
    vec3 sandWorldNormal = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    sandWorldNormal = normalize(sandWorldNormal + vec3(sandSlope.x, 0.0, sandSlope.y));
    normal = normalize((viewMatrix * vec4(sandWorldNormal, 0.0)).xyz);
  }
`;

/**
 * Sandstone relief for the slabs: shallow pits and grain, and edges broken
 * into chips, as a height in metres turned into a normal by its screen
 * derivatives. Faded out where the drifted sand lies over it.
 */
const SLAB_GLSL = /* glsl */ `
  float opSlabChip(vec2 p, float edge) {
    float ragged = edge + (opNoise(p * 9.0) - 0.5) * 0.22 + (opNoise(p * 23.0) - 0.5) * 0.08;
    return 1.0 - smoothstep(0.04, 0.2, ragged);
  }
  float opSlabHeight(vec2 p, float edge) {
    float grain = (opFbm(p * 6.0) - 0.5) * 0.006 + (opNoise(p * 31.0) - 0.5) * 0.0015;
    float pits = smoothstep(0.68, 0.82, opNoise(p * 13.0 + 3.0)) * 0.004;
    return grain - pits - opSlabChip(p, edge) * 0.012;
  }
`;

const SLAB_NORMAL = /* glsl */ `
  {
    float slabRim = smoothstep(uOpPlazaRadius - 1.8, uOpPlazaRadius, length(opWorld.xz - uOpCentre));
    float slabBare = 1.0 - smoothstep(0.45, 0.8, opFbm(opWorld.xz * 0.7) * 0.8 + slabRim * 0.75);
    float slabH = opSlabHeight(opWorld.xz, vOpEdge) * slabBare;
    vec3 slabDx = dFdx(-vViewPosition);
    vec3 slabDy = dFdy(-vViewPosition);
    vec3 slabR1 = cross(slabDy, normal);
    vec3 slabR2 = cross(normal, slabDx);
    float slabDet = dot(slabDx, slabR1);
    vec3 slabGrad = sign(slabDet) * (dFdx(slabH) * slabR1 + dFdy(slabH) * slabR2);
    normal = normalize(abs(slabDet) * normal - slabGrad * 1.6);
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
 * Water instead of plain fog: the shared model (ocean-water-colour.ts), so
 * the sand, the plaza and the reef all sink into the same blue the open
 * water shows behind them, and the floor never ends in a line.
 */
const WATER_FOG = /* glsl */ `
  gl_FragColor.rgb = oceanWaterApply(gl_FragColor.rgb, opWorld);
`;
/**
 * The boat: only its hull under the water is drawn, so from below it is a
 * dark keel breaking the bright surface, never a sail hanging in the water.
 * Seen from above the surface (the view from straight overhead) it
 * dissolves, the way the shafts do.
 */
const HULL_CUT = /* glsl */ `
  if (opWorld.y > uWaterSurface) discard;
  {
    float hullKeep = 1.0 - smoothstep(uWaterSurface - 1.0, uWaterSurface + 3.0, cameraPosition.y);
    if (hullKeep < 0.999 && opHash(floor(gl_FragCoord.xy)) > hullKeep) discard;
  }
`;
/**
 * The medallion's design at a point (metres from its centre): a compass
 * star of four long and four short points, each split light and dark, on
 * cream, round a blue boss; then a blue ring, a band of running waves, a
 * terracotta ring and a cream border. Bold enough to read at a glance from
 * the default camera. Edges are softened over aa metres.
 */
/**
 * How much of the sunlight's pattern stays on the medallion (1 = all of it).
 * From the default camera the full net of bright lines washed out its star
 * and wave band; eased over the medallion, back to full at its rim, the
 * design reads at a glance while the light keeps moving across it.
 */
export const OCEAN_MOSAIC_CAUSTIC_KEEP = 0.4;
const SPOT_MAP_LINE = "directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;";
/** three's light loop with the light map eased over the medallion. */
export const OCEAN_MOSAIC_LIGHTS = ShaderChunk.lights_fragment_begin.replace(
  SPOT_MAP_LINE,
  `directLight.color = inSpotLightMap
    ? directLight.color * mix(vec3(1.0), spotColor.rgb, mix(${OCEAN_MOSAIC_CAUSTIC_KEEP.toFixed(2)}, 1.0, smoothstep(1.05, 1.6, length(opWorld.xz - uOpCentre))))
    : directLight.color;`
);

const MOSAIC_GLSL = /* glsl */ `
  vec3 opMosaicDesign(vec2 p, float aa) {
    vec3 cream = vec3(0.6, 0.55, 0.44);
    vec3 blue = vec3(0.04, 0.16, 0.42);
    vec3 red = vec3(0.6, 0.2, 0.1);
    vec3 redDark = vec3(0.34, 0.09, 0.05);
    vec3 ochre = vec3(0.74, 0.52, 0.2);
    vec3 ochreDark = vec3(0.44, 0.28, 0.1);
    vec3 ink = vec3(0.1, 0.1, 0.11);
    aa = max(aa, 1e-4);
    float r = length(p);
    float a = atan(p.x, p.y);
    vec3 c = cream;
    // The star's points: a kite from the centre to each tip.
    for (int i = 0; i < 8; i++) {
      float bearing = float(i) * 0.7853982;
      bool long_ = (i - (i / 2) * 2) == 0;
      float tip = long_ ? 1.03 : 0.76;
      float halfWidth = long_ ? 0.28 : 0.18;
      vec2 dir = vec2(sin(bearing), cos(bearing));
      float u = dot(p, dir);
      float v = dot(p, vec2(dir.y, -dir.x));
      float d = max(abs(v) - halfWidth * (1.0 - u / tip), -u);
      float inside = 1.0 - smoothstep(-aa, aa, d);
      float side = smoothstep(-aa, aa, v);
      vec3 point = long_ ? mix(redDark, red, side) : mix(ochreDark, ochre, side);
      // A dark line round each point.
      point = mix(ink, point, smoothstep(-0.035 - aa, -0.035 + aa, -d));
      c = mix(c, point, inside);
    }
    // The boss: blue with an ochre ring.
    c = mix(c, ochre, 1.0 - smoothstep(0.25 - aa, 0.25 + aa, r));
    c = mix(c, blue, 1.0 - smoothstep(0.2 - aa, 0.2 + aa, r));
    // Outer rings and the wave band.
    float band = smoothstep(1.04 - aa, 1.04 + aa, r);
    float t = (r - 1.1) / 0.24;
    float crest = t - (0.5 + 0.32 * sin(a * 14.0 + t * 2.2));
    vec3 waves = mix(cream, blue, smoothstep(-aa * 4.0, aa * 4.0, crest));
    waves = mix(blue, waves, smoothstep(1.1 - aa, 1.1 + aa, r));
    c = mix(c, waves, band);
    c = mix(c, red, smoothstep(1.34 - aa, 1.34 + aa, r));
    c = mix(c, cream, smoothstep(1.39 - aa, 1.39 + aa, r));
    return c;
  }
`;
/** The seabed sinks wholly into the water well before it ends. */
const GROUND_WATER_FOG = /* glsl */ `
  gl_FragColor.rgb = oceanWaterApplyGround(gl_FragColor.rgb, opWorld);
`;

/** World-space mottling every surface shares, tuned by its look. */
function surfaceFragment(kind: OceanSurfaceKind): string {
  const extra =
    kind === "sand"
      ? /* glsl */ `
        // Poly Haven sand sampled in world space, twice at different sizes
        // and turns so its tile never shows, with soft, broken ripples on
        // top: never even stripes.
        #ifdef OP_SAND_TEX
          vec2 sandUvA = opWorld.xz / 2.6;
          vec2 sandUvB = mat2(0.8, -0.6, 0.6, 0.8) * opWorld.xz / 4.1 + 0.37;
          float sandPick = smoothstep(0.35, 0.65, opFbm(opWorld.xz * 0.11));
          vec3 sandTex = mix(texture2D(uSandMap, sandUvA).rgb, texture2D(uSandMap, sandUvB).rgb, sandPick);
          diffuseColor.rgb = sandTex * uSandGain * (0.88 + 0.24 * opFbm(opWorld.xz * 0.06 + 3.0));
        #endif
        float rippleCrest = opRipple(opWorld.xz).z;
        diffuseColor.rgb *= 0.95 + 0.1 * rippleCrest;
        // Dune troughs hold a little darker grit and shell.
        diffuseColor.rgb *= 0.95 + 0.07 * opDune(opWorld.xz).z;
        // Past the light map's edge the sand draws the same caustic net
        // itself, in the map's own coordinates, so the two meet without a
        // seam and the open sand never lies flat and unlit.
        {
          vec4 causticClip = uCausticMatrix * vec4(opWorld, 1.0);
          vec2 causticUv = causticClip.xy / causticClip.w;
          vec2 causticMetres = (causticUv - 0.5) * 2.0 * uCausticCoverage;
          float causticTake = (1.0 - oceanCausticMapKeep(causticUv))
            * oceanCausticReach(causticMetres, uCausticFadeStart);
          if (causticTake > 0.002) {
            float causticSun = oceanCausticLight(causticMetres, uCausticTime, uCausticDrift,
              uCausticPeriod, uCausticBase, uCausticPeak);
            diffuseColor.rgb *= mix(1.0, causticSun, causticTake * 0.7);
          }
        }
        float depth = clamp((uOpGroundY - 0.5 - opWorld.y) / 22.0, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.12, 0.2), depth);
      `
      : kind === "slab"
        ? /* glsl */ `
        // Worn sandstone: warm, banded and mottled slab to slab, pitted,
        // chipped along its edges, a little green algae down in the joints
        // and coralline pink in patches, sand drifted in against the rim.
        float joint = 1.0 - smoothstep(0.0, 0.06, vOpEdge);
        float chipped = opSlabChip(opWorld.xz, vOpEdge);
        float bands = opFbm(vec2(dot(opWorld.xz, vec2(0.8, 0.6)) * 1.7, opWorld.y * 3.0 + vOpTint * 9.0));
        diffuseColor.rgb *= mix(vec3(0.9, 0.93, 0.98), vec3(1.08, 1.02, 0.92), smoothstep(0.3, 0.7, bands));
        diffuseColor.rgb *= 0.9 + 0.2 * opFbm(opWorld.xz * 3.1 + 2.0);
        diffuseColor.rgb *= 1.0 - 0.3 * joint - 0.22 * chipped;
        float coralline = smoothstep(0.64, 0.8, opFbm(opWorld.xz * 0.9 + 4.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.42, 0.46), coralline * 0.45);
        float joints = max(joint, chipped * 0.7);
        float algae = smoothstep(0.42, 0.7, opFbm(opWorld.xz * 2.4 - 9.0)) * joints;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.3, 0.12), algae * 0.75);
        float rim = smoothstep(uOpPlazaRadius - 1.8, uOpPlazaRadius, length(opWorld.xz - uOpCentre));
        float drift = smoothstep(0.38, 0.72, opFbm(opWorld.xz * 0.7) * 0.8 + rim * 0.75 + joint * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.71, 0.6, 0.45) * (0.92 + 0.16 * opNoise(opWorld.xz * 7.0)), drift * 0.9);
        diffuseColor.rgb *= vOpTint;
      `
        : kind === "mosaic"
          ? /* glsl */ `
        // A medallion of stone tesserae laid in rings that follow its
        // circles, each stone one colour from the design at its centre, with
        // grout between. Where the stones are too small on screen to read
        // one by one, the grout fades and the design is drawn smooth, so
        // nothing stair-steps or crawls as the camera moves.
        vec2 local = opWorld.xz - uOpCentre;
        const float TESSERA = 0.075;
        float r = length(local);
        float pixel = max(length(fwidth(local)), 1e-5);
        float ring = floor(r / TESSERA);
        float stones = max(6.0, floor(6.2831853 * (ring + 0.5)));
        float turn = atan(local.x, local.y) / 6.2831853 + 0.5 + opHash(vec2(ring, 4.7));
        float slot = floor(turn * stones);
        vec2 cell = vec2(ring, mod(slot, stones));
        float stoneR = (ring + 0.5) * TESSERA;
        float stoneA = ((slot + 0.5) / stones - 0.5 - opHash(vec2(ring, 4.7))) * 6.2831853;
        // Each stone sits a little off its slot, so the joints wander.
        vec2 nudge = (vec2(opHash(cell), opHash(cell + 7.7)) - 0.5) * 0.16;
        float fr = fract(r / TESSERA) - 0.5 + nudge.x;
        float fa = fract(turn * stones) - 0.5 + nudge.y;
        // Distance to the stone's edge, in metres.
        float toEdge = min((0.5 - abs(fr)) * TESSERA, (0.5 - abs(fa)) * 6.2831853 * max(r, TESSERA) / stones);
        float groutWidth = 0.006;
        float grout = smoothstep(groutWidth - pixel * 0.5, groutWidth + pixel * 0.5, toEdge);
        float small = smoothstep(TESSERA * 0.14, TESSERA * 0.32, pixel);
        grout = mix(grout, 0.86, small);
        vec2 stoneAt = vec2(sin(stoneA), cos(stoneA)) * stoneR;
        vec3 tessera = mix(opMosaicDesign(stoneAt, 0.0), opMosaicDesign(local, pixel * 1.5), small);
        // A little colour and brightness of its own, and a softly domed top.
        tessera *= 0.86 + 0.22 * opHash(cell + 2.2);
        tessera = mix(tessera, tessera.gbr, 0.04 * opHash(cell + 5.1));
        tessera *= mix(1.0, 0.9 + 0.1 * smoothstep(0.0, 0.02, toEdge), 1.0 - small);
        // Centuries under sand: worn a touch towards one grey-cream.
        tessera = mix(tessera, vec3(0.5, 0.48, 0.42), 0.04 + 0.08 * opNoise(local * 3.0 + 5.0));
        // A few single stones and one or two small patches lost to the sand,
        // and a ragged outer edge where the work has broken away.
        float patchLost = smoothstep(0.78, 0.84, opNoise(local * 2.2) * 0.6 + opNoise(local * 0.7 + 3.0) * 0.55);
        float oneLost = step(0.965, opHash(cell + 1.3)) * (1.0 - small);
        float rimEdge = 1.5 + (opNoise(vec2(atan(local.x, local.y) * 2.6, 1.0)) - 0.5) * 0.12;
        float lost = max(max(patchLost, oneLost), smoothstep(rimEdge - pixel, rimEdge + pixel, r));
        vec3 sand = vec3(0.6, 0.51, 0.37) * (0.9 + 0.2 * opNoise(local * 9.0));
        vec3 groutColour = mix(sand * 0.7, vec3(0.28, 0.27, 0.24), 0.55);
        vec3 laidColour = mix(groutColour, tessera, grout);
        diffuseColor.rgb = mix(laidColour, sand, lost);
      `
          : kind === "limestone"
            ? /* glsl */ `
        // Fallen stone of the plaza: coralline pink and green algae where
        // light reaches, darker in the flutes.
        float lime = opFbm(opWorld.xz * 1.6 + opWorld.y * 2.1 + 7.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.42, 0.5), smoothstep(0.6, 0.78, lime) * 0.5);
        float moss = opFbm(opWorld.xz * 2.3 - opWorld.y * 1.7 - 4.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.42, 0.2), smoothstep(0.62, 0.8, moss) * 0.45);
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
  /** The Poly Haven sand (colour and normal), from the near reef file. */
  sand?: { map: Texture; normalMap: Texture | null } | null;
}

/** Brings the sand's dark scan up to a sunlit mid-tone before the light lands. */
const SAND_GAIN = new Vector3(2.35, 2.3, 2.25);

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
  const sandTextures = kind === "sand" ? options.sand ?? null : null;
  if (sandTextures) {
    for (const texture of [sandTextures.map, sandTextures.normalMap]) {
      if (!texture) continue;
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.needsUpdate = true;
    }
    Object.assign(uniforms, {
      uSandMap: { value: sandTextures.map },
      uSandNormal: { value: sandTextures.normalMap ?? sandTextures.map },
      uSandBump: { value: sandTextures.normalMap ? 0.35 : 0 },
      uSandGain: { value: SAND_GAIN.clone() },
    });
  }
  material.userData.oceanUniforms = uniforms;
  const slab = kind === "slab";
  const sand = kind === "sand";
  const hull = kind === "hull";
  const mosaic = kind === "mosaic";
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms, oceanWaterUniforms);
    if (sand) Object.assign(shader.uniforms, oceanCausticUniforms);
    if (look.sway) Object.assign(shader.uniforms, oceanSurgeUniforms);
    if (sandTextures) shader.defines = { ...shader.defines, OP_SAND_TEX: "" };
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
        `#ifdef USE_INSTANCING
          opWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          opWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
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
        ${sand ? "uniform sampler2D uSandMap; uniform sampler2D uSandNormal; uniform float uSandBump; uniform vec3 uSandGain;" : ""}
        ${OCEAN_NOISE_GLSL}
        ${OCEAN_WATER_GLSL}
        ${sand ? RIPPLE_GLSL : ""}
        ${sand ? CAUSTIC_SAND_HEAD : ""}
        ${mosaic ? MOSAIC_GLSL : ""}
        ${slab ? SLAB_GLSL : ""}`
      )
      // The water goes in before the tone map and the output conversion,
      // as the dome's does: three's fog slot comes after both, so straight
      // to the screen (the low tier, no composer) a fully faded distance
      // would be the water's raw linear colour, a dark band at eye level.
      .replace(
        "#include <tonemapping_fragment>",
        `${sand ? GROUND_WATER_FOG : WATER_FOG}\n#include <tonemapping_fragment>`
      )
      .replace("#include <fog_fragment>", "")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        ${hull ? HULL_CUT : ""}`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        ${sand ? SAND_NORMAL : ""}
        ${slab ? SLAB_NORMAL : ""}`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        ${surfaceFragment(kind)}`
      )
      .replace("#include <lights_fragment_begin>", mosaic ? OCEAN_MOSAIC_LIGHTS : "#include <lights_fragment_begin>");
  };
  material.customProgramCacheKey = () => `ocean-plaza-${kind}${sandTextures ? "-tex" : ""}`;
  return material;
}

/** True for surfaces that bend in the surge. */
export function oceanSurfaceSways(kind: OceanSurfaceKind): boolean {
  return LOOKS[kind].sway === true;
}
