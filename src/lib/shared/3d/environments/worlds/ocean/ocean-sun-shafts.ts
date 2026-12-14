import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { OCEAN_SURFACE_HEIGHT, OCEAN_PLAZA_TOP } from "./ocean-plaza-layout";
import { OCEAN_NOISE_GLSL } from "./ocean-plaza-materials";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";

/**
 * Shafts of sunlight hanging in the water, and the shadow column under the
 * boat. Each shaft runs down the sun vector, turned about its own axis to
 * face the camera so it never goes edge-on. It is not a beam but a loose
 * bundle of soft streaks: no hard edge, broken along its length by slow
 * noise that drifts downward so it shimmers, and gone at both ends, so
 * nothing caps it at the surface. A few are strong and most are faint, at
 * different widths and distances, behind and beside the performer, never
 * between the default camera and the plaza, and fading out below head
 * height so the prop trails stay the brightest moving thing in frame. Each
 * drifts slowly as the swell moves the surface, and the specks in the water
 * light up where they pass through one.
 */

export interface OceanShaftSpot {
  /** Where the shaft's axis meets the plaza's level, ground coordinates. */
  x: number;
  z: number;
  width: number;
  strength: number;
}

/**
 * Bearings in degrees and distance from the plaza centre; `power` sets a
 * few strong shafts among many faint ones. The first five are the ones
 * every tier keeps: the two strong ones and two faint ones behind the
 * performer in the default view, and a strong one for the view from behind.
 */
const SHAFT_SPOTS: readonly { bearing: number; distance: number; width: number; power: number }[] = [
  { bearing: 158, distance: 14, width: 4.6, power: 1.0 },
  { bearing: 211, distance: 18, width: 5.6, power: 0.85 },
  { bearing: 240, distance: 13, width: 3.2, power: 0.42 },
  { bearing: 124, distance: 12.5, width: 3.6, power: 0.4 },
  { bearing: 40, distance: 18, width: 5.0, power: 0.8 },
  { bearing: 184, distance: 27, width: 7.0, power: 0.5 },
  { bearing: 284, distance: 15, width: 3.8, power: 0.38 },
  { bearing: 76, distance: 12, width: 3.4, power: 0.34 },
  { bearing: 322, distance: 20, width: 4.4, power: 0.5 },
];

/** Most shafts any tier draws; the particles' light reads this many. */
export const OCEAN_MAX_SHAFTS = SHAFT_SPOTS.length;

/** Shaft spots, kept outside the plaza as it grows. */
export function oceanShaftSpots(plazaRadius: number, count: number): OceanShaftSpot[] {
  return SHAFT_SPOTS.slice(0, count).map(({ bearing, distance, width, power }) => {
    const angle = (bearing * Math.PI) / 180;
    const reach = Math.max(distance, plazaRadius + 3 + width * 0.4);
    return {
      x: Math.sin(angle) * reach,
      z: Math.cos(angle) * reach,
      width,
      strength: power * (1 - Math.min(0.45, (reach - 10) / 35)),
    };
  });
}

/**
 * How bright a shaft is at a fraction of the way from the floor (0) to the
 * surface (1): gone below head height, fullest two thirds of the way up,
 * and gone again before it reaches the surface, so it never ends in a cap.
 */
export const OCEAN_SHAFT_PROFILE_GLSL = /* glsl */ `
  float oceanShaftProfile(float along) {
    return smoothstep(0.12, 0.55, along) * smoothstep(1.0, 0.68, along);
  }
`;

