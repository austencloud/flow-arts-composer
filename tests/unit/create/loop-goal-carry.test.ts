import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import {
  recipe,
  type LoopChange,
} from "#lib/features/create/loop/domain/loop-recipe.js";
import { stepIdsKey } from "#lib/features/create/loop/state/loop-goal-state.svelte.js";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  SEEDS,
  flipByHand,
  ownSteps,
  realWorkshop,
  turnByHand,
  turnsLine,
} from "./loop-engine-fixtures";
import {
  createLoopGoalHarness,
  type LoopGoalHarness,
} from "./loop-goal-state-harness.svelte";

const workshop = realWorkshop();
const { LEFT, RIGHT } = HandSide;

let harness: LoopGoalHarness | null = null;
afterEach(() => harness?.destroy());

/** Lets the engine work in the background, as the tab does, until done. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) {
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
  if (!done()) throw new Error("the LOOP tab never settled");
}

/** Gives the engine time to finish anything the tab might have started. */
async function idle(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
}

async function madeByMake(
  seed: keyof typeof SEEDS,
  change: LoopChange
): Promise<LoopGoalHarness> {
  const h = createLoopGoalHarness(ownSteps(SEEDS[seed]), {
    chosen: recipe([change]),
    workshop,
  });
  harness = h;
  await until(() => h.state.stage === "ready" && !h.state.preparing);
  h.state.make();
  flushSync();
  expect(h.state.stage).toBe("made");
  return h;
}

describe("a turn changed by hand on a made LOOP", () => {
  it("goes to every repeat without the LOOP ever showing as broken", async () => {
    const h = await madeByMake("home", "reflected");
    const made = h.sequence!;
    const edited = turnByHand(made, 3, LEFT, 0.5);

    h.show(edited);
    flushSync();
    expect(h.state.broken).toBe(false);

    await until(() => h.sequence !== edited);
    expect(h.state.broken).toBe(false);
    expect(turnsLine(h.sequence!)).toBe(
      "1: L0.5ccw R0ccw  2: L0 R0cw  3: L0.5cw R0cw  4: L0 R0ccw"
    );
    expect(stepIdsKey(h.sequence)).toBe(stepIdsKey(made));

    // Undo puts back the LOOP as it was made, whole, and nothing carries it.
    h.show(made);
    await idle();
    expect(h.state.broken).toBe(false);
    expect(h.sequence).toBe(made);
  });

  it("goes to every repeat when the LOOP must play more often", async () => {
    const h = await madeByMake("half", "swapped");
    const made = h.sequence!;
    const edited = turnByHand(made, 3, RIGHT, 0.5);

    h.show(edited);
    await until(() => h.sequence !== edited);

    expect(h.state.broken).toBe(false);
    expect(h.sequence!.steps).toHaveLength(16);
    expect(h.state.made?.passLength).toBe(4);
    expect(h.state.made?.runs).toBe(4);

    // Undo puts back the LOOP as it was made, playing once.
    h.show(made);
    await idle();
    expect(h.state.broken).toBe(false);
    expect(h.sequence).toBe(made);
    expect(h.state.made?.runs).toBe(1);
  });

  // Carrying the turn from the last whole LOOP would drop the flip without a
  // word.
  it("is not carried after another change by hand", async () => {
    const h = await madeByMake("home", "reflected");
    const flipped = flipByHand(h.sequence!, 1, RIGHT);
    h.show(flipped);
    await idle();
    expect(h.state.broken).toBe(true);
    const edited = turnByHand(flipped, 3, LEFT, 0.5);

    h.show(edited);
    await idle();

    expect(h.state.broken).toBe(true);
    expect(h.sequence).toBe(edited);
  });

  // The carried LOOP still has turns the person changed by hand, so picking
  // another kind must not swap it out with no way back.
  it("keeps an Undo stop when another kind is picked afterwards", async () => {
    const h = await madeByMake("home", "reflected");
    const edited = turnByHand(h.sequence!, 3, LEFT, 0.5);
    h.show(edited);
    await until(() => h.sequence !== edited);
    const applies = h.applies;

    await h.state.chooseRecipe(recipe(["rewound"]));
    flushSync();

    expect(h.state.recipe.changes).toEqual(["rewound"]);
    expect(h.applies).toBe(applies + 1);
  });
});
