import {
  BufferGeometry,
  CircleGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  type Material,
} from "three";
import {
  OCEAN_MOSAIC_RADIUS,
  OCEAN_PLAZA_TOP,
  OCEAN_SAND_LEVEL,
  oceanSlabRings,
} from "./ocean-plaza-layout";

/**
 * The plaza floor: old worn slabs in rings round a mosaic, a kerb at the rim
 * and sand drifted against it. It is the one part of the set that grows with
 * the stage, so it is built here rather than in Blender. Slab size never
 * changes; a bigger plaza gets more rings. Every slab is its own little
 * block, a few millimetres proud or sunk and very slightly tilted, with the
 * sand showing in the joints between them.
 */

const JOINT = 0.035;
const SLAB_DEPTH = 0.09;
const EDGE_WEAR = 0.025;
const KERB_WIDTH = 0.42;
const KERB_HEIGHT = 0.05;
const KERB_LENGTH = 0.75;
/** The sand drift runs from under the kerb to this far beyond the rim. */
export const OCEAN_SAND_DRIFT_REACH = 3.2;
const DRIFT_PEAK = 0.16;

function seeded(seed: number): () => number {
  let state = Math.floor(seed * 2147483646) % 2147483646;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

class GeometryWriter {
  positions: number[] = [];
  normals: number[] = [];
  edges: number[] = [];
  tints: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, edge: number, tint: number): number {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.edges.push(edge);
    this.tints.push(tint);
    return this.positions.length / 3 - 1;
  }

  build(indices: number[]): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("aEdge", new Float32BufferAttribute(this.edges, 1));
    geometry.setAttribute("aTint", new Float32BufferAttribute(this.tints, 1));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

interface SectorBlock {
  inner: number;
  outer: number;
  start: number;
  end: number;
  top: number;
  tiltX: number;
  tiltZ: number;
  tint: number;
}

/**
 * One block: a worn top (a flat field whose outer band dips by EDGE_WEAR to
 * round the arrises) and four sides down to the sand.
 */
function writeBlock(writer: GeometryWriter, indices: number[], block: SectorBlock): void {
  const arcSteps = Math.max(2, Math.ceil(((block.end - block.start) * block.outer) / 0.22));
  const radialSteps = 3;
  const midR = (block.inner + block.outer) / 2;
  const midA = (block.start + block.end) / 2;
  const cx = Math.sin(midA) * midR;
  const cz = Math.cos(midA) * midR;
  const width = block.outer - block.inner;
  const arc = (block.end - block.start) * midR;
  const grid: number[][] = [];
  const heightAt = (x: number, z: number, edge: number) =>
    block.top + (x - cx) * block.tiltX + (z - cz) * block.tiltZ - EDGE_WEAR * (1 - edge);
  for (let i = 0; i <= radialSteps; i += 1) {
    const u = i / radialSteps;
    const r = block.inner + width * u;
    const row: number[] = [];
    for (let j = 0; j <= arcSteps; j += 1) {
      const v = j / arcSteps;
      const a = block.start + (block.end - block.start) * v;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      const fromEdge = Math.min(u * width, (1 - u) * width, v * arc, (1 - v) * arc);
      const edge = Math.min(1, fromEdge / 0.12);
      row.push(writer.vertex(x, heightAt(x, z, edge), z, 0, 1, 0, edge, block.tint));
    }
    grid.push(row);
  }
  for (let i = 0; i < radialSteps; i += 1) {
    for (let j = 0; j < arcSteps; j += 1) {
      const a = grid[i]![j]!;
      const b = grid[i + 1]![j]!;
      const c = grid[i + 1]![j + 1]!;
      const d = grid[i]![j + 1]!;
      indices.push(a, b, d, b, c, d);
    }
  }
  // Sides: down to below the sand.
  const bottom = OCEAN_SAND_LEVEL - 0.04;
  const side = (ring: number[], nx: (k: number) => number, nz: (k: number) => number, flip: boolean) => {
    const base = ring.map((index, k) => {
      const x = writer.positions[index * 3]!;
      const z = writer.positions[index * 3 + 2]!;
      return writer.vertex(x, bottom, z, nx(k), 0, nz(k), 0, block.tint);
    });
    const topRow = ring.map((index, k) => {
      const x = writer.positions[index * 3]!;
      const y = writer.positions[index * 3 + 1]!;
      const z = writer.positions[index * 3 + 2]!;
      return writer.vertex(x, y, z, nx(k), 0, nz(k), 0, block.tint);
    });
    for (let k = 0; k < ring.length - 1; k += 1) {
      if (flip) indices.push(base[k]!, topRow[k]!, base[k + 1]!, topRow[k]!, topRow[k + 1]!, base[k + 1]!);
      else indices.push(base[k]!, base[k + 1]!, topRow[k]!, topRow[k]!, base[k + 1]!, topRow[k + 1]!);
    }
  };
  const angleOf = (row: number[], k: number) =>
    block.start + ((block.end - block.start) * k) / (row.length - 1);
  const outerRow = grid[radialSteps]!;
  const innerRow = grid[0]!;
  side(outerRow, (k) => Math.sin(angleOf(outerRow, k)), (k) => Math.cos(angleOf(outerRow, k)), false);
  side(innerRow, (k) => -Math.sin(angleOf(innerRow, k)), (k) => -Math.cos(angleOf(innerRow, k)), true);
  const startColumn = grid.map((row) => row[0]!);
  const endColumn = grid.map((row) => row[row.length - 1]!);
  side(startColumn, () => -Math.cos(block.start), () => Math.sin(block.start), false);
  side(endColumn, () => Math.cos(block.end), () => -Math.sin(block.end), true);
}

/** Every slab of a plaza of the given radius, as one geometry. */
export function buildOceanSlabGeometry(plazaRadius: number): BufferGeometry {
  const writer = new GeometryWriter();
  const indices: number[] = [];
  const random = seeded(0.4127);
  oceanSlabRings(plazaRadius).forEach((ring, ringIndex) => {
    // Stagger the joints ring to ring, like laid stone.
    const offset = (ringIndex % 2) * 0.5 + random() * 0.3;
    for (let index = 0; index < ring.count; index += 1) {
      const jitter = (random() - 0.5) * 0.25;
      const step = (Math.PI * 2) / ring.count;
      const start = (index + offset + jitter * 0.5) * step;
      const end = (index + 1 + offset + jitter * 0.5) * step;
      const middle = (ring.inner + ring.outer) / 2;
      const jointAngle = JOINT / middle / 2;
      writeBlock(writer, indices, {
        inner: ring.inner + JOINT / 2,
        outer: ring.outer - JOINT / 2,
        start: start + jointAngle,
        end: end - jointAngle,
        top: OCEAN_PLAZA_TOP - random() * 0.012,
        tiltX: (random() - 0.5) * 0.012,
        tiltZ: (random() - 0.5) * 0.012,
        tint: 0.82 + random() * 0.3,
      });
    }
  });
  return writer.build(indices);
}

/** The kerb: a ring of longer, slightly raised stones at the rim. */
export function buildOceanKerbGeometry(plazaRadius: number): BufferGeometry {
  const writer = new GeometryWriter();
  const indices: number[] = [];
  const random = seeded(0.913);
  const middle = plazaRadius + KERB_WIDTH / 2;
  const count = Math.max(12, Math.round((Math.PI * 2 * middle) / KERB_LENGTH));
  const step = (Math.PI * 2) / count;
  for (let index = 0; index < count; index += 1) {
    const jointAngle = JOINT / middle / 2;
    writeBlock(writer, indices, {
      inner: plazaRadius + JOINT,
      outer: plazaRadius + KERB_WIDTH,
      start: index * step + jointAngle,
      end: (index + 1) * step - jointAngle,
      top: OCEAN_PLAZA_TOP + KERB_HEIGHT - random() * 0.03,
      tiltX: (random() - 0.5) * 0.03,
      tiltZ: (random() - 0.5) * 0.03,
      tint: 0.78 + random() * 0.28,
    });
  }
  return writer.build(indices);
}

/**
 * The drift: a ring of sand banked against the kerb, falling away to the
 * seabed. Its height depends only on the distance from the rim, so it looks
 * the same round a plaza of any size.
 */
export function oceanSandDriftHeight(distanceFromRim: number): number {
  if (distanceFromRim <= 0) return OCEAN_SAND_LEVEL;
  const rise = Math.min(1, distanceFromRim / 0.55);
  const fall = Math.max(0, 1 - (distanceFromRim - 0.55) / (OCEAN_SAND_DRIFT_REACH - 0.55));
  const shape = distanceFromRim < 0.55 ? Math.sin((rise * Math.PI) / 2) : fall * fall * (3 - 2 * fall);
  return OCEAN_SAND_LEVEL + 0.01 + DRIFT_PEAK * shape;
}

export function buildOceanSandDriftGeometry(plazaRadius: number): BufferGeometry {
  const writer = new GeometryWriter();
  const indices: number[] = [];
  const start = plazaRadius + KERB_WIDTH * 0.55;
  const radialSteps = 14;
  const around = Math.max(96, Math.round(Math.PI * 2 * (start + 1.5) / 0.35));
  const rows: number[][] = [];
  for (let i = 0; i <= radialSteps; i += 1) {
    const t = i / radialSteps;
    const reach = t * OCEAN_SAND_DRIFT_REACH;
    const r = start + reach;
    const row: number[] = [];
    for (let j = 0; j <= around; j += 1) {
      const a = (Math.PI * 2 * j) / around;
      // Uneven banks: some sides drift deeper than others.
      const lump = 0.75 + 0.35 * Math.sin(a * 3 + 0.7) * Math.sin(a * 5 + 1.9);
      const y = OCEAN_SAND_LEVEL + (oceanSandDriftHeight(reach + 0.05) - OCEAN_SAND_LEVEL) * lump;
      row.push(writer.vertex(Math.sin(a) * r, y, Math.cos(a) * r, 0, 1, 0, 1, 1));
    }
    rows.push(row);
  }
  for (let i = 0; i < radialSteps; i += 1) {
    for (let j = 0; j < around; j += 1) {
      const a = rows[i]![j]!;
      const b = rows[i + 1]![j]!;
      const c = rows[i + 1]![j + 1]!;
      const d = rows[i]![j + 1]!;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geometry = writer.build(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface OceanPlazaFloor {
  object: Group;
  readonly radius: number;
  setRadius(plazaRadius: number): void;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

export function createOceanPlazaFloor(options: {
  plazaRadius: number;
  slabMaterial: Material;
  mosaicMaterial: Material;
  sandMaterial: Material;
}): OceanPlazaFloor {
  const object = new Group();
  object.name = "OceanPlazaFloor";
  const mosaic = new Mesh(
    new CircleGeometry(OCEAN_MOSAIC_RADIUS - JOINT / 2, 72),
    options.mosaicMaterial
  );
  mosaic.name = "OceanPlazaMosaic";
  mosaic.rotation.x = -Math.PI / 2;
  mosaic.position.y = OCEAN_PLAZA_TOP - 0.004;
  mosaic.receiveShadow = true;
  const slabs = new Mesh(new BufferGeometry(), options.slabMaterial);
  slabs.name = "OceanPlazaSlabs";
  slabs.receiveShadow = true;
  const kerb = new Mesh(new BufferGeometry(), options.slabMaterial);
  kerb.name = "OceanPlazaKerb";
  kerb.receiveShadow = true;
  const drift = new Mesh(new BufferGeometry(), options.sandMaterial);
  drift.name = "OceanPlazaSandDrift";
  drift.receiveShadow = true;
  object.add(mosaic, slabs, kerb, drift);

  let radius = 0;
  function setRadius(plazaRadius: number): void {
    if (plazaRadius === radius) return;
    radius = plazaRadius;
    slabs.geometry.dispose();
    kerb.geometry.dispose();
    drift.geometry.dispose();
    slabs.geometry = buildOceanSlabGeometry(plazaRadius);
    kerb.geometry = buildOceanKerbGeometry(plazaRadius);
    drift.geometry = buildOceanSandDriftGeometry(plazaRadius);
  }
  setRadius(options.plazaRadius);

  return {
    object,
    get radius() {
      return radius;
    },
    setRadius,
    setShadows(enabled) {
      // The kerb is low; only it is worth a place in the shadow map.
      kerb.castShadow = enabled;
    },
    dispose() {
      mosaic.geometry.dispose();
      slabs.geometry.dispose();
      kerb.geometry.dispose();
      drift.geometry.dispose();
      object.clear();
    },
  };
}
