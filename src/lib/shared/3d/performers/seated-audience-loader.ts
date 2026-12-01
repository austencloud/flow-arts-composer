/**
 * Everything the seated audience needs, loaded before it is shown: each
 * character model, the sitting clip, and that clip remapped onto every model.
 * After `preloadAll`, `prepareFigure` only clones a cached model, so the
 * audience appears with no parsing or remapping during playback.
 *
 * This takes over from the scene package's seated-audience loader, which read
 * the raw Mixamo FBX. The clip now comes from the converted glTF file and is
 * remapped by sitting-clip.ts, the same remap the village's sitters and the
 * Flow Fest jam's crowd use.
 */

import type { AnimationClip, Object3D, SkinnedMesh } from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { loadSittingClip, sittingClipFor } from "./sitting-clip";

export interface PreparedSeatedFigure {
  scene: Object3D;
  clip: AnimationClip | null;
}

/** Keep a load until it fails, so a dropped connection can be retried. */
function cacheLoad<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>
): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const pending = load();
  cache.set(key, pending);
  void pending.catch(() => {
    if (cache.get(key) === pending) cache.delete(key);
  });
  return pending;
}

function hasSkin(root: Object3D): boolean {
  let found = false;
  root.traverse((child) => {
    if ((child as SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

export class SeatedAudienceLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly models = new Map<string, Promise<GLTF>>();
  private readonly clips = new Map<string, Promise<AnimationClip | null>>();

  /** Load every model and clip and remap each pair, ahead of the first seat. */
  async preloadAll(
    modelUrls: readonly string[],
    animationUrls: readonly string[]
  ): Promise<void> {
    await Promise.all([
      ...modelUrls.map((url) => this.model(url)),
      ...animationUrls.map((url) => loadSittingClip(url)),
    ]);
    await Promise.all(
      modelUrls.flatMap((model) =>
        animationUrls.map((animation) => this.clip(model, animation))
      )
    );
  }

  /** A fresh clone of the model for one seat, with its remapped clip. */
  async prepareFigure(
    modelUrl: string,
    animationUrl: string
  ): Promise<PreparedSeatedFigure> {
    const [model, clip] = await Promise.all([
      this.model(modelUrl),
      this.clip(modelUrl, animationUrl),
    ]);
    const scene = cloneSkinned(model.scene);
    scene.traverse((child) => {
      // The bind pose's bounds would cull a sitting body wrongly.
      if ((child as SkinnedMesh).isMesh) child.frustumCulled = false;
    });
    return { scene, clip };
  }

  private model(url: string): Promise<GLTF> {
    return cacheLoad(this.models, url, async () => {
      const gltf = await this.gltfLoader.loadAsync(url);
      if (!hasSkin(gltf.scene)) {
        throw new Error(`[SeatedAudienceLoader] No SkinnedMesh in ${url}`);
      }
      return gltf;
    });
  }

  private clip(
    modelUrl: string,
    animationUrl: string
  ): Promise<AnimationClip | null> {
    return cacheLoad(this.clips, `${modelUrl}|${animationUrl}`, async () => {
      const [model, sitting] = await Promise.all([
        this.model(modelUrl),
        loadSittingClip(animationUrl),
      ]);
      const clip = sittingClipFor(model.scene, sitting);
      return clip.tracks.length > 0 ? clip : null;
    });
  }
}

export const seatedAudienceLoader = new SeatedAudienceLoader();
