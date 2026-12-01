import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";

import { AUTUMN_FIREFLY_ZONES } from "./autumn-clearing-layout";
import { createAutumnLeafGeometry } from "./autumn-leaf-shape";
import type { AutumnSun } from "./autumn-sun";

/**
 * What moves in the clearing besides the trees: a few leaves falling and
 * tumbling slowly, a thread of chimney smoke rising into the last light, low
 * mist drifting in the hollows, and a few fireflies, only in the shade.
 * Nothing moves when motion is reduced (motionScale 0).
 */
export interface AutumnLife {
  object: Group;
  update(deltaSeconds: number): void;
  setGroundY(groundY: number): void;
  setMotionScale(scale: number): void;
  setCounts(leaves: number, fireflies: number): void;
  /** Keeps the fireflies and falling leaves round the floor as it grows. */
  setRim(rimRadius: number): void;
  dispose(): void;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

interface FallingLeaf {
  x: number;
  y: number;
  z: number;
  speed: number;
  sway: number;
  phase: number;
  spin: Vector3;
  rotation: Euler;
}

const LEAF_MAX = 40;
const FIREFLY_MAX = 24;
const SMOKE_COUNT = 26;

const SOFT_POINT_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const SMOKE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const FIREFLY_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(1.0 - smoothstep(0.0, 1.0, d), 2.0) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

const MIST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uSunDirection;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 p = vWorld.xz * 0.12 + vec2(uTime * 0.012, uTime * 0.005);
    float n = noise(p) * 0.6 + noise(p * 2.3 + 4.0) * 0.4;
    float edge = 1.0 - smoothstep(0.25, 0.5, length(vUv - 0.5));
    float a = smoothstep(0.3, 0.75, n) * edge * uOpacity;
    if (a < 0.003) discard;
    vec3 toCamera = normalize(cameraPosition - vWorld);
    float lit = pow(max(dot(-toCamera, uSunDirection), 0.0), 4.0);
    gl_FragColor = vec4(uColor * (1.0 + lit * 0.6), a);
    #include <fog_fragment>
    #include <colorspace_fragment>
  }
