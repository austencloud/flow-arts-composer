import { describe, expect, it } from "vitest";
import {
  MIN_TARGET_PX,
  POINT_RADIUS,
  dragAim,
  pairsCount,
  pairsHitRadius,
  waitingBoardAnswer,
} from "./hand-pairs-step";

const IDS = [
  "dual-shift",
  "shift",
  "cross-shift",
  "dash",
  "dual-dash",
  "static",
];

describe("pairsHitRadius", () => {
  it("keeps the grid's own radius on a board big enough for it", () => {
    expect(pairsHitRadius(600)).toBe(POINT_RADIUS);
    expect(pairsHitRadius(279)).toBe(POINT_RADIUS);
  });

  it("makes every target at least 44px across on a phone's board", () => {
    for (const board of [150, 162, 170, 188]) {
      const across = ((2 * pairsHitRadius(board)) / 950) * board;
      expect(across).toBeGreaterThanOrEqual(MIN_TARGET_PX - 1e-9);
    }
    // The 170px board Lupe measured had 27px targets.
    expect(((2 * POINT_RADIUS) / 950) * 170).toBeLessThan(MIN_TARGET_PX);
  });

  it("does not blow up while the board has no size yet", () => {
    expect(pairsHitRadius(0)).toBe(pairsHitRadius(128));
    expect(Number.isFinite(pairsHitRadius(Number.NaN))).toBe(true);
  });
});

describe("dragAim", () => {
  it("aims only the hand whose turn it is", () => {
    expect(dragAim("blue", "red", "e", "n")).toBeNull();
    expect(dragAim(null, "blue", "w", "n")).toBeNull();
  });

  it("shows an arrow and the pick's ring on the point aimed at", () => {
    expect(dragAim("blue", "blue", "w", "n")).toEqual({ to: "n", ring: "n" });
  });

  it("shows no ring when the hand would stay put", () => {
    expect(dragAim("red", "red", "e", "e")).toEqual({ to: "e", ring: null });
  });

  it("shows nothing while the drag aims at no point", () => {
    expect(dragAim("blue", "blue", "w", null)).toBeNull();
  });
});

describe("waitingBoardAnswer", () => {
  it("points a tap on the waiting board to the board whose turn it is", () => {
    expect(waitingBoardAnswer("blue", "red")).toBe("blue");
    expect(waitingBoardAnswer("red", "blue")).toBe("red");
  });

  it("stays quiet on the board whose turn it is, and while the hands play", () => {
    expect(waitingBoardAnswer("blue", "blue")).toBeNull();
    expect(waitingBoardAnswer(null, "red")).toBeNull();
  });
});

describe("pairsCount", () => {
  it("counts in numerals only", () => {
    expect(pairsCount({}, IDS)).toBe("0 / 6");
    expect(
      pairsCount({ shift: {}, dash: {}, static: {}, "dual-dash": {} }, IDS)
    ).toBe("4 / 6");
  });

  it("ignores saved ids that are no longer combinations", () => {
    expect(pairsCount({ shift: {}, "old-id": {} }, IDS)).toBe("1 / 6");
  });
});
