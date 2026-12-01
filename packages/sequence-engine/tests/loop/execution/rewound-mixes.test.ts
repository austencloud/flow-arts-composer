/**
 * Rewound joined to the other changes (Zeno's measure, 2026-11-26, state
 * 4r). Three ways, where X is the other changes:
 * - "Rewound + X" (order "with"): the seed, then the seed backwards with X.
 * - "Rewound, then X" ("first"): the seed and its rewind, then all of that
 *   again with X.
 * - "X, then Rewound" ("last"): the whole X LOOP, then all of it backwards.
 *
 * The rule for where each builds is worked out here on its own, from angles,
 * not from the engine's maps: X must leave the start and the end where they
 * are for "with", the start only for "first", and "last" builds wherever X
 * builds. Every start and every end of both grids is tried.
 */
import { describe, expect, it } from "vitest";
import type { SequenceStep } from "../../../src/core/types/sequence-engine-types.js";
import {
  completeLOOPExtension,
  legacyExtensionSpec,
} from "../../../src/loop/execution/complete-loop-extension.js";
import { getLOOPSpecExpansionMultiplier } from "../../../src/loop/execution/spec-executor.js";
import {
  LOOPComponent,
  loopSpecFromLegacyRhythm,
  loopSpecFromWire,
  loopSpecToWire,
  specsAreEqual,
  symmetricSpec,
  validateLOOPSpec,
  type ComponentSpec,
  type LOOPSpec,
  type RewoundOrder,
} from "../../../src/loop/loop-spec.js";
import { LOOPType, Period } from "../../../src/loop/loop-types.js";
import {
  REFLECTION_AXES,
  type ReflectionAxis,
} from "../../../src/loop/placement-maps/strict-loop-placement-maps.js";
import { determineEndPlacementsForSpec } from "../../../src/loop/targeting/LOOPEndPlacementSelector.js";
import { gridPlacementDeriver } from "../../../src/core/placements/GridPlacementDeriver.js";
import {
  letterOf,
  placementsOf,
  seededRandom,
  seedsBetween,
  type TestGrid,
} from "../../helpers/loop-seeds.js";

const GRIDS: readonly TestGrid[] = ["diamond", "box"];

/** One two-pass move, as the test reads it by hand. */
interface Move {
  name: string;
  half?: boolean;
  axis?: ReflectionAxis;
  swap?: boolean;
  invert?: boolean;
}

const MOVES: Move[] = [
  { name: "Inverted", invert: true },
  { name: "Swapped", swap: true },
  { name: "Swapped + Inverted", swap: true, invert: true },
  { name: "half Rotated + Swapped", half: true, swap: true },
  { name: "half Rotated + Swapped + Inverted", half: true, swap: true, invert: true },
  ...REFLECTION_AXES.flatMap((axis): Move[] => [
    { name: `Reflected ${axis}`, axis },
    { name: `Reflected ${axis} + Inverted`, axis, invert: true },
    { name: `Reflected ${axis} + Swapped`, axis, swap: true },
    { name: `Reflected ${axis} + Swapped + Inverted`, axis, swap: true, invert: true },
  ]),
];

function specOf(move: Move, order?: RewoundOrder): LOOPSpec {
  const components = new Map<LOOPComponent, ComponentSpec>();
  if (order) components.set(LOOPComponent.REWOUND, { period: 2, order });
  if (move.half) components.set(LOOPComponent.ROTATED, { period: 2 });
  if (move.axis)
    components.set(LOOPComponent.MIRRORED, { period: 2, reflectionAxis: move.axis });
  if (move.swap) components.set(LOOPComponent.SWAPPED, { period: 2 });
  if (move.invert) components.set(LOOPComponent.INVERTED, { period: 2 });
  return symmetricSpec(components);
}

// Compass angles, north at 0.
const ANGLE: Record<string, number> = {
  n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315,
};
const AT: Record<number, string> = Object.fromEntries(
  Object.entries(ANGLE).map(([k, v]) => [v, k])
);
const LINE: Record<ReflectionAxis, number> = {
  "north-south": 0,
  "east-west": 90,
  "northeast-southwest": 45,
  "northwest-southeast": 135,
};
const norm = (a: number) => ((a % 360) + 360) % 360;

