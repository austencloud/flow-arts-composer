/**
 * Load one candidate through the package's own skeleton mapper and report what
 * the production rig would make of it. The load goes through the shared GLTF
 * cache, so the stage that renders the same URL afterwards reuses the parse.
 */
import { AvatarSkeletonBuilder } from "@austencloud/scene-3d";

import type { HuntCandidate } from "./avatar-hunt-data";

export const BODY_BONE_TOTAL = 22;

export interface CandidateProbe {
  status: "loading" | "ready" | "error";
  /** The URL that actually loaded, which differs from the request on fallback. */
  url: string;
  loadMs: number | null;
  bodyBones: number;
  fingerChains: boolean;
  skinnedMeshes: number;
  fileBytes: number | null;
  error: string | null;
}

export const EMPTY_PROBE: CandidateProbe = {
  status: "loading",
  url: "",
  loadMs: null,
  bodyBones: 0,
  fingerChains: false,
  skinnedMeshes: 0,
  fileBytes: null,
  error: null,
};

function transferredBytes(url: string): number | null {
  const absolute = new URL(url, window.location.href).href;
  const entry = performance
    .getEntriesByName(absolute)
    .filter((e): e is PerformanceResourceTiming => "encodedBodySize" in e)
    .pop();
  return entry && entry.encodedBodySize > 0 ? entry.encodedBodySize : null;
}

async function probeUrl(url: string): Promise<CandidateProbe> {
  const builder = new AvatarSkeletonBuilder();
  const startedAt = performance.now();
  try {
    await builder.loadModel(url);
    const state = builder.getState();
    return {
      status: "ready",
      url,
      loadMs: performance.now() - startedAt,
      bodyBones: state.bones.size,
      fingerChains: state.fingerChains !== null,
      skinnedMeshes: state.meshes.length,
      fileBytes: transferredBytes(url),
      error: null,
    };
  } finally {
    builder.dispose();
  }
}

export async function probeCandidate(
  candidate: HuntCandidate
): Promise<CandidateProbe> {
  const urls = [candidate.modelUrl, candidate.fallbackUrl].filter(
    (url): url is string => url !== null
  );
  let failure = "No model URL.";
  for (const url of urls) {
    try {
      return await probeUrl(url);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    ...EMPTY_PROBE,
    status: "error",
    url: urls[0] ?? "",
    error: failure,
  };
}
