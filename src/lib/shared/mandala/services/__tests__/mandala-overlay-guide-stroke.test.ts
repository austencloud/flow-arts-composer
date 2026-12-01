// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DEFAULT_MANDALA_OVERLAY_CONFIG } from "../../domain/mandala-overlay-types";

const paint = vi.hoisted(() => vi.fn());

vi.mock("../mandala-guide-painter", () => ({
  paintMandalaGuide: paint,
  MandalaOverlapMasks: class {
    release(): void {}
  },
}));

import { MandalaOverlayCanvas } from "../mandala-overlay-canvas";

// The shared setup replaces createElement with export stubs. This service
// appends its canvas to the DOM and sets accessibility attributes, so use
// jsdom elements while retaining the controlled drawing context below.
const realCreateElement = Object.getPrototypeOf(document)
  .createElement as typeof document.createElement;

// A paused post canvas draws the guide once. When the animator changes the
// guide's line width the painted buffer is stale, so the overlay must paint
// again on the width change and only then.
describe("MandalaOverlayCanvas guide line width", () => {
  let stubbedCreateElement: typeof document.createElement;
  const context = {
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
  };

  beforeEach(() => {
    stubbedCreateElement = document.createElement;
    document.createElement = realCreateElement.bind(document);
    paint.mockClear();
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        width = 0;
        height = 0;
        getContext() {
          return context;
        }
      }
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as never
    );
  });

  afterEach(() => {
    document.createElement = stubbedCreateElement;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function overlay() {
    const instance = new MandalaOverlayCanvas();
    instance.initialize(document.createElement("div"), 200, 200);
    return instance;
  }

  const paths = { paths: [], scale: 1 } as never;
  const frame = (strokeWidth: number, preparedPaths = paths) => ({
    preparedPaths,
    progress: 1,
    config: {
      ...DEFAULT_MANDALA_OVERLAY_CONFIG,
      enabled: true,
      strokeWidth,
    },
    deltaTime: 16,
    currentTime: 0,
    canvasSize: 200,
    currentStep: 0,
  });

  it("repaints when only the line width changes", () => {
    const guide = overlay();
    guide.renderFrame(frame(2.5));
    guide.renderFrame(frame(2.5));
    expect(paint).toHaveBeenCalledTimes(1);

    guide.renderFrame(frame(8));
    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint.mock.calls[1]?.[1].strokeWidth).toBe(8);

    guide.renderFrame(frame(8));
    expect(paint).toHaveBeenCalledTimes(2);
  });

  // Joined grids: while the layout slides, each hand's figure moves with its
  // props, so the guide repaints in place on every offset change and stops
  // once the offsets settle.
  it("repaints in place when hand offsets move", () => {
    const guide = overlay();
    const at = (x: number) => ({
      ...frame(2.5),
      handOffsets: { left: { x: -x, y: 0 }, right: { x, y: 0 } },
    });
    guide.renderFrame(frame(2.5));
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint.mock.calls[0]?.[1].handOffsets).toBeUndefined();

    guide.renderFrame(at(20));
    guide.renderFrame(at(40));
    expect(paint).toHaveBeenCalledTimes(3);
    expect(paint.mock.calls[2]?.[1].handOffsets).toEqual({
      left: { x: -40, y: 0 },
      right: { x: 40, y: 0 },
    });

    guide.renderFrame(at(40));
    expect(paint).toHaveBeenCalledTimes(3);

    guide.renderFrame(frame(2.5));
    expect(paint).toHaveBeenCalledTimes(4);
    expect(paint.mock.calls[3]?.[1].handOffsets).toBeUndefined();
  });
});

// Fuse's redraw hands the guide each hand's visible span. The overlay paints
// it in place, once per new value, and a path swap under a redraw must not
// start the whole-canvas crossfade.
describe("MandalaOverlayCanvas hand reveal", () => {
  let stubbedCreateElement: typeof document.createElement;
  const context = {
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
  };

  beforeEach(() => {
    stubbedCreateElement = document.createElement;
    document.createElement = realCreateElement.bind(document);
    paint.mockClear();
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(
          public width = 0,
          public height = 0
        ) {}
        getContext() {
          return context;
        }
      }
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as never
    );
  });

  afterEach(() => {
    document.createElement = stubbedCreateElement;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const frame = (
    preparedPaths: unknown,
    handReveal: { left?: { from: number; to: number } } | null = null
  ) => ({
    preparedPaths: preparedPaths as never,
    progress: 1,
    config: { ...DEFAULT_MANDALA_OVERLAY_CONFIG, enabled: true },
    deltaTime: 16,
    currentTime: 0,
    canvasSize: 200,
    currentStep: 0,
    handReveal,
  });

  function overlay() {
    const instance = new MandalaOverlayCanvas();
    instance.initialize(document.createElement("div"), 200, 200);
    const fades = (
      instance as unknown as {
        guideFadeManager: { startFadeTransition(): void };
      }
    ).guideFadeManager;
    const crossfade = vi.spyOn(fades, "startFadeTransition");
    return { guide: instance, crossfade };
  }

  it("repaints when the span changes, and only then", () => {
    const { guide } = overlay();
    const paths = { paths: [], scale: 1 };
    guide.renderFrame(frame(paths, { left: { from: 0.2, to: 1 } }));
    guide.renderFrame(frame(paths, { left: { from: 0.2, to: 1 } }));
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint.mock.calls[0]?.[1].handReveal).toEqual({
      left: { from: 0.2, to: 1 },
    });

    guide.renderFrame(frame(paths, { left: { from: 0.5, to: 1 } }));
    expect(paint).toHaveBeenCalledTimes(2);

    // The redraw ends: one repaint with every path whole.
    guide.renderFrame(frame(paths));
    guide.renderFrame(frame(paths));
    expect(paint).toHaveBeenCalledTimes(3);
    expect(paint.mock.calls[2]?.[1].handReveal).toBeNull();
  });

  it("swaps paths in place under a redraw instead of crossfading", () => {
    const { guide, crossfade } = overlay();
    guide.renderFrame(frame({ paths: [], scale: 1 }));
    guide.renderFrame(
      frame({ paths: [], scale: 1 }, { left: { from: 1, to: 1 } })
    );
    expect(crossfade).not.toHaveBeenCalled();

    // Without a redraw the same change crossfades, as before.
    guide.renderFrame(frame({ paths: [], scale: 1 }));
    guide.renderFrame(frame({ paths: [], scale: 1 }));
    expect(crossfade).toHaveBeenCalledTimes(1);
  });
});
