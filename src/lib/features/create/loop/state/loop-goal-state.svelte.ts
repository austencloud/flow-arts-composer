import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import { untrack } from "svelte";
import { LOOP_FAMILIES } from "../domain/loop-families";
import {
  recipe,
  recipeKey,
  sameRecipe,
  type LoopRecipe,
  type StartGroup,
} from "../domain/loop-recipe";
import type {
  LoopStepWorkshop,
  MadeLoop,
} from "../services/loop-step-workshop";
import type { LoopTabMemory } from "../services/loop-tab-memory";
import { carryTurnChange, changedTurn } from "../services/loop-turn-carry";

/**
 * Where the person is with the LOOP they chose:
 * - "start": no start yet;
 * - "steps": the steps don't end where this LOOP can repeat from;
 * - "ready": they do, and Make will add the repeat;
 * - "made": the grid holds a LOOP made here.
 */
export type LoopStage = "start" | "steps" | "ready" | "made";

/** What fills the space under the LOOP bar. */
export type LoopView = "tools" | "watch" | "compare";

/** Construct's own sequence, which the LOOP tab works on. */
export interface LoopSequenceSource {
  readonly sequence: SequenceData | null;
  /** Puts a sequence in place as one edit that Undo takes back. */
  apply(next: SequenceData): void;
  /** Puts a sequence in place of the last one; Undo still skips past both. */
  replace(next: SequenceData): void;
  /** Construct's own clear: back to the start picker, one Undo away. */
  startOver(): void;
  /** The steps picked on the grid, by step number (1 is the first step). */
  readonly picked: readonly number[];
  /** Lets go of every picked step. */
  clearSelection(): void;
}

export interface LoopGoalDeps {
  workshop: LoopStepWorkshop;
  memory: LoopTabMemory;
  source: LoopSequenceSource;
  /** Says out loud that something the person asked for could not be done. */
  onFailure: (what: "make", error: unknown) => void;
}

/** One kind of LOOP over the same steps; nothing made when they don't close. */
export interface ComparedLoop {
  recipe: LoopRecipe;
  made: MadeLoop | null;
}

/** A LOOP made here, and how the grid looked the moment it was made. */
interface Standing {
  made: MadeLoop;
  key: string;
  closed: boolean;
}

/**
 * The LOOP goal that sits on top of Construct: which kind of LOOP the person
 * is after, whether their steps can become it, and making it when they ask.
 */
