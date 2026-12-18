/**
 * Placement tables against grid geometry.
 *
 * A placement is the pair of hand locations (blue/left, red/right). Its family
 * comes from how far apart the hands are on the eight-point grid: opposite
 * (180°) is alpha, together (0°) is beta, a quarter apart (90°) is gamma, and
 * the skewed pairs are zeta (135°) and eta (45°). Mirror, flip and swap are
 * geometric moves on those locations, so every lookup table that shortcuts
 * them must agree with doing the move on the two hands and re-reading the
 * placement. A typo in one of the 72 rows shows a plausible but wrong start
 * placement and letter after the user taps Mirror, Flip or Swap.
 *
 * Covers src/lib/shared/create/domain/strict-loop-placement-maps.ts,
 * src/lib/shared/pictograph/grid/services/grid-placement-deriver.ts and
 * src/lib/shared/create/services/start-placement-transforms.ts.
 */
import { describe, expect, it } from "vitest";
import {
  GridLocation,
  GridPlacement,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  getGridLocationsFromPlacement,
  getGridPlacementFromLocations,
} from "#lib/shared/pictograph/grid/services/grid-placement-deriver.js";
import {
  HORIZONTAL_MIRROR_LOCATION_MAP,
  HORIZONTAL_MIRROR_PLACEMENT_MAP,
  SWAPPED_PLACEMENT_MAP,
  VERTICAL_MIRROR_LOCATION_MAP,
  VERTICAL_MIRROR_PLACEMENT_MAP,
} from "#lib/shared/create/domain/strict-loop-placement-maps.js";
import {
  flipStartPlacement,
  handSwapStartPlacement,
  mirrorStartPlacement,
  rotateStartPlacement,
} from "#lib/shared/create/services/start-placement-transforms.js";
import { createStartPlacementData } from "#lib/shared/create/factories/create-start-placement-data.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  HandSide,
  MotionType,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { Letter } from "#lib/shared/foundation/domain/models/letter.js";

// Compass angle of each perimeter point, clockwise from north.
const ANGLE: Record<string, number> = {
  [GridLocation.NORTH]: 0,
  [GridLocation.NORTHEAST]: 45,
  [GridLocation.EAST]: 90,
  [GridLocation.SOUTHEAST]: 135,
  [GridLocation.SOUTH]: 180,
  [GridLocation.SOUTHWEST]: 225,
  [GridLocation.WEST]: 270,
  [GridLocation.NORTHWEST]: 315,
};
const PERIMETER = Object.keys(ANGLE) as GridLocation[];

const FAMILY_BY_SEPARATION: Record<number, string> = {
  0: "beta",
  45: "eta",
  90: "gamma",
  135: "zeta",
  180: "alpha",
};

function separation(a: GridLocation, b: GridLocation): number {
  const d = Math.abs(ANGLE[a]! - ANGLE[b]!) % 360;
  return d > 180 ? 360 - d : d;
}

// Mirror across the north-south line, flip across the east-west line, and
// rotate clockwise, computed from angles rather than read from any table.
function locationAt(angle: number): GridLocation {
  const a = ((angle % 360) + 360) % 360;
  return PERIMETER.find((loc) => ANGLE[loc] === a)!;
}
const mirrorLoc = (l: GridLocation) => locationAt(360 - ANGLE[l]!);
const flipLoc = (l: GridLocation) => locationAt(180 - ANGLE[l]!);
const rotateLoc = (l: GridLocation, eighths: number) =>
  locationAt(ANGLE[l]! + eighths * 45);

const ALL_PAIRS = PERIMETER.flatMap((left) =>
  PERIMETER.map((right) => [left, right] as const)
);

describe("placement family follows hand separation", () => {
  it.each(ALL_PAIRS)("%s + %s", (left, right) => {
    const placement = getGridPlacementFromLocations(left, right);
    expect(String(placement)).toMatch(
      new RegExp(`^${FAMILY_BY_SEPARATION[separation(left, right)]}\\d+$`)
    );
    expect(getGridLocationsFromPlacement(placement)).toEqual([left, right]);
  });

  it("gives all 64 perimeter pairs their own placement", () => {
    const seen = new Set(
      ALL_PAIRS.map(([l, r]) => getGridPlacementFromLocations(l, r))
    );
    expect(seen.size).toBe(64);
  });
});

