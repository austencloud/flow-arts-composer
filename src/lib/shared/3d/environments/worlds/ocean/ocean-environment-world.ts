import {
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  type Camera,
  type Material,
  type Object3D,
  Vector3,
  type WebGLRenderer,
} from "three";
import type { OceanQualityTier } from "../../scenes/ocean/quality/ocean-quality";
import type { CursorRay } from "../../scenes/ocean/runtime/interaction/cursor-ray";
import { createOceanBubbles, type OceanBubbles } from "./ocean-bubbles";
import { createOceanFishBoids, type OceanFishBoidsWorld } from "./ocean-fish-boids";
import { createOceanJellyfishSwarm, type OceanJellyfishSwarm } from "./ocean-jellyfish-swarm";
import { createOceanMarineParticles, type OceanMarineParticlesWorld } from "./ocean-marine-particles";
import { loadOceanPlazaAssets, type OceanPlazaAssets } from "./ocean-plaza-assets";
import { createOceanPlazaFloor } from "./ocean-plaza-floor";
import {
  OCEAN_BOAT_POSITION,
  OCEAN_BOAT_YAW,
  OCEAN_BUBBLE_CLAM_ID,
  OCEAN_EDGE_ITEMS,
  OCEAN_SAND_LEVEL,
  OCEAN_SUN_DIRECTION,
  OCEAN_SET_RESHAPE,
  OCEAN_SURFACE_HEIGHT,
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
import { createOceanSunShafts } from "./ocean-sun-shafts";
import { createOceanSunlight, OCEAN_SUNLIGHT_TIERS } from "./ocean-sunlight";
import {
  OCEAN_FOG_DENSITY,
  OCEAN_WATER_COLOR,
  createOceanWaterCeiling,
} from "./ocean-water-ceiling";

export type OceanWorldTier = OceanQualityTier;

/** What each tier keeps. Shadows are off on low, as Winter does. */
const TIER_LIFE: Record<
  OceanWorldTier,
  { fish: boolean; jellyfish: number; particles: number; shafts: number; ray: boolean }
> = {
  ultra: { fish: true, jellyfish: 5, particles: 1400, shafts: 9, ray: true },
  medium: { fish: true, jellyfish: 3, particles: 700, shafts: 7, ray: true },
  low: { fish: false, jellyfish: 0, particles: 0, shafts: 5, ray: false },
};

const BASE_STAGE_RADIUS = 3;
const TEMPLATE_PREFIX = "OP_Template";
/** Fixed authored pieces, all beyond the 16 m stage radius. */
const FIXED_SET = ["OP_Seabed", "OP_Reef", "OP_FarReef", "OP_Arch"] as const;
/** Fixed pieces that take a place in the shadow map. */
const CASTS_SHADOW = new Set(["OP_Arch"]);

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
  const fog = new FogExp2(OCEAN_WATER_COLOR, OCEAN_FOG_DENSITY);

  // ---- Everything that stands on the floor moves with groundY.
  const ground = new Group();
  ground.name = "OceanGround";
  ground.position.y = groundY;

  // Shared material instances, one per surface.
  const groundUniform = { value: 0 };
  const plazaUniform = { value: plazaRadius };
  const materials = new Map<OceanSurfaceKind, Material>();
  function surface(kind: OceanSurfaceKind): Material {
    let material = materials.get(kind);
    if (!material) {
      material = createOceanSurfaceMaterial(kind, {
        groundY: groundUniform,
        plazaRadius: plazaUniform,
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
  // Lift the reef and pull the arch in so they read from the default view.
  const restoreTransforms: [Object3D, Vector3, Vector3, number][] = [];
  for (const [name, reshape] of Object.entries(OCEAN_SET_RESHAPE)) {
    const node = authored.getObjectByName(name);
    if (!node) continue;
    restoreTransforms.push([node, node.position.clone(), node.scale.clone(), node.rotation.y]);
    node.scale.multiply(new Vector3(...reshape.scale));
    if (reshape.orbit) {
      const turn = (reshape.orbit.turnDeg * Math.PI) / 180;
      const bearing = Math.atan2(node.position.x, node.position.z) + turn;
      node.position.x = Math.sin(bearing) * reshape.orbit.distance;
      node.position.z = Math.cos(bearing) * reshape.orbit.distance;
      node.rotation.y += turn;
    }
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

  // ---- Edge items: clones of the templates, placed round the rim.
  const edge = new Group();
  edge.name = "OceanPlazaEdge";
  const edgeObjects = new Map<string, Object3D>();
  for (const item of OCEAN_EDGE_ITEMS) {
    const template = templates.get(item.template);
    const copy = template ? template.clone(true) : new Group();
    copy.name = `OceanEdge-${item.id}`;
    copy.visible = true;
    copy.scale.setScalar(item.scale);
    copy.userData.oceanEdge = item;
    edge.add(copy);
    edgeObjects.set(item.id, copy);
  }

  // ---- Water: the ceiling, the dome and the boat.
  const ceiling = createOceanWaterCeiling({ sunDirection });
  const boatTemplate = templates.get("OP_TemplateBoat");
  const boat = boatTemplate ? boatTemplate.clone(true) : new Group();
  boat.name = "OceanBoat";
  boat.visible = true;
  boat.position.set(OCEAN_BOAT_POSITION.x, OCEAN_SURFACE_HEIGHT - 0.45, OCEAN_BOAT_POSITION.z);
  boat.rotation.set(0, OCEAN_BOAT_YAW, 0);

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
    fauna && life.jellyfish > 0 ? createOceanJellyfishSwarm(life.jellyfish) : null;
  let fish: OceanFishBoidsWorld | null = null;
  if (fauna && life.fish) {
    fish = createOceanFishBoids({
      renderer: options.renderer,
      groundY,
      worldYOffset: options.worldYOffset ?? 0,
      stageRadius: plazaRadius + 1,
      boundRadius: 20,
      swimHeight: [2.2, 7.5],
      fogColor: OCEAN_WATER_COLOR,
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
      // Half sunk in the sand drift: clams sit lower than the stones.
      const sink = item.kind === "clam" ? -0.12 : item.kind === "column" ? -0.08 : -0.05;
      object.position.set(spot.x, OCEAN_SAND_LEVEL + sink, spot.z);
      object.rotation.set(0, spot.yaw, 0);
    }
    const clam = edgeObjects.get(OCEAN_BUBBLE_CLAM_ID)!;
    bubbles.setSource(clam.position.x, clam.position.y + 0.3, clam.position.z);
  }

  function applyShadows(): void {
    const enabled = shadowsWanted && OCEAN_SUNLIGHT_TIERS[tier].shadows;
    sunlight.setShadows(enabled);
    floor.setShadows(enabled);
    edge.traverse((object) => {
      if (object instanceof Mesh) {
        object.castShadow = enabled;
        object.receiveShadow = true;
      }
    });
    for (const name of FIXED_SET) {
      const piece = authored.getObjectByName(name);
      piece?.traverse((object) => {
        if (object instanceof Mesh) object.castShadow = enabled && CASTS_SHADOW.has(name);
      });
    }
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
  root.add(ceiling.dome, ground, hemisphere);
  if (fish) root.add(fish.object);
  groundUniform.value = groundY;

  const cameraWorld = new Vector3();
  let clock = 0;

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
      // Above the surface the eye is in air: only the last twelve metres of
      // each sight line run through water, so the haze thins to match.
      const eyeHeight = cameraWorld.y - groundUniform.value;
      fog.density =
        eyeHeight > OCEAN_SURFACE_HEIGHT
          ? OCEAN_FOG_DENSITY * (OCEAN_SURFACE_HEIGHT / eyeHeight)
          : OCEAN_FOG_DENSITY;
      advanceOceanSurge(deltaSeconds, motion);
      sunlight.update(deltaSeconds, motion);
      ceiling.update(deltaSeconds, motion, camera);
      shafts.update(deltaSeconds, motion, cameraWorld);
      bubbles.update(deltaSeconds, motion);
      if (ray) {
        const at = oceanRayPosition(clock, motion);
        ray.position.set(at.x, at.y, at.z);
        ray.rotation.set(Math.sin(clock * 0.8) * 0.08 * motion, at.heading, 0);
      }
      particles?.update(deltaSeconds * motion);
      jellyfish?.update(deltaSeconds * motion);
      fish?.update(deltaSeconds * (motion > 0 ? 1 : 0), camera);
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
      for (const [mesh, material] of restoreMaterials) mesh.material = material;
      for (const [mesh, cast, receive] of restoreShadows) {
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
      }
      for (const [object, visible] of restoreVisible) object.visible = visible;
      for (const [object, position, scale, turn] of restoreTransforms) {
        object.rotation.y = turn;
        object.position.copy(position);
        object.scale.copy(scale);
      }
      set.remove(authored);
      floor.dispose();
      ceiling.dispose();
      sunlight.dispose();
      shafts.dispose();
      bubbles.dispose();
      particles?.dispose();
      jellyfish?.dispose();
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
