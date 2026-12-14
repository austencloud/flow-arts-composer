import {
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  type Camera,
  type Material,
  type Object3D,
  Vector3,
  type WebGLRenderer,
} from "three";
import type { OceanQualityTier } from "../../scenes/ocean/quality/ocean-quality";
import type { CursorRay } from "../../scenes/ocean/runtime/interaction/cursor-ray";
import { createOceanBubbles, type OceanBubbles } from "./ocean-bubbles";
import {
  createOceanFishBoids,
  OCEAN_FISH_MAX_SHARE,
  PERFORMER_HEIGHT,
  type OceanFishBoidsWorld,
} from "./ocean-fish-boids";
import {
  createOceanJellyfishSwarm,
  OCEAN_SHADE_JELLY_COLORS,
  type OceanJellyfishSwarm,
} from "./ocean-jellyfish-swarm";
import { createOceanMarineParticles, type OceanMarineParticlesWorld } from "./ocean-marine-particles";
import {
  loadOceanPlazaAssets,
  loadOceanReefNear,
  oceanReefNearArrived,
  loadOceanReefFar,
  oceanReefFarArrived,
  type OceanPlazaAssets,
} from "./ocean-plaza-assets";
import { createOceanPlazaFloor } from "./ocean-plaza-floor";
import {
  OCEAN_BOAT_POSITION,
  OCEAN_BOAT_YAW,
  OCEAN_BUBBLE_SOURCE_ID,
  OCEAN_EDGE_ITEMS,
  OCEAN_FIELD_PATCHES,
  OCEAN_SAND_LEVEL,
  OCEAN_SUN_DIRECTION,
  OCEAN_SURFACE_HEIGHT,
  type OceanEdgeItem,
  oceanEdgePlacement,
  oceanPlazaRadius,
  oceanRayPosition,
} from "./ocean-plaza-layout";
import {
  OCEAN_SURFACE_BY_MATERIAL,
  advanceOceanSurge,
  createOceanSurfaceMaterial,
  type OceanSurfaceKind,
} from "./ocean-plaza-materials";
import {
  createOceanReefFar,
  createOceanReefNear,
  type OceanReefFar,
  type OceanReefNear,
  type OceanReefPlacement,
} from "./ocean-reef";
import { createOceanSilverSchool, OCEAN_SCHOOL_CORRIDOR, type OceanSilverSchool } from "./ocean-silver-school";
import { createOceanSunShafts } from "./ocean-sun-shafts";
import { createOceanSunlight, OCEAN_SUNLIGHT_TIERS } from "./ocean-sunlight";
import { createOceanWaterCeiling } from "./ocean-water-ceiling";
import {
  OCEAN_BUILT_IN_FOG_DENSITY,
  OCEAN_WATER_HORIZON,
  oceanWaterUniforms,
} from "./ocean-water-colour";

export type OceanWorldTier = OceanQualityTier;

/** What each tier keeps. Shadows are off on low, as Winter does. */
const TIER_LIFE: Record<
  OceanWorldTier,
  {
    fish: boolean;
    jellyfish: number;
    particles: number;
    shafts: number;
    ray: boolean;
    /** The silver school's size: one draw on every tier. */
    school: number;
  }
> = {
  ultra: { fish: true, jellyfish: 3, particles: 1400, shafts: 9, ray: true, school: 150 },
  medium: { fish: true, jellyfish: 2, particles: 700, shafts: 7, ray: true, school: 150 },
  low: { fish: false, jellyfish: 0, particles: 0, shafts: 5, ray: false, school: 80 },
};

/**
 * Where the jellies hang, in the plaza's frame: up in the blue between the
 * shafts' bearings, off to the sides of the default view, so they sit in
 * shade and never in the camera's line to the performer.
 */
const OCEAN_JELLY_SPOTS = [
  { bearing: 99, distance: 14, height: 6.2 },
  { bearing: 251, distance: 13, height: 5.4 },
  { bearing: 219, distance: 17, height: 7.2 },
].map(({ bearing, distance, height }) => {
  const radians = (bearing * Math.PI) / 180;
  return { x: Math.sin(radians) * distance, y: height, z: Math.cos(radians) * distance };
});