describe("location mirror tables match the compass", () => {
  it.each(PERIMETER)("%s", (loc) => {
    expect(VERTICAL_MIRROR_LOCATION_MAP[loc]).toBe(mirrorLoc(loc));
    expect(HORIZONTAL_MIRROR_LOCATION_MAP[loc]).toBe(flipLoc(loc));
  });
});

describe("placement tables match moving both hands", () => {
  it.each(ALL_PAIRS)("%s + %s", (left, right) => {
    const placement = getGridPlacementFromLocations(left, right);

    expect(VERTICAL_MIRROR_PLACEMENT_MAP[placement]).toBe(
      getGridPlacementFromLocations(mirrorLoc(left), mirrorLoc(right))
    );
    expect(HORIZONTAL_MIRROR_PLACEMENT_MAP[placement]).toBe(
      getGridPlacementFromLocations(flipLoc(left), flipLoc(right))
    );
    // Swap trades which hand holds which point.
    expect(SWAPPED_PLACEMENT_MAP[placement]).toBe(
      getGridPlacementFromLocations(right, left)
    );
  });
});

const STATIC_LETTER: Record<string, Letter> = {
  alpha: Letter.ALPHA,
  beta: Letter.BETA,
  gamma: Letter.GAMMA,
  zeta: Letter.ZETA,
  eta: Letter.ETA,
};

// Static start placement with each hand resting at its location.
function startAt(left: GridLocation, right: GridLocation) {
  const placement = getGridPlacementFromLocations(left, right);
  const still = (loc: GridLocation, hand: HandSide) =>
    createMotionData({
      motionType: MotionType.STATIC,
      startLocation: loc,
      endLocation: loc,
      arrowLocation: loc,
      hand,
    });
  return createStartPlacementData({
    letter: STATIC_LETTER[String(placement).replace(/\d+$/, "")],
    gridPlacement: placement,
    startPlacement: placement,
    endPlacement: placement,
    motions: {
      [HandSide.LEFT]: still(left, HandSide.LEFT),
      [HandSide.RIGHT]: still(right, HandSide.RIGHT),
    },
  });
}

// A start placement holds still, so its start, end and grid placement are one
// placement, and its letter is that placement's static letter.
function expectConsistentStart(
  start: ReturnType<typeof startAt>,
  left: GridLocation,
  right: GridLocation
) {
  const expected = getGridPlacementFromLocations(left, right);
  expect(start.motions[HandSide.LEFT]?.startLocation).toBe(left);
  expect(start.motions[HandSide.RIGHT]?.startLocation).toBe(right);
  expect(start.gridPlacement).toBe(expected);
  expect(start.startPlacement).toBe(expected);
  expect(start.endPlacement).toBe(expected);
  const family = String(expected).replace(/\d+$/, "");
  expect(start.letter).toBe(STATIC_LETTER[family]);
}

describe("start placement transforms keep every placement field in step", () => {
  it.each(ALL_PAIRS)("%s + %s", (left, right) => {
    const start = startAt(left, right);

    expectConsistentStart(
      mirrorStartPlacement(start),
      mirrorLoc(left),
      mirrorLoc(right)
    );
    expectConsistentStart(
      flipStartPlacement(start),
      flipLoc(left),
      flipLoc(right)
    );
    expectConsistentStart(handSwapStartPlacement(start), right, left);
    for (const eighths of [1, 2, 4, -1]) {
      expectConsistentStart(
        rotateStartPlacement(start, eighths),
        rotateLoc(left, eighths),
        rotateLoc(right, eighths)
      );
    }
    // One hand only: the other stays put.
    expectConsistentStart(
      mirrorStartPlacement(start, "left"),
      mirrorLoc(left),
      right
    );
    expectConsistentStart(
      rotateStartPlacement(start, 2, "right"),
      left,
      rotateLoc(right, 2)
    );
  });
});

describe("mirror, flip and swap undo themselves", () => {
  it.each(Object.values(GridPlacement).filter((p) => !/^(tau|terra)/.test(p)))(
    "%s",
    (placement) => {
      const p = placement as GridPlacement;
      expect(
        VERTICAL_MIRROR_PLACEMENT_MAP[VERTICAL_MIRROR_PLACEMENT_MAP[p]]
      ).toBe(p);
      expect(
        HORIZONTAL_MIRROR_PLACEMENT_MAP[HORIZONTAL_MIRROR_PLACEMENT_MAP[p]]
      ).toBe(p);
      expect(SWAPPED_PLACEMENT_MAP[SWAPPED_PLACEMENT_MAP[p]]).toBe(p);
    }
  );
});
