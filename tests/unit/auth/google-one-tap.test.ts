// @vitest-environment jsdom
//
// Google one-tap runs a third-party prompt the page cannot see, so its rules
// fail silently: where it is left out, that it never signs anyone in by itself,
// and that it goes away with the sign-in sheet. Google's script is faked here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  web: true,
  inApp: false,
  platform: "other" as "ios" | "android" | "other",
}));

vi.mock("#lib/shared/platform/services/platform-detector.js", () => ({
  isWeb: () => env.web,
}));
vi.mock("#lib/shared/auth/get-in-app-browser-detector.js", () => ({
  getInAppBrowserDetector: () => ({
    isInAppBrowserOrForced: () => env.inApp,
    getPlatform: () => env.platform,
  }),
}));

const SCRIPT = 'script[src="https://accounts.google.com/gsi/client"]';
const id = {
  initialize: vi.fn(),
  prompt: vi.fn(),
  cancel: vi.fn(),
  disableAutoSelect: vi.fn(),
};
const win = window as unknown as Record<string, unknown>;
const load = () => import("#lib/shared/auth/services/google-one-tap.js");
const scripts = () => document.querySelectorAll<HTMLScriptElement>(SCRIPT);

async function finishLoading() {
  win.google = { accounts: { id } };
  scripts()[0]!.dispatchEvent(new Event("load"));
  await vi.advanceTimersByTimeAsync(1000);
}

let stubbedCreateElement: typeof document.createElement;
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  Object.assign(env, { web: true, inApp: false, platform: "other" });
  // vitest-setup.ts swaps createElement for stubs that are not DOM nodes.
  stubbedCreateElement = document.createElement;
  document.createElement = (
    Object.getPrototypeOf(document)
      .createElement as typeof document.createElement
  ).bind(document);
  win.IdentityCredential = class {};
  delete win.google;
  scripts().forEach((script) => script.remove());
});
afterEach(() => {
  vi.useRealTimers();
  document.createElement = stubbedCreateElement;
  delete win.IdentityCredential;
  delete win.google;
});

describe("where one-tap is offered", () => {
  it("is offered in a browser that draws Google's prompt itself", async () => {
    expect((await load()).offersGoogleOneTap()).toBe(true);
    env.platform = "android";
    expect((await load()).offersGoogleOneTap()).toBe(true);
  });

  it.each([
    ["an in-app browser", () => (env.inApp = true)],
    ["an iPhone or iPad", () => (env.platform = "ios")],
    ["the phone and desktop apps", () => (env.web = false)],
    ["a browser without that prompt", () => delete win.IdentityCredential],
  ])("is left out in %s", async (_name, arrange) => {
    arrange();
    expect((await load()).offersGoogleOneTap()).toBe(false);
  });
});

describe("the prompt", () => {
  it("never lets Google pick the account by itself", async () => {
    (await load()).startGoogleOneTap(vi.fn());
    await finishLoading();
    expect(id.initialize).toHaveBeenCalledOnce();
    expect(id.initialize.mock.calls[0]![0].auto_select).toBe(false);
    expect(id.prompt).toHaveBeenCalledOnce();
  });

  it("goes away when the sheet closes, and asks again on the next opening", async () => {
    const { startGoogleOneTap } = await load();
    const stop = startGoogleOneTap(vi.fn());
    await finishLoading();
    stop();
    expect(id.cancel).toHaveBeenCalledOnce();

    startGoogleOneTap(vi.fn());
    await vi.advanceTimersByTimeAsync(1000);
    expect(id.prompt).toHaveBeenCalledTimes(2);
    expect(id.initialize).toHaveBeenCalledOnce();
  });

  it("does not appear over a page whose sheet closed while Google was loading", async () => {
    const stop = (await load()).startGoogleOneTap(vi.fn());
    stop();
    await finishLoading();
    expect(id.prompt).not.toHaveBeenCalled();
  });

  it("does not appear after another way in was chosen", async () => {
    const { startGoogleOneTap, cancelGoogleOneTap } = await load();
    startGoogleOneTap(vi.fn());
    cancelGoogleOneTap();
    await finishLoading();
    expect(id.prompt).not.toHaveBeenCalled();
  });

  it("hands the credential only to the sheet that is open", async () => {
    const { startGoogleOneTap } = await load();
    const first = vi.fn();
    const second = vi.fn();
    startGoogleOneTap(first)();
    const stop = startGoogleOneTap(second);
    await finishLoading();
    const { callback } = id.initialize.mock.calls[0]![0];
    callback({ credential: "id-token-1" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("id-token-1");
    stop();
    callback({ credential: "id-token-2" });
    expect(second).toHaveBeenCalledOnce();
  });

  it("starting a newer sheet's prompt is not undone by the older one closing", async () => {
    const { startGoogleOneTap } = await load();
    const stopOld = startGoogleOneTap(vi.fn());
    startGoogleOneTap(vi.fn());
    stopOld();
    await finishLoading();
    expect(id.prompt).toHaveBeenCalledOnce();
  });
});

describe("loading Google's script", () => {
  it("does not wait on a tag that already finished or failed", async () => {
    const stale = document.createElement("script");
    stale.setAttribute("src", "https://accounts.google.com/gsi/client");
    document.head.append(stale);

    (await load()).startGoogleOneTap(vi.fn());
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]).not.toBe(stale);
    await finishLoading();
    expect(id.prompt).toHaveBeenCalledOnce();
  });

  it("stays quiet when Google cannot be reached, and tries again next time", async () => {
    const { startGoogleOneTap } = await load();
    const stop = startGoogleOneTap(vi.fn());
    scripts()[0]!.dispatchEvent(new Event("error"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(id.prompt).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(0);
    stop();

    startGoogleOneTap(vi.fn());
    await finishLoading();
    expect(id.prompt).toHaveBeenCalledOnce();
  });
});
