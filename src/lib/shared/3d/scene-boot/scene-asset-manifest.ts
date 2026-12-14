import { BackgroundType } from "@austencloud/backgrounds";

import { CELESTIAL_SHELL_URL } from "../environments/worlds/celestial/celestial-shell-url";

/**
 * What each 3D environment downloads before its loading curtain can lift, so
 * those assets can be warmed into the HTTP cache before the user clicks into 3D.
 *
 * Only URLs the scene's own components load at runtime belong here, and only
 * the ones the curtain actually waits on. Four neighbours deliberately do not:
 *
 * - `*-composer-plugin.ts` catalogs, which exist for the Scene Lab and Themes
 *   Lab authoring surfaces and are never mounted by the viewer.
 * - `scenes/winter/graybox/`, a review model reachable only from a test route.
 * - The ocean fish pack (`/models/ocean/pack/*.glb`, named as bare filenames in
 *   `fish-species.ts` and fetched by FishBoids). It reports into no scene
 *   feature, so it streams in after the reveal — warming it would compete for
 *   bandwidth with the models the curtain is waiting on.
 *
 * The ocean no longer loads its old seabed or flora scene: since the 2026-12-02
 * lift it is the small plaza model and, since the 2026-12-13 finish, the rim
 * set (the sand and the plaza's broken stone; `worlds/ocean/ocean-plaza-assets.ts`).
 * The near reef's corals and the far reef are listed after them: the curtain
 * does not wait for them (they load after the reveal and fade in through the
 * water), but warming them means they are usually already there.
 *
 * `tests/unit/scene-boot/scene-asset-manifest-contract.test.ts` reads the scene
 * sources and fails when this list drifts from them in either direction.
 */
export const SCENE_ASSET_MANIFEST: Readonly<
  Record<BackgroundType, readonly string[]>
> = {
  [BackgroundType.AUTUMN]: ["/models/autumn/autumn-clearing.glb"],
  [BackgroundType.BLOSSOM]: [
    "/models/blossom/blossom_trees_r2.glb",
    "/models/blossom/blossom_garden_r2.glb",
  ],
  // The same constant the scene loads, `?v=` tag included, so the warmed
  // cache entry is the one the scene asks for.
  [BackgroundType.CELESTIAL]: [CELESTIAL_SHELL_URL],
  // `cosmic-stage.glb` (5 MB) is not listed: only CosmicStage.svelte names
  // it, and nothing mounts that component (2026-11-14).
  [BackgroundType.COSMIC]: ["/models/cosmic/moon-outpost.glb"],
  [BackgroundType.EMBER]: ["/models/ember/ember-basalt-shelf.glb"],
  [BackgroundType.FOREST]: [
    "/models/forest/forest-environment.glb",
    "/models/forest/forest-clearing.glb",
  ],
  [BackgroundType.OCEAN]: [
    "/models/ocean/ocean-plaza.glb",
    "/models/ocean/ocean-reef-rim.glb",
    "/models/ocean/ocean-reef-near.glb",
    "/models/ocean/ocean-reef-far.glb",
  ],
  [BackgroundType.PRIDE]: ["/models/rainbow/pride-lakeside.glb"],
  [BackgroundType.VOID]: [],
  [BackgroundType.WINTER]: ["/models/winter/blue-hour-pond.glb"],
};

/**
 * Runtime textures that should already be in the HTTP cache when a scene
 * starts. They live outside the GLB manifest because the static contract above
 * intentionally scans model ownership only.
 */
const SCENE_TEXTURE_PREFETCH: Partial<
  Readonly<Record<BackgroundType, readonly string[]>>
> = {};

/**
 * The compressed-texture and geometry decoders every GLB path shares. They are
 * small, cached once, and needed before the first byte of a model can be
 * decoded, so they are worth warming regardless of which scene is selected.
 */
export const DECODER_RUNTIME_URLS: readonly string[] = [
  "/draco/draco_wasm_wrapper.js",
  "/draco/draco_decoder.wasm",
  "/basis/basis_transcoder.js",
  "/basis/basis_transcoder.wasm",
];

export function sceneAssetUrls(background: BackgroundType): readonly string[] {
  const listed = SCENE_ASSET_MANIFEST[background] ?? [];
  const textures = SCENE_TEXTURE_PREFETCH[background] ?? [];
  return [...listed, ...textures];
}
