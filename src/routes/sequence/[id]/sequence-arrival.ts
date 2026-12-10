/**
 * Two timings for a shared link's arrival.
 *
 * When to give up on screen: a short code the server already looked for and
 * did not find gets a few seconds from the start of the page, any other
 * lookup a longer limit. Either way the browser's own lookup keeps running
 * and a late find replaces the message (SequenceViewerPage). Before
 * 2026-12-06 a dead link sat on "Loading sequence" for 18 to 28 s on a phone.
 *
 * When the sequence showed: one "sequence_shown" event per page, with the
 * time since the page started. The site's "biggest paint" number often lands
 * on the loading screen, so it never measured the moment a visitor cares
 * about.
 */
import { importWithoutRecovery } from "#lib/shared/offline/services/reload-hold.js";

/** From the start of the page, for a code the server found no record of. */
export const MISSING_GIVE_UP_MS = 3_000;
/** From the start of the page, for every other lookup. */
export const LOOKUP_GIVE_UP_MS = 15_000;
/** The browser's own stores always get at least this long once it starts. */
export const MIN_LOOKUP_MS = 1_500;

export function lookupGiveUpDelay(
  serverFoundNothing: boolean,
  msSincePageStart: number
): number {
  const limit = serverFoundNothing ? MISSING_GIVE_UP_MS : LOOKUP_GIVE_UP_MS;
  return Math.max(MIN_LOOKUP_MS, limit - msSincePageStart);
}

let shownRecorded = false;

export interface SequenceShownFacts {
  /** server: sent with the page; handoff: from Browse; link: inside the URL; lookup: found by the browser. */
  arrivedBy: "server" | "handoff" | "link" | "lookup";
  firstFrame: boolean;
}

/**
 * Marks "sequence:shown" once the sequence's first frame is painted and sends
 * it as "sequence_shown". Once per page load.
 */
export function recordSequenceShown(facts: SequenceShownFacts): void {
  if (shownRecorded || typeof performance === "undefined") return;
  shownRecorded = true;
  // Two frames: the first lets the stage commit, the second lands after paint.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      try {
        performance.mark("sequence:shown");
      } catch {
        // An old browser without marks still sends the event.
      }
      const properties = {
        ms_since_page_start: Math.round(performance.now()),
        arrived_by: facts.arrivedBy,
        first_frame: facts.firstFrame,
      };
      void importWithoutRecovery(
        () => import("#lib/shared/analytics/services/posthog.js")
      )
        .then(({ captureWhenReady }) =>
          captureWhenReady("sequence_shown", properties)
        )
        .catch(() => {});
    })
  );
}
