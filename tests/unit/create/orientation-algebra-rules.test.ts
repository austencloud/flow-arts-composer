/**
 * End-orientation math against the TKA orientation algebra.
 *
 * The rules come from the "orientation-algebra" and "layers" topics in
 * packages/domain/src/reference/domain-topics.ts (the text the Flow Arts MCP
 * serves), not from the calculator:
 *
 * - Pro and Static preserve orientation on even whole turns and reverse it on
 *   odd ones; Anti and Dash do the opposite. Reverse means in<->out and
 *   clock<->counter.
 * - Whole turns never change layer; half turns always do (radial <-> nonradial).
 * - Quarter turns land on the interradial orientations.
 *
 * The existing parity suite only proves the three calculator copies agree with
 * each other. This one proves they agree with the rules, then checks that the
 * Create transforms (mirror, flip, rotate, invert) leave every stored end
 * orientation where the rules put it. A wrong value here draws a prop facing
 * the wrong way on one step, and every later step inherits it.
 *
 * Covers src/lib/shared/pictograph/prop/services/orientation-calculator.ts and
 * src/lib/shared/create/services/sequence-transforms.ts.
 */
import { describe, expect, it } from "vitest";
import { calculateEndOrientation } from "#lib/shared/pictograph/prop/services/orientation-calculator.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  HandSide,
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  GridLocation,
  GridMode,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { createStepData } from "#lib/shared/foundation/domain/factories/create-step-data.js";
import { createSequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { IMotionQueryHandler } from "#lib/shared/foundation/services/data/data-contracts.js";
import {
  createStartPlacementFromBeatStart,
  flipSequence,
  invertSequence,
  mirrorSequence,
  rotateSequence,
  handSwapSequence,
  rewindSequence,
} from "#lib/shared/create/services/sequence-transforms.js";
import { getGridPlacementFromLocations } from "#lib/shared/pictograph/grid/services/grid-placement-deriver.js";

const CARDINAL = [
  Orientation.IN,
  Orientation.OUT,
  Orientation.CLOCK,
  Orientation.COUNTER,
] as const;
const REVERSE: Record<string, string> = {
  in: "out",
  out: "in",
  clock: "counter",
  counter: "clock",
};
const RADIAL = new Set(["in", "out"]);
const INTERRADIAL = new Set(["clockIn", "clockOut", "counterIn", "counterOut"]);

// One representative hand path for each motion type (diamond grid).
const PATH: Record<string, [GridLocation, GridLocation]> = {
  [MotionType.PRO]: [GridLocation.NORTH, GridLocation.EAST],
  [MotionType.ANTI]: [GridLocation.NORTH, GridLocation.EAST],
  [MotionType.DASH]: [GridLocation.NORTH, GridLocation.SOUTH],
  [MotionType.STATIC]: [GridLocation.NORTH, GridLocation.NORTH],
};

function endOf(
  motionType: string,
  turns: number,
  startOrientation: string,
  rotationDirection: string = RotationDirection.CLOCKWISE
) {
  const [startLocation, endLocation] = PATH[motionType]!;
  return calculateEndOrientation(
    createMotionData({
      motionType: motionType as MotionType,
      turns,
      rotationDirection: rotationDirection as RotationDirection,
      startLocation,
      endLocation,
      startOrientation: startOrientation as Orientation,
    }),
    HandSide.LEFT
  ) as string;
}

describe("whole-turn parity", () => {
  const preservesOnEven = [MotionType.PRO, MotionType.STATIC];
  const reversesOnEven = [MotionType.ANTI, MotionType.DASH];

  for (const motionType of [...preservesOnEven, ...reversesOnEven]) {
    for (const turns of [0, 1, 2, 3]) {
      for (const start of CARDINAL) {
        // Dash and static at 0 turns carry no rotation direction.
        const dir =
          turns === 0 &&
          (motionType === MotionType.DASH || motionType === MotionType.STATIC)
            ? RotationDirection.NO_ROTATION
            : RotationDirection.CLOCKWISE;
        const even = turns % 2 === 0;
        const preserves = preservesOnEven.includes(motionType as never)
          ? even
          : !even;
        it(`${motionType} ${turns} turns from ${start}`, () => {
          expect(endOf(motionType, turns, start, dir)).toBe(
            preserves ? start : REVERSE[start]
          );
        });
      }
    }
  }
});

describe("half turns change layer, whole turns never do", () => {
  for (const motionType of [
    MotionType.PRO,
    MotionType.ANTI,
    MotionType.DASH,
    MotionType.STATIC,
  ]) {
    for (const start of CARDINAL) {
      for (const dir of [
        RotationDirection.CLOCKWISE,
        RotationDirection.COUNTER_CLOCKWISE,
      ]) {
        it(`${motionType} ${dir} from ${start}`, () => {
          for (const turns of [0.5, 1.5, 2.5]) {
            const end = endOf(motionType, turns, start, dir);
            expect(CARDINAL as readonly string[]).toContain(end);
            expect(RADIAL.has(end)).toBe(!RADIAL.has(start));
          }
          // Opposite spin directions land on opposite sides.
          const other =
            dir === RotationDirection.CLOCKWISE
              ? RotationDirection.COUNTER_CLOCKWISE
              : RotationDirection.CLOCKWISE;
          expect(endOf(motionType, 0.5, start, other)).toBe(
            REVERSE[endOf(motionType, 0.5, start, dir)]
          );
        });
      }
    }
  }
});

describe("quarter turns land on interradial orientations", () => {
  for (const motionType of [MotionType.PRO, MotionType.ANTI]) {
    for (const start of CARDINAL) {
      it(`${motionType} from ${start}`, () => {
        for (const turns of [0.25, 0.75, 1.25]) {
          expect(INTERRADIAL.has(endOf(motionType, turns, start))).toBe(true);
        }
      });
    }
  }
});

// ---------------------------------------------------------------------------
// Transforms keep stored orientations on the algebra.
// ---------------------------------------------------------------------------

const noLetters = {
  findLetterByMotionConfiguration: async () => null,
} as unknown as IMotionQueryHandler;

type HandSpec = {
  motionType: MotionType;
  from: GridLocation;
  to: GridLocation;
  turns: number;
  dir: RotationDirection;
};

// Builds a sequence whose orientations chain from a start orientation through
// the algebra, so the fixture is valid before any transform runs.
function buildSequence(
  steps: Array<{ left: HandSpec; right: HandSpec }>,
  startOri: { left: Orientation; right: Orientation }
): SequenceData {
  let leftOri: string = startOri.left;
  let rightOri: string = startOri.right;
  const built = steps.map((spec, i) => {
    const motion = (s: HandSpec, ori: string, hand: HandSide) => {
      const m = createMotionData({
        motionType: s.motionType,
        startLocation: s.from,
        endLocation: s.to,
        arrowLocation: s.from,
        turns: s.turns,
        rotationDirection: s.dir,
        startOrientation: ori as Orientation,
        hand,
      });
      return { ...m, endOrientation: calculateEndOrientation(m, hand) };
    };
    const left = motion(spec.left, leftOri, HandSide.LEFT);
    const right = motion(spec.right, rightOri, HandSide.RIGHT);
    leftOri = left.endOrientation;
    rightOri = right.endOrientation;
    return createStepData({
      stepNumber: i + 1,
      startPlacement: getGridPlacementFromLocations(
        left.startLocation,
        right.startLocation
      ),
      endPlacement: getGridPlacementFromLocations(
        left.endLocation,
        right.endLocation
      ),
      motions: { [HandSide.LEFT]: left, [HandSide.RIGHT]: right },
    });
  });
  return createSequenceData({
    id: "seq",
    name: "fixture",
    word: "",
    gridMode: GridMode.DIAMOND,
    steps: built,
    startPlacement: createStartPlacementFromBeatStart(built[0]!),
  });
}

// A Level 3 sequence: half turns put both props nonradial, then a pro and an
// anti shift with whole and zero turns carry the clock/counter orientations on.
const LEVEL_3 = buildSequence(
  [
    {
      left: {
        motionType: MotionType.PRO,
        from: GridLocation.SOUTH,
        to: GridLocation.WEST,
        turns: 0.5,
        dir: RotationDirection.CLOCKWISE,
      },
      right: {
        motionType: MotionType.ANTI,
        from: GridLocation.NORTH,
        to: GridLocation.EAST,
        turns: 0.5,
        dir: RotationDirection.COUNTER_CLOCKWISE,
      },
    },
    {
      left: {
        motionType: MotionType.PRO,
        from: GridLocation.WEST,
        to: GridLocation.NORTH,
        turns: 0,
        dir: RotationDirection.CLOCKWISE,
      },
      right: {
        motionType: MotionType.ANTI,
        from: GridLocation.EAST,
        to: GridLocation.SOUTH,
        turns: 1,
        dir: RotationDirection.COUNTER_CLOCKWISE,
      },
    },
    {
      left: {
        motionType: MotionType.ANTI,
        from: GridLocation.NORTH,
        to: GridLocation.EAST,
        turns: 0,
        dir: RotationDirection.COUNTER_CLOCKWISE,
      },
      right: {
        motionType: MotionType.PRO,
        from: GridLocation.SOUTH,
        to: GridLocation.WEST,
        turns: 1.5,
        dir: RotationDirection.CLOCKWISE,
      },
    },
  ],
  { left: Orientation.IN, right: Orientation.IN }
);

function expectOnTheAlgebra(sequence: SequenceData) {
  for (const hand of [HandSide.LEFT, HandSide.RIGHT]) {
    let previousEnd: string | null = null;
    for (const step of sequence.steps) {
      const m = step.motions[hand]!;
      if (previousEnd !== null) {
        expect(
          m.startOrientation,
          `step ${step.stepNumber} ${hand} start`
        ).toBe(previousEnd);
      }
      expect(m.endOrientation, `step ${step.stepNumber} ${hand} end`).toBe(
        calculateEndOrientation(m, hand)
      );
      previousEnd = m.endOrientation;
    }
  }
}

describe("Create transforms keep stored orientations on the algebra", () => {
  it("the fixture itself is valid and reaches clock/counter", () => {
    expectOnTheAlgebra(LEVEL_3);
    const oris = LEVEL_3.steps.flatMap((s) => [
      s.motions.left!.endOrientation,
      s.motions.right!.endOrientation,
    ]);
    expect(oris.some((o) => !RADIAL.has(o))).toBe(true);
  });

  it("mirror", async () => {
    expectOnTheAlgebra(await mirrorSequence(LEVEL_3, noLetters));
  });

  it("flip", async () => {
    expectOnTheAlgebra(await flipSequence(LEVEL_3, noLetters));
  });

  it("rotate 90° and 45°", async () => {
    expectOnTheAlgebra(await rotateSequence(LEVEL_3, 2, noLetters));
    expectOnTheAlgebra(await rotateSequence(LEVEL_3, 1, noLetters));
  });

  it("invert", async () => {
    expectOnTheAlgebra(await invertSequence(LEVEL_3, noLetters));
  });

  it("mirror and flip turn clock into counter, rotation keeps it", async () => {
    const firstEnd = (s: SequenceData) =>
      s.steps[0]!.motions.left!.endOrientation;
    const original = firstEnd(LEVEL_3);
    expect(RADIAL.has(original)).toBe(false);
    expect(firstEnd(await mirrorSequence(LEVEL_3, noLetters))).toBe(
      REVERSE[original]
    );
    expect(firstEnd(await flipSequence(LEVEL_3, noLetters))).toBe(
      REVERSE[original]
    );
    expect(firstEnd(await rotateSequence(LEVEL_3, 2, noLetters))).toBe(
      original
    );
  });
});

describe("a sequence that starts nonradial", () => {
  const STARTS_CLOCK = buildSequence(
    LEVEL_3.steps.map((s) => ({
      left: {
        motionType: s.motions.left!.motionType,
        from: s.motions.left!.startLocation,
        to: s.motions.left!.endLocation,
        turns: s.motions.left!.turns as number,
        dir: s.motions.left!.rotationDirection,
      },
      right: {
        motionType: s.motions.right!.motionType,
        from: s.motions.right!.startLocation,
        to: s.motions.right!.endLocation,
        turns: s.motions.right!.turns as number,
        dir: s.motions.right!.rotationDirection,
      },
    })),
    { left: Orientation.CLOCK, right: Orientation.IN }
  );

  it("mirrors its start placement from clock to counter and stays on the algebra", async () => {
    const mirrored = await mirrorSequence(STARTS_CLOCK, noLetters);
    expect(mirrored.startPlacement?.motions.left?.endOrientation).toBe(
      Orientation.COUNTER
    );
    expect(mirrored.steps[0]!.motions.left!.startOrientation).toBe(
      Orientation.COUNTER
    );
    expectOnTheAlgebra(mirrored);
    expectOnTheAlgebra(await flipSequence(STARTS_CLOCK, noLetters));
  });
});

describe("Rewind and Swap keep orientations on the algebra", () => {
  it("rewinding both hands plays the chain backwards from the old end", async () => {
    const rewound = await rewindSequence(LEVEL_3, noLetters);
    expectOnTheAlgebra(rewound);
    const lastForward = LEVEL_3.steps[LEVEL_3.steps.length - 1]!;
    for (const hand of [HandSide.LEFT, HandSide.RIGHT]) {
      // The rewound start holds where the forward run ended.
      expect(rewound.startPlacement?.motions[hand]?.endOrientation).toBe(
        lastForward.motions[hand]!.endOrientation
      );
      expect(rewound.steps[0]!.motions[hand]!.startOrientation).toBe(
        lastForward.motions[hand]!.endOrientation
      );
      // And ends where the forward run started.
      expect(
        rewound.steps[rewound.steps.length - 1]!.motions[hand]!.endOrientation
      ).toBe(LEVEL_3.steps[0]!.motions[hand]!.startOrientation);
    }
  });

  it("rewinding one hand keeps both hands chained", async () => {
    for (const hand of ["left", "right"] as const) {
      expectOnTheAlgebra(await rewindSequence(LEVEL_3, noLetters, hand));
    }
  });

  it("swapping hands keeps each path's orientations", () => {
    const swapped = handSwapSequence(LEVEL_3);
    expectOnTheAlgebra(swapped);
    expect(swapped.steps[0]!.motions.left!.endOrientation).toBe(
      LEVEL_3.steps[0]!.motions.right!.endOrientation
    );
  });
});
