import { describe, expect, it } from "vitest";
import { getLOOPSpecExpansionMultiplier } from "@tka/sequence-engine/loop";
import {
  allRecipes,
  formsFor,
} from "#lib/features/create/loop/domain/loop-recipe.js";

// The runs line folds a LOOP to one pass: the built steps times the kind's
// multiplier. A kind with a multiplier of 1 would fold to the built steps
// alone and leave the made flourish nothing new to show, since it waits for
// twice the built steps on the grid.
describe("one pass of every kind of LOOP", () => {
  const multipliers = allRecipes().flatMap((chosen) =>
    formsFor(chosen).map((form) => getLOOPSpecExpansionMultiplier(form.spec))
  );

  it("is at least twice the built steps", () => {
    expect(Math.min(...multipliers)).toBeGreaterThanOrEqual(2);
  });

  it("doubles, quadruples, or more, across all 203 forms", () => {
    const counts: Record<number, number> = {};
    for (const multiplier of multipliers) {
      counts[multiplier] = (counts[multiplier] ?? 0) + 1;
    }
    expect(counts).toEqual({ 2: 45, 4: 73, 8: 57, 16: 28 });
  });
});
