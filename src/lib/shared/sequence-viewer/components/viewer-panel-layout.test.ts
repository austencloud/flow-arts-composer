import { beforeEach, describe, expect, it } from "vitest";
import {
  clearViewerCardPaneBoxes,
  readViewerCardPaneBox,
  rememberViewerCardPaneBox,
  rememberViewerSplitCardPaneBox,
  resolveViewerCardMotionBox,
  resolveViewerPaneRevealReady,
  resolveViewerPanelLayout,
  SIDEWAYS_PRACTICE_LANE_WIDTH,
} from "./viewer-panel-layout";

const desktop = {
  isFullscreen: false,
  fullscreenStackVertical: false,
  isMobile: false,
  isLandscapeMobile: false,
  adaptiveVerticalSplit: false,
  focusedPane: null,
  practiceActive: false,
  practiceCanvasFraction: 0.5,
} as const;

describe("resolveViewerPanelLayout with a user split share", () => {
  it("uses the share for the unfocused Side by Side split", () => {
    expect(
      resolveViewerPanelLayout({
        ...desktop,
        userSplitShares: { horizontal: 0.62 },
      })
    ).toEqual({
      direction: "horizontal",
      sizes: [0.62, 0.38],
    });
  });

  it("keeps 50/50 when no share is given for the resolved axis", () => {
    expect(resolveViewerPanelLayout(desktop).sizes).toEqual([1, 1]);
    expect(
      resolveViewerPanelLayout({
        ...desktop,
        userSplitShares: { vertical: 0.4 },
      }).sizes
    ).toEqual([1, 1]);
    expect(
      resolveViewerPanelLayout({
        ...desktop,
        adaptiveVerticalSplit: true,
        userSplitShares: { vertical: 0.4 },
      })
    ).toEqual({ direction: "vertical", sizes: [0.4, 0.6] });
  });

  it("lets focus and Practice override the share", () => {
    expect(
      resolveViewerPanelLayout({
        ...desktop,
        userSplitShares: { horizontal: 0.62, vertical: 0.4 },
        focusedPane: "image",
      }).sizes
    ).toEqual([0, 1]);
    expect(
      resolveViewerPanelLayout({
        ...desktop,
        userSplitShares: { horizontal: 0.62, vertical: 0.4 },
        practiceActive: true,
        practiceCanvasFraction: 0.38,
      }).sizes
    ).toEqual([0.38, 0.62]);
  });
});

describe("Practice on a phone held sideways", () => {
  const sidewaysPractice = {
    ...desktop,
    isLandscapeMobile: true,
    practiceActive: true,
    sideways: true,
  };

  it("holds the lane at its fixed width beside a canvas pane that takes the rest", () => {
    expect(resolveViewerPanelLayout(sidewaysPractice)).toEqual({
      direction: "horizontal",
      sizes: [1, 1],
      previewPreferredSize: `${SIDEWAYS_PRACTICE_LANE_WIDTH}px`,
    });
  });

  it("ignores the canvas fraction and any user share", () => {
    expect(
      resolveViewerPanelLayout({
        ...sidewaysPractice,
        practiceCanvasFraction: 0.38,
        userSplitShares: { horizontal: 0.62 },
      }).previewPreferredSize
    ).toBe(`${SIDEWAYS_PRACTICE_LANE_WIDTH}px`);
  });

  it("leaves landscape phones that are not sideways on the shared split", () => {
    expect(
      resolveViewerPanelLayout({ ...sidewaysPractice, sideways: false })
    ).toEqual({ direction: "horizontal", sizes: [0.5, 0.5] });
  });

  it("leaves the layout alone outside Practice", () => {
    expect(
      resolveViewerPanelLayout({ ...sidewaysPractice, practiceActive: false })
        .previewPreferredSize
    ).toBeUndefined();
  });

  it("reveals the narrow lane once it is nearly open, not at the general floor", () => {
    const lane = {
      pane: "image" as const,
      focusedPane: null,
      direction: "horizontal" as const,
      height: 340,
      stageWidth: 436,
      stageHeight: 340,
      minWidth: SIDEWAYS_PRACTICE_LANE_WIDTH * 0.9,
    };
    expect(
      resolveViewerPaneRevealReady({ ...lane, width: SIDEWAYS_PRACTICE_LANE_WIDTH })
    ).toBe(true);
    expect(resolveViewerPaneRevealReady({ ...lane, width: 40 })).toBe(false);
    expect(
      resolveViewerPaneRevealReady({
        ...lane,
        minWidth: undefined,
        width: SIDEWAYS_PRACTICE_LANE_WIDTH,
      })
    ).toBe(false);
  });

  it("reveals the portrait foot at its own content height, under the general floor", () => {
    const foot = {
      pane: "image" as const,
      focusedPane: null,
      direction: "vertical" as const,
      width: 411,
      stageWidth: 411,
      stageHeight: 666,
      minHeight: 72,
    };
    expect(resolveViewerPaneRevealReady({ ...foot, height: 188 })).toBe(true);
    expect(resolveViewerPaneRevealReady({ ...foot, height: 1 })).toBe(false);
    expect(
      resolveViewerPaneRevealReady({ ...foot, minHeight: undefined, height: 188 })
    ).toBe(false);
  });

  // A 390x844 phone with Share open: the stage above the sheet is 415 tall and
  // each stacked pane settles at 208, under the general floor. Both used to
  // stay hidden, leaving an empty stage behind the sheet.
  it("shows both side-by-side panes once each nearly fills its half of a short stage", () => {
    const shared = {
      focusedPane: null,
      direction: "vertical" as const,
      width: 390,
      stageWidth: 390,
      stageHeight: 415,
    };
    expect(
      resolveViewerPaneRevealReady({ ...shared, pane: "animation", height: 208 })
    ).toBe(true);
    expect(
      resolveViewerPaneRevealReady({ ...shared, pane: "image", height: 207 })
    ).toBe(true);
    // Still a sliver while it opens: wait.
    expect(
      resolveViewerPaneRevealReady({ ...shared, pane: "image", height: 60 })
    ).toBe(false);
    // A focused pane fills the stage, so it waits for most of the whole stage.
    expect(
      resolveViewerPaneRevealReady({
        ...shared,
        focusedPane: "animation",
        pane: "animation",
        height: 208,
      })
    ).toBe(false);
  });

  it("keeps the general floor for side-by-side panes on a roomy stage", () => {
    const roomy = {
      focusedPane: null,
      direction: "horizontal" as const,
      height: 800,
      stageWidth: 1200,
      stageHeight: 800,
    };
    expect(
      resolveViewerPaneRevealReady({ ...roomy, pane: "animation", width: 200 })
    ).toBe(false);
    expect(
      resolveViewerPaneRevealReady({ ...roomy, pane: "animation", width: 600 })
    ).toBe(true);
  });
});

