import {
  FogExp2,
  Group,
  Vector2,
  type Camera,
  type Mesh,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from "three";
import { QualityTier } from "../../../effects/types";
import {
  createDefaultForestFireflyConfig,
  type ForestSceneConfig,
} from "../../domain/models/scene-configs";
import { resolveForestShadowRole } from "../../scenes/forest/forest-shadow-roles";
import {
  createRainbowParticleField,
  type RainbowParticleField,
} from "../rainbow/rainbow-particle-field";
import { createForestCampfire, type ForestCampfire } from "./forest-campfire";
import {
  createForestCanopyFlight,
  type ForestCanopyFlight,
} from "./forest-canopy-flight";
import {
  FOREST_CLEARING_LAYOUT,
  FOREST_FIREFLY_HABITATS,
  forestFloorRadius,
} from "./forest-clearing-layout";
import {
  createForestClearingFloor,
  FOREST_TERRAIN_RENDER_ORDER,
  type ForestClearingFloor,
} from "./forest-clearing-floor";
import {
  createForestClearingMaterials,
  type ForestClearingMaterials,
} from "./forest-clearing-materials";
import {
  createForestGroundDetailRuntime,
  type ForestGroundDetailRuntime,
} from "./forest-ground-detail-runtime";
import { createForestLanterns, type ForestLanterns } from "./forest-lanterns";
import {
  createForestMeteorStreaks,
  type ForestMeteorStreaks,
} from "./forest-meteor-streaks";
import {
  clearForestMoonGap,
  createForestMoon,
  createForestMoonlight,
  type ForestMoon,
  type ForestMoonlight,
} from "./forest-moonlight";
import {
  createForestRimDressing,
  type ForestRimDressing,
} from "./forest-rim-dressing";
import { createForestSky, type ForestSky } from "./forest-sky";
import {
  createForestStarfield,
  type ForestStarfield,
} from "./forest-starfield";

export interface ForestEnvironmentAssets {
  /** The terrain and the far woodland (forest-environment.glb). */
  environmentRoot: Object3D;
  /**
   * The clearing (forest-clearing.glb): the great trees, the woodland depths,
   * and the camp and rim pieces the runtime moves with the stage.
   */
  clearingRoot?: Object3D | null;
  moonTexture?: Texture | null;
}

/** One asset contract shared by the Svelte and worker Forest adapters. */
export const FOREST_ENVIRONMENT_ASSET_URLS = {
  environment: "/models/forest/forest-environment.glb",
  clearing: "/models/forest/forest-clearing.glb",
  moon: "/textures/moon.png",
} as const;

export interface ForestEnvironmentWorldOptions {
  assets: ForestEnvironmentAssets;
  renderer: WebGLRenderer;
  config?: ForestSceneConfig;
  groundY: number;
  stageWidth?: number;
  stageDepth?: number;
  stageZOffset?: number;
  showCampfire?: boolean;
  showDirectionCues?: boolean;
  shadowsEnabled?: boolean;
  qualityTier?: QualityTier;
  motionScale?: number;
  random?: () => number;
  assetUrl?: (path: string) => string;
  loadTexture?: (url: string) => Promise<Texture>;
}

export interface ForestEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  ready: Promise<void>;
  /** The one moon vector everything moonlit reads. */
  moon: ForestMoon;
  /** The floor's current rim radius. */
  readonly rimRadius: number;
  update(deltaSeconds: number, camera: Camera): void;
  setGroundY(groundY: number): void;
  /** Grows or shrinks the clearing floor and moves its rim pieces with it. */
  setStage(width: number, depth: number, zOffset: number): void;
  setMoonTexture(texture: Texture | null): void;
  setMotionScale(scale: number): void;
  dispose(): void;
}

/** Fewer falling leaves than the old scene: a few, not a storm. */
const FALLING_LEAF_SHARE = 0.4;

/**
 * Renderer-neutral owner of the production moonlit Forest clearing
 * (2026-12-02 lift): a clearing in an old forest at night, lit by a campfire
 * at its edge and the moon through the canopy behind.
 *
 * The configurable Scene Lab path and widened hub layouts stay in
 * ForestConfigurableScene; production Forest is completely owned here.
 */
