import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  type ShaderMaterial,
  type SpotLight,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";
import {
  createOceanEnvironmentWorld,
  type OceanEnvironmentWorldOptions,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-environment-world.js";
import {
  OCEAN_EDGE_ITEMS,
  OCEAN_FIELD_PATCHES,
  OCEAN_SURFACE_HEIGHT,
  oceanPlazaRadius,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-layout.js";
import { oceanCausticDrift } from "#lib/shared/3d/environments/worlds/ocean/ocean-sunlight.js";

function renderer(): WebGLRenderer {
  return {} as unknown as WebGLRenderer;
}

function authoredMesh(name: string, material: string): Mesh {
  const standard = new MeshStandardMaterial();
  standard.name = material;
  const mesh = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), standard);
  mesh.name = name;
  return mesh;
}

/** A stand-in for ocean-plaza.glb with every node the runtime looks for. */
function authoredPlaza(): Group {
  const scene = new Group();
  scene.add(
    authoredMesh("OP_Seabed", "OP_Sand"),
    authoredMesh("OP_Reef", "OP_Rock"),
    authoredMesh("OP_FarReef", "OP_Rock"),
    authoredMesh("OP_Arch", "OP_Rock")
  );
  const templates: [string, string][] = [
    ["OP_TemplateColumnA", "OP_Limestone"],
    ["OP_TemplateColumnB", "OP_Limestone"],
    ["OP_TemplateCoralA", "OP_CoralOrange"],
    ["OP_TemplateCoralB", "OP_CoralPink"],
    ["OP_TemplateCoralC", "OP_CoralViolet"],
    ["OP_TemplateSeaFanA", "OP_SeaFan"],
    ["OP_TemplateSeaFanB", "OP_SeaFan"],
    ["OP_TemplateKelp", "OP_Kelp"],
    ["OP_TemplateClam", "OP_ClamShell"],
    ["OP_TemplateBoat", "OP_BoatHull"],
    ["OP_TemplateRay", "OP_RaySkin"],
  ];
  for (const [name, material] of templates) scene.add(authoredMesh(name, material));
  return scene;
}

/**
 * A stand-in for ocean-reef-near.glb: every template the edge places, each
 * with one piece of its own at the template's origin, and the sand swatch.
 */
function reefNear(sandMap = new DataTexture()): Group {
  const scene = new Group();
  const templates = [...new Set(OCEAN_EDGE_ITEMS.map((item) => item.template))];
  templates.forEach((template, index) => {
    const root = new Group();
    root.name = template;
    // Laid out in a row as the build does; the runtime must not keep this.
    root.position.set(index * 4, 0, 0);
    const material = template.includes("Drum") ? "OR_Stone" : `OR_piece_${String.fromCharCode(97 + index)}`;
    root.add(authoredMesh(`${template}-piece`, material));
    scene.add(root);
  });
  const swatchMaterial = new MeshStandardMaterial({ map: sandMap });
  swatchMaterial.name = "OR_Sand";
  const swatch = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), swatchMaterial);
  swatch.name = "OR_SandSwatch";
  scene.add(swatch);
  return scene;
}

function options(
  overrides: Partial<OceanEnvironmentWorldOptions> = {}
): OceanEnvironmentWorldOptions {
  return {
    renderer: renderer(),
    groundY: -1.5,
    fauna: false,
    assets: { authoredScene: authoredPlaza(), reefRim: reefNear() },
    random: () => 0.25,
    ...overrides,
  };
}

function named(root: Object3D, prefix: string): Object3D[] {
  const found: Object3D[] = [];
  root.traverse((object) => {
    if (object.name.startsWith(prefix)) found.push(object);
  });
  return found;
}

