import { describe, expect, it, vi } from "vitest";
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  ShaderMaterial,
  SpotLight,
  Texture,
  Vector3,
  type DirectionalLight,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

import { createDefaultBlossomConfig } from "#lib/shared/3d/environments/domain/models/scene-configs.js";
import { CANONICAL_PERFORMER_ANCHOR_Y } from "#lib/shared/3d/environments/domain/stage-coordinate-frame.js";
import {
  BLOSSOM_AUTHORED_RESOURCE_URLS,
  attachBlossomEnvironmentWorld,
  createBlossomEnvironmentWorld,
  type BlossomEnvironmentAssets,
} from "#lib/shared/3d/environments/worlds/blossom/blossom-environment-world.js";
import {
  BLOSSOM_BENCHES,
  BLOSSOM_MOON_DIRECTION,
  BLOSSOM_STONE_LANTERNS,
  getBlossomTerraceRadius,
} from "#lib/shared/3d/environments/worlds/blossom/blossom-garden-layout.js";
import { BLOSSOM_KEY_ILLUMINANCE } from "#lib/shared/3d/environments/worlds/blossom/blossom-lighting-rig.js";

function mesh(name: string, materialName = ""): Mesh {
  const material = new MeshStandardMaterial({ color: "#ffffff" });
  material.name = materialName;
  const value = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), material);
  value.name = name;
  return value;
}

function assets(): BlossomEnvironmentAssets {
  const treesRoot = new Group();
  const wood = mesh("Ancient_Cherry_Wood", "Ancient cherry bark");
  wood.position.set(13.5, 0, -13.5);
  treesRoot.add(wood, mesh("Ancient_Cherry_Flowers", "Sakura flower clusters"));
  const gardenRoot = new Group();
  gardenRoot.add(
    mesh("BG_Ground", "BG_GardenGround"),
    mesh("BG_Shore", "BG_Stone"),
    mesh("BG_Bridge", "BG_Timber"),
    mesh("BT_StoneLantern", "BG_LanternStone"),
    mesh("BT_StoneLanternGlow", "BG_Washi"),
    mesh("BT_Bench", "BG_Stone"),
    mesh("BT_Rock0", "BG_Stone"),
    mesh("BT_Rock1", "BG_MossStone"),
    mesh("BT_Rock2", "BG_Stone"),
    mesh("BT_SteppingStone", "BG_Stone"),
    mesh("BT_HungLantern", "BG_Timber"),
    mesh("BT_HungLanternGlow", "BG_Washi")
  );
  return { treesRoot, gardenRoot, moonTexture: new Texture() };
}

const renderer = {} as WebGLRenderer;

function worldPosition(object: Object3D): Vector3 {
  object.updateWorldMatrix(true, false);
  return object.getWorldPosition(new Vector3());
}

function instancePositions(mesh: InstancedMesh): Vector3[] {
  mesh.updateWorldMatrix(true, false);
  const matrix = new Matrix4();
  return Array.from({ length: mesh.count }, (_, index) => {
    mesh.getMatrixAt(index, matrix);
    return new Vector3()
      .setFromMatrixPosition(matrix)
      .applyMatrix4(mesh.matrixWorld);
  });
}

function instanced(world: { root: Object3D }, name: string): InstancedMesh {
  return world.root.getObjectByName(name) as InstancedMesh;
}

