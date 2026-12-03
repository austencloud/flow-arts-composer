import {
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  PointLight,
  Scene,
  Vector3,
  type Camera,
  type Material,
  type WebGLRenderer,
} from "three";

import { QualityTier } from "../../../effects/types";
import { resolveCircularStageRadius } from "../../domain/performer-stage-bounds";
import {
  EMBER_AUTHORED_RESOURCE_URLS,
  loadEmberEnvironmentAssets,
  type EmberEnvironmentAssets,
  type LoadEmberEnvironmentAssetsOptions,
} from "./ember-environment-assets";
import { createEmberColumnField, type EmberColumnField } from "./ember-shelf-columns";
import {
  createEmberRiver,
  dressEmberFlank,
  emberBankLightPosition,
  type EmberFlank,
  type EmberRiver,
} from "./ember-shelf-flank";
import {
  EMBER_ASH_FILL_DIRECTION,
  EMBER_LAVA_LIGHT_DIRECTION,
  emberShelfRimRadius,
} from "./ember-shelf-layout";
import { createEmberLife, type EmberLife } from "./ember-shelf-life";
import {
  EMBER_NIGHT,
  createEmberShelfSky,
  type EmberSkyElement,
} from "./ember-shelf-sky";

export interface EmberEnvironmentWorldOptions {
  renderer: WebGLRenderer;
  groundY: number;
  stageRadius?: number;
  stageRadiusGrowth?: number;
  qualityTier?: QualityTier;
  shadows?: boolean;
  reducedMotion?: boolean;
  random?: () => number;
}

export interface EmberEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  background: Color;
  /** The one lava-light vector everything lit by the lava reads. */
  readonly lavaLightDirection: Readonly<Vector3>;
  /** Radius of the intact column shelf for the current stage. */
  readonly rimRadius: number;
  /** True when the cast needs more room than the solo stage. */
  readonly platformExpanded: boolean;
  authoredResourceUrls: readonly string[];
  update(deltaSeconds: number, elapsedSeconds: number, camera: Camera): void;
  setGroundY(groundY: number): void;
  /** Regrows the shelf and moves its edge pieces for a new cast. */
  setStageBounds(radius: number, growth: number): void;
  setActive(active: boolean): void;
  dispose(): void;
}

/** The solo stage: 3 m, the same minimum every lifted scene uses. */
const SOLO_STAGE_RADIUS = 3;
/** Haze over the flank: little on the shelf, most of the way at the far ridges. */
const FOG_DENSITY = 0.00062;
const KEY_DISTANCE = 70;

function resolveStageRadius(radius: number, growth: number): number {
  return resolveCircularStageRadius(radius, SOLO_STAGE_RADIUS, undefined, growth);
}

/**
 * Ember: a shelf of basalt columns on a volcano's flank at night. The lava
 * river beside and below the shelf is the light. Builds the complete scene
 * graph once for either renderer from the one authored flank model.
 */
