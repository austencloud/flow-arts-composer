// @vitest-environment jsdom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it } from "vitest";
import { CrossfadeDom, layers } from "../crossfade/crossfade-dom-fakes";
import LoopBarLineHarness from "./LoopBarLineHarness.svelte";

/**
 * The box around the bar's line takes the width of the words shown, so the
 * dots and the words sit centred together. After a step the ready line can
 * show for an instant and give way to the line before it, which is then still
 * fading out. That line comes back as it was, without a new measurement, and
 * the box kept the width of the line that flashed: on a phone, longer lines
 * then ran past the screen's edge. Nothing throws; the words are just cut off.
 *
 * jsdom has no layout, so a stand-in gives every element 7px for each letter
 * it holds, and a resize is reported when that width changes, as a browser
 * does.
 */

const LETTER = 7;
let dom: CrossfadeDom;
let restoreWidth: () => void;
const reported = new WeakMap<Element, number>();

beforeEach(() => {
  dom = new CrossfadeDom();
  const proto = Object.getPrototypeOf(
    Object.getPrototypeOf(document.body)
  ) as HTMLElement;
  const original = Object.getOwnPropertyDescriptor(proto, "offsetWidth");
  Object.defineProperty(proto, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement): number {
      if (!this.isConnected) return 0;
      const text = (this.textContent ?? "").split(/\s+/).join(" ").trim();
      return text.length * LETTER;
    },
  });
  restoreWidth = () => {
    if (original) Object.defineProperty(proto, "offsetWidth", original);
  };
});

afterEach(() => {
  restoreWidth();
  dom.restore();
});

/** A frame in which every line whose width changed is reported resized. */
function frame(): void {
  flushSync();
  for (const element of document.querySelectorAll<HTMLElement>(".line-size")) {
    const width = element.offsetWidth;
    if (reported.has(element) && reported.get(element) !== width) {
      dom.notifyResize(element);
    }
    reported.set(element, width);
  }
  dom.settleFrames();
  flushSync();
}

it("fits the box to a line that comes back while it is still fading out", () => {
  const harness = mount(LoopBarLineHarness, { target: document.body });
  frame();

  const box = document.querySelector<HTMLElement>(".bar .line");
  const swap = document.querySelector<HTMLElement>(".bar .line .crossfade");
  if (!box || !swap) throw new Error("the bar's line did not mount");
  const shown = () => layers(swap).map((layer) => layer.textContent?.trim());
  const any = "Add steps. Any steps can run backwards.";
  const width = `${any.length * LETTER}px`;
  expect(shown()).toEqual([any]);
  expect(box.style.width).toBe(width);

  // Another line for an instant, then back while "Add steps…" still fades.
  harness.setStage("start");
  frame();
  harness.setStage("steps");
  frame();
  for (let pass = 0; pass < 3; pass += 1) {
    for (const layer of layers(swap)) dom.settleTransitions(layer);
    frame();
  }

  expect(shown()).toEqual([any]);
  expect(box.style.width).toBe(width);
  unmount(harness);
});
