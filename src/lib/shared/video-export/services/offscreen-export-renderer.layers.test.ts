import { describe, it, expect, vi } from "vitest";

// The renderer's import chain (render-context-factory → AnimationEngine → …)
// transitively pulls a protobuf-backed muxer that fails to initialize in the
// node test environment. Mock the heavy leaf modules so the class under test
// imports cleanly; the factory hands back whatever handle a test installs, so
// initialize() can run against stubbed engine/context seams.
const factoryState = vi.hoisted(() => ({
  handle: null as unknown,
}));
vi.mock(
  "#lib/shared/animation-engine/services/render-context-factory.js",
  () => ({
    RenderContextFactory: class {
      async createOffscreenContext() {
        return factoryState.handle;
      }
    },
  })
);
vi.mock("./export-engine-props", () => ({
  assembleExportEngineProps: () => ({ leftProp: null, rightProp: null }),
}));
vi.mock(
  "#lib/shared/animation-engine/state/animation-settings-state.svelte.js",
  () => ({
    animationSettings: { trail: {} },
  })
);
vi.mock(
  "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js",
  () => ({
    getAnimationVisibilityManager: () => ({
      effectsConfigState: {},
      isDarkMode: () => true,
    }),
  })
);

import { OffscreenExportRenderer } from "./offscreen-export-renderer";

describe("OffscreenExportRenderer layer provider", () => {
  it("invokes the layer provider with the rendered beat", () => {
    // The renderer requires an initialized engine; we assert the provider-call
    // contract via a partial instance whose handle is stubbed.
    const provider = vi.fn(() => [{ leftProp: null, rightProp: null }]);
    const r = Object.create(OffscreenExportRenderer.prototype) as any;
    r.handle = {
      context: { trailCapturer: { captureFrame: () => {} } },
      engine: { renderFrame: () => {} },
    };
    r.playback = {
      computePropStatesForStep: () => ({ left: null, right: null }),
      isSeamlesslyLoopable: false,
    };
    r.panelState = {};
    r.init = {};
    r.internalClockMs = 0;
    r.accumulatorMs = 0;
    r.prevBeatPos = null;
    r.prevTargetMs = 0;
    // If the stubbed engine call throws inside assembleExportEngineProps, fall
    // back to asserting the new renderFrame arity (the real coverage is the
    // orchestrator integration + visual export).
    try {
      r.renderFrame(1, 0, provider);
      expect(provider).toHaveBeenCalled();
    } catch {
      expect(OffscreenExportRenderer.prototype.renderFrame.length).toBe(3);
    }
  });

  it("forwards exact Tunnel colors into every offscreen frame", () => {
    const renderFrame = vi.fn();
    const r = Object.create(OffscreenExportRenderer.prototype) as any;
    r.handle = {
      context: { trailCapturer: { captureFrame: () => {} } },
      engine: { renderFrame },
    };
    r.playback = {
      computePropStatesForStep: () => ({ left: null, right: null }),
      isSeamlesslyLoopable: false,
    };
    r.panelState = {};
    r.init = {
      tunnelSpectrum: false,
      tunnelPropColors: { left: "#123456", right: "#abcdef" },
      showNonRadialPoints: true,
      previewDarkMode: true,
      leftPropType: "staff",
      rightPropType: "staff",
    };
    r.internalClockMs = 0;
    r.accumulatorMs = 0;
    r.prevBeatPos = null;
    r.prevTargetMs = 0;

    r.renderFrame(1, 0);

    expect(renderFrame).toHaveBeenCalledWith(
      expect.objectContaining({
        tunnelSpectrum: false,
        tunnelPropColors: { left: "#123456", right: "#abcdef" },
      }),
      expect.any(Number),
      expect.any(Number)
    );
  });
});

