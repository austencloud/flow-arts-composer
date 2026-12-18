/**
 * The carry payload never changes a sequence in silence.
 *
 * Every sequence in the bundled public snapshot either comes back with the
 * same motions and letters (same content hash, prefloats kept) or is left out
 * and counted. A guest's own floats keep their type whichever way the app made
 * them, and an old 0-turn float travels as the float it is. The size budget is
 * measured on realistic worst cases.
 */
import { describe, expect, it } from "vitest";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import { computeHash } from "#lib/shared/library/services/sequence-content-hasher.js";
import { applyTurnToMotion } from "#lib/shared/create/services/apply-turns-to-motion.js";
import { stepToMotion } from "#lib/features/assemble-lab/services/builder-step-converter.js";
import {
  HandSide,
  MotionType,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { getHandpathDirection } from "#lib/shared/render/core/calculations/orientation.js";
import {
  buildCarryValue,
  carryParamLength,
  CARRY_BUDGET,
  CARRY_FRESH_MS,
  isCarryFresh,
  readCarryValue,
  toCarryWireItem,
  withCarrySpelling,
} from "#lib/shared/carry/carry-codec.js";
import { compressForURL } from "#lib/shared/navigation/services/sequence-codec.js";
import { loadCorpus } from "./carry-fixtures";

const MOTION_FIELDS = [
  "motionType",
  "rotationDirection",
  "startLocation",
  "endLocation",
  "turns",
  "startOrientation",
  "endOrientation",
  "prefloatMotionType",
  "prefloatRotationDirection",
] as const;

function motionView(motion: MotionData | undefined) {
  return MOTION_FIELDS.map((field) => motion?.[field] ?? null);
}

function stepsView(sequence: SequenceData) {
  return sequence.steps.map((step) => ({
    letter: step.letter ?? null,
    left: motionView(step.motions[HandSide.LEFT]),
    right: motionView(step.motions[HandSide.RIGHT]),
  }));
}

async function carryOne(sequence: SequenceData): Promise<SequenceData | null> {
  const built = await buildCarryValue([{ sequence }], {
    now: Date.now(),
    budget: 100_000,
  });
  if (!built.value) return null;
  return readCarryValue(built.value)!.items[0]!.sequence;
}

function withLastStep(
  sequence: SequenceData,
  hand: HandSide,
  motion: MotionData
): SequenceData {
  const steps = [...sequence.steps];
  const last = steps[steps.length - 1]!;
  steps[steps.length - 1] = {
    ...last,
    motions: { ...last.motions, [hand]: motion },
  } as StepData;
  return { ...sequence, steps };
}

function withHandPaths(sequence: SequenceData): SequenceData {
  const fill = <T extends { motions: Record<string, MotionData | undefined> }>(
    beat: T
  ): T => ({
    ...beat,
    motions: Object.fromEntries(
      Object.entries(beat.motions).map(([hand, m]) => [
        hand,
        m && {
          ...m,
          handPath: getHandpathDirection(m.startLocation, m.endLocation),
        },
      ])
    ),
  });
  return {
    ...sequence,
    steps: sequence.steps.map((step) => fill(step as never)),
    startPlacement: fill(sequence.startPlacement as never),
  } as SequenceData;
}

/** A carried sequence whose last step's left hand is a pro or anti shift. */
function lastShiftSequence(type: MotionType): SequenceData {
  const found = loadCorpus().find((sequence) => {
    const last = sequence.steps[sequence.steps.length - 1];
    return last?.motions[HandSide.LEFT]?.motionType === type;
  });
  if (!found) throw new Error(`no corpus sequence ending in ${type}`);
  return found;
}

describe("carry: the public snapshot", () => {
  it("every sequence comes back the same or is left out and counted", async () => {
    const corpus = loadCorpus();
    expect(corpus.length).toBe(568);
    let kept = 0;
    let leftOut = 0;
    let zeroTurnFloats = 0;
    let zeroTurnFloatsKept = 0;
    for (const sequence of corpus) {
      const hasZeroFloat = sequence.steps.some((step) =>
        [HandSide.LEFT, HandSide.RIGHT].some((hand) => {
          const m = step.motions[hand];
          return m?.motionType === MotionType.FLOAT && m.turns === 0;
        })
      );
      if (hasZeroFloat) zeroTurnFloats += 1;
      const back = await carryOne(sequence);
      if (!back) {
        leftOut += 1;
        continue;
      }
      kept += 1;
      if (hasZeroFloat) zeroTurnFloatsKept += 1;
      const source = withCarrySpelling(sequence);
      expect(await computeHash(back)).toBe(await computeHash(source));
      expect(stepsView(back)).toEqual(stepsView(source));
    }
    process.stderr.write(
      `[carry corpus] ${corpus.length} sequences: ${kept} carried unchanged, ${leftOut} left out and counted; ${zeroTurnFloats} hold a 0-turn float, ${zeroTurnFloatsKept} of them carried as real floats\n`
    );
    expect(kept + leftOut).toBe(corpus.length);
    // Measured 2026-12-17: one sequence mixes stored and unset hand paths.
    expect(leftOut).toBeLessThanOrEqual(1);
  });

  it("a sequence it cannot carry faithfully is counted, never sent", async () => {
    const sequence = lastShiftSequence(MotionType.PRO);
    // A plane the flat text cannot hold.
    const multiPlane = withLastStep(sequence, HandSide.LEFT, {
      ...sequence.steps[sequence.steps.length - 1]!.motions[HandSide.LEFT]!,
      plane: "floor" as never,
    });
    expect(await toCarryWireItem(multiPlane)).toBeNull();
    const built = await buildCarryValue(
      [{ sequence: multiPlane }, { sequence }],
      { now: 1 }
    );
    expect(built.included).toBe(1);
    expect(built.leftBehind).toBe(1);
    expect(readCarryValue(built.value)!.leftBehind).toBe(1);
  });
});

describe("carry: a guest's own float keeps its type", () => {
  for (const type of [MotionType.PRO, MotionType.ANTI]) {
    it(`applyTurnToMotion("fl") on ${type}`, async () => {
      const base = lastShiftSequence(type);
      const last = base.steps[base.steps.length - 1]!;
      const { motion } = applyTurnToMotion(
        "fl",
        last.motions[HandSide.LEFT]!,
        HandSide.LEFT,
        base.steps,
        base.steps.length - 1
      );
      expect(motion!.motionType).toBe(MotionType.FLOAT);
      expect(motion!.prefloatMotionType).toBe(type);
      const sequence = withLastStep(base, HandSide.LEFT, motion!);
      const back = await carryOne(sequence);
      expect(back).not.toBeNull();
      expect(stepsView(back!)).toEqual(stepsView(sequence));
    });
  }

  it("Assemble's converter (a float with no prefloat stored)", async () => {
    // Assemble stores a hand path on every motion, so its sequences do too.
    const base = withHandPaths(lastShiftSequence(MotionType.PRO));
    const last = base.steps[base.steps.length - 1]!;
    const left = last.motions[HandSide.LEFT]!;
    const canonical = applyTurnToMotion(
      "fl",
      left,
      HandSide.LEFT,
      base.steps,
      base.steps.length - 1
    ).motion!;
    const assembled = stepToMotion(
      {
        startLocation: left.startLocation,
        endLocation: left.endLocation,
        rotationDirection: left.rotationDirection,
        turnCount: -0.5,
        startOrientation: left.startOrientation,
        endOrientation: canonical.endOrientation,
      },
      HandSide.LEFT,
      GridMode.DIAMOND
    );
    expect(assembled.motionType).toBe(MotionType.FLOAT);
    expect(assembled.prefloatMotionType).toBeUndefined();
    const sequence = withLastStep(base, HandSide.LEFT, assembled);
    const back = await carryOne(sequence);
    expect(back).not.toBeNull();
    expect(stepsView(back!)).toEqual(stepsView(sequence));
  });

  it("a generated float (the Generate result mapping keeps prefloats)", async () => {
    const base = lastShiftSequence(MotionType.ANTI);
    const last = base.steps[base.steps.length - 1]!;
    const left = last.motions[HandSide.LEFT]!;
    const floated = applyTurnToMotion(
      "fl",
      left,
      HandSide.LEFT,
      base.steps,
      base.steps.length - 1
    ).motion!;
    // build-result-transformer.mapMotion: createMotionData with the engine's
    // strings, prefloat type and direction when the engine set them.
    const generated = createMotionData({
      motionType: MotionType.FLOAT,
      rotationDirection: RotationDirection.NO_ROTATION,
      startLocation: left.startLocation,
      endLocation: left.endLocation,
      startOrientation: left.startOrientation,
      endOrientation: floated.endOrientation,
      turns: "fl",
      hand: HandSide.LEFT,
      gridMode: GridMode.DIAMOND,
      prefloatMotionType: MotionType.ANTI,
      prefloatRotationDirection: left.rotationDirection,
    });
    const sequence = withLastStep(base, HandSide.LEFT, generated);
    const back = await carryOne(sequence);
    expect(back).not.toBeNull();
    expect(stepsView(back!)).toEqual(stepsView(sequence));
  });

  it("an old float stored with 0 turns travels as a real float", async () => {
    const old = loadCorpus().find((sequence) =>
      sequence.steps.some((step) =>
        [HandSide.LEFT, HandSide.RIGHT].some((hand) => {
          const m = step.motions[hand];
          return m?.motionType === MotionType.FLOAT && m.turns === 0;
        })
      )
    )!;
    expect(old).toBeDefined();
    const back = await carryOne(old);
    expect(back).not.toBeNull();
    const floats = back!.steps.flatMap((step) =>
      [HandSide.LEFT, HandSide.RIGHT]
        .map((hand) => step.motions[hand])
        .filter((m) => m?.motionType === MotionType.FLOAT)
    );
    expect(floats.length).toBeGreaterThan(0);
    expect(floats.every((m) => m!.turns === "fl")).toBe(true);
    expect(back!.steps.map((s) => s.letter)).toEqual(
      old.steps.map((s) => s.letter)
    );
  });
});

describe("carry: size", () => {
  function longest(count: number, length: number): SequenceData[] {
    const withFloat = (s: SequenceData) =>
      s.steps.some((step) =>
        [HandSide.LEFT, HandSide.RIGHT].some(
          (hand) => step.motions[hand]?.motionType === MotionType.FLOAT
        )
      );
    return loadCorpus()
      .filter((s) => s.steps.length === length)
      .sort((a, b) => Number(withFloat(b)) - Number(withFloat(a)))
      .slice(0, count);
  }

  it("four items at realistic worst: one carried as far as the budget allows, the rest counted", async () => {
    const worst = [...longest(1, 36), ...longest(3, 32)];
    expect(worst).toHaveLength(4);
    const built = await buildCarryValue(
      worst.map((sequence, index) => ({ sequence, open: index === 0 })),
      { now: Date.now(), app: "Facebook" }
    );
    expect(built.included + built.leftBehind).toBe(4);
    expect(carryParamLength(built.value!)).toBeLessThanOrEqual(CARRY_BUDGET);
    const read = readCarryValue(built.value, ["Facebook"])!;
    expect(read.items).toHaveLength(built.included);
    expect(read.leftBehind).toBe(built.leftBehind);
    expect(read.items[0]!.open).toBe(true);
    process.stderr.write(
      `[carry size] 4 items (36, 32, 32, 32 steps): ${built.included} fit, ${built.leftBehind} counted as left behind, ${carryParamLength(built.value!)} characters\n`
    );
  });

  it("an item that does not fit is counted, newest kept first", async () => {
    const worst = [...longest(1, 36), ...longest(3, 32)];
    const full = await buildCarryValue(
      worst.map((sequence) => ({ sequence })),
      { now: Date.now() }
    );
    // A budget one item short of the four.
    const budget = carryParamLength(full.value!) - 200;
    const built = await buildCarryValue(
      worst.map((sequence) => ({ sequence })),
      { now: Date.now(), budget }
    );
    expect(built.included).toBeLessThan(4);
    expect(built.included + built.leftBehind).toBe(4);
    expect(carryParamLength(built.value!)).toBeLessThanOrEqual(budget);
    const read = readCarryValue(built.value)!;
    expect(read.leftBehind).toBe(built.leftBehind);
    // The newest (first) item is the one kept.
    expect(await computeHash(read.items[0]!.sequence)).toBe(
      await computeHash(withCarrySpelling(worst[0]!))
    );
    process.stderr.write(
      `[carry size] budget ${budget}: ${built.included} fit, ${built.leftBehind} counted\n`
    );
  });

  for (const length of [12, 16, 32]) {
    it(`how many ${length}-step sequences fit`, async () => {
      const pool = longest(60, length);
      const built = await buildCarryValue(
        pool.map((sequence) => ({ sequence })),
        { now: Date.now(), app: "Instagram" }
      );
      expect(carryParamLength(built.value!)).toBeLessThanOrEqual(CARRY_BUDGET);
      expect(built.included + built.leftBehind).toBe(pool.length);
      process.stderr.write(
        `[carry size] ${length}-step: ${built.included} of ${pool.length} fit (${carryParamLength(built.value!)} characters)\n`
      );
    });
  }
});

describe("carry: reading", () => {
  it("ignores a broken or unknown-version value quietly", async () => {
    expect(readCarryValue("not a carry")).toBeNull();
    expect(readCarryValue("d1:%%%")).toBeNull();
    expect(
      readCarryValue(compressForURL(JSON.stringify({ v: 2, t: 1, i: [], m: 0 })))
    ).toBeNull();
    expect(
      readCarryValue(
        compressForURL(JSON.stringify({ v: 1, t: 1, i: [{ s: "junk" }], m: 0 }))
      )
    ).toBeNull();
  });

  it("shows only an app name the detector knows", async () => {
    const sequence = lastShiftSequence(MotionType.PRO);
    const built = await buildCarryValue([{ sequence }], {
      now: 1,
      app: "Visit evil.example",
    });
    expect(readCarryValue(built.value, ["Facebook"])!.app).toBeNull();
    const named = await buildCarryValue([{ sequence }], {
      now: 1,
      app: "Facebook",
    });
    expect(readCarryValue(named.value, ["Facebook"])!.app).toBe("Facebook");
  });

  it("holds no name, note, id or account", async () => {
    const sequence = {
      ...lastShiftSequence(MotionType.PRO),
      id: "secret-id-123",
      name: "Secret name",
      ownerId: "owner-uid-456",
    } as SequenceData;
    const built = await buildCarryValue([{ sequence }], { now: 1 });
    const { decompressFromURL } = await import(
      "#lib/shared/navigation/services/sequence-codec.js"
    );
    const text = decompressFromURL(built.value!);
    expect(text).not.toContain("secret-id-123");
    expect(text).not.toContain("Secret name");
    expect(text).not.toContain("owner-uid-456");
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["i", "m", "t", "v"]);
  });

  it("is fresh for 15 minutes", () => {
    const now = 1_000_000_000;
    expect(isCarryFresh(now - CARRY_FRESH_MS, now)).toBe(true);
    expect(isCarryFresh(now - CARRY_FRESH_MS - 1, now)).toBe(false);
    expect(isCarryFresh(now + 10 * 60_000, now)).toBe(false);
  });
});
