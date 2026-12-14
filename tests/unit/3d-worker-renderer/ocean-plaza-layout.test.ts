import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  OCEAN_EDGE_ITEMS,
  OCEAN_FIELD_PATCHES,
  OCEAN_FIXED_CLEARANCE,
  OCEAN_FLAT_SAND_RADIUS,
  OCEAN_LOW_EDGE_KINDS,
  OCEAN_MOSAIC_RADIUS,
  OCEAN_SLAB_RING_WIDTH,
  OCEAN_SUN_DIRECTION,
  oceanEdgePlacement,
  oceanPlazaRadius,
  oceanSlabRings,
  oceanSunFootprint,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-layout.js";
import { oceanSandDriftHeight } from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-floor.js";
import {
  OCEAN_REEF_SWAY,
  oceanReefPieceId,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-reef.js";

const facts = JSON.parse(
  readFileSync(resolve("scripts/ocean-plaza-facts.json"), "utf8")
) as { nearestFixedDistance: Record<string, number> };

/** What scripts/build-ocean-reef.py measured on the reef it exported. */
const reefFacts = JSON.parse(
  readFileSync(resolve("scripts/ocean-reef-facts.json"), "utf8")
) as {
  far: Record<string, { nearest: number; tallNearest: number | null; maxHeight: number }>;
  templates: { name: string; footprint: number }[];
};

/** The viewer's widest orbit (Viewer3DCamera's max orbit distance). */
const WIDEST_ORBIT = 25;

describe("the sunken plaza's layout", () => {
  it("keeps every fixed piece of the set clear of a 16 m stage radius", () => {
    expect(OCEAN_FIXED_CLEARANCE).toBeGreaterThanOrEqual(16);
    for (const [name, distance] of Object.entries(facts.nearestFixedDistance)) {
      expect(distance, name).toBeGreaterThanOrEqual(16);
    }
  });

  it("keeps every piece of the fixed reef outside 16 m, and its tall pieces past the widest orbit", () => {
    const groups = Object.entries(reefFacts.far);
    expect(groups.map(([name]) => name)).toEqual(
      expect.arrayContaining(["Wall", "Tower", "Arch", "Kelp", "Heads"])
    );
    for (const [name, group] of groups) {
      expect(group.nearest, name).toBeGreaterThanOrEqual(16);
      // Anything taller than a low head stands where no orbit can reach it,
      // so the camera never ends up inside the reef wall or the kelp.
      if (group.tallNearest !== null) {
        expect(group.tallNearest, name).toBeGreaterThan(WIDEST_ORBIT);
      }
    }
    // The wall and the kelp really rise: about 6 m and most of the way up.
    expect(reefFacts.far.Wall!.maxHeight).toBeGreaterThan(5);
    expect(reefFacts.far.Kelp!.maxHeight).toBeGreaterThan(8);
  });

  it("lays slabs of one size, adding rings as the plaza grows", () => {
    for (const stage of [3, 5, 8, 12, 20]) {
      const radius = oceanPlazaRadius(stage);
      const rings = oceanSlabRings(radius);
      expect(rings[0]!.inner).toBe(OCEAN_MOSAIC_RADIUS);
      expect(rings.at(-1)!.outer).toBeCloseTo(radius, 6);
      rings.forEach((ring, index) => {
        const width = ring.outer - ring.inner;
        // Every ring is the standard width; only the rim ring takes what is
        // left, between half and one and a half rings, so no sliver is laid.
        if (index < rings.length - 1) {
          expect(width).toBeCloseTo(OCEAN_SLAB_RING_WIDTH, 6);
        } else {
          expect(width).toBeGreaterThanOrEqual(OCEAN_SLAB_RING_WIDTH * 0.5);
          expect(width).toBeLessThan(OCEAN_SLAB_RING_WIDTH * 1.5 + 1e-6);
        }
        const slabLength = (2 * Math.PI * ((ring.inner + ring.outer) / 2)) / ring.count;
        expect(slabLength).toBeGreaterThan(0.75);
        expect(slabLength).toBeLessThan(1.3);
      });
    }
    expect(oceanSlabRings(oceanPlazaRadius(12)).length).toBeGreaterThan(
      oceanSlabRings(oceanPlazaRadius(3)).length + 8
    );
  });

  it("moves every edge item out with the rim, at its own distance", () => {
    for (const item of OCEAN_EDGE_ITEMS) {
      for (const stage of [3, 6, 12]) {
        const rim = oceanPlazaRadius(stage);
        const spot = oceanEdgePlacement(item, rim);
        expect(Math.hypot(spot.x, spot.z) - rim, item.id).toBeCloseTo(item.rimOffset, 6);
      }
    }
  });

  it("keeps the fixed field patches outside a 16 m stage and on flat sand", () => {
    for (const patch of OCEAN_FIELD_PATCHES) {
      const template = reefFacts.templates.find((entry) => entry.name === patch.template);
      expect(template, patch.template).toBeDefined();
      const reach = template!.footprint * patch.scale;
      expect(patch.distance - reach, patch.template).toBeGreaterThanOrEqual(16);
      expect(patch.distance + reach, patch.template).toBeLessThanOrEqual(OCEAN_FLAT_SAND_RADIUS);
    }
  });

  it("keeps edge items on flat sand up to a 12 m stage", () => {
    const furthest = Math.max(...OCEAN_EDGE_ITEMS.map((item) => item.rimOffset));
    expect(oceanPlazaRadius(12) + furthest).toBeLessThanOrEqual(OCEAN_FLAT_SAND_RADIUS);
  });

  it("leaves the reef straight behind the performer clear of anything tall", () => {
    for (const item of OCEAN_EDGE_ITEMS) {
      if (OCEAN_LOW_EDGE_KINDS.has(item.kind)) continue;
      const behind = Math.abs(((item.bearing % 360) + 360) % 360 - 180);
      expect(behind, item.id).toBeGreaterThanOrEqual(25);
    }
  });

  it("groups the coral with gaps between, not an even ring", () => {
    const bearings = OCEAN_EDGE_ITEMS.filter((item) => item.kind === "cluster")
      .map((item) => item.bearing)
      .sort((a, b) => a - b);
    expect(bearings.length).toBeGreaterThanOrEqual(5);
    expect(bearings.length).toBeLessThanOrEqual(6);
    const gaps = bearings.map((bearing, index) =>
      index === 0 ? bearing + 360 - bearings.at(-1)! : bearing - bearings[index - 1]!
    );
    // Uneven: the widest gap is well over the narrowest.
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(20);
  });

  it("drifts sand the same way against a rim of any size", () => {
    expect(oceanSandDriftHeight(0)).toBeLessThan(oceanSandDriftHeight(0.5));
    expect(oceanSandDriftHeight(3.5)).toBeCloseTo(oceanSandDriftHeight(0), 1);
  });

  it("follows the sun vector down from the surface", () => {
    const foot = oceanSunFootprint(0, 0, 12, 0);
    // Light travels away from the sun: down, and towards -x / +z here.
    expect(Math.sign(foot.x)).toBe(-Math.sign(OCEAN_SUN_DIRECTION.x));
    expect(Math.sign(foot.z)).toBe(-Math.sign(OCEAN_SUN_DIRECTION.z));
    expect(Math.hypot(foot.x, foot.z)).toBeCloseTo(
      (12 / OCEAN_SUN_DIRECTION.y) * Math.hypot(OCEAN_SUN_DIRECTION.x, OCEAN_SUN_DIRECTION.z),
      6
    );
  });
});

/** The shipped model, read as glTF JSON. */
describe("ocean-plaza.glb", () => {
  const buffer = readFileSync(resolve("static/models/ocean/ocean-plaza.glb"));
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString("utf8")) as {
    nodes: { name: string }[];
    images?: unknown[];
    materials: { name: string }[];
  };

  it("carries every node and template the runtime places", () => {
    const names = new Set(json.nodes.map((node) => node.name));
    for (const name of ["OP_Seabed", "OP_TemplateBoat", "OP_TemplateRay"]) {
      expect(names.has(name), name).toBe(true);
    }
  });

  it("has no textures and stays inside the 4 MB model budget", () => {
    expect(json.images ?? []).toHaveLength(0);
    expect(buffer.length).toBeLessThanOrEqual(4 * 1024 * 1024);
  });
});

