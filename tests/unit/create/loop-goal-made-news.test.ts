import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { recipe } from "#lib/features/create/loop/domain/loop-recipe.js";
import {
  createLoopGoalHarness,
  steps,
  type LoopGoalHarness,
} from "./loop-goal-state-harness.svelte";

let harness: LoopGoalHarness | null = null;
afterEach(() => harness?.destroy());

/** Lets the engine finish the steps in the background, as the tab does. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    flushSync();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
}

async function madeByMake(): Promise<LoopGoalHarness> {
  const h = createLoopGoalHarness(steps("alpha1", "a", "x1"));
  harness = h;
  await settle();
  expect(h.state.stage).toBe("ready");
  h.state.make();
  flushSync();
  expect(h.state.stage).toBe("made");
  return h;
}

// A keyboard user who presses Make must land on "Your LOOP is made." The
// Make tile sits in the step grid, outside the LOOP panel, so the panel can
// only know a press brought it there if the LOOP says so.
describe("the news of a LOOP made by Make", () => {
  it("takes the keyboard once after a press of Make", async () => {
    const h = await madeByMake();
    expect(h.state.takeMadeNews()).toBe(true);
    expect(h.state.takeMadeNews()).toBe(false);
  });

  it("does not take it back after Undo and Redo", async () => {
    const h = await madeByMake();
    const made = h.sequence!;
    h.show(steps("alpha1", "a", "x1"));
    flushSync();
    expect(h.state.stage).not.toBe("made");
    h.show(made);
    flushSync();
    expect(h.state.stage).toBe("made");
    expect(h.state.takeMadeNews()).toBe(false);
  });

  it("does not take it for a LOOP remembered from before a reload", async () => {
    const h = createLoopGoalHarness(steps("alpha1", "x1", "x1'"), {
      made: {
        ids: "alpha1,x1,x1'",
        recipe: recipe(["rotated"]),
        form: { spec: {} } as never,
        partLength: 1,
      },
    });
    harness = h;
    await settle();
    expect(h.state.stage).toBe("made");
    expect(h.state.takeMadeNews()).toBe(false);
  });
});
