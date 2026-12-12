import { describe, expect, it } from "vitest";
import { handSkew } from "../src/calculations/hand-skew.js";
import type { GridLocation, HandPath } from "../src/types.js";

const RING: GridLocation[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

const PLUS = { direction: "+", steps: 1 };
const MINUS = { direction: "-", steps: 1 };
const DOUBLE_PLUS = { direction: "+", steps: 2 };
const PLAIN = { direction: null, steps: 0 };

describe("handSkew", () => {
  // Read off the guide's own skew pages, docs/reference/skew-notation/ 01, 03
  // and 04. Each cell names the letter it was read from.
  it.each<[string, GridLocation, GridLocation, HandPath, object]>([
    ["A plus, red", "n", "se", "cw", PLUS],
    ["A plus, blue", "s", "w", "cw", PLAIN],
    ["M plus, red", "s", "ne", "ccw", PLUS],
    ["P plus, red", "e", "nw", "ccw", PLUS],
    ["S plus f, blue", "s", "ne", "ccw", PLUS],
    ["theta plus, red", "w", "se", "ccw", PLUS],
    ["Y plus, red", "e", "sw", "cw", PLUS],
    ["A full minus, red", "n", "ne", "cw", MINUS],
    ["A full minus, blue", "s", "sw", "cw", MINUS],
    ["M full minus, red", "s", "se", "ccw", MINUS],
    ["M full minus, blue", "w", "nw", "cw", MINUS],
    ["P full minus, red", "e", "ne", "ccw", MINUS],
    ["D plus/minus, red", "n", "se", "cw", PLUS],
    ["D plus/minus, blue", "n", "nw", "ccw", MINUS],
    ["S plus/minus l, red", "e", "nw", "ccw", PLUS],
    ["S plus/minus l, blue", "s", "se", "ccw", MINUS],
  ])("matches the guide: %s", (_cell, start, end, travel, expected) => {
    expect(handSkew(start, end, travel)).toEqual(expected);
  });

  // Every start point, both travel directions, every end. Rows are how many
  // points the hand moves along its own travel, which is all the rule reads.
  const BY_ARC = [null, MINUS, PLAIN, PLUS, DOUBLE_PLUS, null, null, null];

  it("gives the same answer from every start point, in both directions", () => {
    for (let start = 0; start < 8; start++) {
      for (const [travel, sign] of [
        ["cw", 1],
        ["ccw", -1],
      ] as const) {
        BY_ARC.forEach((expected, arc) => {
          const end = (start + sign * arc + 8) % 8;
          expect(
            handSkew(RING[start]!, RING[end]!, travel),
            `${RING[start]} to ${RING[end]} ${travel}`
          ).toEqual(expected);
        });
      }
    }
  });

  it("reads the same two points by the way the hand goes, not by the clock", () => {
    expect(handSkew("n", "se", "cw")).toEqual(PLUS);
    expect(handSkew("n", "sw", "ccw")).toEqual(PLUS);
    expect(handSkew("n", "ne", "cw")).toEqual(MINUS);
    expect(handSkew("n", "nw", "ccw")).toEqual(MINUS);
  });

  it("leaves hands that do not shift unskewed", () => {
    for (const travel of ["static", "dash", "hashIn", "hashOut"] as const) {
      expect(handSkew("n", "n", travel)).toEqual(PLAIN);
      expect(handSkew("n", "c", travel)).toEqual(PLAIN);
      expect(handSkew("n", "s", travel)).toEqual(PLAIN);
    }
  });

  it("has no answer for a shift to or from the center", () => {
    expect(handSkew("n", "c", "cw")).toBeNull();
    expect(handSkew("c", "n", "ccw")).toBeNull();
  });
});
