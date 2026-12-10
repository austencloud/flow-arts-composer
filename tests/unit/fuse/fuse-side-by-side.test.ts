import { describe, expect, it } from "vitest";
import {
  FUSE_SIDE_COLUMN_MAX,
  FUSE_SIDE_MIN_FRAME,
  FUSE_STAGE_CHROME_FALLBACK,
  fuseColumnRowChrome,
  fuseColumnRowHeight,
  fuseRowHeadsActions,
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

  // An upright 768x1024 tablet, English: the row's width and the actions'
  // natural widths as the page measured them.
  const upright = {
    width: 730,
    budget: 150,
    steps: 9,
    gap: 4,
    actionsWidth: 288,
    flowWidth: 434,
  };

  it("upright tablet: the name moves up beside the actions and the steps take one line", () => {
    expect(fuseRowHeadsActions(upright)).toBe(true);
    // padding + one line of actions beside the name + gap + one line of 77px
    // cells across the whole row, in place of 12 + two lines of 73 + 6 + 48.
    expect(fuseStackedRowHeight(upright)).toBe(12 + 48 + 6 + 77);
  });

  it("keeps the name column when the row would only grow its cells", () => {
    // 1024x768: beside the name the steps already fit one line.
    const wide = { ...upright, width: 974, budget: 116, actionsWidth: 224 };
    expect(fuseRowHeadsActions(wide)).toBe(false);
    expect(fuseStackedRowHeight(wide)).toBe(12 + 90 + 6 + 48);
  });

  it("keeps the name column when the name and the actions cannot share a line", () => {
    const longWords = { ...upright, flowWidth: 640 };
    expect(fuseRowHeadsActions(longWords)).toBe(false);
    // The actions take two lines under two lines of steps.
    expect(fuseStackedRowHeight(longWords)).toBe(12 + 150 + 6 + 102);
    // Not measured yet: the safe answer.
    expect(fuseRowHeadsActions({ ...upright, flowWidth: 0 })).toBe(false);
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

  it("column: on a big screen a path's steps grow past a stacked row's 110", () => {
    // 2560x1440: a 560px column, each path given about 640px of its height.
    const row = fuseColumnRowHeight({
      width: 560,
      half: 640,
      steps: 9,
      gap: 4,
      flowWidth: 434,
    });
    const chrome = fuseColumnRowChrome(560, 434);
    const cell = (row.height - chrome - 2 * 4) / 3;
    expect(cell).toBeGreaterThan(110);
    expect(cell).toBeLessThanOrEqual(160);
    expect(row.fits).toBe(true);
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

  it("upright tablet: the height the rows give up goes to the result", () => {
    const r = resolveFuseSideBySide({
      ...base,
      width: 730,
      height: 900,
      rowBudget: 150,
      actionsWidth: 288,
    });
    // Two rows of 143 in place of 216: the square is 350, not 204.
    expect(r.frameStacked).toBe(900 - 70 - 3 * 12 - 2 * 143 - 110 - 48);
    expect(r.sideBySide).toBe(false);
  });

  it("1920x1080: a result left small in a wide stage gets the paths beside it", () => {
    // Measured on a 1920x1080 window (4K at 200%), Separate, English. Stacked,
    // the result was a 467px square in an 1800px-wide stage, black on both
    // sides; a cap of 400px on the stacked result kept it there.
    const r = resolveFuseSideBySide({
      ...base,
      width: 1798,
      height: 1032,
      headerHeight: 74,
      gap: 18,
      chrome: {
        x: 50,
        base: 138,
        controls: 54,
        wrapWidth: 1748,
        singleNeed: 620,
        twoNeed: 0,
      },
      rowBudget: 150,
    });
    expect(r.frameStacked).toBeGreaterThan(400);
    expect(r.sideBySide).toBe(true);
    expect(r.frameBeside).toBeGreaterThanOrEqual(r.frameStacked * 1.25);
  });

  it("a small gain is no reason to move the paths", () => {
    // Beside must beat stacked by a quarter and by 60px before the paths move.
    for (let height = 1400; height >= 560; height -= 8) {
      const r = resolveFuseSideBySide({ ...base, width: 1326, height });
      if (r.sideBySide) {
        expect(r.frameBeside).toBeGreaterThanOrEqual(
          Math.max(r.frameStacked + 60, r.frameStacked * 1.25)
        );
      }
    }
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
    // A window where beside is only slightly the bigger of the two: with no
    // cap on the stacked result, that is a tall one.
    let borderline: FuseSideBySideInput | null = null;
    for (let height = 1400; height >= 560 && !borderline; height -= 4) {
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

  it("two 32-step paths still leave a real result beside them", () => {
    // 1366x768 used to stack them in five lines of 72px cells each and leave
    // the result 0px, its buttons cut in half.
    const r = resolveFuseSideBySide({
      ...base,
      width: 1270,
      steps: [33, 33],
    });
    expect(r.sideBySide).toBe(true);
    expect(r.frameBeside).toBeGreaterThanOrEqual(FUSE_SIDE_MIN_FRAME);
  });

  it("a longer path fits the column at its own floor, or stays stacked", () => {
    const r = resolveFuseSideBySide({ ...base, steps: [17, 17] });
    // Either it fits at its floor, or it stays stacked: never under the floor.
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

  it("with Customize docked, the width the result cannot use stays in its stage", () => {
    // A wide stage whose result is bound by height: with Customize shut the
    // spare width widens the paths' column. Customize docks beside the result
    // and needs that width, so while it is open the column keeps the least
    // width its rows fit, and the paths stay beside.
    const wide: FuseSideBySideInput = {
      ...base,
      width: 1798,
      height: 1032,
      headerHeight: 74,
      gap: 18,
      chrome: {
        x: 50,
        base: 138,
        controls: 54,
        wrapWidth: 1748,
        singleNeed: 620,
        twoNeed: 0,
      },
      rowBudget: 150,
      current: true,
    };
    const shut = resolveFuseSideBySide(wide);
    const open = resolveFuseSideBySide({ ...wide, customizeDocked: true });
    expect(shut.sideBySide).toBe(true);
    expect(open.sideBySide).toBe(true);
    expect(open.columnWidth).toBeLessThan(shut.columnWidth);
    expect(open.frameBeside).toBe(shut.frameBeside);
  });
});
