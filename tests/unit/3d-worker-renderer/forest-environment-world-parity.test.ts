// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  DirectionalLight,
  InstancedMesh,
  Matrix4,
  Group,
  Light,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  SpotLight,
  Texture,
  Vector2,
  Vector3,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { QualityTier } from "#lib/shared/3d/effects/types.js";
import { createDefaultForestFireflyConfig } from "#lib/shared/3d/environments/domain/models/scene-configs.js";
import {
  FOREST_CLEARING_LAYOUT,
  FOREST_EDGE_NODES,
  FOREST_FIREFLY_HABITATS,
  forestEdgePlacements,
  forestFloorRadius,
} from "#lib/shared/3d/environments/worlds/forest/forest-clearing-layout.js";
import { createForestEnvironmentWorld } from "#lib/shared/3d/environments/worlds/forest/forest-environment-world.js";
import { FOREST_FIRE_KEY_FORWARD } from "#lib/shared/3d/environments/worlds/forest/forest-campfire.js";
import {
  clearForestMoonGap,
  createForestMoon,
} from "#lib/shared/3d/environments/worlds/forest/forest-moonlight.js";

function authoredMesh(name: string, role?: string, materialName = ""): Mesh {
  const material = new MeshStandardMaterial();
  material.name = materialName;
  const mesh = new Mesh(new BoxGeometry(), material);
  mesh.name = name;
  if (role) mesh.userData.tka_role = role;
  return mesh;
}

function rendererStub(): WebGLRenderer {
  return {
    capabilities: { getMaxAnisotropy: () => 16 },
    getSize: (target: Vector2) => target.set(1920, 1080),
  } as unknown as WebGLRenderer;
}

function childNames(root: Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((object) => names.add(object.name));
  return names;
}

/** A stand-in for forest-clearing.glb with every node the runtime looks for. */
function clearingStub(): Group {
  const root = new Group();
  root.name = "authored-clearing-root";
  root.add(
    authoredMesh("Forest_GreatTree_back_Wood", undefined, "Forest_Bark")
  );
  root.add(
    authoredMesh("Forest_GreatTree_back_Leaves", undefined, "Forest_Leaves")
  );
  for (const name of Object.values(FOREST_EDGE_NODES)) {
    const holder = new Group();
    holder.name = name;
    holder.add(authoredMesh(`${name}_Part`, undefined, "Forest_Stone"));
    if (name.includes("Lantern")) {
      const anchor = new Group();
      anchor.name = `${name}_Light`;
      anchor.position.set(0, 1.5, -0.35);
      holder.add(anchor);
    }
    root.add(holder);
  }
  const templates = new Group();
  templates.name = "ForestTemplates";
  for (const name of [
    "ForestTemplate_Stone_A",
    "ForestTemplate_Stone_B",
    "ForestTemplate_Stone_C",
    "ForestTemplate_Fern_A",
    "ForestTemplate_Fern_B",
    "ForestTemplate_Fern_C",
    "ForestTemplate_Root_A",
    "ForestTemplate_Root_B",
    "ForestTemplate_Cone",
    "ForestTemplate_CueStone",
  ]) {
    templates.add(authoredMesh(name, undefined, "Forest_MossStone"));
  }
  root.add(templates);
  return root;
}

function build(
  overrides: Partial<Parameters<typeof createForestEnvironmentWorld>[0]> = {}
) {
  const environmentRoot = new Group();
  environmentRoot.name = "authored-environment-root";
  const terrain = authoredMesh("authored-terrain", "terrain");
  const woodland = authoredMesh("authored-woodland", "woodland");
  environmentRoot.add(terrain, woodland);
  const clearingRoot = clearingStub();
  const loadedTextures: Texture[] = [];
  const loadTexture = vi.fn(async () => {
    const texture = new Texture();
    vi.spyOn(texture, "dispose");
    loadedTextures.push(texture);
    return texture;
  });
  const world = createForestEnvironmentWorld({
    assets: { environmentRoot, clearingRoot, moonTexture: new Texture() },
    renderer: rendererStub(),
    groundY: -1.5,
    stageWidth: 6,
    stageDepth: 6,
    stageZOffset: 0,
    random: () => 0.5,
    loadTexture,
    ...overrides,
  });
  return {
    world,
    environmentRoot,
    clearingRoot,
    terrain,
    woodland,
    loadTexture,
    loadedTextures,
  };
}

function lights(root: Object3D): Light[] {
  const found: Light[] = [];
  root.traverse((object) => {
    if ((object as Light).isLight) found.push(object as Light);
  });
  return found;
}

