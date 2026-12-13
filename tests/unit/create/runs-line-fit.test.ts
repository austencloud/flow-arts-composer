import { describe, expect, it } from "vitest";
import {
  fitTimelineRows,
  TIMELINE_TOUCH_FLOOR,
  WORKBENCH_EDGE_RESERVE,
} from "#lib/shared/create/utils/grid-calculations.js";

// The LOOP tab's grid box on 360-wide phones, measured on main with a made
// LOOP of 4 steps: 358 wide, and 260, 309 and 365 tall in windows 591, 640
// and 740 tall. The runs line takes its height out of that box.
const BOX_WIDTH = 358;
const BOX_HEIGHTS = [260, 309, 365];
const LINE = 36;

/** The grid's own fit, as StepGrid asks for it for a made LOOP on a phone. */
function cellSize(stepCount: number, own: number, height: number) {
  const fit = fitTimelineRows({
    steps: Array.from({ length: stepCount }, () => ({ duration: 1 })),
    beatsPerRow: own,
    sizingWidth: BOX_WIDTH - 2 * WORKBENCH_EDGE_RESERVE,
    containerHeight: height,
    popReserve: WORKBENCH_EDGE_RESERVE,
    hasStart: true,
    isNarrow: true,
    partLength: own,
    minUnit: TIMELINE_TOUCH_FLOOR,
  });
  return fit?.unitSize ?? null;
}

describe("16 open steps under the runs line on a 360-wide phone", () => {
  // Null: the steps don't fit at the touch floor, so the grid keeps legible
  // cells and scrolls.
  it("fit in fours from 640 tall, and in twos nowhere", () => {
    expect(
      BOX_HEIGHTS.map((height) => [
        height,
        cellSize(16, 2, height - LINE),
        cellSize(16, 4, height - LINE),
      ])
    ).toEqual([
      [260, null, null],
      [309, null, 57],
      [365, null, 62],
    ]);
  });

  it("would fit in fours at 591 tall without the line, and not with a 32px one", () => {
    expect(cellSize(16, 4, 260)).toBe(54);
    expect(cellSize(16, 4, 260 - 32)).toBeNull();
  });
});
