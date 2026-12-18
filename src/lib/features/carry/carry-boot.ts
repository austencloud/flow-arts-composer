/**
 * Start the carry on this page (see `shared/carry/carry-param.ts`).
 *
 * Inside an in-app browser, the sender keeps the address right. Anywhere
 * else, a carry in the address is taken out first, then read once by the
 * receiver. Never in the native app, on the sign-in redirect handler, or on a
 * demo look (`?demo=1`).
 *
 * The root layout imports this file dynamically, so neither the encoder nor
 * the database joins its start-up code.
 */

import { Capacitor } from "@capacitor/core";
import { replaceState } from "$app/navigation";
import { getInAppBrowserDetector } from "#lib/shared/auth/get-in-app-browser-detector.js";
import { removeCurrentUrlParams } from "#lib/shared/navigation/services/url-state.js";
import {
  CARRY_PARAM,
  onCarryNavigation,
  markCarryHeld,
  setCarryArrival,
} from "#lib/shared/carry/carry-param.js";

/** A carry that reached a landing page waits here for the app to start. */
const STASH_KEY = "tka-carry-arrival";

function skipped(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  const url = new URL(window.location.href);
  if (url.pathname.startsWith("/__/auth")) return true;
  return url.searchParams.get("demo") === "1";
}

/** Read the carry and remove it from the address, before anything else. */
function takeCarryFromAddress(): string | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get(CARRY_PARAM);
  if (value === null) return null;
  markCarryHeld();
  url.searchParams.delete(CARRY_PARAM);
  try {
    replaceState(url, {});
  } catch {
    // SvelteKit's router isn't up yet on a cold load; the raw call is safe
    // then because there is no router state to fight.
    history.replaceState(history.state, "", url);
  }
  return value;
}

function stash(value: string): void {
  try {
    sessionStorage.setItem(STASH_KEY, value);
  } catch {
    // Without session storage the carry is lost on this landing page; the
    // guest's work is still where they made it.
  }
}

function takeStash(): string | null {
  try {
    const value = sessionStorage.getItem(STASH_KEY);
    if (value !== null) sessionStorage.removeItem(STASH_KEY);
    return value;
  } catch {
    return null;
  }
}

function isInAppBrowser(): boolean {
  return getInAppBrowserDetector().isInAppBrowserOrForced(
    new URL(window.location.href).searchParams
  );
}

/**
 * A landing page does not start the app. Take the carry out of its address
 * and keep it for this tab until the app starts.
 */
export function holdCarryOnLanding(): void {
  if (skipped() || isInAppBrowser()) return;
  const value = takeCarryFromAddress();
  if (value !== null) stash(value);
}

/** App start. Returns a stop function. */
export function bootCarry(): () => void {
  if (skipped()) return () => {};

  if (isInAppBrowser()) {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("./carry-sender.js").then(({ startCarrySender }) => {
      if (cancelled) return;
      stop = startCarrySender(getInAppBrowserDetector().getAppName());
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }

  // A normal browser never holds a carry in its address: a writer that
  // rebuilt the query from the arrival address would bring it back.
  onCarryNavigation(() => {
    if (new URL(window.location.href).searchParams.has(CARRY_PARAM)) {
      removeCurrentUrlParams([CARRY_PARAM]);
    }
  });

  const value = takeCarryFromAddress() ?? takeStash();
  if (value !== null) {
    markCarryHeld();
    setCarryArrival(
      import("./carry-receiver.js").then(({ receiveCarry }) =>
        receiveCarry(value).then(() => {})
      )
    );
  }
  return () => onCarryNavigation(null);
}
