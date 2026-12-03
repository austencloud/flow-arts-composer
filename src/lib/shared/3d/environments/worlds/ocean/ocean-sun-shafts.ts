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
} from "three";
import { OCEAN_SURFACE_HEIGHT, OCEAN_PLAZA_TOP } from "./ocean-plaza-layout";

/**
 * Shafts of sunlight hanging in the water, and the shadow column under the
 * boat. Each shaft runs from the surface down the sun vector to the floor,
 * turned about its own axis to face the camera so it never goes edge-on. The
 * shafts stand where the water is clear, never straight behind the performer
 * in the default view, so the prop trails keep the brightest place in frame.
 */

export interface OceanShaftSpot {
  /** Where the shaft lands, ground coordinates. */
  x: number;
  z: number;
  width: number;
  strength: number;
}

/** Bearings in degrees and distance; strength falls with distance. */
const SHAFT_SPOTS: readonly { bearing: number; distance: number; width: number }[] = [
  { bearing: 38, distance: 8.5, width: 2.6 },
  { bearing: 96, distance: 10.5, width: 3.4 },
  { bearing: 128, distance: 15, width: 4.2 },
  { bearing: 222, distance: 12, width: 3.6 },
  { bearing: 262, distance: 9.5, width: 2.8 },
  { bearing: 300, distance: 13, width: 3.2 },
  { bearing: 152, distance: 21, width: 5 },
  { bearing: 205, distance: 19, width: 4.6 },
  { bearing: 66, distance: 17, width: 4 },
];

/** Shaft landing spots, kept outside the plaza as it grows. */
export function oceanShaftSpots(plazaRadius: number, count: number): OceanShaftSpot[] {
  return SHAFT_SPOTS.slice(0, count).map(({ bearing, distance, width }) => {
    const angle = (bearing * Math.PI) / 180;
    const reach = Math.max(distance, plazaRadius + 2 + width * 0.3);
    return {
      x: Math.sin(angle) * reach,
      z: Math.cos(angle) * reach,
      width,
      strength: 1 - Math.min(0.55, (reach - 8) / 30),
    };
  });
}

const VERTEX = /* glsl */ `
  attribute vec3 aFoot;
  attribute float aWidth;
  attribute float aStrength;
  attribute float aPhase;
  uniform vec3 uAxis;
  uniform float uLength;
  uniform vec3 uCameraPosition;
  varying vec2 vUv;
  varying float vStrength;
  varying float vPhase;
  varying float vAlong;
  varying float vWidth;
  void main() {
    vUv = uv;
    vWidth = aWidth;
    vStrength = aStrength;
    vPhase = aPhase;
    vec3 along = uAxis * (uv.y * uLength);
    vec3 centre = (modelMatrix * vec4(aFoot + along, 1.0)).xyz;
    vec3 toCamera = normalize(uCameraPosition - centre);
    vec3 side = normalize(cross(uAxis, toCamera));
    vec3 world = centre + side * (uv.x - 0.5) * aWidth;
    vAlong = uv.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const SHAFT_FRAGMENT = /* glsl */ `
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
  float shaftHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }
  void main() {
    float cx = (vUv.x - 0.5) * 2.0;
    float across = exp(-cx * cx * 3.0);
    // Strong under the surface, fading out before the floor.
    float down = smoothstep(0.0, 0.45, vAlong) * smoothstep(1.0, 0.9, vAlong);
    float flicker = 0.7 + 0.18 * sin(uTime * 0.9 + vPhase) + 0.12 * sin(uTime * 2.3 + vPhase * 2.7 + vAlong * 6.0);
    // Ripples drifting down the shaft.
    float streak = 0.8 + 0.2 * sin(cx * 7.0 + vPhase + uTime * 0.6);
    float alpha = across * down * flicker * streak * vStrength * uIntensity;
    // Specks drifting through the beam catch the light and glint.
    vec2 g = vec2(vUv.x * vWidth * 5.0, vAlong * uLength * 3.0 + uTime * 0.35 + vPhase);
    vec2 cell = floor(g);
    float speck = step(0.93, shaftHash(cell + vPhase))
      * smoothstep(0.3, 0.0, length(fract(g) - 0.5));
    alpha += speck * across * down * vStrength * 0.9;
    gl_FragColor = vec4(mix(uColorBottom, uColorTop, vAlong), alpha);
  }
