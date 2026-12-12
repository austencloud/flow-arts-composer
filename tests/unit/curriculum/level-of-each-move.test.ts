/**
 * Every move in the app's own tables, scored one beat at a time: no plain
 * diamond or box move may read above Level 3, and every skewed one reads 5.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calculateDifficultyLevel } from "#lib/shared/browse/services/sequence-difficulty-calculator.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";

function levelsIn(table: string): { moves: number; levels: number[] } {
  const [header, ...rows] = readFileSync(
    `static/data/pictographs/${table}PictographDataframe.csv`,
    "utf8"
  )
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));
  const column = (row: string[], name: string) => {
    const index = header!.indexOf(name);
    if (index < 0) throw new Error(`${table} has no ${name} column`);
    return row[index]!;
  };
  const hand = (row: string[], color: "blue" | "red") => ({
    motionType: column(row, `${color}MotionType`),
    startLocation: column(row, `${color}StartLocation`),
    endLocation: column(row, `${color}EndLocation`),
    startOrientation: "in",
    endOrientation: "in",
    turns: 0,
    isVisible: true,
  });
  const levels = rows.map((row) =>
    calculateDifficultyLevel([
      { motions: { left: hand(row, "blue"), right: hand(row, "red") } },
    ] as unknown as StepData[])
  );
  return { moves: rows.length, levels: [...new Set(levels)] };
}

describe("the level of each move in the tables", () => {
  it("leaves every diamond and box move at Level 1", () => {
    for (const table of ["Diamond", "Box"]) {
      const { moves, levels } = levelsIn(table);
      expect(moves).toBeGreaterThan(500);
      expect(levels).toEqual([1]);
    }
  });

  it("puts every move in the skewed table at Level 5", () => {
    expect(levelsIn("Skewed")).toEqual({ moves: 6272, levels: [5] });
  });
});
