import { describe, expect, it } from "vitest";
import { shiftPropTurn } from "../../src/analysis/index.js";

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);

/**
 * How far an anti prop turns against the hand, in degrees, by turn count and
 * by how far the hand travels. No turns on 45 and 135 is drawn in the skew
 * guide (docs/reference/skew-notation/, pages 02 to 04). Half and whole turns
 * follow from the app's facing rule. Quarter counts and the half-way arc are a
 * proposal by the same rule.
 */
const ANTI: ReadonlyArray<
  [turns: number, short: number, plain: number, long: number, halfWay: number]
> = [
  [0, 135, 90, 45, 0],
  [0.25, 180, 135, 90, 45],
  [0.5, 225, 180, 135, 90],
  [0.75, 270, 225, 180, 135],
  [1, 315, 270, 225, 180],
  [1.5, 405, 360, 315, 270],
  [2, 495, 450, 405, 360],
];
const ARCS = [45, 90, 135, 180] as const;

describe("how far a prop turns on a shift", () => {
  for (const hand of [1, -1] as const) {
    const way = hand === 1 ? "clockwise" : "counter-clockwise";

    it.each(ANTI)(`anti, %d turns, hand going ${way}`, (turns, ...expected) => {
      ARCS.forEach((arc, index) => {
        const travel = (hand * arc * Math.PI) / 180;
        // An anti prop turns against its hand.
        const turned = shiftPropTurn("anti", travel, turns, -hand as 1 | -1);
        expect(degrees(turned) * -hand, `${arc} degree arc`).toBeCloseTo(
          expected[index]!
        );
      });
    });

    it(`pro is the hand's travel plus its turns, hand going ${way}`, () => {
      for (const arc of ARCS) {
        for (const turns of [0, 0.25, 0.5, 1, 2]) {
          const travel = (hand * arc * Math.PI) / 180;
          expect(
            degrees(shiftPropTurn("pro", travel, turns, hand)) * hand
          ).toBe(arc + turns * 180);
        }
      }
    });
  }

  it("mirrors the hand on a plain quarter, as it always has", () => {
    for (const travel of [Math.PI / 2, -Math.PI / 2]) {
      // Whatever direction is stored, a no-turn anti goes against the hand.
      for (const direction of [1, -1] as const) {
        expect(shiftPropTurn("anti", travel, 0, direction)).toBeCloseTo(
          -travel
        );
      }
    }
  });

  it("adds no turn for a hand that does not travel", () => {
    expect(shiftPropTurn("anti", 0, 0, 1)).toBe(0);
  });
});
