import { describe, expect, it } from "vitest";
import {
  recipe,
  type LoopChange,
} from "#lib/features/create/loop/domain/loop-recipe.js";
import type { MadeLoop } from "#lib/features/create/loop/services/loop-step-workshop.js";
import {
  carryTurnChange,
  changedTurn,
} from "#lib/features/create/loop/services/loop-turn-carry.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import {
  HandSide,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import {
  SEEDS,
  facingByHand,
  flipByHand,
  ownSteps,
  realWorkshop,
  turnByHand,
  turnsLine,
  withGridIds,
} from "./loop-engine-fixtures";

const workshop = realWorkshop();
const { LEFT, RIGHT } = HandSide;
const { CLOCKWISE: CW, COUNTER_CLOCKWISE: CCW } = RotationDirection;

/** A LOOP made from these own steps and put on the grid. */
async function madeLoop(
  seed: keyof typeof SEEDS,
  change: LoopChange
): Promise<{ standing: MadeLoop; grid: SequenceData }> {
  const standing = await workshop.make(ownSteps(SEEDS[seed]), recipe([change]));
  if (!standing) throw new Error(`${change} did not make`);
  return { standing, grid: withGridIds(standing.sequence) };
}

/**
 * Zeno's worked examples (2026-12-09): a half turn on the left hand of the
 * first own step, made again. Here the half turn is put on that own step and,
 * separately, on one of its repeats; both must give his LOOP step for step.
 */
const ZENO: {
  kind: string;
  seed: keyof typeof SEEDS;
  change: LoopChange;
  repeat: { step: number; direction: RotationDirection };
  after: string;
}[] = [
  {
    kind: "¼ Rotated",
    seed: "quarter",
    change: "rotated",
    repeat: { step: 5, direction: CW },
    after:
      "1: L0.5cw R0cw  2: L0ccw R0  3: L0.5cw R0cw  4: L0ccw R0  5: L0.5cw R0cw  6: L0ccw R0  7: L0.5cw R0cw  8: L0ccw R0",
  },
  {
    kind: "Reflected",
    seed: "home",
    change: "reflected",
    repeat: { step: 3, direction: CCW },
    after: "1: L0.5cw R0ccw  2: L0 R0cw  3: L0.5ccw R0cw  4: L0 R0ccw",
  },
  {
    kind: "Inverted",
    seed: "home",
    change: "inverted",
    repeat: { step: 3, direction: CCW },
    after: "1: L0.5cw R0ccw  2: L0 R0cw  3: L0.5ccw R0cw  4: L0 R0ccw",
  },
  {
    kind: "Rewound",
    seed: "home",
    change: "rewound",
    repeat: { step: 4, direction: CCW },
    after: "1: L0.5cw R0ccw  2: L0 R0cw  3: L0 R0ccw  4: L0.5ccw R0cw",
  },
];

describe("a turn changed on a made LOOP goes to every repeat", () => {
  const cases = ZENO.flatMap((example) => [
    { ...example, where: "its own step", step: 1, direction: CW },
    { ...example, where: "a repeat", ...example.repeat },
  ]);

  it.each(cases)(
    "$kind, changed on $where",
    async ({ seed, change, step, direction, after }) => {
      const { standing, grid } = await madeLoop(seed, change);
      const edited = turnByHand(grid, step, LEFT, 0.5, direction);

      const carried = await carryTurnChange(workshop, standing, grid, edited);

      expect(carried).not.toBeNull();
      expect(turnsLine(carried!.sequence)).toBe(after);
      expect(workshop.closes(carried!.sequence)).toBe(true);
      // Same steps on the grid, so the cells and the open editor stay put.
      expect(carried!.sequence.steps.map((s) => s.id)).toEqual(
        grid.steps.map((s) => s.id)
      );
    }
  );

  // A static with no turns takes the editor's direction from the steps
  // before it, which on a Rewound repeat is not the own step's direction.
  // The repeat must keep what the editor gave it; its own step turns the
  // other way.
  it("keeps the direction the editor gave the repeat", async () => {
    const { standing, grid } = await madeLoop("home", "rewound");
    const edited = turnByHand(grid, 4, LEFT, 0.5);
    expect(edited.steps[3]!.motions.left.rotationDirection).toBe(CW);

    const carried = await carryTurnChange(workshop, standing, grid, edited);

    expect(turnsLine(carried!.sequence)).toBe(
      "1: L0.5ccw R0ccw  2: L0 R0cw  3: L0 R0ccw  4: L0.5cw R0cw"
    );
  });

  // Swapped needs eight times through for one half turn (4 steps become
  // 16). How a longer LOOP looks is not settled, so it is not carried.
  it("does not carry a change that needs a longer LOOP", async () => {
    const { standing, grid } = await madeLoop("half", "swapped");
    const edited = turnByHand(grid, 3, RIGHT, 0.5);

    expect(await carryTurnChange(workshop, standing, grid, edited)).toBeNull();
  });

  // The LOOP is made again from the own steps, so whatever the person set
  // on a repeat by hand would go back to the own step's unless kept.
  it("keeps what the person set on a step by hand", async () => {
    const { standing, grid } = await madeLoop("home", "reflected");
    const third = grid.steps[2]!;
    const set: SequenceData = {
      ...grid,
      steps: grid.steps.map((step, index) =>
        index === 2
          ? {
              ...step,
              duration: 2,
              betaSwapped: true,
              motions: {
                ...step.motions,
                left: {
                  ...step.motions.left,
                  pathShape: "linear",
                  arrowPlacementData: {
                    ...step.motions.left.arrowPlacementData,
                    manualAdjustmentX: 7,
                  },
                },
                right: { ...step.motions.right, propType: PropType.CLUB },
              },
            }
          : step
      ),
    };
    expect(workshop.closes(set)).toBe(true);
    const edited = turnByHand(set, 1, LEFT, 0.5, CW);

    const carried = await carryTurnChange(workshop, standing, set, edited);

    const kept = carried!.sequence.steps[2]!;
    expect(kept.motions.left.turns).toBe(0.5);
    expect(kept.id).toBe(third.id);
    expect(kept.duration).toBe(2);
    expect(kept.betaSwapped).toBe(true);
    expect(kept.motions.left.pathShape).toBe("linear");
    expect(kept.motions.left.arrowPlacementData.manualAdjustmentX).toBe(7);
    expect(kept.motions.right.propType).toBe(PropType.CLUB);
  });

  // Carrying one turn from the last whole LOOP would quietly drop any other
  // change the person made by hand since.
  describe("finds no single change to carry", () => {
    it("when two turns changed", async () => {
      const { grid } = await madeLoop("home", "reflected");
      const twice = turnByHand(turnByHand(grid, 3, LEFT, 0.5), 2, RIGHT, 1);

      expect(changedTurn(grid, twice)).toBeNull();
    });

    // A direction set on a prop with no turns leaves every facing as it
    // was, so only the direction itself shows the change.
    it("when a turning direction was set on another prop too", async () => {
      const { grid } = await madeLoop("home", "reflected");
      const set = flipByHand(grid, 2, LEFT);
      expect(turnsLine(set)).not.toBe(turnsLine(grid));
      const turned = turnByHand(set, 3, LEFT, 0.5);

      expect(changedTurn(grid, turned)).toBeNull();
    });

    it("when a facing was set by hand too", async () => {
      const { grid } = await madeLoop("home", "reflected");
      const faced = turnByHand(
        facingByHand(grid, 2, LEFT, Orientation.OUT),
        3,
        LEFT,
        0.5
      );

      expect(changedTurn(grid, faced)).toBeNull();
    });
  });
});
