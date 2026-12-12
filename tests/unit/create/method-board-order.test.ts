/** Which method takes the top card on Create's first screen, and the order under it. */
import { describe, expect, it } from "vitest";
import { orderMethodBoard } from "#lib/features/create/shared/domain/method-board-order.js";

const board = (ids: string[], lastUsed: string | null) =>
  orderMethodBoard(
    ids.map((id) => ({ id })),
    lastUsed
  ).map((method) => method.id);

// The order the app's tab list has them in.
const ALL = [
  "assemble",
  "construct",
  "generate",
  "shape-engine",
  "fuse",
  "tunnel",
  "loop",
];

describe("Create board order", () => {
  it("puts Assemble on top for a visitor who has not used a method", () => {
    expect(board(ALL, null)).toEqual([
      "assemble",
      "construct",
      "generate",
      "shape-engine",
      "fuse",
      "tunnel",
      "loop",
    ]);
  });

  it("keeps the old board for someone who used Construct last", () => {
    expect(board(ALL, "construct")).toEqual([
      "construct",
      "generate",
      "shape-engine",
      "fuse",
      "tunnel",
      "assemble",
      "loop",
    ]);
  });

  it("moves any other last-used method to the top and leaves the rest in order", () => {
    expect(board(ALL, "tunnel")).toEqual([
      "tunnel",
      "construct",
      "generate",
      "shape-engine",
      "fuse",
      "assemble",
      "loop",
    ]);
  });

  it("falls back to Assemble when the last-used method is not on the board", () => {
    const released = ALL.filter((id) => id !== "loop");
    expect(board(released, "loop")[0]).toBe("assemble");
    expect(board(["generate", "construct"], "loop")).toEqual([
      "construct",
      "generate",
    ]);
  });
});
