// @vitest-environment jsdom
// A scanned card keeps the old prop's pictures until its redraw lands, while the
// animation beside it switches at once. Austen's scan (2026-12-17): his saved
// mini hoops arrived after the card had started drawing torches, and the card
// fetched the nine mini hoop pictures one after another, so it showed torches
// beside mini hoops for about 16 seconds. The redraw asks for every picture at
// once, as the first draw does. His answer to that ("Never show wrong prop"):
// a scanned card whose props change drops its old pictures at once, a first
// draw still in flight included, and shows loading cells until the new ones
// arrive.
import { describe, expect, it, vi } from "vitest";
import {
  createChoreoCardRenderEngine,
  type ChoreoCardRenderModel,
  type ChoreoCardRenderDeps,
} from "#lib/shared/choreo-card/services/choreo-card-render-engine.js";
import { renderCell } from "#lib/shared/sequence-viewer/services/preview-cell-renderer.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { TRANSITION_REVIEW_SEQUENCE } from "../../../src/routes/test/sequence-viewer-transitions/transition-review-fixture";

vi.mock(
  "#lib/shared/sequence-viewer/services/preview-cell-renderer.js",
  () => ({ renderCell: vi.fn(), deleteCellCache: vi.fn() })
);
vi.mock("#lib/shared/render/services/pictograph-blob-cache.js", () => ({
  pictographBlobCache: { get: vi.fn(async () => null) },
}));

function setup() {
  const model: ChoreoCardRenderModel = {
    cells: [],
    columns: 0,
    rows: 0,
    isLoading: true,
    isRefreshing: false,
    hasMixedDurations: false,
    durationRows: [],
    durationColCount: 0,
  };
  const torch: ChoreoCardRenderDeps = {
    livePictographs: false,
    sequence: TRANSITION_REVIEW_SEQUENCE,
    renderOptions: {
      size: 240,
      leftPropType: PropType.TORCH,
      rightPropType: PropType.TORCH,
    },
    leftPropType: PropType.TORCH,
    rightPropType: PropType.TORCH,
    browseViewMode: undefined,
    showStepNumbers: false,
    includeStartPlacement: true,
    startPlacementLayout: "column",
    mandalaLayoutOverride: null,
    effectiveColumns: 5,
    effectiveRows: 2,
    layoutWidthUnits: 5,
    columnCount: 4,
    darkMode: true,
    showQRCode: false,
    cloudProbeEnabled: false,
    isBrowseSoloMode: false,
    isMotionSoloMode: false,
    useDurationLayout: false,
    getSoloLocationLabel: String,
    onRenderProgress: vi.fn(),
    onRenderSettled: vi.fn(),
  };
  const sizing = {
    containedWidth: 500,
    cellWidth: 100,
    updateCellWidth: vi.fn(),
    setCellWidthSuppressed: vi.fn(),
    setFlipSuppressed: vi.fn(),
  };
  const crossfader = {
    setActiveDarkMode: vi.fn(),
    flushPendingCrossfade: vi.fn(),
    beginCrossfade: vi.fn(),
    scheduleCrossfadeEnd: vi.fn(),
  } as unknown as Parameters<typeof createChoreoCardRenderEngine>[3];
  let current = torch;
  const engine = createChoreoCardRenderEngine(
    model,
    () => current,
    sizing,
    crossfader
  );
  return {
    model,
    engine,
    torch,
    setDeps: (next: ChoreoCardRenderDeps) => {
      current = next;
    },
  };
}

describe("a card whose prop changes after its first draw", () => {
  it("asks for every new picture at once", async () => {
    const { model, engine, torch, setDeps } = setup();
    vi.mocked(renderCell).mockImplementation(
      async (_data, step, _dark, options) =>
        `blob:${options.leftPropType}-${step ?? "start"}`
    );
    await engine.renderAllCells();
    const cellCount = model.cells.length;
    expect(cellCount).toBe(9);
    expect(model.cells.every((cell) => cell.imageUrl.includes("torch"))).toBe(
      true
    );

    // The saved mini hoops land. Each new picture is held until released, as
    // a slow phone holds it while it downloads and decodes.
    vi.mocked(renderCell).mockClear();
    const release: Array<() => void> = [];
    vi.mocked(renderCell).mockImplementation(
      (_data, step, _dark, options) =>
        new Promise<string>((resolve) => {
          release.push(() =>
            resolve(`blob:${options.leftPropType}-${step ?? "start"}`)
          );
        })
    );
    setDeps({
      ...torch,
      leftPropType: PropType.MINIHOOP,
      rightPropType: PropType.MINIHOOP,
      renderOptions: {
        ...torch.renderOptions,
        leftPropType: PropType.MINIHOOP,
        rightPropType: PropType.MINIHOOP,
      },
    });
    const done = engine.transitionCellImages("crossfade", false);
    await vi.waitFor(() => expect(release.length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Every cell's picture is asked for before any one of them arrives.
    expect(renderCell).toHaveBeenCalledTimes(cellCount);

    for (const go of release) go();
    await done;
    expect(
      model.cells.every((cell) => cell.imageUrl.includes("minihoop"))
    ).toBe(true);
    engine.dispose();
  });

  it("drops a first draw still in flight and never shows its pictures", async () => {
    const { model, engine, torch, setDeps } = setup();
    const release: Array<() => void> = [];
    vi.mocked(renderCell).mockReset();
    vi.mocked(renderCell).mockImplementation(
      (_data, step, _dark, options) =>
        new Promise<string>((resolve) => {
          release.push(() =>
            resolve(`blob:${options.leftPropType}-${step ?? "start"}`)
          );
        })
    );
    // Its own layout, so the first test's cached card is not reused.
    const scanned = { ...torch, columnCount: 3 };
    setDeps(scanned);
    const first = engine.renderAllCells();
    await vi.waitFor(() => expect(release.length).toBe(9));

    // The saved mini hoops land while every torch picture is still loading.
    const minihoop = {
      ...scanned,
      leftPropType: PropType.MINIHOOP,
      rightPropType: PropType.MINIHOOP,
      renderOptions: {
        ...scanned.renderOptions,
        leftPropType: PropType.MINIHOOP,
        rightPropType: PropType.MINIHOOP,
      },
    };
    setDeps(minihoop);
    engine.abandonBitmapDraw();
    await first;
    expect(torch.onRenderSettled).toHaveBeenCalledTimes(1);

    // The redraw shows loading cells at once and asks for every mini hoop
    // picture together.
    const redraw = engine.renderAllCells();
    expect(model.cells).toHaveLength(9);
    expect(model.cells.every((cell) => !cell.isLoaded)).toBe(true);
    await vi.waitFor(() => expect(release.length).toBe(18));

    // The torch pictures arrive late and never reach a cell; the mini hoops do.
    for (const go of release) go();
    await redraw;
    expect(model.cells.some((cell) => cell.imageUrl.includes("torch"))).toBe(
      false
    );
    expect(
      model.cells.every((cell) => cell.imageUrl.includes("minihoop"))
    ).toBe(true);
    engine.dispose();
  });
});