/** Where the move carries one location. */
function carry(move: Move, location: string): string {
  let angle = ANGLE[location]!;
  if (move.half) angle += 180;
  if (move.axis) angle = 2 * LINE[move.axis] - angle;
  return AT[norm(angle)]!;
}

/** True when the move leaves this placement exactly where it is, hand for hand. */
function fixes(move: Move, placement: string): boolean {
  const [left, right] = gridPlacementDeriver.getGridLocationsFromPlacement(placement);
  const [toLeft, toRight] = move.swap
    ? [carry(move, right), carry(move, left)]
    : [carry(move, left), carry(move, right)];
  return toLeft === left && toRight === right;
}

type HandPath = { left: string[]; right: string[] };

/** The step a seed step becomes when the move carries it, read by hand. */
function carried(move: Move, step: HandPath): HandPath {
  const [l, r] = move.swap ? [step.right, step.left] : [step.left, step.right];
  return {
    left: l.map((loc) => carry(move, loc)),
    right: r.map((loc) => carry(move, loc)),
  };
}

const ends = (s: SequenceStep): HandPath => ({
  left: [String(s.motions.left.startLocation), String(s.motions.left.endLocation)],
  right: [String(s.motions.right.startLocation), String(s.motions.right.endLocation)],
});
const backwards = (s: HandPath): HandPath => ({
  left: [...s.left].reverse(),
  right: [...s.right].reverse(),
});

const random = seededRandom(20261126);
const SEEDS = GRIDS.flatMap((grid) =>
  placementsOf(grid).flatMap((start) =>
    placementsOf(grid).flatMap((end) =>
      seedsBetween(grid, start, end, 2, random).map((seed) => ({
        grid,
        start,
        end,
        seed,
      }))
    )
  )
);

function tryComplete(seed: SequenceStep[], spec: LOOPSpec) {
  try {
    return completeLOOPExtension(seed, { spec });
  } catch {
    return null;
  }
}

/** One unbroken LOOP that comes home, every step a real pictograph. */
function expectSound(grid: TestGrid, steps: readonly SequenceStep[], label: string): void {
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i]!;
    const before = steps[i - 1]!;
    for (const hand of ["left", "right"] as const) {
      expect(step.motions[hand].startLocation, label).toBe(before.motions[hand].endLocation);
      expect(step.motions[hand].startOrientation, label).toBe(
        before.motions[hand].endOrientation
      );
    }
    expect(letterOf(grid, step), `${label} step ${i}`).not.toBeNull();
  }
  const start = steps[0]!;
  const last = steps.at(-1)!;
  for (const hand of ["left", "right"] as const) {
    expect(last.motions[hand].endLocation, label).toBe(start.motions[hand].startLocation);
    expect(last.motions[hand].endOrientation, label).toBe(
      start.motions[hand].startOrientation
    );
  }
}

describe("Rewound + X builds exactly where X leaves the start and the end", () => {
  it.each(MOVES.map((move) => [move.name, move] as const))("%s", (_name, move) => {
    const spec = specOf(move, "with");
    expect(validateLOOPSpec(spec)).toEqual([]);
    expect(getLOOPSpecExpansionMultiplier(spec)).toBe(2);
    for (const grid of GRIDS) {
      const all = placementsOf(grid);
      for (const start of all) {
        const expected = fixes(move, start) ? all.filter((p) => fixes(move, p)) : [];
        expect([...determineEndPlacementsForSpec(spec, start)].sort(), start).toEqual(
          expected.sort()
        );
      }
    }
    let built = 0;
    for (const { grid, start, end, seed } of SEEDS) {
      const allowed = fixes(move, start) && fixes(move, end);
      const result = tryComplete(seed, spec);
      const label = `${move.name} ${start}>${end}`;
      expect(result !== null, label).toBe(allowed);
      if (!result) continue;
      built++;
      const n = seed.length - 1;
      expectSound(grid, result.steps, label);
      if (result.reduced) continue;
      expect(result.steps.length - 1, label).toBe(n * 2 * result.orientationCycleCount);
      // Pass two is the seed played backwards, carried by X.
      for (let i = 0; i < n; i++)
        expect(ends(result.steps[n + 1 + i]!), label).toEqual(
          carried(move, backwards(ends(seed[n - i]!)))
        );
    }
    expect(built).toBeGreaterThan(0);
  });
});

