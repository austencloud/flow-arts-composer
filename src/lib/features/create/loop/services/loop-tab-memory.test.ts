import { loopSpecToWire } from "@tka/sequence-engine/loop";
import { describe, expect, it } from "vitest";
import { allRecipes, formsFor, recipe, recipeKey } from "../domain/loop-recipe";
import {
  readFamily,
  readMade,
  readStoredRecipe,
  writeMade,
  type MadeRecord,
} from "./loop-tab-memory";

const chosen = recipe(["rotated", "swapped"], "after");
const record: MadeRecord = {
  ids: "beta1,step-A,step-B",
  recipe: chosen,
  form: formsFor(chosen)[0]!,
  partLength: 1,
};
const stored = JSON.parse(writeMade(record)) as Record<string, unknown>;

describe("readMade", () => {
  it("reads back a LOOP it wrote", () => {
    expect(readMade(writeMade(record))).toEqual(record);
  });

  // A wrong record would make the tab call ordinary steps a finished LOOP.
  it.each([
    ["nothing stored", null],
    [
      "a record from before mixes",
      JSON.stringify({
        ids: record.ids,
        family: "rotated",
        variant: { loopType: "rotated", period: "halved" },
        partLength: 1,
      }),
    ],
    [
      "a change that is gone",
      JSON.stringify({
        ...stored,
        recipe: { changes: ["spiral"], timing: "with" },
      }),
    ],
    [
      "a form its recipe does not have",
      JSON.stringify({
        ...stored,
        spec: loopSpecToWire(formsFor(recipe(["reflected"]))[0]!.spec),
      }),
    ],
    ["no steps", JSON.stringify({ ...stored, ids: undefined })],
    ["no part", JSON.stringify({ ...stored, partLength: 0 })],
    ["half a part", JSON.stringify({ ...stored, partLength: 1.5 })],
    ["an empty record", "null"],
  ])("refuses %s", (_name, raw) => {
    expect(readMade(raw)).toBeNull();
  });
});

describe("a LOOP that mixes in Rewound", () => {
  const mixes = allRecipes().filter(
    (each) => each.changes.includes("rewound") && each.changes.length > 1
  );

  it("comes back as the same LOOP after a reload", () => {
    expect(mixes.length).toBeGreaterThan(0);
    for (const mix of mixes) {
      expect(readStoredRecipe(JSON.stringify(mix)), recipeKey(mix)).toEqual(
        mix
      );
      for (const form of formsFor(mix)) {
        const made: MadeRecord = {
          ids: record.ids,
          recipe: mix,
          form,
          partLength: 3,
        };
        expect(readMade(writeMade(made)), recipeKey(mix)).toEqual(made);
      }
    }
  });

  // "Swapped, then Rewound" stored under "Rewound + Swapped" is a different
  // LOOP; the tab takes the steps for steps being built instead.
  it("refuses a form from another way of joining", () => {
    const withMix = recipe(["swapped", "rewound"], "with", "with");
    const lastMix = recipe(["swapped", "rewound"], "with", "last");
    const raw = JSON.stringify({
      ...JSON.parse(
        writeMade({ ...record, recipe: withMix, form: formsFor(withMix)[0]! })
      ),
      spec: loopSpecToWire(formsFor(lastMix)[0]!.spec),
    });
    expect(readMade(raw)).toBeNull();
  });

  it("still reads Rewound on its own, stored before it could mix", () => {
    const alone = recipe(["rewound"]);
    expect(
      readStoredRecipe(JSON.stringify({ changes: ["rewound"], timing: "with" }))
    ).toEqual(alone);
    const made: MadeRecord = {
      ...record,
      recipe: alone,
      form: formsFor(alone)[0]!,
    };
    expect(readMade(writeMade(made))).toEqual(made);
  });
});

describe("the chosen LOOP", () => {
  it("reads back a mix it stored", () => {
    expect(readStoredRecipe(JSON.stringify(chosen))).toEqual(chosen);
    expect(readStoredRecipe(null)).toBeNull();
  });

  // Someone who picked Reflected before mixes opens on Reflected again.
  it("carries over one of the five kinds stored before mixes", () => {
    expect(readFamily("reflected")).toEqual(recipe(["reflected"]));
    expect(readFamily("spiral")).toBeNull();
    expect(readFamily(null)).toBeNull();
  });
});
