import {
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Vector3,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import type { CelestialSceneConfig } from "../../domain/models/scene-configs";
import { resolveCircularStageRadius } from "../../domain/performer-stage-bounds";
import { disposeCelestialObjectTree } from "./celestial-disposal";
import { CELESTIAL_SHELL_URL } from "./celestial-shell-url";
import {
  BRAZIER_FLAME_HEIGHT,
  CELESTIAL_SUN_DIRECTION,
  TERRACE_FLOOR_TOP,
  TERRACE_MIN_STAGE_RADIUS,
  armillaryPlacement,
  balustradePlacements,
  brazierPlacements,
  fillBrazierIndices,
  terraceRadius,
  type GroundPlacement,
} from "./celestial-terrace-layout";
import {
  CELESTIAL_LAMP_SLOTS,
  createCelestialLampUniform,
  createCelestialMetal,
  createCelestialSharedUniforms,
  createCelestialSurfaceMaterial,
  type CelestialSurfaceOptions,
} from "./celestial-terrace-shading";
import {
  createCelestialCloudSea,
  createCelestialEnvironmentMap,
  createCelestialSky,
} from "./celestial-terrace-sky";
import { createCelestialTerraceFloor } from "./celestial-terrace-floor";
import {
  createArmillaryMotion,
  createBirds,
  createCelestialFlames,
  createLampGlows,
  createMotes,
  createPennants,
} from "./celestial-terrace-life";

export { CELESTIAL_SHELL_URL };
export const CELESTIAL_AUTHORED_RESOURCE_URLS = [CELESTIAL_SHELL_URL] as const;

/** The sky terrace model; everything else is made at runtime. */
export interface CelestialEnvironmentAssets {
  shell: Object3D;
}

export interface CelestialEnvironmentWorldOptions {
  /** Accepted from older callers. The terrace has no tunable config. */
  config?: CelestialSceneConfig;
  groundY: number;
  stageWidth?: number;
  stageDepth?: number;
  stageRadius?: number;
  stageRadiusGrowth?: number;
  worldYOffset?: number;
  contentTier?: "low" | "standard" | "high";
  /** Sun shadows and the floor's reflection. Off on the low tier. */
  shadows?: boolean;
  motionScale?: number;
  random?: () => number;
  /** Prefilters the sky for reflections on stone and metal when given. */
  renderer?: WebGLRenderer;
}

export interface LoadCelestialAssetsOptions {
  renderer: WebGLRenderer;
  resolveAssetUrl?: (path: string) => string;
  onProgress?: (fraction: number) => void;
}

export interface CelestialEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  background: Color;
  authoredResourceUrls: readonly string[];
  /** The one sun direction everything sunlit reads. */
  readonly sunDirection: Readonly<Vector3>;
  /** The terrace rim for the current stage. */
  readonly terraceRadius: number;
  update(deltaSeconds: number, elapsedSeconds: number, camera: Camera): void;
  pulse(): void;
  setGroundY(groundY: number): void;
  setStageBounds(radius: number, growth: number): void;
  setActive(active: boolean): void;
  dispose(): void;
}

function defaultAssetUrl(path: string): string {
  if (typeof globalThis.location === "undefined") return path;
  return new URL(path, globalThis.location.href).href;
}

function loadGltf(loader: GLTFLoader, url: string, onProgress?: (fraction: number) => void): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (event) => {
        if (event.total > 0) onProgress?.(Math.min(0.95, event.loaded / event.total));
      },
      reject
    );
  });
}

/** Load the Blender-authored sky terrace (palace, far spires, templates). */
export async function loadCelestialEnvironmentAssets(
  options: LoadCelestialAssetsOptions
): Promise<CelestialEnvironmentAssets> {
  const resolveAssetUrl = options.resolveAssetUrl ?? defaultAssetUrl;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const ktx2Loader = new KTX2Loader()
    .setTranscoderPath(resolveAssetUrl("/basis/"))
    .detectSupport(options.renderer);
  loader.setKTX2Loader(ktx2Loader);
  try {
    const shell = await loadGltf(loader, resolveAssetUrl(CELESTIAL_SHELL_URL), options.onProgress);
    options.onProgress?.(1);
    return { shell: shell.scene };
  } finally {
    ktx2Loader.dispose();
  }
}

const SUN_DISTANCE = 60;
const TEMPLATE_PREFIX = "CT_Template";

/** Authored material name to the surface this world shades it with. */
type SurfaceKey =
  | "stone"
  | "far"
  | "marble"
  | "marble-dark"
  | "gold"
  | "brass"
  | "far-gold";
