// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("$app/env", () => ({
  browser: true,
  dev: true,
  building: false,
  version: "test",
}));

const updateSettings = vi.hoisted(() => vi.fn());
vi.mock("../../../settings/state/settings-state.svelte", () => ({
  settingsService: { settings: {}, updateSettings, updateSetting: vi.fn() },
}));

import { SettingsCommandHandler } from "./settings-command-handler";
import { getAnimationVisibilityManager } from "../../../animation-engine/state/animation-visibility-state.svelte";
import { getVisibilityStateManager } from "../../../pictograph/shared/state/visibility-state.svelte";
import type { VoiceCommand } from "../../domain/voice-command-types";

function say(target: string, action: string) {
  return new SettingsCommandHandler().execute({
    category: "settings",
    target,
    action,
  } as VoiceCommand);
}

// A spoken setting must change the setting the screens read, not only answer
// "ON" or "OFF". These read the managers' own getters after each command.
describe("voice settings change the real display settings", () => {
  beforeEach(() => {
    localStorage.clear();
    updateSettings.mockClear();
  });

  it("hides and shows the grid", async () => {
    const pictograph = getVisibilityStateManager();
    await say("showGrid", "hide");
    expect(pictograph.getGridVisibility()).toBe(false);
    await say("showGrid", "show");
    expect(pictograph.getGridVisibility()).toBe(true);
  });

  it("toggles a pictograph glyph from its current state", async () => {
    const pictograph = getVisibilityStateManager();
    const before = pictograph.getGlyphVisibility("tndGlyph");
    await say("tndGlyph", "toggle");
    expect(pictograph.getGlyphVisibility("tndGlyph")).toBe(!before);
  });

  it("switches an animation display setting", async () => {
    const animation = getAnimationVisibilityManager();
    await say("stepNumbers", "hide");
    expect(animation.getSettings().stepNumbers).toBe(false);
    await say("stepNumbers", "toggle");
    expect(animation.getSettings().stepNumbers).toBe(true);
  });

  it("switches dark mode through its own setter", async () => {
    const animation = getAnimationVisibilityManager();
    await say("darkMode", "hide");
    expect(animation.isDarkMode()).toBe(false);
    await say("darkMode", "show");
    expect(animation.isDarkMode()).toBe(true);
  });

  it("no longer claims to switch settings nothing reads", async () => {
    for (const target of ["musicianMode", "hapticFeedback"]) {
      const result = await say(target, "show");
      expect(result.success).toBe(false);
    }
    expect(updateSettings).not.toHaveBeenCalled();
  });
});
