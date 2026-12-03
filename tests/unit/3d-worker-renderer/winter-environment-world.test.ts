import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  Texture,
  Vector3,
} from "three";
import { createDefaultWinterConfig } from "#lib/shared/3d/environments/domain/models/scene-configs.js";
import {
  createWinterEnvironmentWorld,
  winterStageRadius,
} from "#lib/shared/3d/environments/worlds/winter/winter-environment-world.js";
import { WINTER_EDGE_TEMPLATES } from "#lib/shared/3d/environments/worlds/winter/winter-edge-items.js";
import {
  WINTER_KEY_DIRECTION,
  winterIceRadius,
} from "#lib/shared/3d/environments/worlds/winter/winter-pond-layout.js";
import { getStageCoordinateFrame } from "#lib/shared/3d/environments/domain/stage-coordinate-frame.js";
import { BackgroundType } from "@austencloud/backgrounds";

/** A stand-in for blue-hour-pond.glb: ground, a spruce stand, the templates. */
function authoredEnvironment() {
  const root = new Group();
  root.name = "winter-authored-fixture";
  const geometry = new BoxGeometry();
  const terrain = new Mesh(
    geometry,
    new MeshStandardMaterial({ name: "Winter pond snow" })
  );
  terrain.userData.bluehourRole = "terrain";
  const spruces = new InstancedMesh(geometry, new MeshBasicMaterial(), 10);
  spruces.userData.bluehourRole = "spruce";
  const far = new InstancedMesh(geometry, new MeshBasicMaterial(), 10);
  far.userData.bluehourRole = "farSpruce";
  const lodge = new Mesh(geometry, new MeshBasicMaterial());
  lodge.userData.bluehourRole = "lodge";
  root.add(terrain, spruces, far, lodge);
  for (const name of Object.values(WINTER_EDGE_TEMPLATES)) {
    const template = new Group();
    template.name = name;
    template.add(new Mesh(geometry, new MeshBasicMaterial()));
    root.add(template);
  }
  return { root, terrain, spruces, far, lodge };
}

function testWorld(overrides: Record<string, unknown> = {}) {
  const environment = authoredEnvironment();
  const config = createDefaultWinterConfig();
  config.starfield.count = 4;
  config.snow.count = 4;
  config.cabin.smoke.count = 2;
  const textures: Texture[] = [];
  const world = createWinterEnvironmentWorld({
    environmentRoot: environment.root,
    config,
    groundY: -1.5,
    stageRadius: 3,
    deviceTier: "medium",
    random: () => 0.5,
    loadTexture: () => {
      const texture = new Texture();
      textures.push(texture);
      return texture;
    },
    ...overrides,
  });
  return { world, environment, textures };
}

function edgeItems(world: ReturnType<typeof testWorld>["world"]) {
  const items: { kind: string; offset: number; node: Group }[] = [];
  world.root.traverse((child) => {
    if (typeof child.userData.winterEdgeKind === "string")
      items.push({
        kind: child.userData.winterEdgeKind,
        offset: child.userData.winterRimOffset,
        node: child as Group,
      });
  });
  return items;
}

