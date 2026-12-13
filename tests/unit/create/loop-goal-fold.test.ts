import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { recipe } from "#lib/features/create/loop/domain/loop-recipe.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  SEEDS,
  flipByHand,
  ownSteps,
  realWorkshop,
  turnByHand,
} from "./loop-engine-fixtures";
import {
  createLoopGoalHarness,
  type LoopGoalHarness,
} from "./loop-goal-state-harness.svelte";

const workshop = realWorkshop();
const { RIGHT } = HandSide;

let harness: LoopGoalHarness | null = null;
afterEach(() => harness?.destroy());

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) {
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
  if (!done()) throw new Error("the LOOP tab never settled");
}

async function idle(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
}

/**
 * Two own steps with a half turn the swap can't bring home in one pass: the
 * made LOOP plays its four-step pass four times, sixteen steps in all.
 */
async function madeRunningFourTimes(): Promise<{
  h: LoopGoalHarness;
  built: SequenceData;
  made: SequenceData;
}> {
  const built = turnByHand(ownSteps(SEEDS.half), 1, RIGHT, 0.5);
  const h = createLoopGoalHarness(built, {
    chosen: recipe(["swapped"]),
    workshop,
  });
  harness = h;
  await until(() => h.state.stage === "ready" && !h.state.preparing);
  h.state.make();
  flushSync();
  expect(h.state.stage).toBe("made");
  return { h, built, made: h.sequence! };
}

/** One step of a grid changed, the rest as they were. */
function onStep(
  grid: SequenceData,
  index: number,
  change: (step: SequenceData["steps"][number]) => SequenceData["steps"][number]
): SequenceData {
  return {
    ...grid,
    steps: grid.steps.map((step, at) => (at === index ? change(step) : step)),
  };
}

describe("the runs line's fold", () => {
  it("shows one pass of a LOOP that runs it four times, until opened", async () => {
    const { h } = await madeRunningFourTimes();
    expect(h.state.fold).toEqual({
      shown: 4,
      total: 16,
      runs: 4,
      open: false,
    });

    h.state.toggleFold();
    flushSync();
    expect(h.state.fold?.open).toBe(true);
    expect(h.state.openedFrom).toBe(4);

    h.state.toggleFold();
    flushSync();
    expect(h.state.fold?.open).toBe(false);
    expect(h.state.openedFrom).toBeNull();
  });

  it("comes back folded by Undo and Redo", async () => {
    const { h, built, made } = await madeRunningFourTimes();
    h.state.toggleFold();
    flushSync();

    h.show(built);
    await idle();
    expect(h.state.fold).toBeNull();

    h.show(made);
    await idle();
    expect(h.state.fold?.open).toBe(false);
  });

  // This turn brings the LOOP home in two passes, so the steps after the
  // first pass are new ones.
  it("stays open through a turn carried to every repeat, even a shorter LOOP", async () => {
    const { h } = await madeRunningFourTimes();
    h.state.toggleFold();
    flushSync();
    const edited = turnByHand(h.sequence!, 2, RIGHT, 0.5);

    h.show(edited);
    await until(() => h.sequence !== edited);

    expect(h.state.broken).toBe(false);
    expect(h.state.fold).toMatchObject({ total: 8, runs: 2, open: true });
  });

  describe("never leaves a picked step out of sight", () => {
    it("lets go of a step in a hidden pass when the line closes the fold", async () => {
      const { h } = await madeRunningFourTimes();
      h.state.toggleFold();
      flushSync();
      h.pick(3);
      h.state.toggleFold();
      flushSync();
      expect(h.picked).toEqual([3]);

      h.state.toggleFold();
      flushSync();
      h.pick(2, 9);
      h.state.toggleFold();
      flushSync();
      expect(h.picked).toEqual([]);
    });

    it("lets go of it when Redo brings the LOOP back folded", async () => {
      const { h, built, made } = await madeRunningFourTimes();
      h.state.toggleFold();
      flushSync();
      h.pick(12);
      h.show(built);
      await idle();

      h.show(made);
      await idle();

      expect(h.state.fold?.open).toBe(false);
      expect(h.picked).toEqual([]);
    });
  });

  describe("when the LOOP stops standing while folded", () => {
    it("shows every step and says where the hidden ones begin", async () => {
      const { h, made } = await madeRunningFourTimes();
      const replaced = {
        ...made,
        steps: made.steps.map((step, index) =>
          index === 1 ? { ...step, id: "another" } : step
        ),
      };

      h.show(replaced);
      await idle();

      expect(h.state.fold).toBeNull();
      expect(h.state.openedFrom).toBe(4);
    });

    it("shows every step while a change by hand stops it ending where it starts", async () => {
      const { h, made } = await madeRunningFourTimes();
      const flipped = flipByHand(made, 2, RIGHT);

      h.show(flipped);
      await idle();
      expect(h.state.broken).toBe(true);
      expect(h.state.fold).toBeNull();
      expect(h.state.openedFrom).toBe(4);

      // Undo brings the LOOP back folded, even when it was left open.
      h.show(made);
      await idle();
      h.state.toggleFold();
      flushSync();
      h.show(flipped);
      await idle();
      h.show(made);
      await idle();
      expect(h.state.fold?.open).toBe(false);
    });

    describe("a change by hand the tab does not carry to the repeats", () => {
      /** The second step's right hand, changed the way the editor does. */
      const edits: [string, (grid: SequenceData) => SequenceData][] = [
        [
          "its length",
          (grid) => onStep(grid, 1, (step) => ({ ...step, duration: 2 })),
        ],
        // Construct's direction button: a pro becomes an anti, facings follow.
        ["its turning direction", (grid) => flipByHand(grid, 1, RIGHT)],
        [
          "its drawn path",
          (grid) =>
            onStep(grid, 1, (step) => ({
              ...step,
              motions: {
                ...step.motions,
                right: { ...step.motions.right!, pathShape: "linear" },
              },
            })),
        ],
      ];

      it.each(edits)(
        "shows every step after %s changes, until Undo brings it back folded",
        async (_what, edit) => {
          const { h, made } = await madeRunningFourTimes();
          const edited = edit(made);

          h.show(edited);
          await idle();
          expect(h.state.broken).toBe(false);
          expect(h.state.stage).toBe("made");
          expect(h.state.fold).toBeNull();
          expect(h.state.openedFrom).toBe(4);

          h.show(made);
          await idle();
          expect(h.state.fold?.open).toBe(false);

          // Left open before the change, it still comes back folded.
          h.state.toggleFold();
          flushSync();
          h.show(edited);
          await idle();
          h.show(made);
          await idle();
          expect(h.state.fold?.open).toBe(false);
        }
      );
    });

    // A delete takes the step and every step after it, hidden ones too.
    it("has nothing hidden left to show after a delete", async () => {
      const { h, made } = await madeRunningFourTimes();

      h.show({ ...made, steps: made.steps.slice(0, 2) });
      await idle();

      expect(h.state.fold).toBeNull();
      expect(h.state.openedFrom).toBeNull();
    });
  });
});
