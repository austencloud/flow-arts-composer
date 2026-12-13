import { describe, expect, it } from "vitest";
import {
  shownStepNumber,
  foldedTo,
  shownSteps,
  type RunsFold,
} from "#lib/shared/create/domain/loop-goal-display.js";

const fold = (open: boolean): RunsFold => ({
  shown: 4,
  total: 16,
  open,
  line: "",
  count: "",
  toggle: () => {},
});

describe("shownSteps", () => {
  const steps = Array.from({ length: 16 }, (_, index) => index);

  it("draws one pass while folded", () => {
    expect(foldedTo(fold(false))).toBe(4);
    expect(shownSteps(steps, foldedTo(fold(false)))).toEqual([0, 1, 2, 3]);
  });

  // A new list tells the grid its steps changed, and it plays their arrival.
  it("hands the grid the very same list when nothing is folded away", () => {
    expect(foldedTo(null)).toBeNull();
    expect(foldedTo(fold(true))).toBeNull();
    expect(shownSteps(steps, null)).toBe(steps);
  });
});

describe("shownStepNumber", () => {
  it("follows the film through the one pass on screen", () => {
    expect(
      [1, 4, 5, 8, 13, 16].map((step) => shownStepNumber(step, fold(false)))
    ).toEqual([1, 4, 1, 4, 1, 4]);
  });

  it("leaves the start, no highlight and an open fold alone", () => {
    expect(shownStepNumber(0, fold(false))).toBe(0);
    expect(shownStepNumber(null, fold(false))).toBeNull();
    expect(shownStepNumber(13, fold(true))).toBe(13);
    expect(shownStepNumber(13, null)).toBe(13);
  });
});
