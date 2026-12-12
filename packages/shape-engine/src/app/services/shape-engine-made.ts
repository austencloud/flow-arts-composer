/**
 * What a visitor makes in the engine, told to the host once per settled
 * choice. The engine counts nothing itself: a Composer host hands in a record
 * that sends these through its analytics, and a host without one (the Poi
 * Mirror demo) counts nothing.
 *
 * Two rules, from the visitor counts' needs (Lupe, 2026-12-09): nothing is
 * made by opening the page or restoring the last state, and a run of choices
 * counts once, when the last of them has stood for about a second.
 */
import type { VtgMode } from "@tka/shape-domain";

/** One whole shape the visitor's own choice produced. */
export type ShapeEngineMade =
  | {
      mode: "levels";
      /** The Levels tab's level, 1 to 4. */
      level: number;
      /** The hand relationship's two-letter code (SS, TS, QO...). */
      relationship: VtgMode;
      word: string;
      sequenceId: string;
      sequenceLength: number;
    }
  | {
      /** A spin ratio is not a sequence: no word, no steps. */
      mode: "ratios";
      /** Each hand's ratio as its tile shows it, hand cycles first ("3:1"). */
      leftRatio: string;
      rightRatio: string;
      relationship: VtgMode;
    };

/** A sequence link the visitor handed on from the stage's Share. */
export interface ShapeEngineShared {
  sequenceId: string;
  word: string;
  sequenceLength: number;
  /** The platform's share sheet took it, or it went to the clipboard. */
  outcome: "shared" | "copied";
}

/** Where a host counts what a visitor makes and shares. */
export interface ShapeEngineRecord {
  made(made: ShapeEngineMade): void;
  shared(shared: ShapeEngineShared): void;
}

export type ShapeEngineMadeSurface = "levels" | "ratios";

/** A surface's shape now, with the key that tells one shape from another. */
export interface ShapeEngineShown {
  key: string;
  made: ShapeEngineMade;
}

/**
 * Levels has a pick but is still building its sequence (or its stage is not
 * on screen to build it). The choice waits for it instead of being dropped.
 */
export const SHAPE_STILL_BUILDING = "building";

/** What a surface shows now: a shape, nothing picked, or a pick still building. */
export type ShapeEngineNow =
  | ShapeEngineShown
  | null
  | typeof SHAPE_STILL_BUILDING;

/** How long a choice stands before it counts. */
export const SHAPE_ENGINE_MADE_SETTLE_MS = 1000;

export interface ShapeEngineMadeTracker {
  /**
   * The visitor chose something on `surface` that can change its shape. The
   * shape it was showing first is what the choice is measured against.
   */
  chose(surface: ShapeEngineMadeSurface): void;
  /** A surface's shape changed (a new one finished building). */
  changed(): void;
  dispose(): void;
}

interface Timers {
  set: (run: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

const DEFAULT_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Tells `send` about each shape a visitor's choices produced. `current` reads
 * a surface's shape now. A change nobody chose (a restore, the Both / Left /
 * Right switch, a new prop) is never sent, and a choice that leaves the shape
 * as it was, or leaves nothing picked, sends nothing.
 */
export function createShapeEngineMadeTracker(
  send: (made: ShapeEngineMade) => void,
  current: (surface: ShapeEngineMadeSurface) => ShapeEngineNow,
  {
    settleMs = SHAPE_ENGINE_MADE_SETTLE_MS,
    timers = DEFAULT_TIMERS,
  }: { settleMs?: number; timers?: Timers } = {}
): ShapeEngineMadeTracker {
  /** Each surface a choice is pending on, and the shape it was showing before. */
  const pending = new Map<ShapeEngineMadeSurface, string | null>();
  let timer: unknown = null;

  function keyOf(now: ShapeEngineNow): string | null {
    return now === null || now === SHAPE_STILL_BUILDING ? null : now.key;
  }

  function stop(): void {
    if (timer !== null) timers.clear(timer);
    timer = null;
  }

  function restart(): void {
    stop();
    timer = timers.set(settle, settleMs);
  }

  function settle(): void {
    timer = null;
    for (const [surface, before] of [...pending]) {
      const now = current(surface);
      // Levels builds a pick's sequence after the choice; it counts once built.
      if (now === SHAPE_STILL_BUILDING) continue;
      pending.delete(surface);
      if (now !== null && now.key !== before) send(now.made);
    }
  }

  return {
    chose(surface) {
      if (!pending.has(surface)) pending.set(surface, keyOf(current(surface)));
      restart();
    },
    changed() {
      if (pending.size > 0) restart();
    },
    dispose() {
      stop();
      pending.clear();
    },
  };
}
