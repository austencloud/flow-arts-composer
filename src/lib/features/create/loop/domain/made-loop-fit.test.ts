import { describe, expect, it } from "vitest";
import { madeLoopPanelAsk, type MadeLoopFitInput } from "./made-loop-fit";

// A 360 by 591 phone with a made LOOP showing: the workbench is 320 tall, the
// stage under the bar 264, and the made panel needs 135.
const madeOnPhone: MadeLoopFitInput = {
  showsMade: true,
  compact: true,
  drawerOpen: false,
  stepOpen: false,
  doneNeed: 135,
  workbenchHeight: 320,
  stageHeight: 264,
};

describe("made LOOP panel ask", () => {
  it("asks for the bar plus the made panel, with a pixel of slack", () => {
    expect(madeLoopPanelAsk(madeOnPhone)).toBe(320 - 264 + 135 + 1);
  });

  it("stands down while a step is open, so the editor gets its usual room", () => {
    expect(madeLoopPanelAsk({ ...madeOnPhone, stepOpen: true })).toBe(0);
  });

  it("asks again once the step is closed", () => {
    const open = madeLoopPanelAsk({ ...madeOnPhone, stepOpen: true });
    const closed = madeLoopPanelAsk({ ...madeOnPhone, stepOpen: false });
    expect(open).toBe(0);
    expect(closed).toBeGreaterThan(0);
  });

  it.each([
    ["the film, all five or the pickers show", { showsMade: false }],
    ["the screen is wider than a stacked phone", { compact: false }],
    ["Sequence Actions' drawer is open", { drawerOpen: true }],
    ["the made panel has not been measured", { doneNeed: 0 }],
    ["the workbench has not been measured", { workbenchHeight: 0 }],
  ] as const)("asks for nothing while %s", (_, change) => {
    expect(madeLoopPanelAsk({ ...madeOnPhone, ...change })).toBe(0);
  });
});
