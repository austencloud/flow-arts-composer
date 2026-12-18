/**
 * Placements for a sequence opened from a share link.
 *
 * A share code carries only motions, so decodeSequence leaves every placement
 * null and derivePositionsForSequence fills them from the hand locations (a
 * placement is the pair of locations). The start placement has a third field,
 * gridPlacement, which Mirror, Flip and Swap read to move the start: if it
 * stays null the start of a shared sequence loses its placement and its
 * letter falls back to alpha on the first transform.
 *
 * Covers src/lib/shared/navigation/services/position-deriver.ts with the real
 * encoder in src/lib/shared/navigation/services/sequence-encoder.ts.
 */
import { describe, expect, it } from "vitest";
import { derivePositionsForSequence } from "./position-deriver";
import { decodeSequence, encodeSequence } from "./sequence-encoder";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  HandSide,
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  GridLocation,
  GridPlacement,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { createStepData } from "#lib/shared/foundation/domain/factories/create-step-data.js";
import { createSequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { createStartPlacementData } from "#lib/shared/create/factories/create-start-placement-data.js";
import {
  handSwapStartPlacement,
  mirrorStartPlacement,
} from "#lib/shared/create/services/start-placement-transforms.js";
import { Letter } from "#lib/shared/foundation/domain/models/letter.js";

const hold = (hand: HandSide, loc: GridLocation) =>
  createMotionData({
    hand,
    motionType: MotionType.STATIC,
    startLocation: loc,
    endLocation: loc,
    arrowLocation: loc,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.IN,
  });

const shift = (hand: HandSide, from: GridLocation, to: GridLocation) =>
  createMotionData({
    hand,
    motionType: MotionType.PRO,
    rotationDirection: RotationDirection.CLOCKWISE,
    startLocation: from,
    endLocation: to,
    arrowLocation: from,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.IN,
  });

// Gamma start: left hand at W, right at N (gamma1). One step: both hands
// shift clockwise a quarter, to N and E (gamma3).
function sharedGammaSequence() {
  const source = createSequenceData({
    id: "src",
    name: "src",
    steps: [
      createStepData({
        stepNumber: 1,
        startPlacement: GridPlacement.GAMMA1,
        endPlacement: GridPlacement.GAMMA3,
        motions: {
          [HandSide.LEFT]: shift(
            HandSide.LEFT,
            GridLocation.WEST,
            GridLocation.NORTH
          ),
          [HandSide.RIGHT]: shift(
            HandSide.RIGHT,
            GridLocation.NORTH,
            GridLocation.EAST
          ),
        },
      }),
    ],
    startPlacement: createStartPlacementData({
      letter: Letter.GAMMA,
      gridPlacement: GridPlacement.GAMMA1,
      startPlacement: GridPlacement.GAMMA1,
      endPlacement: GridPlacement.GAMMA1,
      motions: {
        [HandSide.LEFT]: hold(HandSide.LEFT, GridLocation.WEST),
        [HandSide.RIGHT]: hold(HandSide.RIGHT, GridLocation.NORTH),
      },
    }),
  });
  return decodeSequence(encodeSequence(source));
}

describe("derivePositionsForSequence on a decoded share link", () => {
  it("fills each step's placements from the hands", async () => {
    const derived = await derivePositionsForSequence(sharedGammaSequence());
    expect(derived.steps[0]!.startPlacement).toBe(GridPlacement.GAMMA1);
    expect(derived.steps[0]!.endPlacement).toBe(GridPlacement.GAMMA3);
  });

  it("gives the start placement all three placement fields", async () => {
    const start = (await derivePositionsForSequence(sharedGammaSequence()))
      .startPlacement!;
    expect(start.startPlacement).toBe(GridPlacement.GAMMA1);
    expect(start.endPlacement).toBe(GridPlacement.GAMMA1);
    expect(start.gridPlacement).toBe(GridPlacement.GAMMA1);
  });

  it("lets Mirror and Swap move the shared start to the right placement", async () => {
    const start = (await derivePositionsForSequence(sharedGammaSequence()))
      .startPlacement!;
    // Mirror W,N → E,N (gamma9); swap W,N → N,W (gamma15). Both stay gamma.
    const mirrored = mirrorStartPlacement(start);
    expect(mirrored.gridPlacement).toBe(GridPlacement.GAMMA9);
    expect(mirrored.letter).toBe(Letter.GAMMA);
    expect(handSwapStartPlacement(start).gridPlacement).toBe(
      GridPlacement.GAMMA15
    );
  });
});
