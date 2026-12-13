/**
 * Behind the opaque first-load curtain, every hidden frame built each newly
 * loaded mesh's programs one at a time on the main thread: 7.6 to 8.4 s of a
 * frozen page with a cast of five on the winter scene, against about 1 s when
 * the warm-up prepares them together (measured 2026-12-12). The scene looks
 * the same either way, so the hold is pinned here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(path), "utf8");

describe("the first opening draws no hidden frames until the warm-up is done", () => {
  const warmup = read("src/lib/shared/3d/components/SceneShaderWarmup.svelte");
  const canvas = read("src/lib/shared/3d/components/Viewer3DCanvas.svelte");

  it("the gated viewer asks for the hold", () => {
    expect(canvas).toContain('holdFramesUntilWarm={revealMode === "gated"}');
  });

  it("holds while loading and compiling, and draws again for the smoothness check", () => {
    expect(warmup).toMatch(/if \(!featuresReady \|\| !additionalReady\) \{\s*holdFrames\(\);/);
    expect(warmup).toMatch(/await compileShaders\(\);[\s\S]{0,200}releaseFrames\(\);[\s\S]{0,400}await settleFrames\(\);/);
  });

  it("only the first opening holds, and nothing leaves the stage stopped", () => {
    expect(warmup).toContain("firstOpeningDone = true;");
    expect(warmup).toContain("onDestroy(releaseFrames);");
    expect(warmup).toMatch(/abort\.abort\(\);\s*releaseFrames\(\);/);
  });

  it("prepares the off-screen programs when a composer or a mirror draws off-screen", () => {
    expect(warmup).toContain("hasMirrorPass(handles.scene)");
    expect(warmup).toContain("includeScreen: !composed");
  });
});
