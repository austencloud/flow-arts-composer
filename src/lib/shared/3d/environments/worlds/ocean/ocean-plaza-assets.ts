import { type Object3D, type WebGLRenderer } from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * The sunken plaza's one authored model (scripts/build-ocean-plaza.py,
 * optimised by scripts/optimize-ocean-plaza-glb.mjs): the sand shelf, the
 * reef, the arch, and the templates placed round the rim. It has no textures,
 * so no KTX2 transcoder is needed.
 */
export const OCEAN_PLAZA_URL = "/models/ocean/ocean-plaza.glb" as const;

export interface OceanPlazaAssets {
  authoredScene: Object3D;
}

const assetsByRenderer = new WeakMap<WebGLRenderer, Promise<OceanPlazaAssets>>();

function absoluteAssetUrl(path: string): string {
  return new URL(path, globalThis.location.href).href;
}

function loadUncached(onProgress?: (fraction: number) => void): Promise<OceanPlazaAssets> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise<GLTF>((resolve, reject) => {
    loader.load(
      absoluteAssetUrl(OCEAN_PLAZA_URL),
      resolve,
      (event) => {
        if (event.total > 0) onProgress?.(Math.min(0.95, event.loaded / event.total));
      },
      reject
    );
  }).then((gltf) => {
    onProgress?.(1);
    return { authoredScene: gltf.scene };
  });
}

/**
 * Loads the plaza once per renderer, so a return trip reattaches the same
 * GPU-backed graph instead of paying a second parse.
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
