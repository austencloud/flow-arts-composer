import { describe, expect, it } from "vitest";
import { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import {
  LOOP_CHANGES,
  allRecipes,
  recipe,
  recipeKey,
  waysFor,
} from "./loop-recipe";
import { toLOOPType } from "./loop-type";
import { recipeName } from "./loop-words";

describe("LOOP menu rows", () => {
  // Two rows that read the same would leave the person guessing which LOOP
  // each one makes.
  it("names each way of mixing the same changes differently", () => {
    const rows = new Map<string, string[]>();
    for (const chosen of allRecipes()) {
      const changes = chosen.changes.join("+");
      rows.set(changes, [...(rows.get(changes) ?? []), recipeName(chosen)]);
    }
    for (const [changes, names] of rows)
      expect(new Set(names).size, `${changes}: ${names.join(" | ")}`).toBe(
        names.length
      );
    expect(LOOP_CHANGES.length).toBe(5);
    expect(allRecipes().map(recipeKey)).toContain(
      "rotated+inverted/invertedWith"
    );
  });

  it("says how Rewound joins, without fractions unless only they tell rows apart", () => {
    const rows = (changes: Parameters<typeof waysFor>[0]) =>
      waysFor(changes).map((way) =>
        recipeName(recipe(changes, way.timing, way.rewound)).replaceAll(
          String.fromCharCode(0xa0),
          " "
        )
      );
    expect(rows(["swapped", "rewound"])).toEqual([
      "Rewound + Swapped",
      "Rewound, then Swapped",
      "Swapped, then Rewound",
    ]);
    expect(rows(["rotated", "rewound"])).toEqual(["Rotated, then Rewound"]);
    expect(rows(["rotated", "swapped", "inverted", "rewound"])).toEqual([
      "Rewound + Rotated + Swapped + Inverted",
      "Rewound, then Rotated + Swapped + Inverted",
      "Rotated + Swapped + Inverted, then Rewound",
      "Rotated, then Swapped + Inverted, then Rewound",
      "Rotated + Inverted, then Swapped, then Rewound",
    ]);
    expect(rows(["rotated", "inverted", "rewound"])).toEqual([
      "Rotated + Inverted, then Rewound",
      "Rotated, then Inverted, then Rewound",
      "¼ Rotated + ½ Inverted, then Rewound",
    ]);
  });

  // A Rewound mix has no type of its own; it must never be saved as Rotated.
  it("saves every Rewound mix as Rewound", () => {
    for (const chosen of allRecipes())
      if (chosen.changes.includes("rewound"))
        expect(toLOOPType(chosen), recipeKey(chosen)).toBe(
          LOOPType.STRICT_REWOUND
        );
  });
});