export function createEmberEnvironmentWorld(
  options: EmberEnvironmentWorldOptions,
  assets: EmberEnvironmentAssets
): EmberEnvironmentWorld {
  const qualityTier = options.qualityTier ?? QualityTier.HIGH;
  const shadows = (options.shadows ?? true) && qualityTier !== QualityTier.LOW;
  const motionScale = options.reducedMotion ? 0 : 1;
  const random = options.random ?? Math.random;
  let groundY = options.groundY;
  let stageRadius = resolveStageRadius(
    options.stageRadius ?? SOLO_STAGE_RADIUS,
    options.stageRadiusGrowth ?? 0
  );
  let rimRadius = emberShelfRimRadius(stageRadius);
  let disposed = false;
  let clock = 0;

  const root = new Group();
  root.name = "ember-environment-world";
  const fog = new FogExp2(EMBER_NIGHT.fog, FOG_DENSITY);
  const background = new Color(EMBER_NIGHT.fog);

  // ---- Sky: night, the lit plume, stars, the crater's bursts.
  const sky: EmberSkyElement = createEmberShelfSky({
    motionScale,
    starDensity: qualityTier === QualityTier.LOW ? 0.6 : 1,
  });

  // ---- Everything that stands on the ground moves with groundY.
  const ground = new Group();
  ground.name = "EmberGround";
  ground.position.y = groundY;

  const flankRoot = assets.flank;
  flankRoot.name ||= "ember-basalt-shelf";
  const flank: EmberFlank = dressEmberFlank(flankRoot, shadows);
  const columns: EmberColumnField = createEmberColumnField({
    rimRadius,
    outerReach: qualityTier === QualityTier.LOW ? 3 : undefined,
    shadows,
  });
  const river: EmberRiver = createEmberRiver({
    longitudinalSegments: qualityTier === QualityTier.LOW ? 260 : 520,
    flowSpeed: 0.05,
  });
  const life: EmberLife = createEmberLife({
    sparkCount: qualityTier === QualityTier.LOW ? 24 : qualityTier === QualityTier.MEDIUM ? 48 : 70,
    shimmer: qualityTier !== QualityTier.LOW,
    random,
  });

  // ---- Light. The lava is the key, from the side and low; the one shadow.
  const lavaLightDirection = EMBER_LAVA_LIGHT_DIRECTION;
  const key = new DirectionalLight("#ff8040", 2.8);
  key.name = "EmberLavaKeyLight";
  key.position.copy(lavaLightDirection).multiplyScalar(KEY_DISTANCE);
  key.target.position.set(0, 0, 0);
  key.castShadow = shadows;
  if (shadows) {
    const size = qualityTier === QualityTier.HIGH ? 2048 : 1024;
    key.shadow.mapSize.set(size, size);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = KEY_DISTANCE * 2;
    // A grazing light: small offsets, or the shadow leaves the soles.
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
  }
  function fitShadow(): void {
    if (!shadows) return;
    // Long grazing shadows reach well past the rim on the side away from the lava.
    const extent = Math.min(34, rimRadius + 10);
    const camera = key.shadow.camera;
    camera.left = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
  }
  fitShadow();
  // Moonlit ash: cool, from the side away from the lava, strong enough that
  // a performer has a warm side and a cool side.
  const fill = new DirectionalLight("#7097ea", 2.3);
  fill.name = "EmberAshFillLight";
  fill.position.copy(EMBER_ASH_FILL_DIRECTION).multiplyScalar(KEY_DISTANCE);
  fill.target.position.set(0, 0, 0);
  // The river's own glow on its banks and the shelf's lip, falling off with distance.
  const bank = new PointLight("#ff5a1c", 140, 46, 1.6);
  bank.name = "EmberLavaBankLight";
  bank.position.copy(emberBankLightPosition());
  // Sky above, warm lava bounce from below: the shaded side reads blue-grey,
  // the underside of an arm warm.
  const hemisphere = new HemisphereLight("#3a5080", "#3a1608", 0.8);
  hemisphere.name = "EmberHemisphereLight";

  ground.add(
    flankRoot,
    columns.object,
    river.object,
    life.object,
    key,
    key.target,
    fill,
    fill.target,
    bank
  );
  root.add(sky.object, ground, hemisphere);

  return {
    root,
    fog,
    background,
    lavaLightDirection,
    get rimRadius() {
      return rimRadius;
    },
    get platformExpanded() {
      return stageRadius > SOLO_STAGE_RADIUS;
    },
    authoredResourceUrls: EMBER_AUTHORED_RESOURCE_URLS,
    update(deltaSeconds, _elapsedSeconds, camera) {
      if (disposed) return;
      clock += Math.max(0, deltaSeconds) * motionScale;
      sky.update(deltaSeconds, clock, camera);
      river.update(Math.max(0, deltaSeconds) * motionScale);
      life.update(clock, camera);
      flank.update(clock);
    },
    setGroundY(value) {
      if (disposed || value === groundY) return;
      groundY = value;
      ground.position.y = value;
    },
    setStageBounds(radius, growth) {
      if (disposed) return;
      const next = resolveStageRadius(radius, growth);
      if (next === stageRadius) return;
      stageRadius = next;
      rimRadius = emberShelfRimRadius(stageRadius);
      columns.setRim(rimRadius);
      fitShadow();
    },
    setActive(active) {
      root.visible = active;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      flank.dispose();
      columns.dispose();
      river.dispose();
      life.dispose();
      sky.dispose();
      key.dispose();
      fill.dispose();
      bank.dispose();
      hemisphere.dispose();
      ground.remove(flankRoot);
      disposeAuthored(flankRoot);
      ground.clear();
      root.clear();
    },
  };
}

/** The flank is loaded per world, so its geometry and materials go with it. */
function disposeAuthored(authored: Group | import("three").Object3D): void {
  const materials = new Set<Material>();
  authored.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    const values = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of values) materials.add(material);
  });
  for (const material of materials) material.dispose();
  authored.clear();
}

export async function createLoadedEmberEnvironmentWorld(
  options: EmberEnvironmentWorldOptions & LoadEmberEnvironmentAssetsOptions
): Promise<EmberEnvironmentWorld> {
  const assets = await loadEmberEnvironmentAssets(options);
  return createEmberEnvironmentWorld(options, assets);
}

export function attachEmberEnvironmentWorld(
  scene: Scene,
  world: EmberEnvironmentWorld
): () => void {
  scene.add(world.root);
  scene.fog = world.fog;
  scene.background = world.background;
  return () => {
    scene.remove(world.root);
    if (scene.fog === world.fog) scene.fog = null;
    if (scene.background === world.background) scene.background = null;
  };
}
