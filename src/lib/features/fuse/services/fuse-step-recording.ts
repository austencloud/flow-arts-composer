/**
 * What Fuse tells the visitor counts, and when.
 *
 * Two events, both through the shared analytics service, which sends nothing
 * from a local copy or one of our own agent browsers:
 *
 * - `fuse_source_set`, once a visitor's own choice has set or changed one
 *   hand's path: New, a saved sequence, a shape path, a built path, an edit,
 *   Back. Fuse is the one method with a halfway point (one path chosen, the
 *   other not), and this is what shows it.
 * - `sequence_generate` with `generation_type: "fuse"` and `trigger: "pick"`,
 *   once a visitor's own choice has produced the fused result. Generate sends
 *   the same event with the same base fields, so one query counts every method.
 *
 * Only the state's visitor actions call `sourceSet` and `result`. Opening the
 * page, restoring the last session and reloading after a failed load call
 * neither, so a restored result is never counted as made on this visit.
 *
 * Each waits until the choice has stood for a second: five quick taps on New
 * record the path that stayed, not five. A result still being built, or hidden
 * behind a Rule draft that has not been applied, waits until it settles.
 *
 * Nothing about the path itself is sent: no steps, motions or shape, no names
 * or titles, and for a saved sequence only that it was a saved one.
 */
import {
  logActivity,
  logSequenceAction,
} from "#lib/shared/analytics/services/posthog-activity-logger.js";
import type { FuseSide } from "../state/fuse-shuffle-pool.svelte";

/** How long a choice has to stand before it is recorded. */
export const FUSE_RECORD_SETTLE_MS = 1000;

/**
 * Where a hand's path came from, by kind only. `linked` is the follower in
 * Linked mode, built from the leader by the rule; `catalog` is a path dealt
 * from the sequence catalog when no path generator is present.
 */
export type FuseRecordedSource =
  | "generated"
  | "library"
  | "vtg"
  | "custom"
  | "adjusted"
  | "linked"
  | "catalog";

export interface FuseRecordedResult {
  sequenceId: string;
  /** The result's letters, or null while a step has none. */
  word: string | null;
  length: number;
  leftSource: FuseRecordedSource;
  rightSource: FuseRecordedSource;
  /** Each hand's Length setting for its new paths. */
  leftLength: number;
  rightLength: number;
  /** Linked mode's timing-and-direction code (TO, QS...); null in Separate. */
  transform: string | null;
}

/** A settled value, `"busy"` to wait another settle period, or null to drop. */
export type FuseRecordReading<T> = T | "busy" | null;

export interface FuseStepSink {
  sourceSet(side: FuseSide, source: FuseRecordedSource): void;
  result(result: FuseRecordedResult): void;
}

/** The live sink: the shared analytics service, under Lupe's event names. */
export const fuseAnalyticsSink: FuseStepSink = {
  sourceSet(side, source) {
    void logActivity("fuse_source_set", "sequence", { side, source });
  },
  result(result) {
    void logSequenceAction("generate", result.sequenceId, {
      ...(result.word ? { sequenceWord: result.word } : {}),
      sequenceLength: result.length,
      generationType: "fuse",
      trigger: "pick",
      fuse_left_source: result.leftSource,
      fuse_right_source: result.rightSource,
      fuse_left_length: result.leftLength,
      fuse_right_length: result.rightLength,
      ...(result.transform ? { fuse_transform: result.transform } : {}),
    });
  },
};

export interface FuseStepRecorder {
  /** A visitor's choice set or changed this hand's path. */
  sourceSet(side: FuseSide): void;
  /** A visitor's choice changed the fused result. */
  result(): void;
  dispose(): void;
}

export function createFuseStepRecorder({
  settleMs = FUSE_RECORD_SETTLE_MS,
  sink,
  readSource,
  readResult,
}: {
  settleMs?: number;
  sink: FuseStepSink;
  readSource: (side: FuseSide) => FuseRecordReading<FuseRecordedSource>;
  readResult: () => FuseRecordReading<FuseRecordedResult>;
}): FuseStepRecorder {
  const sourceTimers: Record<FuseSide, ReturnType<typeof setTimeout> | null> = {
    left: null,
    right: null,
  };
  let resultTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  function sourceSet(side: FuseSide): void {
    if (disposed) return;
    if (sourceTimers[side]) clearTimeout(sourceTimers[side]);
    sourceTimers[side] = setTimeout(() => {
      sourceTimers[side] = null;
      if (disposed) return;
      const reading = readSource(side);
      if (reading === "busy") sourceSet(side);
      else if (reading) sink.sourceSet(side, reading);
    }, settleMs);
  }

  function result(): void {
    if (disposed) return;
    if (resultTimer) clearTimeout(resultTimer);
    resultTimer = setTimeout(() => {
      resultTimer = null;
      if (disposed) return;
      const reading = readResult();
      if (reading === "busy") result();
      else if (reading) sink.result(reading);
    }, settleMs);
  }

  function dispose(): void {
    disposed = true;
    for (const side of ["left", "right"] as const) {
      if (sourceTimers[side]) clearTimeout(sourceTimers[side]);
      sourceTimers[side] = null;
    }
    if (resultTimer) clearTimeout(resultTimer);
    resultTimer = null;
  }

  return { sourceSet, result, dispose };
}
