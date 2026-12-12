/**
 * When the 3D viewer's opening cover may lift, as far as the cast goes.
 *
 * A host that asks for it keeps the cover up until every performer has a
 * body, so a saved cast of five arrives together rather than one at a time
 * (Austen, 2026-12-12). The wait never outlasts the cap, counted from the
 * moment the rest of the scene is ready: a performer still loading after
 * that fades in on its own rather than holding everyone behind the cover.
 */

/** How long a ready scene waits for its last performers, ms. */
export const CAST_REVEAL_WAIT_CAP_MS = 8000;

export interface CastRevealInput {
  /** The host asked the cover to wait for the cast. */
  waitForCast: boolean;
  /** Performers whose body has loaded (or failed and shows a stand-in). */
  readyCount: number;
  totalCount: number;
  /** The cap ran out after the rest of the scene was ready. */
  waitExpired: boolean;
}

export function castReadyForInitialReveal(input: CastRevealInput): boolean {
  return (
    !input.waitForCast ||
    input.waitExpired ||
    input.totalCount === 0 ||
    input.readyCount >= input.totalCount
  );
}
