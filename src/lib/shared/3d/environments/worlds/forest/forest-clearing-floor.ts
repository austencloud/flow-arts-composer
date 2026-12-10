import {
  AlwaysDepth,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
} from "three";

import { FOREST_CLEARING_LAYOUT } from "./forest-clearing-layout";

/**
 * The clearing floor: no deck. Packed earth worn smooth by feet at the centre,
 * pine needles, small cones and moss toward the edges, a few flat stones set
 * flush. All of it is painted in metres, so a larger cast gets a larger
 * clearing of the same earth rather than a stretched one.
 *
 * Two meshes share one shader. The core is opaque and drawn straight after
 * the terrain without a depth test against it, so the old terrain's gentle
 * bumps (a few centimetres) never poke through the earth the performers
 * stand on. A ring beyond it fades the floor into the forest floor around
 * the clearing.
 */
export const FOREST_FLOOR_TOP = 0.02;
/** Render order: sky, then terrain, then this floor, then everything else. */
export const FOREST_TERRAIN_RENDER_ORDER = -2;
export const FOREST_FLOOR_RENDER_ORDER = -1.5;

export interface ForestClearingFloor {
  object: Group;
  readonly rimRadius: number;
  readonly outerRadius: number;
  setRim(rimRadius: number, zOffset: number): void;
  setGroundY(groundY: number): void;
  dispose(): void;
}

const FLOOR_CHUNK = /* glsl */ `
  uniform float uRim;
  uniform float uCore;
  uniform float uOuter;
  varying vec2 vFloor;
  float fHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  vec2 fHash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }
  float fNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x),
               mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fFbm(vec2 p) {
    float total = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      total += fNoise(p) * amplitude;
      p *= 2.07;
      amplitude *= 0.5;
    }
    return total;
  }
  // Needles: short dark strokes, each cell its own direction.
  float fNeedles(vec2 p) {
    vec2 cell = floor(p);
    float strokes = 0.0;
    for (int dx = -1; dx <= 1; dx++) {
      for (int dy = -1; dy <= 1; dy++) {
        vec2 c = cell + vec2(float(dx), float(dy));
        vec2 h = fHash2(c);
        float angle = h.x * 6.2831;
        vec2 dir = vec2(cos(angle), sin(angle));
        vec2 d = p - (c + h);
        float along = dot(d, dir);
        float across = dot(d, vec2(-dir.y, dir.x));
        float s = (1.0 - smoothstep(0.035, 0.07, abs(across))) * (1.0 - smoothstep(0.55, 0.7, abs(along)));
        strokes = max(strokes, s * step(0.25, h.y));
      }
    }
    return strokes;
  }
  // Fallen cones and twigs too small to model: dark ovals with a lit crown.
  vec2 fCones(vec2 p, float density) {
    vec2 cell = floor(p);
    float best = 9.0;
    float id = 0.0;
    for (int dx = -1; dx <= 1; dx++) {
      for (int dy = -1; dy <= 1; dy++) {
        vec2 c = cell + vec2(float(dx), float(dy));
        vec2 h = fHash2(c + 41.0);
        if (h.y > density) continue;
        float angle = h.x * 6.2831;
        vec2 dir = vec2(cos(angle), sin(angle));
        vec2 d = p - (c + h);
        vec2 e = vec2(dot(d, dir), dot(d, vec2(-dir.y, dir.x))) / vec2(0.22, 0.13);
        float dist = length(e) - 1.0;
        if (dist < best) { best = dist; id = h.x; }
      }
    }
    return vec2(best, id);
  }
  // Bump from a height in metres, by screen derivatives (Mikkelsen).
  vec3 fPerturb(vec3 surfPos, vec3 surfNorm, float height, float faceDirection) {
    vec3 sigmaX = dFdx(surfPos);
    vec3 sigmaY = dFdy(surfPos);
    vec3 r1 = cross(sigmaY, surfNorm);
    vec3 r2 = cross(surfNorm, sigmaX);
    float det = dot(sigmaX, r1) * faceDirection;
    vec2 dh = vec2(dFdx(height), dFdy(height));
    vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
    return normalize(abs(det) * surfNorm - grad);
  }
  // Flat stones: a few per square metre band, set flush.
  vec2 fStones(vec2 p) {
    vec2 cell = floor(p);
    float best = 9.0;
    float id = 0.0;
    for (int dx = -1; dx <= 1; dx++) {
      for (int dy = -1; dy <= 1; dy++) {
        vec2 c = cell + vec2(float(dx), float(dy));
        vec2 h = fHash2(c + 17.0);
        if (h.y > 0.16) continue;
        float radius = 0.16 + h.x * 0.18;
        float wobble = fNoise((p - c) * 7.0 + h * 9.0) * 0.06;
        float d = length(p - (c + h)) - radius + wobble;
        if (d < best) { best = d; id = h.x; }
      }
    }
    return vec2(best, id);
  }
`;