describe("Rewound, then X builds from exactly the starts X leaves where they are", () => {
  it.each(MOVES.map((move) => [move.name, move] as const))("%s", (_name, move) => {
    const spec = specOf(move, "first");
    expect(validateLOOPSpec(spec)).toEqual([]);
    expect(getLOOPSpecExpansionMultiplier(spec)).toBe(4);
    for (const grid of GRIDS)
      for (const start of placementsOf(grid))
        expect([...determineEndPlacementsForSpec(spec, start)].sort(), start).toEqual(
          fixes(move, start) ? [...placementsOf(grid)].sort() : []
        );
    let built = 0;
    for (const { grid, start, end, seed } of SEEDS) {
      const result = tryComplete(seed, spec);
      const label = `${move.name} ${start}>${end}`;
      expect(result !== null, label).toBe(fixes(move, start));
      if (!result) continue;
      built++;
      const n = seed.length - 1;
      expectSound(grid, result.steps, label);
      // It comes home facing as it began in one time through.
      expect(result.orientationCycleCount, label).toBe(1);
      if (result.reduced) continue;
      expect(result.steps.length - 1, label).toBe(4 * n);
      const round = [
        ...seed.slice(1).map(ends),
        ...seed.slice(1).reverse().map((s) => backwards(ends(s))),
      ];
      result.steps.slice(1, 2 * n + 1).forEach((step, i) =>
        expect(ends(step), label).toEqual(round[i])
      );
      result.steps.slice(2 * n + 1).forEach((step, i) =>
        expect(ends(step), label).toEqual(carried(move, round[i]!))
      );
    }
    expect(built).toBeGreaterThan(0);
  });
});

describe("X, then Rewound builds wherever X builds", () => {
  const spread: [string, LOOPSpec][] = [
    ["quarter Rotated", loopSpecFromLegacyRhythm(LOOPType.ROTATED, 4)],
    ["half Rotated", loopSpecFromLegacyRhythm(LOOPType.ROTATED, 2)],
    ["Swapped", loopSpecFromLegacyRhythm(LOOPType.SWAPPED, 2)],
    ["Reflected", loopSpecFromLegacyRhythm(LOOPType.MIRRORED, 2)],
    ["Swapped + Inverted", loopSpecFromLegacyRhythm(LOOPType.SWAPPED_INVERTED, 2)],
    ["quarter Rotated, Swapped", legacyExtensionSpec(LOOPType.ROTATED_SWAPPED, Period.QUARTERED)],
    ["quarter Rotated, Inverted", legacyExtensionSpec(LOOPType.ROTATED_INVERTED, Period.QUARTERED)],
  ];
  it.each(spread)("%s", (name, move) => {
    const components = new Map(move.left!.components);
    components.set(LOOPComponent.REWOUND, { period: 2, order: "last" });
    const spec = symmetricSpec(components);
    expect(validateLOOPSpec(spec)).toEqual([]);
    expect(getLOOPSpecExpansionMultiplier(spec)).toBe(2 * getLOOPSpecExpansionMultiplier(move));
    let built = 0;
    for (const { grid, start, end, seed } of SEEDS) {
      expect(determineEndPlacementsForSpec(spec, start)).toEqual(
        determineEndPlacementsForSpec(move, start)
      );
      const alone = tryComplete(seed, move);
      const result = tryComplete(seed, spec);
      const label = `${name} ${start}>${end}`;
      expect(result !== null, label).toBe(alone !== null);
      if (!result || !alone) continue;
      built++;
      expectSound(grid, result.steps, label);
      // A LOOP followed by itself backwards comes home facing too.
      expect(result.orientationCycleCount, label).toBe(1);
      if (result.reduced) continue;
      const n = seed.length - 1;
      const xLength = n * getLOOPSpecExpansionMultiplier(move);
      expect(result.steps.length - 1, label).toBe(2 * xLength);
      const firstHalf = result.steps.slice(1, xLength + 1);
      result.steps.slice(xLength + 1).forEach((step, i) =>
        expect(ends(step), label).toEqual(backwards(ends(firstHalf[xLength - 1 - i]!)))
      );
    }
    expect(built).toBeGreaterThan(0);
  });
});

