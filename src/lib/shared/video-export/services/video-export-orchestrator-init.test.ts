// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AnimationPanelState } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";
import type { VideoExporter } from "#lib/shared/animation-engine/services/video-exporter.js";
import type { CompositeVideoRenderer } from "#lib/shared/animation-engine/services/composite-video-renderer.js";
import type { ExportGlyphPrerenderer } from "#lib/shared/animation-engine/services/export-glyph-prerenderer.js";
import type { BackgroundVideoEncoder } from "@austencloud/video-editor/encoder";

vi.mock(
  "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js",
  () => ({
    getAnimationVisibilityManager: () => ({ getVisibility: () => false }),
  })
);

import { VideoExportOrchestrator } from "./video-export-orchestrator";
import { automaticReloadsHeld } from "#lib/shared/offline/services/reload-hold.js";

describe("video export setup", () => {
  it("releases a failed encoder initialization so a later export can retry", async () => {
    const encoder = {
      initialize: vi.fn().mockRejectedValue(new Error("codec unavailable")),
      cancel: vi.fn(),
      onProgress: null,
    } as unknown as BackgroundVideoEncoder;
    const orchestrator = new VideoExportOrchestrator(
      { cancelExport: vi.fn() } as unknown as VideoExporter,
      {} as CompositeVideoRenderer,
      {} as ExportGlyphPrerenderer,
      encoder
    );
    const canvas = { width: 320, height: 320 } as HTMLCanvasElement;
    const playback = {
      isSeamlesslyLoopable: false,
    } as AnimationPlaybackController;
    const panel = {
      sequenceData: null,
      sequenceWord: "test",
      totalSteps: 1,
      speed: 1,
      exportLoopCount: 1,
    } as AnimationPanelState;
    const run = () =>
      orchestrator.executeExport(canvas, playback, panel, vi.fn(), {
        filename: "test.mp4",
        overlayOverrides: { wordHeader: false, progressBar: false },
      });

    await expect(run()).rejects.toThrow("codec unavailable");
    expect(orchestrator.isExporting()).toBe(false);
    expect(encoder.onProgress).toBeNull();

    await expect(run()).rejects.toThrow("codec unavailable");
    expect(encoder.initialize).toHaveBeenCalledTimes(2);

    let finishInitialization!: () => void;
    vi.mocked(encoder.initialize).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishInitialization = resolve;
        })
    );
    const cancelledRun = run();
    // An app-started reload (update, stale chunk) waits while this runs.
    expect(automaticReloadsHeld()).toBe(true);
    orchestrator.cancelExport();
    finishInitialization();

    await expect(cancelledRun).rejects.toThrow("Export cancelled");
    expect(automaticReloadsHeld()).toBe(false);
    expect(orchestrator.isExporting()).toBe(false);
    expect(encoder.onProgress).toBeNull();
  });
});
