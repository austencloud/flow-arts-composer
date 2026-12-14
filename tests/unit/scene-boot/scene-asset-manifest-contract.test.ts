/**
 * Static contract test for the scene prefetch manifest.
 *
 * The manifest tells the prefetcher which models a 3D environment downloads, so
 * they can be warmed into the HTTP cache before anyone opens 3D. Nothing at
 * runtime checks it: a scene that gains a model simply loads it cold, and a
 * manifest entry for a model no longer used silently wastes a viewer's
 * bandwidth. Both directions are checked here instead.
 *
 * Two neighbours of the scene sources are deliberately outside the manifest,
 * and both exclusions are asserted to still exist so a rename cannot quietly
 * widen the scan:
 *
 * - `*-composer-plugin.ts` — model catalogs for the Scene Lab and Themes Lab
 *   authoring surfaces, never mounted by the viewer.
 * - `scenes/winter/graybox/` — a review model reachable only from a test route.
 *
 * The scan is a literal search, which is exactly how the ocean's flora scene —
 * the biggest thing the ocean curtain waits on — escaped the first version of
 * this manifest: FloraInstances names it as a bare filename in a variant record
 * and builds a dev or R2 URL around it, so no `/models/…glb` literal exists to
 * find. It is asserted separately, through `sceneAssetUrls`, below.
 *
 * Registered scenes name their scenery GLB in `static/models/<scene>/scene.json`
 * rather than in a scene source, so those manifests are scanned as sources too.
 *
 * If this test fails, fix the manifest — do not loosen the assertions.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BackgroundType } from "@austencloud/backgrounds";

import {
  SCENE_ASSET_MANIFEST,
  sceneAssetUrls,
} from "#lib/shared/3d/scene-boot/scene-asset-manifest.js";
import { OCEAN_FLORA_FILES } from "#lib/shared/3d/environments/scenes/ocean/authored/ocean-flora-url.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
const SCENES_DIR = path.join(repoRoot, "src/lib/shared/3d/environments/scenes");
const WORLDS_DIR = path.join(repoRoot, "src/lib/shared/3d/environments/worlds");
const MODELS_DIR = path.join(repoRoot, "static/models");

/**
 * Which environment owns each scene folder, and each root-level `*Scene.svelte`
 * once its suffix is dropped. Folder names and background names diverge where
 * the visual theme was named before the enum was.
 */
const SCENE_OWNERS: Record<string, BackgroundType> = {
  autumn: BackgroundType.AUTUMN,
  blossom: BackgroundType.BLOSSOM,
  "cherry-blossom": BackgroundType.BLOSSOM,
  celestial: BackgroundType.CELESTIAL,
  cosmic: BackgroundType.COSMIC,
  ember: BackgroundType.EMBER,
  "first-fire": BackgroundType.EMBER,
  forest: BackgroundType.FOREST,
  ocean: BackgroundType.OCEAN,
  rainbow: BackgroundType.PRIDE,
  "pure-black": BackgroundType.VOID,
  void: BackgroundType.VOID,
  winter: BackgroundType.WINTER,
};

// The query string is part of the URL: the HTTP cache keys on it, so a warmed
// `x.glb` does nothing for a scene that loads `x.glb?v=2`.
const MODEL_URL = /\/models\/[A-Za-z0-9_./-]+\.glb(?:\?[A-Za-z0-9_=&.-]+)?/g;

function isExcluded(relativePath: string): boolean {
  const normalized = relativePath.split(path.sep).join("/");
  return (
    normalized.endsWith("-composer-plugin.ts") ||
    normalized.startsWith("winter/graybox/") ||
    [
      "celestial/cloudbreak-assets.ts",
      "celestial/CelestialSanctuaries.svelte",
      "celestial/OliveCloudbreakSlice.svelte",
      // Mounted by nothing (2026-11-14); its 5 MB model was warmed for every
      // cosmic visitor and never used.
      "cosmic/CosmicStage.svelte",
      // Mounted only by ForestConfigurableScene (widened hub layouts and
      // edited configs). The viewer's forest is the 2026-12-02 clearing,
      // which no longer shows these 21 MB of models, so they are not warmed.
      "forest/ForestCampsite.svelte",
      "forest/ForestNearFrameLayer.svelte",
      "forest/ForestStage.svelte",
    ].includes(normalized)
  );
}

function sourceFiles(dir: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...sourceFiles(path.join(dir, entry.name), relative));
    } else if (/\.(svelte|ts)$/.test(entry.name) && !isExcluded(relative)) {
      found.push(relative);
    }
  }
  return found;
}

function ownerOf(relativePath: string): BackgroundType | null {
  const [head] = relativePath.split("/");
  if (head.endsWith(".svelte")) {
    const name = head.replace(/Scene\.svelte$/, "").toLowerCase();
    return SCENE_OWNERS[name] ?? null;
  }
  return SCENE_OWNERS[head] ?? null;
}

