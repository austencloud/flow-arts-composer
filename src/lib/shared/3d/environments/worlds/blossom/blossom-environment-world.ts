import {
  BufferAttribute,
  BufferGeometry,
  Color,
  FogExp2,
  Group,
  ImageBitmapLoader,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
  type Camera,
  type Material,
  type Mesh,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Reflector } from "three/examples/jsm/objects/Reflector.js";

import {
  createDefaultBlossomConfig,
  type BlossomSceneConfig,
} from "../../domain/models/scene-configs";
import {
  createBlossomRuntimeConfig,
  type BlossomQualityTier,
} from "../../scenes/cherry-blossom/blossom-runtime";
import { getBlossomActiveProductionPhase } from "../../scenes/cherry-blossom/blossom-site";
import { getBlossomStageFootprint } from "../../scenes/cherry-blossom/blossom-stage-operations";
import {
  createBlossomAtmosphere,
  type BlossomAtmosphere,
} from "./blossom-atmosphere";
import { createBlossomGardenLife } from "./blossom-garden-life";
import { getBlossomTerraceRadius } from "./blossom-garden-layout";
import {
  createBlossomLightingRig,
  type BlossomLightingRig,
} from "./blossom-lighting-rig";
import {
  createBlossomLanternUniforms,
  createBlossomStoneMaterial,
  patchBlossomFlowerMaterial,
  patchBlossomGroundMaterial,
} from "./blossom-materials";
import { createBlossomPond } from "./blossom-pond";
import {
  createBlossomStage,
  type BlossomStage,
  type BlossomStageTemplates,
} from "./blossom-stage";

/**
 * The lifted Blossom garden (Jace's design, 2026-12-02).
 *
 * Two models: the cherry trees kept from the old venue (trees only, cut out
 * of blossom_environment.glb by scripts/build-blossom-trees-r2.mjs) and the
 * new garden (ground, pond shore, bridge, rocks, paths, hills, the far
 * pagoda, and the templates for the edge set and hung lanterns, built by
 * scripts/build-blossom-garden-r2.py). Everything else is made here: the
 * terrace and its edge (blossom-stage.ts), the pond, the lantern light, the
 * moving things.
 *
 * Every grounded part is a child of one garden group at (0, groundY,
 * stageZOffset), so setGroundY and the stage's offset move them together.
 */

export const BLOSSOM_TREES_URL = "/models/blossom/blossom_trees_r2.glb";
export const BLOSSOM_GARDEN_URL = "/models/blossom/blossom_garden_r2.glb";
export const BLOSSOM_MOON_TEXTURE_URL = "/textures/moon.png";
export const BLOSSOM_AUTHORED_RESOURCE_URLS = [
  BLOSSOM_TREES_URL,
  BLOSSOM_GARDEN_URL,
  BLOSSOM_MOON_TEXTURE_URL,
] as const;

export interface BlossomEnvironmentAssets {
  treesRoot: Object3D;
  gardenRoot: Object3D;
  moonTexture: Texture;
}

export interface BlossomEnvironmentWorldOptions {
  renderer: WebGLRenderer;
  config?: BlossomSceneConfig;
  groundY: number;
  stageWidth?: number;
  stageDepth?: number;
  stageZOffset?: number;
  /** Radius the cast needs (performer-stage-bounds), 3 for a solo. */
  stageRadius?: number;
  /** Growth earned by performers beyond the first. */
  stageRadiusGrowth?: number;
  showDirectionCues?: boolean;
  qualityTier: BlossomQualityTier;
  reducedMotion?: boolean;
  random?: () => number;
}

export interface LoadBlossomAssetsOptions {
  renderer: WebGLRenderer;
  resolveAssetUrl?: (path: string) => string;
  onProgress?: (fraction: number) => void;
}

export interface BlossomEnvironmentWorld {
  root: Group;
  /** The pond's mirror on the high tier (already inside root). */
  reflector: Reflector | null;
  fog: FogExp2;
  background: Color;
  authoredResourceUrls: readonly string[];
  qualityTier: BlossomQualityTier;
  maxPixelRatio: number;
  terraceRadius(): number;
  update(deltaSeconds: number, camera: Camera): void;
  setGroundY(groundY: number): void;
  setLayout(
    stageWidth: number,
    stageDepth: number,
    stageZOffset: number,
    showDirectionCues: boolean
  ): void;
  setStageRadius(stageRadius: number, stageRadiusGrowth: number): void;
  setActive(active: boolean): void;
  dispose(): void;
}

const TEMPLATE_NAMES = {
  stoneLantern: "BT_StoneLantern",
  stoneLanternGlow: "BT_StoneLanternGlow",
  bench: "BT_Bench",
  steppingStone: "BT_SteppingStone",
  hungLantern: "BT_HungLantern",
  hungLanternGlow: "BT_HungLanternGlow",
} as const;
const ROCK_TEMPLATES = ["BT_Rock0", "BT_Rock1", "BT_Rock2"];

