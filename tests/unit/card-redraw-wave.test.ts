import { describe, expect, it } from "vitest";
import {
  CARD_REDRAW_WAVE,
  cardRedrawBand,
  cardRedrawDelay,
} from "#lib/shared/sequence-viewer/services/card-redraw-wave.js";

// The wave is only a wave if every cell keys its exit off the card's one
// start time. A cell that measured from its own prepare time would leave the
// front ragged by however long its drawing took, which no test of a single
// cell could see.
describe("card redraw wave timing", () => {
  it("counts bands out from the card's top-left cell", () => {
    expect(cardRedrawBand(1, 1)).toBe(0);
    expect(cardRedrawBand(1, 3)).toBe(2);
    expect(cardRedrawBand(3, 2)).toBe(3);
  });

  it("takes prepare time off the wait so the front stays straight", () => {
    const wave = { startedAt: 1000, band: 3 };
    const due = 1000 + 3 * CARD_REDRAW_WAVE.bandMs;
    expect(cardRedrawDelay(wave, 1000)).toBe(due - 1000);
    expect(cardRedrawDelay(wave, 1040)).toBe(due - 1040);
  });

  it("sends a late cell at once and an unstamped cell without waiting", () => {
    expect(cardRedrawDelay({ startedAt: 1000, band: 1 }, 5000)).toBe(0);
    expect(cardRedrawDelay(undefined, 5000)).toBe(0);
  });
});