describe("Blossom renderer-neutral world", () => {
  it("loads the kept trees, the new garden and the moon, nothing else", () => {
    expect(BLOSSOM_AUTHORED_RESOURCE_URLS).toEqual([
      "/models/blossom/blossom_trees_r2.glb",
      "/models/blossom/blossom_garden_r2.glb",
      "/textures/moon.png",
    ]);
  });

  it("builds the terrace, its edge, the pond, the lanterns and the globals", () => {
    const bundle = assets();
    const world = createBlossomEnvironmentWorld(
      {
        renderer,
        groundY: -1.5,
        stageZOffset: 1.25,
        showDirectionCues: true,
        qualityTier: "high",
      },
      bundle
    );
    const names: string[] = [];
    world.root.traverse((object) => names.push(object.name));
    for (const name of [
      "blossom-sky-gradient",
      "blossom-starfield",
      "blossom-trees",
      "blossom-performance-stage",
      "blossom-stage-slate",
      "blossom-stage-kerb",
      "blossom-stage-moss-gravel",
      "blossom-stage-downstage-marker",
      "blossom-stone-lanterns",
      "blossom-benches",
      "blossom-settled-petals",
      "blossom-stepping-stones",
      "blossom-pond",
      "blossom-hung-lanterns",
      "blossom-falling-petals",
      "blossom-fireflies",
      "blossom-lantern-key",
      "blossom-moon-key",
    ]) {
      expect(names).toContain(name);
    }
    // Templates leave the garden; only their instances are drawn.
    expect(bundle.gardenRoot.getObjectByName("BT_StoneLantern")).toBeUndefined();
    expect(world.reflector).toBeInstanceOf(Reflector);
    expect(names).toContain(world.reflector!.name);
    const config = createDefaultBlossomConfig();
    expect(world.fog.color.getHexString()).toBe(config.fog.color.slice(1));
    expect(world.background.getHexString()).toBe(config.sky.topColor.slice(1));

    const slate = world.root.getObjectByName("blossom-stage-slate")!;
    world.root.updateMatrixWorld(true);
    const deck = new Box3().setFromObject(slate);
    expect(deck.max.y).toBeCloseTo(-1.5 + CANONICAL_PERFORMER_ANCHOR_Y, 5);
    expect((deck.max.x - deck.min.x) / 2).toBeCloseTo(
      getBlossomTerraceRadius(3, 0),
      2
    );
    expect((deck.min.z + deck.max.z) / 2).toBeCloseTo(1.25, 4);

    // One shadow-casting light, the lantern key, on the high tier.
    const casters: string[] = [];
    world.root.traverse((object) => {
      const light = object as SpotLight;
      if (light.isLight && light.castShadow) casters.push(light.name);
    });
    expect(casters).toEqual(["blossom-lantern-key"]);
    world.dispose();
  });

  it("drives the sky, the moonlight and the shaders from one moon vector", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: 0, qualityTier: "high" },
      assets()
    );
    const sky = world.root.getObjectByName("blossom-sky-gradient") as Mesh;
    const skyMoon = (sky.material as ShaderMaterial).uniforms.uMoonDirection!
      .value as Vector3;
    expect(skyMoon.distanceTo(BLOSSOM_MOON_DIRECTION)).toBeLessThan(1e-6);
    const moon = world.root.getObjectByName("blossom-moon-key") as DirectionalLight;
    const lightDirection = moon.position
      .clone()
      .sub(moon.target.position)
      .normalize();
    expect(lightDirection.distanceTo(BLOSSOM_MOON_DIRECTION)).toBeLessThan(1e-6);
    const pond = world.reflector!.material as ShaderMaterial;
    expect(pond.uniforms.uMoonDirection!.value).toBe(skyMoon);
    world.dispose();
  });

  it("moves every grounded part with setGroundY and the stage's z offset", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: -1.5, qualityTier: "high" },
      assets()
    );
    const parts = [
      "blossom-stage-slate",
      "blossom-pond",
      "Ancient_Cherry_Wood",
      "BG_Ground",
      "blossom-lantern-key",
      "blossom-hung-lanterns",
    ].map((name) => world.root.getObjectByName(name)!);
    const lanterns = instanced(world, "blossom-stone-lanterns");
    const before = parts.map(worldPosition);
    const lanternsBefore = instancePositions(lanterns);

    world.setGroundY(-2);
    world.setLayout(6, 6, 0.75, true);
    parts.map(worldPosition).forEach((after, index) => {
      expect(after.y - before[index]!.y).toBeCloseTo(-0.5, 6);
      expect(after.z - before[index]!.z).toBeCloseTo(0.75, 6);
    });
    instancePositions(lanterns).forEach((after, index) => {
      expect(after.y - lanternsBefore[index]!.y).toBeCloseTo(-0.5, 6);
    });
    const pond = world.reflector!.material as ShaderMaterial;
    expect((pond.uniforms.uOrigin!.value as Vector3).toArray()).toEqual([
      0, -2, 0.75,
    ]);
    world.dispose();
  });

  it("grows the terrace with the cast and keeps the edge at its rim distances", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: 0, qualityTier: "high" },
      assets()
    );
    const key = world.root.getObjectByName("blossom-lantern-key") as SpotLight;
    const keyTarget = worldPosition(key.target);
    // No distance falloff: the key gives the same light at every stage size,
    // so the ground by its lantern is never a hot spot.
    expect(key.decay).toBe(0);
    const illuminance = () => key.intensity;
    const soloLight = illuminance();
    expect(soloLight).toBeCloseTo(BLOSSOM_KEY_ILLUMINANCE, 5);
    expect(worldPosition(key).distanceTo(keyTarget)).toBeGreaterThan(1);

    for (const [stageRadius, growth] of [
      [3, 0],
      [5.5, 1.5],
      [12, 4.5],
    ] as const) {
      world.setStageRadius(stageRadius, growth);
      const rim = getBlossomTerraceRadius(stageRadius, growth);
      expect(world.terraceRadius()).toBeCloseTo(rim, 6);
      expect(rim).toBeGreaterThanOrEqual(stageRadius);
      const lanterns = instancePositions(instanced(world, "blossom-stone-lanterns"));
      expect(lanterns).toHaveLength(BLOSSOM_STONE_LANTERNS.length);
      lanterns.forEach((position, index) => {
        expect(Math.hypot(position.x, position.z) - rim).toBeCloseTo(
          BLOSSOM_STONE_LANTERNS[index]!.rimOffset,
          5
        );
      });
      instancePositions(instanced(world, "blossom-benches")).forEach(
        (position, index) => {
          expect(Math.hypot(position.x, position.z) - rim).toBeCloseTo(
            BLOSSOM_BENCHES[index]!.rimOffset,
            5
          );
        }
      );
      // The centre of a large stage gets the solo's key light.
      expect(illuminance()).toBeCloseTo(soloLight, 5);
    }
    world.dispose();
  });

  it("drops shadows and real lantern lights on the low tier and paints the pools", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: 0, qualityTier: "low" },
      assets()
    );
    const points: PointLight[] = [];
    let shadowCasters = 0;
    world.root.traverse((object) => {
      if ((object as PointLight).isPointLight) points.push(object as PointLight);
      if ((object as SpotLight).isLight && (object as SpotLight).castShadow)
        shadowCasters += 1;
    });
    expect(points).toHaveLength(0);
    expect(shadowCasters).toBe(0);
    expect(world.reflector).toBeNull();
    const pond = world.root.getObjectByName("blossom-pond") as Mesh;
    const lanterns = (pond.material as ShaderMaterial).uniforms.uLanterns!
      .value as { w: number; y: number }[];
    const used = lanterns.filter((slot) => slot.y > -50);
    expect(used.length).toBeGreaterThan(BLOSSOM_STONE_LANTERNS.length);
    expect(used.every((slot) => slot.w > 0)).toBe(true);
    world.dispose();
  });

  it("holds still with reduced motion", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: 0, qualityTier: "high", reducedMotion: true },
      assets()
    );
    expect(world.root.getObjectByName("blossom-falling-petals")).toBeUndefined();
    const hung = instanced(world, "blossom-hung-lanterns");
    const before = instancePositions(hung);
    const camera = new PerspectiveCamera();
    world.update(1, camera);
    expect(instancePositions(hung)).toEqual(before);
    world.dispose();
  });

  it("animates the falling petals and tracks the camera with the sky", () => {
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: -1.5, qualityTier: "medium", random: () => 0.37 },
      assets()
    );
    const camera = new PerspectiveCamera();
    camera.position.set(3, 7, 11);
    const petals = instanced(world, "blossom-falling-petals");
    const before = instancePositions(petals)[0]!;
    world.update(0.25, camera);
    expect(instancePositions(petals)[0]!.y).toBeLessThan(before.y);
    expect(
      world.root.getObjectByName("blossom-sky-gradient")!.position.toArray()
    ).toEqual([3, 7, 11]);
    world.setActive(false);
    expect(world.root.visible).toBe(false);
    world.dispose();
  });

  it("frees what it made, once, and joins the scene through root alone", () => {
    const bundle = assets();
    const moonDispose = vi.spyOn(bundle.moonTexture, "dispose");
    const ground = bundle.gardenRoot.getObjectByName("BG_Ground") as Mesh;
    const groundDispose = vi.spyOn(ground.geometry, "dispose");
    const world = createBlossomEnvironmentWorld(
      { renderer, groundY: 0, qualityTier: "high" },
      bundle
    );
    const slate = world.root.getObjectByName("blossom-stage-slate") as Mesh;
    const slateDispose = vi.spyOn(slate.geometry, "dispose");
    const slateMaterialDispose = vi.spyOn(
      slate.material as MeshStandardMaterial,
      "dispose"
    );
    const pondMaterialDispose = vi.spyOn(
      world.reflector!.material as ShaderMaterial,
      "dispose"
    );
    const renderTargetDispose = vi.spyOn(
      world.reflector!.getRenderTarget(),
      "dispose"
    );
    const scene = new Scene();
    const detach = attachBlossomEnvironmentWorld(scene, world);
    expect(scene.children).toEqual([world.root]);
    detach();
    expect(scene.children).toEqual([]);
    world.dispose();
    world.dispose();
    for (const spy of [
      moonDispose,
      groundDispose,
      slateDispose,
      slateMaterialDispose,
      pondMaterialDispose,
      renderTargetDispose,
    ]) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
    expect(world.root.children).toHaveLength(0);
  });
});
