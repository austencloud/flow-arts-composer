import { BackgroundType } from "@austencloud/backgrounds";
import { Scene } from "three";

import {
  getAddedPerformerStageGrowth,
  getCanonicalPerformerStageBounds,
  getPerformerStageBounds,
} from "../../environments/domain/performer-stage-bounds";
import { getStageCoordinateFrame } from "../../environments/domain/stage-coordinate-frame";
import type { AutumnQualityTier } from "../../environments/scenes/autumn/quality/autumn-quality";

import {
  disposeAutumnEnvironmentAssets,
  loadAutumnEnvironmentAssets,
} from "../../environments/worlds/autumn/autumn-environment-assets";
import { createAutumnEnvironmentWorld } from "../../environments/worlds/autumn/autumn-environment-world";
import type {
  WorkerEnvironmentWorld,
  WorkerWorldContext,
} from "./worker-environment-world";

function absoluteAssetUrl(path: string): string {
  return new URL(path, globalThis.location.href).href;
}

function performerPositions(context: WorkerWorldContext) {
  return context.performers.map(({ position }) => ({
    x: position[0],
    z: position[2],
  }));
}

/**
 * The worker's quality tier decides whether the renderer draws shadows at
 * all; the clearing follows it so the low tier also drops its own extras.
 */
function tierFor(context: WorkerWorldContext): AutumnQualityTier {
  return context.renderer.shadowMap.enabled ? "high" : "low";
}

/** Worker lifecycle adapter around the shared Autumn clearing world. */
export async function createAutumnPrototypeWorld(
  context: WorkerWorldContext
): Promise<WorkerEnvironmentWorld> {
  const scene = new Scene();
  // Performers stand on the canonical deck height above their groundY; the
  // clearing moves up by the frame offset so its floor meets their soles.
  const { environmentYOffset } = getStageCoordinateFrame(
    BackgroundType.AUTUMN,
    true
  );
  const floorGroundY = (performers: WorkerWorldContext["performers"]) =>
    (performers[0]?.groundY ?? -1.5) + environmentYOffset;
  // The boarded floor grows with the cast, the way the other stages do.
  function stageWidth(performers: WorkerWorldContext["performers"]): number {
    const bounds = getPerformerStageBounds(
      performers.map(({ position }) => ({ x: position[0], z: position[2] }))
    );
    const canonical = getCanonicalPerformerStageBounds(performers.length);
    const radius =
      Math.max(bounds.radius, canonical.radius) +
      getAddedPerformerStageGrowth(performers.length);
    return radius * 2;
  }
  const assets = await loadAutumnEnvironmentAssets({
    renderer: context.renderer,
    resolveAssetUrl: absoluteAssetUrl,
    onEnvironmentProgress: (fraction) =>
      context.reportProgress("assets", fraction),
  });
  context.reportProgress("assets", 1);

  let tier = tierFor(context);
  const initialWidth = stageWidth(context.performers);
  const world = createAutumnEnvironmentWorld(
    {
      tier,
      groundY: floorGroundY(context.performers),
      stageWidth: initialWidth,
      stageDepth: initialWidth,
      stageZOffset: 0,
      showDirectionCues: true,
      performerPositions: performerPositions(context),
      motionScale: context.reducedMotion ? 0 : 1,
      active: true,
      renderer: context.renderer,
    },
    assets
  );
  scene.add(world.root);
  scene.fog = world.fog;
  scene.background = world.background;
  context.reportProgress("construct", 1);

  return {
    // The catalog owner widens WorkerEnvironmentKey in its own commit.
    environment: "autumn" as WorkerEnvironmentWorld["environment"],
    scene,
    useViewerBaseLighting: false,
    update(deltaSeconds, elapsedSeconds) {
      const nextTier = tierFor(context);
      if (nextTier !== tier) {
        tier = nextTier;
        world.setTier(tier);
      }
      world.update(deltaSeconds, elapsedSeconds, context.camera);
    },
    setPerformers(performers) {
      world.setGroundY(floorGroundY(performers));
      const width = stageWidth(performers);
      world.setStage(width, width, 0);
      world.setPerformers(
        performers.map(({ position }) => ({
          x: position[0],
          z: position[2],
        }))
      );
    },
    pointerMove(ndcX, ndcY) {
      return world.pointerMove(ndcX, ndcY);
    },
    pointerLeave() {
      world.pointerLeave();
    },
    dispose() {
      scene.remove(world.root);
      scene.fog = null;
      scene.background = null;
      world.dispose();
      disposeAutumnEnvironmentAssets(assets);
      scene.clear();
    },
  };
}
