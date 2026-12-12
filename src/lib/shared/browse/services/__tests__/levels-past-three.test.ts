import { describe, expect, it } from "vitest";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { BrowseFilterType } from "#lib/shared/persistence/domain/enums/filtering-enums.js";
import { applyFilter } from "../browse-filter.js";
import { offeredLevels } from "../browse-sorter.js";

const motion = (turns: number, endOrientation: string, end = "e") => ({
  startLocation: "n",
  endLocation: end,
  startOrientation: "in",
  endOrientation,
  turns,
  isVisible: true,
});
const still = { ...motion(0, "in"), startLocation: "s", endLocation: "w" };
const seq = (id: string, left: object, level?: number) =>
  ({
    id,
    steps: [{ motions: { left, right: still } }],
    ...(level !== undefined && { level }),
  }) as unknown as SequenceData;

const plain = seq("plain", motion(0, "in"));
const whole = seq("whole", motion(1, "out"));
const half = seq("half", motion(0.5, "clock"));
const quarter = seq("quarter", motion(0.25, "clockIn"));
const skewed = seq("skewed", motion(0, "in", "se"));
const threeLevels = [plain, whole, half];

const ids = (pool: SequenceData[], level: number) =>
  applyFilter(pool, BrowseFilterType.DIFFICULTY, level).map((s) => s.id);

describe("Browse levels past 3", () => {
  it("keeps the menu at 1 to 3 while nothing in the pool is higher", () => {
    expect(offeredLevels([])).toEqual([1, 2, 3]);
    expect(offeredLevels(threeLevels)).toEqual([1, 2, 3]);
  });

  it("offers only the higher level the pool holds", () => {
    expect(offeredLevels([...threeLevels, quarter])).toEqual([1, 2, 3, 4]);
    expect(offeredLevels([...threeLevels, skewed])).toEqual([1, 2, 3, 5]);
    expect(offeredLevels([seq("stored", motion(0, "in"), 4)])).toContain(4);
  });

  it("finds a quarter-turn sequence at 4 and a skewed one at 5, nowhere else", () => {
    const pool = [...threeLevels, quarter, skewed];
    expect([1, 2, 3, 4, 5].map((level) => ids(pool, level))).toEqual([
      ["plain"],
      ["whole"],
      ["half"],
      ["quarter"],
      ["skewed"],
    ]);
  });
});
