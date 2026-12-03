import { BackgroundType } from "@austencloud/backgrounds";
import { Group, Raycaster, Scene, Vector2, Vector3 } from "three";
import {
  getAddedPerformerStageGrowth,
  getCanonicalPerformerStageBounds,
  getPerformerStageBounds,
} from "../../environments/domain/performer-stage-bounds";
import { getStageCoordinateFrame } from "../../environments/domain/stage-coordinate-frame";
import {
  createOceanEnvironmentWorld,
  type OceanWorldTier,
} from "../../environments/worlds/ocean/ocean-environment-world";
import type {
  WorkerEnvironmentWorld,
  WorkerWorldContext,
} from "./worker-environment-world";

/**
 * The worker's quality tier decides whether the renderer draws shadows at
 * all; the plaza follows it, so the low tier also drops its fauna.
 */
function tierFor(context: WorkerWorldContext): OceanWorldTier {
  return context.renderer.shadowMap.enabled ? "ultra" : "low";
}

/** Worker lifecycle adapter around the shared Ocean world (the sunken plaza). */
export async function createOceanPrototypeWorld(
  context: WorkerWorldContext
): Promise<WorkerEnvironmentWorld> {
  context.reportProgress("construct", 0.02);
  // Performers stand on the canonical deck height above their groundY; the
  // plaza moves by the frame offset so its slabs meet their soles.
  const { environmentYOffset } = getStageCoordinateFrame(BackgroundType.OCEAN, true);
  const scene = new Scene();
  const frame = new Group();
  frame.name = "OceanFrame";
  frame.position.y = environmentYOffset;
  scene.add(frame);

  function stageBounds(performers: WorkerWorldContext["performers"]) {
    const bounds = getPerformerStageBounds(
      performers.map(({ position }) => ({ x: position[0], z: position[2] }))
    );
    const canonical = getCanonicalPerformerStageBounds(performers.length);
    return {
      radius: Math.max(bounds.radius, canonical.radius),
      growth: getAddedPerformerStageGrowth(performers.length),
    };
  }

  const initial = stageBounds(context.performers);
  const world = await createOceanEnvironmentWorld({
    renderer: context.renderer,
    groundY: context.performers[0]?.groundY ?? -1.5,
    worldYOffset: environmentYOffset,
    stageRadius: initial.radius,
    stageRadiusGrowth: initial.growth,
    motionScale: context.reducedMotion ? 0 : 1,
    tier: tierFor(context),
    onAssetProgress: (fraction) => context.reportProgress("assets", fraction),
  });
  context.reportProgress("assets", 1);
  frame.add(world.root);
  scene.fog = world.fog;
  scene.background = world.fog.color;
  context.reportProgress("construct", 1);

  const cursorRay = {
    origin: new Vector3(),
    dir: new Vector3(0, 0, -1),
    active: false,
  };
  world.setCursorRay(cursorRay);
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  function aim(ndcX: number, ndcY: number): void {
    pointer.set(ndcX, ndcY);
    raycaster.setFromCamera(pointer, context.camera);
    cursorRay.origin.copy(raycaster.ray.origin);
    cursorRay.dir.copy(raycaster.ray.direction);
    cursorRay.active = true;
  }

  return {
    environment: "ocean",
    scene,
    useViewerBaseLighting: false,
    update(deltaSeconds) {
      world.update(deltaSeconds, context.camera);
    },
    setPerformers(performers) {
      world.setGroundY(performers[0]?.groundY ?? -1.5);
      const next = stageBounds(performers);
      world.setStageBounds(next.radius, next.growth);
    },
    pointerMove(ndcX, ndcY) {
      aim(ndcX, ndcY);
      return world.jellyfish?.hoverAt(ndcX, ndcY, context.camera) ?? false;
    },
    pointerLeave() {
      cursorRay.active = false;
    },
    pointerDown(ndcX, ndcY) {
      aim(ndcX, ndcY);
      return world.jellyfish?.interactAt(ndcX, ndcY, context.camera) ?? null;
    },
    dispose() {
      frame.remove(world.root);
      if (scene.fog === world.fog) scene.fog = null;
      scene.background = null;
      world.dispose();
      scene.clear();
    },
  };
}

export const OCEAN_PROTOTYPE_CAMERA = {
  position: [0, 4.5, 19] as const,
  target: [0, 1.6, -2] as const,
  fov: 46,
};
