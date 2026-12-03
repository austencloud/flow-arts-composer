import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  OCEAN_EDGE_ITEMS,
  OCEAN_FIXED_CLEARANCE,
  OCEAN_FLAT_SAND_RADIUS,
  OCEAN_MOSAIC_RADIUS,
  OCEAN_SET_RESHAPE,
  OCEAN_SLAB_RING_WIDTH,
  OCEAN_SUN_DIRECTION,
  oceanEdgePlacement,
  oceanPlazaRadius,
  oceanSlabRings,
  oceanSunFootprint,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-layout.js";
import { oceanSandDriftHeight } from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-floor.js";

const facts = JSON.parse(
  readFileSync(resolve("scripts/ocean-plaza-facts.json"), "utf8")
) as { nearestFixedDistance: Record<string, number> };

describe("the sunken plaza's layout", () => {
  it("keeps every fixed piece of the set clear of a 16 m stage radius", () => {
    expect(OCEAN_FIXED_CLEARANCE).toBeGreaterThanOrEqual(16);
    for (const [name, distance] of Object.entries(facts.nearestFixedDistance)) {
      expect(distance, name).toBeGreaterThanOrEqual(16);
    }
  });

  it("keeps the lifted reef and the pulled-in arch outside 16 m", () => {
    for (const [name, reshape] of Object.entries(OCEAN_SET_RESHAPE)) {
      const authored = facts.nearestFixedDistance[name];
      expect(authored, name).toBeDefined();
      expect(reshape.nearestAfter(authored!), name).toBeGreaterThanOrEqual(16);
    }
    // The arch really comes nearer the default view than it was authored.
    const arch = OCEAN_SET_RESHAPE.OP_Arch!;
    expect(arch.nearestAfter(facts.nearestFixedDistance.OP_Arch!)).toBeLessThan(
      facts.nearestFixedDistance.OP_Arch!
    );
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

  it("keeps edge items on flat sand up to a 12 m stage", () => {
    const furthest = Math.max(...OCEAN_EDGE_ITEMS.map((item) => item.rimOffset));
    expect(oceanPlazaRadius(12) + furthest).toBeLessThanOrEqual(OCEAN_FLAT_SAND_RADIUS);
  });

  it("leaves the reef straight behind the performer clear of anything tall", () => {
    for (const item of OCEAN_EDGE_ITEMS) {
      if (item.kind === "clam" || item.kind === "coral") continue;
      const behind = Math.abs(((item.bearing % 360) + 360) % 360 - 180);
      expect(behind, item.id).toBeGreaterThanOrEqual(25);
    }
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
    for (const name of [
      "OP_Seabed",
      "OP_Reef",
      "OP_FarReef",
      "OP_Arch",
      "OP_TemplateBoat",
      "OP_TemplateRay",
      ...new Set(OCEAN_EDGE_ITEMS.map((item) => item.template)),
    ]) {
      expect(names.has(name), name).toBe(true);
    }
  });

  it("has no textures and stays inside the 4 MB model budget", () => {
    expect(json.images ?? []).toHaveLength(0);
    expect(buffer.length).toBeLessThanOrEqual(4 * 1024 * 1024);
  });
});
