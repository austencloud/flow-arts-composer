import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  WINTER_ENVIRONMENT_URL,
  winterStageRadius,
} from "#lib/shared/3d/environments/worlds/winter/winter-environment-world.js";
import {
  WINTER_FIXED_CLEARANCE,
  WINTER_POND_LAYOUT,
  winterChimneyTop,
  winterEdgeSpots,
  winterIceRadius,
  winterLodgeFacadeCentre,
  winterPathStart,
} from "#lib/shared/3d/environments/worlds/winter/winter-pond-layout.js";
import { ADDED_PERFORMER_STAGE_GROWTH } from "#lib/shared/3d/environments/domain/performer-stage-bounds.js";

/**
 * Winter's blue-hour pond (scripts/build-winter-pond.py, packed by
 * scripts/optimize-winter-pond.mjs). Two promises hold the place together as
 * the cast grows: nothing fixed stands inside a 16 m stage radius, and every
 * edge item keeps its own distance from the ice rim.
 */
interface PondManifest {
  bytes: number;
  sha256: string;
  fixedClearance: Record<string, number>;
}

const glbPath = resolve("static", `.${WINTER_ENVIRONMENT_URL}`);
const manifest = JSON.parse(
  readFileSync(
    resolve("static/models/winter/blue-hour-pond-manifest.json"),
    "utf8"
  )
) as PondManifest;

describe("Winter blue-hour pond layout", () => {
  it("ships the model its manifest measured, inside the size budget", () => {
    const bytes = readFileSync(glbPath);
    expect(bytes.length).toBe(manifest.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      manifest.sha256
    );
    expect(bytes.length).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it("keeps every fixed thing in the model clear of a 16 m stage", () => {
    expect(WINTER_FIXED_CLEARANCE).toBe(16);
    const roles = Object.keys(manifest.fixedClearance);
    expect(roles).toEqual(
      expect.arrayContaining(["lodge", "window", "roof", "spruce", "farSpruce"])
    );
    for (const role of roles)
      expect(manifest.fixedClearance[role], role).toBeGreaterThanOrEqual(16);
    for (const [x, z] of [winterLodgeFacadeCentre(), winterPathStart()])
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(16);
    const [cx, , cz] = winterChimneyTop();
    expect(Math.hypot(cx, cz)).toBeGreaterThanOrEqual(16);
  });

  it("moves every edge item out with the rim, at a constant distance", () => {
    const solo = winterIceRadius(winterStageRadius(3, 0));
    // Twelve performers: the canonical growth per added performer.
    const large = winterIceRadius(
      winterStageRadius(6, ADDED_PERFORMER_STAGE_GROWTH * 11)
    );
    expect(large).toBeGreaterThan(solo + 4);
    const a = winterEdgeSpots(solo);
    const b = winterEdgeSpots(large);
    expect(a.length).toBe(b.length);
    a.forEach((spot, i) => {
      const other = b[i]!;
      expect(Math.hypot(spot.x, spot.z) - solo).toBeCloseTo(spot.rimOffset, 6);
      expect(Math.hypot(other.x, other.z) - large).toBeCloseTo(
        other.rimOffset,
        6
      );
      // Same bearing: the furniture slides straight out, it does not turn.
      expect(Math.atan2(spot.x, spot.z)).toBeCloseTo(
        Math.atan2(other.x, other.z),
        6
      );
    });
    // Nothing on the edge stands on the snowbank's crest or the ice.
    const bank = WINTER_POND_LAYOUT.edge.snowbank;
    for (const spot of a)
      expect(spot.rimOffset).toBeGreaterThan(bank.rimOffset + bank.halfWidth);
  });
});
