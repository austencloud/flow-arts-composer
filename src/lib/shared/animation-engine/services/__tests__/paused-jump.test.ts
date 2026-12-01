import { describe, expect, it } from "vitest";
import { isPausedJump } from "../paused-jump";

const base = {
  isPlaying: false,
  previousStepDrawn: true,
  previousStep: 3,
  currentStep: 4,
};

describe("isPausedJump", () => {
  it("counts a paused jump of a beat", () => {
    expect(isPausedJump(base)).toBe(true);
    expect(isPausedJump({ ...base, currentStep: 1 })).toBe(true);
  });
  it("never counts half a beat or less", () => {
    expect(isPausedJump({ ...base, currentStep: 3.5 })).toBe(false);
    expect(isPausedJump({ ...base, currentStep: 2.7 })).toBe(false);
    expect(isPausedJump({ ...base, currentStep: 3 })).toBe(false);
  });
  it("never counts while playing or on the first drawn frame", () => {
    expect(isPausedJump({ ...base, isPlaying: true, currentStep: 9 })).toBe(false);
    expect(isPausedJump({ ...base, previousStepDrawn: false, currentStep: 9 })).toBe(false);
  });
  it("uses the shorter way round a seamless loop", () => {
    const loop = { ...base, isSeamlesslyLoopable: true, totalSteps: 16 };
    expect(isPausedJump({ ...loop, previousStep: 15.8, currentStep: 0.2 })).toBe(false);
    expect(isPausedJump({ ...loop, previousStep: 15, currentStep: 8 })).toBe(true);
  });
  it("falls back to the plain distance without a length or a seamless loop", () => {
    const wrap = { ...base, previousStep: 15.8, currentStep: 0.2 };
    expect(isPausedJump({ ...wrap, isSeamlesslyLoopable: true })).toBe(true);
    expect(isPausedJump({ ...wrap, totalSteps: 16 })).toBe(true);
  });
});
