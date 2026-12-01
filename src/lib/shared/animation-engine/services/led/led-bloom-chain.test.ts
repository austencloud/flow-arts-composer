import { describe, expect, it } from "vitest";
import { bloomChainSizes } from "./led-bloom-chain";

/** The chain the app has always built: five halvings of the canvas, floored. */
function todaysChain(w: number, h: number) {
  const levels = [];
  let mw = w;
  let mh = h;
  for (let i = 0; i < 5; i++) {
    mw = Math.max(1, Math.floor(mw / 2));
    mh = Math.max(1, Math.floor(mh / 2));
    levels.push({ w: mw, h: mh });
  }
  return levels;
}

describe("bloomChainSizes", () => {
  it("is today's chain with no look scale, at 1, and below 1", () => {
    for (const size of [488, 650, 974, 1948, 975, 1]) {
      const want = todaysChain(size, Math.round(size * 0.6) || 1);
      for (const k of [undefined, 1, 0.6]) {
        const chain = bloomChainSizes(size, Math.round(size * 0.6) || 1, k);
        expect(chain.prefilterCount).toBe(0);
        expect(chain.levels).toEqual(want);
      }
    }
  });

  it("starts the composited levels where the look's own chain does, behind prefilter halvings", () => {
    const chain = bloomChainSizes(1948, 1948, 3);
    const look = todaysChain(650, 650);
    expect(chain.prefilterCount).toBe(2);
    expect(chain.levels.slice(0, 2).map((l) => l.w)).toEqual([974, 487]);
    const composited = chain.levels.slice(2);
    expect(composited).toHaveLength(5);
    composited.forEach((level, i) => {
      expect(Math.abs(level.w - look[i]!.w)).toBeLessThanOrEqual(1);
      expect(Math.abs(level.h - look[i]!.h)).toBeLessThanOrEqual(1);
    });
  });

  it("treats a pixel ratio a hair over 1 as 1", () => {
    const chain = bloomChainSizes(650, 650, 1.0000000298);
    expect(chain.prefilterCount).toBe(0);
    expect(chain.levels).toEqual(todaysChain(650, 650));
  });

  it("never builds a level under one pixel, however large the scale", () => {
    const chain = bloomChainSizes(40, 20, 30);
    for (const level of chain.levels) {
      expect(level.w).toBeGreaterThanOrEqual(1);
      expect(level.h).toBeGreaterThanOrEqual(1);
    }
  });
});
