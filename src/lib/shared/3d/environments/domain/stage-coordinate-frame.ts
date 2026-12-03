import { BackgroundType } from "@austencloud/backgrounds";
import { STAGE } from "@austencloud/scene-3d/worker";

export interface StageCoordinateFrame {
  performerAnchorY: number;
  nativeSurfaceY: number;
  environmentYOffset: number;
}

/**
 * Performer rigs live in one world frame. Environments move to meet this
 * anchor, so changing the scenery cannot move a performance that is already
 * playing.
 */
export const CANONICAL_PERFORMER_ANCHOR_Y = STAGE.STAGE_DECK_HEIGHT;

/**
 * Height of the surface that currently supports the performer in each scene's
 * authored local coordinates. These values used to move the performer itself.
 */
export function getNativeStageSurfaceY(
  backgroundType: BackgroundType,
  stageEnabled: boolean
): number {
  switch (backgroundType) {
    // Every scene that renders the canonical <Stage3D> belongs on this branch.
    // Its native performer surface is the deck top, not the terrain underneath
    // it. Declaring the terrain, or an older platform height, offsets the whole
    // scene by the difference and leaves the performer's feet in the planks.
    case BackgroundType.BLOSSOM:
      return STAGE.STAGE_DECK_HEIGHT;
    case BackgroundType.FOREST:
      // The clearing's packed-earth floor, no deck
      // (FOREST_FLOOR_TOP in worlds/forest/forest-clearing-floor.ts).
      return 0.02;
    case BackgroundType.AUTUMN:
      // The clearing's weathered floor, set flush into the ground
      // (AUTUMN_FLOOR_TOP in worlds/autumn/autumn-floor.ts).
      return 0.035;
    case BackgroundType.COSMIC:
      // The Moon outpost's landing pad top (its flattened apron, authored just
      // under the regolith's zero). The old 0.4 platform left the performer
      // half a metre above the pad and its sun shadow detached from the feet.
      return -0.02;
    case BackgroundType.WINTER:
      // The pond's ice top (WINTER_ICE_TOP in worlds/winter/winter-pond-layout.ts),
      // laid flush with the snow. The old 0.45 was the raised slate court.
      return 0;
    case BackgroundType.OCEAN:
      // The sunken plaza's slabs (OCEAN_PLAZA_TOP in
      // worlds/ocean/ocean-plaza-layout.ts). The old dais stood the cast
      // 2.5 m up on a platform; the plaza is the floor itself.
      return 0;
    case BackgroundType.EMBER:
      // The basalt shelf's column tops (worlds/ember/ember-shelf-layout.ts).
      // The old 0.5 was the retired obsidian platform's height.
      return 0;
    case BackgroundType.PRIDE:
      return 0.4;
    case BackgroundType.CELESTIAL:
      // Olive Cloudbreak owns a raised dry terrace. Moving the environment by
      // this authored surface height keeps every performer's feet on its top.
      return 0.225;
    case BackgroundType.VOID:
      return 0.35;
    default:
      return 0;
  }
}

export function getStageCoordinateFrame(
  backgroundType: BackgroundType,
  stageEnabled: boolean
): StageCoordinateFrame {
  return stageCoordinateFrameForSurface(
    getNativeStageSurfaceY(backgroundType, stageEnabled)
  );
}

/** The frame for a scene whose performer surface sits at `nativeSurfaceY`. */
export function stageCoordinateFrameForSurface(
  nativeSurfaceY: number
): StageCoordinateFrame {
  return {
    performerAnchorY: CANONICAL_PERFORMER_ANCHOR_Y,
    nativeSurfaceY,
    environmentYOffset: CANONICAL_PERFORMER_ANCHOR_Y - nativeSurfaceY,
  };
}

export function isRenderable3DEnvironment(
  backgroundType: BackgroundType
): boolean {
  switch (backgroundType) {
    case BackgroundType.FOREST:
    case BackgroundType.AUTUMN:
    case BackgroundType.COSMIC:
    case BackgroundType.WINTER:
    case BackgroundType.OCEAN:
    case BackgroundType.EMBER:
    case BackgroundType.BLOSSOM:
    case BackgroundType.PRIDE:
    case BackgroundType.CELESTIAL:
    case BackgroundType.VOID:
      return true;
    default:
      return false;
  }
}
