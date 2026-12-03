import { BackgroundType } from "@austencloud/backgrounds";
import { Scene } from "three";
import { QualityTier } from "../../effects/types";
import {
  getAddedPerformerStageGrowth,
  getCanonicalPerformerStageBounds,
  getPerformerStageBounds,
} from "../../environments/domain/performer-stage-bounds";
import { getStageCoordinateFrame } from "../../environments/domain/stage-coordinate-frame";
import { createLoadedEmberEnvironmentWorld } from "../../environments/worlds/ember/ember-environment-world";
import type {
  WorkerEnvironmentWorld,
  WorkerWorldContext,
} from "./worker-environment-world";

export type EmberPrototypeWorld = Omit<
  WorkerEnvironmentWorld,
  "environment"
> & { environment: "ember" };

/** Worker lifecycle adapter around the exact production Ember world owner. */
export async function createEmberPrototypeWorld(
  context: WorkerWorldContext
): Promise<EmberPrototypeWorld> {
  context.reportProgress("construct", 0.02);
  // Performers stand on the canonical deck height above their groundY; the
  // shelf moves up by the same frame offset, so the column tops meet their soles.
  const { environmentYOffset } = getStageCoordinateFrame(BackgroundType.EMBER, true);
  const shelfGroundY = (performers: WorkerWorldContext["performers"]) =>
    (performers[0]?.groundY ?? -1.5) + environmentYOffset;
  const scene = new Scene();
  const environment = await createLoadedEmberEnvironmentWorld({
    renderer: context.renderer,
    groundY: shelfGroundY(context.performers),
    stageRadius: 3,
    // The worker's quality tier decides whether the renderer draws shadows
    // (applyQualityTier); the low tier builds the lighter shelf without them,
    // as Autumn does.
    qualityTier: context.renderer.shadowMap.enabled ? QualityTier.HIGH : QualityTier.LOW,
    shadows: context.renderer.shadowMap.enabled,
    reducedMotion: context.reducedMotion ?? false,
    onProgress: (fraction) => context.reportProgress("assets", fraction),
  });
  // The shelf grows with the cast, the way the other stages do.
  function setPerformers(performers: WorkerWorldContext["performers"]): void {
    const bounds = getPerformerStageBounds(
      performers.map(({ position }) => ({ x: position[0], z: position[2] }))
    );
    const canonical = getCanonicalPerformerStageBounds(performers.length);
    environment.setGroundY(shelfGroundY(performers));
    environment.setStageBounds(
      Math.max(bounds.radius, canonical.radius),
      getAddedPerformerStageGrowth(performers.length)
    );
  }
  setPerformers(context.performers);
  scene.add(environment.root);
  scene.fog = environment.fog;
  scene.background = environment.background;
  context.reportProgress("construct", 1);

  return {
    environment: "ember" as EmberPrototypeWorld["environment"],
    scene,
    useViewerBaseLighting: false,
    update(deltaSeconds, elapsedSeconds) {
      environment.update(deltaSeconds, elapsedSeconds, context.camera);
    },
    setPerformers,
    dispose() {
      scene.remove(environment.root);
      if (scene.fog === environment.fog) scene.fog = null;
      if (scene.background === environment.background) scene.background = null;
      environment.dispose();
      scene.clear();
    },
  };
}
