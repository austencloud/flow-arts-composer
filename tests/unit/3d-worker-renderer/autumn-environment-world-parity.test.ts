import { describe, expect, it, vi } from "vitest";
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  type Texture,
} from "three";

import {
  createAutumnEnvironmentWorld,
  attachAutumnEnvironmentWorld,
} from "#lib/shared/3d/environments/worlds/autumn/autumn-environment-world.js";
import { disposeAutumnEnvironmentAssets } from "#lib/shared/3d/environments/worlds/autumn/autumn-environment-assets.js";
import { autumnSunDirection } from "#lib/shared/3d/environments/worlds/autumn/autumn-sun.js";
import { STAGE_DIRECTION_CUE_ROLE } from "#lib/shared/3d/environments/domain/stage-direction-cues.js";

function named<T extends Object3D>(object: T, name: string): T {
  object.name = name;
  return object;
}

function standard(name: string, options = {}): MeshStandardMaterial {
  const material = new MeshStandardMaterial(options);
  material.name = name;
  return material;
}

/** A small stand-in for the Blender clearing, with the names the runtime reads. */
function authoredEnvironment(): Group {
  const root = new Group();
  const terrain = named(
    new Mesh(new PlaneGeometry(120, 120), standard("Autumn_Terrain")),
    "Autumn_Terrain"
  );
  terrain.rotation.x = -Math.PI / 2;
  root.add(terrain);
  root.add(
    named(
      new Mesh(new PlaneGeometry(4, 4), standard("Autumn_Leaves")),
      "Autumn_GreatTree_Leaves"
    ),
    named(
      new Mesh(new PlaneGeometry(1, 6), standard("Autumn_Bark")),
      "Autumn_GreatTree_Wood"
    ),
    named(
      new Mesh(new PlaneGeometry(1, 1), standard("Autumn_Litter")),
      "Autumn_Litter"
    ),
    named(
      new Mesh(
        new PlaneGeometry(1, 1),
        standard("Autumn_Cabin_Window", { emissive: new Color("#ff9a3d") })
      ),
      "Autumn_Cabin_Window"
    ),
    named(
      new Mesh(
        new PlaneGeometry(0.2, 0.2),
        standard("Autumn_Porch_Lamp", { emissive: new Color("#ffb060") })
      ),
      "Autumn_Porch_Lamp"
    )
  );
  const anchors: [string, Vector3][] = [
    ["Autumn_Anchor_LanternA", new Vector3(-8, 3.4, -7)],
    ["Autumn_Anchor_LanternB", new Vector3(-3.5, 3.4, -10.6)],
    ["Autumn_Anchor_PorchLamp", new Vector3(-14, 1.9, -16)],
    ["Autumn_Anchor_Chimney", new Vector3(-12, 5.5, -19)],
  ];
  for (const [name, position] of anchors) {
    const anchor = named(new Object3D(), name);
    anchor.position.copy(position);
    root.add(anchor);
  }
  return root;
}

function assets() {
  return { environment: authoredEnvironment() };
}

function sunKey(world: { root: Object3D }): DirectionalLight {
  return world.root.getObjectByName("autumn-sun-key") as DirectionalLight;
}

function lightDirection(light: DirectionalLight): Vector3 {
  light.updateMatrixWorld(true);
  light.target.updateMatrixWorld(true);
  return light.position.clone().sub(light.target.position).normalize();
}

function worldY(world: { root: Object3D }, name: string): number {
  const object = world.root.getObjectByName(name);
  if (!object) throw new Error(`missing ${name}`);
  world.root.updateMatrixWorld(true);
  return object.getWorldPosition(new Vector3()).y;
}

