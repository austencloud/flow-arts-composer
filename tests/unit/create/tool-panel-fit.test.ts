import { describe, expect, it } from "vitest";
import { smallestToolPanelAsk } from "#lib/features/create/shared/components/sequence-actions/sequence-actions-panel-height.js";

// Sequence Actions and a made LOOP can both ask the stacked layout for a
// smaller tool panel. The layout takes the smallest real ask; a zero is no ask.
describe("the tool panel height the layout gives way to", () => {
  it("is zero when nobody asks", () => {
    expect(smallestToolPanelAsk([0, 0])).toBe(0);
    expect(smallestToolPanelAsk([])).toBe(0);
  });

  it("is the one ask when only one part asks", () => {
    expect(smallestToolPanelAsk([214, 0])).toBe(214);
    expect(smallestToolPanelAsk([0, 187])).toBe(187);
  });

  it("is the smallest when both ask", () => {
    expect(smallestToolPanelAsk([214, 187])).toBe(187);
    expect(smallestToolPanelAsk([150, 187])).toBe(150);
  });
});
