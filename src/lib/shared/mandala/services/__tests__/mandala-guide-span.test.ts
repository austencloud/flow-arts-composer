import { describe, expect, it } from "vitest";
import { spanDash } from "../mandala-guide-painter";

// The redraw draws a stretch of each path with one dash: canvas shows
// [offset, offset + dash[0]) of every period, so a wrong offset sign or gap
// shows the wrong end of the line or a second copy of it.
describe("spanDash", () => {
  it("paints the whole path solid", () => {
    expect(spanDash(100, 0, 1)).toEqual({ dash: [], offset: 0 });
    expect(spanDash(100, -0.5, 2)).toEqual({ dash: [], offset: 0 });
  });

  it("draws in from the start of the path", () => {
    expect(spanDash(100, 0, 0.25)).toEqual({ dash: [25, 100], offset: -0 });
  });

  it("unwinds from the start, keeping the far end", () => {
    const dash = spanDash(200, 0.75, 1)!;
    expect(dash.dash).toEqual([50, 200]);
    // The visible dash starts 150 along: lineDashOffset moves the pattern
    // forward by -offset.
    expect(-dash.offset).toBe(150);
    // The gap covers the rest of the path, so nothing repeats before the end.
    expect(dash.dash[0]! + dash.dash[1]!).toBeGreaterThanOrEqual(200);
  });

  it("draws nothing for an empty span", () => {
    expect(spanDash(100, 1, 1)).toBeNull();
    expect(spanDash(100, 0, 0)).toBeNull();
    expect(spanDash(100, 0.6, 0.4)).toBeNull();
  });
});