function defaultAssetUrl(path: string): string {
  if (typeof globalThis.location === "undefined") return path;
  return new URL(path, globalThis.location.href).href;
}

function loadGltf(loader: GLTFLoader, url: string): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

function loadBitmapTexture(
  loader: ImageBitmapLoader,
  url: string
): Promise<Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (bitmap) => {
        const texture = new Texture(bitmap);
        texture.flipY = false;
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      reject
    );
  });
}

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function disposeAuthoredTree(root: Object3D): void {
  const disposedTextures = new Set<Texture>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    mesh.geometry?.dispose();
    if (!mesh.material) return;
    for (const material of materialsOf(mesh)) {
      for (const value of Object.values(material)) {
        if (value instanceof Texture && !disposedTextures.has(value)) {
          disposedTextures.add(value);
          value.dispose();
        }
      }
      material.dispose();
    }
  });
  root.clear();
}

/** The trees, the garden and the moon. Nothing else is downloaded. */
export async function loadBlossomEnvironmentAssets(
  options: LoadBlossomAssetsOptions
): Promise<BlossomEnvironmentAssets> {
  const resolveAssetUrl = options.resolveAssetUrl ?? defaultAssetUrl;
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const ktx2Loader = new KTX2Loader()
    .setTranscoderPath(resolveAssetUrl("/basis/"))
    .detectSupport(options.renderer);
  gltfLoader.setKTX2Loader(ktx2Loader);
  const bitmapLoader = new ImageBitmapLoader();
  bitmapLoader.setOptions({ imageOrientation: "flipY" });
  const loadedTextures = new Set<Texture>();
  let completed = 0;
  const finish = <T>(value: T): T => {
    if (value instanceof Texture) loadedTextures.add(value);
    completed += 1;
    options.onProgress?.(completed / BLOSSOM_AUTHORED_RESOURCE_URLS.length);
    return value;
  };

  try {
    const [trees, garden, moonTexture] = await Promise.all([
      loadGltf(gltfLoader, resolveAssetUrl(BLOSSOM_TREES_URL)).then(finish),
      loadGltf(gltfLoader, resolveAssetUrl(BLOSSOM_GARDEN_URL)).then(finish),
      loadBitmapTexture(
        bitmapLoader,
        resolveAssetUrl(BLOSSOM_MOON_TEXTURE_URL)
      ).then(finish),
    ]);
    moonTexture.colorSpace = SRGBColorSpace;
    return { treesRoot: trees.scene, gardenRoot: garden.scene, moonTexture };
  } catch (error) {
    for (const texture of loadedTextures) texture.dispose();
    throw error;
  } finally {
    ktx2Loader.dispose();
  }
}

/** A template's geometry in plain floats with its node transform baked in
 * (the optimiser quantises positions into the node's matrix). */
function bakeTemplate(mesh: Mesh): BufferGeometry {
  mesh.updateWorldMatrix(true, false);
  const source = mesh.geometry;
  const geometry = new BufferGeometry();
  for (const name of ["position", "normal", "color"] as const) {
    const attribute = source.getAttribute(name);
    if (!attribute) continue;
    const size = name === "color" ? 3 : attribute.itemSize;
    const array = new Float32Array(attribute.count * size);
    for (let index = 0; index < attribute.count; index += 1) {
      array[index * size] = attribute.getX(index);
      array[index * size + 1] = attribute.getY(index);
      array[index * size + 2] = attribute.getZ(index);
    }
    geometry.setAttribute(name, new BufferAttribute(array, size));
  }
  if (source.index) geometry.setIndex(Array.from(source.index.array));
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingSphere();
  return geometry;
}

interface GardenParts {
  templates: BlossomStageTemplates;
  hungLantern?: BufferGeometry;
  hungLanternGlow?: BufferGeometry;
  hungFrame?: Material;
}

/** Pull the templates out of the garden and give its surfaces the
 * garden's runtime materials. */