const VERTEX = /* glsl */ `
  attribute vec3 aFoot;
  attribute float aWidth;
  attribute float aStrength;
  attribute float aPhase;
  uniform vec3 uAxis;
  uniform float uLength;
  varying vec2 vUv;
  varying float vStrength;
  varying float vPhase;
  varying float vAlong;
  varying float vWidth;
  varying vec3 vWorld;
  varying float vSideOn;
  void main() {
    vUv = uv;
    vWidth = aWidth;
    vStrength = aStrength;
    vPhase = aPhase;
    vec3 along = uAxis * (uv.y * uLength);
    vec3 centre = (modelMatrix * vec4(aFoot + along, 1.0)).xyz;
    vec3 toCamera = normalize(cameraPosition - centre);
    vec3 side = normalize(cross(uAxis, toCamera));
    // Shafts are something you see looking across the water. Looked down on
    // from high above, a ribbon turns into a flat white blade, so it fades as
    // the eye climbs over it. From the default camera every shaft is about
    // 20 m off and seen less than 15 degrees from level, so nothing fades.
    vSideOn = 1.0 - smoothstep(0.45, 0.72, toCamera.y);
    // A little wider where it reaches down into the water.
    float width = aWidth * (1.15 - 0.3 * uv.y);
    vec3 world = centre + side * (uv.x - 0.5) * width;
    vAlong = uv.y;
    vWorld = world;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

/** Most light one shaft adds at a point (linear, before the tone map). */
export const OCEAN_SHAFT_PEAK = 0.36;

const SHAFT_FRAGMENT = /* glsl */ `
  #define OCEAN_SHAFT_PEAK ${OCEAN_SHAFT_PEAK.toFixed(3)}
  uniform float uTime;
  uniform vec3 uColorTop;
  uniform vec3 uColorBottom;
  uniform float uIntensity;
  uniform float uLength;
  varying vec2 vUv;
  varying float vStrength;
  varying float vPhase;
  varying float vAlong;
  varying float vWidth;
  varying vec3 vWorld;
  varying float vSideOn;
  ${OCEAN_NOISE_GLSL}
  ${OCEAN_WATER_GLSL}
  ${OCEAN_SHAFT_PROFILE_GLSL}
  void main() {
    float cx = (vUv.x - 0.5) * 2.0;
    // No edge: a broad soft body that is nothing at the ribbon's sides.
    float body = exp(-cx * cx * 2.6) * smoothstep(1.0, 0.6, abs(cx));
    // Inside it, a few soft streaks of different widths that wander slowly
    // across the shaft as the surface above them moves.
    float lane = cx * 1.7 + vPhase * 3.7;
    float streaks = opNoise(vec2(lane + uTime * 0.05, vPhase * 5.1)) * 0.65
      + opNoise(vec2(lane * 2.6 - uTime * 0.08, vPhase * 2.3 + 7.0)) * 0.35;
    streaks = smoothstep(0.22, 0.86, streaks);
    // Broken along its length by slow noise drifting down the shaft.
    float metres = vAlong * uLength;
    float breakup = opNoise(vec2(lane * 0.8, metres * 0.16 + uTime * 0.22 + vPhase * 9.0));
    breakup = 0.25 + 0.75 * smoothstep(0.2, 0.8, breakup);
    float shimmer = 0.8 + 0.2 * sin(uTime * 0.6 + vPhase * 4.0 + metres * 0.25);
    float across = body * (0.3 + 0.7 * streaks);
    float down = oceanShaftProfile(vAlong);
    vec3 t = oceanWaterTransmission(vWorld);
    float seen = (t.r + t.g + t.b) / 3.0;
    float alpha = across * down * breakup * shimmer * vStrength * uIntensity * (0.35 + 0.65 * seen) * vSideOn;
    // Light added to bright water clips to flat white wherever nothing rolls
    // the highlight off (the low tier draws straight to the screen): where
    // one strong streak met the profile's peak, a shaft became a hard blob.
    // Faint light passes almost unchanged; strong light eases towards a
    // ceiling instead.
    alpha = OCEAN_SHAFT_PEAK * (1.0 - exp(-alpha / OCEAN_SHAFT_PEAK));
    gl_FragColor = vec4(mix(uColorBottom, uColorTop, vAlong) * alpha, 1.0);
  }
`;

const COLUMN_FRAGMENT = /* glsl */ `
  uniform vec3 uShade;
  uniform float uIntensity;
  varying vec2 vUv;
  varying float vAlong;
  varying float vSideOn;
  void main() {
    float cx = (vUv.x - 0.5) * 2.0;
    float across = smoothstep(1.0, 0.35, abs(cx));
    float down = smoothstep(0.0, 0.5, vAlong) * smoothstep(1.0, 0.97, vAlong);
    gl_FragColor = vec4(uShade, across * down * uIntensity * vSideOn);
  }
