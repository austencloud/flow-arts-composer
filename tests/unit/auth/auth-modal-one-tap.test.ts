// @vitest-environment jsdom
//
// One-tap has one place, the sign-in sheet, and lives exactly as long as the
// sheet is open. Its earlier version was asked for once and never withdrawn.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  offered: true,
  stop: vi.fn(),
  start: vi.fn(),
  signIn: vi.fn(),
  hostProps: null as Record<string, unknown> | null,
}));

vi.mock("$app/state", () => ({
  page: { url: new URL("https://example.test/create"), state: {} },
}));
vi.mock("#lib/shared/auth/services/google-one-tap.js", () => ({
  offersGoogleOneTap: () => h.offered,
  startGoogleOneTap: h.start,
  cancelGoogleOneTap: vi.fn(),
}));
vi.mock("#lib/shared/auth/services/authenticator.js", () => ({
  signInWithFacebook: vi.fn(),
  signInWithGoogleCredential: h.signIn,
}));
vi.mock("#lib/shared/auth/services/auth-analytics-bridge.js", () => ({
  clearAuthSubmissionBridge: vi.fn(),
  recordAuthSubmission: vi.fn(),
}));
vi.mock("#lib/shared/analytics/auth-events.js", () => ({
  trackAuthModalAbandoned: vi.fn(),
  trackAuthProviderResult: vi.fn(),
  trackAuthSurfaceOpened: vi.fn(),
}));
vi.mock("#lib/shared/auth/services/auth-error-messages.js", () => ({
  getAuthErrorCode: () => "auth/network-request-failed",
  mapAuthError: () => "No connection.",
}));
vi.mock("#lib/shared/analytics/services/posthog.js", () => ({
  captureWhenReady: vi.fn(),
}));
vi.mock("#lib/shared/navigation/services/url-state.js", () => ({
  mutateCurrentUrl: vi.fn(),
}));
vi.mock("#lib/shared/device/get-device-detector.js", () => ({
  getDeviceDetector: () => {
    throw new Error("no device in this test");
  },
}));
vi.mock("#lib/shared/foundation/ui/modal/BaseModal.svelte", () => ({
  default: (anchor: unknown, props: { children: (a: unknown) => void }) =>
    props.children(anchor),
}));
vi.mock("#lib/shared/auth/components/ContextualAuthPrompt.svelte", () => ({
  default: (_anchor: unknown, props: Record<string, unknown>) => {
    h.hostProps = props;
  },
}));
vi.mock("#lib/shared/auth/components/SignInScreen.svelte", () => ({
  default: () => {},
}));

import { reactiveProps } from "../../helpers/reactive-props.svelte";
import AuthModal from "#lib/shared/auth/components/AuthModal.svelte";

let sheet: ReturnType<typeof mount> | null = null;
let stubbedCreateElement: typeof document.createElement;

function openSheet(extra: { googleOneTap?: boolean } = {}) {
  const props = reactiveProps({ open: true, onClose: () => {}, ...extra });
  sheet = mount(AuthModal, { target: document.body, props });
  flushSync();
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.offered = true;
  h.start.mockReturnValue(h.stop);
  stubbedCreateElement = document.createElement;
  document.createElement = (
    Object.getPrototypeOf(document)
      .createElement as typeof document.createElement
  ).bind(document);
});
afterEach(async () => {
  if (sheet) await unmount(sheet);
  sheet = null;
  document.createElement = stubbedCreateElement;
});

describe("one-tap in the sign-in sheet", () => {
  it("stays off until Google's side has been checked", () => {
    openSheet();
    expect(h.start).not.toHaveBeenCalled();
  });

  it("asks once per opening and withdraws on closing", () => {
    const props = openSheet({ googleOneTap: true });
    expect(h.start).toHaveBeenCalledOnce();
    expect(h.stop).not.toHaveBeenCalled();

    props.open = false;
    flushSync();
    expect(h.stop).toHaveBeenCalledOnce();

    props.open = true;
    flushSync();
    expect(h.start).toHaveBeenCalledTimes(2);
  });

  it("does not ask where one-tap does not belong", () => {
    h.offered = false;
    openSheet({ googleOneTap: true });
    expect(h.start).not.toHaveBeenCalled();
  });

  it("shows a failed one-tap in the sheet, under the Google button", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.signIn.mockRejectedValueOnce(new Error("offline"));
    openSheet({ googleOneTap: true });
    h.start.mock.calls[0]![0]("id-token");
    await vi.waitFor(() => {
      flushSync();
      expect(h.hostProps?.facebookError).toBe("No connection.");
    });
    expect(h.signIn).toHaveBeenCalledWith("id-token");
  });
});