function prepareGarden(
  gardenRoot: Object3D,
  lanterns: ReturnType<typeof createBlossomLanternUniforms>,
  shadows: boolean,
  ownedMaterials: Set<Material>
): GardenParts {
  gardenRoot.updateMatrixWorld(true);
  const found = new Map<string, Mesh>();
  gardenRoot.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh && object.name.startsWith("BT_")) found.set(object.name, mesh);
  });
  const bake = (name: string) => {
    const mesh = found.get(name);
    return mesh ? bakeTemplate(mesh) : undefined;
  };
  const parts: GardenParts = {
    templates: {
      stoneLantern: bake(TEMPLATE_NAMES.stoneLantern),
      stoneLanternGlow: bake(TEMPLATE_NAMES.stoneLanternGlow),
      bench: bake(TEMPLATE_NAMES.bench),
      steppingStone: bake(TEMPLATE_NAMES.steppingStone),
      rocks: ROCK_TEMPLATES.map(bake).filter(
        (geometry): geometry is BufferGeometry => Boolean(geometry)
      ),
    },
    hungLantern: bake(TEMPLATE_NAMES.hungLantern),
    hungLanternGlow: bake(TEMPLATE_NAMES.hungLanternGlow),
  };
  for (const mesh of found.values()) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }

  const stone = createBlossomStoneMaterial(lanterns, "BL_GardenStone", "#6a6a66");
  const mossStone = createBlossomStoneMaterial(lanterns, "BL_GardenMossStone", "#5f6656");
  ownedMaterials.add(stone);
  ownedMaterials.add(mossStone);
  gardenRoot.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as MeshStandardMaterial;
    switch (material.name) {
      case "BG_GardenGround":
        patchBlossomGroundMaterial(material, lanterns);
        mesh.receiveShadow = shadows;
        break;
      case "BG_Stone":
        material.dispose();
        mesh.material = stone;
        mesh.receiveShadow = shadows;
        break;
      case "BG_MossStone":
        material.dispose();
        mesh.material = mossStone;
        mesh.receiveShadow = shadows;
        break;
      case "BG_Timber":
        parts.hungFrame ??= material;
        material.vertexColors = true;
        material.roughness = 0.7;
        break;
      default:
        if (material.isMeshStandardMaterial) material.vertexColors = true;
    }
  });
  return parts;
}

function prepareTrees(
  treesRoot: Object3D,
  lanterns: ReturnType<typeof createBlossomLanternUniforms>
): void {
  const patched = new Set<Material>();
  treesRoot.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    for (const material of materialsOf(mesh)) {
      if (patched.has(material) || !(material instanceof MeshStandardMaterial)) continue;
      patched.add(material);
      if (material.name === "Sakura flower clusters") {
        patchBlossomFlowerMaterial(material, lanterns);
      } else if (material.name === "Ancient cherry bark") {
        material.color.set("#7d665f");
        if (material.map) {
          material.bumpMap = material.map;
          material.bumpScale = 0.06;
        }
        material.needsUpdate = true;
      }
    }
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
}

