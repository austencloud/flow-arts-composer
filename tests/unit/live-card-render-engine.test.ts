// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  createChoreoCardRenderEngine,
  type ChoreoCardRenderModel,
  type ChoreoCardRenderDeps,
} from "#lib/shared/choreo-card/services/choreo-card-render-engine.js";
import { renderCell } from "#lib/shared/sequence-viewer/services/preview-cell-renderer.js";
import { TRANSITION_REVIEW_SEQUENCE } from "../../src/routes/test/sequence-viewer-transitions/transition-review-fixture";

vi.mock(
  "#lib/shared/sequence-viewer/services/preview-cell-renderer.js",
  () => ({
    renderCell: vi.fn(),
    deleteCellCache: vi.fn(),
  })
);
vi.mock("#lib/shared/render/services/pictograph-blob-cache.js", () => ({
  pictographBlobCache: {
    get: vi.fn(() => {
      throw new Error("Live cards must not read bitmap caches");
    }),
  },
}));
vi.mock(
  "#lib/shared/choreo-card/services/choreo-card-cell-pipeline.js",
  async (original) => ({
    ...(await original<object>()),
    getPreviewCacheKey: vi.fn(() => {
      throw new Error("Live cards must not use bitmap previews");
    }),
  })
);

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
  const deps: ChoreoCardRenderDeps = {
    livePictographs: true,
    sequence: TRANSITION_REVIEW_SEQUENCE,
    renderOptions: { size: 240 },
    leftPropType: undefined,
    rightPropType: undefined,
    browseViewMode: undefined,
    showStepNumbers: true,
    includeStartPlacement: true,
    startPlacementLayout: "column",
    mandalaLayoutOverride: null,
    effectiveColumns: 5,
    effectiveRows: 2,
    layoutWidthUnits: 5,
    columnCount: 4,
    darkMode: false,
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
  const crossfader = { setActiveDarkMode: vi.fn() } as unknown as Parameters<
    typeof createChoreoCardRenderEngine
  >[3];
  let current = deps;
  return {
    model,
    deps,
    setDeps: (next: ChoreoCardRenderDeps) => {
      current = next;
    },
    engine: createChoreoCardRenderEngine(
      model,
      () => current,
      sizing,
      crossfader
    ),
  };
}

describe("live card rendering lifecycle", () => {
  it("bypasses bitmap caches on mount, visual changes, and relayout", async () => {
    const { engine, model } = setup();
    expect(engine.adoptCachedPreview()).toBe(false);
    await engine.renderAllCells();
    expect(model.cells).toHaveLength(9);
    expect(model.cells.every((cell) => cell.live && !cell.imageUrl)).toBe(true);
    await engine.transitionCellImages();
    engine.relayoutCells();
    expect(renderCell).not.toHaveBeenCalled();
    engine.dispose();
  });
  it("ignores readiness from a replaced sequence or a destroyed card", async () => {
    const { engine, model, deps, setDeps } = setup();
    await engine.renderAllCells();
    const stale = model.cells[1]!.live!.onSettled;
    setDeps({
      ...deps,
      sequence: { ...deps.sequence, steps: deps.sequence.steps.slice(0, 2) },
    });
    await engine.renderAllCells();
    stale(false);
    expect(model.cells[1]!.isLoaded).toBe(false);
    const current = model.cells[1]!.live!.onSettled;
    current(false);
    expect(model.cells[1]!.isLoaded).toBe(true);
    engine.dispose();
    current(false);
    expect(model.cells).toEqual([]);
  });
  it("keeps widened duration geometry and excludes hidden start cells from progress", async () => {
    const { engine, model, deps, setDeps } = setup();
    setDeps({
      ...deps,
      includeStartPlacement: false,
      // Ordinary cards keep proportional duration geometry. The export
      // presentation deliberately opts out so its square compositor grid
      // remains pixel-identical to the PNG.
      useDurationLayout: true,
      effectiveColumns: 2,
      sequence: {
        ...deps.sequence,
        steps: deps.sequence.steps
          .slice(0, 2)
          .map((step, index) => ({ ...step, duration: index === 0 ? 2 : 1 })),
      },
    });
    await engine.renderAllCells();
    expect(model.hasMixedDurations).toBe(true);
    expect(model.cells[1]!.live!.options.widthMultiplier).toBe(2);
    expect(model.cells[2]!.live!.options.widthMultiplier).toBe(1);
    model.cells[1]!.live!.onSettled(false);
    model.cells[2]!.live!.onSettled(false);
    expect(deps.onRenderProgress).toHaveBeenLastCalledWith(2, 2);
    engine.dispose();
  });
  // A card handed a new sequence redraws on one wave from the top-left cell.
  // The stamp has to be shared by every cell, or cells that prepare at
  // different moments break the front; the first paint must not wave.
  it("stamps a shared redraw wave only when a live card is redrawn", async () => {
    const { engine, model, deps, setDeps } = setup();
    await engine.renderAllCells();
    expect(model.cells.every((cell) => cell.live!.wave === undefined)).toBe(
      true
    );

    setDeps({ ...deps, sequence: { ...deps.sequence, id: "regenerated" } });
    await engine.renderAllCells();
    const waves = model.cells.map((cell) => cell.live!.wave!);
    expect(new Set(waves.map((wave) => wave.startedAt)).size).toBe(1);
    const start = model.cells.find((cell) => cell.index === -1)!;
    expect(start.live!.wave!.band).toBe(0);
    for (const cell of model.cells) {
      expect(cell.live!.wave!.band).toBe(cell.gridRow - 1 + cell.gridColumn - 1);
    }
    engine.dispose();
  });
  // Post Studio photographs its card once per beat. A photograph taken while
  // the wave is under way kept every cell blank, or on its old drawing, for
  // the rest of the card (Tess's reel, renders r48 and r49 on 2026-12-03).
  it("stamps no wave on a card that has the wave switched off", async () => {
    const { engine, model, deps, setDeps } = setup();
    setDeps({ ...deps, redrawWave: false });
    await engine.renderAllCells();
    setDeps({
      ...deps,
      redrawWave: false,
      sequence: { ...deps.sequence, id: "regenerated" },
    });
    await engine.renderAllCells();
    expect(model.cells).toHaveLength(9);
    expect(model.cells.every((cell) => cell.live!.wave === undefined)).toBe(
      true
    );
    engine.dispose();
  });
  // A keyed card glides its props and arrows when a transform swaps its
  // sequence, as the workspace cells do. Each cell needs its own identity,
  // the same before and after, so the old pose is found for the new one.
  it("gives each live cell a lasting glide identity only on a keyed card", async () => {
    const { engine, model, deps, setDeps } = setup();
    await engine.renderAllCells();
    expect(model.cells.every((cell) => cell.live!.transitionKey === null)).toBe(
      true
    );

    setDeps({ ...deps, transitionKey: "timing-a" });
    await engine.renderAllCells();
    const keys = model.cells.map((cell) => cell.live!.transitionKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((key) => key?.startsWith("timing-a:"))).toBe(true);

    setDeps({
      ...deps,
      transitionKey: "timing-a",
      sequence: { ...deps.sequence, id: "timing-a-mirrored" },
    });
    await engine.renderAllCells();
    expect(model.cells.map((cell) => cell.live!.transitionKey)).toEqual(keys);
    engine.dispose();
  });
});
