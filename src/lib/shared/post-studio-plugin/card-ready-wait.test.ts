// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { waitForChoreoCardReady } from "#lib/shared/post-studio-plugin/surfaces.js";

// A ringed card is photographed once for its whole clip. A live card left its
// loading state before its steps had drawn, so that one photograph kept every
// step blank, or showed props with no arrows, for the whole card (Tess's reel,
// renders r47 to r49 on 2026-12-03). The wait has to hold for each step.

beforeAll(() => {
  // jsdom has no Web Animations; a card with nothing animating is what is
  // under test here.
  Element.prototype.getAnimations ??= () => [];
});

afterEach(() => {
  document.body.innerHTML = "";
});

function cardWithDrawingStep(): { card: HTMLElement; marker: HTMLElement } {
  // The test setup stubs document.createElement, so the card comes from markup.
  document.body.innerHTML = `<div id="card"><div class="choreo-card-root"><div class="cell"><span hidden data-card-cell-drawing="true"></span></div></div></div>`;
  const card = document.getElementById("card")!;
  return {
    card,
    marker: card.querySelector<HTMLElement>("[data-card-cell-drawing]")!,
  };
}

const frames = (count: number) =>
  new Promise<void>((resolve) => {
    let left = count;
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });

describe("waitForChoreoCardReady", () => {
  it("holds the photograph until every step has drawn", async () => {
    const { card, marker } = cardWithDrawingStep();
    let ready = false;
    const wait = waitForChoreoCardReady(card).then(() => {
      ready = true;
    });
    await frames(4);
    expect(ready).toBe(false);
    marker.remove();
    await wait;
    expect(ready).toBe(true);
  });

  it("names the steps when they never finish drawing", async () => {
    const { card } = cardWithDrawingStep();
    await expect(waitForChoreoCardReady(card, 30)).rejects.toThrow(
      "The card's steps were still drawing when it was due to render."
    );
  });
});
