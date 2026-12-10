import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Group, Mesh, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { beforeAll, describe, expect, it } from "vitest";

import {
  castFrameBox,
  castFrameCenter,
  fitCastDistance,
} from "#lib/shared/3d/camera/cast-framing.js";
import { getBlossomOpeningCamera } from "#lib/shared/3d/environments/scenes/cherry-blossom/blossom-site.js";
import {
  BLOSSOM_BENCHES,
  BLOSSOM_GARDEN_LAYOUT,
  BLOSSOM_RIM_ROCKS,
  BLOSSOM_TERRACE_TOP,
  blossomRimPlacement,
  getBlossomTerraceRadius,
} from "#lib/shared/3d/environments/worlds/blossom/blossom-garden-layout.js";

/**
 * Jace's 2026-12-03 blocker: at a 12 m cast the viewer parks its camera 24 m
 * out on the front axis, and a fixed azalea mound of the garden model stood
 * 1.8 m in front of the lens, a black dome over the lower half of the frame.
 * This casts rays from the cameras the viewer really uses, for casts of 1 to
 * 12 m, through the shipped garden model to the performers and the near rim.
 */

// Mirrors of viewer-3d-state's private framing constants (fov, fit clamp).
const VIEWER_CAMERA_FOV_DEG = 50;
const VIEWER_FIT_MAX_DISTANCE = 24;
/** The front-stage shot's eye is at shoulder height, 0.9 m above the deck. */
const EYE_ABOVE_DECK = 0.9;
/** Performer reach: a hand plus half a staff. */
const REACH = 1.3;
/** The picture tool's stage (1410 x 740) and a portrait phone. */
const ASPECTS = [1410 / 740, 0.5];

let garden: Group;

beforeAll(async () => {
  const bytes = readFileSync(
    process.env.BLOSSOM_GARDEN_GLB ?? join(process.cwd(), "static/models/blossom/blossom_garden_r2.glb")
  );
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise<{ scene: Group }>((resolve, reject) =>
    loader.parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      "",
      resolve as never,
      reject
    )
  );
  garden = gltf.scene;
  // BT_* meshes are templates the stage copies onto the rim; the model keeps
  // them at its origin and they are never drawn there.
  const templates: Mesh[] = [];
  garden.traverse((object) => {
    if ((object as Mesh).isMesh && object.name.startsWith("BT_")) templates.push(object as Mesh);
  });
  for (const template of templates) template.removeFromParent();
  garden.updateMatrixWorld(true);
});

/** Six performers on a ring: the picture tool's custom casts, scaled. */
function ring(radius: number): { x: number; z: number }[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    return { x: Math.sin(a) * radius, z: Math.cos(a) * radius };
  });
}

/** Garden-local eye for a cast, as viewer-3d-state's front-stage shot fits it. */
function castEye(performers: { x: number; z: number }[], aspect: number): Vector3 {
  const deck = 0;
  const box = castFrameBox(
    performers.map((position) => ({ position, reach: REACH })),
    deck
  )!;
  const center = castFrameCenter(box);
  center.y = EYE_ABOVE_DECK;
  const distance = fitCastDistance(center, { x: 0, y: 0, z: -1 }, box, {
    fovDeg: VIEWER_CAMERA_FOV_DEG,
    aspect,
    maxDistance: VIEWER_FIT_MAX_DISTANCE,
  });
  return new Vector3(center.x, BLOSSOM_TERRACE_TOP + EYE_ABOVE_DECK, center.z - distance);
}

function shots(): { label: string; eye: Vector3; performers: { x: number; z: number }[]; rim: number }[] {
  const list = [];
  for (const portrait of [false, true]) {
    // The solo opens on Blossom's own authored camera (viewer coordinates:
    // y is height above the shoulder anchor, so add the deck and the anchor).
    const [x, y, z] = getBlossomOpeningCamera(portrait).position;
    list.push({
      label: `solo ${portrait ? "portrait" : "landscape"}`,
      eye: new Vector3(x, BLOSSOM_TERRACE_TOP + EYE_ABOVE_DECK + y, z),
      performers: [{ x: 0, z: 0 }],
      rim: getBlossomTerraceRadius(1.2, 0),
    });
  }
  for (let size = 1; size <= 12; size += 1) {
    const performers = ring(size * 0.9);
    for (const aspect of ASPECTS) {
      list.push({
        label: `${size} m cast, aspect ${aspect.toFixed(2)}`,
        eye: castEye(performers, aspect),
        performers,
        rim: getBlossomTerraceRadius(size, 0),
      });
    }
  }
  return list;
}

