import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnimationPanelState } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";

// The finished video must outlive any reload the app starts on its own: from
// the start of the render until the person dismisses the file or the viewer
// goes away, those reloads wait (reload-hold.ts).

const render = vi.hoisted(() => {
  const state = {
    finish: (_blob: Blob) => {},
    fail: (_error: Error) => {},
  };
  return {
    state,
    executeExport: () =>
      new Promise<Blob>((resolve, reject) => {
        state.finish = resolve;
        state.fail = reject;
      }),
  };
});
const finishRender = (blob: Blob) => render.state.finish(blob);
const failRender = (error: Error) => render.state.fail(error);

vi.mock(
  "#lib/shared/animation-engine/get-video-export-orchestrator.js",
  () => ({
    tryGetVideoExportOrchestrator: () => ({
      executeExport: render.executeExport,
      cancelExport: () => {},
    }),
    ensureVideoExportOrchestrator: () => null,
  })
);
vi.mock("#lib/shared/render/get-sequence-renderer.js", () => ({
  getSequenceRenderer: () => null,
}));
vi.mock("#lib/shared/settings/state/settings-state.svelte.js", () => ({
  settingsService: { settings: {} },
}));
vi.mock("#lib/shared/analytics/services/posthog-activity-logger.js", () => ({
  logShareAction: vi.fn(),
}));
vi.mock("#lib/shared/animation-panel/state/export-timing-tracker.js", () => ({
  recordExportThroughput: vi.fn(),
}));

import { SequenceModalExporter } from "./sequence-modal-exporter.svelte";
import { automaticReloadsHeld } from "#lib/shared/offline/services/reload-hold.js";

const callbacks = {
  onHaptic: vi.fn(),
  onSuccess: vi.fn(),
  onError: vi.fn(),
};
const deps = {
  canvas: { width: 320, height: 320 } as HTMLCanvasElement,
  playbackController: {} as AnimationPlaybackController,
  panelState: {} as AnimationPanelState,
};

function startExport(exporter: SequenceModalExporter) {
  return exporter.exportAnimation(
    { fps: 30, loopCount: 1, resolution: 720 } as never,
    deps,
    callbacks
  );
}

/** Lets the export reach the orchestrator call. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let exporter: SequenceModalExporter;
afterEach(() => exporter?.dispose());

describe("a finished video holds the app's own reloads", () => {
  it("from the render until the file is dismissed", async () => {
    exporter = new SequenceModalExporter();
    const run = startExport(exporter);
    expect(automaticReloadsHeld()).toBe(true);

    await settle();
    finishRender(new Blob(["mp4"], { type: "video/mp4" }));
    await run;
    expect(exporter.state.previewBlobUrl).not.toBeNull();
    expect(automaticReloadsHeld()).toBe(true);

    exporter.dismissPreview();
    expect(automaticReloadsHeld()).toBe(false);
  });

  it("until the viewer goes away", async () => {
    exporter = new SequenceModalExporter();
    const run = startExport(exporter);
    await settle();
    finishRender(new Blob(["mp4"], { type: "video/mp4" }));
    await run;

    exporter.dispose();
    expect(automaticReloadsHeld()).toBe(false);
  });

  it("not past an export that failed", async () => {
    exporter = new SequenceModalExporter();
    const run = startExport(exporter);
    await settle();
    failRender(new Error("encoder broke"));
    await run;
    expect(exporter.state.previewBlobUrl).toBeNull();
    expect(automaticReloadsHeld()).toBe(false);
  });

  it("not past an export that was canceled", async () => {
    exporter = new SequenceModalExporter();
    const run = startExport(exporter);
    await settle();
    exporter.cancel();
    expect(automaticReloadsHeld()).toBe(false);
    failRender(new Error("Export cancelled"));
    await run;
    expect(automaticReloadsHeld()).toBe(false);
  });
});
