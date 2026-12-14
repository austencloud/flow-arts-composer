import { BackgroundType } from "@austencloud/backgrounds";
import { Color, FogExp2, Group, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { getStageCoordinateFrame } from "../../domain/stage-coordinate-frame";
import OceanSceneHostHarness from "./OceanSceneHostHarness.svelte";

// The world itself is stood in: this test is about where the scene hangs it.
const world = vi.hoisted(() => ({ current: null as null | { root: Group } }));
vi.mock("../../worlds/ocean/ocean-environment-world", () => ({
  createOceanEnvironmentWorld: async () => {
    const root = new Group();
    root.name = "OceanWorldRoot";
    world.current = { root };
    return {
      root,
      fog: new FogExp2(new Color("#3a9ccb"), 0.02),
      jellyfish: null,
      update() {},
      setGroundY() {},
      setStageBounds() {},
      setCursorRay() {},
      setShadows() {},
      dispose() {},
    };
  },
}));

describe("Ocean scene in the main-thread renderer", () => {
  it("hangs the world in the host's lifted group, so the plaza meets the performers' soles", async () => {
    // The host lifts the Ocean by its stage frame's offset, as the worker's
    // frame does. Added to the scene instead, the plaza sat that far under
    // the cast's feet and the performer floated.
    const lift = getStageCoordinateFrame(BackgroundType.OCEAN, true).environmentYOffset;
    expect(lift).toBeGreaterThan(0);
    let host: Group | null = null;
    const screen = render(OceanSceneHostHarness, { lift, onHost: (group: Group) => (host = group) });

    await expect.poll(() => world.current?.root.parent?.name ?? null, { timeout: 15_000 }).toBe("OceanHostFrame");
    const root = world.current!.root;
    expect(root.parent).toBe(host);
    root.updateWorldMatrix(true, false);
    expect(root.getWorldPosition(new Vector3()).y).toBeCloseTo(lift, 5);

    screen.unmount();
    expect(root.parent).toBeNull();
  });
});
