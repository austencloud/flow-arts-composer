/**
 * How the mouse looks around: moving it while the page holds the pointer, or
 * dragging with the button held when the browser will not lend the pointer
 * (a refused or lost lock, a hidden test browser). The camera controller drags
 * whenever it holds no lock; this says which of the two is in force, for the
 * help card.
 */

export type LookMode = "mouse" | "drag";

export interface LookState {
  /** The page holds the pointer now. */
  locked: boolean;
  /** The browser said no the last time the page asked for it. */
  refused: boolean;
}

export const lookMode = (state: LookState): LookMode => (state.locked ? "mouse" : "drag");

/** The help card's line about looking. */
export function lookHint(state: LookState): string {
  if (lookMode(state) === "mouse") return "Move the mouse to look.";
  return state.refused ? "Drag with the button held to look." : "Drag to look, or click the view to look with the mouse.";
}

/** The next state after a pointer-lock event: a lock clears an earlier refusal, an error records one. */
export function lookAfter(state: LookState, event: "change" | "error", lockedNow: boolean): LookState {
  if (event === "error") return { locked: false, refused: true };
  return { locked: lockedNow, refused: lockedNow ? false : state.refused };
}
