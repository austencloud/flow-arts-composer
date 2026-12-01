/**
 * Seeds for LOOP tests, walked through the real pictograph tables so every
 * step is a pictograph the app can draw. The walk is seeded, so a failure
 * names the same seed every run.
 */
import type {
  MotionData,
  SequenceStep,
} from "../../src/core/types/sequence-engine-types.js";
import type { PictographData } from "../../src/generation/constraints/types.js";
import { updateStepOrientations } from "../../src/loop/execution/orientation-helpers.js";
import { findLetterByMotions } from "../../src/loop/LetterLookup.js";
import { loadBoxVariations, loadDiamondVariations } from "./csv-variations.js";

export type TestGrid = "diamond" | "box";

const TABLES: Record<TestGrid, PictographData[]> = {
  diamond: loadDiamondVariations(),
  box: loadBoxVariations(),
};

export function pictographsOf(grid: TestGrid): PictographData[] {
  return TABLES[grid];
}

/** Every placement a step can start from on this grid, sorted. */
export function placementsOf(grid: TestGrid): string[] {
  return [...new Set(TABLES[grid].map((row) => row.startPlacement as string))].sort();
}

/** A small deterministic random source (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function motionOf(row: PictographData, hand: "left" | "right", turns: number): MotionData {
  const source = (hand === "left" ? row.leftMotion : row.rightMotion) as unknown as MotionData;
  const travels = source.motionType === "pro" || source.motionType === "anti";
  return {
    ...source,
    hand,
    turns: travels ? turns : 0,
    startOrientation: "in",
    endOrientation: "in",
  } as MotionData;
}

/**
 * A step-0 start and the given table rows as numbered steps, with each prop's
 * facing carried from step to step the way the app carries it.
 */
export function seedFromRows(
  rows: readonly PictographData[],
  turns: readonly number[] = []
): SequenceStep[] {
  const first = rows[0]!;
  const start = {
    id: "start",
    stepNumber: 0,
    duration: 1,
    letter: null,
    startPlacement: first.startPlacement,
    endPlacement: first.startPlacement,
    motions: Object.fromEntries(
      (["left", "right"] as const).map((hand) => {
        const motion = motionOf(first, hand, 0);
        return [
          hand,
          {
            ...motion,
            motionType: "static",
            rotationDirection: "noRotation",
            endLocation: motion.startLocation,
          },
        ];
      })
    ),
  } as unknown as SequenceStep;
  const out: SequenceStep[] = [start];
  rows.forEach((row, index) => {
    const step = {
      id: `step-${index + 1}`,
      stepNumber: index + 1,
      duration: 1,
      letter: row.letter,
      startPlacement: row.startPlacement,
      endPlacement: row.endPlacement,
      motions: {
        left: motionOf(row, "left", turns[index] ?? 0),
        right: motionOf(row, "right", turns[index] ?? 0),
      },
    } as unknown as SequenceStep;
    out.push(updateStepOrientations(step, out.at(-1)!));
  });
  return out;
}

/**
 * Up to `count` different seeds of one to three steps from `start` to `end`.
 * Every second seed has turns on its pro and anti motions, so facing matters.
 */
export function seedsBetween(
  grid: TestGrid,
  start: string,
  end: string,
  count: number,
  random: () => number
): SequenceStep[][] {
  const table = TABLES[grid];
  const seeds: SequenceStep[][] = [];
  const seen = new Set<string>();
  for (let attempt = 0; seeds.length < count && attempt < count * 400; attempt++) {
    const length = 1 + Math.floor(random() * 3);
    const rows: PictographData[] = [];
    let at = start;
    for (let i = 0; i < length; i++) {
      const options = table.filter((row) => row.startPlacement === at);
      const row = options[Math.floor(random() * options.length)]!;
      rows.push(row);
      at = row.endPlacement as string;
    }
    if (at !== end) continue;
    const id = rows.map((row) => JSON.stringify(row)).join("/");
    if (seen.has(id)) continue;
    seen.add(id);
    const withTurns = seeds.length % 2 === 1;
    seeds.push(
      seedFromRows(
        rows,
        rows.map(() => (withTurns ? 1 + Math.floor(random() * 2) : 0))
      )
    );
  }
  return seeds;
}

/** The pictograph letter a step's motions draw, or null when none does. */
export function letterOf(grid: TestGrid, step: SequenceStep): string | null {
  return findLetterByMotions(
    step.motions.left as never,
    step.motions.right as never,
    TABLES[grid] as never
  );
}

/** A compact, stable reading of a sequence, for pinning results. */
export function readSequence(steps: readonly SequenceStep[]): string {
  return steps
    .map((step) =>
      [
        step.stepNumber,
        step.letter ?? "-",
        step.startPlacement,
        step.endPlacement,
        ...(["left", "right"] as const).map((hand) => {
          const m = step.motions[hand];
          return [
            m.motionType,
            m.rotationDirection,
            m.startLocation,
            m.endLocation,
            m.startOrientation,
            m.endOrientation,
            m.turns,
          ].join(" ");
        }),
      ].join("|")
    )
    .join("\n");
}
