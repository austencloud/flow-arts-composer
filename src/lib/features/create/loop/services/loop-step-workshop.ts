import type { OptionLoader } from "#lib/features/create/construct/option-picker/services/option-loader.js";
import {
  convertToStartPlacement,
  convertToStep,
} from "#lib/features/create/generate/shared/services/step-converter.js";
import {
  LoopStepsRepeatError,
  type SequenceExtender,
} from "#lib/features/create/shared/services/sequence-extender.js";
import { recalculateAllOrientations } from "#lib/shared/create/services/orientation-propagation.js";
import type { StartPlacementManager } from "#lib/shared/create/services/start-placement-manager.js";
import {
  createSequenceData,
  type SequenceData,
} from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import { getLOOPSpecExpansionMultiplier } from "@tka/sequence-engine/loop";
import {
  rowMoves,
  type RowChange,
  type StepLocations,
} from "../domain/loop-families";
import {
  canCloseFrom,
  closesFromAnyEnd,
  closingStartGroups,
  formAt,
  type LoopForm,
  type LoopRecipe,
  type StartGroup,
} from "../domain/loop-recipe";
import { toLOOPType } from "../domain/loop-type";

/** One step a person could add next. */
export interface LoopOption {
  pictograph: PictographData;
}

/** A finished LOOP, ready to show: the steps, the row length, the row changes. */
export interface MadeLoop {
  recipe: LoopRecipe;
  /** The exact LOOP the steps became. */
  form: LoopForm;
  /** The steps the person built, before the repeat was added. */
  seed: SequenceData;
  sequence: SequenceData;
  /** How many steps repeat. */
  partLength: number;
  /**
   * How many steps the LOOP's own changes make from them. Some turns leave
   * the props facing another way after that, so the engine plays it again.
   */
  passLength: number;
  /** How many times the pass is played before the props face as they began. */
  runs: number;
  /** How each row below the first differs from the row above it. */
  changes: RowChange[];
  /** For each row below the first, whether it is the row above played backwards. */
  backwards: boolean[];
}

/** What came of trying to make a LOOP from the steps. */
export interface LoopAttempt {
  made: MadeLoop | null;
  /** True when the steps fit the ending but repeat in too few parts. */
  repeats: boolean;
}

/**
 * Tells which LOOP a run of steps can become and turns it into one. Where the
 * steps must end comes from the engine's own seams for the exact LOOP, and
 * the repeat from Extend's completion of that LOOP. Nothing here adds a step
 * the person didn't choose. The explainer also builds its own example
 * here, on the diamond grid, from the start picker's poses and Construct's
 * options.
 */
export class LoopStepWorkshop {
  private readonly gridMode = GridMode.DIAMOND;

  constructor(
    private readonly startPlacements: StartPlacementManager,
    private readonly optionLoader: OptionLoader,
    private readonly extender: SequenceExtender
  ) {}

  startPoses(): Record<StartGroup, PictographData[]> {
    const poses: Record<StartGroup, PictographData[]> = {
      apart: [],
      together: [],
      adjacent: [],
    };
    for (const pose of this.startPlacements.getAllStartPlacementVariations(
      this.gridMode
    )) {
      const placement = String(pose.startPlacement ?? "");
      if (placement.startsWith("alpha")) poses.apart.push(pose);
      else if (placement.startsWith("beta")) poses.together.push(pose);
      else poses.adjacent.push(pose);
    }
    return poses;
  }

  begin(pose: PictographData): SequenceData {
    return createSequenceData({
      startPlacement: convertToStartPlacement(pose, this.gridMode),
      steps: [],
      gridMode: this.gridMode,
    });
  }

  addStep(sequence: SequenceData, option: PictographData): SequenceData {
    const step = convertToStep(
      { ...option, id: crypto.randomUUID() },
      sequence.steps.length + 1,
      this.gridMode
    );
    return recalculateAllOrientations({
      ...sequence,
      steps: [...sequence.steps, step],
    });
  }

  /** The exact LOOP these steps would become if the person stopped here. */
  formAt(sequence: SequenceData, chosen: LoopRecipe): LoopForm | null {
    if (sequence.steps.length === 0) return null;
    return formAt(chosen, startOf(sequence), endOf(sequence));
  }

  /** True when any next step would let these steps become this LOOP. */
  closesFromAnyEnd(sequence: SequenceData, chosen: LoopRecipe): boolean {
    return closesFromAnyEnd(chosen, startOf(sequence));
  }

  /** False when no steps at all from this start can become this LOOP. */
  canClose(sequence: SequenceData, chosen: LoopRecipe): boolean {
    return canCloseFrom(chosen, startOf(sequence));
  }