describe("createOceanEnvironmentWorld", () => {
  it("builds the plaza and places every edge item from its template", async () => {
    const world = await createOceanEnvironmentWorld(options());
    expect(world.root.children.map((child) => child.name)).toEqual([
      "OceanWaterDome",
      "OceanGround",
      "OceanSandBounce",
    ]);
    const ground = world.root.getObjectByName("OceanGround")!;
    expect(ground.children.map((child) => child.name)).toEqual(
      expect.arrayContaining([
        "OceanPlazaSet",
        "OceanPlazaFloor",
        "OceanPlazaEdge",
        "OceanSurfaceCeiling",
        "OceanBoat",
        "OceanSunlight",
        "OceanSunShafts",
        "OceanBubbles",
      ])
    );
    expect(named(world.root, "OceanEdge-")).toHaveLength(OCEAN_EDGE_ITEMS.length);
    // The plaza file's own templates and reef stay hidden: the living reef
    // replaces them.
    expect(world.root.getObjectByName("OP_TemplateClam")!.visible).toBe(false);
    for (const retired of ["OP_Reef", "OP_FarReef", "OP_Arch"]) {
      expect(world.root.getObjectByName(retired)!.visible, retired).toBe(false);
    }
    expect(world.root.getObjectByName("OP_Seabed")!.visible).toBe(true);
    // The old platform's pieces are gone.
    for (const gone of ["ocean-ruins-platform", "OceanStageKey", "OceanTorchLeft"]) {
      expect(world.root.getObjectByName(gone)).toBeUndefined();
    }
    // The surface lies twelve metres over the slabs.
    expect(world.root.getObjectByName("OceanSurfaceCeiling")!.position.y).toBe(
      OCEAN_SURFACE_HEIGHT
    );
    world.dispose();
  });

  it("lets one sun vector drive the light, its shadow, the caustic drift, the shafts and the sky", async () => {
    const world = await createOceanEnvironmentWorld(options());
    const sun = world.root.getObjectByName("OceanSunLight") as SpotLight;
    const fromTarget = sun.position.clone().sub(sun.target.position).normalize();
    expect(fromTarget.distanceTo(world.sunDirection)).toBeLessThan(1e-6);
    // Its light map is the caustic net, and it is the one shadow caster.
    expect(sun.map).not.toBeNull();
    expect(sun.castShadow).toBe(true);
    let casters = 0;
    world.root.traverse((object) => {
      if ((object as { isLight?: boolean }).isLight && object.castShadow) casters += 1;
    });
    expect(casters).toBe(1);

    const shafts = world.root.getObjectByName("OceanSunShafts") as Mesh;
    const axis = (shafts.material as ShaderMaterial).uniforms.uAxis!.value as Vector3;
    expect(axis.distanceTo(world.sunDirection)).toBeLessThan(1e-6);

    const ceiling = world.root.getObjectByName("OceanSurfaceCeiling") as Mesh;
    const skySun = (ceiling.material as ShaderMaterial).uniforms.uWaterSun!.value as Vector3;
    expect(skySun.distanceTo(world.sunDirection)).toBeLessThan(1e-6);

    // The net drifts the way the light travels across the floor.
    const map = (sun as unknown as { map: unknown }).map;
    expect(map).toBeDefined();
    const drift = oceanCausticDrift(world.sunDirection);
    expect(drift.dot(new Vector2(-world.sunDirection.x, -world.sunDirection.z).normalize())).toBeCloseTo(1, 6);
    world.dispose();
  });

  it("draws each reef piece once, instanced, at every place its template stands", async () => {
    const near = reefNear();
    const world = await createOceanEnvironmentWorld(
      options({ assets: { authoredScene: authoredPlaza(), reefRim: near } })
    );
    const pieceGeometry = (template: string) =>
      (near.getObjectByName(template)!.children[0] as Mesh).geometry;
    const pieces = named(world.root, "OceanReef-").filter(
      (object): object is InstancedMesh => object instanceof InstancedMesh
    );
    const templates = new Set(OCEAN_EDGE_ITEMS.map((item) => item.template));
    expect(pieces).toHaveLength(templates.size);
    const check = () => {
      for (const item of OCEAN_EDGE_ITEMS) {
        const marker = world.root.getObjectByName(`OceanEdge-${item.id}`)!;
        const users = OCEAN_EDGE_ITEMS.filter((other) => other.template === item.template);
        // The fixed field patches beyond 16 m share the patch templates' meshes.
        const field = OCEAN_FIELD_PATCHES.filter((patch) => patch.template === item.template);
        const mesh = pieces.find((piece) => piece.geometry === pieceGeometry(item.template))!;
        expect(mesh.count, item.template).toBe(users.length + field.length);
        const matrix = new Matrix4();
        mesh.getMatrixAt(users.indexOf(item), matrix);
        const at = new Vector3().setFromMatrixPosition(matrix);
        expect(at.distanceTo(marker.position), item.id).toBeLessThan(1e-6);
        // A tipped item lies on its side; every other one stands upright.
        const up = new Vector3().setFromMatrixColumn(matrix, 1).normalize();
        if (item.tilt === 90) expect(Math.abs(up.y), item.id).toBeLessThan(1e-6);
        else if (!item.tilt) expect(up.y, item.id).toBeCloseTo(1, 6);
      }
    };
    check();
    // Growing the stage moves every instance out with its marker.
    world.setStageBounds(9, 1);
    check();
    world.dispose();
  });

  it("shades the plaza's broken stone like its slabs, and the sand with the swatch's texture", async () => {
    const sandMap = new DataTexture();
    const world = await createOceanEnvironmentWorld(
      options({ assets: { authoredScene: authoredPlaza(), reefRim: reefNear(sandMap) } })
    );
    const drum = named(world.root, "OceanReef-").find(
      (object) => object instanceof InstancedMesh && object.name === "OceanReef-stone_plaza"
    ) as InstancedMesh;
    expect((drum.material as MeshStandardMaterial).userData.oceanSurface).toBe("limestone");
    const seabed = world.root.getObjectByName("OP_Seabed") as Mesh;
    const sand = seabed.material as MeshStandardMaterial;
    expect(sand.userData.oceanUniforms.uSandMap.value).toBe(sandMap);
    world.dispose();
  });

  it("drops shadows on the low tier, keeps them on the others", async () => {
    const low = await createOceanEnvironmentWorld(options({ tier: "low" }));
    expect((low.root.getObjectByName("OceanSunLight") as SpotLight).castShadow).toBe(false);
    expect(low.root.getObjectByName("OceanRay")).toBeUndefined();
    low.dispose();
    const medium = await createOceanEnvironmentWorld(options({ tier: "medium" }));
    expect((medium.root.getObjectByName("OceanSunLight") as SpotLight).castShadow).toBe(true);
    medium.dispose();
  });

  it("moves every grounded part with groundY", async () => {
    const world = await createOceanEnvironmentWorld(options());
    const watched = [
      "OceanPlazaFloor",
      "OceanPlazaEdge",
      "OceanPlazaSet",
      "OceanSurfaceCeiling",
      "OceanBoat",
      "OceanSunLight",
      "OceanBubbles",
    ].map((name) => world.root.getObjectByName(name)!);
    world.root.updateMatrixWorld(true);
    const before = watched.map((object) => object.getWorldPosition(new Vector3()).y);
    world.setGroundY(-2.25);
    world.root.updateMatrixWorld(true);
    watched.forEach((object, index) => {
      expect(object.getWorldPosition(new Vector3()).y - before[index]!, object.name).toBeCloseTo(-0.75, 6);
    });
    world.dispose();
  });

  it("grows the plaza with the cast and keeps each edge item's distance from the rim", async () => {
    const world = await createOceanEnvironmentWorld(options());
    expect(world.plazaRadius).toBe(oceanPlazaRadius(3));
    expect(world.platformExpanded).toBe(false);
    const slabs = world.root.getObjectByName("OceanPlazaSlabs") as Mesh;
    const soloSlabs = slabs.geometry.getAttribute("position").count;

    world.setStageBounds(10.5, 1.5);
    expect(world.stageRadius).toBe(10.5);
    expect(world.plazaRadius).toBe(oceanPlazaRadius(10.5));
    expect(world.platformExpanded).toBe(true);
    expect(slabs.geometry.getAttribute("position").count).toBeGreaterThan(soloSlabs * 4);
    slabs.geometry.computeBoundingBox();
    expect(slabs.geometry.boundingBox!.max.x).toBeCloseTo(world.plazaRadius, 1);
    for (const item of OCEAN_EDGE_ITEMS) {
      const object = world.root.getObjectByName(`OceanEdge-${item.id}`)!;
      const distance = Math.hypot(object.position.x, object.position.z);
      expect(distance - world.plazaRadius, item.id).toBeCloseTo(item.rimOffset, 6);
    }
    // The caustic light covers the larger plaza too.
    const sun = world.root.getObjectByName("OceanSunLight") as SpotLight;
    const reach = Math.tan(sun.angle) * sun.position.length();
    expect(reach).toBeGreaterThan(world.plazaRadius + 20);
    world.dispose();
  });

  it("restores the cached model and frees only what it made", async () => {
    const authored = authoredPlaza();
    const originals = new Map<string, unknown>();
    authored.traverse((object) => {
      if (object instanceof Mesh) originals.set(object.name, object.material);
    });
    const world = await createOceanEnvironmentWorld(
      options({ assets: { authoredScene: authored } })
    );
    const swapped = (authored.getObjectByName("OP_Seabed") as Mesh)
      .material as MeshStandardMaterial;
    expect(swapped.userData.oceanSurface).toBe("sand");
    const freed = vi.spyOn(swapped, "dispose");
    const original = originals.get("OP_Seabed") as MeshStandardMaterial;
    const kept = vi.spyOn(original, "dispose");

    world.update(0.016, new PerspectiveCamera());
    world.dispose();

    expect(freed).toHaveBeenCalled();
    expect(kept).not.toHaveBeenCalled();
    authored.traverse((object) => {
      if (object instanceof Mesh) {
        expect(object.material, object.name).toBe(originals.get(object.name));
      }
    });
    expect(authored.getObjectByName("OP_TemplateClam")!.visible).toBe(true);
    expect(authored.getObjectByName("OP_Reef")!.visible).toBe(true);
    expect(authored.parent).toBeNull();
  });
});
