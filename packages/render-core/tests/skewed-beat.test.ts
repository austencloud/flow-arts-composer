import { describe, expect, it } from "vitest";
import {
  beatTouchesCenter,
  beatUsesSkewedGrid,
} from "../src/calculations/skewed-beat.js";

const hand = (
  startLocation: string,
  endLocation: string,
  motionType = "pro",
  handPath?: string
) => ({ startLocation, endLocation, motionType, handPath });

describe("beatUsesSkewedGrid", () => {
  it("leaves plain diamond and plain box beats alone", () => {
    expect(beatUsesSkewedGrid(hand("n", "e"), hand("s", "w"))).toBe(false);
    expect(beatUsesSkewedGrid(hand("ne", "se"), hand("sw", "nw"))).toBe(false);
    expect(
      beatUsesSkewedGrid(hand("n", "s", "dash"), hand("e", "e", "static"))
    ).toBe(false);
  });

  it("catches a short and a long arc", () => {
    expect(beatUsesSkewedGrid(hand("n", "ne"), hand("s", "w"))).toBe(true);
    expect(beatUsesSkewedGrid(hand("n", "se"), hand("s", "w"))).toBe(true);
  });

  it("catches a beat that only stays on the skewed grid", () => {
    expect(beatUsesSkewedGrid(hand("n", "e"), hand("se", "sw"))).toBe(true);
    expect(
      beatUsesSkewedGrid(hand("n", "n", "static"), hand("se", "se", "static"))
    ).toBe(true);
  });

  it("catches both hands crossing together, which never stand in zeta or eta", () => {
    expect(beatUsesSkewedGrid(hand("n", "ne"), hand("s", "sw"))).toBe(true);
  });

  it("tells a double plus from a dash by the hand's own path", () => {
    const still = hand("e", "e", "static");
    expect(beatUsesSkewedGrid(hand("n", "s", "pro", "cw"), still)).toBe(true);
    expect(beatUsesSkewedGrid(hand("n", "s", "pro"), still)).toBe(false);
    // Some stored dashes may carry a travel direction. A dash never skews.
    expect(beatUsesSkewedGrid(hand("n", "s", "dash", "cw"), still)).toBe(false);
  });

  it("works with one hand and ignores the center", () => {
    expect(beatUsesSkewedGrid(hand("n", "e"), undefined)).toBe(false);
    expect(beatUsesSkewedGrid(undefined, hand("n", "ne"))).toBe(true);
    expect(beatUsesSkewedGrid(hand("n", "c", "dash"), hand("s", "w"))).toBe(
      false
    );
  });
});

describe("beatTouchesCenter", () => {
  it("is true when either hand starts or ends there", () => {
    expect(beatTouchesCenter(hand("n", "c"), hand("s", "w"))).toBe(true);
    expect(beatTouchesCenter(undefined, hand("c", "w"))).toBe(true);
    expect(beatTouchesCenter(hand("n", "e"), hand("s", "w"))).toBe(false);
  });
});
