/**
 * What the front of the audience sits on: folding chairs, and checked blankets
 * on the ground. Sizes in metres; a chair faces +z with its sitter's hips over
 * the origin.
 */

import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seededRandom } from "../site-walk-plan";
import type { Blanket, Chair } from "./audience-plan";

const UP = new Vector3(0, 1, 0);
/** The chair is drawn for this seat height; a lower or higher one sinks or lifts it, and its feet run on below the ground. */
const DRAWN_SEAT = 0.45;

function bar(from: [number, number, number], to: [number, number, number], radius: number): BufferGeometry {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const along = b.clone().sub(a);
  const length = along.length();
  const geometry = new CylinderGeometry(radius, radius, length, 8, 1);
  const turn = new Quaternion().setFromUnitVectors(UP, along.normalize());
  return geometry.applyMatrix4(new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)));
}

function slat(width: number, height: number, depth: number, at: [number, number, number], lean = 0): BufferGeometry {
  return new BoxGeometry(width, height, depth).applyMatrix4(new Matrix4().makeRotationX(lean).setPosition(...at));
}

/** A folding chair: a black steel frame, slats to sit on and lean against. */
export function chairShapes(): { frame: BufferGeometry; slats: BufferGeometry } {
  const frame: BufferGeometry[] = [];
  const half = 0.215;
  const back = -0.27;
  for (const side of [-1, 1]) {
    const x = half * side;
    // Front foot up through the seat's back edge to the top of the back; back foot up to the seat's front edge.
    frame.push(bar([x, -0.2, 0.36], [x, 0.4, -0.13], 0.011), bar([x, 0.4, -0.13], [x, 0.84, back - 0.07], 0.011));
    frame.push(bar([x * 0.93, -0.2, -0.37], [x * 0.93, DRAWN_SEAT - 0.03, 0.22], 0.011));
  }
  frame.push(bar([-half, 0.84, back - 0.07], [half, 0.84, back - 0.07], 0.011));
  frame.push(bar([-half, 0.13, 0.092], [half, 0.13, 0.092], 0.008), bar([-half * 0.93, 0.13, -0.093], [half * 0.93, 0.13, -0.093], 0.008));
  const slats: BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) slats.push(slat(0.41, 0.014, 0.056, [0, DRAWN_SEAT - 0.012, -0.175 + k * 0.074]));
  for (let k = 0; k < 2; k++) slats.push(slat(0.42, 0.075, 0.013, [0, 0.67 + k * 0.1, back - 0.03 - k * 0.017], -0.16));
  return { frame: mergeGeometries(frame)!, slats: mergeGeometries(slats)! };
}

type Check = { ground: string; bands: [colour: string, at: number, width: number][] };
const CHECKS: Check[] = [
  { ground: "#7d2226", bands: [["#1b1d24", 0.1, 0.26], ["#d9c9a6", 0.5, 0.035], ["#1b1d24", 0.64, 0.12]] },
  { ground: "#20362f", bands: [["#141b2a", 0.08, 0.3], ["#c8a044", 0.52, 0.03], ["#7c2a28", 0.7, 0.09]] },
  { ground: "#cdbfa4", bands: [["#6d4a36", 0.1, 0.2], ["#2c3440", 0.46, 0.07], ["#a04b3a", 0.68, 0.05]] },
  { ground: "#2b3d5c", bands: [["#d8d3c6", 0.12, 0.07], ["#12192a", 0.34, 0.26], ["#a3352f", 0.78, 0.045]] },
  { ground: "#8a6a4b", bands: [["#3a2a20", 0.1, 0.24], ["#e2d3b4", 0.48, 0.05], ["#56633f", 0.66, 0.14]] },
];

/** One repeat of a woven check, 64 threads each way. */
function checkTexture(check: Check): CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.fillStyle = check.ground;
  g.fillRect(0, 0, size, size);
  for (const across of [true, false]) {
    g.globalAlpha = 0.62;
    for (const [colour, at, width] of check.bands) {
      g.fillStyle = colour;
      if (across) g.fillRect(0, at * size, size, width * size);
      else g.fillRect(at * size, 0, width * size, size);
    }
  }
  // The twill: light and dark diagonals, one thread each.
  const step = size / 64;
  g.globalAlpha = 0.07;
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const k = (x + y) % 4;
      if (k > 1) continue;
      g.fillStyle = k === 0 ? "#ffffff" : "#000000";
      g.fillRect(x * step, y * step, step, step);
    }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const BLANKET_DEPTH = 1.5;
