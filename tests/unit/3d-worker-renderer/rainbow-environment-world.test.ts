// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  BoxGeometry,
  BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  SpotLight,
  Vector3,
  type Light,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { BackgroundType } from "@austencloud/backgrounds";
import { createDefaultRainbowConfig } from "#lib/shared/3d/environments/domain/models/scene-configs/rainbow-scene-config.js";
import { getStageCoordinateFrame } from "#lib/shared/3d/environments/domain/stage-coordinate-frame.js";
import {
  createRainbowEnvironmentWorld,
  getRainbowVenueScale,
  RAINBOW_VENUE_URL,
  type RainbowEnvironmentWorld,
} from "#lib/shared/3d/environments/worlds/rainbow/rainbow-environment-world.js";
import {
  getPrideBoardwalkDirection,
  getPrideKeyDirection,
  getPrideMastBase,
  getPrideSailCorners,
  PRIDE_DECK_TOP,
  PRIDE_EDGE_GAPS,
  PRIDE_FIXED_CLEARANCE,
  PRIDE_FLOATING_LANTERN_OFFSETS,
  PRIDE_LANDING_GAP,
  PRIDE_LANDING_LENGTH,
} from "#lib/shared/3d/environments/worlds/rainbow/pride-lakeside-layout.js";
import { createRainbowPrototypeWorld } from "#lib/shared/3d/worker-renderer/worlds/rainbow-prototype-world.js";

/** A stand-in for the authored lakeside: one of each kind of node. */
function node(
  name: string,
  userData: Record<string, unknown>,
  materialName: string,
  position = new Vector3(),
  sway = false
): Mesh {
  const geometry = new BoxGeometry(0.2, 0.2, 0.2);
  if (sway) {
    const count = geometry.attributes.position!.count;
    geometry.setAttribute(
      "_sway",
      new BufferAttribute(new Float32Array(count).fill(0.5), 1)
    );
  }
  const material = new MeshStandardMaterial();
  material.name = materialName;
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.copy(position);
  Object.assign(mesh.userData, userData);
  return mesh;
}

function fixture() {
  const venue = new Group();
  for (let index = 0; index < 6; index += 1) {
    venue.add(
      node(
        `PR_Mast_${index}`,
        { prRole: "mast", mastIndex: index },
        "PR_Mast",
        getPrideMastBase(index, 4.2)
      )
    );
    venue.add(
      node(
        `PR_Sail_${index}`,
        { prRole: "sail", sailIndex: index },
        `PR_Sail_${index}`,
        getPrideSailCorners(index).glowCentre,
        true
      )
    );
  }
  const walk = getPrideBoardwalkDirection();
  const landing = node(
    "PR_Push_Landing",
    { prRole: "push", pushX: walk.x, pushZ: walk.z },
    "PR_DeckWood",
    walk.clone().multiplyScalar(4.2 + PRIDE_LANDING_GAP)
  );
  venue.add(landing);
  const bank = node(
    "PR_Bank",
    { prRole: "fixed" },
    "PR_Land",
    new Vector3(18, 0, 22)
  );
  venue.add(bank);
  venue.add(
    node(
      "PR_TreeLine",
      { prRole: "far", prLayer: 0 },
      "PR_FarShore",
      new Vector3(0, 0, -90)
    )
  );
  const templates = [
    "PR_TPL_KeyLampStand",
    "PR_TPL_KeyLampHead",
    "PR_TPL_RimPost",
    "PR_TPL_FloatLantern",
  ].map((name) => node(name, { prRole: "template" }, "PR_Fixture"));
  // The optimiser stores each template's de-quantising offset in its node
  // translation, as it does in the shipped model.
  templates[0]!.position.set(0.03, 1.07, -0.08);
  templates[2]!.position.set(0, 0.54, 0);
  venue.add(...templates);
  return { venue, landing, bank, templates };
}

function world(
  options: Partial<Parameters<typeof createRainbowEnvironmentWorld>[0]> = {}
) {
  const parts = fixture();
  const created = createRainbowEnvironmentWorld(
    { groundY: 0, ...options },
    parts.venue
  );
  return { ...parts, world: created };
}

function worldPosition(object: Object3D): Vector3 {
  object.updateWorldMatrix(true, false);
  return object.getWorldPosition(new Vector3());
}

function horizontal(vector: Vector3): number {
  return Math.hypot(vector.x, vector.z);
}

