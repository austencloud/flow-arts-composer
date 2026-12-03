import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  type Material,
} from "three";
import { WINTER_POND_LAYOUT } from "./winter-pond-layout";

/**
 * The swept snow round the pond: a low bank at the rim, where the sweeping
 * piled it, then soft unswept snow that settles into the flat ground. It is
 * rebuilt whenever the rim moves, so the bank keeps its distance and its size
 * as the pond grows. Heights come from world-space noise, so the ground does
 * not slide as the ring widens.
 */

const RADIAL_STEPS = [
  -0.4, -0.15, 0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1.1, 1.25, 1.45, 1.7,
  2.0, 2.4, 2.9, 3.5, 4.2, 5.0, 6.0, 7.2, 8.6, 10.2,
];
const SEGMENTS = 220;
/** The apron fades into the authored ground by this distance past the rim. */
export const WINTER_APRON_REACH = RADIAL_STEPS[RADIAL_STEPS.length - 1]!;

function hash(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Height of the bank and the loose snow at a point `d` metres past the rim. */
export function winterApronHeight(x: number, z: number, d: number): number {
  const bank = WINTER_POND_LAYOUT.edge.snowbank;
  const n = valueNoise(x * 0.9, z * 0.9) * 0.6 + valueNoise(x * 2.3, z * 2.3) * 0.4;
  const crest = bank.height * (0.8 + 0.4 * n);
  const across = (d - bank.rimOffset) / bank.halfWidth;
  const bankHeight = crest * Math.exp(-across * across * 1.6);
  const loose =
    (valueNoise(x * 0.35 + 7, z * 0.35) * 0.16 + n * 0.05) *
    Math.min(1, Math.max(0, (d - 1.4) / 1.5));
  const settle = 1 - Math.min(1, Math.max(0, (d - 6.5) / 3.5));
  const underIce = d < 0.08 ? -0.03 : 0;
  return bankHeight + loose * settle + underIce - 0.012;
}

export interface WinterSnowApron {
  mesh: Mesh<BufferGeometry, Material>;
  setRim(rimRadius: number): void;
  setGroundY(groundY: number): void;
  dispose(): void;
}

export function createWinterSnowApron(
  material: Material,
  rimRadius: number,
  groundY: number
): WinterSnowApron {
  const rows = RADIAL_STEPS.length;
  const geometry = new BufferGeometry();
  const positions = new Float32Array(rows * SEGMENTS * 3);
  const uvs = new Float32Array(rows * SEGMENTS * 2);
  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let s = 0; s < SEGMENTS; s++) {
      const n = (s + 1) % SEGMENTS;
      const a = r * SEGMENTS + s;
      const b = (r + 1) * SEGMENTS + s;
      const c = (r + 1) * SEGMENTS + n;
      const d = r * SEGMENTS + n;
      indices.push(a, b, d, b, c, d);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));

  const mesh = new Mesh(geometry, material);
  mesh.name = "winter-snow-apron";
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.position.y = groundY;

  function build(rim: number): void {
    let k = 0;
    for (let r = 0; r < rows; r++) {
      const d = RADIAL_STEPS[r]!;
      const radius = rim + d;
      for (let s = 0; s < SEGMENTS; s++) {
        const a = (s / SEGMENTS) * Math.PI * 2;
        const x = Math.sin(a) * radius;
        const z = Math.cos(a) * radius;
        positions[k * 3] = x;
        positions[k * 3 + 1] = winterApronHeight(x, z, d);
        positions[k * 3 + 2] = z;
        // The authored ground maps x, z / 5 m (glTF flips V); match it.
        uvs[k * 2] = x / 5;
        uvs[k * 2 + 1] = z / 5;
        k += 1;
      }
    }
    geometry.attributes.position!.needsUpdate = true;
    geometry.attributes.uv!.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
  build(rimRadius);

  return {
    mesh,
    setRim: build,
    setGroundY(next) {
      mesh.position.y = next;
    },
    dispose() {
      geometry.dispose();
    },
  };
}
