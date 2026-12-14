import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  type Material,
} from "three";

/**
 * The kelp stand on the left of the default view, drawn as broad blades.
 *
 * The far reef's own kelp is a decimated library plant: at 28 to 34 metres
 * its blades are narrower than a pixel, so the stand broke into horizontal
 * dashes that crawled as it swayed. Here every plant keeps the place, height
 * and turn the reef build gave it, but is drawn from blades made in code:
 * three stalks, each with tapered blades about a fifth of a metre wide that
 * twist along their length, so none is ever seen only edge-on. At the stand's
 * distance a blade is several pixels wide and keeps a clean outline.
 *
 * The material is a reef kelp material (its name gives the piece), so it
 * sways with the surge, lets the sun through and sinks into the water like
 * the rest of the reef.
 */

/** Height the blade geometry is made at, metres; instances scale it. */
export const OCEAN_KELP_PLANT_HEIGHT = 9;
/** Plants are drawn from this many different shapes, by instance. */
export const OCEAN_KELP_VARIANTS = 3;
/** The reef material name for the kelp (`oceanReefPieceId` reads "kelp_giant"). */
export const OCEAN_KELP_MATERIAL_NAME = "OR_kelp_giant_far_9";

/** Colours (linear) from the library kelp's own texture: olive at the stalk, gold at the tips. */
const STALK = [0.07, 0.05, 0.014] as const;
const BLADE_BASE = [0.1, 0.068, 0.016] as const;
const BLADE_TIP = [0.2, 0.14, 0.032] as const;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One plant, base at the origin, up +Y, OCEAN_KELP_PLANT_HEIGHT tall. */
export function createOceanKelpBladeGeometry(seed: number): BufferGeometry {
  const rng = random(seed * 7919 + 17);
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  const up = new Vector3(0, 1, 0);
  const level = new Vector3(1, 0, 0);
  const point = new Vector3();
  const side = new Vector3();
  const along = new Vector3();
  const twist = new Quaternion();

  function vertex(p: Vector3, colour: readonly number[]): number {
    positions.push(p.x, p.y, p.z);
    colours.push(colour[0]!, colour[1]!, colour[2]!);
    return positions.length / 3 - 1;
  }

  /**
   * A strip along `centre(u)`, `width(u)` across, its side turned by
   * `turn(u)` about the strip. The side starts square to the strip and to
   * `reference`, which must never lie along it (up for blades, a level
   * direction for the near-upright stalks).
   */
  function strip(
    steps: number,
    reference: Vector3,
    centre: (u: number, out: Vector3) => Vector3,
    width: (u: number) => number,
    turn: (u: number) => number,
    colour: (u: number) => readonly number[]
  ): void {
    let previous: [number, number] | null = null;
    const next = new Vector3();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      centre(u, point);
      centre(Math.min(1, u + 1 / steps), next);
      if (i === steps) centre(u - 1 / steps, next).sub(point).negate().add(point);
      along.subVectors(next, point).normalize();
      side.crossVectors(along, reference);
      side.normalize().applyQuaternion(twist.setFromAxisAngle(along, turn(u)));
      const half = width(u) / 2;
      const c = colour(u);
      const a = vertex(point.clone().addScaledVector(side, -half), c);
      const b = vertex(point.clone().addScaledVector(side, half), c);
      if (previous) indices.push(previous[0], previous[1], b, previous[0], b, a);
      previous = [a, b];
    }
  }

  const stalks = 3;
  for (let s = 0; s < stalks; s++) {
    const height = OCEAN_KELP_PLANT_HEIGHT * (0.78 + rng() * 0.22);
    const root = new Vector3((rng() - 0.5) * 0.7, 0, (rng() - 0.5) * 0.7);
    const leanAngle = rng() * Math.PI * 2;
    const lean = new Vector3(Math.cos(leanAngle), 0, Math.sin(leanAngle)).multiplyScalar(0.5 + rng() * 0.8);
    const bow = rng() * Math.PI * 2;
    const stalkAt = (t: number, out: Vector3): Vector3 =>
      out
        .copy(root)
        .addScaledVector(lean, Math.pow(t, 1.6))
        .add(new Vector3(Math.sin(t * 5 + bow) * 0.12, t * height, Math.cos(t * 4 + bow) * 0.12));
    const stalkTwist = rng() * 6;
    strip(18, level, stalkAt, () => 0.07, (u) => stalkTwist + u * 5, () => STALK);

    // Blades all the way up, turning round the stalk by the golden angle so
    // they spread on every side.
    let around = rng() * Math.PI * 2;
    const spacing = 0.44 + rng() * 0.08;
    const attach = new Vector3();
    for (let y = 0.5; y < height - 0.25; y += spacing * (0.85 + rng() * 0.3)) {
      const t = y / height;
      stalkAt(t, attach);
      around += 2.39996;
      const length = (0.8 + rng() * 0.3) * (1 - 0.35 * t * t);
      const width = 0.16 + rng() * 0.06;
      const rise = 0.35 + rng() * 0.35;
      const droop = 0.25 + rng() * 0.2;
      const out = new Vector3(Math.cos(around), 0, Math.sin(around));
      const from = attach.clone();
      const bladeTwist = rng() * Math.PI;
      const bladeTurn = 0.9 + rng() * 0.5;
      strip(
        6,
        up,
        (u, target) =>
          target
            .copy(from)
            .addScaledVector(out, length * u)
            .addScaledVector(up, length * (rise * u - droop * u * u)),
        (u) => width * (0.3 + 0.7 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.95 * u)), 0.6)),
        (u) => bladeTwist + u * bladeTurn,
        (u) => {
          const k = Math.min(1, u * 1.2) * (0.6 + 0.4 * t);
          return [
            BLADE_BASE[0] + (BLADE_TIP[0] - BLADE_BASE[0]) * k,
            BLADE_BASE[1] + (BLADE_TIP[1] - BLADE_BASE[1]) * k,
            BLADE_BASE[2] + (BLADE_TIP[2] - BLADE_BASE[2]) * k,
          ];
        }
      );
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Built once for the page: the far reef and its materials are cached across visits too. */
let shared: { geometries: BufferGeometry[]; material: MeshStandardMaterial } | null = null;

