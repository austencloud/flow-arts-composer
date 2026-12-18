import { describe, expect, it } from "vitest";
import { applyEffort } from "./effort-easing-unified";
import { applyEffortCurve, easeBeat, isEffortCurve } from "./effort-curve";

// Austen's Σ-VNY- tunnel, measured by Tess on 2026-12-17: LED heads tracked
// at 60 fps over 32 tapped beats, folded onto his tap grid.
const VNY = [
  0, 0.028, 0.054, 0.08, 0.106, 0.133, 0.161, 0.191, 0.223, 0.258, 0.295, 0.334,
  0.374, 0.414, 0.455, 0.497, 0.538, 0.58, 0.62, 0.662, 0.705, 0.748, 0.791,
  0.832, 0.87, 0.906, 0.939, 0.971, 1,
];
// Her two-number fit to the same footage, within 0.007 of every sample.
const vnyFit = (t: number) =>
  t +
  (-0.179 * Math.sin(2 * Math.PI * t)) / (2 * Math.PI) +
  (0.158 * (Math.cos(2 * Math.PI * t) - 1)) / (2 * Math.PI);

describe("applyEffortCurve", () => {
  it("passes through every measured sample and lands each beat exactly", () => {
    VNY.forEach((value, i) => {
      expect(applyEffortCurve(VNY, i / (VNY.length - 1))).toBeCloseTo(
        value,
        12
      );
    });
    expect(applyEffortCurve(VNY, 0)).toBe(0);
    expect(applyEffortCurve(VNY, 1)).toBe(1);
  });

  it("follows the footage between the samples, not straight lines between them", () => {
    let worst = 0;
    for (let i = 0; i <= 600; i += 1) {
      const t = i / 600;
      worst = Math.max(worst, Math.abs(applyEffortCurve(VNY, t) - vnyFit(t)));
    }
    expect(worst).toBeLessThan(0.008);
    // The measured shape: slow out of the landing, faster through the back half.
    expect(applyEffortCurve(VNY, 0.25)).toBeCloseTo(0.19, 2);
    expect(applyEffortCurve(VNY, 0.75)).toBeCloseTo(0.75, 2);
  });

  it("never steps back on a curve that only rises, however steep", () => {
    const steep = [0, 0, 0.02, 0.9, 0.98, 1];
    let previous = 0;
    for (let i = 0; i <= 1000; i += 1) {
      const value = applyEffortCurve(steep, i / 1000);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-12);
      previous = value;
    }
  });
});

describe("isEffortCurve", () => {
  it("takes a curve that starts at 0 and lands at 1", () => {
    expect(isEffortCurve(VNY)).toBe(true);
    expect(isEffortCurve([0, -0.1, 1.1, 1])).toBe(true);
  });

  it("refuses one that would miss a pictograph or is too short to shape", () => {
    expect(isEffortCurve([0, 0.5, 0.9])).toBe(false);
    expect(isEffortCurve([0.1, 0.5, 1])).toBe(false);
    expect(isEffortCurve([0, 1])).toBe(false);
    expect(isEffortCurve([0, Number.NaN, 1])).toBe(false);
    expect(isEffortCurve("dab")).toBe(false);
  });
});

describe("easeBeat", () => {
  it("uses the measured curve in place of the effort, and the effort without one", () => {
    expect(easeBeat("dab", VNY, 0.25)).toBeCloseTo(
      applyEffortCurve(VNY, 0.25),
      12
    );
    expect(easeBeat("dab", null, 0.25)).toBe(applyEffort("dab", 0.25));
  });
});