export function createLoopGoalState({
  workshop,
  memory,
  source,
  onFailure,
}: LoopGoalDeps) {
  let chosen = $state.raw<LoopRecipe>(
    memory.loadRecipe() ?? recipe(["rotated"])
  );
  let view = $state<LoopView>("tools");
  // The person asked to see only the steps that close this LOOP.
  let closing = $state(false);
  let presses = $state(0);
  let prepared = $state.raw<MadeLoop | null>(null);
  let preparedKey = $state("");
  // Kept with prepared, under the same key: the engine refused these steps
  // because they repeat in fewer parts than the LOOP needs.
  let refused = $state(false);
  let preparing = $state(false);
  // Every LOOP made here, by the steps it is made of, so Undo, Redo and a
  // change of kind all land on a LOOP the tab still knows.
  let known = $state.raw<ReadonlyMap<string, Standing>>(new Map());
  // The grids the tab put there itself: made, carried, or brought back
  // after a reload (see asPlaced).
  let placed = $state.raw<ReadonlySet<string>>(new Set());
  // "Add more steps" puts a LOOP back to being steps until it changes.
  let dismissed = $state("");
  let listed = $state.raw<readonly PictographData[]>([]);
  let compared = $state.raw<readonly ComparedLoop[]>([]);
  let explaining = $state(!memory.hasSeenExplainer());
  // The steps of the LOOP a press of Make just put on the grid, until its
  // news has taken the keyboard. Nothing else that shows a made LOOP (a
  // reload, Undo, Redo, coming back from another tab) moves the focus.
  let pressedIds = "";
  // The last grid of the standing LOOP that came home. A turn changed by hand
  // is always compared with it, so two quick presses, Undo and Redo all start
  // from a whole LOOP.
  let whole = $state.raw<SequenceData | null>(null);
  // A grid whose turn change could not go to every repeat: it stays as the
  // person left it and says it is no longer a LOOP, as it always has.
  let uncarried = $state("");
  let prepareRun = 0;
  let compareRun = 0;
  let chooseRun = 0;
  let carryRun = 0;

  const sequence = $derived(source.sequence);
  const key = $derived(sequenceKey(sequence));
  const ids = $derived(stepIdsKey(sequence));
  const stepCount = $derived(sequence?.steps.length ?? 0);
  const hasStart = $derived(hasStartPose(sequence));

  const madeHere = $derived(known.get(ids) ?? null);
  const standing = $derived(dismissed === ids ? null : madeHere);
  const wanted = $derived(standing?.made.recipe ?? chosen);
  const wantedKey = $derived(recipeKey(wanted));
  // Described from the grid as it is now, so a turn changed by hand shows in
  // the film too.
  const made = $derived(
    standing && sequence
      ? workshop.describe(
          standing.made.recipe,
          standing.made.form,
          sequence,
          standing.made.seed
        )
      : null
  );
  // One turn changed by hand on a LOOP that came home. Until it has gone to
  // every repeat the LOOP is on its way, not broken, so "This is no longer a
  // LOOP" never flashes up for a change the tab is about to carry.
  const carrying = $derived(
    standing !== null &&
      sequence !== null &&
      whole !== null &&
      uncarried !== key &&
      stepIdsKey(whole) === ids &&
      !workshop.closes(sequence) &&
      changedTurn(whole, sequence) !== null
  );
  const broken = $derived(
    standing !== null &&
      standing.closed &&
      sequence !== null &&
      !carrying &&
      !workshop.closes(sequence)
  );

  const form = $derived(
    sequence && stepCount > 0 && !standing
      ? workshop.formAt(sequence, wanted)
      : null
  );
  const settled = $derived(preparedKey === `${wantedKey} ${key}`);
  // Make can put the repeat in place this instant.
  const ready = $derived(settled && prepared !== null);
  // The steps end in the right place. Until the engine has finished them
  // they count as ready, so the line doesn't flicker on every step; the rare
  // run the engine can't close falls back to building.
  const stage = $derived<LoopStage>(
    standing
      ? "made"
      : form && !(settled && prepared === null)
        ? "ready"
        : hasStart
          ? "steps"
          : "start"
  );

  // Some kinds of LOOP can never close from some starts, whatever steps are
  // added. Then the bar says what the kind needs instead of asking for one
  // more step, and no step in the list is marked.
  const stuck = $derived(
    hasStart &&
      !standing &&
      sequence !== null &&
      !workshop.canClose(sequence, wanted)
  );
  const needs = $derived.by((): StartGroup | "other" | null => {
    if (!stuck || !sequence) return null;
    const groups = workshop.closingStartGroups(sequence, wanted);
    return groups.length === 1 ? groups[0]! : "other";
  });

  // Where every step closes the LOOP, no step is special: Rewound alone
  // (going backwards works from anywhere), and "Rewound, then X" from a start
  // that X leaves where it is. Any other mix with Rewound marks its steps.
  const marks = $derived(
    hasStart &&
      !standing &&
      !stuck &&
      !(sequence !== null && workshop.closesFromAnyEnd(sequence, wanted))
  );

  const isMarked = (option: PictographData): boolean =>
    marks &&
    sequence !== null &&
    workshop.follows(sequence, option) &&
    workshop.closesWith(sequence, wanted, option);

  // How many steps in the list close this LOOP. The list loads after the step
  // lands; until it belongs to the new step the last count stands, so the
  // line changes once.
  let lastClosers: number | null = null;
  const closers = $derived.by((): number | null => {
    const current = sequence;
    if (!marks || !current) return (lastClosers = null);
    const options = listed.filter((option) =>
      workshop.follows(current, option)
    );
    if (options.length === 0) return lastClosers;
    return (lastClosers = options.filter(isMarked).length);
  });
  const noneClose = $derived(closers === 0);

  // The steps fit this kind's ending, but they look the same after its own
  // change, so the LOOP would come out shorter than its name. Only true for
  // the grid and kind as they are now: a new step or kind waits for its own
  // answer.
  const repeats = $derived(settled && form !== null && refused);

  // A LOOP made before the page was reloaded is still a LOOP.
  let recalled = memory.loadMade();
  $effect.pre(() => {
    const current = sequence;
    if (!recalled || !current || recalled.ids !== ids) return;
    const record = recalled;
    recalled = null;
    const seed: SequenceData = {
      ...current,
      steps: current.steps.slice(0, record.partLength),
      isCircular: false,
      loopType: null,
    };
    untrack(() =>
      remember(
        workshop.describe(record.recipe, record.form, current, seed),
        current
      )
    );
  });

  // Finish the LOOP quietly in the background whenever the steps could close,
  // so Make shows only for steps the engine really completes and puts the
  // repeat in place at once.
  $effect(() => {
    const current = sequence;
    const next = wanted;
    const nextKey = `${wantedKey} ${key}`;
    const run = ++prepareRun;
    if (!current || !form || preparedKey === nextKey) {
      preparing = false;
      return;
    }
    preparing = true;
    void workshop
      .attempt(current, next)
      .then((result) => {
        if (run !== prepareRun) return;
        prepared = result.made;
        refused = result.repeats;
        preparedKey = nextKey;
      })
      .catch(() => {
        if (run !== prepareRun) return;
        prepared = null;
        refused = false;
        preparedKey = nextKey;
      })
      .finally(() => {
        if (run === prepareRun) preparing = false;
      });
  });

  $effect(() => {
    if (standing && sequence && workshop.closes(sequence)) whole = sequence;
  });

  // A turn changed on any step of a made LOOP goes to its own step and every
  // repeat. The carried LOOP takes the place of the person's edit without an
  // Undo stop of its own, so one Undo takes the whole change back.
  $effect(() => {
    const run = ++carryRun;
    const base = whole;
    const current = sequence;
    const from = standing;
    const at = key;
    if (!carrying || !base || !current || !from) return;
    void carryTurnChange(workshop, from.made, base, current)
      .catch((error: unknown) => {
        console.error("[LOOP tab]", error);
        return null;
      })
      .then((result) => {
        if (run !== carryRun) return;
        if (!result || !carry(result, from)) uncarried = at;
      });
  });

  // Once the steps can close, or none can be picked to close them, the page
  // of closing steps has done its job.
  $effect(() => {
    if (closing && (stage !== "steps" || noneClose)) closing = false;
  });

  // Undo after Make takes these steps away again; Redo brings the LOOP back
  // without a press, so its news doesn't take the keyboard then.
  $effect(() => {
    if (ids !== pressedIds) pressedIds = "";
  });

  // The film plays a LOOP that stands on the grid.
  $effect(() => {
    if (view === "watch" && !standing) view = "tools";
  });

  // While the fold shows, its hidden passes are exactly what the engine made
  // or carried from the pass on screen. A change by hand the tab does not
  // carry (a step's length, its turning direction, its drawn path) would
  // leave them stale, so every step shows until Undo brings the LOOP back. A
  // turn change on its way to every repeat keeps the fold meanwhile.
  const asPlaced = $derived(carrying || placed.has(stepsPrint(sequence)));

  // A LOOP that runs its pass several times before it ends where it starts
  // shows one pass until the person opens the rest. A change by hand that
  // stops it ending where it starts shows every step again. The fold stays
  // open only for the LOOP it was opened on, so a LOOP made, or brought back
  // by Undo or Redo, starts folded. A carried turn change keeps it as it was
  // (see carry).
  let openOn = $state("");
  const fold = $derived.by(() => {
    if (!made || broken || !asPlaced) return null;
    if (made.runs <= 1 || made.passLength >= stepCount) return null;
    return {
      shown: made.passLength,
      total: stepCount,
      runs: made.runs,
      open: openOn === ids,
    };
  });

  $effect(() => {
    if (openOn !== "" && (openOn !== ids || !asPlaced)) openOn = "";
  });

  // A picked step in a hidden pass would be selected but nowhere on the
  // grid. Closing the fold lets go of it, and so does a fold that closes by
  // itself: Undo and Redo keep the selection they had.
  function letGoOfHidden(shown: number): void {
    if (source.picked.some((stepNumber) => stepNumber > shown)) {
      source.clearSelection();
    }
  }
  $effect(() => {
    if (fold && !fold.open) letGoOfHidden(fold.shown);
  });

  function toggleFold(): void {
    if (!fold) return;
    if (!fold.open) {
      openOn = ids;
      return;
    }
    letGoOfHidden(fold.shown);
    openOn = "";
  }

  // Where the steps a fold hid begin once they show, so the grid can fade
  // them in from there. A closed fold remembers its first hidden step. When
  // the LOOP stops standing and that step is still on the grid, the steps
  // from it on show now; a delete takes every step after it too, so then
  // nothing hidden is left to show.
  let firstHidden = $state<string | null>(null);
  $effect.pre(() => {
    if (!fold) return;
    firstHidden = fold.open ? null : (sequence?.steps[fold.shown]?.id ?? null);
  });
  const openedFrom = $derived.by((): number | null => {
    if (fold) return fold.open ? fold.shown : null;
    if (firstHidden === null) return null;
    const at = sequence?.steps.findIndex((step) => step.id === firstHidden);
    return at !== undefined && at > 0 ? at : null;
  });

  /** The repeat as it will stand under the steps, once the engine has it. */
  const nextPart = $derived.by((): readonly StepData[] | null =>
    stage === "ready" && ready && prepared
      ? prepared.sequence.steps.slice(stepCount, stepCount * 2)
      : null
  );

  /** The steps the standing LOOP repeats, with their turns as they are now. */
  function seedNow(): SequenceData | null {
    if (!standing || !sequence) return sequence;
    return {
      ...standing.made.seed,
      startPlacement: sequence.startPlacement,
      startingPlacement: sequence.startingPlacement,
      steps: sequence.steps.slice(0, standing.made.partLength),
    };
  }

  /**
   * Remembers a LOOP by the steps it stands on, and how the grid looked when
   * it was made: as it is now, unless the LOOP was carried from another.
   */
  function remember(
    result: MadeLoop,
    onGrid: SequenceData,
    madeAs = sequenceKey(onGrid)
  ): void {
    const madeIds = stepIdsKey(onGrid);
    placed = new Set(placed).add(stepsPrint(onGrid));
    known = new Map(known).set(madeIds, {
      made: result,
      key: madeAs,
      closed: workshop.closes(onGrid),
    });
    memory.saveMade({
      ids: madeIds,
      recipe: result.recipe,
      form: result.form,
      partLength: result.partLength,
    });
  }

  /** Puts a finished LOOP on the grid. False when the grid refused it. */
  function place(result: MadeLoop, how: "apply" | "replace"): boolean {
    try {
      source[how](result.sequence);
    } catch (error) {
      onFailure("make", error);
      return false;
    }
    remember(result, source.sequence ?? result.sequence);
    // Undo comes back to these steps, and the same repeat is still waiting.
    prepared = result;
    refused = false;
    preparedKey = `${recipeKey(result.recipe)} ${sequenceKey(result.seed)}`;
    dismissed = "";
    return true;
  }

  /**
   * Puts a carried turn change on the grid and remembers the LOOP by its
   * steps, which are partly new when it came back longer or shorter. It keeps
   * the look of the grid it was made from: its turns were still changed by
   * hand, so picking another kind keeps an Undo stop for it.
   */
  function carry(result: MadeLoop, from: Standing): boolean {
    const open = openOn !== "" && openOn === ids;
    try {
      source.replace(result.sequence);
    } catch (error) {
      onFailure("make", error);
      return false;
    }
    remember(result, source.sequence ?? result.sequence, from.key);
    // Open stays open, even when the LOOP came back longer or shorter.
    if (open) openOn = stepIdsKey(source.sequence ?? result.sequence);
    return true;
  }

  function backToTools(): void {
    compareRun++;
    view = "tools";
  }

  function make(): void {
    presses += 1;
    // The grid stays in reach while all five show.
    if (view === "compare") backToTools();
    if (stage === "steps") {
      closing = marks && !noneClose;
      return;
    }
    if (stage !== "ready" || !ready || !prepared) return;
    if (place(prepared, "apply")) pressedIds = stepIdsKey(source.sequence);
  }

  function pick(next: LoopRecipe): void {
    chosen = next;
    memory.saveRecipe(next);
    if (view === "compare") view = "tools";
  }

  /** Swaps one LOOP for another over the same steps. */
  function swapIn(result: MadeLoop, untouched: boolean): void {
    if (place(result, untouched ? "replace" : "apply")) pick(result.recipe);
  }

  async function chooseRecipe(next: LoopRecipe): Promise<void> {
    const run = ++chooseRun;
    const from = standing;
    const seed = seedNow();
    if (!from || !seed) return pick(next);
    if (sameRecipe(next, from.made.recipe)) return pick(next);
    const before = key;
    const untouched = before === from.key;
    const result = await workshop.make(seed, next).catch(() => null);
    if (run !== chooseRun || key !== before) return;
    if (result) return swapIn(result, untouched);
    // These steps can't make that LOOP yet, so they come back to be built on.
    try {
      if (untouched) source.replace(seed);
      else source.apply(seed);
    } catch (error) {
      return onFailure("make", error);
    }
    pick(next);
  }

  async function compareAll(): Promise<void> {
    const seed = seedNow();
    if (!seed || seed.steps.length === 0) return;
    const run = ++compareRun;
    const all = await Promise.all(
      LOOP_FAMILIES.map(async ({ id }) => ({
        recipe: recipe([id]),
        made: await workshop
          .make(seed, recipe([id]))
          .catch((error: unknown) => {
            console.error("[LOOP tab]", error);
            return null;
          }),
      }))
    );
    if (run !== compareRun) return;
    compared = all;
    view = "compare";
  }

  return {
    /** The LOOP the person is after, or the one standing on the grid. */
    get recipe() {
      return wanted;
    },
    get view() {
      return view;
    },
    get stage() {
      return stage;
    },
    /** The exact LOOP, once the steps settle it. */
    get form() {
      return made?.form ?? form;
    },
    get stepCount() {
      return stepCount;
    },
    /** Make would wait: the engine is still finishing these steps. */
    get preparing() {
      return stage === "ready" && (preparing || !ready);
    },
    /** The closing steps stand together on a page of their own. */
    get closing() {
      return closing;
    },
    /** How often Make was pressed, so whatever lies over the steps can go. */
    get presses() {
      return presses;
    },
    /** Steps that close this LOOP carry its mark. */
    get marks() {
      return marks;
    },
    isMarked,
    /** The step list says which steps it is showing. */
    noteListed(options: readonly PictographData[]) {
      listed = options;
    },
    /** How many steps in the list close this LOOP; null where none is special. */
    get closers() {
      return closers;
    },
    /** Nothing in the list closes this LOOP from here. */
    get noneClose() {
      return noneClose;
    },
    /** The steps fit this LOOP's ending but repeat in too few parts to make it. */
    get repeats() {
      return repeats;
    },
    /**
     * This start can never close the chosen kind: the one start group the
     * kind needs when exactly one has a start that works, otherwise "other".
     * Null while the steps can still close, or once a LOOP is made.
     */
    get needs() {
      return needs;
    },
    get nextPart() {
      return nextPart;
    },
    get made() {
      return made;
    },
    /**
     * The made LOOP folded to one pass, or null when nothing is hidden. Its
     * runs are how often the pass plays before the LOOP is home.
     */
    get fold() {
      return fold;
    },
    toggleFold,
    get openedFrom() {
      return openedFrom;
    },
    /** A change by hand stopped the LOOP from coming back to its start. */
    get broken() {
      return broken;
    },
    /** A LOOP made here is on the grid and the person is adding to it. */
    get setAside() {
      return madeHere !== null && standing === null;
    },
    get compared() {
      return compared;
    },
    get explaining() {
      return explaining;
    },
    /**
     * True once, when the LOOP on screen was just made by a press of Make,
     * so the news that it is made can take the keyboard from the button.
     */
    takeMadeNews(): boolean {
      const fresh =
        pressedIds !== "" && standing !== null && pressedIds === ids;
      pressedIds = "";
      return fresh;
    },
    make,
    chooseRecipe,
    compareAll,
    /** Picks one of the five side by side and goes back to the steps. */
    showLoop({ recipe: next, made: result }: ComparedLoop) {
      if (!result) return void chooseRecipe(next);
      const from = standing;
      if (!from || sameRecipe(from.made.recipe, result.recipe)) {
        return pick(result.recipe);
      }
      chooseRun++;
      swapIn(result, key === from.key);
    },
    showAllSteps() {
      closing = false;
    },
    /** Back to the start picker, for a start this kind of LOOP can close from. */
    changeStart() {
      source.startOver();
    },
    addMore() {
      dismissed = ids;
    },
    backToMade() {
      dismissed = "";
    },
    watch() {
      if (standing) view = "watch";
    },
    backToTools,
    openExplainer() {
      explaining = true;
    },
    closeExplainer() {
      explaining = false;
      memory.markExplainerSeen();
    },
  };
}

