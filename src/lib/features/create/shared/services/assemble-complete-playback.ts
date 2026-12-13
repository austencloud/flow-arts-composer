/**
 * Assemble's Complete plays the finished sequence in place, both hands
 * together, the way Play does on Construct. This decides, from one look at
 * the tab and the builder's phase to the next, whether that player should
 * start or stop.
 *
 * Only a change on the Assemble tab itself counts: tapping Complete starts it,
 * and stepping back out of Complete (Undo) stops it. Redo of Complete starts
 * it again, on purpose. Arriving on Assemble with a sequence that is already
 * complete starts nothing, so a tab switch never sets the player going on its
 * own.
 *
 * Complete waits for any step letter still being looked up: the letter's
 * arrival rewrites the sequence, and the player stops on a sequence it did
 * not start from. On a sideways phone (theater) Complete starts nothing,
 * because the player would take the whole screen; Play still does.
 */
export interface AssembleCompleteView {
  readonly tab: string | null | undefined;
  readonly phase: string | null | undefined;
  readonly lettersPending?: boolean;
  readonly theater?: boolean;
}

export type AssembleCompletePlayback = "start" | "stop" | null;

/**
 * Room the workspace keeps above the button bar once an Assemble sequence is
 * complete, for the Build Another row (16px gap, a 48px button, 8px clear),
 * so the in-place player's step strip ends above it.
 */
export const ASSEMBLE_COMPLETE_ROW_ROOM = 72;

const readyToPlay = (view: AssembleCompleteView): boolean =>
  view.phase === "complete" && !view.lettersPending;

export function assembleCompletePlayback(
  previous: AssembleCompleteView | null,
  next: AssembleCompleteView
): AssembleCompletePlayback {
  if (!previous) return null;
  if (previous.tab !== "assemble" || next.tab !== "assemble") return null;
  if (previous.phase === "complete" && next.phase !== "complete") return "stop";
  if (!readyToPlay(previous) && readyToPlay(next) && !next.theater)
    return "start";
  return null;
}
