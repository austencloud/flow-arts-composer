import { describe, expect, it, vi } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Vector3,
  type ShaderMaterial,
  type WebGLRenderer,
} from "three";

import { QualityTier } from "#lib/shared/3d/effects/types.js";
import {
  EMBER_AUTHORED_RESOURCE_URLS,
  EMBER_BASALT_SHELF_URL,
  type EmberEnvironmentAssets,
} from "#lib/shared/3d/environments/worlds/ember/ember-environment-assets.js";
import {
  createEmberEnvironmentWorld,
  type EmberEnvironmentWorld,
} from "#lib/shared/3d/environments/worlds/ember/ember-environment-world.js";
import {
  EMBER_FLANK_NAME,
  EMBER_RIDGE_NAMES,
} from "#lib/shared/3d/environments/worlds/ember/ember-shelf-flank.js";
import {
  EMBER_LAVA_LIGHT_DIRECTION,
  EMBER_RIVER_NEAREST,
  EMBER_RIVER_POINTS,
  emberShelfRimRadius,
} from "#lib/shared/3d/environments/worlds/ember/ember-shelf-layout.js";
import { SCENE_ASSET_MANIFEST } from "#lib/shared/3d/scene-boot/scene-asset-manifest.js";
import { BackgroundType } from "@austencloud/backgrounds";

// Parsing the authored GLB through meshopt can be slow on a loaded runner.
vi.setConfig({ testTimeout: 120_000 });

function stubAssets(): EmberEnvironmentAssets {
  const flank = new Group();
  const terrain = new Mesh(
    new PlaneGeometry(40, 40, 4, 4),
    new MeshStandardMaterial({ name: "authored-flank" })
  );
  terrain.name = EMBER_FLANK_NAME;
  flank.add(terrain);
  for (const name of EMBER_RIDGE_NAMES) {
    const ridge = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshStandardMaterial({ name: `authored-${name}` })
    );
    ridge.name = name;
    flank.add(ridge);
  }
  return { flank };
}

function createWorld(
  overrides: Partial<Parameters<typeof createEmberEnvironmentWorld>[0]> = {},
  assets = stubAssets()
): { world: EmberEnvironmentWorld; assets: EmberEnvironmentAssets } {
  return {
    assets,
    world: createEmberEnvironmentWorld(
      {
        renderer: {} as WebGLRenderer,
        groundY: -1.5,
        qualityTier: QualityTier.HIGH,
        random: () => 0.5,
        ...overrides,
      },
      assets
    ),
  };
}

function named<T>(world: EmberEnvironmentWorld, name: string): T {
  const found = world.root.getObjectByName(name);
  expect(found, name).toBeDefined();
  return found as T;
}