function createFloorMaterial(
  uniforms: {
    uRim: { value: number };
    uCore: { value: number };
    uOuter: { value: number };
  },
  fade: boolean
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: fade ? "Forest Clearing Floor Fade" : "Forest Clearing Floor",
    color: new Color("#ffffff"),
    roughness: 0.94,
    transparent: fade,
    depthWrite: !fade,
  });
  if (!fade) {
    material.depthFunc = AlwaysDepth;
  } else {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -4;
    material.polygonOffsetUnits = -4;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = uniforms.uRim;
    shader.uniforms.uCore = uniforms.uCore;
    shader.uniforms.uOuter = uniforms.uOuter;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vFloor;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFloor = position.xy;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FLOOR_CHUNK}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float forestRough = 0.94;
        float forestAlpha = 1.0;
        float forestHeight = 0.0;
        {
          vec2 p = vFloor;
          float r = length(p);
          float edge = r / max(uRim, 0.001);
          // Packed earth, worn paler and smoother where feet go.
          float grain = fFbm(p * 2.3);
          float fine = fNoise(p * 19.0);
          vec3 earth = mix(vec3(0.17, 0.125, 0.085), vec3(0.24, 0.18, 0.125), grain);
          earth *= 0.9 + 0.16 * fine;
          float worn = 1.0 - smoothstep(0.15, 0.95, edge);
          earth = mix(earth, earth * vec3(1.12, 1.08, 1.02), worn * 0.6);
          // Footfall scuffs: faint arcs of paler earth in the worn middle.
          float scuff = smoothstep(0.62, 0.8, fNoise(p * vec2(4.0, 1.2) + grain));
          earth = mix(earth, earth * 1.12, scuff * worn * 0.5);

          // Litter: needles, then moss, thicken from about two-thirds of the
          // way out, past the rim and into the band beyond.
          float litter = smoothstep(0.42, 0.95, edge + (grain - 0.5) * 0.4);
          litter = max(litter, smoothstep(0.25, 0.75, fNoise(p * 0.7 + 4.0)) * 0.55 * smoothstep(0.22, 0.6, edge));
          float needles = fNeedles(p * 7.5) * 0.85 + fNeedles(p * 11.0 + 3.7) * 0.6;
          // Stray needles blown over the packed earth, thinning to the centre.
          float stray = fNeedles(p * 9.0 + 7.1) * smoothstep(0.1, 0.6, edge) * 0.7;
          vec3 strayColour = vec3(0.25, 0.135, 0.06);
          earth = mix(earth, strayColour, stray * (1.0 - litter));
          vec3 needleColour = mix(vec3(0.21, 0.11, 0.055), vec3(0.3, 0.17, 0.08), fNoise(p * 13.0));
          vec3 duff = vec3(0.11, 0.075, 0.05);
          vec3 forestFloor = mix(duff, needleColour, clamp(needles, 0.0, 1.0));
          float mossMask = smoothstep(0.5, 0.74, fFbm(p * 0.9 + 11.0)) * smoothstep(0.62, 1.05, edge);
          vec3 moss = mix(vec3(0.07, 0.12, 0.045), vec3(0.12, 0.18, 0.06), fNoise(p * 9.0));
          forestFloor = mix(forestFloor, moss, mossMask * 0.85);
          vec3 ground = mix(earth, forestFloor, litter);

          // Small cones and twig ends through the litter.
          vec2 cone = fCones(p * 2.6, 0.22 * smoothstep(0.35, 0.9, edge));
          float inCone = 1.0 - smoothstep(-0.15, 0.0, cone.x);
          vec3 coneColour = mix(vec3(0.12, 0.07, 0.035), vec3(0.26, 0.15, 0.07), smoothstep(-1.0, -0.3, cone.x));
          ground = mix(ground, coneColour, inCone);

          // Relief for the firelight to rake across: clods in the earth,
          // needles lying proud, cones and stone edges.
          forestHeight = (fFbm(p * 3.1 + 2.0) - 0.5) * 0.05 * (1.0 - litter * 0.4)
            + fNoise(p * 23.0) * 0.006
            + needles * 0.008 * litter + stray * 0.004
            + max(0.0, -cone.x) * 0.03 * inCone
            + mossMask * fNoise(p * 31.0) * 0.012 * litter;

          // Flat stones set flush, mostly in the outer half of the floor.
          vec2 stone = fStones(p * 1.1);
          float stoneZone = smoothstep(0.35, 0.6, edge) * (1.0 - smoothstep(1.2, 1.5, edge));
          float inStone = (1.0 - smoothstep(-0.02, 0.0, stone.x)) * stoneZone;
          // Dark, weathered stone: coarse grain, lichen flecks and moss over
          // the tops, so it reads as rock rather than a pale smooth tile.
          float stoneGrain = fNoise(p * 31.0);
          vec3 stoneColour = mix(vec3(0.13, 0.125, 0.115), vec3(0.19, 0.18, 0.165), stone.y);
          stoneColour *= 0.7 + 0.45 * stoneGrain * fNoise(p * 9.0 + 2.3);
          float mossTop = smoothstep(0.45, 0.75, fNoise(p * 3.7 + stone.y * 5.0));
          stoneColour = mix(stoneColour, moss, mossTop * 0.75);
          // Moss creeping over the stones' edges.
          stoneColour = mix(stoneColour, moss, smoothstep(-0.07, 0.0, stone.x) * 0.6);
          ground = mix(ground, stoneColour, inStone);
          // Domed, pitted tops: the firelight rakes across them.
          float dome = clamp(-stone.x * 8.0, 0.0, 1.0);
          forestHeight += inStone * (0.035 * sqrt(dome) + 0.012 * stoneGrain);
          float stoneRim = smoothstep(-0.03, 0.0, stone.x) * (1.0 - smoothstep(0.0, 0.03, stone.x)) * stoneZone;
          ground *= 1.0 - stoneRim * 0.55;
          forestRough = mix(mix(0.9, 0.97, litter), 0.96, inStone);

          diffuseColor.rgb = ground;
          if (r > uCore) {
            forestAlpha = 1.0 - smoothstep(uCore, uOuter, r + (fNoise(p * 1.3) - 0.5) * 1.2);
          }
        }
        diffuseColor.a *= forestAlpha;`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = fPerturb(-vViewPosition, normal, forestHeight, faceDirection);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = forestRough;`
      );
  };
  material.customProgramCacheKey = () =>
    fade ? "forest-clearing-floor-fade-v3" : "forest-clearing-floor-v3";
  return material;
}

