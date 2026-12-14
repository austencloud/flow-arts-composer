import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { OCEAN_MAX_SHAFTS, OCEAN_SHAFT_PROFILE_GLSL } from "./ocean-sun-shafts";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";

/**
 * Specks hanging in the water round the plaza, drifting with the current.
 * In the shade they are barely there; where one passes through a sun shaft
 * it lights up and glints, which is what makes the shafts read as light
 * in water rather than painted cards. They thin out close to the eye so a
 * speck never fills the frame.
 */

const AREA_WIDTH = 34;
const AREA_HEIGHT = 11.5;
const AREA_DEPTH = 34;
const CURRENT_DIRECTION: [number, number, number] = [0.02, -0.003, 0.01];

const VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform vec3 uCurrentDir;
  uniform vec3 uArea;
  uniform vec4 uShafts[${OCEAN_MAX_SHAFTS}];
  uniform int uShaftCount;
  uniform vec3 uShaftAxis;
  uniform float uShaftLength;
  uniform float uPixelScale;
  varying float vAlpha;
  varying float vLit;
  varying vec3 vWorld;
  ${OCEAN_SHAFT_PROFILE_GLSL}

  void main() {
    float t = uTime * 0.12 + aPhase;
    vec3 turb;
    turb.x = sin(position.y * 1.3 + t * 0.7) * 0.5 + sin(position.z * 0.8 + t * 0.3) * 0.25;
    turb.y = sin(position.x * 0.9 + t * 0.5) * 0.15 + cos(position.z * 1.1 + t * 0.2) * 0.1;
    turb.z = cos(position.x * 1.2 + t * 0.6) * 0.5 + sin(position.y * 0.7 + t * 0.4) * 0.25;
    vec3 pos = position + turb + uCurrentDir * uTime;
    pos.x = mod(pos.x + uArea.x * 0.5, uArea.x) - uArea.x * 0.5;
    pos.y = mod(pos.y, uArea.y);
    pos.z = mod(pos.z + uArea.z * 0.5, uArea.z) - uArea.z * 0.5;

    // Light from any shaft the speck sits in.
    float lit = 0.0;
    for (int i = 0; i < ${OCEAN_MAX_SHAFTS}; i++) {
      if (i >= uShaftCount) break;
      vec4 shaft = uShafts[i];
      vec3 rel = pos - vec3(shaft.x, 0.0, shaft.y);
      float along = clamp(dot(rel, uShaftAxis) / uShaftLength, 0.0, 1.0);
      float off = length(rel - uShaftAxis * dot(rel, uShaftAxis));
      float core = off / (shaft.z * 0.5);
      lit += exp(-core * core * 2.5) * oceanShaftProfile(along) * shaft.w;
    }
    vLit = min(lit, 1.5);

    float hFrac = pos.y / uArea.y;
    vAlpha = (1.0 - smoothstep(0.85, 1.0, hFrac)) * smoothstep(0.0, 0.04, hFrac);

    vec4 world = modelMatrix * vec4(pos, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    float depth = -mv.z;
    // Nothing bigger than a speck right in front of the lens.
    vAlpha *= smoothstep(1.2, 3.0, depth);
    gl_PointSize = clamp(aSize * uPixelScale / max(depth, 0.1), 1.0, 9.0) * (1.0 + vLit * 0.6);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying float vLit;
  varying vec3 vWorld;
  ${OCEAN_WATER_GLSL}
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha;
    if (a < 0.01) discard;
    vec3 shade = vec3(0.55, 0.72, 0.8);
    vec3 sun = vec3(1.0, 0.97, 0.86);
    vec3 colour = mix(shade * 0.35, sun * 1.6, clamp(vLit, 0.0, 1.0)) + sun * max(vLit - 1.0, 0.0);
    vec3 t = oceanWaterTransmission(vWorld);
    float seen = (t.r + t.g + t.b) / 3.0;
    float strength = a * (0.12 + 0.75 * vLit) * seen;
    gl_FragColor = vec4(colour * strength, 1.0);
  }
`;

export interface OceanMarineParticlesOptions {
  count?: number;
  groundY?: number;
  random?: () => number;
}

export interface OceanMarineParticlesWorld {
  object: Points<BufferGeometry, ShaderMaterial>;
  update(deltaSeconds: number): void;
  /** The shafts now (foot x, foot z, width, strength), their axis and length. */
  setShafts(shafts: readonly Vector4[], axis: Readonly<Vector3>, length: number): void;
  /** Scale point size to the drawing buffer's height in pixels. */
  setViewportHeight(pixels: number): void;
  setGroundY(groundY: number): void;
  dispose(): void;
}

export function createOceanMarineParticles(
  options: OceanMarineParticlesOptions = {}
): OceanMarineParticlesWorld {
  const count = options.count ?? 4000;
  const random = options.random ?? Math.random;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let index = 0; index < count; index += 1) {
    positions[index * 3] = (random() - 0.5) * AREA_WIDTH;
    // Thicker low down, but reaching the surface where the shafts are brightest.
    positions[index * 3 + 1] = Math.pow(random(), 1.4) * AREA_HEIGHT;
    positions[index * 3 + 2] = (random() - 0.5) * AREA_DEPTH;
    phases[index] = random() * 6.2832;
    sizes[index] = 0.012 + random() * 0.03;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aPhase", new Float32BufferAttribute(phases, 1));
  geometry.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));

  const shaftUniform = Array.from({ length: OCEAN_MAX_SHAFTS }, () => new Vector4());
  const material = new ShaderMaterial({
    uniforms: {
      ...oceanWaterUniforms,
      uTime: { value: 0 },
      uCurrentDir: { value: new Vector3(...CURRENT_DIRECTION) },
      uArea: { value: new Vector3(AREA_WIDTH, AREA_HEIGHT, AREA_DEPTH) },
      uShafts: { value: shaftUniform },
      uShaftCount: { value: 0 },
      uShaftAxis: { value: new Vector3(0, 1, 0) },
      uShaftLength: { value: 12 },
      uPixelScale: { value: 900 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    transparent: true,
  });

  const object = new Points(geometry, material);
  object.name = "ocean-marine-particles";
  object.position.y = options.groundY ?? 0;
  object.frustumCulled = false;

  return {
    object,
    update(deltaSeconds) {
      material.uniforms.uTime!.value += deltaSeconds;
    },
    setShafts(shafts, axis, length) {
      const n = Math.min(shafts.length, OCEAN_MAX_SHAFTS);
      for (let i = 0; i < n; i += 1) shaftUniform[i]!.copy(shafts[i]!);
      material.uniforms.uShaftCount!.value = n;
      (material.uniforms.uShaftAxis!.value as Vector3).copy(axis);
      material.uniforms.uShaftLength!.value = length;
    },
    setViewportHeight(pixels) {
      // A 3 cm speck at one metre is about this many pixels tall.
      material.uniforms.uPixelScale!.value = pixels * 1.1;
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
