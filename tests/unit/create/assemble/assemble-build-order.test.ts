import { describe, expect, it, vi } from "vitest";
import { createAssembleState } from "#lib/features/assemble-lab/state/assemble-state.svelte.js";
import { DEFAULT_ASSEMBLE_BUILD_ORDER } from "#lib/features/assemble-lab/state/assemble-state-types.js";
import { dispatchAssembleKeyboardAction } from "#lib/features/assemble-lab/services/assemble-keyboard-dispatcher.js";
import {
  firstTapLineKey,
  inactiveHandPose,
  showsSetupChips,
  targetsGlow,
} from "#lib/features/assemble-lab/services/builder-phase-presentation.js";
import { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  HandSide,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";

type Builder = ReturnType<typeof createAssembleState>;

const { NORTH, EAST, SOUTH, WEST } = GridLocation;
const { LEFT, RIGHT } = HandSide;

/** One tap, waited out until its hop (if any) has landed. */
async function tap(state: Builder, location: GridLocation): Promise<void> {
  const before = state.leftSteps.length + state.rightSteps.length;
  const placesStart = state.currentPosition === null;
  state.handlePointClick(location);
  if (!placesStart) {
    await vi.waitFor(() => {
      expect(state.phase).not.toBe("animating");
      expect(state.leftSteps.length + state.rightSteps.length).toBe(
        before + 1
      );
    });
  }
}

function beatByBeat(): Builder {
  const state = createAssembleState();
  state.setBuildOrder("beat-by-beat");
  return state;
}

function view(state: Builder) {
  return {
    activeHand: state.activeHand,
    phase: state.phase,
    starts: Object.keys(state.startPoses).sort(),
    left: state.leftSteps.length,
    right: state.rightSteps.length,
  };
}

describe("Assemble build order", () => {
  it("moves the first-tap glow and line to each hand as beat by beat hands it over", async () => {
    const state = beatByBeat();
    const prompt = () => ({
      glow: targetsGlow(state.phase),
      line: firstTapLineKey(state.activeHand),
    });

    expect(prompt()).toEqual({
      glow: true,
      line: "create_ui_assemble_tap_left_start",
    });

    await tap(state, NORTH);
    expect(prompt()).toEqual({
      glow: true,
      line: "create_ui_assemble_tap_right_start",
    });

    await tap(state, SOUTH);
    await tap(state, EAST);
    // The right hand still picks its first move, so its dots still glow.
    expect(prompt().glow).toBe(true);

    await tap(state, WEST);
    expect(prompt().glow).toBe(false);
  });

  it("hands every start and every motion to the other hand, beat by beat", async () => {
    const state = beatByBeat();

    await tap(state, NORTH);
    expect(view(state)).toEqual({
      activeHand: RIGHT,
      phase: "idle",
      starts: [LEFT],
      left: 0,
      right: 0,
    });

    await tap(state, SOUTH);
    expect(view(state)).toEqual({
      activeHand: LEFT,
      phase: "placing",
      starts: [LEFT, RIGHT].sort(),
      left: 0,
      right: 0,
    });
    expect(state.currentPosition).toBe(NORTH);

    await tap(state, EAST);
    expect(view(state)).toMatchObject({ activeHand: RIGHT, left: 1, right: 0 });
    expect(state.currentPosition).toBe(SOUTH);
    expect(state.canFinishHand).toBe(false);

    await tap(state, WEST);
    expect(view(state)).toMatchObject({
      activeHand: LEFT,
      phase: "building",
      left: 1,
      right: 1,
    });
    // The left hand's cursor is back where its own step ended.
    expect(state.currentPosition).toBe(EAST);
    expect(state.leftSteps[0]).toMatchObject({
      startLocation: NORTH,
      endLocation: EAST,
    });
    expect(state.rightSteps[0]).toMatchObject({
      startLocation: SOUTH,
      endLocation: WEST,
    });
  });

  it("lights Complete after every whole beat and not between", async () => {
    const state = beatByBeat();
    for (const location of [NORTH, SOUTH, EAST, WEST]) {
      await tap(state, location);
    }
    expect(state.canFinishHand).toBe(true);

    await tap(state, SOUTH);
    expect(state.canFinishHand).toBe(false);

    await tap(state, NORTH);
    expect(state.canFinishHand).toBe(true);
    state.finishHand();
    expect(state.phase).toBe("complete");
  });

  it("steps Undo back one tap at a time across each switch, and Redo forward", async () => {
    const state = beatByBeat();
    const views = [view(state)];
    const labels: (string | undefined)[] = [];
    for (const location of [NORTH, SOUTH, EAST, WEST]) {
      await tap(state, location);
      views.push(view(state));
      labels.push(state.undoLabel);
    }
    expect(labels).toEqual([
      "Place Left start",
      "Place Right start",
      "Add Left step 1",
      "Add Right step 1",
    ]);

    for (let i = views.length - 2; i >= 0; i--) {
      expect(state.undoStep()).toBe(true);
      expect(view(state)).toEqual(views[i]);
    }
    expect(state.canUndo).toBe(false);

    for (let i = 1; i < views.length; i++) {
      expect(state.redoStep()).toBe(true);
      expect(view(state)).toEqual(views[i]);
    }
  });

  it("keeps building beat by beat after an Undo across a switch", async () => {
    const state = beatByBeat();
    for (const location of [NORTH, SOUTH, EAST]) {
      await tap(state, location);
    }
    expect(state.activeHand).toBe(RIGHT);

    state.undoStep();
    expect(state.activeHand).toBe(LEFT);
    expect(state.leftSteps).toHaveLength(0);

    await tap(state, WEST);
    expect(state.leftSteps[0]?.endLocation).toBe(WEST);
    expect(state.activeHand).toBe(RIGHT);
  });

  it("builds the same from the numpad as from taps", async () => {
    const tapped = beatByBeat();
    const keyed = beatByBeat();
    const route = [NORTH, SOUTH, EAST, WEST, SOUTH];

    for (const location of route) await tap(tapped, location);
    for (const location of route) {
      const placesStart = keyed.currentPosition === null;
      const count = keyed.leftSteps.length + keyed.rightSteps.length;
      dispatchAssembleKeyboardAction(keyed, { type: "position", location });
      if (!placesStart) {
        await vi.waitFor(() =>
          expect(keyed.leftSteps.length + keyed.rightSteps.length).toBe(
            count + 1
          )
        );
      }
    }

    expect(view(keyed)).toEqual(view(tapped));
    expect(keyed.leftSteps).toEqual(tapped.leftSteps);
    expect(keyed.rightSteps).toEqual(tapped.rightSteps);

    dispatchAssembleKeyboardAction(keyed, { type: "undo" });
    tapped.undoStep();
    expect(view(keyed)).toEqual(view(tapped));
  });

  it("keeps a hand's orientation locked once it has moved, across the switches", async () => {
    const state = beatByBeat();
    await tap(state, NORTH);
    await tap(state, SOUTH);

    // The left start can still turn: the left hand has not moved.
    state.setOrientation(Orientation.OUT);
    expect(state.startPoses[LEFT]?.orientation).toBe(Orientation.OUT);

    await tap(state, EAST);
    // The right hand is up and has not moved, so only its start turns.
    state.setOrientation(Orientation.CLOCK);
    expect(state.startPoses[RIGHT]?.orientation).toBe(Orientation.CLOCK);
    expect(state.startPoses[LEFT]?.orientation).toBe(Orientation.OUT);
    const leftAfterMove = JSON.parse(JSON.stringify(state.leftSteps));

    await tap(state, WEST);
    // Back on the left hand, which has moved: turning it does nothing.
    expect(state.activeHand).toBe(LEFT);
    const orientation = state.currentOrientation;
    state.setOrientation(Orientation.COUNTER);
    state.setOrientation(Orientation.IN);
    expect(state.currentOrientation).toBe(orientation);
    expect(state.leftSteps).toEqual(leftAfterMove);
    expect(state.startPoses[LEFT]?.orientation).toBe(Orientation.OUT);
    expect(state.rightSteps[0]?.startOrientation).toBe(Orientation.CLOCK);
  });

  it("builds one hand first exactly as before, and a new builder starts that way", async () => {
    const state = createAssembleState();
    expect(state.buildOrder).toBe("one-hand-first");

    for (const location of [NORTH, EAST, SOUTH]) {
      await tap(state, location);
    }
    expect(view(state)).toEqual({
      activeHand: LEFT,
      phase: "building",
      starts: [LEFT],
      left: 2,
      right: 0,
    });
  });

  it("changes order without moving the hand or adding an Undo step", async () => {
    const state = createAssembleState();
    await tap(state, NORTH);
    const label = state.undoLabel;

    state.setBuildOrder("beat-by-beat");
    expect(state.activeHand).toBe(LEFT);
    expect(state.undoLabel).toBe(label);

    // Undo leaves the chosen order alone.
    state.undoStep();
    expect(state.buildOrder).toBe("beat-by-beat");
  });

  it("starts the Assemble tab beat by beat when nothing is saved", () => {
    expect(DEFAULT_ASSEMBLE_BUILD_ORDER).toBe("beat-by-beat");
  });
});

describe("Assemble setup chips", () => {
  it("stay hidden after the first beat-by-beat tap, though that hand is idle", async () => {
    const state = beatByBeat();
    expect(showsSetupChips(state)).toBe(true);

    await tap(state, NORTH);
    expect(state.phase).toBe("idle");
    expect(showsSetupChips(state)).toBe(false);

    state.undoStep();
    expect(showsSetupChips(state)).toBe(true);
  });
});

describe("The hand that is not active", () => {
  const step = (from: GridLocation, to: GridLocation) => ({
    startLocation: from,
    endLocation: to,
    rotationDirection: RotationDirection.CLOCKWISE,
    turnCount: 0,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.OUT,
  });
  const start = { location: SOUTH, orientation: Orientation.IN };
  const steps = [step(SOUTH, WEST), step(WEST, NORTH)];

  it("is drawn one hand first only while it has a step at the active beat", () => {
    const order = "one-hand-first";
    expect(inactiveHandPose([], start, 0, order)).toBeNull();
    expect(inactiveHandPose(steps, start, 0, order)).toEqual({
      position: SOUTH,
      orientation: Orientation.IN,
    });
    expect(inactiveHandPose(steps, start, 2, order)?.position).toBe(NORTH);
    expect(inactiveHandPose(steps, start, 3, order)).toBeNull();
  });

  it("waits where it is beat by beat, from its start on", () => {
    const order = "beat-by-beat";
    expect(inactiveHandPose([], undefined, 0, order)).toBeNull();
    expect(inactiveHandPose([], start, 1, order)).toEqual({
      position: SOUTH,
      orientation: Orientation.IN,
    });
    expect(inactiveHandPose(steps, start, 1, order)?.position).toBe(WEST);
    expect(inactiveHandPose(steps, start, 3, order)).toEqual({
      position: NORTH,
      orientation: Orientation.OUT,
    });
  });
});