describe("Rewound orders the engine refuses", () => {
  const rules = (components: [LOOPComponent, ComponentSpec][]) =>
    validateLOOPSpec(symmetricSpec(new Map(components))).map((e) => e.rule);

  it("refuses a quarter turn, a half turn without Swapped, two lines and an overlay with + and then", () => {
    for (const order of ["with", "first"] as const) {
      const rewound: [LOOPComponent, ComponentSpec] = [LOOPComponent.REWOUND, { period: 2, order }];
      expect(
        rules([rewound, [LOOPComponent.ROTATED, { period: 4 }], [LOOPComponent.SWAPPED, { period: 2 }]])
      ).toContain("rewound_order_move");
      expect(rules([rewound, [LOOPComponent.ROTATED, { period: 2 }]])).toContain(
        "rewound_order_move"
      );
      expect(
        rules([rewound, [LOOPComponent.MIRRORED, { period: 2 }], [LOOPComponent.FLIPPED, { period: 2 }]])
      ).toContain("rewound_order_move");
      expect(
        rules([rewound, [LOOPComponent.INVERTED, { period: 2, mode: "overlay" }]])
      ).toContain("rewound_order_move");
    }
  });

  it("refuses an order anywhere but on a Rewound that has something to join", () => {
    expect(rules([[LOOPComponent.REWOUND, { period: 2, order: "with" }]])).toContain(
      "rewound_order_alone"
    );
    expect(
      rules([
        [LOOPComponent.REWOUND, { period: 2 }],
        [LOOPComponent.SWAPPED, { period: 2, order: "with" }],
      ])
    ).toContain("rewound_order_component");
    expect(
      rules([
        [LOOPComponent.REWOUND, { period: 2, order: "sideways" as RewoundOrder }],
        [LOOPComponent.SWAPPED, { period: 2 }],
      ])
    ).toContain("rewound_order_value");
  });

  it("lets a quarter turn come before Rewound", () => {
    expect(
      rules([
        [LOOPComponent.REWOUND, { period: 2, order: "last" }],
        [LOOPComponent.ROTATED, { period: 4 }],
      ])
    ).toEqual([]);
  });

  it("refuses a start no ending can fit, instead of reading an empty list as anything goes", () => {
    const swapped: Move = { name: "Swapped", swap: true };
    const unfit = SEEDS.find((s) => !fixes(swapped, s.start))!;
    expect(() => completeLOOPExtension(unfit.seed, { spec: specOf(swapped, "first") })).toThrow();
  });
});

describe("Rewound orders survive the wire and compare by order", () => {
  const swapped: Move = { name: "Swapped", swap: true };
  it.each(["with", "first", "last"] as const)("%s", (order) => {
    const spec = specOf(swapped, order);
    const wire = loopSpecToWire(spec);
    expect(wire.left?.rewound).toEqual({ period: 2, order });
    const back = loopSpecFromWire(JSON.parse(JSON.stringify(wire)));
    expect(specsAreEqual(back.left, spec.left)).toBe(true);
    expect(loopSpecToWire(back)).toEqual(wire);
    for (const other of ["with", "first", "last"] as const)
      if (other !== order)
        expect(specsAreEqual(specOf(swapped, other).left, spec.left)).toBe(false);
    expect(specsAreEqual(specOf(swapped).left, spec.left)).toBe(false);
  });
});
