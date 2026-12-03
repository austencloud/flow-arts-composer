import { type Object3D, type WebGLRenderer } from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * The basalt-shelf flank (scripts/build-ember-basalt-shelf.py). Geometry only:
 * no textures, every surface is shaded at runtime. The ten earlier rounds'
 * models stay on disk under static/models/ember/ and are no longer loaded.
 */
export const EMBER_BASALT_SHELF_URL =
  "/models/ember/ember-basalt-shelf.glb" as const;

export const EMBER_AUTHORED_RESOURCE_URLS = [EMBER_BASALT_SHELF_URL] as const;

export interface EmberEnvironmentAssets {
  /** The authored flank, river gorge, summit and far ridges. */
  flank: Object3D;
}

export interface LoadEmberEnvironmentAssetsOptions {
  renderer: WebGLRenderer;
  resolveAssetUrl?: (path: string) => string;
  onProgress?: (fraction: number) => void;
}

function defaultAssetUrl(path: string): string {
  if (typeof globalThis.location === "undefined") return path;
  return new URL(path, globalThis.location.href).href;
}

/** Load the one GLB the Ember world shows. */
export async function loadEmberEnvironmentAssets(
  options: LoadEmberEnvironmentAssetsOptions
): Promise<EmberEnvironmentAssets> {
  const resolveAssetUrl = options.resolveAssetUrl ?? defaultAssetUrl;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    loader.load(
      resolveAssetUrl(EMBER_BASALT_SHELF_URL),
      resolve,
      (event) => {
        if (event.lengthComputable && event.total > 0) {
          options.onProgress?.(Math.min(0.99, event.loaded / event.total));
        }
      },
      reject
    );
  });
  options.onProgress?.(1);
  return { flank: gltf.scene };
}
