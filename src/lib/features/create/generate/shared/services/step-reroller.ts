/**
 * Step Reroller
 *
 * Changes one step of a made sequence and keeps the rest. Regenerate throws
 * every step away; this finds a new move for one step that still starts where
 * the step before it ended and ends where the step after it starts, chosen
 * under the same Generate settings (GenerationOrchestrator.generateStepForGap).
 *
 * A LOOP repeats its first part. Rerolling a step in a LOOP changes the step
 * in that first part that it was made from, then runs the LOOP again through
 * Extend (SequenceExtender), so the change shows in every repetition and the
 * LOOP stays the same LOOP. Before that, the LOOP's recipe is proven: its
 * first part, run through Extend, must give back the exact sequence on
 * screen. A LOOP whose recipe can't be proven is not rerolled.
 *
 * A new step that leaves the props facing the way the old one did is
 * preferred, since nothing after it changes. Otherwise the later props turn
 * to follow while their moves stay the same; in a LOOP that counts only if
 * the LOOP still comes back to its start in as many steps.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { GenerationOptions } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import {
  Period,
  type LOOPType,
} from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import type { GenerationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
import type {
  ExtensionOptions,
  SequenceExtender,
} from "#lib/features/create/shared/services/sequence-extender.js";
import { recalculateAllOrientations } from "#lib/shared/create/services/orientation-propagation.js";
import { processReversals } from "#lib/shared/create/services/reversal-detector.js";
import { deriveWordFromBeats } from "#lib/shared/foundation/services/word-deriver.js";
import { loopSpecFromWire } from "@tka/sequence-engine/loop";

export type RerollOutcome =
  | {
      kind: "rerolled";
      sequence: SequenceData;
      /** Step numbers (1-based) whose move changed. */
      changedSteps: number[];
    }
  /** Every move that fits this gap under these settings is the one there. */
  | { kind: "no-other-step" }
  /** The sequence can't be rerolled a step at a time (a LOOP whose recipe
   *  could not be proven, a blank step, a step number out of range). */
  | { kind: "unsupported"; reason: string };

/** The part a LOOP repeats, and how Extend repeats it. */
interface LoopRecipe {
  partLength: number;
  extension: ExtensionOptions;
}

type GapGenerator = Pick<GenerationOrchestrator, "generateStepForGap">;
type LoopExtender = Pick<SequenceExtender, "extendSequence">;

/** How many tries the generator gets to find a different move for one gap. */
const GAP_TRIES = 12;

/** Rounds of fresh moves a LOOP step gets when every move drawn broke it. */
const LOOP_DRAW_ROUNDS = 3;

/** Everything that makes a step look and move the way it does. */
export function stepSignature(step: StepData): string {
  const hand = (side: "left" | "right") => {
    const m = step.motions?.[side];
    if (!m) return "-";
    return [
      m.motionType,
      m.rotationDirection,
      m.startLocation,
      m.endLocation,
      m.turns,
      m.startOrientation,
      m.endOrientation,
    ].join(",");
  };
  return [
    step.letter ?? "",
    step.startPlacement ?? "",
    step.endPlacement ?? "",
    hand("left"),
    hand("right"),
  ].join("|");
}

/** The move alone, without the orientations it starts and ends in. */
function moveSignature(step: StepData): string {
  const hand = (side: "left" | "right") => {
    const m = step.motions?.[side];
    if (!m) return "-";
    return [
      m.motionType,
      m.rotationDirection,
      m.startLocation,
      m.endLocation,
      m.turns,
    ].join(",");
  };
  return [step.letter ?? "", hand("left"), hand("right")].join("|");
}

