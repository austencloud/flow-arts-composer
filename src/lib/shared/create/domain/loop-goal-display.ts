import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";

/** The button that makes the LOOP, standing where its repeat will begin. */
export interface RepeatMaker {
  readonly label: string;
  readonly icon: string;
  readonly color: string;
  /** The same colour, light enough to read on the grid's dark plate. */
  readonly ink: string;
  readonly enabled: boolean;
  /** Only the steps that close the LOOP are being offered. */
  readonly asking: boolean;
  readonly press: () => void;
}

/**
 * The repeat that a LOOP being built will add, shown under the steps before it
 * is made. It holds one waiting place per step, then the real repeat drawn
 * faintly once the steps can close. None of it is part of the sequence.
 */
export interface PendingRepeat {
  /** The steps built so far, which is also how many the waiting row holds. */
  readonly count: number;
  /** The repeat's own steps once they are known, else null. */
  readonly steps: readonly StepData[] | null;
  /** Whether the steps can close now. */
  readonly ready: boolean;
  readonly maker: RepeatMaker;
}

/**
 * A made LOOP that runs its pass several times before it ends where it
 * starts. The grid draws one pass and a line under it; the line opens the
 * rest.
 */
export interface RunsFold {
  /** Steps in one pass: what the grid draws while the fold is closed. */
  readonly shown: number;
  /** Every step of the LOOP. */
  readonly total: number;
  readonly open: boolean;
  /** "Runs 4 times to end where it starts" */
  readonly line: string;
  /** "32 steps" */
  readonly count: string;
  readonly toggle: () => void;
}

/** What the LOOP tab asks the workspace's step grid to show beside the steps. */
export interface LoopGoalDisplay {
  /** The waiting repeat, or null before the first step and once it is made. */
  readonly pending: PendingRepeat | null;
  /** Steps in one repetition of the made LOOP, so each starts its own row. */
  readonly partLength: number | null;
  /** The made LOOP folded to one pass, or null when every step shows anyway. */
  readonly fold: RunsFold | null;
  /**
   * Where the steps a fold hid begin, once they show: the fold was opened, or
   * the LOOP stopped standing while folded. Null while folded. The grid fades
   * them in one pass after another from here.
   */
  readonly openedFrom: number | null;
}

/** How many steps the grid draws while the fold is closed, else null. */
export function foldedTo(fold: RunsFold | null): number | null {
  return fold && !fold.open ? fold.shown : null;
}

/**
 * The steps the grid draws: one pass while the fold is closed, else all.
 * Taken from a number, not the fold, so the list is new only when the steps
 * or the fold's size change; a new list tells the grid its steps changed.
 */
export function shownSteps<T>(
  steps: readonly T[],
  folded: number | null
): readonly T[] {
  return folded === null ? steps : steps.slice(0, folded);
}

/**
 * Where the playing highlight sits while only one pass is drawn. The film
 * plays every pass; the highlight follows it through the one pass on screen,
 * so it lands on the same place in the pass. 0 is the start and stays put.
 */
export function shownStepNumber(
  stepNumber: number | null,
  fold: RunsFold | null
): number | null {
  if (stepNumber === null || stepNumber === 0 || !fold || fold.open) {
    return stepNumber;
  }
  return ((stepNumber - 1) % fold.shown) + 1;
}