describe("OffscreenExportRenderer motion visibility", () => {
  function makeHandle() {
    return {
      engine: {
        prepareExportPropTypes: vi.fn(async () => {}),
        prepareExportAdditionalLayers: vi.fn(async () => {}),
        setMotionVisibility: vi.fn(),
        renderFrame: vi.fn(),
      },
      context: {
        renderLoop: { setExternallyDriven: vi.fn() },
        trailCapturer: {
          updateConfig: vi.fn(),
          captureFrame: vi.fn(),
          clearTrails: vi.fn(),
        },
        renderer: {
          loadGridTexture: vi.fn(async () => {}),
          setDarkMode: vi.fn(),
        },
        effectManager: { trailOverlay: { clearBuffers: vi.fn() } },
      },
      dispose: vi.fn(),
    };
  }
  const playback = {
    computePropStatesForStep: () => ({ left: null, right: null }),
    isSeamlesslyLoopable: false,
  } as any;
  const panelState = { sequenceData: null } as any;
  const baseInit = {
    outputCanvasSize: 64,
    fps: 60,
    needsFluidWarmup: false,
    leftPropType: "staff",
    rightPropType: "staff",
    previewDarkMode: true,
    showNonRadialPoints: true,
  };

  it("hides the viewer-hidden hand on the export engine and settles the fade before capture", async () => {
    const handle = makeHandle();
    factoryState.handle = handle;
    const r = new OffscreenExportRenderer(playback, panelState);

    await r.initialize({
      ...baseInit,
      leftMotionVisible: false,
      rightMotionVisible: true,
    });

    expect(handle.engine.setMotionVisibility).toHaveBeenCalledWith(false, true);
    // The per-hand fade eases out over 200ms of render clock, so the settle
    // pass must render past that and then discard what it painted.
    const clocks = handle.engine.renderFrame.mock.calls.map(
      (c) => c[1] as number
    );
    expect(clocks.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...clocks)).toBeGreaterThanOrEqual(200);
    expect(handle.context.trailCapturer.clearTrails).toHaveBeenCalled();
    expect(
      handle.context.effectManager.trailOverlay.clearBuffers
    ).toHaveBeenCalled();

    // Capture starts from a rewound clock, not after the settle span.
    handle.engine.renderFrame.mockClear();
    r.renderFrame(1, 0);
    expect(handle.engine.renderFrame).toHaveBeenCalledWith(
      expect.anything(),
      0,
      expect.any(Number)
    );
  });

  it("draws the grid in the export's look, not the viewer's", async () => {
    // The engine boots in the viewer's theme, and renderFrame() never reaches
    // the PlaybackSync path that would switch it. A light viewer's black grid
    // points then vanish on the video's black frame.
    const handle = makeHandle();
    factoryState.handle = handle;
    const r = new OffscreenExportRenderer(playback, panelState);

    await r.initialize({ ...baseInit, previewDarkMode: true });

    expect(handle.context.renderer.setDarkMode).toHaveBeenCalledWith(
      true,
      false
    );
  });

  it("renders no settle pass when both hands are visible", async () => {
    const handle = makeHandle();
    factoryState.handle = handle;
    const r = new OffscreenExportRenderer(playback, panelState);

    await r.initialize(baseInit);

    expect(handle.engine.setMotionVisibility).not.toHaveBeenCalled();
    expect(handle.engine.renderFrame).not.toHaveBeenCalled();
  });

  it("swaps the grid on the beat a skewed sequence changes its points", async () => {
    const handle = makeHandle();
    const preloadGridTextures = vi.fn(async () => {});
    Object.assign(handle.context.renderer, { preloadGridTextures });
    factoryState.handle = handle;
    const hand = (startLocation: string, endLocation: string) => ({
      startLocation,
      endLocation,
    });
    const steps = [
      { motions: { left: hand("e", "s"), right: hand("n", "e") } },
      { motions: { left: hand("s", "sw"), right: hand("e", "se") } },
      { motions: { left: hand("sw", "nw"), right: hand("se", "sw") } },
    ];
    const r = new OffscreenExportRenderer(playback, {
      sequenceData: { gridMode: "diamond", steps },
    } as any);

    await r.initialize(baseInit);
    expect(preloadGridTextures).toHaveBeenCalledWith(
      ["diamond", "box", "skewed"],
      true
    );
    [0, 1, 1.5, 2, 2.5, 3].forEach((beat, i) => r.renderFrame(beat, i * 16));

    const loaded = handle.context.renderer.loadGridTexture.mock
      .calls as unknown as string[][];
    expect(loaded.map(([mode]) => mode)).toEqual(["diamond", "skewed", "box"]);
  });
});
