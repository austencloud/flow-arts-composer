import {
  AdditiveBlending,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Mesh,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";

import {
  forestMoonDirection,
  forestMoonGapContains,
} from "./forest-clearing-layout";

/**
 * The moon owns one vector. Every reader (the moonlight, the sky's disc, the
 * shafts through the mist, the cool rim on bark and leaves) holds this exact
 * uniform object, so a single write moves all of them together.
 */
export interface ForestMoon {
  readonly direction: { value: Vector3 };
  readonly color: { value: Color };
  setDirection(direction: Vector3): void;
  onChange(listener: (direction: Vector3) => void): () => void;
}

export const FOREST_MOON_COLOR = "#9fb8e6";

export function createForestMoon(
  direction = forestMoonDirection()
): ForestMoon {
  const uniform = { value: direction.clone().normalize() };
  const color = { value: new Color(FOREST_MOON_COLOR) };
  const listeners = new Set<(direction: Vector3) => void>();
  return {
    direction: uniform,
    color,
    setDirection(next) {
      uniform.value.copy(next).normalize();
      for (const listener of listeners) listener(uniform.value);
    },
    onChange(listener) {
      listeners.add(listener);
      listener(uniform.value);
      return () => listeners.delete(listener);
    },
  };
}

/** The moon's distance for the light's position; only its direction matters. */
const MOON_LIGHT_DISTANCE = 60;
const MOON_INTENSITY = 0.55;
/** Shafts lean along the moon's direction from this far up. */
const SHAFT_LENGTH = 34;

export interface ForestMoonlight {
  object: Group;
  light: DirectionalLight;
  update(deltaSeconds: number): void;
  setGroundY(groundY: number): void;
  setMotionScale(scale: number): void;
  dispose(): void;
}

const SHAFT_VERTEX = /* glsl */ `
  attribute float aShaft;
  varying vec2 vUv;
  varying float vShaft;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vShaft = aShaft;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const SHAFT_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec2 vUv;
  varying float vShaft;
  varying float vFogDepth;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    // Soft across the beam, fading in from the canopy and out at the ground.
    float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
    across = smoothstep(0.0, 1.0, across);
    float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
    // Drifting mist inside the beam.
    float mist = vnoise(vec2(vUv.x * 3.0 + vShaft * 7.0, vUv.y * 5.0 - uTime * 0.05));
    mist = 0.55 + 0.45 * mist;
    // Near the camera a shaft would wash the frame; it reads from afar.
    float near = smoothstep(6.0, 16.0, vFogDepth);
    float a = across * along * mist * near * uStrength * (0.6 + 0.4 * fract(vShaft * 3.7));
    gl_FragColor = vec4(uColor * a, a);
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec2 vUv;
  varying float vShaft;
  varying float vFogDepth;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 p = vec2(vUv.x * 4.0 + vShaft * 11.0 + uTime * 0.012, vUv.y * 1.6);
    float n = vnoise(p) * 0.6 + vnoise(p * 2.3 + 3.1) * 0.4;
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
    float height = smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
    float near = smoothstep(5.0, 14.0, vFogDepth);
    float a = n * n * edge * height * near * uStrength;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * The moon's light and what it draws in the air: a cool directional light
 * that rims the performer from behind and to the right, a dim sky bounce, pale
 * shafts slanting through the mist between the trunks, and low mist banks
 * drifting in the woodland. Nothing here casts a shadow; the fire owns the
 * scene's one shadow.
 */
export function createForestMoonlight(options: {
  moon: ForestMoon;
  groundY: number;
  motionScale?: number;
  hemisphere?: { sky: string; ground: string; intensity: number };
}): ForestMoonlight {
  const object = new Group();
  object.name = "forest-moonlight";
  const { moon } = options;
  let motionScale = Math.max(0, options.motionScale ?? 1);
  let groundY = options.groundY;

  const light = new DirectionalLight(moon.color.value, MOON_INTENSITY);
  light.name = "forest-moon-light";
  light.castShadow = false;
  const target = new Object3D();
  target.name = "forest-moon-target";
  light.target = target;
  object.add(light, target);

  const hemisphere = new HemisphereLight(
    options.hemisphere?.sky ?? "#3a5378",
    options.hemisphere?.ground ?? "#0e1a14",
    options.hemisphere?.intensity ?? 0.34
  );
  hemisphere.name = "forest-sky-bounce";
  object.add(hemisphere);

  const time = { value: 0 };
  const shaftMaterial = new ShaderMaterial({
    name: "Forest Moon Shafts",
    uniforms: {
      uTime: time,
      uColor: { value: new Color("#8aa6d6") },
      uStrength: { value: 0.3 },
    },
    vertexShader: SHAFT_VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const mistMaterial = new ShaderMaterial({
    name: "Forest Mist Banks",
    uniforms: {
      uTime: time,
      uColor: { value: new Color("#5d7598") },
      uStrength: { value: 0.32 },
    },
    vertexShader: SHAFT_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });

  // Shafts stand where the moon's line passes between trunks behind the
  // clearing: each beam starts high on the moon's side and slants down
  // toward the stage, along the moon vector.
  // Each shaft keeps a fixed offset from the moon's azimuth and a distance;
  // where it stands follows the moon vector, so turning the moon turns them.
  const random = seeded(9157);
  const shaftSeeds: { offset: number; distance: number; width: number }[] = [];
  for (let index = 0; index < 9; index += 1) {
    shaftSeeds.push({
      offset: (random() - 0.5) * 0.85,
      distance: 12 + random() * 13,
      width: 1.2 + random() * 2.2,
    });
  }
  const shaftSpots = shaftSeeds.map(() => ({ x: 0, z: 0, width: 1 }));
  const shaftGeometry = new PlaneGeometry(1, 1);
  shaftGeometry.translate(0, 0.5, 0);
  const shaftIndex = new Float32Array(shaftSpots.length);
  shaftSpots.forEach((_, index) => (shaftIndex[index] = random()));
  const shafts = new InstancedMesh(
    shaftGeometry,
    shaftMaterial,
    shaftSpots.length
  );
  shafts.name = "forest-moon-shafts";
  shafts.frustumCulled = false;
  shafts.renderOrder = 3;
  shafts.geometry.setAttribute(
    "aShaft",
    new InstancedBufferAttribute(shaftIndex, 1)
  );

  const mistSpots: {
    x: number;
    z: number;
    yaw: number;
    width: number;
    height: number;
  }[] = [];
  for (let index = 0; index < 14; index += 1) {
    const azimuth = random() * Math.PI * 2;
    const distance = 19 + random() * 24;
    mistSpots.push({
      x: Math.sin(azimuth) * distance,
      z: Math.cos(azimuth) * distance,
      yaw: azimuth + Math.PI / 2 + (random() - 0.5) * 0.6,
      width: 12 + random() * 14,
      height: 2.2 + random() * 2.4,
    });
  }
  const mistGeometry = new PlaneGeometry(1, 1);
  mistGeometry.translate(0, 0.5, 0);
  const mist = new InstancedMesh(mistGeometry, mistMaterial, mistSpots.length);
  mist.name = "forest-mist-banks";
  mist.frustumCulled = false;
  mist.renderOrder = 2;
  const mistIndex = new Float32Array(mistSpots.length);
  mistSpots.forEach((_, index) => (mistIndex[index] = random()));
  mist.geometry.setAttribute(
    "aShaft",
    new InstancedBufferAttribute(mistIndex, 1)
  );
  object.add(shafts, mist);

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  const position = new Vector3();
  const up = new Vector3(0, 1, 0);
  const across = new Vector3();
  const beam = new Vector3();
  const basis = new Matrix4();

  function layout(): void {
    const direction = moon.direction.value;
    light.position.set(
      direction.x * MOON_LIGHT_DISTANCE,
      groundY + direction.y * MOON_LIGHT_DISTANCE,
      direction.z * MOON_LIGHT_DISTANCE
    );
    target.position.set(0, groundY, 0);
    target.updateMatrixWorld();
    // A shaft's long axis runs along the moon vector; its face turns toward
    // the clearing so the beam reads from the opening view.
    beam.copy(direction).normalize();
    const moonAzimuth = Math.atan2(direction.x, direction.z);
    shaftSeeds.forEach((seed, index) => {
      const spot = shaftSpots[index]!;
      spot.x = Math.sin(moonAzimuth + seed.offset) * seed.distance;
      spot.z = Math.cos(moonAzimuth + seed.offset) * seed.distance;
      spot.width = seed.width;
    });
    shaftSpots.forEach((spot, index) => {
      position.set(spot.x, groundY - 0.5, spot.z);
      across.set(-spot.z, 0, spot.x).normalize();
      const normal = new Vector3().crossVectors(across, beam).normalize();
      basis.makeBasis(across, beam, normal);
      quaternion.setFromRotationMatrix(basis);
      scale.set(spot.width, SHAFT_LENGTH, 1);
      matrix.compose(position, quaternion, scale);
      shafts.setMatrixAt(index, matrix);
    });
    shafts.instanceMatrix.needsUpdate = true;
    mistSpots.forEach((spot, index) => {
      position.set(spot.x, groundY - 0.2, spot.z);
      quaternion.setFromAxisAngle(up, spot.yaw);
      scale.set(spot.width, spot.height, 1);
      matrix.compose(position, quaternion, scale);
      mist.setMatrixAt(index, matrix);
    });
    mist.instanceMatrix.needsUpdate = true;
  }
  layout();
  const unsubscribe = moon.onChange(() => layout());

  return {
    object,
    light,
    update(deltaSeconds) {
      time.value += Math.max(0, deltaSeconds) * motionScale;
    },
    setGroundY(next) {
      groundY = next;
      layout();
    },
    setMotionScale(next) {
      motionScale = Math.max(0, next);
    },
    dispose() {
      unsubscribe();
      shaftGeometry.dispose();
      mistGeometry.dispose();
      shaftMaterial.dispose();
      mistMaterial.dispose();
      shafts.dispose();
      mist.dispose();
      object.clear();
    },
  };
}

/** Eye height the canopy gap is cut for: the opening camera's, roughly. */
const GAP_EYE_HEIGHT = 1.3;

/**
 * Clears the far woodland's trees (forest-environment.glb) out of the canopy
 * gap toward the moon, so the disc shows through the branches from the
 * opening view. Only trees whose tops rise above the line of sight to the
 * moon are hidden; the lower ones stay as trunks in the gap. Returns a
 * function that recomputes the gap for a new moon direction.
 */
export function clearForestMoonGap(
  woodland: Object3D,
  moon: ForestMoon
): { hidden: () => number; refresh: () => void; dispose: () => void } {
  woodland.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(woodland.matrixWorld).invert();
  const relative = new Matrix4();
  const instance = new Matrix4();
  const position = new Vector3();
  const rotation = new Quaternion();
  const size = new Vector3();
  const hiddenScale = new Matrix4().makeScale(0, 0, 0);
  const batches: {
    mesh: InstancedMesh;
    original: Float32Array;
    top: number;
  }[] = [];
  const singles: { mesh: Mesh; top: number }[] = [];
  woodland.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh || child.userData?.tka_role === "terrain") return;
    mesh.geometry.computeBoundingBox();
    const top = mesh.geometry.boundingBox?.max.y ?? 0;
    if ((mesh as InstancedMesh).isInstancedMesh) {
      const batch = mesh as InstancedMesh;
      batches.push({
        mesh: batch,
        original: batch.instanceMatrix.array.slice() as Float32Array,
        top,
      });
    } else {
      singles.push({ mesh, top });
    }
  });
  let count = 0;

  function blocks(world: Matrix4, top: number): boolean {
    world.decompose(position, rotation, size);
    const direction = moon.direction.value;
    if (!forestMoonGapContains(position.x, position.z, direction)) return false;
    const along = Math.hypot(position.x, position.z);
    const flat = Math.hypot(direction.x, direction.z);
    const sight = GAP_EYE_HEIGHT + along * (direction.y / Math.max(flat, 1e-3));
    return position.y + top * size.y > sight - 1;
  }

  function refresh(): void {
    count = 0;
    for (const { mesh, original, top } of batches) {
      mesh.instanceMatrix.array.set(original);
      relative.multiplyMatrices(toRoot, mesh.matrixWorld);
      for (let index = 0; index < mesh.count; index += 1) {
        mesh.getMatrixAt(index, instance);
        instance.premultiply(relative);
        if (!blocks(instance, top)) continue;
        mesh.setMatrixAt(index, hiddenScale);
        count += 1;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    for (const entry of singles) {
      entry.mesh.visible = true;
      relative.multiplyMatrices(toRoot, entry.mesh.matrixWorld);
      if (blocks(relative, entry.top)) {
        entry.mesh.visible = false;
        count += 1;
      }
    }
  }
  refresh();
  const unsubscribe = moon.onChange(refresh);
  return { hidden: () => count, refresh, dispose: unsubscribe };
}