const SURFACE_BY_MATERIAL: Record<string, SurfaceKey> = {
  CT_Stone: "stone",
  CT_FarStone: "far",
  CT_Marble: "marble",
  CT_MarbleDark: "marble-dark",
  CT_Gold: "gold",
  CT_Brass: "brass",
  CT_FarGold: "far-gold",
};
/** Authored glowing materials and how bright the runtime keeps them. */
const EMISSIVE_STRENGTH: Record<string, number> = {
  CT_Lamp: 3.2,
  CT_Window: 0.8,
  CT_Ember: 2.6,
};
/** Pieces too far from the stage to be worth a place in the shadow map. */
const NO_SHADOW_CAST = new Set(["CT_Palace", "CT_FarNear", "CT_FarMid", "CT_FarDistant"]);

function topLevelName(object: Object3D, root: Object3D): string {
  let node: Object3D | null = object;
  while (node && node.parent && node.parent !== root) node = node.parent;
  return node?.name ?? "";
}

/**
 * A copy of an authored template inside a plain group. Meshopt quantisation
 * leaves an offset and scale on each mesh node, so the copy keeps its own
 * transform and only the wrapper is placed.
 */
function wrapTemplate(template: Object3D | undefined, name: string): Group {
  const wrapper = new Group();
  wrapper.name = name;
  if (template) wrapper.add(template.clone(true));
  return wrapper;
}

function place(object: Object3D, placement: GroundPlacement): void {
  object.position.set(placement.x, TERRACE_FLOOR_TOP, placement.z);
  object.rotation.set(0, placement.yaw, 0);
}

/**
 * Celestial: a marble observatory terrace above a sea of cloud, a few minutes
 * after sunrise. Builds the complete scene graph once for either renderer.
 * The floor and everything at its rim follow the stage radius; the palace and
 * the far spires stand fixed beyond the largest stage.
 */
