import { describe, expect, it } from "vitest";
import {
  analyzeDifficultyMotions,
  calculateDifficultyLevelFromMotions,
} from "../src/difficulty-analysis.js";

describe("difficulty analysis", () => {
  it("classifies drawn turns independently of generation settings", () => {
    expect(
      analyzeDifficultyMotions([
        { startOrientation: "in", endOrientation: "out", turns: 1 },
      ])
    ).toEqual({ level: 2, trigger: "turns" });
  });

  it("lets a non-radial visible orientation outrank turns", () => {
    expect(
      analyzeDifficultyMotions([
        { startOrientation: "in", endOrientation: "out", turns: "fl" },
        { startOrientation: "clock", endOrientation: "out", turns: 0 },
      ])
    ).toEqual({ level: 3, trigger: "nonRadial" });
  });

  it("reads quarter turns and interradial orientations as level four", () => {
    const four = { level: 4, trigger: "interradial" };
    expect(analyzeDifficultyMotions([{ turns: 0.25 }])).toEqual(four);
    expect(analyzeDifficultyMotions([{ turns: 2.75 }])).toEqual(four);
    for (const orientation of [
      "clockIn",
      "clockOut",
      "counterIn",
      "counterOut",
    ]) {
      expect(
        analyzeDifficultyMotions([{ turns: 0, startOrientation: orientation }])
      ).toEqual(four);
    }
    // Above level three wherever it falls in the sequence.
    expect(
      calculateDifficultyLevelFromMotions([
        { endOrientation: "clock" },
        { turns: 0.75 },
      ])
    ).toBe(4);
  });

  it("never lifts whole turns, half turns or floats to level four", () => {
    for (const turns of [0, 0.5, 1, 1.5, 2, 2.5, 3, -1, "fl", null] as const) {
      expect(
        calculateDifficultyLevelFromMotions([{ turns, endOrientation: "out" }])
      ).toBeLessThanOrEqual(2);
      expect(
        calculateDifficultyLevelFromMotions([
          { turns, endOrientation: "clock" },
        ])
      ).toBe(3);
    }
  });

  it("reads a skewed beat as level five, above everything else", () => {
    expect(analyzeDifficultyMotions([{ turns: 0 }], { skewed: true })).toEqual({
      level: 5,
      trigger: "skewed",
    });
    expect(
      calculateDifficultyLevelFromMotions([{ turns: 0.25 }], { skewed: true })
    ).toBe(5);
  });

  it("leaves a sequence that touches the center on its old number", () => {
    const places = { skewed: true, center: true };
    expect(calculateDifficultyLevelFromMotions([{ turns: 0 }], places)).toBe(1);
    expect(calculateDifficultyLevelFromMotions([{ turns: 0.25 }], places)).toBe(
      2
    );
    expect(
      calculateDifficultyLevelFromMotions(
        [{ startOrientation: "clock" }],
        places
      )
    ).toBe(3);
  });

  it("keeps null and empty motion collections at level one", () => {
    expect(calculateDifficultyLevelFromMotions([])).toBe(1);
    expect(calculateDifficultyLevelFromMotions([null, undefined])).toBe(1);
  });
});
