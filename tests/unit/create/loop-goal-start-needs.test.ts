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

function open(
  start: string,
  chosen: ReturnType<typeof recipe>,
  ...ids: string[]
) {
  harness = createLoopGoalHarness(steps(start, ...ids), { chosen });
  flushSync();
  return harness.state;
}

// A start that can never close the chosen kind must say what the kind needs,
// and must not offer a closing step or a live Make that cannot work.
describe("a start that can never close the chosen LOOP", () => {
  it("names the one start group the kind needs", () => {
    const loop = open("alpha1", recipe(["rotated", "swapped"], "after"), "a");
    expect(loop.needs).toBe("together");
    expect(loop.marks).toBe(false);
    expect(loop.closers).toBeNull();
  });

  // A turn, then a reflection, holds back adjacent hands but works from
  // apart and together: no single group to name.
  it("asks for another start when more than one group would work", () => {
    const loop = open("gamma1", recipe(["rotated", "reflected"], "after"), "a");
    expect(loop.needs).toBe("other");
  });

  it("says so before any step is added", () => {
    const loop = open("alpha1", recipe(["swapped", "rewound"], "with", "with"));
    expect(loop.needs).toBe("together");
  });

  it("stays quiet where the kind can close", () => {
    expect(open("alpha1", recipe(["rotated"]), "a").needs).toBeNull();
    harness?.destroy();
    expect(
      open("beta1", recipe(["rotated", "swapped"], "after")).needs
    ).toBeNull();
  });

  it("goes back to normal at once when the kind changes", async () => {
    const loop = open("alpha1", recipe(["rotated", "swapped"], "after"), "a");
    expect(loop.needs).toBe("together");
    await loop.chooseRecipe(recipe(["rotated"]));
    flushSync();
    expect(loop.needs).toBeNull();
    expect(loop.marks).toBe(true);
  });
});
