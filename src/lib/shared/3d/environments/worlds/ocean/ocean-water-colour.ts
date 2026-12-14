import { Color, Vector2, Vector3 } from "three";

/**
 * The water between the eye and everything it sees. One model for every
 * surface in the scene (reef, plaza, sand, ceiling) and for the open water
 * behind them, so no surface ever ends in a line against the blue:
 *
 * - Colour by direction: one soft gradient with no horizon in it. Pale
 *   turquoise looking up, a clear mid blue at eye level, deeper blue only
 *   when looking well down, and only towards the drop-off deeper still,
 *   with a brighter wash towards the sun.
 * - The ground sinks fully into that colour well before it ends, so sand
 *   never meets water in a line (`oceanWaterApplyGround`).
 * - Colour by distance: each channel fades on its own, red first, so near
 *   things keep their true colours and far ones sink into blue. The first
 *   CLEAR metres are clear water; seeing distance is about thirty metres
 *   for detail and fifty for shapes.
 *
 * Shaders read the camera from three's built-in `cameraPosition`.
 */

/** Clear mid blue at eye level; also the colour built-in fog uses. */
export const OCEAN_WATER_HORIZON = "#3a9ccb";
/** Looking up towards the bright surface. */
export const OCEAN_WATER_UP = "#5cc8d4";
/** Looking down into the water below the shelf. */
export const OCEAN_WATER_DOWN = "#0a2f4e";
/** The deep beyond the drop-off. */
export const OCEAN_WATER_DEEP = "#041c33";
/** The wash of light towards the sun. */
export const OCEAN_WATER_SUN_GLOW = "#a8ecec";

/** Per-channel fade (1/m) once past the clear water, as exp(-(k d)^2). */
export const OCEAN_WATER_EXTINCTION = Object.freeze([0.045, 0.03, 0.025] as const);
/** Metres of clear water in front of the eye before anything fades. */
export const OCEAN_WATER_CLEAR = 9;
/**
 * Ground (sand) is fully the water's colour by GROUND_GONE metres from the
 * eye, starting at GROUND_FADE: the seabed runs to 110 m, so its end is
 * never seen, from any orbit or zoom.
 */
/**
 * The drop-off (scripts/build-ocean-plaza.py): its lip lies DROP_START
 * metres out, within 48 degrees of its bearing, fully from 26 degrees.
 */
const OCEAN_DROP_START = 27;
const OCEAN_DROP_COS_OUTER = Math.cos((48 * Math.PI) / 180);
const OCEAN_DROP_COS_INNER = Math.cos((26.4 * Math.PI) / 180);
/**
 * The lip's sinking acts only on ground at least this far from the eye
 * (metres), in full from the second: the widest orbit stands within 25 m
 * of the performer, on the shelf, and must see sand at its feet.
 */
export const OCEAN_LIP_EYE_NEAR = 10;
export const OCEAN_LIP_EYE_FAR = 22;
export const OCEAN_WATER_GROUND_FADE = 28;
export const OCEAN_WATER_GROUND_GONE = 56;
/**
 * Built-in materials (the performer, the props) use plain exp2 fog; this
 * density matches the model above at the performer's distance.
 */
export const OCEAN_BUILT_IN_FOG_DENSITY = 0.02;

export interface OceanWaterUniforms {
  uWaterHorizon: { value: Color };
  uWaterUp: { value: Color };
  uWaterDown: { value: Color };
  uWaterDeep: { value: Color };
  uWaterSunGlow: { value: Color };
  uWaterSun: { value: Vector3 };
  uWaterDrop: { value: Vector2 };
  uWaterExtinction: { value: Vector3 };
  uWaterClear: { value: number };
  /** World y of the plaza floor and of the surface; set by the world each frame. */
  uWaterGround: { value: number };
  uWaterSurface: { value: number };
}

/**
 * One set for the page: materials are cached with their models across
 * visits, so the world updates these values rather than swapping objects.
 */
export const oceanWaterUniforms: OceanWaterUniforms = {
  uWaterHorizon: { value: new Color(OCEAN_WATER_HORIZON) },
  uWaterUp: { value: new Color(OCEAN_WATER_UP) },
  uWaterDown: { value: new Color(OCEAN_WATER_DOWN) },
  uWaterDeep: { value: new Color(OCEAN_WATER_DEEP) },
  uWaterSunGlow: { value: new Color(OCEAN_WATER_SUN_GLOW) },
  uWaterSun: { value: new Vector3(0, 1, 0) },
  uWaterDrop: {
    value: new Vector2(Math.sin((235 * Math.PI) / 180), Math.cos((235 * Math.PI) / 180)),
  },
  uWaterExtinction: { value: new Vector3(...OCEAN_WATER_EXTINCTION) },
  uWaterClear: { value: OCEAN_WATER_CLEAR },
  uWaterGround: { value: 0 },
  uWaterSurface: { value: 12 },
};