describe("Blossom camera corridor", () => {
  it("lets every viewer camera see the performers and the near rim past the garden", () => {
    const raycaster = new Raycaster();
    const blocked: string[] = [];
    for (const shot of shots()) {
      const targets = [
        new Vector3(0, BLOSSOM_TERRACE_TOP + 0.15, -shot.rim + 0.3),
        ...shot.performers.flatMap((p) => [
          new Vector3(p.x, BLOSSOM_TERRACE_TOP + 0.15, p.z),
          new Vector3(p.x, BLOSSOM_TERRACE_TOP + 1.5, p.z),
        ]),
      ];
      for (const target of targets) {
        const toTarget = target.clone().sub(shot.eye);
        const length = toTarget.length();
        raycaster.set(shot.eye, toTarget.normalize());
        raycaster.far = length - 0.2;
        const hit = raycaster.intersectObject(garden, true)[0];
        if (hit) blocked.push(`${shot.label}: ${(hit.object as Mesh).name} at ${hit.distance.toFixed(1)} m`);
      }
    }
    expect(blocked).toEqual([]);
  });

  it("keeps the lower half of every frame open to the ground", () => {
    // The mound hid the lower middle of the frame: rays down through the lower
    // view must meet the ground (or the terrace, which the model lacks) first.
    const raycaster = new Raycaster();
    const blocked: string[] = [];
    for (const shot of shots()) {
      const ahead = new Vector3(-shot.eye.x, 0, -shot.eye.z).normalize();
      for (const pitch of [-6, -12, -18, -23]) {
        for (const yaw of [-24, -12, 0, 12, 24]) {
          const direction = ahead
            .clone()
            .applyAxisAngle(new Vector3(0, 1, 0), (yaw * Math.PI) / 180);
          direction.y = Math.tan((pitch * Math.PI) / 180);
          raycaster.set(shot.eye, direction.normalize());
          raycaster.far = Infinity;
          const hit = raycaster.intersectObject(garden, true)[0];
          if (hit && !/Ground/i.test(hit.object.name))
            blocked.push(`${shot.label}: ${hit.object.name} at pitch ${pitch}, yaw ${yaw}`);
        }
      }
    }
    expect([...new Set(blocked)]).toEqual([]);
  });

  it("never puts the camera inside or right behind a fixed object", () => {
    const near: string[] = [];
    const point = new Vector3();
    for (const shot of shots()) {
      garden.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh || /Ground|Hills|Sky/i.test(mesh.name)) return;
        const position = mesh.geometry.getAttribute("position");
        for (let i = 0; i < position.count; i += 1) {
          point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
          if (Math.hypot(point.x - shot.eye.x, point.z - shot.eye.z) < 3) {
            near.push(`${shot.label}: ${mesh.name}`);
            return;
          }
        }
      });
    }
    expect([...new Set(near)]).toEqual([]);
  });

  it("keeps rim rocks and benches out of every camera's line to the cast", () => {
    for (const shot of shots()) {
      for (const item of [...BLOSSOM_RIM_ROCKS, ...BLOSSOM_BENCHES]) {
        const p = blossomRimPlacement(item.azimuth, shot.rim, item.rimOffset);
        for (const target of [{ x: 0, z: -shot.rim + 0.3 }, ...shot.performers]) {
          // Distance in plan from the rock to the camera-to-target segment.
          const dx = target.x - shot.eye.x;
          const dz = target.z - shot.eye.z;
          const t = Math.max(0, Math.min(1, ((p.x - shot.eye.x) * dx + (p.z - shot.eye.z) * dz) / (dx * dx + dz * dz)));
          const gap = Math.hypot(shot.eye.x + dx * t - p.x, shot.eye.z + dz * t - p.z);
          expect(gap, `${shot.label}: rim item at ${item.azimuth}`).toBeGreaterThan(0.9);
        }
      }
    }
  });

  it("states the corridor the garden build keeps clear", () => {
    expect(BLOSSOM_GARDEN_LAYOUT.cameraCorridor.to).toBeGreaterThan(VIEWER_FIT_MAX_DISTANCE + 6);
  });
});
