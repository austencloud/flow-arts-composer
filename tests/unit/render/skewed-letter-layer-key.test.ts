import { describe, expect, it } from "vitest";

import { deriveTKALayerKey } from "#lib/shared/render/services/layer-key-deriver.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  GridLocation,
  GridMode,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  HandSide,
  MotionType,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { Letter } from "#lib/shared/foundation/domain/models/letter.js";

// The letter layer is kept and reused for every step with the same letter.
// A step in the skewed frame draws its letter in braces, so it must never
// share that picture with the plain letter, in either direction.

type Points = readonly [GridLocation, GridLocation];

function step(left: Points, right: Points, rightVisible = true) {
  const motion = (hand: HandSide, [from, to]: Points, isVisible: boolean) =>
    createMotionData({
      hand,
      motionType: hand === HandSide.LEFT ? MotionType.PRO : MotionType.ANTI,
      rotationDirection: RotationDirection.CLOCKWISE,
      startLocation: from,
      endLocation: to,
      gridMode: GridMode.DIAMOND,
      isVisible,
    });
  return {
    id: "step",
    letter: Letter.U,
    motions: {
      left: motion(HandSide.LEFT, left, true),
      right: motion(HandSide.RIGHT, right, rightVisible),
    },
  };
}

const { NORTH, NORTHEAST, EAST, SOUTH, SOUTHEAST, SOUTHWEST, WEST, NORTHWEST } =
  GridLocation;
const key = (data: ReturnType<typeof step>) =>
  deriveTKALayerKey(data as never, "(s, 0, 0)", { size: 240, darkMode: true });

const diamond = step([SOUTH, WEST], [EAST, SOUTH]);
const box = step([SOUTHWEST, NORTHWEST], [SOUTHEAST, SOUTHWEST]);
const skewed = step([SOUTHWEST, NORTHWEST], [EAST, SOUTH]);

describe("the kept letter picture of a skewed step", () => {
  it("is not the plain letter's", () => {
    expect(key(skewed)).not.toBe(key(diamond));
  });

  it("covers the step that enters the skewed frame and the one that leaves it", () => {
    const enters = step([NORTH, SOUTHEAST], [WEST, NORTH]);
    const leaves = step([NORTHEAST, SOUTH], [NORTH, EAST]);
    expect(key(enters)).toBe(key(skewed));
    expect(key(leaves)).toBe(key(skewed));
  });

  it("leaves every Level 1 to 3 key as it was", () => {
    expect(key(diamond)).toBe("tka:-u75mmf");
    expect(key(box)).toBe(key(diamond));
  });

  it("does not read a hidden hand as skewed", () => {
    expect(key(step([SOUTHWEST, NORTHWEST], [NORTH, NORTH], false))).toBe(
      key(step([SOUTH, WEST], [NORTH, NORTH], false))
    );
  });
});
