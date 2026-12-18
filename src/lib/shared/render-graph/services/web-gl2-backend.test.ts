import { describe, expect, it } from "vitest";
import { WebGL2Backend } from "./web-gl2-backend";

// A Post Studio export reads the trail canvas from a timer, after the frame
// that drew it. Without a kept buffer it read back empty, so kept light and
// the Trails effect were missing from every export while the preview showed
// them (Austen's Σ-VNY- reel, 2026-12-17).
describe("WebGL2Backend", () => {
  it("keeps its picture between frames, so an export can read the trails", async () => {
    let attributes: WebGLContextAttributes | undefined;
    const canvas = {
      width: 4,
      height: 4,
      getContext: (_kind: string, options?: WebGLContextAttributes) => {
        attributes = options;
        return null;
      },
    } as unknown as HTMLCanvasElement;

    await expect(new WebGL2Backend().initialize(canvas)).rejects.toThrow();
    expect(attributes?.preserveDrawingBuffer).toBe(true);
  });
});