`;

const COLUMN_FRAGMENT = /* glsl */ `
  uniform vec3 uShade;
  uniform float uIntensity;
  varying vec2 vUv;
  varying float vAlong;
  void main() {
    float cx = (vUv.x - 0.5) * 2.0;
    float across = smoothstep(1.0, 0.35, abs(cx));
    float down = smoothstep(0.0, 0.5, vAlong) * smoothstep(1.0, 0.97, vAlong);
    gl_FragColor = vec4(uShade, across * down * uIntensity);
  }
`;

export interface OceanSunShafts {
  shafts: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  boatColumn: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  setPlazaRadius(plazaRadius: number): void;
  setBoat(x: number, z: number): void;
  update(deltaSeconds: number, motionScale: number, cameraWorld: Vector3): void;
  dispose(): void;
}

function shaftGeometry(count: number): InstancedBufferGeometry {
  const base = new PlaneGeometry(1, 1, 1, 8);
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

export function createOceanSunShafts(options: {
  sunDirection: Readonly<Vector3>;
  plazaRadius: number;
  count: number;
}): OceanSunShafts {
  const axis = options.sunDirection.clone();
  const length = (OCEAN_SURFACE_HEIGHT - OCEAN_PLAZA_TOP) / axis.y;
  const cameraPosition = new Vector3();
  const shaftMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uAxis: { value: axis },
      uLength: { value: length },
      uCameraPosition: { value: cameraPosition },
      uTime: { value: 0 },
      uColorTop: { value: new Color("#fffbe6") },
      uColorBottom: { value: new Color("#9fe0ee") },
      uIntensity: { value: 0.42 },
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
      uCameraPosition: { value: cameraPosition },
      uShade: { value: new Color("#0b3550") },
      uIntensity: { value: 0.32 },
    },
  });
  const boatColumn = new Mesh(shaftGeometry(1), columnMaterial);
  boatColumn.name = "OceanBoatShadowColumn";
  boatColumn.frustumCulled = false;
  boatColumn.renderOrder = 1;

  function setPlazaRadius(plazaRadius: number): void {
    const geometry = shafts.geometry;
    const feet = geometry.getAttribute("aFoot") as InstancedBufferAttribute;
    const widths = geometry.getAttribute("aWidth") as InstancedBufferAttribute;
    const strengths = geometry.getAttribute("aStrength") as InstancedBufferAttribute;
    const phases = geometry.getAttribute("aPhase") as InstancedBufferAttribute;
    oceanShaftSpots(plazaRadius, options.count).forEach((spot, index) => {
      feet.setXYZ(index, spot.x, OCEAN_PLAZA_TOP, spot.z);
      widths.setX(index, spot.width);
      strengths.setX(index, spot.strength);
      phases.setX(index, index * 2.399);
    });
    feet.needsUpdate = true;
    widths.needsUpdate = true;
    strengths.needsUpdate = true;
    phases.needsUpdate = true;
  }

  setPlazaRadius(options.plazaRadius);

  return {
    shafts,
    boatColumn,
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
    update(deltaSeconds, motionScale, cameraWorld) {
      shaftMaterial.uniforms.uTime!.value += deltaSeconds * Math.max(0, motionScale);
      cameraPosition.copy(cameraWorld);
    },
    dispose() {
      shafts.geometry.dispose();
      boatColumn.geometry.dispose();
      shaftMaterial.dispose();
      columnMaterial.dispose();
    },
  };
}
