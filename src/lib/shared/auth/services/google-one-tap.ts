//
// Google one-tap: while the sign-in sheet is open, someone already signed in to
// Google in this browser can tap their own name instead of opening Google's
// window. AuthModal is its only host.
//
// It is an extra, never the way in. The browser may show nothing (no Google
// account, prompts turned off, closed recently) and Google's library no longer
// tells the page whether it did, so the Google button and email always stay.
// An earlier version that relied on it left a dead button (a0b1835945).
// https://developers.google.com/identity/gsi/web/guides/fedcm-migration

import { GOOGLE_CLIENT_ID } from "#lib/shared/auth/config/google-oauth.js";
import { getInAppBrowserDetector } from "#lib/shared/auth/get-in-app-browser-detector.js";
import { isWeb } from "#lib/shared/platform/services/platform-detector.js";

const SCRIPT_URL = "https://accounts.google.com/gsi/client";
/** Lets the sheet finish arriving before the browser puts a prompt by it. */
const SETTLE_MS = 500;

type CredentialHandler = (idToken: string) => void;

/**
 * Whether one-tap belongs here at all.
 *
 * - The phone and desktop apps have their own Google sign-in.
 * - In-app browsers (Instagram and friends) are not supported by Google.
 * - On iPhone and iPad Google needs a second window, and ours never reported
 *   back there (google-redirect-sign-in.ts).
 * - `IdentityCredential` means the browser draws the prompt itself. Elsewhere
 *   Google draws a box on the page, which would sit under the sheet and still
 *   open a window.
 * - Inside another site's frame the prompt would name the wrong site.
 */
export function offersGoogleOneTap(
  searchParams?: Pick<URLSearchParams, "get">
): boolean {
  if (typeof window === "undefined" || !isWeb()) return false;
  const detector = getInAppBrowserDetector();
  return (
    !detector.isInAppBrowserOrForced(searchParams) &&
    detector.getPlatform() !== "ios" &&
    "IdentityCredential" in window &&
    window.self === window.top
  );
}

let script: Promise<void> | null = null;
let initialized = false;
/** The open sheet's handler; null when no sheet wants a prompt. */
let current: CredentialHandler | null = null;

function loadScript(): Promise<void> {
  return (script ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    // A tag already on the page may have finished or failed before we could
    // listen, and would then never answer. Ours replaces it.
    document
      .querySelectorAll(`script[src="${SCRIPT_URL}"]`)
      .forEach((tag) => tag.remove());
    const tag = document.createElement("script");
    tag.src = SCRIPT_URL;
    tag.async = true;
    const fail = () => {
      tag.remove();
      script = null;
      reject(new Error("Google's sign-in script did not load"));
    };
    tag.onload = () => (window.google?.accounts?.id ? resolve() : fail());
    tag.onerror = fail;
    document.head.append(tag);
  }));
}

async function promptFor(handler: CredentialHandler): Promise<void> {
  await loadScript();
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const google = window.google?.accounts.id;
  if (current !== handler || !google) return;
  // Google keeps only the last initialize() of a page, so there is one.
  if (!initialized) {
    google.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: ({ credential }) => current?.(credential),
      // Never sign someone in without a tap: it would undo a sign-out.
      auto_select: false,
      context: "signin",
    });
    initialized = true;
  }
  google.prompt();
}

/** Withdraws the prompt, whether it is showing or still on its way. */
export function cancelGoogleOneTap(): void {
  if (!current) return;
  current = null;
  window.google?.accounts?.id?.cancel();
}

/**
 * Asks for the prompt and hands over the ID token if the person taps. Returns
 * the function that withdraws it, for when the sheet closes.
 */
export function startGoogleOneTap(onCredential: CredentialHandler): () => void {
  // A fresh function per opening, so an older sheet closing cannot withdraw a
  // newer one's prompt.
  const handler: CredentialHandler = (idToken) => onCredential(idToken);
  current = handler;
  // Not reaching Google costs nothing: the sheet's other ways in are there.
  promptFor(handler).catch(() => {});
  return () => {
    if (current === handler) cancelGoogleOneTap();
  };
}
