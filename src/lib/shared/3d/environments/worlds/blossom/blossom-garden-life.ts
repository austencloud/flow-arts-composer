import {
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";

import type { BlossomSceneConfig } from "../../domain/models/scene-configs";
import {
  createRainbowParticleField,
  type RainbowParticleField,
} from "../rainbow/rainbow-particle-field";
import {
  BLOSSOM_GARDEN_LAYOUT,
  BLOSSOM_HUNG_LANTERN_DROP,
  BLOSSOM_HUNG_LANTERNS,
  BLOSSOM_POND,
} from "./blossom-garden-layout";
import {
  createBlossomPetalMaterial,
  createBlossomWashiMaterial,
  type BlossomLanternUniforms,
} from "./blossom-materials";
import type { BlossomPond } from "./blossom-pond";
import { createBlossomPetalGeometry } from "./blossom-stage";

/**
 * What moves in the garden: real petals falling slowly through the lantern
 * light, the hung lanterns swaying, a few fireflies over the pond, and low
 * mist on the water. Everything is garden-local and honours motionScale: at
 * zero nothing falls or sways (the settled petals on the terrace stay).
 */

export interface BlossomGardenLifeOptions {
  config: BlossomSceneConfig;
  lanterns: BlossomLanternUniforms;
  pond: BlossomPond | null;
  hungLantern?: BufferGeometry;
  hungLanternGlow?: BufferGeometry;
  frameMaterial?: Material;
  fallingPetals: number;
  fireflies: number;
  mist: boolean;
  motionScale: number;
  random?: () => number;
}

export interface BlossomGardenLife {
  object: Group;
  /** Current centres of the hung lanterns' paper bodies. */
  hungLanternCentres(): Vector3[];
  update(deltaSeconds: number): void;
  dispose(): void;
}

const MIST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const MIST_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vUv * vec2(5.0, 3.0) + vec2(uTime * 0.02, uSeed);
    float m = n(p) * 0.6 + n(p * 2.1 + 3.0) * 0.4;
    vec2 e = min(vUv, 1.0 - vUv);
    float edge = smoothstep(0.0, 0.3, e.x) * smoothstep(0.0, 0.35, e.y);
    gl_FragColor = vec4(uColor, smoothstep(0.35, 0.8, m) * edge * uOpacity);
  }
