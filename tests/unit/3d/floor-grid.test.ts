/**
 * The floor grid follows the performer's current step: all eight points on a
 * beat whose hands touch both families, today's four everywhere else. Levels
 * 1 to 3 must not move, so the public corpus is checked beat by beat.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GridLocation as L } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  BOX_HAND_POINTS,
  BOX_OUTER_POINTS,
  DIAMOND_HAND_POINTS,
  DIAMOND_OUTER_POINTS,
  floorGridForStep,
  getHandPoints,
  getOuterPoints,
  isHandPoint,
  sequenceHasSkewedStep,
  stepPointFamilies,
} from "#lib/shared/3d/domain/constants/grid-layout.js";
import {
  rebuildPublicSequence,
  type PublicSequenceDocument,
} from "#lib/shared/3d/diagnostics/sweep/sweep-sequence-corpus.js";

type Loc = (typeof L)[keyof typeof L];
const hand = (startLocation: Loc, endLocation: Loc) => ({
  startLocation,
  endLocation,
});

const RING = [L.NORTH, L.NORTHEAST, L.EAST, L.SOUTHEAST, L.SOUTH, L.SOUTHWEST, L.WEST, L.NORTHWEST];

/** Build steps from per-hand location tracks; the first entry is the start pose. */
function steps(left: Loc[], right: Loc[]) {
  const configs = left.map((_, i) => {
    const prev = Math.max(i - 1, 0);
    return {
      left: hand(left[prev]!, left[i]!),
      right: hand(right[prev]!, right[i]!),
    };
  });
  // The same beats the two ways the viewer meets them.
  return Object.assign(configs, {
    steps: configs.map((c) => ({ motions: c })),
  });
}

describe("point lists", () => {
  it("keeps diamond and box as they were", () => {
    expect(getHandPoints("diamond")).toBe(DIAMOND_HAND_POINTS);
    expect(getOuterPoints("diamond")).toBe(DIAMOND_OUTER_POINTS);
    expect(getHandPoints("box")).toBe(BOX_HAND_POINTS);
    expect(getOuterPoints("box")).toBe(BOX_OUTER_POINTS);
  });

  it("gives skewed all eight points in ring order", () => {
    expect([...getHandPoints("skewed")]).toEqual(RING);
    expect([...getOuterPoints("skewed")]).toEqual(RING);
    expect(isHandPoint("skewed", L.NORTHEAST)).toBe(true);
    expect(isHandPoint("skewed", L.NORTH)).toBe(true);
    expect(isHandPoint("skewed", L.CENTER)).toBe(false);
  });
});

describe("stepPointFamilies", () => {
  it("is diamond when every location is a cardinal", () => {
    expect(stepPointFamilies({ left: hand(L.WEST, L.NORTH), right: hand(L.EAST, L.SOUTH) })).toBe("diamond");
  });
  it("is box when every location is an intercardinal", () => {
    expect(stepPointFamilies({ left: hand(L.NORTHEAST, L.SOUTHEAST), right: hand(L.SOUTHWEST, L.NORTHWEST) })).toBe("box");
  });
  it("is skewed when one hand crosses families", () => {
    expect(stepPointFamilies({ left: hand(L.WEST, L.NORTHWEST), right: hand(L.EAST, L.SOUTH) })).toBe("skewed");
  });
  it("is skewed when the hands sit in different families", () => {
    expect(stepPointFamilies({ left: hand(L.NORTHEAST, L.SOUTHEAST), right: hand(L.EAST, L.SOUTH) })).toBe("skewed");
  });
  it("reads a single hand when the other is missing", () => {
    expect(stepPointFamilies({ left: hand(L.WEST, L.NORTH), right: null })).toBe("diamond");
    expect(stepPointFamilies({ left: undefined, right: hand(L.NORTHEAST, L.SOUTHWEST) })).toBe("box");
  });
  it("is null when no location is a ring point", () => {
    expect(stepPointFamilies({ left: hand(L.CENTER, L.CENTER), right: null })).toBeNull();
    expect(stepPointFamilies({ left: null, right: null })).toBeNull();
  });
  it("ignores a centre location beside ring points", () => {
    expect(stepPointFamilies({ left: hand(L.CENTER, L.NORTH), right: hand(L.EAST, L.SOUTH) })).toBe("diamond");
  });
});

describe("floorGridForStep", () => {
  const plain = steps(
    [L.WEST, L.NORTH, L.EAST, L.SOUTH, L.WEST],
    [L.EAST, L.SOUTH, L.WEST, L.NORTH, L.EAST]
  );
  const stays = steps(
    [L.SOUTH, L.SOUTHWEST, L.NORTHWEST, L.NORTHEAST, L.SOUTHEAST],
    [L.NORTH, L.EAST, L.SOUTH, L.WEST, L.NORTH]
  );
  const short = steps(
    [L.WEST, L.NORTH, L.NORTHEAST, L.SOUTHEAST, L.SOUTH],
    [L.EAST, L.SOUTH, L.SOUTHWEST, L.NORTHWEST, L.NORTH]
  );

  it("plain diamond stays diamond at every step", () => {
    expect(sequenceHasSkewedStep(plain.steps)).toBe(false);
    for (const step of plain) expect(floorGridForStep(step, plain.steps, "diamond")).toBe("diamond");
  });

  it("stays: diamond start pose, then skewed for every beat", () => {
    expect(sequenceHasSkewedStep(stays.steps)).toBe(true);
    expect(stays.map((s) => floorGridForStep(s, stays.steps, "diamond"))).toEqual([
      "diamond", "skewed", "skewed", "skewed", "skewed",
    ]);
  });

  it("short: follows each beat", () => {
    expect(short.map((s) => floorGridForStep(s, short.steps, "diamond"))).toEqual([
      "diamond", "diamond", "skewed", "box", "skewed",
    ]);
  });

  it("falls back to the stored grid with no current step or no ring points", () => {
    expect(floorGridForStep(null, short.steps, "box")).toBe("box");
    expect(floorGridForStep({ left: hand(L.CENTER, L.CENTER), right: null }, short.steps, "box")).toBe("box");
  });

  it("returns the stored grid for every step when nothing is skewed", () => {
    for (const step of plain) expect(floorGridForStep(step, plain.steps, "box")).toBe("box");
  });
});

describe("Levels 1 to 3 do not move", () => {
  it("returns the stored grid for every step of every public sequence", () => {
    const snapshot = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, "../../../static/data/snapshots/public-sequences.json"),
        "utf8"
      )
    ) as { documents: PublicSequenceDocument[] };
    let rebuiltCount = 0;
    for (const document of snapshot.documents) {
      const sequence = rebuildPublicSequence(document);
      if (!sequence) continue;
      rebuiltCount++;
      const stored =
        sequence.gridMode ??
        sequence.startPlacement?.gridMode ??
        (sequence as { startingPlacement?: { gridMode?: string } }).startingPlacement?.gridMode ??
        sequence.steps[0]?.gridMode ??
        "diamond";
      const storedGrid = stored === "box" ? "box" : "diamond";
      const asConfigs = sequence.steps.map((step) => ({
        left: step.motions?.left ?? null,
        right: step.motions?.right ?? null,
      }));
      expect(sequenceHasSkewedStep(sequence.steps), sequence.id).toBe(false);
      for (const config of asConfigs) {
        expect(floorGridForStep(config, sequence.steps, storedGrid)).toBe(storedGrid);
      }
    }
    expect(rebuiltCount).toBeGreaterThan(500);
  });
});