export type LoopGoalState = ReturnType<typeof createLoopGoalState>;

function startPose(sequence: SequenceData | null) {
  return sequence?.startPlacement ?? sequence?.startingPlacement ?? null;
}

function hasStartPose(sequence: SequenceData | null): boolean {
  const start = startPose(sequence);
  return start !== null && !("isBlank" in start && start.isBlank);
}

/**
 * Tells one arrangement of steps from another, turns included, so the tab
 * knows when a LOOP it made still has the turns it was made with.
 */
export function sequenceKey(sequence: SequenceData | null): string {
  if (!sequence) return "";
  const steps = sequence.steps.map((step) => {
    const left = step.motions?.left;
    const right = step.motions?.right;
    return [
      step.id,
      step.letter,
      step.duration ?? 1,
      left?.turns,
      left?.startOrientation,
      right?.turns,
      right?.startOrientation,
    ].join(":");
  });
  return [startPose(sequence)?.endPlacement ?? "", ...steps].join(",");
}

/**
 * Every step as Construct's editor sets it by hand: its length, and for each
 * hand the motion, turns, turning direction, facings and drawn path. Letters
 * are left out: the grid works them out again after a change.
 */
export function stepsPrint(sequence: SequenceData | null): string {
  if (!sequence) return "";
  const hand = (motion: StepData["motions"]["left"] | undefined) =>
    motion
      ? [
          motion.motionType,
          motion.startLocation,
          motion.endLocation,
          motion.rotationDirection,
          motion.startOrientation,
          motion.endOrientation,
          motion.turns,
          motion.pathShape ?? "",
        ].join("/")
      : "";
  return sequence.steps
    .map((step) =>
      [
        step.id,
        step.duration ?? 1,
        step.betaSwapped === true,
        hand(step.motions?.left),
        hand(step.motions?.right),
      ].join(":")
    )
    .join(",");
}

/**
 * Which steps these are, whatever their turns. Changing a turn on a LOOP
 * leaves it the same LOOP; adding, removing or replacing a step does not.
 */
export function stepIdsKey(sequence: SequenceData | null): string {
  if (!sequence || sequence.steps.length === 0) return "";
  return [
    startPose(sequence)?.endPlacement ?? "",
    ...sequence.steps.map((step) => step.id),
  ].join(",");
}