describe("Forest clearing world (2026-12-02 lift)", () => {
  it("owns the complete production composition and frees it on dispose", async () => {
    const {
      world,
      environmentRoot,
      clearingRoot,
      terrain,
      loadTexture,
      loadedTextures,
    } = build();
    await world.ready;

    expect(loadTexture).toHaveBeenCalledTimes(5);
    expect(world.root.name).toBe("forest-environment-world");
    expect(world.root.getObjectByName(environmentRoot.name)).toBe(
      environmentRoot
    );
    expect(world.root.getObjectByName(clearingRoot.name)).toBe(clearingRoot);
    const names = childNames(world.root);
    for (const name of [
      "forest-sky-gradient",
      "forest-starfield",
      "forest-meteor-streaks",
      "forest-falling-leaves",
      "forest-canopy-flight",
      "forest-clearing-floor-core",
      "forest-clearing-floor-fade",
      "forest-rim-dressing",
      "forest-campfire-flames",
      "forest-campfire-sparks",
      "forest-campfire-smoke",
      "forest-campfire-key",
      "forest-moon-light",
      "forest-moon-shafts",
      "forest-mist-banks",
      "forest-cue-downstage",
      "forest-lanternA-light",
    ]) {
      expect(names.has(name), name).toBe(true);
    }
    for (const habitat of FOREST_FIREFLY_HABITATS) {
      expect(names.has(`forest-fireflies-${habitat.id}`)).toBe(true);
    }
    // No deck: the old stage, near frame and campsite are gone.
    expect(names.has("forest-stage-placement")).toBe(false);
    expect(names.has("forest-near-frame-placement")).toBe(false);
    expect(names.has("forest-campsite-placement")).toBe(false);
    // Terrain draws before the floor, which lies over its bumps.
    const floor = world.root.getObjectByName("forest-clearing-floor-core")!;
    expect(terrain.renderOrder).toBeLessThan(floor.renderOrder);

    const disposals: ReturnType<typeof vi.spyOn>[] = [];
    world.root.traverse((object) => {
      const mesh = object as Mesh;
      if (
        mesh.isMesh &&
        /forest-(clearing-floor|moon-shafts|mist-banks)/.test(mesh.name)
      ) {
        disposals.push(vi.spyOn(mesh.geometry, "dispose"));
      }
    });
    world.dispose();
    world.dispose();
    expect(world.root.children).toHaveLength(0);
    expect(environmentRoot.parent).toBeNull();
    expect(clearingRoot.parent).toBeNull();
    expect(disposals.length).toBeGreaterThanOrEqual(4);
    for (const spy of disposals) expect(spy).toHaveBeenCalled();
    for (const texture of loadedTextures)
      expect(texture.dispose).toHaveBeenCalledOnce();
  });

  it("drives the moonlight and the sky's moon disc from one moon vector", () => {
    const { world } = build();
    const sky = world.root.getObjectByName("forest-sky-gradient") as Mesh;
    const uniform = (sky.material as ShaderMaterial).uniforms.uMoonDirection!;
    expect(uniform).toBe(world.moon.direction);
    const light = world.root.getObjectByName(
      "forest-moon-light"
    ) as DirectionalLight;
    const towardMoon = () =>
      light.position.clone().sub(light.target.position).normalize();
    expect(towardMoon().distanceTo(world.moon.direction.value)).toBeLessThan(
      1e-6
    );

    const next = new Vector3(-0.3, 0.5, -0.8).normalize();
    world.moon.setDirection(next);
    expect(uniform.value.distanceTo(next)).toBeLessThan(1e-9);
    expect(towardMoon().distanceTo(next)).toBeLessThan(1e-6);
    world.dispose();
  });

  it("lets only the fire cast a shadow, and none on the low tier", () => {
    const { world } = build();
    const casters = lights(world.root).filter((light) => light.castShadow);
    expect(casters.map((light) => light.name)).toEqual(["forest-campfire-key"]);
    const key = casters[0] as SpotLight;
    // The key sits at the front of the fire pit and aims at the stage centre.
    const pit = forestEdgePlacements(forestFloorRadius(6, 6)).firePit;
    const along = 1 - FOREST_FIRE_KEY_FORWARD / Math.hypot(pit.x, pit.z);
    expect(key.position.x).toBeCloseTo(pit.x * along, 6);
    expect(key.position.z).toBeCloseTo(pit.z * along, 6);
    expect(key.target.position.x).toBeCloseTo(0, 6);
    expect(key.target.position.z).toBeCloseTo(0, 6);
    world.dispose();

    const low = build({ qualityTier: QualityTier.LOW }).world;
    expect(lights(low.root).filter((light) => light.castShadow)).toHaveLength(
      0
    );
    low.dispose();
  });

  it("moves every grounded part with setGroundY", () => {
    const { world, environmentRoot, clearingRoot } = build();
    const grounded = () => ({
      environment: environmentRoot.parent!.position.y,
      clearing: clearingRoot.parent!.position.y,
      floor: world.root.getObjectByName("forest-clearing-floor")!.position.y,
      rim: world.root.getObjectByName("forest-rim-dressing")!.position.y,
      fire: world.root.getObjectByName("forest-campfire-key")!.position.y,
      lantern: world.root.getObjectByName("forest-lanternA-light")!.position.y,
      moonTarget: world.root.getObjectByName("forest-moon-target")!.position.y,
    });
    const before = grounded();
    expect(before.environment).toBe(-1.5);
    world.setGroundY(-2.25);
    const after = grounded();
    for (const key of Object.keys(before) as (keyof typeof before)[]) {
      expect(after[key] - before[key], key).toBeCloseTo(-0.75, 9);
    }
    world.dispose();
  });

  it("grows the floor with the stage and moves every rim piece out with it", () => {
    const { world, clearingRoot } = build();
    const fireNode = clearingRoot.getObjectByName(FOREST_EDGE_NODES.firePit)!;
    const solo = Math.hypot(fireNode.position.x, fireNode.position.z);
    expect(world.rimRadius).toBeCloseTo(forestFloorRadius(6, 6));

    world.setStage(24, 24, 0);
    const rim = forestFloorRadius(24, 24);
    expect(world.rimRadius).toBeCloseTo(rim);
    const grown = Math.hypot(fireNode.position.x, fireNode.position.z);
    expect(grown - rim).toBeCloseTo(
      FOREST_CLEARING_LAYOUT.edge.firePit.rimOffset,
      6
    );
    expect(grown).toBeGreaterThan(solo);
    const key = world.root.getObjectByName("forest-campfire-key")!;
    expect(Math.hypot(key.position.x, key.position.z)).toBeCloseTo(
      grown - FOREST_FIRE_KEY_FORWARD,
      6
    );
    for (const id of ["LanternA", "LanternB", "LanternC"]) {
      const node = clearingRoot.getObjectByName(`ForestEdge_${id}`)!;
      const key = `lantern${id.slice(-1)}` as "lanternA";
      expect(Math.hypot(node.position.x, node.position.z) - rim).toBeCloseTo(
        FOREST_CLEARING_LAYOUT.edge[key].rimOffset,
        6
      );
    }
    // More stones round a bigger rim, at the same spacing.
    const stones = () =>
      ["A", "B", "C"].reduce(
        (sum, k) =>
          sum +
          ((
            world.root.getObjectByName(`forest-rim-stones-${k}`) as unknown as {
              count: number;
            }
          )?.count ?? 0),
        0
      );
    const grownStones = stones();
    world.setStage(6, 6, 0);
    expect(grownStones).toBeGreaterThan(stones() * 2.5);
    world.dispose();
  });

  it("clears tall far trees from the moon's canopy gap, from the moon vector", () => {
    const woodland = new Group();
    const tree = new BoxGeometry(2, 20, 2);
    tree.translate(0, 10, 0);
    const trees = new InstancedMesh(tree, new MeshStandardMaterial(), 3);
    const moon = createForestMoon();
    const ray = moon.direction.value;
    const flat = new Vector3(ray.x, 0, ray.z).normalize();
    // On the ray at 40 m (tall: blocks), on the ray but short (stays), and
    // well off to the side (stays).
    trees.setMatrixAt(
      0,
      new Matrix4().makeTranslation(flat.x * 40, 0, flat.z * 40)
    );
    trees.setMatrixAt(
      1,
      new Matrix4()
        .makeTranslation(flat.x * 40, 0, flat.z * 40)
        .scale(new Vector3(1, 0.1, 1))
    );
    trees.setMatrixAt(
      2,
      new Matrix4().makeTranslation(-flat.z * 40, 0, flat.x * 40)
    );
    woodland.add(trees);
    const gap = clearForestMoonGap(woodland, moon);
    const scaleOf = (index: number) => {
      const m = new Matrix4();
      trees.getMatrixAt(index, m);
      return new Vector3().setFromMatrixScale(m).y;
    };
    expect(gap.hidden()).toBe(1);
    expect(scaleOf(0)).toBe(0);
    expect(scaleOf(1)).toBeCloseTo(0.1);
    expect(scaleOf(2)).toBeCloseTo(1);
    // Turn the moon to the far side: the first tree comes back.
    moon.setDirection(new Vector3(-ray.x, ray.y, -ray.z).normalize());
    expect(scaleOf(0)).toBeCloseTo(1);
    expect(gap.hidden()).toBe(0);
    gap.dispose();
  });

  it("fails closed instead of approximating the document-backed cloud editor", () => {
    const config = createDefaultForestFireflyConfig();
    config.clouds = { enabled: true } as NonNullable<typeof config.clouds>;
    expect(() =>
      createForestEnvironmentWorld({
        assets: { environmentRoot: new Group() },
        renderer: rendererStub(),
        groundY: -1.5,
        config,
        loadTexture: async () => new Texture(),
      })
    ).toThrow(/document-backed Celestial cloud editor/);
  });

  it("keeps the camera-facing sky behind everything", () => {
    const { world } = build();
    const camera = new PerspectiveCamera();
    camera.position.set(4, 5, 6);
    world.update(1 / 60, camera);
    expect(
      world.root.getObjectByName("forest-sky-gradient")?.position.toArray()
    ).toEqual([4, 5, 6]);
    world.dispose();
  });
});
