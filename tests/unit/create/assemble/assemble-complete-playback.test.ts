import { describe, expect, it } from "vitest";
import { assembleCompletePlayback } from "#lib/features/create/shared/services/assemble-complete-playback.js";
import { playsInWorkspace } from "#lib/features/create/shared/services/workspace-playback-tabs.js";

// Complete starts the in-place player and Undo out of Complete stops it. The
// silent failure is a tab switch: coming back to a finished Assemble must not
// set the player going by itself, and leaving it is handled by the player's
// own tab check, not here.
describe("Assemble's Complete plays in place", () => {
  const view = (tab: string, phase: string) => ({ tab, phase });

  it("starts on Complete and stops when Undo leaves it", () => {
    expect(
      assembleCompletePlayback(
        view("assemble", "building"),
        view("assemble", "complete")
      )
    ).toBe("start");
    expect(
      assembleCompletePlayback(
        view("assemble", "complete"),
        view("assemble", "building")
      )
    ).toBe("stop");
    expect(
      assembleCompletePlayback(
        view("assemble", "complete"),
        view("assemble", "complete")
      )
    ).toBeNull();
  });

  it("starts again on Redo of Complete, a choice made on purpose", () => {
    // Redo restores the builder's "complete" phase exactly as the tap did.
    expect(
      assembleCompletePlayback(
        view("assemble", "building"),
        view("assemble", "complete")
      )
    ).toBe("start");
  });

  it("waits for a letter still on its way, then starts once", () => {
    // A letter landing rewrites the sequence, and the player stops on a
    // sequence it did not start from: it would open and close at once.
    const pending = { tab: "assemble", phase: "complete", lettersPending: true };
    const settled = { tab: "assemble", phase: "complete", lettersPending: false };
    expect(
      assembleCompletePlayback(view("assemble", "building"), pending)
    ).toBeNull();
    expect(assembleCompletePlayback(pending, settled)).toBe("start");
    expect(assembleCompletePlayback(settled, settled)).toBeNull();
    expect(
      assembleCompletePlayback(pending, view("assemble", "building"))
    ).toBe("stop");
  });

  it("starts nothing sideways on a phone, where the player fills the screen", () => {
    const sideways = { tab: "assemble", phase: "complete", theater: true };
    expect(
      assembleCompletePlayback(view("assemble", "building"), sideways)
    ).toBeNull();
    // Turning the phone upright afterwards does not start it either.
    expect(
      assembleCompletePlayback(sideways, view("assemble", "complete"))
    ).toBeNull();
  });

  it("starts nothing on the first look or on a tab switch", () => {
    expect(
      assembleCompletePlayback(null, view("assemble", "complete"))
    ).toBeNull();
    expect(
      assembleCompletePlayback(
        view("construct", "complete"),
        view("assemble", "complete")
      )
    ).toBeNull();
    expect(
      assembleCompletePlayback(
        view("assemble", "complete"),
        view("generate", "complete")
      )
    ).toBeNull();
  });

  it("plays Assemble's Play in place, as Construct and Generate do", () => {
    expect(playsInWorkspace("assemble")).toBe(true);
    expect(playsInWorkspace("generate")).toBe(true);
    expect(playsInWorkspace("tunnel")).toBe(false);
    expect(playsInWorkspace("fuse")).toBe(false);
  });
});
