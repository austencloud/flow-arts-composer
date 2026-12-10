import { describe, expect, it } from "vitest";

import {
  BLOSSOM_BAND_WIDTH,
  BLOSSOM_BENCHES,
  BLOSSOM_CAMERA_CLEAR_ARC,
  BLOSSOM_EDGE_GAPS,
  BLOSSOM_FIXED_CLEARANCE,
  BLOSSOM_FLAT_RADIUS,
  BLOSSOM_HUNG_LANTERNS,
  BLOSSOM_MOON_DIRECTION,
  BLOSSOM_RIM_ROCKS,
  BLOSSOM_STONE_LANTERNS,
  BLOSSOM_TERRACE_TOP,
  getBlossomFixedPoints,
  getBlossomLanternPlacement,
  getBlossomPathLanterns,
  getBlossomPondNearestRadius,
  getBlossomSteppingStones,
  getBlossomTerraceRadius,
} from "#lib/shared/3d/environments/worlds/blossom/blossom-garden-layout.js";
import { BLOSSOM_MAX_LANTERNS } from "#lib/shared/3d/environments/worlds/blossom/blossom-materials.js";
import { CANONICAL_PERFORMER_ANCHOR_Y } from "#lib/shared/3d/environments/domain/stage-coordinate-frame.js";

/** The largest stage the rule covers (Austen's "the stage grows"). */
const LARGEST_STAGE = 12;

describe("Blossom garden layout", () => {
  it("keeps every fixed thing beyond a 16 m stage radius", () => {
    expect(BLOSSOM_FIXED_CLEARANCE).toBe(16);
    for (const point of getBlossomFixedPoints()) {
      expect(Math.hypot(point.x, point.z), point.name).toBeGreaterThanOrEqual(16);
    }
    expect(getBlossomPondNearestRadius()).toBeGreaterThanOrEqual(16);
  });

  it("gives each edge item a fixed distance from the rim", () => {
    expect(BLOSSOM_EDGE_GAPS).toEqual({
      moss: 0,
      gravel: 0.45,
      stoneLanterns: 0.95,
      benches: 2.45,
      rocks: 2,
      petalDrifts: -0.9,
      lawnPetalsTo: 7,
      steppingStones: BLOSSOM_BAND_WIDTH + 0.35,
    });
    for (const lantern of BLOSSOM_STONE_LANTERNS) {
      expect(lantern.rimOffset).toBe(BLOSSOM_EDGE_GAPS.stoneLanterns);
    }
    for (const bench of BLOSSOM_BENCHES) {
      expect(bench.rimOffset).toBe(BLOSSOM_EDGE_GAPS.benches);
    }
    for (const rock of BLOSSOM_RIM_ROCKS) {
      expect(rock.rimOffset).toBeGreaterThanOrEqual(BLOSSOM_EDGE_GAPS.rocks);
    }
  });

  it("keeps the edge on the flat floor and inside the fixed ring at the largest stage", () => {
    const rim = getBlossomTerraceRadius(LARGEST_STAGE, 4.5);
    expect(rim).toBeGreaterThanOrEqual(LARGEST_STAGE);
    const outermost = Math.max(
      BLOSSOM_BAND_WIDTH,
      ...BLOSSOM_BENCHES.map((bench) => bench.rimOffset),
      ...BLOSSOM_RIM_ROCKS.map((rock) => rock.rimOffset)
    );
    expect(rim + outermost).toBeLessThan(BLOSSOM_FLAT_RADIUS);
    expect(rim + outermost).toBeLessThan(BLOSSOM_FIXED_CLEARANCE);
  });

  it("grows the terrace from the stage radius and the cast's growth", () => {
    const solo = getBlossomTerraceRadius(3, 0);
    expect(getBlossomTerraceRadius(3, 1.5)).toBeGreaterThan(solo);
    expect(getBlossomTerraceRadius(9, 0)).toBeGreaterThan(9);
    for (const radius of [3, 6, LARGEST_STAGE]) {
      const rim = getBlossomTerraceRadius(radius, 0);
      BLOSSOM_STONE_LANTERNS.forEach((_, index) => {
        const lantern = getBlossomLanternPlacement(index, rim);
        expect(Math.hypot(lantern.x, lantern.z) - rim).toBeCloseTo(0.95, 6);
      });
      for (const stone of getBlossomSteppingStones(rim)) {
        const distance = Math.hypot(stone.x, stone.z);
        expect(distance - rim).toBeGreaterThan(BLOSSOM_BAND_WIDTH);
        expect(distance).toBeLessThan(BLOSSOM_FLAT_RADIUS);
      }
    }
  });

  it("puts the terrace top on the performer anchor", () => {
    expect(BLOSSOM_TERRACE_TOP).toBe(CANONICAL_PERFORMER_ANCHOR_Y);
  });

  it("keeps the moon behind and above the performer, clear of the lanterns", () => {
    expect(BLOSSOM_MOON_DIRECTION.length()).toBeCloseTo(1, 6);
    expect(BLOSSOM_MOON_DIRECTION.z).toBeGreaterThan(0.9);
    expect(BLOSSOM_MOON_DIRECTION.y).toBeGreaterThan(0.15);
    // No stone lantern straight behind the performer from the opening view.
    for (const lantern of BLOSSOM_STONE_LANTERNS) {
      expect(Math.abs(lantern.azimuth)).toBeGreaterThan(30);
    }
    expect(BLOSSOM_HUNG_LANTERNS.length).toBeGreaterThan(3);
  });

  it("keeps the camera-facing arc of the rim clear of rocks and benches", () => {
    // Rim azimuths are fixed, so this holds at every stage size.
    for (const item of [...BLOSSOM_RIM_ROCKS, ...BLOSSOM_BENCHES]) {
      expect(Math.abs(item.azimuth)).toBeLessThan(BLOSSOM_CAMERA_CLEAR_ARC);
    }
  });

  it("lines the stepping stones with path lanterns that fit the lantern slots", () => {
    const free = BLOSSOM_MAX_LANTERNS - BLOSSOM_STONE_LANTERNS.length - BLOSSOM_HUNG_LANTERNS.length;
    for (const stage of [1.2, 3, 6, LARGEST_STAGE]) {
      const rim = getBlossomTerraceRadius(stage, 0);
      const lanterns = getBlossomPathLanterns(rim);
      expect(lanterns.length).toBeLessThanOrEqual(free);
      for (const lantern of lanterns) {
        const r = Math.hypot(lantern.x, lantern.z);
        expect(r).toBeGreaterThan(rim + BLOSSOM_BAND_WIDTH);
        expect(r).toBeLessThan(BLOSSOM_FLAT_RADIUS);
      }
    }
    expect(getBlossomPathLanterns(getBlossomTerraceRadius(1.2, 0)).length).toBeGreaterThan(3);
  });
});
