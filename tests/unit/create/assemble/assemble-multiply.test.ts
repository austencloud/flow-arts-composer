import { afterEach, describe, expect, it } from "vitest";
import { effect_root } from "svelte/internal/client";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import {
  DEFAULT_MULTIPLY_COUNT,
  MULTIPLY_COUNTS,
  multiplyPresetId,
} from "#lib/features/assemble-lab/services/assemble-multiply.js";
import { createViewerCustomColorState } from "#lib/shared/sequence-viewer/state/viewer-custom-colors-state.svelte.js";
import { DEFAULT_VIEWER_CUSTOM_COLORS } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
import { TunnelViewController } from "#lib/shared/sequence-viewer/tunnel/tunnel-view-controller.svelte.js";

// Multiply's 2 / 4 / 8 switch names a viewer preset. If a preset were renamed
// or its fold changed, the switch would still show "4" while the tunnel drew
// some other count, and nothing on screen would say so.
describe("Assemble Multiply", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  it("draws 2, 4 and 8 performers for the switch's three counts", () => {
    let controller!: TunnelViewController;
    cleanup = effect_root(() => {
      controller = new TunnelViewController({
        getSequence: () => ({ steps: [] }) as unknown as SequenceData,
        persistViewState: false,
        customColorState: createViewerCustomColorState({
          ...DEFAULT_VIEWER_CUSTOM_COLORS,
        }),
      });
    });

    for (const count of MULTIPLY_COUNTS) {
      controller.applyPreset(multiplyPresetId(count));
      expect(controller.fold).toBe(count);
      expect(controller.mirror).toBe(false);
    }
  });

  it("starts at four performers", () => {
    expect(DEFAULT_MULTIPLY_COUNT).toBe(4);
  });
});