describe("Autumn exact shared environment world", () => {
  it("builds the complete production graph and global atmosphere", () => {
    const loaded = assets();
    const world = createAutumnEnvironmentWorld(
      { tier: "medium", groundY: -1.5, random: () => 0.5 },
      loaded
    );

    expect(world.root.name).toBe("autumn-environment-world");
    for (const name of [
      "autumn-sky",
      "autumn-floor",
      "autumn-lighting",
      "autumn-lanterns",
      "autumn-life",
      "autumn-wisps",
      "autumn-magic-habitats",
      "autumn-pond",
    ]) {
      expect(world.root.getObjectByName(name), name).toBeTruthy();
    }
    // The purple night is gone: no starfield, no moon.
    expect(world.root.getObjectByName("autumn-starfield")).toBeUndefined();
    expect(world.root.getObjectByName("autumn-moon-key")).toBeUndefined();
    expect(world.fog.isFogExp2).toBe(true);
    const fog = world.fog.color;
    expect(fog.r).toBeGreaterThan(fog.b);
    expect(world.fog.density).toBeGreaterThan(0.008);
    // One shadow-casting light at most.
    const casters: Object3D[] = [];
    world.root.traverse((object) => {
      if ((object as DirectionalLight).isLight && object.castShadow)
        casters.push(object);
    });
    expect(casters.map((light) => light.name)).toEqual(["autumn-sun-key"]);
    expect(world.root.getObjectByName("autumn-wisps")?.children).toHaveLength(
      4
    );

    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);
  });

  it("drives the light, sky, leaf glow and pond from one sun vector", () => {
    const loaded = assets();
    const world = createAutumnEnvironmentWorld(
      { tier: "high", groundY: 0, random: () => 0.5 },
      loaded
    );
    const leaves = (
      loaded.environment.getObjectByName("Autumn_GreatTree_Leaves") as Mesh
    ).material as MeshStandardMaterial;
    const sky = (world.root.getObjectByName("autumn-sky") as Mesh)
      .material as ShaderMaterial;
    const readers = () => ({
      light: lightDirection(sunKey(world)),
      sky: (sky.uniforms.uSunDirection!.value as Vector3).clone(),
      leaves: (
        leaves.userData.autumnSunDirection as { value: Vector3 }
      ).value.clone(),
    });

    const initial = autumnSunDirection();
    expect(initial.y).toBeGreaterThan(Math.sin((5 * Math.PI) / 180));
    expect(initial.y).toBeLessThan(Math.sin((9 * Math.PI) / 180));
    for (const direction of Object.values(readers())) {
      expect(direction.distanceTo(initial)).toBeLessThan(1e-6);
    }

    const moved = new Vector3(-0.6, 0.15, -0.78).normalize();
    world.sun.setDirection(moved);
    for (const [reader, direction] of Object.entries(readers())) {
      expect(direction.distanceTo(moved), reader).toBeLessThan(1e-6);
    }
    const glint = world.root.getObjectByName("autumn-pond-sun-glint")!;
    expect(glint.rotation.z).toBeCloseTo(Math.atan2(moved.x, moved.z), 6);

    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);
  });

  it("moves every grounded part with setGroundY", () => {
    const loaded = assets();
    const world = createAutumnEnvironmentWorld(
      { tier: "medium", groundY: 0, random: () => 0.5 },
      loaded
    );
    const grounded = [
      "autumn-floor",
      "autumn-lanterns",
      "autumn-life",
      "autumn-pond",
      "autumn-wisp-0",
      "autumn-lantern-fill",
      "autumn-porch-light",
    ];
    const before = grounded.map((name) => worldY(world, name));
    // Habitats sit on the terrain by raycast, so their glows move, not the group.
    const habitat = world.root.getObjectByName("autumn-magic-habitats")!
      .children[0]!;
    const habitatBefore = habitat.getWorldPosition(new Vector3()).y;
    const environmentBefore = loaded.environment.position.y;
    const light = sunKey(world);
    const targetBefore = light.target.position.y;

    world.setGroundY(-2.25);
    grounded.forEach((name, index) => {
      expect(worldY(world, name) - before[index]!, name).toBeCloseTo(-2.25, 6);
    });
    world.root.updateMatrixWorld(true);
    expect(
      habitat.getWorldPosition(new Vector3()).y - habitatBefore
    ).toBeCloseTo(-2.25, 6);
    expect(loaded.environment.position.y - environmentBefore).toBeCloseTo(
      -2.25,
      6
    );
    expect(light.target.position.y - targetBefore).toBeCloseTo(-2.25, 6);
    // The sun's direction is untouched by a ground move.
    expect(
      lightDirection(light).distanceTo(autumnSunDirection())
    ).toBeLessThan(1e-6);

    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);
  });

  it("grows the floor with the stage and keeps the cues on its rim", () => {
    const loaded = assets();
    const world = createAutumnEnvironmentWorld(
      { tier: "medium", groundY: 0, stageWidth: 6, stageDepth: 6 },
      loaded
    );
    const floor = world.root.getObjectByName("autumn-floor")!;
    const radius = () => floor.userData.radius as number;
    const small = radius();
    expect(small).toBeGreaterThanOrEqual(3);

    world.setStage(12, 9, 0);
    expect(radius()).toBeGreaterThan(small);
    expect(radius()).toBeGreaterThanOrEqual(6);
    const cues: Object3D[] = [];
    floor.traverse((object) => {
      if (object.userData.tka_role === STAGE_DIRECTION_CUE_ROLE)
        cues.push(object);
    });
    expect(cues.length).toBeGreaterThanOrEqual(1);
    floor.updateMatrixWorld(true);
    for (const cue of cues) {
      const position = cue.getWorldPosition(new Vector3());
      const distance = Math.hypot(position.x, position.z);
      expect(distance).toBeGreaterThan(radius() * 0.8);
      expect(distance).toBeLessThan(radius() * 1.15);
    }

    world.setStage(6, 6, 0);
    expect(radius()).toBeCloseTo(small, 6);
    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);
  });

  it("keeps shadows to the tier, motion, interaction and activity live", () => {
    const loaded = assets();
    const world = createAutumnEnvironmentWorld(
      { tier: "low", groundY: 0, performerPositions: [], random: () => 0.5 },
      loaded
    );
    const sun = sunKey(world);
    expect(sun.castShadow).toBe(false);
    world.setTier("high");
    expect(sun.castShadow).toBe(true);

    const wisp = world.root.getObjectByName("autumn-wisp-0")!;
    const core = world.root.getObjectByName("autumn-wisp-core-0") as Mesh<
      PlaneGeometry,
      MeshStandardMaterial
    >;
    const camera = new PerspectiveCamera();
    camera.position.set(0, 3, 14);
    world.setPerformers([{ x: wisp.position.x, z: wisp.position.z }]);
    const resting = core.material.emissiveIntensity;
    world.update(1 / 30, 1 / 30, camera);
    expect(core.material.emissiveIntensity).toBeGreaterThan(resting);

    world.setActive(false);
    expect(world.root.visible).toBe(false);
    expect(sun.castShadow).toBe(false);
    world.setActive(true);
    expect(sun.castShadow).toBe(true);

    // Reduced motion freezes what drifts.
    const life = world.root.getObjectByName("autumn-life")!;
    world.setMotionScale(0);
    const snapshot = JSON.stringify(
      life.children.map((child) => child.position.toArray())
    );
    world.update(0.5, 1, camera);
    expect(
      JSON.stringify(life.children.map((child) => child.position.toArray()))
    ).toBe(snapshot);

    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);
  });

  it("attaches once and frees what it made and what it loaded", () => {
    const loaded = assets();
    const environmentGeometry = (
      loaded.environment.getObjectByName("Autumn_Terrain") as Mesh
    ).geometry;
    const geometryDispose = vi.spyOn(environmentGeometry, "dispose");
    const world = createAutumnEnvironmentWorld(
      { tier: "high", groundY: 0, random: () => 0.5 },
      loaded
    );
    const scene = new Scene();
    const detach = attachAutumnEnvironmentWorld(scene, world);
    expect(world.root.parent).toBe(scene);

    // Everything the world itself built (not the loaded GLB).
    const made = new Set<BufferGeometry | Material>();
    world.root.traverse((object) => {
      if (loaded.environment === object) return;
      let inside = false;
      object.traverseAncestors((ancestor) => {
        if (ancestor === loaded.environment) inside = true;
      });
      if (inside) return;
      const mesh = object as Mesh;
      if (mesh.geometry) made.add(mesh.geometry);
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (const material of materials) made.add(material);
    });
    expect(made.size).toBeGreaterThan(8);
    const spies = [...made].map((resource) => vi.spyOn(resource, "dispose"));
    const textures: Texture[] = [];
    for (const resource of made) {
      if (!(resource instanceof Material)) continue;
      for (const value of Object.values(resource)) {
        if ((value as Texture)?.isTexture) textures.push(value as Texture);
      }
    }
    const textureSpies = textures.map((texture) =>
      vi.spyOn(texture, "dispose")
    );

    detach();
    expect(world.root.parent).toBeNull();
    world.dispose();
    disposeAutumnEnvironmentAssets(loaded);

    for (const spy of [...spies, ...textureSpies]) {
      expect(spy).toHaveBeenCalled();
    }
    expect(geometryDispose).toHaveBeenCalledOnce();
  });
});