function endsFacing(step: StepData): string {
  return `${step.motions?.left?.endOrientation}|${step.motions?.right?.endOrientation}`;
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export class StepReroller {
  /**
   * Moves a step has already had, by sequence and part step, so tapping
   * Reroll again works through the other moves instead of flipping back to
   * the one before. Once every move found has been shown, they come round
   * again.
   */
  private readonly shown = new Map<string, Set<string>>();

  constructor(
    private readonly generator: GapGenerator,
    private readonly extender: LoopExtender
  ) {}

  private shownFor(sequence: SequenceData, stepIndex: number): Set<string> {
    const key = `${sequence.id}:${stepIndex}`;
    let moves = this.shown.get(key);
    if (!moves) {
      moves = new Set();
      this.shown.set(key, moves);
    }
    return moves;
  }

  async rerollStep(
    sequence: SequenceData,
    stepNumber: number,
    options: GenerationOptions
  ): Promise<RerollOutcome> {
    const index = stepNumber - 1;
    const step = sequence.steps[index];
    if (!step) {
      return { kind: "unsupported", reason: `There is no step ${stepNumber}.` };
    }
    if (step.isBlank || !step.startPlacement || !step.endPlacement) {
      return { kind: "unsupported", reason: "A blank step has nothing to reroll." };
    }
    if (sequence.isCircular) {
      return this.rerollLoopStep(sequence, index, options);
    }
    return this.rerollFreeStep(sequence, index, options);
  }

  /**
   * New moves for the gap one step fills, other than the move already there.
   * Each is a one-step sequence's step, numbered and timed like the old one.
   */
  private async candidatesFor(
    step: StepData,
    options: GenerationOptions,
    { sameFacingOnly, shown }: { sameFacingOnly: boolean; shown: Set<string> }
  ): Promise<{ sameFacing: StepData[]; otherFacing: StepData[] }> {
    const found = await this.findCandidates(step, options, sameFacingOnly, shown);
    if (found.sameFacing.length + found.otherFacing.length > 0 || shown.size === 0) {
      return found;
    }
    // Every move found has been shown: start the round again.
    shown.clear();
    return this.findCandidates(step, options, sameFacingOnly, shown);
  }

  private async findCandidates(
    step: StepData,
    options: GenerationOptions,
    sameFacingOnly: boolean,
    shown: ReadonlySet<string>
  ): Promise<{ sameFacing: StepData[]; otherFacing: StepData[] }> {
    const oldMove = moveSignature(step);
    const oldFacing = endsFacing(step);
    const seen = new Set<string>([oldMove, ...shown]);
    const sameFacing: StepData[] = [];
    const otherFacing: StepData[] = [];

    for (let attempt = 0; attempt < GAP_TRIES; attempt++) {
      const made = await this.generator.generateStepForGap(options, {
        startPlacement: String(step.startPlacement),
        endPlacement: String(step.endPlacement),
        leftStartOrientation: step.motions.left?.startOrientation,
        rightStartOrientation: step.motions.right?.startOrientation,
      });
      // Nothing fits this gap under these settings at all.
      if (!made) break;
      const fresh = made.steps[0];
      if (!fresh || fresh.endPlacement !== step.endPlacement) continue;
      const move = moveSignature(fresh);
      if (seen.has(move)) continue;
      seen.add(move);
      const candidate: StepData = {
        ...fresh,
        id: crypto.randomUUID(),
        stepNumber: step.stepNumber,
        duration: step.duration,
      };
      if (endsFacing(fresh) === oldFacing) {
        sameFacing.push(candidate);
      } else if (!sameFacingOnly) {
        otherFacing.push(candidate);
      }
      // Each try costs a little time on a phone. One that changes nothing
      // after it is the best there is; one that turns the later props is
      // taken once a few more tries found nothing better. Tapping again
      // reaches the others (the shown moves above).
      if (sameFacing.length > 0 && attempt >= 2) break;
      if (otherFacing.length > 0 && attempt >= 5) break;
    }
    return { sameFacing, otherFacing };
  }

  private async rerollFreeStep(
    sequence: SequenceData,
    index: number,
    options: GenerationOptions
  ): Promise<RerollOutcome> {
    const old = sequence.steps[index]!;
    const shown = this.shownFor(sequence, index);
    const { sameFacing, otherFacing } = await this.candidatesFor(old, options, {
      sameFacingOnly: false,
      shown,
    });
    const pick = shuffled(sameFacing)[0] ?? shuffled(otherFacing)[0];
    if (!pick) return { kind: "no-other-step" };
    shown.add(moveSignature(old));

    const steps = sequence.steps.map((s, i) => (i === index ? pick : s));
    const rebuilt = this.finish(sequence, steps);
    return {
      kind: "rerolled",
      sequence: rebuilt,
      changedSteps: changedStepNumbers(sequence.steps, rebuilt.steps),
    };
  }

  private async rerollLoopStep(
    sequence: SequenceData,
    index: number,
    options: GenerationOptions
  ): Promise<RerollOutcome> {
    const recipe = await this.findLoopRecipe(sequence);
    if (!recipe) {
      return {
        kind: "unsupported",
        reason: "This LOOP can't be changed a step at a time.",
      };
    }
    const { partLength } = recipe;
    const oldTarget = moveSignature(sequence.steps[index]!);

    // The tapped step was made from one step of the first part. Most LOOPs
    // repeat in order, so try that one first; a LOOP that plays a part
    // backwards made it from another, and the check below finds which.
    const first = index % partLength;
    const sources =
      index < partLength
        ? [index]
        : [first, ...Array.from({ length: partLength }, (_, i) => i).filter((i) => i !== first)];

    for (const source of sources) {
      const seedSteps = sequence.steps.slice(0, partLength);
      const shown = this.shownFor(sequence, source);
      // Moves drawn for this step that broke the LOOP. The generator draws at
      // random, so a round can bring back only moves like that while others
      // would fit; draw again without them before giving up (a swapped LOOP
      // said "can't be changed" on about one tap in forty, 2026-12-07).
      const tried = new Set<string>();
      for (let round = 0; round < LOOP_DRAW_ROUNDS; round++) {
        const { sameFacing, otherFacing } =
          round === 0
            ? await this.candidatesFor(seedSteps[source]!, options, {
                sameFacingOnly: false,
                shown,
              })
            : await this.findCandidates(
                seedSteps[source]!,
                options,
                false,
                new Set([...shown, ...tried])
              );
        if (sameFacing.length + otherFacing.length === 0) break;
        // One that leaves the props facing as before changes nothing else; one
        // that doesn't turns the later props of the part to follow, and counts
        // only if the LOOP still comes back to its start in as many steps.
        for (const candidate of [...shuffled(sameFacing), ...shuffled(otherFacing)]) {
          tried.add(moveSignature(candidate));
          const seed = recalculateAllOrientations({
            ...sequence,
            steps: seedSteps.map((s, i) => (i === source ? candidate : s)),
          });
          const full = await this.runLoop(sequence, [...seed.steps], recipe);
          if (!full || full.steps.length !== sequence.steps.length) continue;
          if (moveSignature(full.steps[index]!) === oldTarget) continue;
          shown.add(moveSignature(seedSteps[source]!));
          const rebuilt = this.finish(sequence, full.steps, full);
          return {
            kind: "rerolled",
            sequence: rebuilt,
            changedSteps: changedStepNumbers(sequence.steps, rebuilt.steps),
          };
        }
      }
      if (index < partLength) break;
    }
    // The LOOP is known; no move found for its part changes the tapped step
    // and still repeats into it, so no other move fits here.
    return { kind: "no-other-step" };
  }

  /**
   * The part this LOOP repeats and the Extend request that repeats it,
   * proven by running the sequence's own first part through Extend and
   * getting back every step exactly.
   */
  async findLoopRecipe(sequence: SequenceData): Promise<LoopRecipe | null> {
    const total = sequence.steps.length;
    const loopType = sequence.loopType as LOOPType | null | undefined;
    if (!loopType || total < 2) return null;

    const requests: ExtensionOptions[] = sequence.loopSpec
      ? [{ loopType, spec: loopSpecFromWire(sequence.loopSpec) }]
      : [
          { loopType, period: Period.HALVED },
          { loopType, period: Period.QUARTERED },
        ];
    const want = sequence.steps.map(stepSignature);

    for (let partLength = 1; partLength < total; partLength++) {
      if (total % partLength !== 0) continue;
      for (const extension of requests) {
        const recipe = { partLength, extension };
        const full = await this.runLoop(
          sequence,
          sequence.steps.slice(0, partLength),
          recipe
        );
        if (!full || full.steps.length !== total) continue;
        if (full.steps.every((s, i) => stepSignature(s) === want[i])) {
          return recipe;
        }
      }
    }
    return null;
  }

  /** The first part, repeated into a whole LOOP by Extend; null if refused. */
  private async runLoop(
    sequence: SequenceData,
    seedSteps: StepData[],
    recipe: LoopRecipe
  ): Promise<SequenceData | null> {
    const seed: SequenceData = {
      ...sequence,
      steps: seedSteps,
      isCircular: false,
    };
    try {
      return await this.extender.extendSequence(seed, recipe.extension);
    } catch {
      return null;
    }
  }

  /** Numbers, orientations, reversals and the word, after a step changed. */
  private finish(
    original: SequenceData,
    steps: readonly StepData[],
    base: SequenceData = original
  ): SequenceData {
    // Each place keeps its step's id, so the grid updates the cell in place
    // instead of building a new one.
    const numbered = steps.map((s, i) => ({
      ...s,
      id: original.steps[i]?.id ?? s.id,
      stepNumber: i + 1,
    }));
    const oriented = recalculateAllOrientations({ ...base, steps: numbered });
    const word = deriveWordFromBeats(oriented.steps);
    const keepsWordAsName = !original.name || original.name === original.word;
    return processReversals({
      ...oriented,
      id: original.id,
      word,
      name: keepsWordAsName ? word : original.name,
      isCircular: original.isCircular,
      ...(original.loopType !== undefined ? { loopType: original.loopType } : {}),
      ...(original.loopSpec !== undefined ? { loopSpec: original.loopSpec } : {}),
    });
  }
}

function changedStepNumbers(
  before: readonly StepData[],
  after: readonly StepData[]
): number[] {
  const changed: number[] = [];
  for (let i = 0; i < after.length; i++) {
    const a = after[i];
    const b = before[i];
    if (!a || !b || moveSignature(a) !== moveSignature(b)) changed.push(i + 1);
  }
  return changed;
}

import { generationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
import { sequenceExtender } from "#lib/features/create/shared/services/sequence-extender.js";

export const stepReroller = new StepReroller(
  generationOrchestrator,
  sequenceExtender
);
