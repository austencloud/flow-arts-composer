/**
 * A scene drawn through the bloom composer or a mirror (the winter pond) is
 * drawn into an off-screen picture, and three keeps a separate program for
 * that (linear colour, no tone mapping). A warm-up that prepares only the
 * on-screen programs leaves every off-screen one to be built on the main
 * thread at the first frame: 5 to 6 s of a frozen page with a cast of five on
 * the winter scene (measured 2026-12-12). Nothing on screen shows which
 * programs were prepared, so the choice is pinned here.
 */
import { describe, expect, it } from "vitest";
import {
  warmupRenderer,
  type WarmupHandles,
} from "#lib/shared/3d/scene-boot/renderer-warmup.js";

function sceneOf(ids: string[]) {
  const children = ids.map((id) => ({
    visible: true,
    material: { vertexShader: `shader-${id}` },
    geometry: { attributes: { position: { itemSize: 3 } }, morphAttributes: {} },
  }));
  const scene = {
    visible: true,
    traverse: (cb: (o: unknown) => void) => {
      cb(scene);
      for (const child of children) cb(child);
    },
  };
  return scene;
}

function recordingRenderer(initial: unknown = null) {
  let current: unknown = initial;
  const seen: unknown[] = [];
  return {
    seen,
    current: () => current,
    renderer: {
      getRenderTarget: () => current,
      setRenderTarget: (target: unknown) => {
        current = target;
      },
      compileAsync: () => {
        seen.push(current);
        return Promise.resolve();
      },
    },
  };
}

const handles = (renderer: unknown, scene: unknown) =>
  ({ renderer, scene, camera: {} }) as unknown as WarmupHandles;

describe("warm-up prepares the programs the frames will use", () => {
  it("prepares only on-screen programs by default", async () => {
    const r = recordingRenderer();
    await warmupRenderer(handles(r.renderer, sceneOf(["a", "b"])));
    expect(r.seen).toEqual([null, null]);
  });

  it("prepares the off-screen programs under an off-screen target", async () => {
    const target = { isWebGLRenderTarget: true };
    const r = recordingRenderer();
    await warmupRenderer(handles(r.renderer, sceneOf(["a", "b"])), {
      offscreenTarget: target as never,
      includeScreen: false,
    });
    expect(r.seen).toEqual([target, target]);
    expect(r.current()).toBe(null);
  });

  it("prepares both when a mirror draws off-screen and the frame goes to the screen", async () => {
    const target = { isWebGLRenderTarget: true };
    const r = recordingRenderer();
    await warmupRenderer(handles(r.renderer, sceneOf(["a", "b"])), {
      offscreenTarget: target as never,
    });
    expect(r.seen.filter((t) => t === null)).toHaveLength(2);
    expect(r.seen.filter((t) => t === target)).toHaveLength(2);
  });

  it("puts back whatever target the renderer had", async () => {
    const previous = { isWebGLRenderTarget: true, name: "composer" };
    const r = recordingRenderer(previous);
    await warmupRenderer(handles(r.renderer, sceneOf(["a"])), {
      offscreenTarget: { isWebGLRenderTarget: true } as never,
      includeScreen: false,
    });
    expect(r.current()).toBe(previous);
  });
});
