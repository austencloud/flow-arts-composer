/**
 * Page arithmetic for a box of controls that must never scroll.
 *
 * Content taller than its box is cut into pages at the top of a whole item (a
 * button, a tile, a slider row), never through one. Offsets are in px from the
 * content's top edge. The component that draws the pages measures the items;
 * everything here is plain numbers so the cuts can be tested.
 */

/** One piece of content that must stay whole on a page. */
export interface PageItem {
  top: number;
  bottom: number;
  /**
   * A heading or a caption: it belongs with what follows it, so it never
   * ends a page on its own.
   */
  keepWithNext?: boolean;
}

/**
 * Layout lands on fractions of a pixel, so two rows of 126.5 with a 6px gap
 * can read as ending at 259.02 in a 259px box they fit. A piece this little
 * over still counts as fitting; anything more goes to the next page.
 */
const FIT_SLACK = 0.75;

/** A heading this close above a cut goes over to the next page with it. */
const KEEP_WITH_NEXT_GAP = 32;

/**
 * Where each page starts. The first page starts at 0. Each next page starts at
 * the top of the first item that does not fit whole on the page before it, so
 * nothing is cut and nothing is skipped. An item taller than the box is the one
 * thing that cannot stay whole: its page is cut at the box's height.
 */
export function pageStarts(
  items: readonly PageItem[],
  viewport: number,
  contentHeight: number
): number[] {
  const starts = [0];
  if (!(viewport > 0) || !(contentHeight > viewport)) return starts;
  const sorted = items
    .filter(
      (item) =>
        Number.isFinite(item.top) &&
        Number.isFinite(item.bottom) &&
        item.bottom > item.top
    )
    .slice()
    .sort((a, b) => a.top - b.top);
  let start = 0;
  // The loop always advances by at least one px, so it ends; the cap is a
  // guard against a measurement gone wrong, not a limit anyone reaches.
  for (let guard = 0; guard < 1000; guard++) {
    const limit = start + viewport;
    if (contentHeight <= limit + FIT_SLACK) break;
    let next = Infinity;
    for (const item of sorted) {
      if (item.top <= start + 0.5) continue;
      if (item.bottom > limit + FIT_SLACK) {
        next = Math.min(next, item.top);
      }
    }
    // A piece that starts a little above that cut and runs across it (a tile
    // in a row whose neighbour sits lower) starts the page instead, so the
    // page never opens on the bottom of something.
    for (let moved = true; moved && Number.isFinite(next); ) {
      moved = false;
      for (const item of sorted) {
        if (
          item.top > start + 0.5 &&
          item.top < next - 0.5 &&
          item.bottom > next + 0.5
        ) {
          next = item.top;
          moved = true;
        }
      }
    }
    // A heading left at the foot of the page goes over with what it heads.
    for (let moved = true; moved && Number.isFinite(next); ) {
      moved = false;
      for (const item of sorted) {
        if (
          item.keepWithNext &&
          item.top > start + 0.5 &&
          item.top < next - 0.5 &&
          item.bottom <= next + 0.5 &&
          next - item.bottom <= KEEP_WITH_NEXT_GAP
        ) {
          next = item.top;
          moved = true;
        }
      }
    }
    // Every item fits: what is left below is padding or a gap, not a page.
    if (
      !Number.isFinite(next) &&
      !sorted.some((item) => item.bottom > limit + FIT_SLACK)
    ) {
      break;
    }
    if (!Number.isFinite(next) || next <= start + 0.5) next = limit;
    // Down, not to the nearest: a page that ends a fraction into the next
    // item's border shows it as a hairline.
    starts.push(Math.floor(next));
    start = next;
  }
  return starts;
}

/** The page holding the content offset `y`. */
export function pageOfOffset(starts: readonly number[], y: number): number {
  let page = 0;
  for (let index = 0; index < starts.length; index++) {
    if ((starts[index] ?? 0) <= y + 0.5) page = index;
  }
  return page;
}

/**
 * How tall page `page` shows: up to the next page's start, so the top of an
 * item that begins the next page is never half drawn at the bottom of this
 * one. The last page shows the rest, up to the box's height.
 */
export function pageWindowHeight(
  starts: readonly number[],
  page: number,
  viewport: number,
  contentHeight: number
): number {
  const start = starts[page] ?? 0;
  const next = starts[page + 1];
  const end = next ?? contentHeight;
  return Math.max(0, Math.min(viewport, end - start));
}

/**
 * The page to show when keyboard focus lands on an item at top..bottom: the
 * page it is on, unless the current page already shows it whole.
 */
export function pageForFocus(
  starts: readonly number[],
  page: number,
  viewport: number,
  top: number,
  bottom: number
): number {
  const start = starts[page] ?? 0;
  const end = starts[page + 1] ?? start + viewport;
  if (top >= start - 0.5 && bottom <= Math.min(end, start + viewport) + 0.75) {
    return page;
  }
  return pageOfOffset(starts, top);
}

/**
 * Which item stands at the top of a page starting at `start`: the first one
 * that starts there or below. A page is remembered by this item, so a turn
 * that lays the content out again lands on the page holding the same thing.
 */
export function anchorItemAt(
  items: readonly Pick<PageItem, "top">[],
  start: number
): number {
  const index = items.findIndex((item) => item.top >= start - 0.5);
  return index < 0 ? 0 : index;
}

/** Keep a page index inside the pages there are. */
export function clampPage(page: number, count: number): number {
  if (!(count > 0)) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(page) || 0));
}

/**
 * What the item at `index` is, as a string that outlives its element: its
 * name and which of the items so named it was. A turn of the window can make
 * every row again in another order, so neither the element nor its index
 * survives; this does. An item with no name gives way to the next named one.
 */
export function keyAnchor(keys: readonly string[], index: number): string {
  for (let at = Math.max(0, index); at < keys.length; at++) {
    const key = keys[at];
    if (!key) continue;
    let nth = 0;
    for (let before = 0; before < at; before++) if (keys[before] === key) nth++;
    return `${nth}␟${key}`;
  }
  return "";
}

/** Where the item `keyAnchor` named stands now, or -1 when it is gone. */
export function findAnchor(keys: readonly string[], anchor: string): number {
  const split = anchor.indexOf("␟");
  if (split < 0) return -1;
  const nth = Number(anchor.slice(0, split)) || 0;
  const key = anchor.slice(split + 1);
  let found = -1;
  let seen = 0;
  for (let at = 0; at < keys.length; at++) {
    if (keys[at] !== key) continue;
    found = at;
    if (seen++ === nth) return at;
  }
  return found;
}

/**
 * What an item is, for `keyAnchor`: its name and the kind of thing it is
 * (its tag and first own class). A chosen tile and the row that opens its
 * styles can share a name; they are still two different things, so the
 * place stays on the one it was taken on however many so-named things
 * come and go meanwhile. Svelte's scoping class says nothing about it.
 */
export function itemKeyOf(tag: string, className: string, name: string): string {
  const kind = className.split(/\s+/).find((c) => c && !c.startsWith("svelte-")) ?? "";
  const named = name.replace(/\s+/g, " ").trim().slice(0, 60);
  return named ? `${tag.toLowerCase()}.${kind}|${named}` : "";
}
