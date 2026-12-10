import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { drillFillLayout } from "./drill-fill-layout";

// A drilled family's tile box on the Props page at 2560x1440: the whole
// picker card, and one hand's half of it in Cat Dog.
const WIDE = { width: 1427, height: 1194 };
const HAND = { width: 696, height: 1160 };

describe("drillFillLayout", () => {
  it("sets two styles side by side in a wide pane, without towers", () => {
    const layout = drillFillLayout(2, WIDE.width, WIDE.height);
    expect(layout?.cols).toBe(2);
    const colWidth = (WIDE.width - 10) / 2;
    expect(layout!.rowHeight).toBeLessThanOrEqual(colWidth * 1.25);
  });

  it("stacks two styles in one hand's tall column instead of a thin strip", () => {
    const layout = drillFillLayout(2, HAND.width, HAND.height);
    expect(layout?.cols).toBe(1);
    // Together the rows take the whole height.
    expect(layout!.rowHeight * 2 + 10).toBeGreaterThan(HAND.height - 2);
  });

  it("centres a short last row", () => {
    expect(drillFillLayout(5, WIDE.width, WIDE.height)).toMatchObject({
      cols: 3,
      orphanIndex: 3,
      orphanStart: 2,
    });
    expect(drillFillLayout(5, HAND.width, HAND.height)).toMatchObject({
      cols: 2,
      orphanIndex: 4,
      orphanStart: 2,
    });
  });

  it("marks no orphan when every row is full", () => {
    expect(drillFillLayout(4, HAND.width, HAND.height)?.orphanIndex).toBe(-1);
  });

  it("waits for a measured box", () => {
    expect(drillFillLayout(3, 0, 600)).toBeNull();
    expect(drillFillLayout(0, 600, 600)).toBeNull();
  });

  it("gives a ten-tile family in a short wide sheet five columns, not four", () => {
    // Five styles, each as a picture and a 3D model: the case the prop grid's
    // own four-column loop drew at about three quarters of this art size.
    expect(drillFillLayout(10, 700, 420)?.cols).toBe(5);
  });

  it("lays out with the grid's own gap", () => {
    const tight = drillFillLayout(4, 400, 400, 4)!;
    const roomy = drillFillLayout(4, 400, 400)!;
    expect(tight.rowHeight).toBeGreaterThan(roomy.rowHeight);
  });
});

describe("the prop grid", () => {
  it("lays its drilled family out with this helper", () => {
    // A merge on 2026-09-25 put back the grid's old inline loop and left this
    // helper tested but unused for two and a half months.
    const grid = readFileSync(
      resolve(
        "src/lib/shared/settings/components/tabs/prop-type/PropGrid.svelte"
      ),
      "utf8"
    );
    expect(grid).toContain("drillFillLayout(");
  });
});
