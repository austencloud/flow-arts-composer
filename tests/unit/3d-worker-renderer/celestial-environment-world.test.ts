import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  Vector3,
  type DirectionalLight,
  type Object3D,
} from "three";

import {
  CELESTIAL_AUTHORED_RESOURCE_URLS,
  createCelestialEnvironmentWorld,
  type CelestialEnvironmentAssets,
} from "#lib/shared/3d/environments/worlds/celestial/celestial-environment-world.js";
import {
  CELESTIAL_SUN_DIRECTION,
  CLOUD_DECK_Y,
  TERRACE_FLOOR_TOP,
  terraceRadius,
} from "#lib/shared/3d/environments/worlds/celestial/celestial-terrace-layout.js";

function mesh(name: string, materialName: string): Mesh {
  const material = new MeshStandardMaterial();
  material.name = materialName;
  const node = new Mesh(new BoxGeometry(1, 1, 1), material);
  node.name = name;
  return node;
}

/** A stand-in for sky-terrace.glb with the names the world looks for. */
function assets(): CelestialEnvironmentAssets {
  const shell = new Group();
  const palace = new Group();
  palace.name = "CT_Palace";
  palace.add(mesh("CT_PalaceWalls", "CT_Stone"), mesh("CT_PalaceLamp", "CT_Lamp"));
  palace.position.set(-9, -0.6, -36);
  const compass = mesh("CT_Compass", "CT_Brass");
  const balustrade = new Group();
  balustrade.name = "CT_TemplateBalustrade";
  balustrade.add(mesh("CT_BalustradeStone", "CT_Marble"));
  const parapet = new Group();
  parapet.name = "CT_TemplateParapet";
  parapet.add(mesh("CT_ParapetStone", "CT_Marble"));
  const brazier = new Group();
  brazier.name = "CT_TemplateBrazier";
  brazier.add(mesh("CT_BrazierBowl", "CT_Brass"));
  const bastion = new Group();
  bastion.name = "CT_TemplateBastion";
  bastion.add(mesh("CT_BastionStone", "CT_Stone"));
  const armillary = new Group();
  armillary.name = "CT_TemplateArmillary";
  const rotor = new Group();
  rotor.name = "CT_ArmillaryRotor";
  rotor.add(mesh("CT_ArmillaryRings", "CT_Brass"));
  armillary.add(mesh("CT_ArmillaryStand", "CT_Brass"), rotor);
  const lamp = new Group();
  lamp.name = "CT_LampMount_0";
  const pennant = new Group();
  pennant.name = "CT_PennantMount_0";
  shell.add(palace, compass, balustrade, parapet, brazier, bastion, armillary, lamp, pennant);
  return { shell };
}

function worldPosition(object: Object3D): Vector3 {
  object.updateWorldMatrix(true, false);
  return new Vector3().setFromMatrixPosition(object.matrixWorld);
}

function visibleNamed(root: Object3D, prefix: string): Object3D[] {
  const found: Object3D[] = [];
  root.traverse((node) => {
    if (node.name.startsWith(prefix) && node.visible) found.push(node);
  });
  return found;
}

function shadowCasters(root: Object3D): number {
  let count = 0;
  root.traverse((node) => {
    const light = node as DirectionalLight;
    if (light.isLight && light.castShadow) count += 1;
  });
  return count;
}

