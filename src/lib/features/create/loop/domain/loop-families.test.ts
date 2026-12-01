import { describe, expect, it } from "vitest";
import {
  playedBackwards,
  rowChange,
  rowChangeTransform,
  rowChangeUndo,
  rowMoves,
  rowsBackwards,
  type StepLocations,
} from "./loop-families";
import { recipe } from "./loop-recipe";

const at = (
  leftStart: string,
  leftEnd: string,
  rightStart: string,
  rightEnd: string
) => ({ leftStart, leftEnd, rightStart, rightEnd });

describe("rowChange", () => {
  const first = at("n", "e", "s", "w");

  it("reads the turn or the mirror a row really makes", () => {
    const rotated = recipe(["rotated"]);
    const reflected = recipe(["reflected"]);
    expect(rowChange(rotated, first, at("e", "s", "w", "n"))).toBe("r90");
    expect(rowChange(rotated, first, at("s", "w", "n", "e"))).toBe("r180");
    expect(rowChange(rotated, first, at("w", "n", "e", "s"))).toBe("r270");
    expect(rowChange(reflected, first, at("n", "w", "s", "e"))).toBe("mx");
    expect(rowChange(reflected, first, at("s", "e", "n", "w"))).toBe("my");
    expect(rowChange(rotated, first, null)).toBe("same");
  });

  // Steps reflected across a diagonal would otherwise redraw in place.
  it("reads a reflection across either diagonal", () => {
    const reflected = recipe(["reflected"]);
    expect(rowChange(reflected, first, at("w", "s", "e", "n"))).toBe("mnw");
    expect(rowChange(reflected, first, at("e", "n", "w", "s"))).toBe("mne");
  });

  it("matches each hand to the other's path when the hands trade", () => {
    const from = at("n", "e", "e", "s");
    const turnedAndTraded = at("s", "w", "e", "s");
    expect(
      rowChange(recipe(["rotated", "swapped"]), from, turnedAndTraded)
    ).toBe("r90");
    expect(rowChange(recipe(["rotated"]), from, turnedAndTraded)).toBe("same");
  });

  it("redraws in place for changes that keep the shape", () => {
    expect(rowChange(recipe(["swapped"]), first, at("s", "w", "n", "e"))).toBe(
      "same"
    );
    expect(rowChange(recipe(["inverted"]), first, first)).toBe("same");
  });

  it("takes a mirror back with itself", () => {
    for (const change of ["mx", "my", "mnw", "mne"] as const)
      expect(rowChangeUndo(change)).toBe(rowChangeTransform(change));
    expect(rowChangeUndo("r90")).toBe("rotate(-90deg)");
  });
});

describe("rowMoves", () => {
  // Clockwise from east, a quarter turn is two places on.
  const ORDER = ["e", "se", "s", "sw", "w", "nw", "n", "ne"];
  const turn = (step: StepLocations, quarters: number): StepLocations => {
    const on = (location: string) =>
      ORDER[(ORDER.indexOf(location) + quarters * 2) % 8]!;
    return {
      leftStart: on(step.leftStart),
      leftEnd: on(step.leftEnd),
      rightStart: on(step.rightStart),
      rightEnd: on(step.rightEnd),
    };
  };
  const trade = (step: StepLocations): StepLocations => ({
    leftStart: step.rightStart,
    leftEnd: step.rightEnd,
    rightStart: step.leftStart,
    rightEnd: step.leftEnd,
  });
  const back = (row: StepLocations[]) =>
    [...row].reverse().map((step) => playedBackwards(step)!);
  const seed = [at("n", "e", "s", "w"), at("e", "se", "w", "nw")];

  it("knows which rows are the row above played backwards", () => {
    expect(rowsBackwards(recipe(["rotated"]), 4)).toEqual([
      false,
      false,
      false,
    ]);
    expect(rowsBackwards(recipe(["rewound"]), 2)).toEqual([true]);
    expect(
      rowsBackwards(recipe(["swapped", "rewound"], "with", "with"), 2)
    ).toEqual([true]);
    expect(
      rowsBackwards(recipe(["swapped", "rewound"], "with", "first"), 4)
    ).toEqual([true, true, true]);
    expect(
      rowsBackwards(recipe(["rotated", "rewound"], "with", "last"), 8)
    ).toEqual([false, false, false, true, false, false, false]);
  });

  // "Rewound + ½ Rotated + Swapped": each row is the one above, backwards,
  // turned half way, hands traded. Its first step is the last one above.
  it("finds the turn of a row that plays the one above backwards", () => {
    const next = (row: StepLocations[]) =>
      back(row).map((step) => trade(turn(step, 2)));
    const rows = [seed];
    for (let row = 1; row < 4; row++) rows.push(next(rows.at(-1)!));
    const chosen = recipe(["rotated", "swapped", "rewound"], "with", "with");
    expect(rowMoves(chosen, rows)).toEqual({
      changes: ["r180", "r180", "r180"],
      backwards: [true, true, true],
    });
    // Matched first step to first step, the turn is lost.
    expect(rowChange(chosen, rows[0]![0]!, rows[1]![0]!)).toBe("same");
  });

  // "¼ Rotated, then Rewound": four turned rows, then all of them backwards.
  it("turns back the other way after a LOOP that ends Rewound", () => {
    const first = [0, 1, 2, 3].map((quarters) =>
      seed.map((step) => turn(step, quarters))
    );
    const rows = [...first, ...[...first].reverse().map(back)];
    expect(
      rowMoves(recipe(["rotated", "rewound"], "with", "last"), rows)
    ).toEqual({
      changes: ["r90", "r90", "r90", "same", "r270", "r270", "r270"],
      backwards: [false, false, false, true, false, false, false],
    });
  });
});