const REPEAT = 0.42;

/**
 * A blanket thrown on the ground: a little uneven at the edges, a few soft ridges, and a thickness to its hem.
 * `ground` is how far the ground rises at a place on the blanket, above the blanket's own middle.
 */
export function blanketShape(width: number, seed: number, ground: (x: number, z: number) => number = () => 0): BufferGeometry {
  const random = seededRandom(seed + 11);
  const waves = Array.from({ length: 5 }, () => ({ x: (random() - 0.5) * 9, z: (random() - 0.5) * 9, at: random() * 6.3, high: 0.0025 + random() * 0.004 }));
  const nx = Math.max(8, Math.round(width / 0.07));
  const nz = Math.round(BLANKET_DEPTH / 0.07);
  const place: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const u = i / nx - 0.5;
      const v = j / nz - 0.5;
      const edge = Math.min(0.5 - Math.abs(u), 0.5 - Math.abs(v));
      const ragged = 1 + 0.012 * Math.sin(u * 17 + seed) + 0.012 * Math.sin(v * 13 + seed * 2);
      const x = u * width * ragged;
      const z = v * BLANKET_DEPTH * ragged;
      const ridge = waves.reduce((sum, w) => sum + w.high * (1 + Math.sin(x * w.x + z * w.z + w.at)), 0);
      place.push(x, ground(x, z) + (edge <= 0 ? -0.02 : 0.008 + ridge * Math.min(1, edge * 14 + 0.25)), z);
      uv.push((u * width) / REPEAT, (v * BLANKET_DEPTH) / REPEAT);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(place, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Everything to sit on, as one group; call `set` with each new audience. */
export class AudienceSeats {
  readonly group = new Group();
  private readonly shapes = chairShapes();
  private readonly steel = new MeshStandardMaterial({ color: "#17181b", roughness: 0.42, metalness: 0.75 });
  private readonly wood = new MeshStandardMaterial({ color: "#4a3323", roughness: 0.6 });
  private readonly checks = new Map<number, MeshStandardMaterial>();
  private made: (Mesh | InstancedMesh)[] = [];

  constructor() {
    this.group.name = "SiteWalk_Seats";
  }

  private check(look: number): MeshStandardMaterial {
    const k = look % CHECKS.length;
    let material = this.checks.get(k);
    if (!material) {
      material = new MeshStandardMaterial({ map: checkTexture(CHECKS[k]!), roughness: 0.96 });
      this.checks.set(k, material);
    }
    return material;
  }

  set(chairs: readonly Chair[], blankets: readonly Blanket[], floor?: (p: { x: number; z: number }) => number): void {
    this.clear();
    if (chairs.length > 0) {
      const at = new Matrix4();
      const turn = new Quaternion();
      const one = new Vector3(1, 1, 1);
      for (const [geometry, material] of [
        [this.shapes.frame, this.steel],
        [this.shapes.slats, this.wood],
      ] as const) {
        const mesh = new InstancedMesh(geometry, material, chairs.length);
        chairs.forEach((chair, i) => {
          at.compose(new Vector3(chair.x, chair.y + chair.seatHeight - DRAWN_SEAT, chair.z), turn.setFromAxisAngle(UP, chair.yaw), one);
          mesh.setMatrixAt(i, at);
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.made.push(mesh);
        this.group.add(mesh);
      }
    }
    for (const blanket of blankets) {
      const sin = Math.sin(blanket.yaw);
      const cos = Math.cos(blanket.yaw);
      const ground = floor && ((x: number, z: number) => floor({ x: blanket.x + x * cos + z * sin, z: blanket.z - x * sin + z * cos }) - blanket.y);
      const mesh = new Mesh(blanketShape(blanket.width, blanket.look, ground), this.check(blanket.look));
      mesh.position.set(blanket.x, blanket.y, blanket.z);
      mesh.rotation.y = blanket.yaw;
      mesh.receiveShadow = true;
      this.made.push(mesh);
      this.group.add(mesh);
    }
  }

  private clear(): void {
    for (const mesh of this.made) {
      if (mesh instanceof InstancedMesh) mesh.dispose();
      else mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.made = [];
  }

  dispose(): void {
    this.clear();
    this.shapes.frame.dispose();
    this.shapes.slats.dispose();
    this.steel.dispose();
    this.wood.dispose();
    for (const material of this.checks.values()) {
      material.map?.dispose();
      material.dispose();
    }
  }
}