const BASE_STAGE_RADIUS = 3;
const TEMPLATE_PREFIX = "OP_Template";
/** Height of the boat's origin: its gunwale just over the surface. */
const OCEAN_BOAT_RIDE = OCEAN_SURFACE_HEIGHT + 1.35;
/**
 * The plaza file's own coral, rocks and stumps are no longer drawn: the
 * living reef (ocean-reef-near/far.glb) replaces them. Its seabed, boat and
 * ray stay.
 */
const RETIRED_SET = ["OP_Reef", "OP_FarReef", "OP_Arch"] as const;
/** How far each kind sits into the sand at its foot. */
const EDGE_SINK: Record<OceanEdgeItem["kind"], number> = {
  cluster: -0.06,
  drum: -0.1,
  fallen: -0.02,
  patch: -0.03,
};

export interface OceanEnvironmentWorldOptions {
  renderer: WebGLRenderer;
  groundY: number;
  /** Height the host moved this world by, for the fish's world-space school. */
  worldYOffset?: number;
  stageRadius?: number;
  stageRadiusGrowth?: number;
  motionScale?: number;
  tier?: OceanWorldTier;
  /** False in tests and anywhere the GPU fish cannot run. */
  fauna?: boolean;
  assets?: OceanPlazaAssets;
  /** Load the fixed far reef after the scene shows; off where assets are stood in. */
  loadReefFar?: boolean;
  onAssetProgress?: (fraction: number) => void;
  random?: () => number;
}

export interface OceanEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  /** The one sun vector everything sunlit reads. */
  readonly sunDirection: Readonly<Vector3>;
  readonly stageRadius: number;
  readonly plazaRadius: number;
  /** True when the cast needs more room than the solo plaza. */
  readonly platformExpanded: boolean;
  readonly jellyfish: OceanJellyfishSwarm | null;
  update(deltaSeconds: number, camera: Camera): void;
  setGroundY(groundY: number): void;
  /** Regrows the plaza and moves the rim's pieces for a new cast. */
  setStageBounds(radius: number, growth: number): void;
  setCursorRay(cursorRay: CursorRay | undefined): void;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

function resolveStageRadius(radius: number, growth: number): number {
  return Math.max(BASE_STAGE_RADIUS + growth, radius);
}

/**
 * The Ocean: a sunken plaza on a reef shelf, twelve metres down at midday.
 * Builds the complete scene graph once for either renderer. The authored set
 * stays cached by the renderer; this owner swaps its materials in and back
 * out, and frees only what it made.
 */
