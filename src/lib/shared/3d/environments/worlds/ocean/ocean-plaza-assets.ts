import { type Object3D, type WebGLRenderer } from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * The Ocean's models.
 *
 * - ocean-plaza.glb (scripts/build-ocean-plaza.py): the sand shelf and its
 *   drop-off, the boat and the ray. No textures.
 * - ocean-reef-rim.glb (scripts/build-ocean-reef.py, split at pack time):
 *   the sand's Poly Haven texture and the plaza's broken stone. Loaded with
 *   the plaza: the curtain waits for these two alone (about 1 MB).
 * - ocean-reef-near.glb: the coral clusters and low patches placed round the
 *   rim. Loaded after the scene shows; it fades in.
 * - ocean-reef-far.glb: the fixed reef beyond 17 m. Loaded after the near
 *   set; it fades in through the water.
 *
 * Geometry is meshopt, textures WebP: the loader needs no transcoder.
 */
export const OCEAN_PLAZA_URL = "/models/ocean/ocean-plaza.glb" as const;
export const OCEAN_REEF_RIM_URL = "/models/ocean/ocean-reef-rim.glb" as const;
export const OCEAN_REEF_NEAR_URL = "/models/ocean/ocean-reef-near.glb" as const;
export const OCEAN_REEF_FAR_URL = "/models/ocean/ocean-reef-far.glb" as const;

export interface OceanPlazaAssets {
  authoredScene: Object3D;
  /** The rim set's templates and the sand; absent in tests that build without it. */
  reefRim?: Object3D | null;
}

const assetsByRenderer = new WeakMap<WebGLRenderer, Promise<OceanPlazaAssets>>();
const nearByRenderer = new WeakMap<WebGLRenderer, Promise<Object3D>>();
const nearArrived = new WeakSet<WebGLRenderer>();
const farByRenderer = new WeakMap<WebGLRenderer, Promise<Object3D>>();
const farArrived = new WeakSet<WebGLRenderer>();

function absoluteAssetUrl(path: string): string {
  return new URL(path, globalThis.location.href).href;
}

function loadGlb(url: string, onProgress?: (fraction: number) => void): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise<GLTF>((resolve, reject) => {
    loader.load(
      absoluteAssetUrl(url),
      resolve,
      (event) => {
        if (event.total > 0) onProgress?.(event.loaded / event.total);
      },
      reject
    );
  });
}

function loadUncached(onProgress?: (fraction: number) => void): Promise<OceanPlazaAssets> {
  // The plaza and the rim set are about the same size.
  const parts = { plaza: 0, reef: 0 };
  const report = () => onProgress?.(Math.min(0.95, parts.plaza * 0.55 + parts.reef * 0.45));
  return Promise.all([
    loadGlb(OCEAN_PLAZA_URL, (fraction) => {
      parts.plaza = fraction;
      report();
    }),
    loadGlb(OCEAN_REEF_RIM_URL, (fraction) => {
      parts.reef = fraction;
      report();
    }),
  ]).then(([plaza, reef]) => {
    onProgress?.(1);
    return { authoredScene: plaza.scene, reefRim: reef.scene };
  });
}

/**
 * Loads the plaza and the near reef once per renderer, so a return trip
 * reattaches the same GPU-backed graph instead of paying a second parse.
 */
export function loadOceanPlazaAssets(
  renderer: WebGLRenderer,
  onProgress?: (fraction: number) => void
): Promise<OceanPlazaAssets> {
  const existing = assetsByRenderer.get(renderer);
  if (existing) {
    onProgress?.(1);
    return existing;
  }
  const pending = loadUncached(onProgress);
  assetsByRenderer.set(renderer, pending);
  void pending.catch(() => {
    if (assetsByRenderer.get(renderer) === pending) assetsByRenderer.delete(renderer);
  });
  return pending;
}

/** The rest of the near reef, once per renderer: it arrives after the reveal. */
export function loadOceanReefNear(renderer: WebGLRenderer): Promise<Object3D> {
  const existing = nearByRenderer.get(renderer);
  if (existing) return existing;
  const pending = loadGlb(OCEAN_REEF_NEAR_URL).then((gltf) => {
    nearArrived.add(renderer);
    return gltf.scene;
  });
  nearByRenderer.set(renderer, pending);
  void pending.catch(() => {
    if (nearByRenderer.get(renderer) === pending) nearByRenderer.delete(renderer);
  });
  return pending;
}

/** True once the near reef for this renderer has arrived (no fade on a return trip). */
export function oceanReefNearArrived(renderer: WebGLRenderer): boolean {
  return nearArrived.has(renderer);
}

/** The fixed far reef, once per renderer. */
export function loadOceanReefFar(renderer: WebGLRenderer): Promise<Object3D> {
  const existing = farByRenderer.get(renderer);
  if (existing) return existing;
  const pending = loadGlb(OCEAN_REEF_FAR_URL).then((gltf) => {
    farArrived.add(renderer);
    return gltf.scene;
  });
  farByRenderer.set(renderer, pending);
  void pending.catch(() => {
    if (farByRenderer.get(renderer) === pending) farByRenderer.delete(renderer);
  });
  return pending;
}

/** True once the far reef for this renderer has arrived (no fade on a return trip). */
export function oceanReefFarArrived(renderer: WebGLRenderer): boolean {
  return farArrived.has(renderer);
}
