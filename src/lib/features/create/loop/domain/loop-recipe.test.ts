import { describe, expect, it } from "vitest";
import {
  determineEndPlacementsForSpec,
  loopSpecToWire,
  validateLOOPSpec,
} from "@tka/sequence-engine/loop";
import {
  loopNameParts,
  type LoopNameWord,
} from "#lib/shared/create/services/loop-name.js";
import {
  allRecipes,
  canCloseFrom,
  closingStartGroups,
  findForm,
  formAt,
  closesFromAnyEnd,
  formsFor,
  keepsNameFrom,
  readRecipe,
  recipe,
  recipeKey,
  START_GROUPS,
  startsOf,
  timingsFor,
  toggleChange,
  waysFor,
  type LoopChange,
  type LoopRecipe,
} from "./loop-recipe";

/** The first ending a form can close on from this start, if it has one. */
function endFor(chosen: LoopRecipe, start: string): string | undefined {
  for (const candidate of formsFor(chosen)) {
    const end = determineEndPlacementsForSpec(candidate.spec, start)[0];
    if (end) return end;
  }
  return undefined;
}

describe("LOOP recipes", () => {
  it("mixes Rewound with the rest and never leaves a LOOP with no change", () => {
    expect(toggleChange(["rotated", "swapped"], "rewound")).toEqual([
      "rotated",
      "swapped",
      "rewound",
    ]);
    expect(toggleChange(["rewound"], "swapped")).toEqual([
      "swapped",
      "rewound",
    ]);
    expect(toggleChange(["swapped", "rewound"], "rewound")).toEqual([
      "swapped",
    ]);
    expect(toggleChange(["rewound"], "rewound")).toEqual(["rewound"]);
    expect(toggleChange(["rotated"], "rotated")).toEqual(["rotated"]);
    expect(toggleChange(["swapped"], "rotated")).toEqual([
      "rotated",
      "swapped",
    ]);
  });

  it("offers a choice of when only where a mix turns", () => {
    expect(timingsFor(["swapped", "inverted"])).toEqual(["with"]);
    expect(timingsFor(["rotated"])).toEqual(["with"]);
    expect(timingsFor(["rotated", "swapped"])).toEqual(["with", "after"]);
    // A reflection always waits for the turns to finish.
    expect(timingsFor(["rotated", "reflected"])).toEqual(["after"]);
    expect(timingsFor(["rotated", "swapped", "inverted"])).toEqual([
      "with",
      "after",
      "invertedWith",
    ]);
    expect(timingsFor(["rotated", "inverted"])).toEqual([
      "with",
      "after",
      "invertedWith",
    ]);
  });

  // Zeno's tab check, 2026-11-26: it builds and keeps from every start, and
  // no other row of Rotated + Inverted makes it.
  it("offers Inverted at every half of a quarter-turning LOOP", () => {
    const forms = formsFor(recipe(["rotated", "inverted"], "invertedWith"));
    expect(forms.map((candidate) => loopNameParts(candidate.spec))).toEqual([
      {
        together: [
          { word: "rotated", every: 4 },
          { word: "inverted", every: 2 },
        ],
        then: [],
      },
    ]);
    const waiting = formsFor(
      recipe(["rotated", "swapped", "inverted"], "invertedWith")
    );
    expect(loopNameParts(waiting[0]!.spec)).toEqual({
      together: [
        { word: "rotated", every: 4 },
        { word: "inverted", every: 2 },
      ],
      then: ["swapped"],
    });
  });

  // A mix the name can't spell out would show the wrong words on the bar.
  it("names every mix with each of its changes", () => {
    const recipes = allRecipes();
    expect(new Set(recipes.map(recipeKey)).size).toBe(recipes.length);
    for (const chosen of recipes) {
      const forms = formsFor(chosen);
      expect(forms.length, recipeKey(chosen)).toBeGreaterThan(0);
      for (const candidate of forms) {
        const parts = loopNameParts(candidate.spec);
        expect(parts, recipeKey(chosen)).not.toBeNull();
        const words: LoopNameWord[] = [
          ...parts!.together.map(({ word }) => word),
          ...parts!.then,
          ...(parts!.afterwards ?? []),
        ];
        expect([...words].sort(), recipeKey(chosen)).toEqual(
          [...chosen.changes].sort()
        );
        if (chosen.timing === "after")
          expect(parts!.then.length, recipeKey(chosen)).toBeGreaterThan(0);
        if (chosen.rewound === "last")
          expect(parts!.afterwards, recipeKey(chosen)).toEqual(["rewound"]);
      }
    }
  });

  it("builds every form it offers in the engine", () => {
    for (const chosen of allRecipes())
      for (const candidate of formsFor(chosen))
        expect(validateLOOPSpec(candidate.spec), recipeKey(chosen)).toEqual([]);
  });

  // Zeno's measure, 2026-11-26: "+" and "then" only where the rest is done
  // in two passes, then "X, then Rewound" for each of the rest's timings.
  it("offers each way Rewound can join, the plainest first", () => {
    const rows = (changes: LoopChange[]) =>
      waysFor(changes).map(({ timing, rewound }) => `${rewound}/${timing}`);
    expect(rows(["swapped", "rewound"])).toEqual([
      "with/with",
      "first/with",
      "last/with",
    ]);
    expect(rows(["rotated", "rewound"])).toEqual(["last/with"]);
    expect(rows(["rotated", "swapped", "inverted", "rewound"])).toEqual([
      "with/with",
      "first/with",
      "last/with",
      "last/after",
      "last/invertedWith",
    ]);
    // A half turn with a reflection is the reflection across the other line.
    expect(rows(["rotated", "reflected", "swapped", "rewound"])).toEqual([
      "last/after",
    ]);
    expect(rows(["rewound"])).toEqual(["undefined/with"]);
  });

  // The step list marks the steps that close; where all of them do, or none
  // can, there is nothing to mark.
  it("knows where every next step closes the LOOP", () => {
    expect(closesFromAnyEnd(recipe(["rewound"]), "alpha1")).toBe(true);
    const swapped = (order: "with" | "first" | "last") =>
      recipe(["swapped", "rewound"], "with", order);
    expect(closesFromAnyEnd(swapped("first"), "beta1")).toBe(true);
    expect(closesFromAnyEnd(swapped("first"), "alpha1")).toBe(false);
    expect(closesFromAnyEnd(swapped("with"), "beta1")).toBe(false);
    expect(closesFromAnyEnd(swapped("last"), "beta1")).toBe(false);
    expect(closesFromAnyEnd(recipe(["swapped"]), "beta1")).toBe(false);
    expect(closesFromAnyEnd(swapped("first"), "")).toBe(false);
  });

  it("closes a Rewound mix only where the engine says it can", () => {
    const swapped = (order: "with" | "first" | "last") =>
      recipe(["swapped", "rewound"], "with", order);
    // Swapped leaves only hands together where they are.
    expect(formAt(swapped("with"), "beta1", "beta5")).not.toBeNull();
    expect(formAt(swapped("with"), "beta1", "alpha1")).toBeNull();
    expect(formAt(swapped("with"), "alpha1", "alpha1")).toBeNull();
    expect(formAt(swapped("first"), "beta1", "gamma3")).not.toBeNull();
    expect(formAt(swapped("first"), "alpha1", "alpha1")).toBeNull();
    const last = swapped("last");
    const end = endFor(last, "alpha1");
    expect(end).toBeDefined();
    expect(formAt(last, "alpha1", end!)).not.toBeNull();
    // "X, then Rewound" keeps X's own rule.
    const traded = recipe(["rotated", "swapped", "rewound"], "after", "last");
    expect(keepsNameFrom(traded, "alpha1")).toBe(false);
    expect(keepsNameFrom(traded, "beta1")).toBe(true);
  });

  it("turns by quarters or halves where the steps end", () => {
    const rotated = recipe(["rotated"]);
    expect(formAt(rotated, "alpha1", "alpha3")?.turn).toBe(4);
    expect(formAt(rotated, "alpha1", "alpha5")?.turn).toBe(2);
    expect(formAt(rotated, "alpha1", "beta1")).toBeNull();
    expect(formAt(recipe(["rewound"]), "alpha1", "gamma7")).not.toBeNull();
  });

  // Measured: turned, then swapped, trades the hands back onto each other's
  // paths only from a start with the hands together.
  it("offers a turn, then a hand trade, only from hands together", () => {
    const chosen = recipe(["rotated", "swapped"], "after");
    const together = endFor(chosen, "beta1");
    expect(together).toBeDefined();
    expect(formAt(chosen, "beta1", together!)).not.toBeNull();
    for (const start of ["alpha1", "gamma1"]) {
      const end = endFor(chosen, start);
      if (end) expect(formAt(chosen, start, end), start).toBeNull();
    }
    const same = recipe(["rotated", "swapped"], "with");
    const apart = endFor(same, "alpha1");
    expect(apart && formAt(same, "alpha1", apart)).toBeTruthy();
  });

  // From adjacent each hand reflects across its own line: Counterpart, which
  // the bar can't name yet.
  it("holds back a turn, then a reflection, from adjacent hands", () => {
    const chosen = recipe(["rotated", "reflected"], "after");
    const end = endFor(chosen, "gamma1");
    if (end) expect(formAt(chosen, "gamma1", end)).toBeNull();
    const apart = endFor(chosen, "alpha1");
    expect(apart && formAt(chosen, "alpha1", apart)).toBeTruthy();
  });

  it("reads back only a recipe it still offers", () => {
    const chosen = recipe(["rotated", "swapped", "inverted"], "invertedWith");
    expect(readRecipe(JSON.parse(JSON.stringify(chosen)))).toEqual(chosen);
    expect(
      readRecipe({ changes: ["rotated", "rewound"], timing: "with" })
    ).toBeNull();
    expect(
      readRecipe({ changes: ["rotated", "reflected"], timing: "with" })
    ).toBeNull();
    expect(readRecipe({ changes: ["spiral"], timing: "with" })).toBeNull();
    expect(readRecipe({ changes: [], timing: "with" })).toBeNull();
    expect(
      readRecipe({
        changes: ["swapped", "rewound"],
        timing: "with",
        rewound: "sideways",
      })
    ).toBeNull();
    expect(
      readRecipe({
        changes: ["rotated", "rewound"],
        timing: "with",
        rewound: "with",
      })
    ).toBeNull();
    // Recipes remembered before Rewound could mix still read back as themselves.
    expect(readRecipe({ changes: ["rewound"], timing: "with" })).toEqual(
      recipe(["rewound"])
    );
    for (const chosen of allRecipes())
      expect(
        readRecipe(JSON.parse(JSON.stringify(chosen))),
        recipeKey(chosen)
      ).toEqual(chosen);
  });

  it("finds a form again by the spec it runs", () => {
    const chosen = recipe(["rotated", "reflected", "swapped"], "after");
    for (const candidate of formsFor(chosen)) {
      expect(
        findForm(
          chosen,
          JSON.parse(JSON.stringify(loopSpecToWire(candidate.spec)))
        )
      ).toEqual(candidate);
    }
    expect(findForm(chosen, { left: null })).toBeNull();
  });
});

