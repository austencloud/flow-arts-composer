import { describe, expect, it } from "vitest";
import {
  anchorItemAt,
  clampPage,
  findAnchor,
  itemKeyOf,
  keyAnchor,
  pageForFocus,
  pageOfOffset,
  pageStarts,
  pageWindowHeight,
} from "./paged-region";

// Rows of 50px items with a 10px gap: 0-50, 60-110, 120-170, ...
const rows = (count: number, height = 50, gap = 10) =>
  Array.from({ length: count }, (_, index) => ({
    top: index * (height + gap),
    bottom: index * (height + gap) + height,
  }));

describe("paged region", () => {
  it("keeps content that fits on one page", () => {
    expect(pageStarts(rows(3), 200, 170)).toEqual([0]);
    expect(pageStarts([], 200, 0)).toEqual([0]);
  });

  it("starts the next page at the first item that does not fit whole", () => {
    // 200px box: items at 0, 60, 120 fit (120-170); 180-230 does not.
    expect(pageStarts(rows(8), 200, 470)).toEqual([0, 180, 360]);
  });

  it("never cuts an item and never skips one", () => {
    const items = rows(12, 47, 9);
    const content = items.at(-1)!.bottom;
    const starts = pageStarts(items, 215, content);
    for (const item of items) {
      const page = pageOfOffset(starts, item.top);
      const window = pageWindowHeight(starts, page, 215, content);
      expect(item.top).toBeGreaterThanOrEqual(starts[page]!);
      expect(item.bottom).toBeLessThanOrEqual(starts[page]! + window + 0.5);
    }
  });

  it("measures the effect tuning page the brief names: 503px in a 215px band", () => {
    // Zap's tuning: a header row, presets, then slider rows.
    const items = [
      { top: 0, bottom: 44 },
      { top: 56, bottom: 156 },
      { top: 168, bottom: 212 },
      { top: 224, bottom: 268 },
      { top: 280, bottom: 324 },
      { top: 336, bottom: 380 },
      { top: 392, bottom: 436 },
      { top: 448, bottom: 503 },
    ];
    const starts = pageStarts(items, 215, 503);
    expect(starts).toEqual([0, 224, 448]);
    expect(pageWindowHeight(starts, 0, 215, 503)).toBe(215);
    expect(pageWindowHeight(starts, 1, 215, 503)).toBe(215);
    expect(pageWindowHeight(starts, 2, 215, 503)).toBe(55);
  });

  it("cuts an item taller than the box at the box's height rather than stalling", () => {
    const starts = pageStarts([{ top: 0, bottom: 500 }], 200, 500);
    expect(starts).toEqual([0, 200, 400]);
  });

  it("keeps a row of tiles that share a top together", () => {
    const tiles = [0, 1, 2, 3].flatMap((row) =>
      [0, 1, 2, 3].map(() => ({ top: row * 80, bottom: row * 80 + 72 }))
    );
    expect(pageStarts(tiles, 200, 312)).toEqual([0, 160]);
  });

  it("starts a page at a piece that crosses the cut, not below it", () => {
    // A tall button at 150-260 does not fit a 200px page, so the next page
    // opens at 150. A short label at 145-170 fits the first page, but the
    // first page now ends at 150 and would cut it: the page opens at 145.
    const items = [
      { top: 0, bottom: 140 },
      { top: 145, bottom: 170 },
      { top: 150, bottom: 260 },
      { top: 270, bottom: 300 },
    ];
    const starts = pageStarts(items, 200, 300);
    expect(starts[1]).toBe(145);
    expect(pageWindowHeight(starts, 0, 200, 300)).toBe(145);
  });

  it("carries a heading over to the page of what it heads", () => {
    // Four tiles, then a NOVELTY heading, then more tiles below the cut.
    const items = [
      { top: 0, bottom: 124 },
      { top: 140, bottom: 156, keepWithNext: true },
      { top: 168, bottom: 292 },
    ];
    expect(pageStarts(items, 195, 292)).toEqual([0, 140]);
  });

  it("keeps a row that ends a hair past the box on its page", () => {
    // Two rows of 126.5 with a 6px gap fill a 259px box; layout can put the
    // second row's bottom a fraction past it.
    const items = [
      { top: 0, bottom: 126.5 },
      { top: 132.5, bottom: 259.02 },
      { top: 288, bottom: 352 },
    ];
    expect(pageStarts(items, 259, 352)).toEqual([0, 288]);
  });

  it("moves a row two pixels over to the next page", () => {
    const items = [
      { top: 0, bottom: 150 },
      { top: 152, bottom: 197 },
    ];
    expect(pageStarts(items, 195, 197)).toEqual([0, 152]);
  });

  it("finds the page holding a choice and keeps page numbers in range", () => {
    const starts = [0, 180, 360];
    expect(pageOfOffset(starts, 0)).toBe(0);
    expect(pageOfOffset(starts, 179)).toBe(0);
    expect(pageOfOffset(starts, 180)).toBe(1);
    expect(pageOfOffset(starts, 1000)).toBe(2);
    expect(clampPage(5, 3)).toBe(2);
    expect(clampPage(-1, 3)).toBe(0);
    expect(clampPage(Number.NaN, 3)).toBe(0);
    expect(clampPage(2, 0)).toBe(0);
  });

  it("turns to the page of a focused item that is off the page", () => {
    const starts = [0, 180, 360];
    // On page 1 (0-180): an item at 200-240 is on page 2.
    expect(pageForFocus(starts, 0, 180, 200, 240)).toBe(1);
    // An item already shown stays on its page.
    expect(pageForFocus(starts, 1, 180, 200, 240)).toBe(1);
    // Back to an earlier page.
    expect(pageForFocus(starts, 2, 180, 20, 60)).toBe(0);
  });

  it("keeps the item at the top of the page across a turn, not its pixel offset", () => {
    // Upright: four rows, page 2 starts at row 3 (index 2, top 120).
    const upright = rows(4);
    const anchor = anchorItemAt(upright, 120);
    expect(anchor).toBe(2);
    // Sideways the rows are taller: row 3 now starts at 2 * 90 = 180, on
    // the page that starts there, not on the page holding pixel 120.
    const sideways = rows(4, 80);
    const starts = [0, 180];
    expect(pageOfOffset(starts, sideways[anchor]!.top)).toBe(1);
    expect(pageOfOffset(starts, 120)).toBe(0);
    // Nothing to anchor on: the first item.
    expect(anchorItemAt([], 50)).toBe(0);
  });

  it("starts a page at the top of the tallest piece in a row its heading opens", () => {
    // A row: its label (a heading, 106-120) beside a 44px control (99-143)
    // that stands taller than it. The row does not fit on page 1 (0-130), and
    // the label going over with the row must not leave the control's top
    // border on page 1.
    const items = [
      { top: 0, bottom: 90 },
      { top: 106, bottom: 120, keepWithNext: true },
      { top: 99, bottom: 143 },
      { top: 150, bottom: 200 },
    ];
    expect(pageStarts(items, 130, 200)[1]).toBe(99);
    // A heading that sits alone above its row still goes over with it.
    const alone = [
      { top: 0, bottom: 90 },
      { top: 100, bottom: 114, keepWithNext: true },
      { top: 118, bottom: 162 },
    ];
    expect(pageStarts(alone, 130, 162)[1]).toBe(100);
  });

  it("keeps the place when a same-named item comes and goes in between", () => {
    // A chosen family tile and its styles row carry one name. While the
    // picker changes arrangement there are three so named for a moment:
    // the old row above the tiles, the tile, the new row below them.
    const name = "Choose Double Staff styles";
    const tile = itemKeyOf("BUTTON", "family-tile chosen", name);
    const row = itemKeyOf("BUTTON", "look-chip styles-chip", name);
    expect(tile).not.toBe(row);
    // The place is taken on the tile mid-change...
    const anchor = keyAnchor([row, tile, row], 1);
    // ...and used once the old row has gone: still the tile, not the row.
    expect(findAnchor([tile, row], anchor)).toBe(0);
    // Svelte's scoping class is not part of what a thing is.
    expect(itemKeyOf("BUTTON", "svelte-1abc look-chip", name)).toBe(row);
  });

  it("finds the remembered item by what it is, in a layout made again", () => {
    // Upright, page 2 starts at "Right Shield" (the third row of four).
    const upright = ["Reset", "Left Wall", "Right Shield", "Right Wall"];
    const anchor = keyAnchor(upright, 2);
    // Sideways the rows are made again in another order and with one more
    // item: the element and its index are gone, the identity is not.
    const sideways = ["Reset", "Hint", "Right Wall", "Left Wall", "Right Shield"];
    expect(findAnchor(sideways, anchor)).toBe(4);
    // A repeated name is told apart by which one it was.
    const repeats = ["Hidden", "Wall", "Hidden", "Wall"];
    const second = keyAnchor(repeats, 2);
    expect(findAnchor(["Wall", "Hidden", "Hidden"], second)).toBe(2);
    // Gone from the content: nothing found.
    expect(findAnchor(["Reset"], anchor)).toBe(-1);
    expect(findAnchor(upright, "")).toBe(-1);
    // An item with no name is skipped for the next named one.
    expect(findAnchor(upright, keyAnchor(["", "", "Right Wall"], 0))).toBe(3);
  });

  it("keeps a label and its slider, and a drawing, whole", () => {
    // The page measures a label with its slider as one item (30-98) beside
    // the two pieces; a drawing is one item the same way.
    const starts = pageStarts(
      [
        { top: 0, bottom: 26 },
        { top: 30, bottom: 50 },
        { top: 54, bottom: 98 },
        { top: 30, bottom: 98 },
      ],
      70,
      98
    );
    // The pair crosses the cut at 70: the page starts at the label, not the
    // slider.
    expect(starts).toEqual([0, 30]);
  });

  it("makes no page of empty room below the last item", () => {
    // One page of tiles (0-200) and an empty block's gap after it.
    expect(pageStarts([{ top: 0, bottom: 200 }], 200, 212)).toEqual([0]);
  });
});