describe("the Card's motion box after the user resizes the split", () => {
  const viewport = { key: "split", vw: 1600, vh: 900 };

  beforeEach(() => {
    clearViewerCardPaneBoxes();
  });

  it("remembers the pane box the user's share produces", () => {
    rememberViewerCardPaneBox(viewport.key, viewport.vw, viewport.vh, {
      width: 1002,
      height: 847,
    });

    const box = rememberViewerSplitCardPaneBox({
      ...viewport,
      direction: "horizontal",
      share: 0.7,
      splitWidth: 1600,
      splitHeight: 847,
    });

    expect(box?.width).toBeCloseTo(480);
    expect(box?.height).toBe(847);
    expect(
      readViewerCardPaneBox(viewport.key, viewport.vw, viewport.vh)
    ).toBe(box);
  });

  it("gives the Card its live pane once the user has shrunk it", () => {
    // The Card settled at a wide pane, then the user dragged the divider so the
    // animation takes more room. The pane the Card now occupies is honest, not
    // a mid-animation sliver, so the stale wide box must not win.
    rememberViewerCardPaneBox(viewport.key, viewport.vw, viewport.vh, {
      width: 1002,
      height: 847,
    });
    rememberViewerSplitCardPaneBox({
      ...viewport,
      direction: "horizontal",
      share: 0.7,
      splitWidth: 1600,
      splitHeight: 847,
    });

    const live = { width: 479, height: 847 };
    expect(
      resolveViewerCardMotionBox({
        remembered: readViewerCardPaneBox(
          viewport.key,
          viewport.vw,
          viewport.vh
        ),
        live,
        inMotion: false,
      })
    ).toEqual(live);
  });

  it("leaves the memo alone while the split is unmeasured", () => {
    expect(
      rememberViewerSplitCardPaneBox({
        ...viewport,
        direction: "horizontal",
        share: 0.7,
        splitWidth: 0,
        splitHeight: 0,
      })
    ).toBeNull();
    expect(
      readViewerCardPaneBox(viewport.key, viewport.vw, viewport.vh)
    ).toBeNull();
  });
});

describe("resolveViewerCardMotionBox", () => {
  const remembered = { width: 800, height: 600 };

  it("uses the live box before this layout has settled once", () => {
    const live = { width: 300, height: 600 };
    expect(
      resolveViewerCardMotionBox({ remembered: null, live, inMotion: false })
    ).toEqual(live);
  });

  it("holds the remembered box while the pane is in motion", () => {
    expect(
      resolveViewerCardMotionBox({
        remembered,
        live: { width: 300, height: 600 },
        inMotion: true,
      })
    ).toEqual(remembered);
    expect(
      resolveViewerCardMotionBox({ remembered, live: null, inMotion: false })
    ).toEqual(remembered);
  });

  it("treats a pane measurably smaller than the settled box as still opening", () => {
    expect(
      resolveViewerCardMotionBox({
        remembered,
        live: { width: 700, height: 600 },
        inMotion: false,
      })
    ).toEqual(remembered);
    const settled = { width: 790, height: 600 };
    expect(
      resolveViewerCardMotionBox({ remembered, live: settled, inMotion: false })
    ).toEqual(settled);
  });
});