describe("createWinterEnvironmentWorld", () => {
  it("builds the pond, its edge, the air and one warm key", () => {
    const { world } = testWorld();
    const names = new Set<string>();
    world.root.traverse((object) => names.add(object.name));
    expect([...names]).toEqual(
      expect.arrayContaining([
        "winter-sky-gradient",
        "winter-starfield",
        "winter-authored-fixture",
        "winter-pond",
        "winter-pond-ice",
        "winter-snow-apron",
        "winter-snow",
        "winter-cabin-smoke",
        "winter-valley-mist",
        "winter-basket-flame",
        "winter-warm-key",
        "winter-sky-fill",
      ])
    );
    // Exactly one light casts shadows, and it stands where the warm light is.
    const casters: DirectionalLight[] = [];
    world.root.traverse((child) => {
      if ((child as DirectionalLight).isLight && child.castShadow)
        casters.push(child as DirectionalLight);
    });
    expect(casters).toHaveLength(0); // medium tier: no shadows
    world.dispose();

    const high = testWorld({ deviceTier: "high" }).world;
    const shadowCasters: DirectionalLight[] = [];
    high.root.traverse((child) => {
      if ((child as DirectionalLight).isLight && child.castShadow)
        shadowCasters.push(child as DirectionalLight);
    });
    expect(shadowCasters.map((l) => l.name)).toEqual(["winter-warm-key"]);
    const key = shadowCasters[0]!;
    high.root.updateMatrixWorld(true);
    const towardLight = key
      .getWorldPosition(new Vector3())
      .sub(key.target.getWorldPosition(new Vector3()))
      .normalize();
    expect(towardLight.dot(WINTER_KEY_DIRECTION)).toBeCloseTo(1, 5);
    // The mirror pass exists only on the high tier.
    expect(high.root.getObjectByName("winter-pond-mirror")).toBeDefined();
    high.dispose();
  });

  it("keeps the near spruces on every tier and thins the far ones", () => {
    const { world, environment } = testWorld({ deviceTier: "low" });
    expect(environment.spruces.count).toBe(10);
    expect(environment.far.count).toBeLessThan(10);
    world.dispose();
  });

  it("keeps every edge item its own distance from a growing rim", () => {
    const { world } = testWorld();
    const frame = getStageCoordinateFrame(BackgroundType.WINTER, true);
    let previousRim = 0;
    for (const [radius, growth] of [
      [3, 0],
      [4, 1.5],
      [8, 3],
      [12, 3.5],
    ] as const) {
      world.setLayout(-1.5, radius, growth, frame.environmentYOffset);
      world.root.updateMatrixWorld(true);
      const ice = world.root.getObjectByName("winter-pond-ice") as Mesh;
      const rim = ice.scale.x - 0.35;
      expect(rim).toBeGreaterThan(previousRim);
      expect(rim).toBeCloseTo(winterIceRadius(winterStageRadius(radius, growth)), 5);
      previousRim = rim;
      const items = edgeItems(world);
      expect(items.length).toBeGreaterThanOrEqual(9);
      for (const item of items) {
        const p = item.node.getWorldPosition(new Vector3());
        expect(Math.hypot(p.x, p.z) - rim).toBeCloseTo(item.offset, 5);
        expect(item.offset).toBeGreaterThan(0.5);
      }
    }
    world.dispose();
  });

  it("puts the performer's feet on the ice and moves the ground parts together", () => {
    const { world, environment } = testWorld();
    const frame = getStageCoordinateFrame(BackgroundType.WINTER, true);
    for (const ground of [-1.5, -2.25]) {
      world.setLayout(ground, 3, 0, frame.environmentYOffset);
      world.root.updateMatrixWorld(true);
      const iceTop = world.root
        .getObjectByName("winter-pond-ice")!
        .getWorldPosition(new Vector3()).y;
      expect(iceTop).toBeCloseTo(ground + frame.performerAnchorY, 5);
      expect(
        environment.root.getWorldPosition(new Vector3()).y
      ).toBeCloseTo(iceTop, 5);
      for (const { node } of edgeItems(world))
        expect(node.getWorldPosition(new Vector3()).y).toBeCloseTo(iceTop, 5);
    }
    world.dispose();
  });

  it("hides the ice with the platform switch and the benches with seating", () => {
    const { world } = testWorld({ platformVisible: false, seating: false });
    expect(world.root.getObjectByName("winter-pond")!.visible).toBe(false);
    const benches = edgeItems(world).filter((i) => i.kind === "bench");
    expect(benches.length).toBeGreaterThan(0);
    for (const bench of benches) expect(bench.node.visible).toBe(false);
    world.dispose();
  });

  it("releases what it made once and leaves the GLB tree to its loader", () => {
    const { world, environment, textures } = testWorld();
    const disposals = textures.map(() => vi.fn());
    textures.forEach((texture, i) => (texture.dispose = disposals[i]!));
    const geometryDispose = vi.spyOn(environment.lodge.geometry, "dispose");
    world.dispose();
    world.dispose();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
    expect(geometryDispose).not.toHaveBeenCalled();
  });

  it("freezes snow, stars and flames when reduced motion is requested", () => {
    const { world } = testWorld({ motionScale: 0 });
    const flame = world.root.getObjectByName("winter-basket-flame") as Mesh<
      BoxGeometry,
      ShaderMaterial
    >;
    const before = flame.material.uniforms.uTime!.value;
    const snow = world.root.getObjectByName("winter-snow") as Mesh;
    const snowBefore = Array.from(snow.geometry.getAttribute("position").array);
    world.update(1, new PerspectiveCamera());
    expect(flame.material.uniforms.uTime!.value).toBe(before);
    expect(Array.from(snow.geometry.getAttribute("position").array)).toEqual(
      snowBefore
    );
    world.setMotionScale(1);
    world.update(0.1, new PerspectiveCamera());
    expect(flame.material.uniforms.uTime!.value).toBeGreaterThan(before);
    world.dispose();
  });
});