export function createCelestialEnvironmentWorld(
  options: CelestialEnvironmentWorldOptions,
  assets: CelestialEnvironmentAssets
): CelestialEnvironmentWorld {
  const motionScale = Math.max(0, options.motionScale ?? 1);
  const shadows = options.shadows ?? options.contentTier !== "low";
  const worldYOffset = options.worldYOffset ?? 0;
  const random = options.random ?? Math.random;
  const sunDirection = CELESTIAL_SUN_DIRECTION;
  let groundY = options.groundY;
  let stageRadius = resolveCircularStageRadius(
    options.stageRadius ?? TERRACE_MIN_STAGE_RADIUS,
    TERRACE_MIN_STAGE_RADIUS,
    undefined,
    options.stageRadiusGrowth ?? 0
  );
  let rimRadius = terraceRadius(stageRadius);
  let disposed = false;
  let clock = 0;
  let flare = 0;

  const root = new Group();
  root.name = "celestial-environment-world";
  const ground = new Group();
  ground.name = "celestial-ground";
  ground.position.y = groundY + worldYOffset;

  const shared = createCelestialSharedUniforms(sunDirection);
  shared.uWorldBase.value = groundY + worldYOffset;
  let envMap: Texture | null = null;
  if (options.renderer) {
    try {
      envMap = createCelestialEnvironmentMap(options.renderer, shared);
    } catch (error) {
      console.warn("[CelestialWorld] sky reflections unavailable", error);
    }
  }
  const rim = { value: rimRadius };
  const lamps = createCelestialLampUniform();
  const surfaceOptions: CelestialSurfaceOptions = { shared, envMap, rim, lamps };
  const owned: Material[] = [];
  function own<T extends Material>(material: T): T {
    owned.push(material);
    return material;
  }
  const surfaces: Record<SurfaceKey, Material> = {
    stone: own(createCelestialSurfaceMaterial("stone", surfaceOptions)),
    far: own(createCelestialSurfaceMaterial("far", surfaceOptions)),
    marble: own(createCelestialSurfaceMaterial("marble", surfaceOptions)),
    "marble-dark": own(
      new MeshStandardMaterial({
        name: "celestial-marble-dark",
        color: new Color(0.13, 0.12, 0.13),
        roughness: 0.3,
        envMap,
        envMapIntensity: 0.5,
      })
    ),
    gold: own(createCelestialMetal("gold", surfaceOptions)),
    brass: own(createCelestialMetal("brass", surfaceOptions)),
    "far-gold": own(createCelestialMetal("far-gold", surfaceOptions)),
  };
  const floorMaterial = own(createCelestialSurfaceMaterial("floor", surfaceOptions));

  // ---- The authored model: swap in this world's surfaces.
  const authored = assets.shell;
  const replaced: Material[] = [];
  const templates = new Map<string, Object3D>();
  const lampMounts: Object3D[] = [];
  const pennantMounts: Object3D[] = [];
  for (const child of [...authored.children]) {
    if (child.name.startsWith(TEMPLATE_PREFIX)) {
      templates.set(child.name, child);
      authored.remove(child);
    } else if (child.name.startsWith("CT_LampMount")) lampMounts.push(child);
    else if (child.name.startsWith("CT_PennantMount")) pennantMounts.push(child);
  }
  lampMounts.slice(0, CELESTIAL_LAMP_SLOTS).forEach((mount, index) => {
    lamps.value[index]!.copy(mount.position);
  });
  const swap = (object: Object3D, castShadows: boolean) => {
    object.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const material = node.material as Material;
      const key = SURFACE_BY_MATERIAL[material.name];
      if (key) {
        if (!replaced.includes(material)) replaced.push(material);
        node.material = surfaces[key];
      } else if (material instanceof MeshStandardMaterial && material.name in EMISSIVE_STRENGTH) {
        material.emissiveIntensity = EMISSIVE_STRENGTH[material.name]!;
        material.toneMapped = true;
      }
      node.castShadow = castShadows;
      node.receiveShadow = true;
    });
  };
  for (const child of authored.children) {
    swap(child, shadows && !NO_SHADOW_CAST.has(topLevelName(child, authored)));
  }
  for (const template of templates.values()) swap(template, shadows);

  // ---- The terrace, its rim pieces, and what moves on it.
  const floor = createCelestialTerraceFloor({
    radius: rimRadius,
    floorMaterial,
    stoneMaterial: surfaces.stone,
    reflections: shadows && options.contentTier !== "low",
    reflectionResolution: options.contentTier === "high" ? 768 : 512,
    shadows,
    rim,
  });
  const edge = new Group();
  edge.name = "celestial-terrace-edge";
  const balustrades: Object3D[] = [];
  const parapets: Object3D[] = [];
  const braziers: Object3D[] = [];
  function instance(name: string, pool: Object3D[], index: number): Object3D {
    let copy = pool[index];
    if (!copy) {
      copy = wrapTemplate(templates.get(name), `${name.replace(TEMPLATE_PREFIX, "celestial-")}-${index}`);
      pool.push(copy);
      edge.add(copy);
    }
    copy.visible = true;
    return copy;
  }
  const bastion = wrapTemplate(templates.get("CT_TemplateBastion"), "celestial-armillary-bastion");
  const armillary = wrapTemplate(templates.get("CT_TemplateArmillary"), "celestial-armillary");
  edge.add(bastion, armillary);
  const armillaryMotion = createArmillaryMotion(
    armillary.getObjectByName("CT_ArmillaryRotor"),
    armillary.getObjectByName("CT_ArmillaryRings"),
    sunDirection
  );
  const flames = createCelestialFlames();
  edge.add(flames.object);

  // ---- Light: one low sun, the sky, cloud bounce, and two brazier fills.
  const sun = new DirectionalLight(new Color(1.0, 0.82, 0.6), 3.0);
  sun.name = "celestial-sun-light";
  sun.castShadow = shadows;
  if (shadows) {
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = SUN_DISTANCE * 2.4;
    // Small offsets: at a 10 degree sun every centimetre of normal bias moves
    // the shadow several centimetres off the soles.
    sun.shadow.normalBias = 0.02;
    sun.shadow.bias = -0.0004;
  }
  const sky = new HemisphereLight(new Color(0.55, 0.64, 1.0), new Color(0.8, 0.62, 0.52), 0.55);
  sky.name = "celestial-sky-light";
  const bounce = new DirectionalLight(new Color(1.0, 0.86, 0.78), 0.35);
  bounce.name = "celestial-cloud-bounce";
  bounce.position.set(-6, -14, 24);
  const fills = [0, 1].map((index) => {
    const light = new PointLight(new Color(1.0, 0.58, 0.28), 14, 16, 1.6);
    light.name = `celestial-brazier-fill-${index}`;
    return light;
  });
  ground.add(sun, sun.target, bounce, bounce.target, ...fills);

  let fillIndices: number[] = [];
  let flamePoints: Vector3[] = [];
  function layout(): void {
    floor.setRadius(rimRadius);
    const runs = balustradePlacements(rimRadius);
    const full = runs.filter((run) => !run.low);
    const low = runs.filter((run) => run.low);
    full.forEach((placement, index) => place(instance("CT_TemplateBalustrade", balustrades, index), placement));
    for (let index = full.length; index < balustrades.length; index += 1) balustrades[index]!.visible = false;
    low.forEach((placement, index) => place(instance("CT_TemplateParapet", parapets, index), placement));
    for (let index = low.length; index < parapets.length; index += 1) parapets[index]!.visible = false;
    const posts = brazierPlacements(rimRadius);
    posts.forEach((placement, index) => place(instance("CT_TemplateBrazier", braziers, index), placement));
    for (let index = posts.length; index < braziers.length; index += 1) braziers[index]!.visible = false;
    flamePoints = posts.map(
      (placement) => new Vector3(placement.x, TERRACE_FLOOR_TOP + BRAZIER_FLAME_HEIGHT, placement.z)
    );
    flames.setPlacements(flamePoints);
    fillIndices = fillBrazierIndices(posts);
    fills.forEach((light, index) => {
      const point = flamePoints[fillIndices[index] ?? -1];
      light.visible = Boolean(point);
      if (point) light.position.copy(point).add(new Vector3(0, 0.35, 0));
    });
    const bastionPlacement = armillaryPlacement(rimRadius);
    place(bastion, bastionPlacement);
    place(armillary, bastionPlacement);
    sun.target.position.set(0, 0, 0);
    sun.position.copy(sunDirection).multiplyScalar(SUN_DISTANCE);
    if (shadows) {
      const extent = rimRadius + 4.5;
      sun.shadow.camera.left = -extent;
      sun.shadow.camera.right = extent;
      sun.shadow.camera.top = extent;
      sun.shadow.camera.bottom = -extent;
      sun.shadow.camera.updateProjectionMatrix();
    }
    motes?.setRadius(rimRadius);
  }

  const skyDome = createCelestialSky(shared, motionScale);
  const clouds = createCelestialCloudSea(shared, {
    motionScale,
    detail: options.contentTier === "low" ? "low" : "standard",
  });
  const lampGlows = createLampGlows(lampMounts);
  const pennants = createPennants(pennantMounts);
  const birds = createBirds();
  let motes: ReturnType<typeof createMotes> | null = null;
  motes = createMotes(rimRadius, options.contentTier === "low" ? 24 : 56, random);
  layout();

  ground.add(
    authored,
    floor.object,
    edge,
    clouds.object,
    lampGlows.object,
    pennants.object,
    birds.object,
    motes.object
  );
  root.add(skyDome.object, ground, sky);

  // No fog: distance haze is part of every Celestial surface's shading.
  const fog = new FogExp2(new Color(0.9, 0.72, 0.6), 0);
  const background = new Color(0.2, 0.3, 0.55);
  birds.update(0);
  pennants.update(0);

  return {
    root,
    fog,
    background,
    authoredResourceUrls: CELESTIAL_AUTHORED_RESOURCE_URLS,
    sunDirection,
    get terraceRadius() {
      return rimRadius;
    },
    update(deltaSeconds, _elapsedSeconds, camera) {
      if (disposed) return;
      const step = deltaSeconds * motionScale;
      clock += step;
      flare = Math.max(0, flare - deltaSeconds * 0.7);
      skyDome.update(deltaSeconds, camera);
      clouds.update(deltaSeconds, camera);
      const levels = flames.update(clock, motionScale, flare);
      fills.forEach((light, index) => {
        light.intensity = 14 * (levels[fillIndices[index] ?? -1] ?? 1);
      });
      pennants.update(clock);
      birds.update(clock);
      motes?.update(deltaSeconds, motionScale);
      armillaryMotion.update(deltaSeconds, motionScale, camera);
    },
    pulse() {
      if (disposed) return;
      flare = 1;
      skyDome.pulse();
    },
    setGroundY(next) {
      if (disposed) return;
      groundY = next;
      ground.position.y = groundY + worldYOffset;
      shared.uWorldBase.value = groundY + worldYOffset;
    },
    setStageBounds(radius, growth) {
      if (disposed) return;
      const nextStage = resolveCircularStageRadius(radius, TERRACE_MIN_STAGE_RADIUS, undefined, growth);
      if (nextStage === stageRadius) return;
      stageRadius = nextStage;
      rimRadius = terraceRadius(stageRadius);
      layout();
    },
    setActive(active) {
      root.visible = active;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      skyDome.dispose();
      clouds.dispose();
      floor.dispose();
      flames.dispose();
      lampGlows.dispose();
      pennants.dispose();
      birds.dispose();
      motes?.dispose();
      armillaryMotion.dispose();
      sun.dispose();
      bounce.dispose();
      sky.dispose();
      for (const light of fills) light.dispose();
      // The authored graph and its templates were loaded for this world alone.
      disposeCelestialObjectTree(authored);
      for (const template of templates.values()) disposeCelestialObjectTree(template);
      edge.clear();
      for (const material of [...replaced, ...owned]) material.dispose();
      envMap?.dispose();
      ground.clear();
      root.clear();
    },
  };
}

export async function createLoadedCelestialEnvironmentWorld(
  options: CelestialEnvironmentWorldOptions & LoadCelestialAssetsOptions
): Promise<CelestialEnvironmentWorld> {
  const assets = await loadCelestialEnvironmentAssets(options);
  return createCelestialEnvironmentWorld(options, assets);
}

/** Shared attachment contract used by both the declarative and worker shells. */
export function attachCelestialEnvironmentWorld(
  scene: Scene,
  world: CelestialEnvironmentWorld
): () => void {
  scene.add(world.root);
  return () => {
    scene.remove(world.root);
  };
}