// A person who picked a start a LOOP can never close from should be told so,
// not left adding steps toward something that cannot happen.
describe("whether a start can ever close a LOOP", () => {
  const starts = [true, false].flatMap((diamond) =>
    START_GROUPS.flatMap((group) => startsOf(group, diamond))
  );
  // Every placement a step could end on, on both grids.
  const ends = START_GROUPS.flatMap((group) => [
    ...startsOf(group, true),
    ...startsOf(group, false),
  ]);

  it("lists sixteen starts on each grid", () => {
    expect(new Set(starts).size).toBe(32);
    expect(startsOf("adjacent", true)).toContain("gamma15");
    expect(startsOf("apart", false)).toEqual([
      "alpha2",
      "alpha4",
      "alpha6",
      "alpha8",
    ]);
  });

  it("is true exactly when some ending closes the LOOP", () => {
    for (const chosen of allRecipes()) {
      for (const start of starts) {
        const someEnd = ends.some((end) => formAt(chosen, start, end) !== null);
        expect(
          canCloseFrom(chosen, start),
          `${recipeKey(chosen)} ${start}`
        ).toBe(someEnd);
      }
    }
  });

  it("names the starts a LOOP needs", () => {
    const thenSwapped = recipe(["rotated", "swapped"], "after");
    expect(canCloseFrom(thenSwapped, "alpha1")).toBe(false);
    expect(closingStartGroups(thenSwapped, "alpha1")).toEqual(["together"]);
    const rewoundSwapped = recipe(["swapped", "rewound"], "with", "with");
    expect(canCloseFrom(rewoundSwapped, "alpha1")).toBe(false);
    expect(closingStartGroups(rewoundSwapped, "alpha1")).toEqual(["together"]);
    for (const start of starts) {
      expect(canCloseFrom(recipe(["rotated"]), start)).toBe(true);
      expect(canCloseFrom(recipe(["rewound"]), start)).toBe(true);
    }
    expect(closingStartGroups(recipe(["rotated"]), "beta2")).toEqual([
      "apart",
      "together",
      "adjacent",
    ]);
    expect(closingStartGroups(recipe(["rotated"]), "")).toEqual([]);
  });
});
