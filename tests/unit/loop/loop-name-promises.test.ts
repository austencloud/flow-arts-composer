/**
 * A LOOP's name is a promise about its passes. `loopName` works the name out
 * from a spec; `promisedPasses` reads the promise back from the words alone;
 * and the built sequence is read pass by pass to see whether it keeps it.
 * The two directions are written apart on purpose: a name that lies shows up
 * as a LOOP that breaks its promise.
 */
import { describe, expect, it, vi } from "vitest";
import {
  ALL_LOOP_TYPES,
  HALVED_LOOPS,
  LOOPType as EngineLOOPType,
  Period as EnginePeriod,
  QUARTERED_LOOPS,
  completeLOOPExtension,
  getLOOPSpecExpansionMultiplier,
  isLegacyLOOPSeedValid,
  loopSpecFromWire,
  validateLOOPSpec,
  type LOOPSpec,
} from "@tka/sequence-engine/loop";
import { calculateEndOrientation } from "../../../packages/sequence-engine/src/core/orientation/OrientationCalculator";
import { SequenceBuilder } from "../../../packages/sequence-engine/src/generation/index";
import {
  CsvVariationProvider,
  loadBoxVariations,
  loadDiamondVariations,
} from "../../../packages/sequence-engine/tests/helpers/csv-variations";
import {
  generateLoopName as spokenGenerateName,
  loopName as spokenName,
} from "#lib/shared/create/services/loop-name.js";
import {
  generateLOOPType,
  quarterInversionSupported,
  resolveLoopConfig,
} from "#lib/shared/create/services/loop-type-utils.js";
import { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Step = any;

// A fraction is held to its word by a no-break space.
const NBSP = String.fromCharCode(0xa0);
const plain = (name: string) => name.replaceAll(NBSP, " ");
const loopName = (spec: LOOPSpec, startPlacement?: string) =>
  plain(spokenName(spec, { startPlacement }));
const generateLoopName = (...args: Parameters<typeof spokenGenerateName>) =>
  plain(spokenGenerateName(...args));

// ── What the words promise ────────────────────────────────────────────────

interface Pass {
  turn: number;
  reflected: number;
  swapped: number;
  inverted: number;
}

function promisedPasses(name: string): Pass[] {
  const [head, tail] = name.split(", then ");
  const parts = head!.split(" + ").map((part) => {
    const match = part.match(/^([¼½]) (\w+)$/);
    return match
      ? { every: match[1] === "¼" ? 4 : 2, word: match[2]! }
      : { every: 0, word: part };
  });
  const then = tail ? tail.split(" + ") : [];
  const has = (word: string) => parts.some((part) => part.word === word);
  const rotated = parts.find((part) => part.word === "Rotated");
  if (!rotated) {
    return [0, 1].map((j) => ({
      turn: 0,
      reflected: j && has("Reflected") ? 1 : 0,
      swapped: j && has("Swapped") ? 1 : 0,
      inverted: j && has("Inverted") ? 1 : 0,
    }));
  }
  const on = (word: string, pass: number, round: number) => {
    const part = parts.find((candidate) => candidate.word === word);
    const inRound = part
      ? Math.floor((pass * part.every) / rotated.every) % 2
      : 0;
    return (inRound + (round && then.includes(word) ? 1 : 0)) % 2;
  };
  const passes: Pass[] = [];
  for (let round = 0; round < (then.length ? 2 : 1); round++) {
    for (let pass = 0; pass < rotated.every; pass++) {
      passes.push({
        turn: (pass * 4) / rotated.every,
        reflected: on("Reflected", pass, round),
        swapped: on("Swapped", pass, round),
        inverted: on("Inverted", pass, round),
      });
    }
  }
  return passes;
}

// ── What the sequence does ────────────────────────────────────────────────

const LOCATIONS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const wrap = (n: number) => ((n % 8) + 8) % 8;
const GRID_MOVES: {
  turn: number;
  reflected: number;
  /** Which line reflects, or -1 for a turn. */
  line: number;
  map: (i: number) => number;
}[] = [
  { turn: 0, reflected: 0, line: -1, map: (i) => i },
  { turn: 1, reflected: 0, line: -1, map: (i) => wrap(i + 2) },
  { turn: 2, reflected: 0, line: -1, map: (i) => wrap(i + 4) },
  { turn: 3, reflected: 0, line: -1, map: (i) => wrap(i + 6) },
  ...[0, 2, 4, 6].map((k) => ({
    turn: 0,
    reflected: 1,
    line: k,
    map: (i: number) => wrap(k - i),
  })),
];
const HANDS = ["left", "right"] as const;
const FLIP_SPIN: Record<string, string> = { cw: "ccw", ccw: "cw" };
const FLIP_TYPE: Record<string, string> = { pro: "anti", anti: "pro" };

/** Every move that carries one hand's first pass onto its later one. */
type Move = Pass & { line: number };

function handMoves(first: Step[], later: Step[], hand: 0 | 1): Move[] {
  const found: Move[] = [];
  for (const move of GRID_MOVES)
    for (const swapped of [0, 1])
      for (const inverted of [0, 1]) {
        const turnsOver = (move.reflected ^ inverted) === 1;
        const keeps = first.every((step, i) => {
          const from = step.motions[HANDS[swapped ? 1 - hand : hand]!];
          const to = later[i].motions[HANDS[hand]!];
          const at = (location: string) =>
            LOCATIONS[move.map(LOCATIONS.indexOf(location))];
          const spin = from.rotationDirection;
          return (
            at(from.startLocation) === to.startLocation &&
            at(from.endLocation) === to.endLocation &&
            (inverted
              ? (FLIP_TYPE[from.motionType] ?? from.motionType)
              : from.motionType) === to.motionType &&
            (turnsOver ? (FLIP_SPIN[spin] ?? spin) : spin) ===
              to.rotationDirection
          );
        });
        if (keeps)
          found.push({
            turn: move.turn,
            reflected: move.reflected,
            line: move.line,
            swapped,
            inverted,
          });
      }
  return found;
}

function keepsName(name: string, steps: Step[], seedLength: number): boolean {
  const promise = promisedPasses(name);
  const built = steps.length / seedLength;
  if (!Number.isInteger(built)) return false;
  // A seed that is symmetrical already makes a later round repeat an earlier
  // one, and the engine folds it away. The LOOP goes around, so read on.
  const count = Math.max(built, promise.length);
  if (count % promise.length !== 0 || count % built !== 0) return false;
  const pass = (i: number) =>
    steps.slice((i % built) * seedLength, ((i % built) + 1) * seedLength);
  const seen = ([0, 1] as const).map((hand) =>
    Array.from({ length: count }, (_, i) => handMoves(pass(0), pass(i), hand))
  );
  // A reflection of the whole figure uses one line for both hands. Only a
  // name that says Counterpart promises a line for each hand.
  const counterpart = name.includes("Counterpart");
  return ([1, -1] as const).some((direction) =>
    Array.from({ length: count }, (_, i) => {
      const want = promise[i % promise.length]!;
      const fits = (move: Move) =>
        move.reflected === want.reflected &&
        move.swapped === want.swapped &&
        move.inverted === want.inverted &&
        // Which line reflects is not part of the name.
        (move.reflected === 1 ||
          move.turn === (((want.turn * direction) % 4) + 4) % 4);
      const [left, right] = seen.map((hand) => hand[i]!.filter(fits)) as [
        Move[],
        Move[],
      ];
      if (!want.reflected) return left.length > 0 && right.length > 0;
      return left.some((a) =>
        right.some((b) => (a.line === b.line) !== counterpart)
      );
    }).every(Boolean)
  );
}

// ── Seeds ─────────────────────────────────────────────────────────────────

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const VARIATIONS = {
  diamond: loadDiamondVariations() as Step[],
  box: loadBoxVariations() as Step[],
};

/** Random two-step seeds, one bank for every start and end placement. */
function seedBank(grid: keyof typeof VARIATIONS, perPair: number) {
  const pick = random(20261125);
  const byStart = new Map<string, Step[]>();
  for (const variation of VARIATIONS[grid]) {
    const list = byStart.get(variation.startPlacement) ?? [];
    list.push(variation);
    byStart.set(variation.startPlacement, list);
  }
  const bank = new Map<string, Step[][]>();
  for (let i = 0; i < 12000; i++) {
    const starts = [...byStart.keys()];
    const start = starts[Math.floor(pick() * starts.length)]!;
    const steps: Step[] = [];
    let at = start;
    for (let n = 0; n < 2; n++) {
      const options = byStart
        .get(at)!
        .filter(
          (option) =>
            n === 0 ||
            HANDS.every(
              (hand) =>
                option[`${hand}Motion`].startLocation ===
                steps[n - 1]!.motions[hand].endLocation
            )
        );
      if (!options.length) break;
      const option = options[Math.floor(pick() * options.length)]!;
      steps.push({
        id: `step-${n + 1}`,
        stepNumber: n + 1,
        letter: option.letter,
        startPlacement: option.startPlacement,
        endPlacement: option.endPlacement,
        motions: Object.fromEntries(
          HANDS.map((hand) => [
            hand,
            { ...option[`${hand}Motion`], turns: 0, gridMode: grid },
          ])
        ),
      });
      at = option.endPlacement;
    }
    if (steps.length < 2) continue;
    const key = `${start},${at}`;
    const list = bank.get(key) ?? [];
    if (list.length >= perPair) continue;
    list.push(withOrientations(steps, grid));
    bank.set(key, list);
  }
  return bank;
}

function withOrientations(steps: Step[], grid: string): Step[] {
  const first = steps[0]!;
  const start = {
    id: "step-0",
    stepNumber: 0,
    letter: "α",
    startPlacement: first.startPlacement,
    endPlacement: first.startPlacement,
    motions: Object.fromEntries(
      HANDS.map((hand) => [
        hand,
        {
          hand,
          motionType: "static",
          rotationDirection: "noRotation",
          startLocation: first.motions[hand].startLocation,
          endLocation: first.motions[hand].startLocation,
          startOrientation: "in",
          endOrientation: "in",
          turns: 0,
          gridMode: grid,
        },
      ])
    ),
  };
  for (const hand of HANDS) {
    let facing: any = "in";
    for (const step of steps) {
      const motion = step.motions[hand];
      motion.startOrientation = facing;
      motion.endOrientation = facing = calculateEndOrientation(motion);
    }
  }
  return [start, ...steps];
}

const BANKS = {
  diamond: seedBank("diamond", 4),
  box: seedBank("box", 4),
};

// ── The promises ──────────────────────────────────────────────────────────

describe.each(["diamond", "box"] as const)("LOOP names on %s", (grid) => {
  it("Extend keeps the promise of every name it lists", () => {
    const kept = new Map<string, number>();
    const broken: string[] = [];
    for (const [pair, seeds] of BANKS[grid]) {
      const [start, end] = pair.split(",") as [string, string];
      const quarters =
        start !== end && !HALVED_LOOPS.has(pair) && QUARTERED_LOOPS.has(pair);
      const period = quarters ? EnginePeriod.QUARTERED : EnginePeriod.HALVED;
      for (const type of ALL_LOOP_TYPES) {
        if (type === EngineLOOPType.REWOUND) continue;
        if (!isLegacyLOOPSeedValid(start, end, type, period)) continue;
        for (const seed of seeds) {
          let done;
          try {
            done = completeLOOPExtension(structuredClone(seed), {
              loopType: type,
              period,
            });
          } catch {
            continue; // Extend refuses this seed, so no name is shown applied.
          }
          const name = loopName(done.spec, start);
          const body = done.steps.filter((step) => step.stepNumber > 0);
          if (keepsName(name, body, seed.length - 1)) {
            kept.set(name, (kept.get(name) ?? 0) + 1);
          } else {
            broken.push(`${type} ${period} ${pair}: ${name}`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
    // The three mixes that Generate builds otherwise by quarters.
    for (const name of [
      "¼ Rotated + ¼ Swapped",
      "¼ Rotated + ¼ Inverted",
      "¼ Rotated + ¼ Swapped + ¼ Inverted",
      "½ Rotated",
      "¼ Rotated",
      "Reflected",
      // From an adjacent start each hand reflects on its own line.
      "½ Rotated, then Reflected + Counterpart",
      "½ Rotated, then Reflected + Counterpart + Inverted",
    ])
      expect(kept.get(name) ?? 0, name).toBeGreaterThan(0);
  }, 120_000);

  it("Generate keeps the promise of every name on its card", () => {
    const data = VARIATIONS[grid];
    const starts = [...new Set(data.map((option) => option.startPlacement))];
    const kept = new Map<string, number>();
    const broken: string[] = [];
    // The real builder, because it is what turns a LOOP down when no seed
    // holds it. Its picks are seeded so a failure can be run again.
    const pick = vi.spyOn(Math, "random").mockImplementation(random(20261125));
    try {
      for (const { name, type, period, spec } of generateNames()) {
        const passes = getLOOPSpecExpansionMultiplier(spec);
        for (const startPlacement of starts.flatMap((at) => [at, at])) {
          let body: Step[];
          try {
            body = new SequenceBuilder(new CsvVariationProvider(data))
              .build({
                gridMode: grid,
                level: 1,
                startPlacement,
                length: 2,
                constraintOptions: { propContinuity: "allow-reversals" },
                loop: {
                  type: type as any,
                  period: period as any,
                  useTargetedGeneration: true,
                  loopSpec: spec,
                  requestedTotalLength: 2 * passes,
                },
              } as any)
              .sequence.slice(1) as Step[];
          } catch {
            continue; // Generate turns this one down, so nothing is named.
          }
          expect(body.length).toBe(2 * passes);
          // The builder may answer a two-step seed with the LOOP run twice
          // over a single step.
          if (keepsName(name, body, 2) || keepsName(name, body, 1))
            kept.set(name, (kept.get(name) ?? 0) + 1);
          else broken.push(`${name}: ${startPlacement}`);
        }
      }
    } finally {
      pick.mockRestore();
    }
    expect(broken).toEqual([]);
    expect(
      generateNames()
        .map(({ name }) => name)
        // The picker offers this one and the builder turns it down.
        .filter((name) => !kept.has(name) && name !== "¼ Rotated + ¼ Inverted")
    ).toEqual([]);
  }, 120_000);
});

function generateNames(): {
  name: string;
  type: string;
  period: string;
  spec: LOOPSpec;
}[] {
  const all = [
    LOOPComponent.ROTATED,
    LOOPComponent.MIRRORED,
    LOOPComponent.SWAPPED,
    LOOPComponent.INVERTED,
  ];
  const found = new Map<
    string,
    { type: string; period: string; spec: LOOPSpec }
  >();
  for (let mask = 1; mask < 16; mask++) {
    const components = new Set(all.filter((_, i) => mask & (1 << i)));
    const type = generateLOOPType(components);
    if (!type) continue;
    for (const period of components.has(LOOPComponent.ROTATED)
      ? ["halved", "quartered"]
      : ["halved"])
      for (const inversionInterval of components.has(LOOPComponent.INVERTED)
        ? ([2, 4] as const)
        : ([2] as const)) {
        // Every quarter only exists laid over the finished sequence, and at
        // halfway both modes build the same LOOP.
        const inversionMode =
          inversionInterval === 4 ? ("overlay" as const) : ("expand" as const);
        const rhythm = {
          rotationInterval:
            period === "quartered" ? (4 as const) : (2 as const),
          inversionInterval,
          inversionMode,
          reflectionAxis: "north-south" as const,
        };
        if (
          inversionInterval === 4 &&
          !quarterInversionSupported(components, rhythm)
        )
          continue;
        const { loopSpecWire } = resolveLoopConfig(type, period, {
          inversionInterval,
          inversionMode,
        });
        const spec = loopSpecFromWire(loopSpecWire!);
        if (validateLOOPSpec(spec).length) continue;
        found.set(loopName(spec), { type, period, spec });
      }
  }
  return [...found].map(([name, built]) => ({ name, ...built }));
}

describe("every name Generate can show", () => {
  it("is one Austen settled", () => {
    expect(
      generateNames()
        .map(({ name }) => name)
        .sort()
    ).toMatchInlineSnapshot(`
      [
        "Inverted",
        "Reflected",
        "Reflected + Inverted",
        "Reflected + Swapped",
        "Reflected + Swapped + Inverted",
        "Swapped",
        "Swapped + Inverted",
        "¼ Rotated",
        "¼ Rotated + ¼ Inverted",
        "¼ Rotated + ½ Inverted, then Reflected",
        "¼ Rotated + ½ Inverted, then Reflected + Swapped",
        "¼ Rotated + ½ Inverted, then Swapped",
        "¼ Rotated, then Inverted",
        "¼ Rotated, then Reflected",
        "¼ Rotated, then Reflected + Inverted",
        "¼ Rotated, then Reflected + Swapped",
        "¼ Rotated, then Reflected + Swapped + Inverted",
        "¼ Rotated, then Swapped",
        "¼ Rotated, then Swapped + Inverted",
        "½ Rotated",
        "½ Rotated + ½ Inverted",
        "½ Rotated + ½ Inverted, then Reflected",
        "½ Rotated + ½ Inverted, then Reflected + Swapped",
        "½ Rotated + ½ Swapped",
        "½ Rotated + ½ Swapped + ½ Inverted",
        "½ Rotated, then Reflected",
        "½ Rotated, then Reflected + Inverted",
        "½ Rotated, then Reflected + Swapped",
        "½ Rotated, then Reflected + Swapped + Inverted",
      ]
    `);
  });

  it("is the same at halfway whichever way inversion is built", () => {
    for (const type of [
      "rotated_inverted",
      "mirrored_rotated_inverted_swapped",
    ])
      for (const period of ["halved", "quartered"]) {
        const named = (inversionMode: "expand" | "overlay") =>
          generateLoopName(type, period, {
            inversionInterval: 2,
            inversionMode,
          });
        expect(named("expand")).toBe(named("overlay"));
      }
  });
});