describe("Celestial sky terrace world", () => {
  it("loads the one terrace model and nothing from the old citadel", () => {
    expect(CELESTIAL_AUTHORED_RESOURCE_URLS).toEqual([
      expect.stringContaining("/models/celestial/sky-terrace.glb"),
    ]);
    expect(CELESTIAL_AUTHORED_RESOURCE_URLS.join()).not.toContain("sky-citadel");
  });

  it("drives the light, sky, clouds and shadow from one sun vector", () => {
    const world = createCelestialEnvironmentWorld(
      { groundY: -1.5, worldYOffset: 1.275 },
      assets()
    );
    const sun = world.root.getObjectByName("celestial-sun-light") as DirectionalLight;
    const toSun = sun.position.clone().sub(sun.target.position).normalize();
    expect(toSun.distanceTo(CELESTIAL_SUN_DIRECTION)).toBeLessThan(1e-6);
    expect(world.sunDirection).toBe(CELESTIAL_SUN_DIRECTION);
    // Low and on the far side, so the long shadow runs toward the camera.
    const elevation = Math.asin(CELESTIAL_SUN_DIRECTION.y) * (180 / Math.PI);
    expect(elevation).toBeGreaterThanOrEqual(8);
    expect(elevation).toBeLessThanOrEqual(12);
    expect(CELESTIAL_SUN_DIRECTION.z).toBeLessThan(0);

    const sky = world.root.getObjectByName("celestial-sky") as Mesh;
    const clouds = world.root.getObjectByName("celestial-cloud-sea") as Mesh;
    const skySun = (sky.material as ShaderMaterial).uniforms.uSunDir!;
    const cloudSun = (clouds.material as ShaderMaterial).uniforms.uSunDir!;
    // One shared uniform, not copies that could drift apart.
    expect(skySun).toBe(cloudSun);
    expect(skySun.value.distanceTo(CELESTIAL_SUN_DIRECTION)).toBeLessThan(1e-6);

    expect(sun.castShadow).toBe(true);
    expect(shadowCasters(world.root)).toBe(1);
    world.dispose();
  });

  it("turns shadows and the floor reflection off on the low tier", () => {
    const world = createCelestialEnvironmentWorld(
      { groundY: -1.5, contentTier: "low", shadows: false },
      assets()
    );
    expect(shadowCasters(world.root)).toBe(0);
    expect(world.root.getObjectByName("celestial-terrace-reflection")).toBeUndefined();
    world.dispose();
  });

  it("moves every grounded part with setGroundY", () => {
    const world = createCelestialEnvironmentWorld(
      { groundY: -1.5, worldYOffset: 0.25, stageRadius: 3 },
      assets()
    );
    const parts = [
      "celestial-terrace-floor",
      "celestial-terrace-drum",
      "CT_Palace",
      "CT_Compass",
      "celestial-armillary",
      "celestial-armillary-bastion",
      "celestial-cloud-sea",
      "celestial-brazier-flames",
      "celestial-brazier-fill-0",
      "celestial-sun-light",
    ];
    const before = parts.map((name) => {
      const part = world.root.getObjectByName(name);
      expect(part, name).toBeDefined();
      return worldPosition(part!).y;
    });
    const rails = [
      ...visibleNamed(world.root, "celestial-Balustrade"),
      ...visibleNamed(world.root, "celestial-Parapet"),
    ];
    expect(rails.length).toBeGreaterThanOrEqual(4);
    const railBefore = worldPosition(rails[0]!).y;

    world.setGroundY(-2.25);
    parts.forEach((name, index) => {
      expect(worldPosition(world.root.getObjectByName(name)!).y, name).toBeCloseTo(
        before[index]! - 0.75,
        6
      );
    });
    expect(worldPosition(rails[0]!).y).toBeCloseTo(railBefore - 0.75, 6);
    // The floor top meets the feet plane's frame.
    expect(
      worldPosition(world.root.getObjectByName("celestial-terrace-floor")!).y
    ).toBeCloseTo(-2.25 + 0.25 + TERRACE_FLOOR_TOP, 6);
    expect(
      worldPosition(world.root.getObjectByName("celestial-cloud-sea")!).y
    ).toBeCloseTo(-2.25 + 0.25 + CLOUD_DECK_Y, 6);
    const clouds = world.root.getObjectByName("celestial-cloud-sea") as Mesh;
    expect(
      (clouds.material as ShaderMaterial).uniforms.uWorldBase!.value
    ).toBeCloseTo(-2, 6);
    world.dispose();
  });

  it("grows the terrace and moves its rim pieces out with the stage", () => {
    const world = createCelestialEnvironmentWorld(
      { groundY: 0, stageRadius: 3 },
      assets()
    );
    const smallRim = world.terraceRadius;
    expect(smallRim).toBeCloseTo(terraceRadius(3), 6);
    const smallRails = visibleNamed(world.root, "celestial-Balustrade").length;
    const smallParapets = visibleNamed(world.root, "celestial-Parapet").length;
    // The back of the terrace drops to a knee-high parapet.
    expect(smallParapets).toBeGreaterThan(0);
    for (const parapet of visibleNamed(world.root, "celestial-Parapet")) {
      expect(worldPosition(parapet).z).toBeLessThan(0);
    }
    const armillaryBefore = worldPosition(world.root.getObjectByName("celestial-armillary")!);

    world.setStageBounds(12, 0);
    const bigRim = world.terraceRadius;
    expect(bigRim).toBeCloseTo(terraceRadius(12), 6);
    // More runs, never stretched ones.
    const rails = visibleNamed(world.root, "celestial-Balustrade");
    expect(rails.length).toBeGreaterThan(smallRails);
    for (const rail of rails) expect(rail.scale.toArray()).toEqual([1, 1, 1]);
    const armillary = worldPosition(world.root.getObjectByName("celestial-armillary")!);
    expect(
      Math.hypot(armillary.x, armillary.z) -
        Math.hypot(armillaryBefore.x, armillaryBefore.z)
    ).toBeCloseTo(bigRim - smallRim, 6);
    const braziers = visibleNamed(world.root, "celestial-Brazier");
    expect(braziers.length).toBeGreaterThan(3);
    for (const brazier of braziers) {
      const at = worldPosition(brazier);
      expect(Math.hypot(at.x, at.z)).toBeCloseTo(bigRim - 0.25, 6);
    }
    // The palace stays where it was built.
    expect(worldPosition(world.root.getObjectByName("CT_Palace")!).z).toBeCloseTo(-36, 6);

    world.setStageBounds(3, 0);
    expect(world.terraceRadius).toBeCloseTo(smallRim, 6);
    expect(visibleNamed(world.root, "celestial-Balustrade")).toHaveLength(smallRails);
    expect(visibleNamed(world.root, "celestial-Parapet")).toHaveLength(smallParapets);
    world.dispose();
  });

  it("keeps the sky on the camera and freezes motion when asked", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(3, 7, 11);
    const cloudTime = (world: ReturnType<typeof createCelestialEnvironmentWorld>) =>
      (
        (world.root.getObjectByName("celestial-cloud-sea") as Mesh)
          .material as ShaderMaterial
      ).uniforms.uTime!.value as number;

    const moving = createCelestialEnvironmentWorld(
      { groundY: 0, motionScale: 1 },
      assets()
    );
    moving.update(0.5, 0.5, camera);
    expect(moving.root.getObjectByName("celestial-sky")!.position.toArray()).toEqual([3, 7, 11]);
    expect(cloudTime(moving)).toBeCloseTo(0.5);
    moving.dispose();

    const still = createCelestialEnvironmentWorld(
      { groundY: 0, motionScale: 0 },
      assets()
    );
    const rotor = still.root.getObjectByName("CT_ArmillaryRotor")!;
    const turn = rotor.rotation.y;
    still.update(1, 1, camera);
    still.update(1, 2, camera);
    expect(cloudTime(still)).toBe(0);
    expect(rotor.rotation.y).toBe(turn);
    still.dispose();
  });

  it("hides with setActive and frees what it made, once", () => {
    const bundle = assets();
    const walls = bundle.shell.getObjectByName("CT_PalaceWalls") as Mesh;
    const authoredMaterial = walls.material as MeshStandardMaterial;
    const authoredGeometry = vi.spyOn(walls.geometry, "dispose");
    const authoredMaterialDispose = vi.spyOn(authoredMaterial, "dispose");
    const world = createCelestialEnvironmentWorld({ groundY: 0 }, bundle);
    // The authored stone was swapped for the world's own shaded stone.
    expect(walls.material).not.toBe(authoredMaterial);
    const shadedDispose = vi.spyOn(walls.material as MeshStandardMaterial, "dispose");
    const sky = world.root.getObjectByName("celestial-sky") as Mesh;
    const skyGeometry = vi.spyOn(sky.geometry, "dispose");
    const clouds = world.root.getObjectByName("celestial-cloud-sea") as Mesh;
    const cloudMaterial = vi.spyOn(clouds.material as ShaderMaterial, "dispose");
    const floor = world.root.getObjectByName("celestial-terrace-floor") as Mesh;
    const floorGeometry = vi.spyOn(floor.geometry, "dispose");

    world.setActive(false);
    expect(world.root.visible).toBe(false);
    world.setActive(true);
    expect(world.root.visible).toBe(true);

    world.dispose();
    world.dispose();
    expect(authoredGeometry).toHaveBeenCalledTimes(1);
    expect(authoredMaterialDispose).toHaveBeenCalledTimes(1);
    expect(shadedDispose).toHaveBeenCalled();
    expect(skyGeometry).toHaveBeenCalledTimes(1);
    expect(cloudMaterial).toHaveBeenCalledTimes(1);
    expect(floorGeometry).toHaveBeenCalled();
    expect(world.root.children).toHaveLength(0);
  });
});
