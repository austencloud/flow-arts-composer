// @vitest-environment jsdom
/**
 * A title can hold the same piece twice. A tunnel made from three sequences is
 * named "AB × CD × EF Mandala", with "×" in it twice, and a typed name can say
 * a word twice. TkaLabel once keyed each piece by its own text, so the second
 * "×" threw Svelte's each_key_duplicate and the viewer opened on "Initialization
 * Failed" (a visitor hit it on the live site, 2026-12-15).
 */
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TkaLabel from "#lib/shared/components/TkaLabel.svelte";
import { nameFromDescription } from "#lib/shared/sequence-viewer/tunnel/tunnel-name.js";

// The glyph images load over the network; the fallback letters are enough to
// count what the label drew.
vi.mock("#lib/shared/render/get-glyph-cache.js", () => ({
  getGlyphCache: () => ({
    getGlyphDataUrl: () => null,
    loadGlyphsByLetter: () => Promise.resolve(),
  }),
}));

// vitest-setup.ts swaps document.createElement for stubs that are not DOM
// nodes. Mounting a component needs jsdom's own, from document's prototype.
const realCreateElement = Object.getPrototypeOf(document)
  .createElement as typeof document.createElement;

let app: ReturnType<typeof mount> | null = null;
let stubbedCreateElement: typeof document.createElement;

beforeEach(() => {
  stubbedCreateElement = document.createElement;
  document.createElement = realCreateElement.bind(document);
  // jsdom has no ResizeObserver, which the size bindings use.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = "";
  document.createElement = stubbedCreateElement;
  vi.unstubAllGlobals();
});

function render(text: string) {
  const target = document.createElement("div");
  document.body.append(target);
  app = mount(TkaLabel, { target, props: { text, darkMode: true } });
  flushSync();
  return target;
}

function pieces(target: HTMLElement): string[] {
  return [...target.querySelectorAll(".text-token, .tka-word-glyph")].map(
    (el) =>
      el.classList.contains("text-token")
        ? (el.textContent ?? "")
        : `[${el.textContent?.replace(/\s+/g, "") ?? ""}]`
  );
}

describe("TkaLabel with a repeated piece", () => {
  it("draws a three-sequence tunnel name, both × marks included", () => {
    const name = nameFromDescription({
      words: ["AB", "CD", "EF"],
      castSize: 4,
      formation: "Mandala",
      formationIsPreset: true,
      props: null,
      effects: null,
      multiSpeed: false,
    });
    expect(name).toBe("AB × CD × EF Mandala");

    expect(pieces(render(name))).toEqual([
      "[AB]",
      "×",
      "[CD]",
      "×",
      "[EF]",
      "Mandala",
    ]);
  });

  it("draws a typed name that says a word twice", () => {
    expect(pieces(render("AB and more and AB"))).toEqual([
      "[AB]",
      "and",
      "more",
      "and",
      "[AB]",
    ]);
  });
});
