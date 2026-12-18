import { describe, expect, it } from "vitest";
import { videoExportDarkMode } from "#lib/shared/video-export/domain/video-theme.js";

describe("videoExportDarkMode", () => {
  it("draws the dark look when the caller names none, so a light viewer's video stays readable on its black frame", () => {
    expect(videoExportDarkMode(undefined)).toBe(true);
    expect(videoExportDarkMode(null)).toBe(true);
  });

  it("keeps a look the caller picks on purpose", () => {
    expect(videoExportDarkMode(true)).toBe(true);
    expect(videoExportDarkMode(false)).toBe(false);
  });
});
