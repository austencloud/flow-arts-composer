import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import {
  canCloseFrom,
  closingStartGroups,
  type LoopRecipe,
} from "#lib/features/create/loop/domain/loop-recipe.js";
import type {
  LoopStepWorkshop,
  MadeLoop,
} from "#lib/features/create/loop/services/loop-step-workshop.js";
import type {
  LoopTabMemory,
  MadeRecord,
} from "#lib/features/create/loop/services/loop-tab-memory.js";
import {
  createLoopGoalState,
  type LoopGoalState,
} from "#lib/features/create/loop/state/loop-goal-state.svelte.js";

const FORM = { spec: {} } as MadeLoop["form"];

/** A sequence from a start and step ids; "x" steps end where a LOOP closes. */
export function steps(start: string, ...ids: string[]): SequenceData {
  return {
    startPlacement: { endPlacement: start },
    steps: ids.map((id) => ({ id, letter: "A", endPlacement: id })),
  } as unknown as SequenceData;
}

/**
 * A stand-in for the engine: steps whose last id starts with "x" close the
 * LOOP, and making it doubles them. Whether a start can close a kind at all
 * is the tab's own rule.
 */
function fakeWorkshop(): LoopStepWorkshop {
  const start = (sequence: SequenceData) =>
    String(sequence.startPlacement?.endPlacement ?? "");
  const describe = (
    chosen: LoopRecipe,
    form: MadeLoop["form"],
    finished: SequenceData,
    seed: SequenceData
  ): MadeLoop => ({
    recipe: chosen,
    form,
    seed,
    sequence: finished,
    partLength: seed.steps.length,
    passLength: finished.steps.length,
    runs: 1,
    changes: [],
    backwards: [],
  });
  const make = async (sequence: SequenceData, chosen: LoopRecipe) => {
    const twice = {
      ...sequence,
      steps: [
        ...sequence.steps,
        ...sequence.steps.map((step) => ({ ...step, id: `${step.id}'` })),
      ],
    };
    return describe(chosen, FORM, twice, sequence);
  };
  return {
    formAt: (sequence: SequenceData) =>
      sequence.steps.at(-1)?.id.startsWith("x") ? FORM : null,
    closesFromAnyEnd: () => false,
    closesWith: () => false,
    follows: () => true,
    closes: () => true,
    canClose: (sequence: SequenceData, chosen: LoopRecipe) =>
      canCloseFrom(chosen, start(sequence)),
    closingStartGroups: (sequence: SequenceData, chosen: LoopRecipe) =>
      closingStartGroups(chosen, start(sequence)),
    describe,
    make,
    async attempt(sequence: SequenceData, chosen: LoopRecipe) {
      return { made: await make(sequence, chosen), repeats: false };
    },
  } as unknown as LoopStepWorkshop;
}

export interface LoopGoalHarness {
  readonly state: LoopGoalState;
  /** Shows a sequence the way Undo, Redo or a new step would. */
  show(next: SequenceData): void;
  readonly sequence: SequenceData | null;
  /** How many changes the tab put on the grid with an Undo stop. */
  readonly applies: number;
  /** Picks steps on the grid by step number, as a press or a multi-pick would. */
  pick(...stepNumbers: number[]): void;
  readonly picked: readonly number[];
  destroy(): void;
}

export function createLoopGoalHarness(
  first: SequenceData,
  {
    made = null,
    chosen = null,
    workshop = fakeWorkshop(),
  }: {
    made?: MadeRecord | null;
    chosen?: LoopRecipe | null;
    workshop?: LoopStepWorkshop;
  } = {}
): LoopGoalHarness {
  let sequence = $state.raw<SequenceData | null>(first);
  let applies = 0;
  let picked = $state.raw<readonly number[]>([]);
  const memory: LoopTabMemory = {
    loadRecipe: () => chosen,
    saveRecipe: () => {},
    loadMade: () => made,
    saveMade: () => {},
    hasSeenExplainer: () => true,
    markExplainerSeen: () => {},
  };
  let state!: LoopGoalState;
  const destroy = $effect.root(() => {
    state = createLoopGoalState({
      workshop,
      memory,
      source: {
        get sequence() {
          return sequence;
        },
        apply(next) {
          applies += 1;
          sequence = next;
        },
        replace(next) {
          sequence = next;
        },
        startOver() {
          sequence = null;
        },
        get picked() {
          return picked;
        },
        clearSelection() {
          picked = [];
        },
      },
      onFailure: () => {},
    });
  });
  return {
    state,
    show(next) {
      sequence = next;
    },
    get sequence() {
      return sequence;
    },
    get applies() {
      return applies;
    },
    pick(...stepNumbers) {
      picked = stepNumbers;
    },
    get picked() {
      return picked;
    },
    destroy,
  };
}
