/**
 * A home tile whose description would run into its links or past its edge
 * lets the description go, keeping the name, the links and the picture. The
 * narrow pane already does this for its paired cards by width; this does it
 * by measurement, so a long language (German on a 1440 x 900 laptop) loses
 * the words only on the tiles they would spill from, and a language that
 * fits keeps them.
 */
import type { Action } from "svelte/action";

export const WORDS_TIGHT_CLASS = "words-tight";

/** Where the words sit, in layout pixels, against what they must stay clear of. */
export interface WordsPlacement {
  tileTop: number;
  tileBottom: number;
  nameTop: number;
  wordsBottom: number;
  /** Top of the tile's row of links, when it has one. */
  linksTop: number | null;
}

/**
 * How far words may meet the links or an edge before they count as spilling.
 * The wide layouts end the words up to 2 px into the links' box by design;
 * the German faults this was made for were 7 and 9 px.
 */
const SLACK = 4;

/** True when the words reach into the links or past the tile's edge. */
export function wordsSpill(at: WordsPlacement): boolean {
  if (at.nameTop < at.tileTop - SLACK) return true;
  if (at.wordsBottom > at.tileBottom + SLACK) return true;
  return at.linksTop !== null && at.wordsBottom > at.linksTop + SLACK;
}

/**
 * An element's top in layout pixels. Offsets ignore transforms, so a tile
 * measured during its entrance animation (card and links move separately)
 * reads where it will come to rest.
 */
function layoutTop(element: HTMLElement): number {
  let top = 0;
  for (
    let at: Element | null = element;
    at instanceof HTMLElement;
    at = at.offsetParent
  ) {
    top += at.offsetTop;
  }
  return top;
}

function measure(body: HTMLElement): void {
  const name = body.querySelector("h2");
  const words = body.querySelector("p");
  if (!name || !words) return;
  // Measure with the description shown; no paint happens between the two writes.
  body.classList.remove(WORDS_TIGHT_CLASS);
  // A description another rule already hides has nothing to spill.
  if (words.offsetHeight === 0) return;
  const tileTop = layoutTop(body);
  const links = body.closest("li")?.querySelector<HTMLElement>(".chips");
  body.classList.toggle(
    WORDS_TIGHT_CLASS,
    wordsSpill({
      tileTop,
      tileBottom: tileTop + body.offsetHeight,
      nameTop: layoutTop(name),
      wordsBottom: layoutTop(words) + words.offsetHeight,
      linksTop: links && links.offsetHeight > 0 ? layoutTop(links) : null,
    })
  );
}

/**
 * Re-measures when the tile or its words change size (a web font arriving
 * reflows the words inside a tile that keeps its size), when fonts finish
 * loading, and when the words themselves change. The parameter is the
 * tile's words; an empty one leaves the tile alone.
 */
export const wordsFit: Action<HTMLElement, string> = (body, words) => {
  if (!words) return;
  const check = () => measure(body);
  check();
  const observer = new ResizeObserver(check);
  observer.observe(body);
  const text = body.querySelector("p");
  if (text) observer.observe(text);
  document.fonts?.addEventListener("loadingdone", check);
  return {
    update: check,
    destroy: () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", check);
    },
  };
};
