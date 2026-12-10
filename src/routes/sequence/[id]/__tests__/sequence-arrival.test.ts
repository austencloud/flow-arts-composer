import { describe, expect, it } from "vitest";
import {
  LOOKUP_GIVE_UP_MS,
  MIN_LOOKUP_MS,
  MISSING_GIVE_UP_MS,
  lookupGiveUpDelay,
} from "../sequence-arrival";

// A dead shared link sat on "Loading sequence" for 18 to 28 s on a phone
// (2026-12-05). The give-up time is counted from the start of the page.
describe("lookupGiveUpDelay", () => {
  it("gives a code the server found nothing for a few seconds from page start", () => {
    expect(lookupGiveUpDelay(true, 500)).toBe(MISSING_GIVE_UP_MS - 500);
  });

  it("still lets the browser's own stores try when the viewer arrives late", () => {
    expect(lookupGiveUpDelay(true, 4_000)).toBe(MIN_LOOKUP_MS);
  });

  it("allows a longer lookup when the server could not say", () => {
    expect(lookupGiveUpDelay(false, 5_000)).toBe(LOOKUP_GIVE_UP_MS - 5_000);
  });
});
