import {
  Color,
  FogExp2,
  Group,
  Vector3,
  type Camera,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";

import {
  createDefaultAutumnConfig,
  type AutumnSceneConfig,
} from "../../domain/models/scene-configs/autumn-scene-config";
import type {
  AutumnQualityConfig,
  AutumnQualityTier,
} from "../../scenes/autumn/quality/autumn-quality";
import { getAutumnQualityConfig } from "../../scenes/autumn/quality/autumn-quality";
import { createAutumnClearingMaterials } from "./autumn-clearing-materials";
import { AUTUMN_CLEARING_LAYOUT } from "./autumn-clearing-layout";
import { placeAutumnEdgeItems } from "./autumn-edge-items";
import { createAutumnPerformerShadows } from "./autumn-performer-shadows";
import type { AutumnEnvironmentAssets } from "./autumn-environment-assets";
import { createAutumnFloor } from "./autumn-floor";
import {
  createAutumnInteraction,
  type AutumnInteraction,
  type AutumnPresencePoint,
  type AutumnPulseTarget,
} from "./autumn-interaction";
import { createAutumnLanterns } from "./autumn-lanterns";
import { createAutumnLife } from "./autumn-life";
import { createAutumnLightRig } from "./autumn-light-rig";
import { createAutumnMagicHabitats } from "./autumn-magic-habitats";
import { createAutumnPond } from "./autumn-pond";
import { createAutumnSky } from "./autumn-sky";
import { createAutumnSun, type AutumnSun } from "./autumn-sun";
import { createAutumnWisps, type AutumnWisps } from "./autumn-wisps";

export interface AutumnEnvironmentWorldOptions {
  config?: AutumnSceneConfig;
  tier: AutumnQualityTier;
  groundY: number;
  stageWidth?: number;
  stageDepth?: number;
  stageZOffset?: number;
  showDirectionCues?: boolean;
  performerPositions?: readonly AutumnPresencePoint[];
  motionScale?: number;
  random?: () => number;
  active?: boolean;
  /**
   * When given, the pond captures one small reflection of the clearing a few
   * frames after the world starts, so it holds the sky and the glowing trees.
   */
  renderer?: WebGLRenderer;
}

export interface AutumnEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  background: Color;
  environmentRoot: Object3D;
  /** The one sun vector every light, glow and glint reads from. */
  sun: AutumnSun;
  update(deltaSeconds: number, elapsedSeconds: number, camera: Camera): void;
  pointerMove(ndcX: number, ndcY: number): boolean;
  pointerLeave(): void;
  setActive(active: boolean): void;
  setConfig(config: AutumnSceneConfig): void;
  setGroundY(groundY: number): void;
  setMotionScale(scale: number): void;
  setPerformers(performers: readonly AutumnPresencePoint[]): void;
  /** Grows or shrinks the boarded floor with the performers' stage. */
  setStage(width: number, depth: number, zOffset: number): void;
  setTier(tier: AutumnQualityTier): void;
  dispose(): void;
}

/** A few leaves fall, not a storm of them. */
function fallingLeafCount(quality: AutumnQualityConfig): number {
  return Math.round(quality.leafCount / 4);
}

function fireflyCount(quality: AutumnQualityConfig): number {
  return Math.round(quality.fireflyCount / 4);
}

/** Where an authored anchor sits in the environment's own frame. */
function anchorIn(environment: Object3D, name: string): Vector3 | null {
  const anchor = environment.getObjectByName(name);
  if (!anchor) return null;
  environment.updateWorldMatrix(true, true);
  return environment.worldToLocal(anchor.getWorldPosition(new Vector3()));
}