function deck(world: RainbowEnvironmentWorld): Object3D {
  return world.root.getObjectByName("rainbow-deck")!;
}

function shadowCasters(world: RainbowEnvironmentWorld): Light[] {
  const casters: Light[] = [];
  world.root.traverse((object) => {
    if ((object as Light).isLight && object.castShadow)
      casters.push(object as Light);
  });
  return casters;
}

afterEach(() => vi.restoreAllMocks());

describe("Pride lakeside environment", () => {
  it("updates live controls without replacing or disposing the loaded venue", () => {
    const { world: lakeside, bank } = world();
    const dispose = vi.spyOn(bank.geometry, "dispose");
    const config = createDefaultRainbowConfig();
    expect(config.platform.radius).toBe(4.2);
    config.platform.radius = 9;
    config.platform.enabled = false;
    config.fog.density = 0.002;
    lakeside.setConfig(config);
    expect(lakeside.getDeckRadius()).toBe(9);
    expect(deck(lakeside).visible).toBe(false);
    expect(lakeside.fog.density).toBe(0.002);
    expect(dispose).not.toHaveBeenCalled();
    lakeside.dispose();
  });

  it("keeps the deck top on the canonical foot plane through cast growth", () => {
    const frame = getStageCoordinateFrame(BackgroundType.PRIDE, true);
    const { world: lakeside } = world({
      groundY: -1.5,
      worldYOffset: frame.environmentYOffset,
    });
    for (const [groundY, radius, growth] of [
      [-1.5, 3, 0],
      [-2, 12, 3.5],
      [-1, 4, 1.5],
    ] as const) {
      lakeside.setLayout(groundY, radius, growth, frame.environmentYOffset);
      const top = worldPosition(deck(lakeside)).y + PRIDE_DECK_TOP;
      expect(top).toBeCloseTo(groundY + frame.performerAnchorY);
      expect(lakeside.getDeckRadius()).toBeGreaterThanOrEqual(radius);
    }
    lakeside.dispose();
  });

  it("reports the deck's growth against the authored solo deck", () => {
    expect(getRainbowVenueScale(3, 2)).toBe(1);
    expect(getRainbowVenueScale(12, 6, 3.5)).toBeCloseTo(12 / 4.2);
    expect(getRainbowVenueScale(4, 6, 3.5)).toBeCloseTo(9.5 / 4.2);
  });

  it("freezes environmental motion for reduced motion and resumes without an elapsed-time jump", () => {
    const { world: lakeside } = world();
    const lake = lakeside.root.getObjectByName("rainbow-lake") as Mesh;
    const material = lake.material as ShaderMaterial;
    const camera = new PerspectiveCamera();
    camera.position.set(3, 4, 5);
    lakeside.update(1, 100, camera);
    const before = material.uniforms.uTime!.value;
    expect(before).toBeGreaterThan(0);
    lakeside.setMotionScale(0);
    lakeside.update(10, 110, camera);
    expect(material.uniforms.uTime!.value).toBe(before);
    lakeside.setMotionScale(1);
    lakeside.update(1, 111, camera);
    expect(material.uniforms.uTime!.value).toBeCloseTo(before * 2);
    expect(
      lakeside.root.getObjectByName("rainbow-sky-gradient")!.position.toArray()
    ).toEqual([3, 4, 5]);
    lakeside.dispose();
  });

  it("drives the lamp, its light and the water's highlight from one key vector", () => {
    const { world: lakeside } = world();
    for (const radius of [4.2, 10]) {
      lakeside.setLayout(0, radius, 0);
      const key = getPrideKeyDirection(radius);
      const light = lakeside.root.getObjectByName(
        "rainbow-key-lamp-1-light"
      ) as SpotLight;
      const toLamp = worldPosition(light)
        .sub(worldPosition(light.target))
        .normalize();
      expect(toLamp.distanceTo(key)).toBeLessThan(1e-6);
      const head = lakeside.root.getObjectByName("rainbow-key-lamp-1-head")!;
      head.updateWorldMatrix(true, false);
      const facing = head.getWorldDirection(new Vector3());
      expect(facing.distanceTo(key.clone().negate())).toBeLessThan(1e-6);
      const lake = lakeside.root.getObjectByName("rainbow-lake") as Mesh;
      const water = (lake.material as ShaderMaterial).uniforms.uKeyDirection!
        .value as Vector3;
      expect(water.distanceTo(key)).toBeLessThan(1e-6);
    }
    expect(shadowCasters(lakeside)).toEqual([
      lakeside.root.getObjectByName("rainbow-key-lamp-1-light"),
    ]);
    lakeside.dispose();
  });

  it("moves every grounded part, mirrored copies included, with the ground", () => {
    const { world: lakeside } = world({ qualityTier: "low" });
    const camera = new PerspectiveCamera();
    lakeside.update(0.1, 0, camera);
    const grounded: Object3D[] = [deck(lakeside)];
    for (const name of [
      "PR_Push_Landing",
      "PR_Mast_0",
      "PR_Sail_3",
      "PR_Bank",
      "PR_TreeLine",
      "rainbow-boardwalk",
      "rainbow-key-lamp-0-stand",
      "rainbow-rim-post-4",
      "rainbow-floating-lantern-2",
      "rainbow-lake",
      "rainbow-mirror-PR_Sail_3",
    ])
      grounded.push(lakeside.root.getObjectByName(name)!);
    expect(grounded.every(Boolean)).toBe(true);
    const before = grounded.map((object) => worldPosition(object).y);
    lakeside.setLayout(0.7, 3, 0);
    lakeside.update(0, 0, camera);
    grounded.forEach((object, index) =>
      expect(worldPosition(object).y - before[index]!).toBeCloseTo(0.7)
    );
    lakeside.dispose();
  });

  it("grows the deck and keeps every edge item at its distance from the rim", () => {
    const { world: lakeside, landing, bank } = world();
    const camera = new PerspectiveCamera();
    const walk = getPrideBoardwalkDirection();
    const bankAt = worldPosition(bank);
    let landingGap: number | null = null;
    for (const radius of [4.2, 8, 12, 16]) {
      lakeside.setLayout(0, radius, 0);
      lakeside.update(3.7, 0, camera);
      expect(lakeside.getDeckRadius()).toBeCloseTo(radius);
      expect(deck(lakeside).userData.radius).toBeCloseTo(radius);

      // The landing slides out along the boardwalk by exactly the growth.
      const gap = worldPosition(landing).dot(walk) - radius;
      landingGap ??= gap;
      expect(gap).toBeCloseTo(landingGap);

      // The boardwalk starts at the landing's far edge and ends on the bank.
      const span = lakeside.root.getObjectByName("rainbow-boardwalk")!.userData
        .span as { start: number; end: number };
      expect(span.start).toBeCloseTo(
        radius + PRIDE_LANDING_GAP + PRIDE_LANDING_LENGTH
      );
      expect(span.end).toBeCloseTo(22.4);

      for (let index = 0; index < 6; index += 1) {
        const mast = lakeside.root.getObjectByName(`PR_Mast_${index}`)!;
        expect(horizontal(worldPosition(mast)) - radius).toBeCloseTo(
          PRIDE_EDGE_GAPS.masts
        );
        const sail = lakeside.root.getObjectByName(`PR_Sail_${index}`)!;
        const glow = (
          sail.userData.prideSail as { glowCentre: { value: Vector3 } }
        ).glowCentre.value;
        // The glow uniforms are world positions of the scaled corners.
        const layout = lakeside.root.getObjectByName("rainbow-pavilion-layout")!;
        const expected = layout.localToWorld(
          getPrideSailCorners(index, radius).glowCentre
        );
        expect(glow.distanceTo(expected)).toBeLessThan(1e-6);
      }
      // Sails keep closing the canopy behind the cast: they grow with the
      // spacing between them, so the gaps stay the same share of a sail.
      const shape = (size: number) => {
        // Measured across the ground; the canopy rises less than it widens.
        const flat = (point: Vector3) => point.clone().setY(0);
        const sail = getPrideSailCorners(0, size);
        const spacing = flat(getPrideSailCorners(1, size).glowCentre).distanceTo(
          flat(sail.glowCentre)
        );
        return { width: flat(sail.left).distanceTo(flat(sail.right)), spacing };
      };
      const solo = shape(4.2);
      const grown = shape(radius);
      expect(grown.spacing / grown.width).toBeCloseTo(
        solo.spacing / solo.width
      );
      expect(grown.width).toBeGreaterThanOrEqual(solo.width);

      for (const index of [0, 1]) {
        const stand = lakeside.root.getObjectByName(
          `rainbow-key-lamp-${index}-stand`
        )!;
        expect(horizontal(worldPosition(stand)) - radius).toBeCloseTo(
          PRIDE_EDGE_GAPS.keyLamps
        );
        // Placing a lamp keeps the template's own offset, so the stand stands
        // on the deck instead of sinking through it under a floating head.
        expect(
          worldPosition(stand.children[0]!).y - worldPosition(stand).y
        ).toBeCloseTo(1.07);
      }
      const post0 = lakeside.root.getObjectByName("rainbow-rim-post-0")!;
      expect(
        worldPosition(post0.children[0]!).y - worldPosition(post0).y
      ).toBeCloseTo(0.54);
      for (let index = 0; index < 9; index += 1) {
        const post = lakeside.root.getObjectByName(
          `rainbow-rim-post-${index}`
        )!;
        expect(horizontal(worldPosition(post)) - radius).toBeCloseTo(
          PRIDE_EDGE_GAPS.rimPosts
        );
      }
      for (let index = 0; index < 7; index += 1) {
        const lantern = lakeside.root.getObjectByName(
          `rainbow-floating-lantern-${index}`
        )!;
        const gapToRim = horizontal(worldPosition(lantern)) - radius;
        expect(gapToRim).toBeGreaterThanOrEqual(
          PRIDE_FLOATING_LANTERN_OFFSETS[0] - 1e-6
        );
        expect(gapToRim).toBeLessThanOrEqual(
          PRIDE_FLOATING_LANTERN_OFFSETS[1] + 1e-6
        );
      }
      // Festoon bulbs hang from the masts and the rim posts, never out over
      // the middle of the deck.
      const bulbs = lakeside.root.getObjectByName(
        "rainbow-festoon-bulbs"
      ) as InstancedMesh;
      const matrix = new Matrix4();
      const at = new Vector3();
      for (let index = 0; index < bulbs.count; index += 1) {
        bulbs.getMatrixAt(index, matrix);
        at.setFromMatrixPosition(matrix);
        expect(horizontal(at)).toBeGreaterThan(radius - 0.2);
      }
      expect(worldPosition(bank).distanceTo(bankAt)).toBeLessThan(1e-9);
    }
    lakeside.dispose();
  });

  it("uses a real mirror and one shadow on high, mirrored copies and no shadow on low", () => {
    const { world: lakeside } = world({ qualityTier: "high" });
    const camera = new PerspectiveCamera();
    expect(lakeside.root.getObjectByName("rainbow-lake")).toBeInstanceOf(
      Reflector
    );
    expect(shadowCasters(lakeside)).toHaveLength(1);
    expect(
      lakeside.root.getObjectByName("rainbow-mirror-PR_Sail_0")?.visible ??
        false
    ).toBe(false);

    lakeside.setQualityTier("low");
    lakeside.setLayout(-1.2, 9, 0);
    lakeside.update(0.4, 0, camera);
    const lake = lakeside.root.getObjectByName("rainbow-lake")!;
    expect(lake).not.toBeInstanceOf(Reflector);
    expect(shadowCasters(lakeside)).toHaveLength(0);
    const waterY = worldPosition(lake).y;
    const mirror = new Matrix4()
      .makeTranslation(0, waterY, 0)
      .multiply(new Matrix4().makeScale(1, -1.25, 1))
      .multiply(new Matrix4().makeTranslation(0, -waterY, 0));
    for (let index = 0; index < 6; index += 1) {
      const source = lakeside.root.getObjectByName(`PR_Sail_${index}`)!;
      const copy = lakeside.root.getObjectByName(
        `rainbow-mirror-PR_Sail_${index}`
      )!;
      expect(copy.visible).toBe(true);
      const expected = mirror.clone().multiply(source.matrixWorld);
      copy.matrixWorld.elements.forEach((value, element) =>
        expect(value).toBeCloseTo(expected.elements[element]!)
      );
    }
    const bulbCopy = lakeside.root.getObjectByName(
      "rainbow-mirror-rainbow-festoon-bulbs"
    ) as InstancedMesh;
    const bulbs = lakeside.root.getObjectByName(
      "rainbow-festoon-bulbs"
    ) as InstancedMesh;
    expect(bulbCopy.instanceMatrix).toBe(bulbs.instanceMatrix);
    expect(bulbCopy.count).toBe(bulbs.count);
    lakeside.dispose();
  });

  it("releases the reflection target and venue resources once on repeated disposal", () => {
    const { world: lakeside, bank, templates } = world();
    const lake = lakeside.root.getObjectByName("rainbow-lake") as Reflector;
    const reflectionDispose = vi.spyOn(lake.getRenderTarget(), "dispose");
    const geometryDispose = vi.spyOn(bank.geometry, "dispose");
    const templateDispose = vi.spyOn(templates[0]!.geometry, "dispose");
    lakeside.dispose();
    lakeside.dispose();
    expect(reflectionDispose).toHaveBeenCalledTimes(1);
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(templateDispose).toHaveBeenCalledTimes(1);
    expect(lakeside.root.children).toHaveLength(0);
  });

  it("uses the same loaded venue in the worker, follows its tier and fits later cast positions", async () => {
    vi.spyOn(GLTFLoader.prototype, "loadAsync").mockResolvedValue({
      scene: fixture().venue,
    } as never);
    const progress = vi.fn();
    const renderer = { shadowMap: { enabled: true } };
    const camera = new PerspectiveCamera();
    const lakeside = await createRainbowPrototypeWorld({
      renderer: renderer as never,
      camera,
      performers: [],
      reducedMotion: true,
      requestId: 4,
      reportProgress: progress,
    });
    expect(lakeside.useViewerBaseLighting).toBe(false);
    lakeside.setPerformers!([{ position: [15, 0, 0], groundY: -1.5 }] as never);
    const deckNode = lakeside.scene.getObjectByName("rainbow-deck")!;
    expect(deckNode.userData.radius).toBeGreaterThan(15);
    expect(progress).toHaveBeenLastCalledWith("construct", 1);
    expect(lakeside.scene.getObjectByName("rainbow-lake")).toBeInstanceOf(
      Reflector
    );
    renderer.shadowMap.enabled = false;
    lakeside.update(0.016, 0.016);
    expect(lakeside.scene.getObjectByName("rainbow-lake")).not.toBeInstanceOf(
      Reflector
    );
    lakeside.dispose();
    expect(lakeside.scene.children).toHaveLength(0);
  });

  it("ships six sails on six masts, the templates, and nothing fixed inside a 16 m stage", async () => {
    const path = `static${RAINBOW_VENUE_URL}`;
    const bytes = readFileSync(path);
    expect(bytes.length).toBeLessThan(4_000_000);
    await MeshoptDecoder.ready;
    // A copy made in the test's own realm, so the loader sees an ArrayBuffer.
    const buffer = new Uint8Array(bytes).buffer;
    const gltf = await new Promise<{ scene: Group }>((resolve, reject) =>
      new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parse(buffer, "", resolve as never, reject)
    );
    const nodes = gltf.scene.children;
    const role = (name: string) =>
      nodes.filter((child) => child.userData.prRole === name);
    expect(role("sail")).toHaveLength(6);
    expect(role("mast")).toHaveLength(6);
    expect(nodes.some((child) => /PR_Deck\b|PR_Boardwalk/.test(child.name))).toBe(
      false
    );
    for (const name of [
      "PR_TPL_KeyLampStand",
      "PR_TPL_KeyLampHead",
      "PR_TPL_RimPost",
      "PR_TPL_FloatLantern",
    ])
      expect(gltf.scene.getObjectByName(name)).toBeTruthy();
    gltf.scene.traverse((object) =>
      expect(object.name).not.toMatch(/performer|audience|mannequin|seating/i)
    );
    // Every vertex of every part that never moves stays clear of a 16 m deck.
    gltf.scene.updateMatrixWorld(true);
    const vertex = new Vector3();
    const fixed = [...role("fixed"), ...role("far")];
    expect(fixed.map((child) => child.name)).toEqual(
      expect.arrayContaining(["PR_Bank", "PR_ShoreReeds", "PR_TreeLine"])
    );
    for (const child of fixed) {
      let nearest = Infinity;
      child.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.attributes.position!;
        for (let index = 0; index < position.count; index += 1) {
          vertex.fromBufferAttribute(position, index);
          mesh.localToWorld(vertex);
          nearest = Math.min(nearest, horizontal(vertex));
        }
      });
      expect(nearest, child.name).toBeGreaterThanOrEqual(PRIDE_FIXED_CLEARANCE);
    }
  });
});
