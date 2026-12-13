import { describe, expect, it, vi } from "vitest";
import { createAssembleState } from "#lib/features/assemble-lab/state/assemble-state.svelte.js";
import {
  firstTapLineKey,
  targetsGlow,
} from "#lib/features/assemble-lab/services/builder-phase-presentation.js";
import { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";

// The grid's dots glow only while the active hand has not moved yet, and the
// empty-area line names that hand. A wrong rule here is invisible in tests of
// the state alone: the glow would just never show, or never stop.
describe("Assemble first-tap guidance", () => {
  it("glows until each hand has made its first move", async () => {
    const state = createAssembleState();
    expect(targetsGlow(state.phase)).toBe(true);

    state.handlePointClick(GridLocation.NORTH);
    expect(state.phase).toBe("placing");
    expect(targetsGlow(state.phase)).toBe(true);

    state.handlePointClick(GridLocation.EAST);
    await vi.waitFor(() => expect(state.phase).toBe("building"));
    expect(targetsGlow(state.phase)).toBe(false);

    // The other hand has not moved yet, so its dots glow again.
    state.switchToHand(HandSide.RIGHT);
    expect(targetsGlow(state.phase)).toBe(true);
    state.handlePointClick(GridLocation.SOUTH);
    expect(targetsGlow(state.phase)).toBe(true);
    state.handlePointClick(GridLocation.WEST);
    await vi.waitFor(() => expect(state.phase).toBe("building"));
    expect(targetsGlow(state.phase)).toBe(false);

    // Back on the left hand, which has moved: still quiet.
    state.switchToHand(HandSide.LEFT);
    expect(targetsGlow(state.phase)).toBe(false);
  });

  it("names the hand whose dots glow", () => {
    expect(firstTapLineKey(HandSide.LEFT)).toBe(
      "create_ui_assemble_tap_left_start"
    );
    expect(firstTapLineKey(HandSide.RIGHT)).toBe(
      "create_ui_assemble_tap_right_start"
    );
    expect(firstTapLineKey(undefined)).toBe(
      "create_ui_assemble_tap_left_start"
    );
  });
});
