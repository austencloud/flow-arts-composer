// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShortCodeShareError } from "#lib/shared/qr/domain/short-code-error.js";

const createShortCode = vi.fn();
const showUserError = vi.fn();

vi.mock("$app/navigation", () => ({
  pushState: vi.fn(),
  replaceState: vi.fn(),
}));
vi.mock("#lib/shared/qr/get-short-code-manager.js", () => ({
  getShortCodeManager: () => ({ createShortCode }),
}));
vi.mock("#lib/shared/application/get-error-handler.js", () => ({
  getErrorHandler: () => ({ showUserError }),
}));
const authState = vi.hoisted(() => ({
  loading: false,
  isAuthenticated: true,
  isAnonymous: false,
}));
vi.mock("#lib/shared/auth/state/auth-state.svelte.js", () => ({ authState }));

import {
  closeSequenceOverlay,
  getSequenceOverlayState,
  openSequenceOverlay,
} from "#lib/shared/sequence-viewer/state/sequence-viewer-overlay-state.svelte.js";

// Opening the viewer mints a `?v=` code in the background for signed-in
// people. Play is not a share request, so a sequence the short-code format
// refuses (one that switches between one hand and two) must open quietly:
// no toast, no console.error (which telemetry captures as an exception).
describe("viewer open with a sequence the short-code format refuses", () => {
  const overlay = getSequenceOverlayState();
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    closeSequenceOverlay();
    createShortCode.mockReset();
    showUserError.mockReset();
    authState.isAnonymous = false;
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it("opens without a toast, an error log, or a ?v= code", async () => {
    createShortCode.mockRejectedValue(
      new ShortCodeShareError(
        "MIXED_CHOREOGRAPHY_UNSUPPORTED",
        "This sequence switches between one-hand and two-hand choreography."
      )
    );

    openSequenceOverlay(
      { id: "mixed", name: "Mixed", word: "", steps: [] } as never,
      { analyticsSource: "create_workspace", playOnOpen: true }
    );
    await vi.waitFor(() => expect(createShortCode).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(overlay.isOpen).toBe(true);
    expect(overlay.activeShortCode).toBeNull();
    expect(new URL(window.location.href).searchParams.has("v")).toBe(false);
    expect(showUserError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("still puts a minted code on the address bar", async () => {
    createShortCode.mockResolvedValue({
      code: "ABC123",
      url: "",
      isNew: false,
    });

    openSequenceOverlay(
      { id: "paired", name: "Paired", word: "A", steps: [] } as never,
      { analyticsSource: "create_workspace", playOnOpen: true }
    );

    await vi.waitFor(() => expect(overlay.activeShortCode).toBe("ABC123"));
  });
  // The rules refuse an anonymous guest's mint, so the viewer must not try.
  it("does not ask an anonymous guest session for a short code", async () => {
    authState.isAnonymous = true;
    createShortCode.mockResolvedValue({ code: "ABC123", url: "", isNew: true });

    openSequenceOverlay(
      { id: "guest", name: "Guest", word: "A", steps: [] } as never,
      { analyticsSource: "create_workspace", playOnOpen: true }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createShortCode).not.toHaveBeenCalled();
    expect(overlay.activeShortCode).toBeNull();
  });
});