`;

const MIST_BANKS: [number, number, number, number][] = [
  // x, z, size, height above ground
  [-22, -26, 26, 0.9],
  [14, -34, 30, 1.4],
  [-36, -8, 24, 1.1],
  [30, -14, 22, 1.0],
  [-4, -44, 34, 1.8],
  [-14, 14, 18, 0.5],
];

export function createAutumnLife(options: {
  groundY: number;
  sun: AutumnSun;
  leafCount: number;
  fireflyCount: number;
  motionScale: number;
  chimney: Vector3 | null;
  random?: () => number;
  rimRadius?: number;
}): AutumnLife {
  const object = new Group();
  object.name = "autumn-life";
  object.position.y = options.groundY;
  let motionScale = options.motionScale;
  let elapsed = 0;
  const random = options.random ?? seeded(9157);
  let rimRadius = options.rimRadius ?? 3.35;

  // Falling leaves: real leaf outlines, tumbling slowly through the clearing.
  const leafGeometry = createAutumnLeafGeometry(0.1);
  const leafMaterial = new MeshStandardMaterial({
    name: "Autumn Falling Leaf",
    side: DoubleSide,
    roughness: 0.8,
    emissive: new Color("#4a1a05"),
  });
  const leafMesh = new InstancedMesh(leafGeometry, leafMaterial, LEAF_MAX);
  leafMesh.name = "autumn-falling-leaves";
  leafMesh.frustumCulled = false;
  const palette = ["#c9481a", "#e0801f", "#efb03a", "#9c2c12"];
  const fallers: FallingLeaf[] = [];
  function respawn(leaf: FallingLeaf, fromTop: boolean): void {
    const angle = random() * Math.PI * 2;
    const radius = 1.5 + random() * (rimRadius + 6.5);
    leaf.x = Math.cos(angle) * radius;
    leaf.z = Math.sin(angle) * radius - 2;
    leaf.y = fromTop ? 7 + random() * 4 : random() * 10;
  }
  for (let index = 0; index < LEAF_MAX; index += 1) {
    const leaf: FallingLeaf = {
      x: 0,
      y: 0,
      z: 0,
      speed: 0.35 + random() * 0.3,
      sway: 0.4 + random() * 0.6,
      phase: random() * Math.PI * 2,
      spin: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
        .normalize()
        .multiplyScalar(0.8 + random() * 1.4),
      rotation: new Euler(random() * 6, random() * 6, random() * 6),
    };
    respawn(leaf, false);
    fallers.push(leaf);
    leafMesh.setColorAt(
      index,
      new Color(palette[index % palette.length]).multiplyScalar(
        0.8 + random() * 0.3
      )
    );
  }
  if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  leafMesh.count = Math.min(LEAF_MAX, options.leafCount);

  // Chimney smoke: a thin thread that leans with the air and spreads.
  const smokeGeometry = new BufferGeometry();
  const smokePositions = new Float32Array(SMOKE_COUNT * 3);
  const smokeSizes = new Float32Array(SMOKE_COUNT);
  const smokeAlpha = new Float32Array(SMOKE_COUNT);
  smokeGeometry.setAttribute("position", new BufferAttribute(smokePositions, 3));
  smokeGeometry.setAttribute("aSize", new BufferAttribute(smokeSizes, 1));
  smokeGeometry.setAttribute("aAlpha", new BufferAttribute(smokeAlpha, 1));
  const smokeMaterial = new ShaderMaterial({
    name: "Autumn Chimney Smoke",
    // Cool wood-smoke grey reads against the amber sky; a warm grey vanished.
    uniforms: { uColor: { value: new Color("#8e8a8e") } },
    vertexShader: SOFT_POINT_VERTEX,
    fragmentShader: SMOKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const smoke = new Points(smokeGeometry, smokeMaterial);
  smoke.name = "autumn-chimney-smoke";
  smoke.frustumCulled = false;
  smoke.visible = options.chimney !== null;
  const chimney = options.chimney?.clone() ?? new Vector3();

  function layoutSmoke(): void {
    for (let index = 0; index < SMOKE_COUNT; index += 1) {
      const age = ((index / SMOKE_COUNT + elapsed * 0.045) % 1 + 1) % 1;
      const rise = age * 9;
      const drift = age * age * 3.2;
      smokePositions[index * 3] =
        chimney.x + drift + Math.sin(elapsed * 0.4 + index) * 0.12 * age;
      smokePositions[index * 3 + 1] = chimney.y + rise;
      smokePositions[index * 3 + 2] = chimney.z - drift * 0.4;
      smokeSizes[index] = 0.7 + age * 3.6;
      smokeAlpha[index] =
        Math.min(1, age * 8) * (1 - age) * 0.55;
    }
    smokeGeometry.attributes.position!.needsUpdate = true;
    smokeGeometry.attributes.aSize!.needsUpdate = true;
    smokeGeometry.attributes.aAlpha!.needsUpdate = true;
  }
  layoutSmoke();

  // Low mist in the hollows among the trees.
  const mistGeometry = new PlaneGeometry(1, 1);
  const mistMaterial = new ShaderMaterial({
    name: "Autumn Mist",
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new Color("#e8c19a") },
      uSunDirection: options.sun.direction,
      uOpacity: { value: 0.32 },
      fogColor: { value: new Color() },
      fogDensity: { value: 0 },
      fogNear: { value: 1 },
      fogFar: { value: 1000 },
    },
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: true,
  });
  const mist = new Group();
  mist.name = "autumn-mist";
  for (const [x, z, size, height] of MIST_BANKS) {
    const bank = new Mesh(mistGeometry, mistMaterial);
    bank.rotation.x = -Math.PI / 2;
    bank.scale.set(size, size * 0.6, 1);
    bank.position.set(x, height, z);
    bank.renderOrder = 20;
    mist.add(bank);
  }

  // Fireflies, only in the shade.
  const fireflyGeometry = new BufferGeometry();
  const fireflyPositions = new Float32Array(FIREFLY_MAX * 3);
  const fireflySizes = new Float32Array(FIREFLY_MAX);
  const fireflyAlpha = new Float32Array(FIREFLY_MAX);
  // Each firefly keeps its place within a shaded zone; the zones near the
  // floor move out with its rim, the one by the pond stays.
  const fireflyHomes: Vector3[] = [];
  const fireflyPlaces: { zone: number; dx: number; dz: number }[] = [];
  for (let index = 0; index < FIREFLY_MAX; index += 1) {
    const zone = index % AUTUMN_FIREFLY_ZONES.length;
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * AUTUMN_FIREFLY_ZONES[zone]!.spread;
    fireflyPlaces.push({
      zone,
      dx: Math.cos(angle) * distance,
      dz: Math.sin(angle) * distance,
    });
    fireflyHomes.push(new Vector3(0, 0.4 + random() * 1.6, 0));
    fireflySizes[index] = 0.05 + random() * 0.04;
  }
  function placeFireflyHomes(): void {
    const centres = AUTUMN_FIREFLY_ZONES.map((zone) => zone.at(rimRadius));
    fireflyPlaces.forEach((place, index) => {
      const centre = centres[place.zone]!;
      fireflyHomes[index]!.x = centre[0] + place.dx;
      fireflyHomes[index]!.z = centre[1] + place.dz;
    });
  }
  placeFireflyHomes();
  fireflyGeometry.setAttribute(
    "position",
    new BufferAttribute(fireflyPositions, 3)
  );
  fireflyGeometry.setAttribute("aSize", new BufferAttribute(fireflySizes, 1));
  fireflyGeometry.setAttribute("aAlpha", new BufferAttribute(fireflyAlpha, 1));
  const fireflyMaterial = new ShaderMaterial({
    name: "Autumn Fireflies",
    uniforms: { uColor: { value: new Color("#f4ff9a") } },
    vertexShader: SOFT_POINT_VERTEX,
    fragmentShader: FIREFLY_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const fireflies = new Points(fireflyGeometry, fireflyMaterial);
  fireflies.name = "autumn-fireflies";
  fireflies.frustumCulled = false;
  let fireflyCount = Math.min(FIREFLY_MAX, options.fireflyCount);
  fireflyGeometry.setDrawRange(0, fireflyCount);

  function layoutFireflies(): void {
    for (let index = 0; index < FIREFLY_MAX; index += 1) {
      const home = fireflyHomes[index]!;
      const t = elapsed * (0.25 + (index % 5) * 0.04) + index * 2.1;
      fireflyPositions[index * 3] = home.x + Math.sin(t) * 0.7;
      fireflyPositions[index * 3 + 1] = home.y + Math.sin(t * 1.7) * 0.25;
      fireflyPositions[index * 3 + 2] = home.z + Math.cos(t * 0.8) * 0.7;
      const blink = Math.sin(elapsed * (0.9 + (index % 7) * 0.13) + index * 4.7);
      fireflyAlpha[index] = Math.max(0, blink) ** 3 * 0.9;
    }
    fireflyGeometry.attributes.position!.needsUpdate = true;
    fireflyGeometry.attributes.aAlpha!.needsUpdate = true;
  }
  layoutFireflies();

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const position = new Vector3();
  const unit = new Vector3(1, 1, 1);
  function layoutLeaves(deltaSeconds: number): void {
    for (let index = 0; index < leafMesh.count; index += 1) {
      const leaf = fallers[index]!;
      if (deltaSeconds > 0) {
        leaf.y -= leaf.speed * deltaSeconds;
        leaf.rotation.x += leaf.spin.x * deltaSeconds;
        leaf.rotation.y += leaf.spin.y * deltaSeconds;
        leaf.rotation.z += leaf.spin.z * deltaSeconds;
        if (leaf.y < 0.02) respawn(leaf, true);
      }
      const flutter = Math.sin(elapsed * leaf.sway + leaf.phase);
      position.set(
        leaf.x + flutter * 0.45 + elapsed * 0.0,
        leaf.y,
        leaf.z + Math.cos(elapsed * leaf.sway * 0.8 + leaf.phase) * 0.3
      );
      quaternion.setFromEuler(leaf.rotation);
      matrix.compose(position, quaternion, unit);
      leafMesh.setMatrixAt(index, matrix);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
  }
  layoutLeaves(0);

  object.add(leafMesh, smoke, mist, fireflies);

  return {
    object,
    update(deltaSeconds) {
      const scaled = deltaSeconds * motionScale;
      if (scaled <= 0) return;
      elapsed += scaled;
      layoutLeaves(scaled);
      layoutSmoke();
      layoutFireflies();
      mistMaterial.uniforms.uTime!.value = elapsed;
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    setMotionScale(scale) {
      motionScale = Math.max(0, scale);
    },
    setRim(nextRim) {
      if (nextRim === rimRadius) return;
      rimRadius = nextRim;
      placeFireflyHomes();
    },
    setCounts(leaves, nextFireflies) {
      leafMesh.count = Math.min(LEAF_MAX, leaves);
      fireflyCount = Math.min(FIREFLY_MAX, nextFireflies);
      fireflyGeometry.setDrawRange(0, fireflyCount);
      layoutLeaves(0);
    },
    dispose() {
      leafGeometry.dispose();
      leafMaterial.dispose();
      leafMesh.dispose();
      smokeGeometry.dispose();
      smokeMaterial.dispose();
      mistGeometry.dispose();
      mistMaterial.dispose();
      fireflyGeometry.dispose();
      fireflyMaterial.dispose();
      object.clear();
    },
  };
}
