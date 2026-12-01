import {
  DefaultLoadingManager,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import {
  AUTUMN_CLEARING_URL,
  type AutumnBootAsset,
  type AutumnBootStatus,
} from "../../scenes/autumn/runtime/autumn-boot-state";
import { createAutumnEnvironmentTransport } from "../../scenes/autumn/runtime/autumn-environment-transport";
import {
  startAutumnEnvironmentRequest,
  type AutumnEnvironmentFailure,
} from "../../scenes/autumn/runtime/autumn-environment-request";
import { disposeSceneGraph } from "../../utils/dispose-scene";

export const AUTUMN_ENVIRONMENT_URL = AUTUMN_CLEARING_URL;

/**
 * Everything the clearing loads: one Blender-built GLB. The sky, floor boards,
 * leaf glow and bark are drawn by shaders, so nothing else is fetched.
 */
export interface AutumnEnvironmentAssets {
  environment: Object3D;
}

export function disposeAutumnEnvironmentAssets(
  assets: AutumnEnvironmentAssets
): void {
  disposeSceneGraph(assets.environment);
}

export interface LoadAutumnEnvironmentAssetsOptions {
  renderer: WebGLRenderer;
  retryRequest?: number;
  signal?: AbortSignal;
  resolveAssetUrl?: (path: string) => string;
  onEnvironmentProgress?: (fraction: number) => void;
  onAssetStatus?: (
    asset: Exclude<AutumnBootAsset, "pondNormals">,
    status: AutumnBootStatus
  ) => void;
}

export class AutumnEnvironmentLoadError extends Error {
  readonly failure: AutumnEnvironmentFailure;

  constructor(failure: AutumnEnvironmentFailure) {
    super(failure.message);
    this.name = "AutumnEnvironmentLoadError";
    this.failure = failure;
  }
}

function defaultAssetUrl(path: string): string {
  if (typeof globalThis.location === "undefined") return path;
  return new URL(path, globalThis.location.href).href;
}

function loadRequestedEnvironment(options: {
  retryRequest: number;
  signal?: AbortSignal;
  load: ReturnType<typeof createAutumnEnvironmentTransport>;
  resolveAssetUrl(path: string): string;
  onProgress?: (fraction: number) => void;
}): Promise<Object3D> {
  return new Promise((resolve, reject) => {
    let completed = false;
    const externalSignal = options.signal;
    const cancel = startAutumnEnvironmentRequest({
      retryRequest: options.retryRequest,
      load: (url, onProgress, signal) =>
        options.load(
          options.resolveAssetUrl(url),
          (progress) => {
            onProgress(progress);
            if (progress.total && progress.total > 0) {
              options.onProgress?.(
                Math.min(0.99, progress.loaded / progress.total)
              );
            }
          },
          signal
        ),
      onReady: (loaded) => {
        completed = true;
        externalSignal?.removeEventListener("abort", abort);
        options.onProgress?.(1);
        resolve(loaded.scene);
      },
      onDiscard: (loaded) => disposeSceneGraph(loaded.scene),
      onFailure: (failure) => {
        completed = true;
        externalSignal?.removeEventListener("abort", abort);
        reject(new AutumnEnvironmentLoadError(failure));
      },
    });

    function abort(): void {
      if (completed) return;
      completed = true;
      cancel();
      reject(
        externalSignal?.reason ?? new DOMException("Aborted", "AbortError")
      );
    }

    if (externalSignal?.aborted) abort();
    else externalSignal?.addEventListener("abort", abort, { once: true });
  });
}

/**
 * Loads the Blender-built Autumn clearing for either renderer. The GLB keeps
 * Autumn's dedicated abortable request while sharing the Meshopt and KTX2
 * decoder setup across both adapters.
 */
export async function loadAutumnEnvironmentAssets(
  options: LoadAutumnEnvironmentAssetsOptions
): Promise<AutumnEnvironmentAssets> {
  const resolveAssetUrl = options.resolveAssetUrl ?? defaultAssetUrl;
  const retryRequest = options.retryRequest ?? 0;
  const ktx2 = new KTX2Loader(DefaultLoadingManager)
    .setTranscoderPath(resolveAssetUrl("/basis/"))
    .detectSupport(options.renderer);
  const loadAutumnEnvironment = createAutumnEnvironmentTransport((loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.setKTX2Loader(ktx2);
  });

  options.onAssetStatus?.("environment", "pending");
  try {
    const environment = await loadRequestedEnvironment({
      retryRequest,
      signal: options.signal,
      load: loadAutumnEnvironment,
      resolveAssetUrl,
      onProgress: options.onEnvironmentProgress,
    });
    options.onAssetStatus?.("environment", "ready");
    return { environment };
  } catch (error) {
    options.onAssetStatus?.("environment", "failed");
    throw error;
  } finally {
    ktx2.dispose();
  }
}
