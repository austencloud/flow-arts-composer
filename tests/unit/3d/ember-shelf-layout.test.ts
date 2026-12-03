import { describe, expect, it } from "vitest";

import {
  EMBER_COLUMN_RADIUS,
  EMBER_POST_OFFSET,
  EMBER_RIM_BAND,
  EMBER_RIVER_HALF_WIDTH,
  EMBER_RIVER_POINTS,
  EMBER_SMOKE_SOURCES,
  emberPostClusters,
  emberPostPlacements,
  emberRiverNearBankDistance,
  emberShelfRimRadius,
  planEmberColumnField,
} from "#lib/shared/3d/environments/worlds/ember/ember-shelf-layout.js";
import { emberBankLightPosition } from "#lib/shared/3d/environments/worlds/ember/ember-shelf-flank.js";

/** The largest stage the scene promises to hold with nothing fixed inside it. */
const LARGEST_STAGE = 16;
const STAGES = [3, 4.5, 6, 9, 12, LARGEST_STAGE];

describe("Ember shelf layout", () => {
  it("keeps nothing fixed inside a 16 m stage", () => {
    // The river's molten near edge, its shimmer and sparks, and the smoke all
    // stand outside the largest stage and outside its rim band.
    const largestRim = emberShelfRimRadius(LARGEST_STAGE);
    expect(emberRiverNearBankDistance()).toBeGreaterThan(LARGEST_STAGE);
    expect(emberRiverNearBankDistance()).toBeGreaterThan(largestRim);
    for (const point of EMBER_RIVER_POINTS) {
      expect(Math.hypot(point.x, point.z) - EMBER_RIVER_HALF_WIDTH).toBeGreaterThan(
        LARGEST_STAGE
      );
    }
    for (const smoke of EMBER_SMOKE_SOURCES) {
      expect(Math.hypot(smoke.x, smoke.z)).toBeGreaterThan(LARGEST_STAGE + 10);
    }
    const bank = emberBankLightPosition();
    expect(Math.hypot(bank.x, bank.z)).toBeGreaterThan(LARGEST_STAGE);
  });

  it("keeps the river close enough to light a solo stage", () => {
    // The lava is the light: its near edge sits within a few metres of the
    // largest stage, not off on the horizon.
    expect(emberRiverNearBankDistance()).toBeLessThan(LARGEST_STAGE + 8);
  });

  it.each(STAGES)("keeps each edge item its fixed distance from the rim at %s m", (stage) => {
    const rim = emberShelfRimRadius(stage);
    expect(rim - stage).toBeCloseTo(emberShelfRimRadius(3) - 3);
    for (const post of emberPostPlacements(rim)) {
      expect(Math.hypot(post.x, post.z) - rim).toBeCloseTo(EMBER_POST_OFFSET, 6);
    }
    // Each post is a cluster of columns; none of them crosses onto the stage.
    for (const cluster of emberPostClusters(rim)) {
      expect(cluster.length).toBeGreaterThanOrEqual(3);
      for (const column of cluster) {
        expect(Math.hypot(column.x, column.z) - EMBER_COLUMN_RADIUS).toBeGreaterThan(rim - 0.2);
      }
    }
    const field = planEmberColumnField(rim);
    for (const column of field) {
      const distance = Math.hypot(column.x, column.z);
      if (column.kind === "stage") {
        // Intact column tops: the whole stage is fitted and level to a few mm.
        expect(distance + EMBER_COLUMN_RADIUS * 0.5).toBeLessThanOrEqual(rim + 1e-9);
        expect(Math.abs(column.top)).toBeLessThanOrEqual(0.004);
      } else if (column.kind === "rim") {
        // The ragged step-down sits in the band just outside the rim.
        expect(distance).toBeGreaterThan(rim - EMBER_COLUMN_RADIUS);
        expect(distance).toBeLessThanOrEqual(rim + EMBER_RIM_BAND + 1e-9);
        expect(column.top).toBeLessThan(0);
      } else {
        expect(distance).toBeGreaterThan(rim + EMBER_RIM_BAND);
        expect(column.top).toBeLessThan(-0.25);
      }
    }
    // The rim band is always there, even where the broken apron runs out.
    expect(field.some((column) => column.kind === "rim")).toBe(true);
  });

  it("covers the whole stage with columns of one size", () => {
    for (const stage of STAGES) {
      const rim = emberShelfRimRadius(stage);
      const tops = planEmberColumnField(rim).filter((column) => column.kind === "stage");
      // Every point a performer can stand on has a column under it.
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
        for (const reach of [0, stage * 0.5, stage]) {
          const x = Math.cos(angle) * reach;
          const z = Math.sin(angle) * reach;
          const nearest = Math.min(
            ...tops.map((column) => Math.hypot(column.x - x, column.z - z))
          );
          expect(nearest).toBeLessThanOrEqual(EMBER_COLUMN_RADIUS + 1e-6);
        }
      }
      for (const column of tops) {
        expect(column.scale).toBeGreaterThan(0.95);
        expect(column.scale).toBeLessThan(1);
      }
    }
  });

  it("keeps a column's look as the stage grows", () => {
    const solo = planEmberColumnField(emberShelfRimRadius(3)).filter(
      (column) => column.kind === "stage"
    );
    const grown = planEmberColumnField(emberShelfRimRadius(12));
    for (const column of solo) {
      const same = grown.find(
        (other) => Math.abs(other.x - column.x) < 1e-9 && Math.abs(other.z - column.z) < 1e-9
      );
      expect(same).toEqual(column);
    }
  });
});