describe("Ember basalt shelf world", () => {
  it("loads exactly one authored model, inside the asset budget", () => {
    expect(EMBER_AUTHORED_RESOURCE_URLS).toEqual([EMBER_BASALT_SHELF_URL]);
    expect(SCENE_ASSET_MANIFEST[BackgroundType.EMBER]).toEqual([
      EMBER_BASALT_SHELF_URL,
    ]);
    const bytes = statSync(`static${EMBER_BASALT_SHELF_URL}`).size;
    expect(bytes).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it("ships the flank, the three ridge layers and a gorge the river sits in", async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const bytes = readFileSync(`static${EMBER_BASALT_SHELF_URL}`);
    const data = new Uint8Array(bytes.length);
    data.set(bytes);
    const gltf = await loader.parseAsync(data.buffer, "");
    const flank = gltf.scene.getObjectByName(EMBER_FLANK_NAME) as Mesh;
    expect(flank).toBeDefined();
    // The art data the flank material reads: tone, cooling crust, lava light.
    expect(flank.geometry.getAttribute("color")?.itemSize).toBe(4);
    for (const name of EMBER_RIDGE_NAMES) {
      expect(gltf.scene.getObjectByName(name), name).toBeDefined();
    }
    // Beside the shelf the river runs below the column tops, so it lights the
    // shelf from the side and below; where it passes closest it is below the
    // rubble bench too. (Further out it pours down the scarp behind.)
    const near = EMBER_RIVER_POINTS.filter((point) => Math.hypot(point.x, point.z) < 26);
    expect(near.length).toBeGreaterThan(3);
    for (const point of near) expect(point.y).toBeLessThan(0);
    expect(EMBER_RIVER_NEAREST.y).toBeLessThan(-0.75);
  });

  it("builds the shelf, river, life, sky and lights from the one flank", () => {
    const { world } = createWorld();
    for (const name of [
      "EmberSky",
      "EmberSkyDome",
      "EmberCraterBurst",
      "EmberGround",
      "EmberBasaltShelf",
      "EmberBasaltColumns",
      "EmberLavaRiverSurface",
      "EmberRiverSparks",
      "EmberHeatShimmer",
      "EmberSmokeColumn-0",
      "EmberLavaKeyLight",
      "EmberAshFillLight",
      "EmberLavaBankLight",
      "EmberHemisphereLight",
      EMBER_FLANK_NAME,
    ]) {
      named(world, name);
    }
    const flank = named<Mesh>(world, EMBER_FLANK_NAME);
    expect((flank.material as MeshStandardMaterial).name).toBe("EmberFlank");
    // No platform, no ring: the shelf is columns all the way to the rim.
    world.root.traverse((object) => {
      expect(object.name).not.toMatch(/platform|ring|deck/i);
    });
    expect(world.background.getHexString()).toBe(world.fog.color.getHexString());
    world.dispose();
  });

  it("drives every lava-lit part from the one lava-light vector", () => {
    const { world } = createWorld();
    expect(world.lavaLightDirection).toBe(EMBER_LAVA_LIGHT_DIRECTION);
    const key = named<DirectionalLight>(world, "EmberLavaKeyLight");
    const direction = key.position.clone().sub(key.target.position).normalize();
    expect(direction.distanceTo(EMBER_LAVA_LIGHT_DIRECTION)).toBeLessThan(1e-6);
    expect(key.castShadow).toBe(true);
    // The only shadow caster.
    let casters = 0;
    world.root.traverse((object) => {
      if ((object as DirectionalLight).isLight && (object as DirectionalLight).castShadow) {
        casters += 1;
      }
    });
    expect(casters).toBe(1);
    const flat = new Vector3(EMBER_LAVA_LIGHT_DIRECTION.x, 0, EMBER_LAVA_LIGHT_DIRECTION.z).normalize();
    // The bank glow hangs over the river on the lava side; the ash fill comes from the other.
    const bank = named<PointLight>(world, "EmberLavaBankLight");
    expect(new Vector3(bank.position.x, 0, bank.position.z).normalize().dot(flat)).toBeGreaterThan(0.9);
    const fill = named<DirectionalLight>(world, "EmberAshFillLight");
    expect(new Vector3(fill.position.x, 0, fill.position.z).normalize().dot(flat)).toBeLessThan(0);
    // The sky's lit haze and the columns' lava-facing warmth read the same vector.
    const dome = named<Mesh>(world, "EmberSkyDome");
    const sky = (dome.material as ShaderMaterial).uniforms.uLava!.value as Vector3;
    expect(sky.x / Math.hypot(sky.x, sky.z)).toBeCloseTo(flat.x, 6);
    expect(sky.z / Math.hypot(sky.x, sky.z)).toBeCloseTo(flat.z, 6);
    world.dispose();
  });

  it("keeps the sky on the camera and the grounded parts on groundY", () => {
    const { world } = createWorld();
    const camera = new PerspectiveCamera();
    camera.position.set(4, 3, 12);
    world.update(0.016, 0.016, camera);
    expect(named<Mesh>(world, "EmberSkyDome").position.toArray()).toEqual([4, 3, 12]);

    const ground = named<Group>(world, "EmberGround");
    expect(ground.position.y).toBe(-1.5);
    world.setGroundY(-0.4);
    expect(ground.position.y).toBe(-0.4);
    // Everything standing on the ground moves with it: shelf, flank, river, lights.
    for (const name of [
      "EmberBasaltShelf",
      EMBER_FLANK_NAME,
      "EmberLavaRiver",
      "EmberLife",
      "EmberLavaKeyLight",
      "EmberLavaBankLight",
    ]) {
      let parent = named<Group>(world, name).parent;
      while (parent && parent !== ground) parent = parent.parent;
      expect(parent, name).toBe(ground);
    }
    world.dispose();
  });

  it("regrows the shelf with the cast without changing column size", () => {
    const { world } = createWorld({ stageRadius: 3 });
    const columns = () => named<InstancedMesh>(world, "EmberBasaltColumns");
    const soloCount = columns().count;
    expect(world.rimRadius).toBeCloseTo(emberShelfRimRadius(3));
    expect(world.platformExpanded).toBe(false);
    world.setStageBounds(12, 0);
    expect(world.rimRadius).toBeCloseTo(emberShelfRimRadius(12));
    expect(world.platformExpanded).toBe(true);
    expect(columns().count).toBeGreaterThanOrEqual(soloCount);
    // Growth alone grows the stage too, as for every lifted scene.
    world.setStageBounds(1, 3);
    expect(world.rimRadius).toBeCloseTo(emberShelfRimRadius(6));
    world.dispose();
  });

  it("turns shadows off on the low tier and keeps it lighter", () => {
    const { world } = createWorld({ qualityTier: QualityTier.LOW });
    expect(named<DirectionalLight>(world, "EmberLavaKeyLight").castShadow).toBe(false);
    expect(world.root.getObjectByName("EmberHeatShimmer")).toBeUndefined();
    world.dispose();
  });

  it("freezes motion when reduced motion is asked for", () => {
    const { world } = createWorld({ reducedMotion: true });
    const camera = new PerspectiveCamera();
    const sparks = named<Mesh>(world, "EmberRiverSparks");
    const time = (sparks.material as ShaderMaterial).uniforms.uTime!;
    world.update(1, 1, camera);
    world.update(1, 2, camera);
    expect(time.value).toBe(0);
    world.dispose();
  });

  it("frees what it made once and restores nothing twice", () => {
    const { world, assets } = createWorld();
    const flank = assets.flank.getObjectByName(EMBER_FLANK_NAME) as Mesh;
    const geometry = vi.spyOn(flank.geometry, "dispose");
    const columns = named<InstancedMesh>(world, "EmberBasaltColumns");
    const columnMaterial = vi.spyOn(columns.material as MeshStandardMaterial, "dispose");
    world.dispose();
    world.dispose();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(columnMaterial).toHaveBeenCalledTimes(1);
    expect(world.root.children).toHaveLength(0);
    // Updates after disposal are ignored.
    expect(() => world.update(0.1, 0.1, new PerspectiveCamera())).not.toThrow();
  });
});