`;

/** Hung lanterns are drawn larger than the model so they read at distance. */
export const BLOSSOM_HUNG_LANTERN_SCALE = 1.6;

export function createBlossomGardenLife(
  options: BlossomGardenLifeOptions
): BlossomGardenLife {
  const random = options.random ?? Math.random;
  const root = new Group();
  root.name = "blossom-garden-life";
  const motionScale = Math.max(0, options.motionScale);
  const disposables: { dispose(): void }[] = [];

  // Hung lanterns: frame and paper from the model's templates.
  const hungCount = BLOSSOM_HUNG_LANTERNS.length;
  const hungFrames =
    options.hungLantern && options.frameMaterial
      ? new InstancedMesh(options.hungLantern, options.frameMaterial, hungCount)
      : null;
  const washi = createBlossomWashiMaterial("BL_HungLanternPaper");
  disposables.push(washi);
  const hungGlows = options.hungLanternGlow
    ? new InstancedMesh(options.hungLanternGlow, washi, hungCount)
    : null;
  for (const mesh of [hungFrames, hungGlows]) {
    if (!mesh) continue;
    mesh.name = mesh === hungFrames ? "blossom-hung-lanterns" : "blossom-hung-lantern-paper";
    mesh.frustumCulled = false;
    root.add(mesh);
    disposables.push(mesh);
  }
  const sway = BLOSSOM_HUNG_LANTERNS.map((_, index) => ({
    phase: index * 1.7,
    speed: 0.55 + 0.13 * (index % 3),
  }));
  const centres = BLOSSOM_HUNG_LANTERNS.map(
    (lantern) =>
      new Vector3(
        lantern.x,
        lantern.top - BLOSSOM_HUNG_LANTERN_DROP * BLOSSOM_HUNG_LANTERN_SCALE,
        lantern.z
      )
  );
  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const unit = new Vector3(1, 1, 1);
  const lanternSize = new Vector3().setScalar(BLOSSOM_HUNG_LANTERN_SCALE);
  const top = new Vector3();
  const drop = new Vector3();
  let time = 0;
  function placeLanterns(): void {
    BLOSSOM_HUNG_LANTERNS.forEach((lantern, index) => {
      const s = sway[index]!;
      const swing = motionScale > 0 ? 0.06 : 0;
      euler.set(
        Math.sin(time * s.speed + s.phase) * swing,
        index * 0.9,
        Math.sin(time * s.speed * 0.8 + s.phase + 1.1) * swing
      );
      quaternion.setFromEuler(euler);
      top.set(lantern.x, lantern.top, lantern.z);
      matrix.compose(top, quaternion, lanternSize);
      hungFrames?.setMatrixAt(index, matrix);
      hungGlows?.setMatrixAt(index, matrix);
      drop.set(0, -BLOSSOM_HUNG_LANTERN_DROP * BLOSSOM_HUNG_LANTERN_SCALE, 0).applyQuaternion(quaternion);
      centres[index]!.copy(top).add(drop);
    });
    if (hungFrames) hungFrames.instanceMatrix.needsUpdate = true;
    if (hungGlows) hungGlows.instanceMatrix.needsUpdate = true;
  }
  placeLanterns();

  // Falling petals.
  const petalCount = Math.round(options.fallingPetals * motionScale);
  const petalGeometry = createBlossomPetalGeometry(0.085);
  const petalMaterial = createBlossomPetalMaterial(options.lanterns, "BL_FallingPetals");
  disposables.push(petalGeometry, petalMaterial);
  const petals = petalCount > 0 ? new InstancedMesh(petalGeometry, petalMaterial, petalCount) : null;
  const trees = BLOSSOM_GARDEN_LAYOUT.treeRoots;
  const state = Array.from({ length: petalCount }, () => ({
    position: new Vector3(),
    fall: 0,
    drift: 0,
    phase: 0,
    spin: new Vector3(),
    angle: new Euler(),
  }));
  function spawn(index: number, anywhereInHeight: boolean): void {
    const petal = state[index]!;
    if (random() < 0.45) {
      // Under a crown, leaning towards the stage.
      const [tx, tz] = trees[Math.floor(random() * trees.length)]!;
      const toward = 0.25 + 0.45 * random();
      const a = random() * Math.PI * 2;
      const spread = 3.5 * random();
      petal.position.set(
        tx! * (1 - toward) + Math.cos(a) * spread,
        0,
        tz! * (1 - toward) + Math.sin(a) * spread
      );
    } else {
      const a = random() * Math.PI * 2;
      // Across the whole view, the near lawn and the terrace included, so
      // lit petals cross the frame in front of the performers too.
      const r = 0.5 + 13.5 * Math.sqrt(random());
      petal.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    }
    petal.position.y = anywhereInHeight ? 0.6 + random() * 7.5 : 6.5 + random() * 2.5;
    petal.fall = 0.28 + random() * 0.22;
    petal.drift = 0.1 + random() * 0.12;
    petal.phase = random() * Math.PI * 2;
    petal.spin.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).multiplyScalar(1.6);
    petal.angle.set(random() * 6.28, random() * 6.28, random() * 6.28);
  }
  if (petals) {
    petals.name = "blossom-falling-petals";
    petals.frustumCulled = false;
    const palette = ["#f8d6de", "#f1bccb", "#fde6ec", "#eaa9bd"].map((c) => new Color(c));
    for (let index = 0; index < petalCount; index += 1) {
      spawn(index, true);
      petals.setColorAt(index, palette[index % palette.length]!);
    }
    root.add(petals);
    disposables.push(petals);
  }
  function movePetals(dt: number): void {
    if (!petals) return;
    for (let index = 0; index < petalCount; index += 1) {
      const petal = state[index]!;
      const flutter = Math.sin(time * 1.3 + petal.phase);
      petal.position.y -= petal.fall * (0.75 + 0.35 * flutter) * dt;
      petal.position.x += (petal.drift + 0.12 * flutter) * dt;
      petal.position.z += 0.05 * Math.cos(time * 0.9 + petal.phase) * dt;
      petal.angle.x += petal.spin.x * dt;
      petal.angle.y += petal.spin.y * dt;
      petal.angle.z += petal.spin.z * dt;
      const p = petal.position;
      const pond = options.pond;
      if (pond && p.y < pond.level + 0.02 && p.y > pond.level - 0.5 && pond.contains(p.x, p.z)) {
        pond.addRing(p.x, p.z);
        spawn(index, false);
      } else if (p.y < 0.46) {
        spawn(index, false);
      }
      quaternion.setFromEuler(petal.angle);
      matrix.compose(p, quaternion, unit);
      petals.setMatrixAt(index, matrix);
    }
    petals.instanceMatrix.needsUpdate = true;
  }
  movePetals(0);

  // Fireflies: a few, over the pond.
  let fireflies: RainbowParticleField | null = null;
  const fireflyConfig = options.config.fireflies;
  if (fireflyConfig && options.fireflies > 0) {
    const lobe = BLOSSOM_POND.lobes[0]!;
    fireflies = createRainbowParticleField({
      type: fireflyConfig.type,
      count: options.fireflies,
      area: { width: 13, height: 2.2, depth: 9 },
      speed: fireflyConfig.speed,
      colors: fireflyConfig.colors,
      sizeRange: fireflyConfig.sizeRange,
      spin: false,
      motionScale,
      random,
    });
    fireflies.points.name = "blossom-fireflies";
    fireflies.points.position.set(lobe.x - 1.5, BLOSSOM_POND.water + 1.2, lobe.z + 1);
    root.add(fireflies.points);
    disposables.push(fireflies);
  }

  // Low mist over the water.
  const mistMaterials: ShaderMaterial[] = [];
  if (options.mist) {
    const mistGeometry = new PlaneGeometry(24, 13);
    mistGeometry.rotateX(-Math.PI / 2);
    disposables.push(mistGeometry);
    [0.22, 0.55, 0.95].forEach((height, index) => {
      const material = new ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: index * 4.7 },
          uColor: { value: new Color("#7f93b2") },
          uOpacity: { value: 0.07 - index * 0.015 },
        },
        vertexShader: MIST_VERTEX,
        fragmentShader: MIST_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      });
      mistMaterials.push(material);
      disposables.push(material);
      const mesh = new Mesh(mistGeometry, material);
      mesh.name = `blossom-pond-mist-${index}`;
      mesh.position.set(7, BLOSSOM_POND.water + height, 25);
      mesh.renderOrder = 2;
      root.add(mesh);
    });
  }

  return {
    object: root,
    hungLanternCentres: () => centres,
    update(deltaSeconds) {
      if (motionScale <= 0) return;
      const dt = Math.min(deltaSeconds, 0.1) * motionScale;
      time += dt;
      placeLanterns();
      movePetals(dt);
      fireflies?.update(deltaSeconds);
      for (const material of mistMaterials) material.uniforms.uTime!.value = time;
    },
    dispose() {
      for (const item of disposables) item.dispose();
      root.clear();
    },
  };
}