interface GlbJson {
  nodes: { name: string; mesh?: number; children?: number[] }[];
  meshes: { primitives: { material?: number }[] }[];
  materials: { name: string }[];
  images?: { mimeType?: string }[];
  extensionsUsed?: string[];
  scenes: { nodes: number[] }[];
}

function readGlb(path: string): { bytes: number; json: GlbJson } {
  const buffer = readFileSync(resolve(path));
  const jsonLength = buffer.readUInt32LE(12);
  return {
    bytes: buffer.length,
    json: JSON.parse(buffer.subarray(20, 20 + jsonLength).toString("utf8")) as GlbJson,
  };
}

describe("the living reef's models", () => {
  const rim = readGlb("static/models/ocean/ocean-reef-rim.glb");
  const near = readGlb("static/models/ocean/ocean-reef-near.glb");
  const far = readGlb("static/models/ocean/ocean-reef-far.glb");
  const plaza = readGlb("static/models/ocean/ocean-plaza.glb");

  it("stays inside its budgets: 6 MB near, 5 MB far, meshopt and WebP", () => {
    expect(near.bytes).toBeLessThanOrEqual(6 * 1024 * 1024);
    expect(far.bytes).toBeLessThanOrEqual(5 * 1024 * 1024);
    for (const { json } of [rim, near, far]) {
      expect(json.extensionsUsed).toEqual(
        expect.arrayContaining(["EXT_meshopt_compression", "EXT_texture_webp"])
      );
      for (const image of json.images ?? []) expect(image.mimeType).toBe("image/webp");
    }
    expect(far.json.extensionsUsed).toContain("EXT_mesh_gpu_instancing");
  });

  it("keeps what the curtain waits for, the plaza and the rim set, to 1.5 MB", () => {
    expect(plaza.bytes + rim.bytes).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  it("carries a template for every edge item, and the sand", () => {
    const roots = new Set(
      [rim, near].flatMap(({ json }) => json.scenes[0]!.nodes.map((index) => json.nodes[index]!.name))
    );
    for (const template of new Set(OCEAN_EDGE_ITEMS.map((item) => item.template))) {
      expect(roots.has(template), template).toBe(true);
    }
    // The sand comes with the rim set: it is under the performer at the reveal.
    expect(rim.json.scenes[0]!.nodes.some((index) => rim.json.nodes[index]!.name === "OR_SandSwatch")).toBe(true);
  });

  it("names every material so the runtime knows its piece", () => {
    for (const { json } of [rim, near, far]) {
      for (const material of json.materials) {
        if (material.name === "OR_Sand") continue;
        expect(oceanReefPieceId(material.name), material.name).not.toBeNull();
      }
    }
    // Every piece that sways is really in the reef, so the surge reaches it.
    const pieces = new Set(
      [...near.json.materials, ...far.json.materials].map((material) =>
        oceanReefPieceId(material.name)
      )
    );
    for (const piece of Object.keys(OCEAN_REEF_SWAY)) {
      expect(pieces.has(piece), piece).toBe(true);
    }
  });
});