  /** The start groups, on this start's grid, this LOOP can close from. */
  closingStartGroups(sequence: SequenceData, chosen: LoopRecipe): StartGroup[] {
    return closingStartGroups(chosen, startOf(sequence));
  }

  /** True when adding this step would let these steps become this LOOP. */
  closesWith(
    sequence: SequenceData,
    chosen: LoopRecipe,
    step: PictographData
  ): boolean {
    return (
      formAt(chosen, startOf(sequence), String(step.endPlacement ?? "")) !==
      null
    );
  }

  async loadOptions(sequence: SequenceData): Promise<LoopOption[]> {
    const pictographs = await this.optionLoader.loadOptions(
      path(sequence),
      this.gridMode
    );
    return pictographs.map((pictograph) => ({ pictograph }));
  }

  /**
   * The LOOP these steps make, or null when they don't end where this LOOP
   * can repeat from, or the engine can't finish them as it.
   */
  async make(
    sequence: SequenceData,
    chosen: LoopRecipe
  ): Promise<MadeLoop | null> {
    return (await this.attempt(sequence, chosen)).made;
  }

  /**
   * Like make, and also tells when the steps fit this LOOP's ending but come
   * out in fewer parts than it needs, so the tab can say they repeat instead
   * of saying nothing.
   */
  async attempt(
    sequence: SequenceData,
    chosen: LoopRecipe
  ): Promise<LoopAttempt> {
    const form = this.formAt(sequence, chosen);
    if (!form) return { made: null, repeats: false };
    try {
      const finished = await this.extender.extendSequence(sequence, {
        loopType: toLOOPType(chosen),
        spec: form.spec,
      });
      return {
        made: this.describe(chosen, form, finished, sequence),
        repeats: false,
      };
    } catch (error) {
      // The ending is right but this exact run can't close as this LOOP: the
      // engine checks more than placements. To the person that is simply not
      // this LOOP yet, and only steps that repeat get a reason of their own.
      return { made: null, repeats: error instanceof LoopStepsRepeatError };
    }
  }

  /** A finished LOOP as the grid holds it now, turns changed by hand included. */
  describe(
    chosen: LoopRecipe,
    form: LoopForm,
    finished: SequenceData,
    seed: SequenceData
  ): MadeLoop {
    const partLength = seed.steps.length;
    const rows = Array.from(
      { length: Math.ceil(finished.steps.length / partLength) },
      (_, row) =>
        finished.steps
          .slice(row * partLength, (row + 1) * partLength)
          .map(locations)
    );
    const { changes, backwards } = rowMoves(chosen, rows);
    // The engine's own count for this exact LOOP, so the tab never restates
    // per kind how many rows one pass has.
    const passLength = partLength * getLOOPSpecExpansionMultiplier(form.spec);
    return {
      recipe: chosen,
      form,
      seed,
      sequence: finished,
      partLength,
      passLength,
      runs: finished.steps.length / passLength,
      changes,
      backwards,
    };
  }

  /** True when the last step leaves both props exactly where they started. */
  closes(sequence: SequenceData): boolean {
    const start = startPose(sequence);
    const last = sequence.steps.at(-1);
    if (!start || !last || endOf(sequence) !== startOf(sequence)) return false;
    return (["left", "right"] as const).every(
      (hand) =>
        last.motions?.[hand]?.endOrientation ===
        start.motions?.[hand]?.endOrientation
    );
  }

  /** True when this step would come right after the steps so far. */
  follows(sequence: SequenceData, step: PictographData): boolean {
    return String(step.startPlacement ?? "") === endOf(sequence);
  }
}

// Construct's sequences still carry the start under its older name.
function startPose(sequence: SequenceData) {
  return sequence.startPlacement ?? sequence.startingPlacement;
}

function path(sequence: SequenceData): PictographData[] {
  const start = startPose(sequence);
  return start ? [start, ...sequence.steps] : [...sequence.steps];
}

function startOf(sequence: SequenceData): string {
  return String(startPose(sequence)?.endPlacement ?? "");
}

function endOf(sequence: SequenceData): string {
  return String(sequence.steps.at(-1)?.endPlacement ?? startOf(sequence));
}

function locations(step: StepData | undefined): StepLocations | null {
  const left = step?.motions?.left;
  const right = step?.motions?.right;
  if (!left || !right) return null;
  return {
    leftStart: left.startLocation,
    leftEnd: left.endLocation,
    rightStart: right.startLocation,
    rightEnd: right.endLocation,
  };
}
