import { describe, expect, it } from "vitest";
import {
  FUSE_SIDE_COLUMN_MAX,
  FUSE_SIDE_MIN_FRAME,
  FUSE_STAGE_CHROME_FALLBACK,
  fuseColumnRowChrome,
  fuseColumnRowHeight,
  fuseStackedRowHeight,
  fuseStageControlsHeight,
  resolveFuseSideBySide,
  type FuseSideBySideInput,
} from "#lib/features/fuse/services/fuse-side-by-side.js";
import { FUSE_ROW_MIN_CELL } from "#lib/features/fuse/services/fuse-row-grid.js";

// What the page measured at 1024x768, Separate, English: the workspace's content
// box, the header, the stage's own chrome and the actions' natural widths.
const base: FuseSideBySideInput = {
  width: 974,
  height: 683,
  headerHeight: 70,
  gap: 12,
  chrome: {
    x: 34,
    base: 110,
    controls: 48,
    wrapWidth: 940,
    singleNeed: 620,
    twoNeed: 0,
  },
  steps: [9, 9],
  rowBudget: 116,
  actionsWidth: 224,
  flowWidth: 434,
  current: false,
};

describe("fuseStageControlsHeight", () => {
  it("is one line while the stage is wide and two once it narrows", () => {
    const wide = {
      x: 34,
      base: 110,
      controls: 48,
      wrapWidth: 940,
      singleNeed: 620,
      twoNeed: 0,
    };
    expect(fuseStageControlsHeight(wide, 940)).toBe(48);
    expect(fuseStageControlsHeight(wide, 440)).toBe(2 * 48 + 10);
  });

  it("follows the width the buttons measured in this language", () => {
    const russian = {
      x: 34,
      base: 110,
      controls: 48,
      wrapWidth: 940,
      singleNeed: 800,
      twoNeed: 440,
    };
    expect(fuseStageControlsHeight(russian, 700)).toBe(2 * 48 + 10);
    expect(fuseStageControlsHeight(russian, 801)).toBe(48);
  });

  it("reads a two-line measurement back to one line", () => {
    const narrow = {
      x: 34,
      base: 110,
      controls: 106,
      wrapWidth: 440,
      singleNeed: 620,
      twoNeed: 0,
    };
    expect(fuseStageControlsHeight(narrow, 940)).toBe(48);
    expect(fuseStageControlsHeight(narrow, 440)).toBe(106);
  });
});

describe("row heights", () => {
  it("stacked: a wide row is as tall as its two-line actions", () => {
    const h = fuseStackedRowHeight({
      width: 1326,
      budget: 144,
      steps: 9,
      gap: 4,
      actionsWidth: 224,
      flowWidth: 434,
    });
    // 12 padding + the 102px actions column (the steps are shorter).
    expect(h).toBe(114);
  });

  it("stacked: a narrow row puts the actions under the steps", () => {
    const h = fuseStackedRowHeight({
      width: 974,
      budget: 116,
      steps: 9,
      gap: 4,
      actionsWidth: 224,
      flowWidth: 434,
    });
    // padding + cells of 90 + gap + one line of actions
    expect(h).toBe(12 + 90 + 6 + 48);
  });

  it("column: the actions take one line only when they fit one", () => {
    expect(fuseColumnRowChrome(500, 434)).toBe(12 + 20 + 12 + 48);
    expect(fuseColumnRowChrome(400, 434)).toBe(12 + 20 + 12 + 102);
    // Not measured yet: the safe, taller answer.
    expect(fuseColumnRowChrome(500, 0)).toBe(12 + 20 + 12 + 102);
  });

  it("column: a row that cannot keep 72px cells in its half does not fit", () => {
    const tight = fuseColumnRowHeight({
      width: 376,
      half: 200,
      steps: 9,
      gap: 4,
      flowWidth: 434,
    });
    expect(tight.fits).toBe(false);
    const roomy = fuseColumnRowHeight({
      width: 376,
      half: 300,
      steps: 9,
      gap: 4,
      flowWidth: 434,
    });
    expect(roomy.fits).toBe(true);
    expect(roomy.height).toBeLessThanOrEqual(300);
  });
});