export const OCEAN_WATER_GLSL = /* glsl */ `
  uniform vec3 uWaterHorizon;
  uniform vec3 uWaterUp;
  uniform vec3 uWaterDown;
  uniform vec3 uWaterDeep;
  uniform vec3 uWaterSunGlow;
  uniform vec3 uWaterSun;
  uniform vec2 uWaterDrop;
  uniform vec3 uWaterExtinction;
  uniform float uWaterClear;
  uniform float uWaterGround;
  uniform float uWaterSurface;

  // The open water's colour along a direction (unit, world space): one soft
  // gradient, no band at eye level.
  vec3 oceanWaterColour(vec3 dir) {
    float h = dir.y;
    vec3 c = mix(uWaterHorizon, uWaterUp, smoothstep(-0.04, 0.62, h));
    // Deeper only well below eye level...
    c = mix(c, uWaterDown, smoothstep(0.12, 0.65, -h));
    // ...and deeper still only low down towards the drop-off.
    float drop = smoothstep(0.45, 0.95, dot(normalize(dir.xz + 1e-4), uWaterDrop))
      * smoothstep(-0.04, -0.3, h);
    c = mix(c, uWaterDeep, drop * 0.75);
    float sun = max(dot(dir, uWaterSun), 0.0);
    c += uWaterSunGlow * (pow(sun, 6.0) * 0.3 + pow(sun, 48.0) * 0.25);
    return c;
  }

  // How much of each channel survives the water between the eye and a point.
  vec3 oceanWaterTransmission(vec3 world) {
    vec3 ray = world - cameraPosition;
    float d = length(ray);
    // Above the surface only the underwater part of the sight line counts.
    float wet = 1.0;
    if (cameraPosition.y > uWaterSurface) {
      wet = clamp((uWaterSurface - world.y) / max(cameraPosition.y - world.y, 1e-3), 0.0, 1.0);
    }
    float through = max(d * wet - uWaterClear, 0.0);
    vec3 k = uWaterExtinction * through;
    return exp(-k * k);
  }

  vec3 oceanWaterBehind(vec3 world) {
    vec3 ray = world - cameraPosition;
    vec3 dir = ray / max(length(ray), 1e-4);
    vec3 water = oceanWaterColour(dir);
    // Below the shelf the water darkens towards the deep.
    return mix(water, uWaterDeep, smoothstep(1.0, 16.0, uWaterGround - world.y) * 0.75);
  }

  vec3 oceanWaterApply(vec3 colour, vec3 world) {
    vec3 t = oceanWaterTransmission(world);
    return colour * t + oceanWaterBehind(world) * (1.0 - t);
  }

  // The seabed: as above, and wholly water well before it ends. Towards
  // the drop-off the shelf sinks into the water before its lip, so looked
  // down on from above the deep is a soft gradient, never a hard dark edge.
  // That sinking is for ground seen from afar only: an orbit at its widest
  // stands on the shelf near the lip, and sand near the eye is sand.
  vec3 oceanWaterApplyGround(vec3 colour, vec3 world) {
    vec3 t = oceanWaterTransmission(world);
    float wet = cameraPosition.y > uWaterSurface
      ? clamp((uWaterSurface - world.y) / max(cameraPosition.y - world.y, 1e-3), 0.0, 1.0)
      : 1.0;
    float eye = distance(world, cameraPosition) * wet;
    t *= 1.0 - smoothstep(${OCEAN_WATER_GROUND_FADE.toFixed(1)}, ${OCEAN_WATER_GROUND_GONE.toFixed(1)}, eye);
    float reach = length(world.xz);
    float toward = dot(world.xz / max(reach, 1e-3), uWaterDrop);
    float lip = smoothstep(${OCEAN_DROP_COS_OUTER.toFixed(4)}, ${OCEAN_DROP_COS_INNER.toFixed(4)}, toward)
      * smoothstep(${(OCEAN_DROP_START - 13).toFixed(1)}, ${(OCEAN_DROP_START + 1).toFixed(1)}, reach)
      * smoothstep(${OCEAN_LIP_EYE_NEAR.toFixed(1)}, ${OCEAN_LIP_EYE_FAR.toFixed(1)}, eye);
    t *= 1.0 - lip;
    return colour * t + oceanWaterBehind(world) * (1.0 - t);
  }
`;
