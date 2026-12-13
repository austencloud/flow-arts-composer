// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { load } from "../../../routes/(public)/+layout";
import { followPageLanguage, getLocale, setPageLocale } from "./i18n.svelte";

vi.mock("$app/env", () => ({ browser: true }));

const COOKIE = "PARAGLIDE_LOCALE";

function chooseLanguage(locale: string | null): void {
  document.cookie = locale
    ? `${COOKIE}=${locale}; path=/`
    : `${COOKIE}=; path=/; max-age=0`;
}

// A public page switches the site to its own language without saving it. The
// reader's choice only came back on a fresh load, so a German reader who went
// to About and pressed Back read the home page in English, and nothing threw.
describe("the language a page is shown in", () => {
  afterEach(async () => {
    chooseLanguage(null);
    await setPageLocale("en");
  });

  // A French reader tapped Learn on the home page and the lessons turned
  // English, though the same page opened fresh was French (Dec 2026).
  it("keeps the reader's choice on a public page without a language in its address", async () => {
    chooseLanguage("fr");
    await followPageLanguage("/learn/concepts");
    expect(getLocale()).toBe("fr");

    await followPageLanguage("/about");
    expect(getLocale()).toBe("fr");

    await followPageLanguage("/");
    expect(getLocale()).toBe("fr");
  });

  it("shows a localized public page in its URL's language", async () => {
    chooseLanguage("zh-Hant");
    await followPageLanguage("/de/guide");
    expect(getLocale()).toBe("de");

    await followPageLanguage("/sequence/abc");
    expect(getLocale()).toBe("zh-Hant");
  });

  it("does not save a public page's language as the reader's choice", async () => {
    chooseLanguage("fr");
    await followPageLanguage("/de/guide");
    expect(getLocale()).toBe("de");
    expect(document.cookie).toContain(`${COOKIE}=fr`);
  });
});

// Opening the site menu preloads every link in it, which runs the public
// layout's load for pages nobody has opened. Each of those loads switched the
// page being read to its own language, so a German Codex turned English the
// moment the menu opened, and stayed English after it closed.
describe("a public page loaded ahead of time", () => {
  afterEach(async () => {
    history.replaceState(null, "", "/");
    await setPageLocale("en");
  });

  it("leaves the page being read in its language", async () => {
    history.replaceState(null, "", "/codex");
    await setPageLocale("de");
    await load({ url: new URL("http://localhost/faq") } as never);
    expect(getLocale()).toBe("de");
  });

  it("still sets the language of the page the browser is showing", async () => {
    history.replaceState(null, "", "/de/guide/");
    await setPageLocale("ar");
    await load({ url: new URL("http://localhost/de/guide") } as never);
    expect(getLocale()).toBe("de");
  });
});
