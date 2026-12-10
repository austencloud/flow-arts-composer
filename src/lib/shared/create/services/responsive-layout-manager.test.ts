import { describe, expect, it } from "vitest";
import { isShortWideViewport } from "./responsive-layout-manager.js";

// The stacked layout leaves no room for step choices on a phone held
// sideways; a wrong size here silently hides them again (the LOOP tab drew
// none at 740x360), so the boundaries are pinned.
describe("isShortWideViewport", () => {
  it("takes phones held sideways", () => {
    expect(isShortWideViewport(740, 360)).toBe(true);
    expect(isShortWideViewport(667, 375)).toBe(true);
    expect(isShortWideViewport(640, 360)).toBe(true);
  });

  it("leaves upright phones, the unfolded Fold and squarish windows stacked", () => {
    expect(isShortWideViewport(360, 640)).toBe(false);
    expect(isShortWideViewport(375, 667)).toBe(false);
    expect(isShortWideViewport(707, 772)).toBe(false);
    expect(isShortWideViewport(700, 500)).toBe(false);
    expect(isShortWideViewport(540, 340)).toBe(false);
    expect(isShortWideViewport(600, 420)).toBe(false);
  });
});