describe("resolveFuseSideBySide", () => {
  it("1024x768: the paths move beside a result that was a 100px strip", () => {
    const r = resolveFuseSideBySide(base);
    expect(r.frameStacked).toBeLessThan(150);
    expect(r.sideBySide).toBe(true);
    expect(r.frameBeside).toBeGreaterThan(300);
    // The column seats five 72px cells in a line, and no more than the cap.
    expect(r.columnWidth).toBeGreaterThanOrEqual(5 * FUSE_ROW_MIN_CELL + 16);
    expect(r.columnWidth).toBeLessThanOrEqual(FUSE_SIDE_COLUMN_MAX);
  });

  it("a tall window keeps the stacked layout", () => {
    const r = resolveFuseSideBySide({
      ...base,
      width: 1060,
      height: 1260,
      rowBudget: 150,
    });
    expect(r.frameStacked).toBeGreaterThan(400);
    expect(r.sideBySide).toBe(false);
    expect(r.columnWidth).toBe(0);
  });

  it("a window too narrow for a column and a useful result keeps stacking", () => {
    const r = resolveFuseSideBySide({ ...base, width: 640 });
    expect(r.sideBySide).toBe(false);
  });

  it("never goes beside for a result under the floor", () => {
    const r = resolveFuseSideBySide({ ...base, width: 700, height: 420 });
    expect(r.frameBeside < FUSE_SIDE_MIN_FRAME || !r.sideBySide).toBe(true);
  });

  it("leaves the stage the room its buttons' labels need", () => {
    const wider = {
      ...base,
      chrome: { ...base.chrome, singleNeed: 800, twoNeed: 440 },
    };
    const r = resolveFuseSideBySide(wider);
    if (r.sideBySide) {
      expect(base.width - r.columnWidth - base.gap - 34).toBeGreaterThanOrEqual(
        440
      );
    }
    // Where the labels cannot fit beside any column, the paths stay stacked.
    const none = resolveFuseSideBySide({
      ...wider,
      chrome: { ...wider.chrome, twoNeed: 700 },
    });
    expect(none.sideBySide).toBe(false);
  });

  it("makes no call before the workspace is measured", () => {
    expect(resolveFuseSideBySide({ ...base, width: 0 }).sideBySide).toBe(false);
    expect(resolveFuseSideBySide({ ...base, headerHeight: 0 }).sideBySide).toBe(
      false
    );
  });

  it("takes less to stay beside than to arrive: it does not flip back and forth", () => {
    // A window where beside is only slightly the bigger of the two.
    let borderline: FuseSideBySideInput | null = null;
    for (let height = 900; height >= 560 && !borderline; height -= 4) {
      const input = { ...base, width: 1326, height };
      const r = resolveFuseSideBySide(input);
      if (!r.sideBySide && r.frameBeside > r.frameStacked) borderline = input;
    }
    expect(borderline).not.toBeNull();
    // Already beside, the same window stays beside.
    expect(
      resolveFuseSideBySide({ ...borderline!, current: true }).sideBySide
    ).toBe(true);
  });

  it("a longer path wraps in the column instead of shrinking its cells", () => {
    const r = resolveFuseSideBySide({ ...base, steps: [17, 17] });
    // Either it still fits at the floor, or it stays stacked: never a smaller cell.
    if (r.sideBySide) {
      const row = fuseColumnRowHeight({
        width: r.columnWidth,
        half: (base.height - base.headerHeight - base.gap - base.gap) / 2,
        steps: 17,
        gap: 4,
        flowWidth: base.flowWidth,
      });
      expect(row.fits).toBe(true);
    }
  });

  it("wider actions in another language widen the column, never narrow it", () => {
    const en = resolveFuseSideBySide({ ...base, actionsWidth: 224 });
    const ru = resolveFuseSideBySide({
      ...base,
      actionsWidth: 420,
      flowWidth: 560,
    });
    if (en.sideBySide && ru.sideBySide) {
      expect(ru.columnWidth).toBeGreaterThanOrEqual(420);
    }
  });

  it("uses the fallback chrome until the stage is measured", () => {
    const r = resolveFuseSideBySide({
      ...base,
      chrome: FUSE_STAGE_CHROME_FALLBACK,
    });
    expect(r.sideBySide).toBe(true);
  });
});