export async function createOceanEnvironmentWorld(
  options: OceanEnvironmentWorldOptions
): Promise<OceanEnvironmentWorld> {
  const assets =
    options.assets ??
    (await loadOceanPlazaAssets(options.renderer, options.onAssetProgress));
  const tier = options.tier ?? "ultra";
  const life = TIER_LIFE[tier];
  const motionScale = options.motionScale ?? 1;
  const fauna = options.fauna ?? true;
  const random = options.random ?? Math.random;
  const sunDirection = OCEAN_SUN_DIRECTION;
  let groundY = options.groundY;
  let stageRadius = resolveStageRadius(
    options.stageRadius ?? BASE_STAGE_RADIUS,
    options.stageRadiusGrowth ?? 0
  );
  let plazaRadius = oceanPlazaRadius(stageRadius);
  let shadowsWanted = OCEAN_SUNLIGHT_TIERS[tier].shadows;

  const root = new Group();
  root.name = "OceanEnvironmentWorld";
  // Built-in materials (the performer, the props) see plain exp2 fog matched
  // to the water model at their distance; everything of the scene's own
  // uses the full model.
  const fog = new FogExp2(OCEAN_WATER_HORIZON, OCEAN_BUILT_IN_FOG_DENSITY);
  oceanWaterUniforms.uWaterSun.value.copy(sunDirection);

  // ---- Everything that stands on the floor moves with groundY.
  const ground = new Group();
  ground.name = "OceanGround";
  ground.position.y = groundY;

  // Shared material instances, one per surface.
  const groundUniform = { value: 0 };
  const plazaUniform = { value: plazaRadius };
  const materials = new Map<OceanSurfaceKind, Material>();
  // The sand he praised rides in the near reef file on a swatch nobody sees.
  const sandSwatch = assets.reefRim?.getObjectByName("OR_SandSwatch");
  const sandSource =
    sandSwatch instanceof Mesh && sandSwatch.material instanceof MeshStandardMaterial
      ? sandSwatch.material
      : null;
  const sandTextures = sandSource?.map
    ? { map: sandSource.map, normalMap: sandSource.normalMap }
    : null;
  function surface(kind: OceanSurfaceKind): Material {
    let material = materials.get(kind);
    if (!material) {
      material = createOceanSurfaceMaterial(kind, {
        groundY: groundUniform,
        plazaRadius: plazaUniform,
        sand: sandTextures,
      });
      materials.set(kind, material);
    }
    return material;
  }

  // ---- The authored set: swap in runtime shading, keep the originals.
  const authored = assets.authoredScene;
  const restoreMaterials: [Mesh, Mesh["material"]][] = [];
  const restoreShadows: [Mesh, boolean, boolean][] = [];
  const restoreVisible: [Object3D, boolean][] = [];
  const templates = new Map<string, Object3D>();
  authored.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    restoreMaterials.push([object, object.material]);
    restoreShadows.push([object, object.castShadow, object.receiveShadow]);
    const source = Array.isArray(object.material) ? object.material : [object.material];
    const swapped = source.map((material) => {
      const kind = OCEAN_SURFACE_BY_MATERIAL[material.name];
      return kind ? surface(kind) : material;
    });
    object.material = Array.isArray(object.material) ? swapped : swapped[0]!;
    object.receiveShadow = true;
    object.castShadow = false;
  });
  for (const child of authored.children) {
    if (child.name.startsWith(TEMPLATE_PREFIX)) {
      templates.set(child.name, child);
      restoreVisible.push([child, child.visible]);
      child.visible = false;
    }
  }
  for (const name of RETIRED_SET) {
    const node = authored.getObjectByName(name);
    if (!node) continue;
    restoreVisible.push([node, node.visible]);
    node.visible = false;
  }
  const set = new Group();
  set.name = "OceanPlazaSet";
  set.add(authored);

  // ---- The plaza floor, grown from the stage radius.
  const floor = createOceanPlazaFloor({
    plazaRadius,
    slabMaterial: surface("slab"),
    mosaicMaterial: surface("mosaic"),
    sandMaterial: surface("sand"),
  });

  // ---- Edge items: where each template stands round the rim. The reef
  // draws them instanced; these markers carry each item's place for the
  // tests, the bubbles and anything else that needs one.
  const edge = new Group();
  edge.name = "OceanPlazaEdge";
  const edgeObjects = new Map<string, Object3D>();
  for (const item of OCEAN_EDGE_ITEMS) {
    const marker = new Group();
    marker.name = `OceanEdge-${item.id}`;
    marker.scale.setScalar(item.scale);
    marker.userData.oceanEdge = item;
    edge.add(marker);
    edgeObjects.set(item.id, marker);
  }
  // The field patches beyond 16 m never move; the near reef draws them with
  // the edge items.
  const fieldPlacements: OceanReefPlacement[] = OCEAN_FIELD_PATCHES.map((patch) => {
    const bearing = (patch.bearing * Math.PI) / 180;
    return {
      template: patch.template,
      x: Math.sin(bearing) * patch.distance,
      y: OCEAN_SAND_LEVEL + EDGE_SINK.patch,
      z: Math.cos(bearing) * patch.distance,
      yaw: bearing + (patch.yaw * Math.PI) / 180,
      scale: patch.scale,
    };
  });
  function edgePlacements(): OceanReefPlacement[] {
    return [...edgeItemPlacements(), ...fieldPlacements];
  }
  function edgeItemPlacements(): OceanReefPlacement[] {
    return OCEAN_EDGE_ITEMS.map((item) => {
      const marker = edgeObjects.get(item.id)!;
      return {
        template: item.template,
        x: marker.position.x,
        y: marker.position.y,
        z: marker.position.z,
        yaw: marker.rotation.y,
        scale: item.scale,
        tilt: ((item.tilt ?? 0) * Math.PI) / 180,
      };
    });
  }

  // ---- Water: the ceiling, the dome and the boat.
  const ceiling = createOceanWaterCeiling({ sunDirection });
  const boatTemplate = templates.get("OP_TemplateBoat");
  const boat = boatTemplate ? boatTemplate.clone(true) : new Group();
  boat.name = "OceanBoat";
  boat.visible = true;
  // The model's gunwale is 1.25 m above its centre and its keel 2.43 m
  // below: riding here, about a metre of hull sits under the surface, and
  // the hull material cuts away everything above it (mast and sail).
  boat.position.set(OCEAN_BOAT_POSITION.x, OCEAN_BOAT_RIDE, OCEAN_BOAT_POSITION.z);
  boat.rotation.set(0, OCEAN_BOAT_YAW, 0);
  // The surface glows round the hull, so the hull reads as sitting in it.
  ceiling.setBoat(OCEAN_BOAT_POSITION.x, OCEAN_BOAT_POSITION.z, OCEAN_BOAT_YAW);

  // ---- Light: the caustic sun, the shafts, and the bounce off the sand.
  const sunlight = createOceanSunlight({
    renderer: options.renderer,
    tier: OCEAN_SUNLIGHT_TIERS[tier],
    plazaRadius,
    sunDirection,
  });
  sunlight.setBoat(OCEAN_BOAT_POSITION.x, OCEAN_BOAT_POSITION.z, OCEAN_BOAT_YAW);
  const shafts = createOceanSunShafts({ sunDirection, plazaRadius, count: life.shafts });
  shafts.setBoat(OCEAN_BOAT_POSITION.x, OCEAN_BOAT_POSITION.z);
  // Cyan from the surface above, warm from the sunlit sand below: the warm
  // half is what keeps skin from going one blue-green.
  const hemisphere = new HemisphereLight("#7cc0d8", "#c29464", 0.7);
  hemisphere.name = "OceanSandBounce";

  // ---- Life.
  const bubbles = createOceanBubbles({ rise: OCEAN_SURFACE_HEIGHT - 0.6 });
  const rayTemplate = templates.get("OP_TemplateRay");
  const ray = life.ray && rayTemplate ? rayTemplate.clone(true) : null;
  if (ray) {
    ray.name = "OceanRay";
    ray.visible = true;
  }
  const particles: OceanMarineParticlesWorld | null =
    life.particles > 0
      ? createOceanMarineParticles({ count: life.particles, groundY: 0, random })
      : null;
  const jellyfish: OceanJellyfishSwarm | null =
    fauna && life.jellyfish > 0
      ? createOceanJellyfishSwarm(life.jellyfish, {
          spots: OCEAN_JELLY_SPOTS,
          colors: OCEAN_SHADE_JELLY_COLORS,
          halo: 0.3,
        })
      : null;
  const school: OceanSilverSchool | null =
    life.school > 0
      ? createOceanSilverSchool({ count: life.school, sunDirection, random })
      : null;
  let fish: OceanFishBoidsWorld | null = null;
  if (fauna && life.fish) {
    fish = createOceanFishBoids({
      renderer: options.renderer,
      groundY,
      worldYOffset: options.worldYOffset ?? 0,
      stageRadius: plazaRadius + 1,
      boundRadius: 20,
      swimHeight: [2.2, 7.5],
      fogColor: OCEAN_WATER_HORIZON,
      fogNear: 6,
      fogFar: 34,
      ambient: 0.62,
      lightDirection: sunDirection,
      flash: 0.75,
    });
    void fish.ready.catch((error: unknown) => {
      console.error("[OceanWorld] fish failed to start", error);
    });
  }

  function layoutEdge(): void {
    for (const item of OCEAN_EDGE_ITEMS) {
      const object = edgeObjects.get(item.id)!;
      const spot = oceanEdgePlacement(item, plazaRadius);
      object.position.set(spot.x, OCEAN_SAND_LEVEL + EDGE_SINK[item.kind] + (item.lift ?? 0), spot.z);
      object.rotation.set(0, spot.yaw, 0);
    }
    reefRim?.layout(edgePlacements());
    reefNear?.layout(edgePlacements());
    const source = edgeObjects.get(OCEAN_BUBBLE_SOURCE_ID)!;
    bubbles.setSource(source.position.x, source.position.y + 0.45, source.position.z);
  }

  // ---- The living reef round the rim. The drums and the fallen column
  // are the plaza's own limestone and come with it; the coral clusters and
  // low patches arrive after the reveal (requestReef below) and dissolve in.
  const plazaStone = (piece: string) => (piece === "stone_plaza" ? surface("limestone") : undefined);
  const reefRim: OceanReefNear | null = assets.reefRim
    ? createOceanReefNear(assets.reefRim, edgePlacements(), plazaStone)
    : null;
  if (reefRim) edge.add(reefRim.object);
  let reefNear: OceanReefNear | null = null;

  function applyShadows(): void {
    const enabled = shadowsWanted && OCEAN_SUNLIGHT_TIERS[tier].shadows;
    sunlight.setShadows(enabled);
    floor.setShadows(enabled);
    reefRim?.setShadows(enabled);
    reefNear?.setShadows(enabled);
  }

  layoutEdge();
  applyShadows();
  ground.add(
    set,
    floor.object,
    edge,
    ceiling.surface,
    boat,
    sunlight.object,
    shafts.shafts,
    shafts.boatColumn,
    bubbles.object
  );
  if (ray) ground.add(ray);
  if (particles) ground.add(particles.object);
  if (jellyfish) ground.add(jellyfish.object);
  if (school) ground.add(school.object);
  root.add(ceiling.dome, ground, hemisphere);
  if (fish) root.add(fish.object);
  groundUniform.value = groundY;

  const cameraWorld = new Vector3();
  let clock = 0;
  let disposed = false;
  // The rest of the near reef, then the fixed reef beyond 17 m, arrive after
  // the scene shows and come up out of the water; a return visit finds them
  // already here.
  let reefFar: OceanReefFar | null = null;
  let reefFarRequested = false;
  const loadFar = options.loadReefFar ?? !options.assets;
  function requestReefFar(): void {
    if (reefFarRequested || !loadFar) return;
    reefFarRequested = true;
    const nearFadeIn = !oceanReefNearArrived(options.renderer);
    const fadeIn = !oceanReefFarArrived(options.renderer);
    const near = loadOceanReefNear(options.renderer)
      .then((model) => {
        if (disposed) return;
        reefNear = createOceanReefNear(model, edgePlacements(), plazaStone, {
          late: true,
          fadeIn: nearFadeIn,
        });
        edge.add(reefNear.object);
        applyShadows();
      })
      .catch((error: unknown) => {
        console.error("[OceanWorld] near reef failed to load", error);
      });
    void near
      .then(() => (disposed ? null : loadOceanReefFar(options.renderer)))
      .then((far) => {
        if (!far) return;
        if (disposed) return;
        reefFar = createOceanReefFar(far, fadeIn);
        ground.add(reefFar.object);
      })
      .catch((error: unknown) => {
        console.error("[OceanWorld] far reef failed to load", error);
      });
  }

  return {
    root,
    fog,
    sunDirection,
    get stageRadius() {
      return stageRadius;
    },
    get plazaRadius() {
      return plazaRadius;
    },
    get platformExpanded() {
      return stageRadius > BASE_STAGE_RADIUS;
    },
    jellyfish,
    update(deltaSeconds, camera) {
      const motion = Math.max(0, motionScale);
      clock += deltaSeconds * motion;
      camera.getWorldPosition(cameraWorld);
      root.updateMatrixWorld();
      groundUniform.value = ground.getWorldPosition(cameraWorldScratch).y;
      oceanWaterUniforms.uWaterGround.value = groundUniform.value;
      oceanWaterUniforms.uWaterSurface.value = groundUniform.value + OCEAN_SURFACE_HEIGHT;
      // Above the surface the eye is in air: only the last twelve metres of
      // each sight line run through water, so the haze thins to match.
      const eyeHeight = cameraWorld.y - groundUniform.value;
      fog.density =
        eyeHeight > OCEAN_SURFACE_HEIGHT
          ? OCEAN_BUILT_IN_FOG_DENSITY * (OCEAN_SURFACE_HEIGHT / eyeHeight)
          : OCEAN_BUILT_IN_FOG_DENSITY;
      requestReefFar();
      reefNear?.update(deltaSeconds);
      reefFar?.update(deltaSeconds);
      advanceOceanSurge(deltaSeconds, motion);
      sunlight.update(deltaSeconds, motion);
      ceiling.update(deltaSeconds, motion, camera);
      shafts.update(deltaSeconds, motion);
      bubbles.update(deltaSeconds, motion);
      if (ray) {
        const at = oceanRayPosition(clock, motion);
        ray.position.set(at.x, at.y, at.z);
        ray.rotation.set(Math.sin(clock * 0.8) * 0.08 * motion, at.heading, 0);
      }
      if (particles) {
        particles.setShafts(shafts.current, shafts.axis, shafts.length);
        particles.setViewportHeight(options.renderer.domElement?.height ?? 900);
        particles.update(deltaSeconds * motion);
      }
      // The performer's chest, which nothing swims across the view of.
      performerWorld.set(0, OCEAN_SAND_LEVEL + 1.2, 0);
      ground.localToWorld(performerWorld);
      // Jellies, like fish, never draw taller than a fifth of the performer.
      jellyfish?.update(deltaSeconds * motion, {
        eye: cameraWorld,
        maxAngle:
          (OCEAN_FISH_MAX_SHARE * PERFORMER_HEIGHT) / Math.max(cameraWorld.distanceTo(performerWorld), 2),
      });
      fish?.setCorridor(performerWorld, OCEAN_SCHOOL_CORRIDOR);
      fish?.update(deltaSeconds * (motion > 0 ? 1 : 0), camera);
      if (school) {
        cameraGround.copy(cameraWorld);
        ground.worldToLocal(cameraGround);
        performerGround.set(0, OCEAN_SAND_LEVEL, 0);
        school.update(deltaSeconds, motion, cameraGround, performerGround);
      }
    },
    setGroundY(value) {
      if (value === groundY) return;
      groundY = value;
      ground.position.y = value;
      fish?.setGroundY(value);
    },
    setStageBounds(radius, growth) {
      const next = resolveStageRadius(radius, growth);
      if (next === stageRadius) return;
      stageRadius = next;
      plazaRadius = oceanPlazaRadius(stageRadius);
      plazaUniform.value = plazaRadius;
      floor.setRadius(plazaRadius);
      sunlight.setPlazaRadius(plazaRadius);
      shafts.setPlazaRadius(plazaRadius);
      fish?.setStageRadius(plazaRadius + 1);
      layoutEdge();
      applyShadows();
    },
    setCursorRay(cursorRay) {
      fish?.setCursorRay(cursorRay);
    },
    setShadows(enabled) {
      shadowsWanted = enabled;
      applyShadows();
    },
    dispose() {
      disposed = true;
      for (const [mesh, material] of restoreMaterials) mesh.material = material;
      for (const [mesh, cast, receive] of restoreShadows) {
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
      }
      for (const [object, visible] of restoreVisible) object.visible = visible;
      set.remove(authored);
      reefRim?.dispose();
      reefNear?.dispose();
      reefFar?.dispose();
      floor.dispose();
      ceiling.dispose();
      sunlight.dispose();
      shafts.dispose();
      bubbles.dispose();
      particles?.dispose();
      jellyfish?.dispose();
      school?.dispose();
      fish?.dispose();
      hemisphere.dispose();
      for (const material of materials.values()) material.dispose();
      edge.clear();
      ground.clear();
      root.clear();
    },
  };
}

const cameraWorldScratch = new Vector3();
const performerWorld = new Vector3();
const cameraGround = new Vector3();
const performerGround = new Vector3();