export function forestFloorCoreRadius(rimRadius: number): number {
  return rimRadius + FOREST_CLEARING_LAYOUT.floor.needleBand;
}

export function forestFloorOuterRadius(rimRadius: number): number {
  return forestFloorCoreRadius(rimRadius) + FOREST_CLEARING_LAYOUT.floor.fade;
}

export function createForestClearingFloor(options: {
  groundY: number;
  rimRadius: number;
  zOffset?: number;
}): ForestClearingFloor {
  const object = new Group();
  object.name = "forest-clearing-floor";
  const uniforms = {
    uRim: { value: options.rimRadius },
    uCore: { value: forestFloorCoreRadius(options.rimRadius) },
    uOuter: { value: forestFloorOuterRadius(options.rimRadius) },
  };

  const coreMaterial = createFloorMaterial(uniforms, false);
  const fadeMaterial = createFloorMaterial(uniforms, true);
  let coreGeometry = new CircleGeometry(uniforms.uCore.value, 160);
  let fadeGeometry = new RingGeometry(
    uniforms.uCore.value - 0.01,
    uniforms.uOuter.value,
    160,
    3
  );
  const core = new Mesh(coreGeometry, coreMaterial);
  core.name = "forest-clearing-floor-core";
  core.rotation.x = -Math.PI / 2;
  core.position.y = FOREST_FLOOR_TOP;
  core.receiveShadow = true;
  core.renderOrder = FOREST_FLOOR_RENDER_ORDER;
  const fade = new Mesh(fadeGeometry, fadeMaterial);
  fade.name = "forest-clearing-floor-fade";
  fade.rotation.x = -Math.PI / 2;
  fade.position.y = FOREST_FLOOR_TOP;
  fade.receiveShadow = true;
  fade.renderOrder = 1;

  const content = new Group();
  content.name = "forest-clearing-floor-content";
  content.add(core, fade);
  content.position.z = options.zOffset ?? 0;
  object.add(content);
  object.position.y = options.groundY;

  return {
    object,
    get rimRadius() {
      return uniforms.uRim.value;
    },
    get outerRadius() {
      return uniforms.uOuter.value;
    },
    setRim(rimRadius, zOffset) {
      content.position.z = zOffset;
      if (Math.abs(rimRadius - uniforms.uRim.value) < 1e-6) return;
      uniforms.uRim.value = rimRadius;
      uniforms.uCore.value = forestFloorCoreRadius(rimRadius);
      uniforms.uOuter.value = forestFloorOuterRadius(rimRadius);
      const previousCore = coreGeometry;
      const previousFade = fadeGeometry;
      coreGeometry = new CircleGeometry(uniforms.uCore.value, 160);
      fadeGeometry = new RingGeometry(
        uniforms.uCore.value - 0.01,
        uniforms.uOuter.value,
        160,
        3
      );
      core.geometry = coreGeometry;
      fade.geometry = fadeGeometry;
      previousCore.dispose();
      previousFade.dispose();
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    dispose() {
      coreGeometry.dispose();
      fadeGeometry.dispose();
      coreMaterial.dispose();
      fadeMaterial.dispose();
      object.clear();
    },
  };
}