/** Every model URL a viewer-mounted scene source names, grouped by environment. */
function collectFromSources(): Map<BackgroundType, Map<string, string>> {
  const byOwner = new Map<BackgroundType, Map<string, string>>();
  for (const [label, sourceRoot] of [
    ["scenes", SCENES_DIR],
    ["worlds", WORLDS_DIR],
  ] as const) {
    for (const relative of sourceFiles(sourceRoot)) {
      const text = readFileSync(path.join(sourceRoot, relative), "utf8");
      const urls = text.match(MODEL_URL);
      if (!urls) continue;
      const owner = ownerOf(relative);
      expect(
        owner,
        `${label}/${relative} names a model but no environment owns it — add its folder to SCENE_OWNERS`
      ).not.toBeNull();
      const bucket = byOwner.get(owner!) ?? new Map<string, string>();
      for (const url of urls) {
        // `?retry=N` is a cache-buster added only after a failed first load,
        // so the URL the warm-up must match is the one without it.
        bucket.set(url.replace(/\?retry=\d*$/, ""), `${label}/${relative}`);
      }
      byOwner.set(owner!, bucket);
    }
  }
  // A scene.json whose id is a background value serves that background.
  const backgrounds = new Set<string>(Object.values(BackgroundType));
  for (const folder of readdirSync(MODELS_DIR)) {
    const manifestPath = path.join(MODELS_DIR, folder, "scene.json");
    let text: string;
    try {
      text = readFileSync(manifestPath, "utf8");
    } catch {
      continue;
    }
    const { id, glbUrl } = JSON.parse(text) as { id: string; glbUrl: string };
    if (!backgrounds.has(id)) continue;
    const owner = id as BackgroundType;
    const bucket = byOwner.get(owner) ?? new Map<string, string>();
    bucket.set(glbUrl, `static/models/${folder}/scene.json`);
    byOwner.set(owner, bucket);
  }
  return byOwner;
}

describe("scene asset manifest", () => {
  const fromSources = collectFromSources();

  it("lists every model the scene sources load", () => {
    const missing: string[] = [];
    for (const [owner, urls] of fromSources) {
      const listed = new Set(SCENE_ASSET_MANIFEST[owner] ?? []);
      for (const [url, file] of urls) {
        if (!listed.has(url)) missing.push(`${owner}: ${url} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("lists nothing the scene sources no longer load", () => {
    const stale: string[] = [];
    for (const [owner, urls] of Object.entries(SCENE_ASSET_MANIFEST)) {
      const found = fromSources.get(owner as BackgroundType);
      for (const url of urls) {
        if (!found?.has(url)) stale.push(`${owner}: ${url}`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("covers every background, so a new environment cannot be forgotten", () => {
    for (const background of Object.values(BackgroundType)) {
      expect(SCENE_ASSET_MANIFEST[background]).toBeDefined();
    }
  });

  it("warms the sunken plaza and its reef, and no longer the flora scene", () => {
    // The plaza carries the seabed, the boat and the ray; the rim set the
    // sand and the plaza's broken stone (the curtain waits for these two);
    // the near reef's corals and the far reef, warmed after them, fade in
    // after the reveal. The 24.7 MB flora scene and the old seabed are no
    // longer shown, so warming them would only cost the visitor bytes.
    const urls = sceneAssetUrls(BackgroundType.OCEAN);
    expect(urls).toEqual([
      "/models/ocean/ocean-plaza.glb",
      "/models/ocean/ocean-reef-rim.glb",
      "/models/ocean/ocean-reef-near.glb",
      "/models/ocean/ocean-reef-far.glb",
    ]);
    expect(urls.some((url) => url.endsWith(`/${OCEAN_FLORA_FILES.authored}`))).toBe(
      false
    );
  });

  it("warms the one Autumn clearing GLB, which carries all it needs", () => {
    // The 2026-11-25 clearing draws its sky, floor, bark and leaf glow in
    // shaders and builds the pond's ripples at runtime, so no texture is
    // fetched beside the model.
    expect(sceneAssetUrls(BackgroundType.AUTUMN)).toEqual([
      "/models/autumn/autumn-clearing.glb",
    ]);
  });

  it("keeps the flora scene off the dev-only comparison build", () => {
    const urls = sceneAssetUrls(BackgroundType.OCEAN);
    expect(urls.some((url) => url.includes(OCEAN_FLORA_FILES.composed))).toBe(
      false
    );
  });

  it("routes the flora URL through its owner rather than a second copy", () => {
    const flora = readFileSync(
      path.join(SCENES_DIR, "ocean/authored/FloraInstances.svelte"),
      "utf8"
    );
    expect(flora).toContain("oceanFloraSceneUrl");
    expect(flora).not.toContain(OCEAN_FLORA_FILES.authored);
    expect(flora).not.toContain("R2_CDN");
  });

  it("still excludes the authoring catalogs and the graybox review model", () => {
    const all = (function walk(dir, prefix = ""): string[] {
      const found: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory())
          found.push(...walk(path.join(dir, entry.name), relative));
        else found.push(relative);
      }
      return found;
    })(SCENES_DIR);

    expect(
      all.filter((f) => f.endsWith("-composer-plugin.ts")).length
    ).toBeGreaterThan(0);
    expect(all.some((f) => f.startsWith("winter/graybox/"))).toBe(true);
  });
});
