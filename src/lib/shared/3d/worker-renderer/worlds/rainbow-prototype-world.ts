import { Scene } from "three";
import {
  createLoadedRainbowEnvironmentWorld,
  type PrideQualityTier,
} from "../../environments/worlds/rainbow/rainbow-environment-world";
import {
  getCanonicalPerformerStageBounds,
  getPerformerStageBounds,
  getAddedPerformerStageGrowth,
} from "../../environments/domain/performer-stage-bounds";
import { getStageCoordinateFrame } from "../../environments/domain/stage-coordinate-frame";
import { BackgroundType } from "@austencloud/backgrounds";
import type {
  WorkerEnvironmentWorld,
  WorkerWorldContext,
} from "./worker-environment-world";

/**
 * The worker's quality tier decides whether the renderer draws shadows at all;
 * the lakeside follows it, so the low tier also swaps the real mirror for the
 * mirrored copies.
 */
function tierFor(context: WorkerWorldContext): PrideQualityTier {
  return context.renderer.shadowMap.enabled ? "high" : "low";
}

export async function createRainbowPrototypeWorld(
  context: WorkerWorldContext
): Promise<WorkerEnvironmentWorld> {
  const scene = new Scene();
  let tier = tierFor(context);
  const environment = await createLoadedRainbowEnvironmentWorld({
    groundY: context.performers[0]?.groundY ?? -1.5,
    qualityTier: tier,
    reflectionResolution: tier === "high" ? 512 : 256,
    motionScale: context.reducedMotion ? 0 : 1,
    onProgress: (fraction) => context.reportProgress("assets", fraction),
  });
  function setPerformers(performers: WorkerWorldContext["performers"]) {
    const bounds = getPerformerStageBounds(
      performers.map(({ position }) => ({ x: position[0], z: position[2] }))
    );
    const canonical = getCanonicalPerformerStageBounds(performers.length);
    environment.setLayout(
      performers[0]?.groundY ?? -1.5,
      Math.max(bounds.radius, canonical.radius),
      getAddedPerformerStageGrowth(performers.length),
      getStageCoordinateFrame(BackgroundType.PRIDE, true).environmentYOffset
    );
  }
  setPerformers(context.performers);
  scene.add(environment.root);
  scene.fog = environment.fog;
  scene.background = environment.background;
  context.reportProgress("construct", 1);
  return {
    environment: "rainbow",
    scene,
    // The lakeside lights its performers with its own lamps.
    useViewerBaseLighting: false,
    setPerformers,
    update(deltaSeconds, elapsedSeconds) {
      const nextTier = tierFor(context);
      if (nextTier !== tier) {
        tier = nextTier;
        environment.setQualityTier(tier);
      }
      environment.update(deltaSeconds, elapsedSeconds, context.camera);
    },
    dispose() {
      scene.remove(environment.root);
      scene.fog = null;
      scene.background = null;
      environment.dispose();
      scene.clear();
    },
  };
}

export const RAINBOW_PROTOTYPE_CAMERA = {
  position: [0, 3.8, 19] as const,
  target: [0, 1.8, -1] as const,
  fov: 52,
};