/** Builds the Autumn clearing graph from the shared Blender asset. */
export function createAutumnEnvironmentWorld(
  options: AutumnEnvironmentWorldOptions,
  assets: AutumnEnvironmentAssets
): AutumnEnvironmentWorld {
  const root = new Group();
  root.name = "autumn-environment-world";
  let config = options.config ?? createDefaultAutumnConfig();
  let tier = options.tier;
  let quality: AutumnQualityConfig = getAutumnQualityConfig(tier);
  let groundY = options.groundY;
  let motionScale = Math.max(0, options.motionScale ?? 1);
  let active = options.active ?? true;
  let disposed = false;

  const environment = assets.environment;
  environment.name ||= "autumn-authored-environment";
  environment.position.y = groundY;

  const sun = createAutumnSun();
  const sky = createAutumnSky(config.sky, sun);
  const lighting = createAutumnLightRig({ sun, quality, groundY });
  const materials = createAutumnClearingMaterials({
    environment,
    sun,
    motionScale,
    shadows: quality.shadows,
  });
  const floor = createAutumnFloor({
    groundY,
    width: options.stageWidth,
    depth: options.stageDepth,
    zOffset: options.stageZOffset,
    showDirectionCues: options.showDirectionCues,
  });

  // Everything at the floor's edge keeps its distance from the rim.
  let rimRadius = floor.radius;
  placeAutumnEdgeItems(environment, rimRadius);
  const lanterns = createAutumnLanterns({ groundY, rimRadius, motionScale });
  lighting.setPorchLamp(anchorIn(environment, "Autumn_Anchor_PorchLamp"));

  const life = createAutumnLife({
    groundY,
    sun,
    leafCount: fallingLeafCount(quality),
    fireflyCount: fireflyCount(quality),
    motionScale,
    chimney: anchorIn(environment, "Autumn_Anchor_Chimney"),
    random: options.random,
    rimRadius,
  });

  const pond = createAutumnPond({
    groundY,
    sun,
    position: [
      AUTUMN_CLEARING_LAYOUT.fixed.pond.x,
      groundY,
      AUTUMN_CLEARING_LAYOUT.fixed.pond.z,
    ],
    radiusX: AUTUMN_CLEARING_LAYOUT.fixed.pond.radiusX,
    radiusZ: AUTUMN_CLEARING_LAYOUT.fixed.pond.radiusZ,
    motionScale,
  });
  const habitats = createAutumnMagicHabitats({
    environment,
    groundY,
    intensity: config.magicIntensity,
    rimRadius,
  });
  let wisps: AutumnWisps = createAutumnWisps({
    count: quality.wispCount,
    groundY,
    active,
    motionScale,
    rimRadius,
  });
  const performerShadows = createAutumnPerformerShadows({
    sunDirection: sun.direction.value,
    performers: options.performerPositions ?? [],
  });
  // Floor-space: the floor group carries groundY.
  floor.object.add(performerShadows.object);

  const pulseTargets: AutumnPulseTarget[] = [
    ...wisps.targets,
    ...habitats.targets,
  ];
  const interaction: AutumnInteraction = createAutumnInteraction({
    targets: pulseTargets,
    presence: options.performerPositions,
    groundY,
    active,
    magicIntensity: config.magicIntensity,
  });

  root.add(
    sky.object,
    environment,
    floor.object,
    lighting.object,
    lanterns.object,
    life.object,
    wisps.object,
    habitats.object,
    pond.object
  );
  root.visible = active;

  const fog = new FogExp2(config.fog.color, config.fog.density);
  // The lowest sky band meets the fogged hills, so the clear colour matches it.
  const background = new Color(config.sky.bottomColor);

  const renderer = options.renderer ?? null;
  let framesUntilReflection = renderer ? 4 : -1;

  function replaceWisps(nextQuality: AutumnQualityConfig): void {
    root.remove(wisps.object);
    wisps.dispose();
    wisps = createAutumnWisps({
      count: nextQuality.wispCount,
      groundY,
      active,
      motionScale,
      rimRadius,
    });
    pulseTargets.splice(
      0,
      pulseTargets.length,
      ...wisps.targets,
      ...habitats.targets
    );
    root.add(wisps.object);
  }

  return {
    root,
    fog,
    background,
    environmentRoot: environment,
    sun,
    update(deltaSeconds, elapsedSeconds, camera) {
      if (disposed || !active) return;
      sky.update(camera, elapsedSeconds * motionScale);
      materials.update(deltaSeconds);
      const flicker = lanterns.update(deltaSeconds);
      lighting.setFlicker(flicker);
      life.update(deltaSeconds);
      wisps.update(deltaSeconds, camera);
      pond.update(deltaSeconds);
      interaction.update(deltaSeconds, camera);
      if (renderer && framesUntilReflection >= 0) {
        if (framesUntilReflection === 0) {
          let top: Object3D = root;
          while (top.parent) top = top.parent;
          sky.update(camera, elapsedSeconds * motionScale);
          pond.captureReflection(renderer, top);
        }
        framesUntilReflection -= 1;
      }
    },
    pointerMove(ndcX, ndcY) {
      return interaction.pointerMove(ndcX, ndcY);
    },
    pointerLeave() {
      interaction.pointerLeave();
    },
    setActive(nextActive) {
      if (disposed) return;
      active = nextActive;
      root.visible = nextActive;
      lighting.setActive(nextActive);
      pond.setActive(nextActive);
      wisps.setActive(nextActive);
      interaction.setActive(nextActive);
    },
    setConfig(nextConfig) {
      if (disposed) return;
      config = nextConfig;
      sky.setColors(config.sky);
      fog.color.set(config.fog.color);
      fog.density = config.fog.density;
      background.set(config.sky.bottomColor);
      habitats.setIntensity(config.magicIntensity);
      interaction.setMagicIntensity(config.magicIntensity);
    },
    setGroundY(nextGroundY) {
      if (disposed || nextGroundY === groundY) return;
      groundY = nextGroundY;
      environment.position.y = nextGroundY;
      floor.setGroundY(nextGroundY);
      lighting.setGroundY(nextGroundY);
      lanterns.setGroundY(nextGroundY);
      life.setGroundY(nextGroundY);
      wisps.setGroundY(nextGroundY);
      habitats.setGroundY(nextGroundY);
      pond.setGroundY(nextGroundY);
      interaction.setGroundY(nextGroundY);
    },
    setMotionScale(scale) {
      if (disposed) return;
      const nextMotionScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
      if (nextMotionScale === motionScale) return;
      motionScale = nextMotionScale;
      materials.setMotionScale(motionScale);
      lanterns.setMotionScale(motionScale);
      life.setMotionScale(motionScale);
      wisps.setMotionScale(motionScale);
      pond.setMotionScale(motionScale);
    },
    setPerformers(performers) {
      interaction.setPresence(performers);
      performerShadows.setPerformers(performers);
    },
    setStage(width, depth, zOffset) {
      if (disposed) return;
      floor.setStage(width, depth, zOffset);
      if (floor.radius === rimRadius) return;
      rimRadius = floor.radius;
      placeAutumnEdgeItems(environment, rimRadius);
      lanterns.setRim(rimRadius);
      life.setRim(rimRadius);
      wisps.setRim(rimRadius);
      habitats.setRim(rimRadius);
    },
    setTier(nextTier) {
      if (disposed || nextTier === tier) return;
      tier = nextTier;
      quality = getAutumnQualityConfig(tier);
      lighting.setQuality(quality);
      materials.setShadows(quality.shadows);
      life.setCounts(fallingLeafCount(quality), fireflyCount(quality));
      replaceWisps(quality);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      interaction.dispose();
      performerShadows.dispose();
      materials.dispose();
      sky.dispose();
      floor.dispose();
      lighting.dispose();
      lanterns.dispose();
      life.dispose();
      wisps.dispose();
      habitats.dispose();
      pond.dispose();
      root.remove(environment);
      root.clear();
    },
  };
}

/** Shared attachment contract used by the Svelte and worker adapters. */
export function attachAutumnEnvironmentWorld(
  scene: Scene,
  world: AutumnEnvironmentWorld
): () => void {
  scene.add(world.root);
  return () => scene.remove(world.root);
}