`;

export interface OceanSunShafts {
  shafts: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  boatColumn: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Each drawn shaft now: foot x, foot z, width, strength (ground coordinates). */
  readonly current: readonly Vector4[];
  readonly axis: Readonly<Vector3>;
  readonly length: number;
  setPlazaRadius(plazaRadius: number): void;
  setBoat(x: number, z: number): void;
  update(deltaSeconds: number, motionScale: number): void;
  dispose(): void;
}

function shaftGeometry(count: number): InstancedBufferGeometry {
  const base = new PlaneGeometry(1, 1, 1, 10);
  base.translate(0.5, 0.5, 0);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute("position", base.getAttribute("position"));
  geometry.setAttribute("uv", base.getAttribute("uv"));
  geometry.instanceCount = count;
  geometry.setAttribute("aFoot", new InstancedBufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aWidth", new InstancedBufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute("aStrength", new InstancedBufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute("aPhase", new InstancedBufferAttribute(new Float32Array(count), 1));
  return geometry;
}

/** How far a shaft's foot wanders as the swell moves, metres. */
const DRIFT_REACH = 0.9;

export function createOceanSunShafts(options: {
  sunDirection: Readonly<Vector3>;
  plazaRadius: number;
  count: number;
}): OceanSunShafts {
  const axis = options.sunDirection.clone();
  const length = (OCEAN_SURFACE_HEIGHT - OCEAN_PLAZA_TOP) / axis.y;
  const shaftMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      ...oceanWaterUniforms,
      uAxis: { value: axis },
      uLength: { value: length },
      uTime: { value: 0 },
      uColorTop: { value: new Color("#fffdf0") },
      uColorBottom: { value: new Color("#a8e6ee") },
      uIntensity: { value: 1.15 },
    },
  });
  const shafts = new Mesh(shaftGeometry(options.count), shaftMaterial);
  shafts.name = "OceanSunShafts";
  shafts.frustumCulled = false;
  shafts.renderOrder = 2;

  const columnMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COLUMN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    uniforms: {
      uAxis: { value: axis },
      uLength: { value: length },
      uShade: { value: new Color("#082c44") },
      uIntensity: { value: 0.36 },
    },
  });
  const boatColumn = new Mesh(shaftGeometry(1), columnMaterial);
  boatColumn.name = "OceanBoatShadowColumn";
  boatColumn.frustumCulled = false;
  boatColumn.renderOrder = 1;

  let spots: OceanShaftSpot[] = [];
  const current = Array.from({ length: options.count }, () => new Vector4());
  let time = 0;

  function place(): void {
    const geometry = shafts.geometry;
    const feet = geometry.getAttribute("aFoot") as InstancedBufferAttribute;
    spots.forEach((spot, index) => {
      const phase = index * 2.399;
      const x = spot.x + Math.sin(time * 0.05 + phase) * DRIFT_REACH;
      const z = spot.z + Math.cos(time * 0.04 + phase * 1.3) * DRIFT_REACH;
      feet.setXYZ(index, x, OCEAN_PLAZA_TOP, z);
      current[index]!.set(x, z, spot.width, spot.strength);
    });
    feet.needsUpdate = true;
  }

  function setPlazaRadius(plazaRadius: number): void {
    const geometry = shafts.geometry;
    const widths = geometry.getAttribute("aWidth") as InstancedBufferAttribute;
    const strengths = geometry.getAttribute("aStrength") as InstancedBufferAttribute;
    const phases = geometry.getAttribute("aPhase") as InstancedBufferAttribute;
    spots = oceanShaftSpots(plazaRadius, options.count);
    spots.forEach((spot, index) => {
      widths.setX(index, spot.width);
      strengths.setX(index, spot.strength);
      phases.setX(index, index * 2.399);
    });
    widths.needsUpdate = true;
    strengths.needsUpdate = true;
    phases.needsUpdate = true;
    place();
  }

  setPlazaRadius(options.plazaRadius);

  return {
    shafts,
    boatColumn,
    current,
    axis,
    length,
    setPlazaRadius,
    setBoat(x, z) {
      // The column hangs from the hull down the sun vector.
      const geometry = boatColumn.geometry;
      const foot = { x: x - axis.x * length, z: z - axis.z * length };
      (geometry.getAttribute("aFoot") as InstancedBufferAttribute).setXYZ(0, foot.x, OCEAN_PLAZA_TOP, foot.z);
      (geometry.getAttribute("aWidth") as InstancedBufferAttribute).setX(0, 2.6);
      (geometry.getAttribute("aStrength") as InstancedBufferAttribute).setX(0, 1);
      geometry.getAttribute("aFoot").needsUpdate = true;
      geometry.getAttribute("aWidth").needsUpdate = true;
      geometry.getAttribute("aStrength").needsUpdate = true;
    },
    update(deltaSeconds, motionScale) {
      const step = deltaSeconds * Math.max(0, motionScale);
      shaftMaterial.uniforms.uTime!.value += step;
      if (step > 0) {
        time += step;
        place();
      }
    },
    dispose() {
      shafts.geometry.dispose();
      boatColumn.geometry.dispose();
      shaftMaterial.dispose();
      columnMaterial.dispose();
    },
  };
}
