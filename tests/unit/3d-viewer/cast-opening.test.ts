import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CAST_REVEAL_WAIT_CAP_MS,
  castReadyForInitialReveal,
} from "../../../src/lib/shared/3d/scene-boot/initial-reveal-cast";

// Austen 12-12: the viewer showed a bare grey stage for seconds, then the
// world with most of a saved cast of five missing. The opening is now one
// cover that lifts on the whole cast, and the cover can never hang on it.
describe("the 3D viewer opens on the whole cast at once", () => {
  const ready = (over: Partial<Parameters<typeof castReadyForInitialReveal>[0]>) =>
    castReadyForInitialReveal({
      waitForCast: true,
      readyCount: 0,
      totalCount: 5,
      waitExpired: false,
      ...over,
    });

  it("holds the cover until every performer has a body", () => {
    expect(ready({ readyCount: 1 })).toBe(false);
    expect(ready({ readyCount: 4 })).toBe(false);
    expect(ready({ readyCount: 5 })).toBe(true);
  });

  it("lifts anyway once the wait for the cast runs out", () => {
    expect(ready({ readyCount: 2, waitExpired: true })).toBe(true);
    expect(CAST_REVEAL_WAIT_CAP_MS).toBeGreaterThan(0);
    expect(CAST_REVEAL_WAIT_CAP_MS).toBeLessThanOrEqual(10_000);
  });

  it("does not wait when the host did not ask it to", () => {
    expect(ready({ waitForCast: false })).toBe(true);
  });

  it("the sequence viewer opens behind the cover and waits for the cast", () => {
    const surface = readFileSync(
      resolve("src/lib/shared/sequence-viewer/components/ViewerMotionSurface.svelte"),
      "utf8"
    );
    expect(surface).toContain('initialRevealMode: "gated"');
    expect(surface).toContain("waitForPerformersOnInitialReveal: true");
    expect(surface).not.toContain('initialRevealMode: "build"');
  });

  it("a performer whose body fails to load still counts as arrived", () => {
    const scene = readFileSync(
      resolve("src/lib/shared/3d/components/Viewer3DScene.svelte"),
      "utf8"
    );
    expect(scene).toMatch(
      /onAvatarMotionReady=\{\(characterId, error\) => \{\s*if \(error\) \{(?:\s*\/\/[^\n]*)*\s*markPerformerCharacterReady\(performer\.id, characterId\);/
    );
  });
});
