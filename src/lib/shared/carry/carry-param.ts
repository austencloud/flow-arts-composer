/**
 * The address part that carries a guest's sequences out of an in-app browser.
 *
 * Facebook's and Instagram's browsers keep their own storage, so work made
 * there is missing when the guest opens the same page in Chrome or Safari.
 * Every way out (the app's own "open in browser" menu, the install card's
 * Open in Chrome and Copy link, the Google sign-in hand-off) takes the page's
 * current address along, so the address carries the work. The sender
 * (`carry-sender.ts`) writes it inside an in-app browser; the receiver
 * (`carry-receiver.ts`) reads it once in a normal browser.
 *
 * This file has no imports on purpose. The analytics redaction, the error
 * writers, the server error log and the root layout all use it, and none of
 * them may pull the encoder or the database into their start-up code.
 */

/** A query parameter of its own: not `open`, not `s`, and not the hash. */
export const CARRY_PARAM = "carry";

// One value: base64url text after "d1:", whose colon is written "%3A". The
// value never holds "&", "#", a space or a quote, so the match ends there.
const VALUE = String.raw`[^&#\s"'<>]*`;
// The same address written inside another parameter's value (a sign-in
// "next", a share link): every character percent-encoded once more.
const NESTED_VALUE = String.raw`(?:[A-Za-z0-9_.~-]|%25[0-9A-Fa-f]{2})*`;
const PLAIN_BEFORE_MORE = new RegExp(String.raw`([?&])${CARRY_PARAM}=${VALUE}&`, "g");
const PLAIN_LAST = new RegExp(String.raw`[?&]${CARRY_PARAM}=${VALUE}`, "g");
const NESTED_BEFORE_MORE = new RegExp(
  String.raw`(%3F|%26)${CARRY_PARAM}%3D${NESTED_VALUE}%26`,
  "gi"
);
const NESTED_LAST = new RegExp(
  String.raw`(?:%3F|%26)${CARRY_PARAM}%3D${NESTED_VALUE}`,
  "gi"
);

// Not global, so `test` keeps no state and copies nothing.
const MAY_HOLD_CARRY = new RegExp(String.raw`${CARRY_PARAM}(?:=|%3d)`, "i");

/**
 * The text with every carry parameter cut out: a whole address, a relative
 * one, or an address inside longer text (an element chain, a replay event, an
 * address nested in another parameter). Everything else is left exactly as it
 * was, encoding included.
 */
export function stripCarryParam(text: string): string {
  if (!text || !MAY_HOLD_CARRY.test(text)) return text;
  return text
    .replace(PLAIN_BEFORE_MORE, "$1")
    .replace(PLAIN_LAST, "")
    .replace(NESTED_BEFORE_MORE, "$1")
    .replace(NESTED_LAST, "");
}

/**
 * Strip the carry from every string inside a value, in place. For analytics
 * events and error reports, whose address fields are many and nested.
 */
export function stripCarryDeep(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const stack: object[] = [value];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    const record = node as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const item = record[key];
      if (typeof item === "string") {
        const stripped = stripCarryParam(item);
        if (stripped !== item) record[key] = stripped;
      } else if (item && typeof item === "object") {
        stack.push(item);
      }
    }
  }
}

/**
 * The receiver's arrival, while it runs. The Google sign-in hand-off waits for
 * it: a guest who taps Google inside an in-app browser arrives here with both
 * the carry and `?signin=google`, and leaving for Google before the arrival is
 * written down would lose the work.
 */
let arrival: Promise<void> | null = null;
let waiting: Array<() => void> = [];
/** Longest a hand-off waits for an arrival that never started. */
const ARRIVAL_START_MS = 10_000;

export function setCarryArrival(pending: Promise<void>): void {
  const settled = pending.catch(() => {});
  arrival = settled;
  void settled.then(() => {
    if (arrival === settled) arrival = null;
  });
  const waiters = waiting;
  waiting = [];
  for (const resume of waiters) resume();
}

function addressHasCarry(): boolean {
  try {
    return new URL(window.location.href).searchParams.has(CARRY_PARAM);
  } catch {
    return false;
  }
}

/**
 * Resolves once the arrival is written down. When the address still holds a
 * carry the receiver has not taken yet, it waits for the receiver to start
 * (up to ten seconds), then for it to finish.
 */
export function carryArrivalSettled(): Promise<void> {
  if (arrival) return arrival;
  if (typeof window === "undefined" || !addressHasCarry()) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ARRIVAL_START_MS);
    waiting.push(() => {
      clearTimeout(timer);
      void (arrival ?? Promise.resolve()).then(resolve);
    });
  });
}

/**
 * Whether this page's address has ever held a carry: as this module loaded,
 * or since (the sender's write, the receiver's take). Replay batches are
 * walked for a carry only then; every other event is always walked, because
 * analytics keeps the first address and the referrer across visits.
 */
let heldCarry = typeof window !== "undefined" && addressHasCarry();

export function markCarryHeld(): void {
  heldCarry = true;
}

export function hasHeldCarry(): boolean {
  return heldCarry;
}

/** Tests only. */
export function resetCarryHeldForTests(held = false): void {
  heldCarry = held;
}

/**
 * Called by the root layout after every navigation, shallow ones included. The
 * sender registers here so it can put its address back when another writer
 * rebuilt the query from an older address.
 */
let navigationListener: ((shallow: boolean) => void) | null = null;

export function onCarryNavigation(
  listener: ((shallow: boolean) => void) | null
): void {
  navigationListener = listener;
}

export function notifyCarryNavigation(shallow: boolean): void {
  navigationListener?.(shallow);
}