/** Build the garden from already-loaded assets. */
export function createBlossomEnvironmentWorld(
  options: BlossomEnvironmentWorldOptions,
  assets: BlossomEnvironmentAssets
): BlossomEnvironmentWorld {
  const config = options.config ?? createDefaultBlossomConfig();
  const footprint = getBlossomStageFootprint();
  const stageWidth = Math.max(options.stageWidth ?? 0, footprint.width);
  const stageDepth = Math.max(options.stageDepth ?? 0, footprint.depth);
  const reducedMotion = options.reducedMotion ?? false;
  const motionScale = reducedMotion ? 0 : 1;
  const runtime = createBlossomRuntimeConfig({
    tier: options.qualityTier,
    prefersReducedMotion: reducedMotion,
    stageWidth,
    stageDepth,
    stageZOffset: options.stageZOffset ?? 0,
    groundY: options.groundY,
    particleCounts: {
      petals: config.petals.count,
      distantPetals: config.distantPetals?.count ?? 0,
      fireflies: config.fireflies?.count ?? 0,
    },
    lightIntensities: {
      hemisphere: config.hemisphereLight.intensity,
      key: config.moonLight?.enabled ? config.moonLight.intensity : 0,
    },
  });
  const shadows = runtime.effects.shadows;
  const decorative = getBlossomActiveProductionPhase() >= 5;

  const root = new Group();
  root.name = "blossom-environment-world";
  const garden = new Group();
  garden.name = "blossom-garden";
  garden.position.set(0, options.groundY, options.stageZOffset ?? 0);
  root.add(garden);

  const atmosphere: BlossomAtmosphere = createBlossomAtmosphere({
    config,
    runtime,
    moonTexture: assets.moonTexture,
    motionScale,
    random: options.random,
  });
  root.add(atmosphere.object);
  const lanterns = createBlossomLanternUniforms(atmosphere.moonDirection);
  // One vector owns the moon: the sky's, shared by the shaders.
  lanterns.uMoonDirection.value = atmosphere.moonDirection;

  const ownedMaterials = new Set<Material>();
  const trees = new Group();
  trees.name = "blossom-trees";
  // The trees were authored in the old plan axes.
  trees.rotation.y = Math.PI;
  prepareTrees(assets.treesRoot, lanterns);
  trees.add(assets.treesRoot);
  const parts = prepareGarden(assets.gardenRoot, lanterns, shadows, ownedMaterials);
  assets.gardenRoot.name ||= "blossom-garden-model";
  garden.add(trees, assets.gardenRoot);

  let stageRadius = options.stageRadius ?? 3;
  let stageGrowth = options.stageRadiusGrowth ?? 0;
  const stage: BlossomStage = createBlossomStage({
    radius: getBlossomTerraceRadius(stageRadius, stageGrowth),
    groundY: 0,
    showDirectionCues: options.showDirectionCues ?? true,
    lanterns,
    templates: parts.templates,
    shadows,
    petalDensity: runtime.tier === "low" ? 0.5 : 1,
  });
  const pond = createBlossomPond({
    reflective: runtime.effects.reflectiveWater,
    lanterns,
    textureWidth: 1024,
  });
  const lighting: BlossomLightingRig = createBlossomLightingRig({
    config,
    runtime,
    lanterns,
  });
  const life = createBlossomGardenLife({
    config,
    lanterns,
    pond,
    hungLantern: parts.hungLantern,
    hungLanternGlow: parts.hungLanternGlow,
    frameMaterial: parts.hungFrame,
    fallingPetals: decorative ? runtime.particles.petals : 0,
    fireflies: decorative ? Math.round(runtime.particles.fireflies * 0.4) : 0,
    mist: runtime.tier !== "low",
    motionScale,
    random: options.random,
  });
  garden.add(stage.object, pond.object, lighting.object, life.object);

  let stoneFires = stage.lanternFires();
  let pathFires = stage.pathLanternFires();
  lighting.sync(stoneFires, life.hungLanternCentres(), pathFires);

  const fog = new FogExp2(config.fog.color, config.fog.density);
  pond.setFog(fog);
  const background = new Color(config.sky.topColor);
  const extraGeometries = [parts.hungLantern, parts.hungLanternGlow].filter(
    (geometry): geometry is BufferGeometry => Boolean(geometry)
  );
  const templateGeometries = [
    parts.templates.stoneLantern,
    parts.templates.stoneLanternGlow,
    parts.templates.bench,
    parts.templates.steppingStone,
    ...parts.templates.rocks,
  ].filter((geometry): geometry is BufferGeometry => Boolean(geometry));
  const originScratch = new Vector3();
  let disposed = false;

  function syncOrigin(): void {
    garden.updateWorldMatrix(true, false);
    lanterns.uOrigin.value.copy(garden.getWorldPosition(originScratch));
  }
  syncOrigin();

  function setStageRadius(nextRadius: number, nextGrowth: number): void {
    stageRadius = nextRadius;
    stageGrowth = nextGrowth;
    stage.setRadius(getBlossomTerraceRadius(stageRadius, stageGrowth));
    stoneFires = stage.lanternFires();
    pathFires = stage.pathLanternFires();
    lighting.sync(stoneFires, life.hungLanternCentres(), pathFires);
  }

  return {
    root,
    reflector: pond.reflective ? (pond.object as Reflector) : null,
    fog,
    background,
    authoredResourceUrls: BLOSSOM_AUTHORED_RESOURCE_URLS,
    qualityTier: options.qualityTier,
    maxPixelRatio: runtime.maxPixelRatio,
    terraceRadius: () => stage.radius(),
    update(deltaSeconds, camera) {
      if (disposed) return;
      syncOrigin();
      atmosphere.update(deltaSeconds, camera);
      life.update(deltaSeconds);
      pond.update(deltaSeconds, motionScale);
      lanterns.uTime.value += deltaSeconds * motionScale;
      if (motionScale > 0) lighting.sync(stoneFires, life.hungLanternCentres(), pathFires);
    },
    setGroundY(groundY) {
      garden.position.y = groundY;
      syncOrigin();
    },
    setLayout(_width, _depth, stageZOffset, showDirectionCues) {
      garden.position.z = stageZOffset;
      stage.setDirectionCues(showDirectionCues);
      syncOrigin();
    },
    setStageRadius,
    setActive(active) {
      root.visible = active;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      atmosphere.dispose();
      stage.dispose();
      pond.dispose();
      life.dispose();
      lighting.dispose();
      disposeAuthoredTree(assets.treesRoot);
      disposeAuthoredTree(assets.gardenRoot);
      for (const geometry of [...templateGeometries, ...extraGeometries]) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      assets.moonTexture.dispose();
      root.clear();
    },
  };
}

export async function createLoadedBlossomEnvironmentWorld(
  options: BlossomEnvironmentWorldOptions & LoadBlossomAssetsOptions
): Promise<BlossomEnvironmentWorld> {
  const assets = await loadBlossomEnvironmentAssets(options);
  return createBlossomEnvironmentWorld(options, assets);
}

/** The pond's mirror lives inside root, so only root joins the scene. */
export function attachBlossomEnvironmentWorld(
  scene: Scene,
  world: BlossomEnvironmentWorld
): () => void {
  scene.add(world.root);
  return () => {
    scene.remove(world.root);
  };
}
