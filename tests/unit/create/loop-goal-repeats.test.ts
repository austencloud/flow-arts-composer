import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import {
  recipe,
  type LoopRecipe,
} from "#lib/features/create/loop/domain/loop-recipe.js";
import { LoopStepWorkshop } from "#lib/features/create/loop/services/loop-step-workshop.js";
import { LoopStepsRepeatError } from "#lib/features/create/shared/services/sequence-extender.js";
import { ownSteps, realWorkshop, type Row } from "./loop-repeat-fixtures";
import {
  createLoopGoalHarness,
  type LoopGoalHarness,
} from "./loop-goal-state-harness.svelte";

const workshop = realWorkshop();

const REWOUND_FIRST = recipe(
  ["rotated", "swapped", "rewound"],
  "with",
  "first"
);
const ROTATED_THEN_SWAPPED = recipe(["rotated", "swapped"], "after");

/** Two A steps from apart look the same after a half turn with hands traded. */
const A_A: Row[] = [
  ["A", "alpha1", "alpha3", "pro"],
  ["A", "alpha3", "alpha5", "pro"],
];
const A_C: Row[] = [
  ["A", "alpha1", "alpha3", "pro"],
  ["C", "alpha3", "alpha5", "anti"],
];

let harness: LoopGoalHarness | null = null;
afterEach(() => harness?.destroy());

function open(rows: Row[], chosen: LoopRecipe): LoopGoalHarness {
  harness = createLoopGoalHarness(ownSteps(rows), { chosen, workshop });
  return harness;
}

/** Lets the engine finish these steps in the background, as the tab does. */
async function settle(h: LoopGoalHarness): Promise<void> {
  for (let i = 0; i < 200; i++) {
    flushSync();
    if (!h.state.preparing) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("the LOOP tab never settled");
}

describe("steps that fit the ending but repeat themselves", () => {
  it("say so until a different step lets the LOOP be made", async () => {
    const h = open(A_A, REWOUND_FIRST);
    await settle(h);
    expect(h.state.repeats).toBe(true);
    expect(h.state.stage).toBe("steps");

    h.show(ownSteps(A_C));
    flushSync();
    // The old answer belongs to the old steps, not to these.
    expect(h.state.repeats).toBe(false);
    await settle(h);
    expect(h.state.repeats).toBe(false);
    expect(h.state.stage).toBe("ready");
    h.state.make();
    flushSync();
    expect(h.sequence?.steps).toHaveLength(8);
  });

  it("say so for a kind without Rewound too", async () => {
    const h = open([["G", "beta1", "beta3", "pro"]], ROTATED_THEN_SWAPPED);
    await settle(h);
    expect(h.state.repeats).toBe(true);
  });

  it("stop saying so for a kind those steps do make", async () => {
    const h = open(A_A, REWOUND_FIRST);
    await settle(h);
    expect(h.state.repeats).toBe(true);

    void h.state.chooseRecipe(recipe(["rewound"]));
    flushSync();
    expect(h.state.repeats).toBe(false);
    await settle(h);
    expect(h.state.repeats).toBe(false);
  });
});

describe("the workshop's reason for not making a LOOP", () => {
  const failing = (error: Error) =>
    new LoopStepWorkshop(
      {} as never,
      {} as never,
      {
        extendSequence: () => Promise.reject(error),
      } as never
    );

  it("is that the steps repeat only when the engine says exactly that", async () => {
    const steps = ownSteps(A_A);
    const repeated = await failing(new LoopStepsRepeatError(2, 4)).attempt(
      steps,
      REWOUND_FIRST
    );
    expect(repeated).toEqual({ made: null, repeats: true });

    // Same words, but not the engine's named refusal.
    const other = await failing(
      new Error("These steps repeat in 2 parts, fewer than the LOOP needs")
    ).attempt(steps, REWOUND_FIRST);
    expect(other).toEqual({ made: null, repeats: false });
  });
});
