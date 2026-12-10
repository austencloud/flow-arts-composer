// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WORDS_TIGHT_CLASS,
  wordsFit,
  wordsSpill,
  type WordsPlacement,
} from "./launchpad-words-fit";

// A 130 px tile at the top of the page, links from 92 px down.
const fits: WordsPlacement = {
  tileTop: 0,
  tileBottom: 130,
  nameTop: 13,
  wordsBottom: 88,
  linksTop: 92,
};

describe("which home tile words spill", () => {
  it("keeps words that stay above the links and inside the tile", () => {
    expect(wordsSpill(fits)).toBe(false);
  });

  it("keeps words that only meet the links, as the wide layouts do", () => {
    expect(wordsSpill({ ...fits, wordsBottom: 94 })).toBe(false);
  });

  it("lets go of words that run into the links", () => {
    expect(wordsSpill({ ...fits, wordsBottom: 100 })).toBe(true);
  });

  it("lets go of a name pushed past the top edge", () => {
    expect(wordsSpill({ ...fits, nameTop: -5, linksTop: null })).toBe(true);
  });

  it("lets go of words past the bottom of a tile with no links", () => {
    expect(wordsSpill({ ...fits, wordsBottom: 137, linksTop: null })).toBe(
      true
    );
  });
});

// jsdom has no layout, so each element reports where a browser placed it.
function place(element: Element, top: number, height: () => number) {
  Object.defineProperty(element, "offsetTop", { value: top });
  Object.defineProperty(element, "offsetHeight", { get: height });
  Object.defineProperty(element, "offsetParent", { value: null });
}

describe("home tile words fit action", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  function tile(wordsBottom: () => number) {
    // Built from markup: the test setup stands in for createElement.
    document.body.innerHTML =
      '<ul><li><span class="body"><h2>Name</h2><p>Words</p></span><ul class="chips"></ul></li></ul>';
    const item = document.querySelector("li")!;
    const body = item.querySelector<HTMLElement>(".body")!;
    place(body, 0, () => 130);
    place(body.querySelector("h2")!, 13, () => 20);
    place(item.querySelector(".chips")!, 92, () => 28);
    // A tight tile hides its words; measuring must see them at full height.
    place(body.querySelector("p")!, 36, () =>
      body.classList.contains(WORDS_TIGHT_CLASS) ? 0 : wordsBottom() - 36
    );
    return body;
  }

  it("marks the tile when its words reach the links, and clears it when they fit", () => {
    let bottom = 100;
    const body = tile(() => bottom);
    const fit = wordsFit(body, "Name|Lange Worte");
    expect(body.classList.contains(WORDS_TIGHT_CLASS)).toBe(true);
    bottom = 80;
    fit?.update?.("Name|Words");
    expect(body.classList.contains(WORDS_TIGHT_CLASS)).toBe(false);
  });

  it("leaves a tile with no words key alone", () => {
    const body = tile(() => 100);
    wordsFit(body, "");
    expect(body.classList.contains(WORDS_TIGHT_CLASS)).toBe(false);
  });
});
