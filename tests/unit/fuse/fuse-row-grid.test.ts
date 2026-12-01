import { describe, expect, it } from "vitest";
import {
  FUSE_ROW_MAX_CELL,
  FUSE_ROW_MIN_CELL,
  fuseRowStacksActions,
  resolveFuseRowGrid,
} from "#lib/features/fuse/services/fuse-row-grid.js";

describe("resolveFuseRowGrid", () => {
  it("keeps a short path on one line at the biggest cell", () => {
    const grid = resolveFuseRowGrid({ width: 1000, steps: 8, gap: 6, maxHeight: 130 });
    expect(grid).toMatchObject({ columns: 8, lines: 1 });
    expect(grid.cell).toBe(FUSE_ROW_MAX_CELL);
  });

  it("wraps a long path to a second line instead of shrinking below the floor", () => {
    const grid = resolveFuseRowGrid({ width: 900, steps: 16, gap: 6, maxHeight: 240 });
    expect(grid.lines).toBe(2);
    expect(grid.cell).toBeGreaterThanOrEqual(FUSE_ROW_MIN_CELL);
    expect(grid.columns * grid.cell + (grid.columns - 1) * 6).toBeLessThanOrEqual(900);
  });

  it("never goes under the floor, even with no room", () => {
    const grid = resolveFuseRowGrid({ width: 60, steps: 8, gap: 6, maxHeight: 130 });
    expect(grid.cell).toBe(FUSE_ROW_MIN_CELL);
    expect(grid.columns).toBe(1);
    expect(grid.lines).toBe(8);
  });

  it("takes the shortest block when the budget cannot be met", () => {
    const grid = resolveFuseRowGrid({ width: 600, steps: 16, gap: 6, maxHeight: 40 });
    expect(grid.cell).toBeGreaterThanOrEqual(FUSE_ROW_MIN_CELL);
    expect(grid.lines).toBeLessThanOrEqual(3);
  });
});

describe("fuseRowStacksActions", () => {
  const base = { steps: 9, gap: 4 };

  it("keeps the actions beside a usual path while name, 72px cells and actions fit", () => {
    // 118 + 28 gaps + 680 steps + 235 actions = 1061
    expect(fuseRowStacksActions({ ...base, width: 1325, actionsWidth: 235 })).toBe(false);
    expect(fuseRowStacksActions({ ...base, width: 1061, actionsWidth: 235 })).toBe(false);
    expect(fuseRowStacksActions({ ...base, width: 1060, actionsWidth: 235 })).toBe(true);
  });

  it("puts them under the steps on a mid width", () => {
    expect(fuseRowStacksActions({ ...base, width: 768, actionsWidth: 288 })).toBe(true);
  });

  it("a wider language's actions move the switch up", () => {
    expect(fuseRowStacksActions({ ...base, width: 1100, actionsWidth: 235 })).toBe(false);
    expect(fuseRowStacksActions({ ...base, width: 1100, actionsWidth: 330 })).toBe(true);
  });

  it("judges a long path by a usual one, so it wraps beside the actions", () => {
    expect(fuseRowStacksActions({ steps: 17, gap: 4, width: 1061, actionsWidth: 235 })).toBe(false);
  });

  it("makes no call before the card is measured", () => {
    expect(fuseRowStacksActions({ ...base, width: 0, actionsWidth: 288 })).toBe(false);
  });
});