export function createForestEnvironmentWorld(
  options: ForestEnvironmentWorldOptions
): ForestEnvironmentWorld {
  const config = options.config ?? createDefaultForestFireflyConfig();
  if (config.clouds?.enabled) {
    throw new Error(
      "Forest's document-backed Celestial cloud editor stays on the configurable Svelte path"
    );
  }
  const root = new Group();
  root.name = "forest-environment-world";
  const particles: RainbowParticleField[] = [];
  const assets = options.assets;
  const qualityTier = options.qualityTier ?? QualityTier.MEDIUM;
  // One shadow-casting light (the fire), and none on the low tier.
  const shadowsEnabled =
    (options.shadowsEnabled ?? true) && qualityTier !== QualityTier.LOW;
  let motionScale = Math.max(0, options.motionScale ?? 1);
  const random = options.random ?? Math.random;
  let groundY = options.groundY;
  let stageZOffset = options.stageZOffset ?? 0;
  let rimRadius = forestFloorRadius(options.stageWidth, options.stageDepth);
  let disposed = false;

  const moon = createForestMoon();
  const sky: ForestSky = createForestSky({
    sky: config.sky,
    moon: config.moon
      ? {
          ...config.moon,
          angularDiameterDegrees: FOREST_CLEARING_LAYOUT.moon.angularDiameter,
          glowScale: 1.6,
          glowOpacity: 0.06,
        }
      : null,
    sun: config.sun,
    moonTexture: assets.moonTexture,
    moonDirection: moon.direction,
  });
  sky.object.renderOrder = FOREST_TERRAIN_RENDER_ORDER - 1;
  root.add(sky.object);
  const starfield: ForestStarfield | null = config.starfield?.enabled
    ? createForestStarfield(config.starfield, motionScale, random)
    : null;
  if (starfield) root.add(starfield.object);
  const viewport = new Vector2();
  const meteors: ForestMeteorStreaks | null = config.shootingStars?.enabled
    ? createForestMeteorStreaks({
        config: config.shootingStars,
        viewportSize: () => options.renderer.getSize(viewport),
        random,
      })
    : null;
  if (meteors) root.add(meteors.object);

  // The terrain and far woodland: drawn first, so the clearing floor can lie
  // over its gentle bumps.
  const environment = assets.environmentRoot;
  const environmentPlacement = new Group();
  environmentPlacement.name = "forest-authored-environment-placement";
  environment.name ||= "forest-authored-environment";
  environment.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    const role = child.userData?.tka_role;
    const shadow = resolveForestShadowRole(role);
    mesh.castShadow = shadow.cast;
    mesh.receiveShadow = shadow.receive && shadowsEnabled;
    if (role === "terrain") mesh.renderOrder = FOREST_TERRAIN_RENDER_ORDER;
  });
  // A gap in the far woodland's canopy toward the moon, so its disc shows
  // high on the right of the opening view.
  const moonGap = clearForestMoonGap(environment, moon);
  environmentPlacement.add(environment);
  root.add(environmentPlacement);

  const groundDetail: ForestGroundDetailRuntime =
    createForestGroundDetailRuntime({
      root: environment,
      strength: 0.18,
      normalResponse: 0.12,
      roughnessFloor: 0.99,
      anisotropy: options.renderer.capabilities.getMaxAnisotropy(),
      assetUrl: options.assetUrl,
      loadTexture: options.loadTexture,
    });

  // The clearing floor that grows with the stage.
  const floor: ForestClearingFloor = createForestClearingFloor({
    groundY,
    rimRadius,
    zOffset: stageZOffset,
  });
  root.add(floor.object);

  // The clearing model: fixed trees plus the movable rim pieces.
  const clearing = assets.clearingRoot ?? null;
  const clearingPlacement = new Group();
  clearingPlacement.name = "forest-clearing-placement";
  let rim: ForestRimDressing | null = null;
  let lanterns: ForestLanterns | null = null;
  let materials: ForestClearingMaterials | null = null;
  if (clearing) {
    clearing.name ||= "forest-clearing";
    clearing.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      // Only the camp and rim pieces near the fire throw its shadow; the
      // trees stand beyond the light's useful reach.
      const inEdge = /^ForestEdge/.test(mesh.name) || hasEdgeAncestor(mesh);
      mesh.castShadow = shadowsEnabled && inEdge;
      mesh.receiveShadow = shadowsEnabled;
    });
    clearingPlacement.add(clearing);
    rim = createForestRimDressing({
      clearing,
      groundY,
      rimRadius,
      zOffset: stageZOffset,
      showDirectionCues: options.showDirectionCues,
    });
    root.add(rim.object);
    lanterns = createForestLanterns({ clearing, groundY, motionScale });
    root.add(lanterns.object);
    materials = createForestClearingMaterials({
      clearing,
      motionScale,
      shadows: shadowsEnabled,
    });
  }
  root.add(clearingPlacement);

  const fire: ForestCampfire | null =
    (options.showCampfire ?? true) && clearing
      ? createForestCampfire({
          groundY,
          shadows: shadowsEnabled,
          motionScale,
          random,
        })
      : null;
  if (fire) root.add(fire.object);

  const moonlight: ForestMoonlight = createForestMoonlight({
    moon,
    groundY,
    motionScale,
    hemisphere: {
      sky: config.hemisphereLight.skyColor,
      ground: config.hemisphereLight.groundColor,
      intensity: 0.3,
    },
  });
  root.add(moonlight.object);

  const leaves = createRainbowParticleField({
    ...config.leaves,
    count: Math.round(config.leaves.count * FALLING_LEAF_SHARE),
    spin: config.leaves.spin ?? true,
    motionScale,
    random,
  });
  leaves.points.name = "forest-falling-leaves";
  particles.push(leaves);
  root.add(leaves.points);

  // Fireflies only in the dark between the trunks, away from the fire.
  if (config.fireflies) {
    for (const habitat of FOREST_FIREFLY_HABITATS) {
      const field = createRainbowParticleField({
        ...config.fireflies,
        spin: config.fireflies.spin ?? true,
        count: Math.max(
          6,
          Math.round(config.fireflies.count * habitat.countScale)
        ),
        area: { ...habitat.area },
        motionScale,
        random,
      });
      field.points.name = `forest-fireflies-${habitat.id}`;
      particles.push(field);
      root.add(field.points);
    }
  }

  const canopy: ForestCanopyFlight | null =
    (config.canopyFlight ?? "bats") === "bats"
      ? createForestCanopyFlight(motionScale)
      : null;
  if (canopy) root.add(canopy.object);

  const fog = new FogExp2(config.fog.color, config.fog.density);

  function placeRim(): void {
    const centre = { x: 0, z: stageZOffset };
    if (rim) {
      rim.setRim(rimRadius, stageZOffset);
      lanterns?.place(rim.placements, centre);
      fire?.place(rim.placements.firePit, centre);
    }
  }

  function setGroundY(nextGroundY: number): void {
    groundY = nextGroundY;
    environmentPlacement.position.y = groundY;
    clearingPlacement.position.y = groundY;
    floor.setGroundY(groundY);
    rim?.setGroundY(groundY);
    lanterns?.setGroundY(groundY);
    fire?.setGroundY(groundY);
    moonlight.setGroundY(groundY);
    for (const habitat of FOREST_FIREFLY_HABITATS) {
      root
        .getObjectByName(`forest-fireflies-${habitat.id}`)
        ?.position.set(
          habitat.position[0],
          groundY + habitat.area.height / 2 + 0.3,
          habitat.position[1]
        );
    }
    leaves.points.position.y = groundY + 2.5;
  }
  placeRim();
  setGroundY(groundY);

  return {
    root,
    fog,
    ready: groundDetail.ready,
    moon,
    get rimRadius() {
      return rimRadius;
    },
    update(deltaSeconds, camera) {
      if (disposed) return;
      sky.update(camera);
      starfield?.update(deltaSeconds);
      meteors?.update(deltaSeconds);
      canopy?.update(deltaSeconds, camera, groundY);
      moonlight.update(deltaSeconds);
      const fireFlicker = fire ? fire.update(deltaSeconds) : 1;
      const lanternFlicker = lanterns ? lanterns.update(deltaSeconds) : 1;
      materials?.update(deltaSeconds, fireFlicker, lanternFlicker);
      for (const field of particles) field.update(deltaSeconds);
    },
    setGroundY,
    setStage(width, depth, zOffset) {
      if (disposed) return;
      const next = forestFloorRadius(width, depth);
      if (Math.abs(next - rimRadius) < 1e-6 && zOffset === stageZOffset) return;
      rimRadius = next;
      stageZOffset = zOffset;
      floor.setRim(rimRadius, stageZOffset);
      placeRim();
    },
    setMoonTexture(texture) {
      sky.setMoonTexture(texture);
    },
    setMotionScale(scale) {
      if (disposed) return;
      motionScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
      fire?.setMotionScale(motionScale);
      lanterns?.setMotionScale(motionScale);
      moonlight.setMotionScale(motionScale);
      materials?.setMotionScale(motionScale);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      moonGap.dispose();
      groundDetail.dispose();
      sky.dispose();
      starfield?.dispose();
      meteors?.dispose();
      canopy?.dispose();
      for (const field of particles) field.dispose();
      floor.dispose();
      rim?.dispose();
      lanterns?.dispose();
      materials?.dispose();
      fire?.dispose();
      moonlight.dispose();
      environmentPlacement.remove(environment);
      if (clearing) clearingPlacement.remove(clearing);
      root.clear();
    },
  };
}

function hasEdgeAncestor(object: Object3D): boolean {
  for (let at: Object3D | null = object.parent; at; at = at.parent) {
    if (/^ForestEdge/.test(at.name)) return true;
  }
  return false;
}