function sharedKelp(): { geometries: BufferGeometry[]; material: MeshStandardMaterial } {
  if (!shared) {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    material.name = OCEAN_KELP_MATERIAL_NAME;
    shared = {
      geometries: Array.from({ length: OCEAN_KELP_VARIANTS }, (_, i) => createOceanKelpBladeGeometry(i + 1)),
      material,
    };
  }
  return shared;
}

export interface OceanKelpPlant {
  /** Foot of the plant, in the holder's space. */
  base: Vector3;
  height: number;
  yaw: number;
}

/**
 * Where the library kelp stands: each instance's foot (its local y = -1, the
 * file's positions being quantized to -1..1), height and turn, in the space
 * of `root` (the far reef file's own root).
 */
export function readOceanKelpPlants(root: Object3D, isKelp: (mesh: InstancedMesh) => boolean): {
  plants: OceanKelpPlant[];
  meshes: InstancedMesh[];
} {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const meshes: InstancedMesh[] = [];
  root.traverse((node) => {
    if (node instanceof InstancedMesh && isKelp(node)) meshes.push(node);
  });
  const plants: OceanKelpPlant[] = [];
  const source = meshes[0];
  if (!source) return { plants, meshes };
  const meshToRoot = new Matrix4().multiplyMatrices(toRoot, source.matrixWorld);
  const instance = new Matrix4();
  const world = new Matrix4();
  for (let i = 0; i < source.count; i++) {
    source.getMatrixAt(i, instance);
    world.multiplyMatrices(meshToRoot, instance);
    const base = new Vector3(0, -1, 0).applyMatrix4(world);
    const top = new Vector3(0, 1, 0).applyMatrix4(world);
    const e = world.elements;
    plants.push({ base, height: top.distanceTo(base), yaw: Math.atan2(-e[2]!, e[0]!) });
  }
  return { plants, meshes };
}

/**
 * Draw the stand from blades: hides the library kelp under `root` and adds
 * the blade plants to `holder`, which must share `root`'s parent space
 * (identity between them). `prepare` gives the material the reef's water,
 * surge and fade.
 */
export function replaceOceanKelpStand(
  root: Object3D,
  holder: Object3D,
  isKelp: (mesh: InstancedMesh) => boolean,
  prepare: (material: Material) => void
): InstancedMesh[] {
  const { plants, meshes } = readOceanKelpPlants(root, isKelp);
  if (plants.length === 0) return [];
  for (const mesh of meshes) mesh.visible = false;
  const { geometries, material } = sharedKelp();
  prepare(material);
  const placed: InstancedMesh[] = [];
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const yAxis = new Vector3(0, 1, 0);
  const scale = new Vector3();
  geometries.forEach((geometry, variant) => {
    const own = plants.filter((_, i) => i % geometries.length === variant);
    if (own.length === 0) return;
    const mesh = new InstancedMesh(geometry, material, own.length);
    mesh.name = `OceanKelpStand-${variant}`;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    own.forEach((plant, i) => {
      rotation.setFromAxisAngle(yAxis, plant.yaw);
      scale.setScalar(plant.height / OCEAN_KELP_PLANT_HEIGHT);
      matrix.compose(plant.base, rotation, scale);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    holder.add(mesh);
    placed.push(mesh);
  });
  return placed;
}
