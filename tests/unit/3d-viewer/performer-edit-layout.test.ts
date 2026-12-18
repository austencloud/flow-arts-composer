import { describe, expect, it } from "vitest";
import {
  cameraPoseMoved,
  EDIT_COLUMN_WIDTH,
  EDIT_TOOLS_ROW_HEIGHT,
  performerEditFrameSize,
  performerEditMetrics,
  resolveSceneControlLayout,
  sceneControlDecisionSize,
  usesPerformerEditView,
} from "#lib/shared/3d/domain/scene-control-layout.js";

// Sizes are his real Fold windows from the 12-17 recording, the brief's
// list, and the plain phones that must keep their old behaviour.
describe("performer edit view arrangement", () => {
  it("stacks on the unfolded Fold held upright, though it is a little wider than tall", () => {
    expect(performerEditMetrics(707, 676).arrangement).toBe("stacked");
    expect(performerEditMetrics(707, 772).arrangement).toBe("stacked");
    expect(performerEditMetrics(707, 823).arrangement).toBe("stacked");
    expect(performerEditMetrics(600, 960).arrangement).toBe("stacked");
  });

  it("puts the choices beside the stage when the Fold is turned", () => {
    expect(performerEditMetrics(823, 566).arrangement).toBe("beside");
    expect(performerEditMetrics(823, 656).arrangement).toBe("beside");
  });

  it("stays stacked when a column would leave no usable stage", () => {
    // Wide enough in shape, but 360px of column leaves under 300 of stage.
    expect(performerEditMetrics(640, 400).arrangement).toBe("stacked");
  });

  it("keeps the stage picture at least half the height at 707x676", () => {
    const m = performerEditMetrics(707, 676);
    // The play bar sits on the stage; 56px is its height on that window.
    const picture = 676 - m.reservedBottom - 56;
    expect(picture).toBeGreaterThanOrEqual(676 / 2);
  });

  it("gives most of any extra height to the stage", () => {
    const short = performerEditMetrics(707, 676);
    const tall = performerEditMetrics(707, 960);
    const stageGain =
      960 - tall.reservedBottom - (676 - short.reservedBottom);
    const bandGain = tall.bandHeight - short.bandHeight;
    expect(stageGain).toBeGreaterThan(bandGain * 2);
  });

  it("reserves the band and tools row below a stacked stage, the column beside a turned one", () => {
    const stacked = performerEditMetrics(707, 676);
    expect(stacked.reservedWidth).toBe(0);
    expect(stacked.reservedBottom).toBe(
      stacked.bandHeight + EDIT_TOOLS_ROW_HEIGHT
    );
    const beside = performerEditMetrics(823, 566);
    expect(beside.reservedWidth).toBe(EDIT_COLUMN_WIDTH);
    expect(beside.reservedBottom).toBe(EDIT_TOOLS_ROW_HEIGHT);
    expect(beside.bandHeight).toBe(0);
  });

  it("uses the edit view only where the panel would cover the stage", () => {
    expect(usesPerformerEditView("compact")).toBe(true);
    expect(usesPerformerEditView("overlay")).toBe(true);
    expect(usesPerformerEditView("docked")).toBe(false);
  });
});

describe("opening the edit view does not decide itself away", () => {
  // The sequence viewer's header, "Made with" line and mode bar: 144px.
  const chrome = { width: 0, height: 144 };

  function presentationAt(
    window: { width: number; height: number },
    editOpen: boolean
  ) {
    // Closed, the workspace is the window less the chrome; open, the chrome
    // has stepped aside and the workspace is the whole window.
    const live = editOpen
      ? window
      : { width: window.width, height: window.height - chrome.height };
    const size = sceneControlDecisionSize(live, editOpen, chrome);
    return resolveSceneControlLayout(size.width, size.height, true, true)
      .presentation;
  }

  it("holds the sideways Fold in the edit view once the chrome has gone", () => {
    // Read from the grown workspace alone, 823x566 is tall enough for the
    // docked column: the edit view would close, the chrome return, and the
    // edit view reopen, forever.
    expect(resolveSceneControlLayout(823, 566, true, true).presentation).toBe(
      "docked"
    );
    expect(presentationAt({ width: 823, height: 566 }, false)).toBe(
      "compact"
    );
    expect(presentationAt({ width: 823, height: 566 }, true)).toBe("compact");
  });

  it("decides again from the window when he turns or unfolds it mid-edit", () => {
    expect(presentationAt({ width: 707, height: 676 }, true)).toBe("compact");
    expect(presentationAt({ width: 676, height: 707 }, true)).toBe("compact");
    expect(presentationAt({ width: 1440, height: 900 }, true)).toBe("docked");
  });

  it("plans the arrangement for the space the edit view will fill, not the one it opens from", () => {
    const closed = { width: 707, height: 676 - chrome.height };
    const frame = performerEditFrameSize(closed, chrome);
    expect(frame).toEqual({ width: 707, height: 676 });
    // Measured closed, 707x532 reads as sideways; the real space is upright.
    expect(performerEditMetrics(closed.width, closed.height).arrangement).toBe(
      "beside"
    );
    expect(performerEditMetrics(frame.width, frame.height).arrangement).toBe(
      "stacked"
    );
    // Halfway through the chrome's exit the sum is the same space.
    expect(
      performerEditFrameSize({ width: 707, height: 604 }, { width: 0, height: 72 })
    ).toEqual({ width: 707, height: 676 });
    // Open, the live workspace already is that space.
    expect(
      performerEditFrameSize({ width: 707, height: 676 }, { width: 0, height: 0 })
    ).toEqual({ width: 707, height: 676 });
  });
});

describe("cameraPoseMoved", () => {
  const pose = (x: number, tx = 0) => ({
    position: { x, y: 1.6, z: 4 },
    target: { x: tx, y: 1, z: 0 },
  });

  it("does not count a tap that left the camera where it was", () => {
    expect(cameraPoseMoved(pose(0), pose(0.005))).toBe(false);
  });

  it("counts a drag that moved the eye or the aim", () => {
    expect(cameraPoseMoved(pose(0), pose(0.4))).toBe(true);
    expect(cameraPoseMoved(pose(0, 0), pose(0, 0.3))).toBe(true);
  });

  it("counts a pinch that changed only the zoom", () => {
    expect(cameraPoseMoved({ ...pose(0), fov: 50 }, { ...pose(0), fov: 38 })).toBe(true);
  });

  it("counts nothing without both poses", () => {
    expect(cameraPoseMoved(null, pose(1))).toBe(false);
  });
});
