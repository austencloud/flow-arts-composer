import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requestShapeMatrixTransition } = vi.hoisted(() => ({
  requestShapeMatrixTransition: vi.fn(),
}));

vi.mock("@tka/shape-engine/debug/shape-matrix-transition-recorder.js", () => ({
  requestShapeMatrixTransition,
}));

import { buildFlowerAxis } from "@tka/shape-domain";
import {
  createShapeEngineMadeTracker,
  SHAPE_ENGINE_MADE_SETTLE_MS,
  SHAPE_STILL_BUILDING,
  type ShapeEngineNow,
  type ShapeEngineMade,
  type ShapeEngineMadeSurface,
  type ShapeEngineShown,
} from "@tka/shape-engine/app/services/shape-engine-made.js";
import { createShapeMatrixAppState } from "@tka/shape-engine/app/state/shape-matrix-app-state.svelte.js";
import type { ModeRealization } from "@tka/shape-engine/services/build-mode-realizations.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";

const SETTLE = SHAPE_ENGINE_MADE_SETTLE_MS;

function ratios(key: string): ShapeEngineShown {
  return {
    key,
    made: {
      mode: "ratios",
      leftRatio: key,
      rightRatio: "1:1",
      relationship: "SS",
    },
  };
}

function fakeRealization(id: string, steps = 4): ModeRealization {
  return {
    mode: "SS",
    propMode: null,
    word: `W${id}`,
    seq: { id, steps: Array.from({ length: steps }, () => ({})) },
  } as unknown as ModeRealization;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("what a visitor made, once per settled choice", () => {
  function tracker(
    initial: Partial<Record<ShapeEngineMadeSurface, ShapeEngineNow>> = {}
  ) {
    const shown: Record<ShapeEngineMadeSurface, ShapeEngineNow> = {
      levels: null,
      ratios: null,
      ...initial,
    };
    const send = vi.fn<(made: ShapeEngineMade) => void>();
    const made = createShapeEngineMadeTracker(send, (on) => shown[on]);
    return { shown, send, made };
  }

  it("counts a choice once it has stood for a second", () => {
    const { shown, send, made } = tracker({ ratios: ratios("a") });
    made.chose("ratios");
    shown.ratios = ratios("b");

    vi.advanceTimersByTime(SETTLE - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(ratios("b").made);
  });

  it("counts a run of quick choices once, as the last of them", () => {
    const { shown, send, made } = tracker({ ratios: ratios("a") });
    for (const key of ["b", "c", "d"]) {
      made.chose("ratios");
      shown.ratios = ratios(key);
      vi.advanceTimersByTime(SETTLE / 2);
    }
    vi.advanceTimersByTime(SETTLE);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(ratios("d").made);
  });

  it("counts nothing the visitor did not choose", () => {
    const { shown, send, made } = tracker();
    // A restore, or the Both / Left / Right switch: the shape changes alone.
    shown.ratios = ratios("restored");
    shown.levels = ratios("restored too");
    made.changed();
    vi.advanceTimersByTime(SETTLE * 5);

    expect(send).not.toHaveBeenCalled();
  });

  it("counts nothing when a choice leaves the shape as it was", () => {
    const { send, made } = tracker({ ratios: ratios("a") });
    made.chose("ratios");
    vi.advanceTimersByTime(SETTLE * 2);

    expect(send).not.toHaveBeenCalled();
  });

  it("waits for Levels to build the pick's sequence, then counts it", () => {
    const { shown, send, made } = tracker({ levels: ratios("before") });
    made.chose("levels");
    shown.levels = SHAPE_STILL_BUILDING;
    vi.advanceTimersByTime(SETTLE * 3);
    expect(send).not.toHaveBeenCalled();

    shown.levels = ratios("built");
    made.changed();
    vi.advanceTimersByTime(SETTLE);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(ratios("built").made);
  });
});

describe("the Shape Engine's own choices", () => {
  function createState() {
    const onMade = vi.fn<(made: ShapeEngineMade) => void>();
    const axis = buildFlowerAxis();
    const state = createShapeMatrixAppState(
      {
        loadMatrix: vi.fn(
          async (props: { left: PropType; right: PropType }) => ({
            axis,
            left: new Map(),
            right: new Map(),
            props,
            tips: { left: { dx: 100, dy: 0 }, right: { dx: 100, dy: 0 } },
            reach: { left: 100, right: 100 },
            clubTipDx: 100,
          })
        ),
        syncState: vi.fn(),
        onMade,
      },
      {
        surface: "matrix",
        theoryLeftRatio: { propRotations: 1, handCycles: 3 },
        theoryRightRatio: { propRotations: 1, handCycles: 2 },
        theoryMode: "SS",
        theoryPair: null,
        level: 2,
        leftTurn: 0,
        rightTurn: 0,
        activeAxis: "both",
        labelMode: "turns",
        leftPropType: PropType.STAFF,
        rightPropType: PropType.STAFF,
        pair: null,
        mode: null,
        propMode: null,
      },
      false
    );
    return { state, onMade, axis };
  }

  it("never counts what opening or a restore shows", () => {
    const { state, onMade, axis } = createState();
    const [left, right] = axis;
    if (!left || !right) throw new Error("Shape Matrix axis is empty");

    state.restoreState({
      surface: "theory",
      theoryLeftRatio: { propRotations: 1, handCycles: 3 },
      theoryRightRatio: { propRotations: 1, handCycles: 2 },
      theoryMode: "QO",
      theoryPair: null,
      level: 3,
      leftTurn: 0.5,
      rightTurn: 0.5,
      activeAxis: "both",
      labelMode: "turns",
      leftPropType: PropType.STAFF,
      rightPropType: PropType.STAFF,
      pair: { left, right },
      mode: "QS",
      propMode: null,
    });
    // The drill builds the restored pick and matches its prop relationship.
    state.showRealization(fakeRealization("restored"));
    state.setPropMode("SO", "settle");
    state.showRealization(fakeRealization("restored-settled"));
    vi.advanceTimersByTime(SETTLE * 5);

    expect(onMade).not.toHaveBeenCalled();
  });

  it("drops a Levels choice that leaves no cell picked, so a later restore is not counted", () => {
    const { state, onMade, axis } = createState();
    const [left, right] = axis;
    if (!left || !right) throw new Error("Shape Matrix axis is empty");

    state.setLevel(3);
    vi.advanceTimersByTime(SETTLE);
    // Going back a page restores a pick the visitor did not make just now.
    state.restoreState({
      surface: "matrix",
      theoryLeftRatio: { propRotations: 1, handCycles: 3 },
      theoryRightRatio: { propRotations: 1, handCycles: 2 },
      theoryMode: "SS",
      theoryPair: null,
      level: 3,
      leftTurn: 0.5,
      rightTurn: 0.5,
      activeAxis: "both",
      labelMode: "turns",
      leftPropType: PropType.STAFF,
      rightPropType: PropType.STAFF,
      pair: { left, right },
      mode: "QS",
      propMode: null,
    });
    state.showRealization(fakeRealization("restored"));
    vi.advanceTimersByTime(SETTLE * 5);

    expect(onMade).not.toHaveBeenCalled();
  });

  it("counts a Ratios pick with its two ratios and relationship, and no sequence", () => {
    const { state, onMade } = createState();
    state.setSurface("theory");
    const [row] = state.theoryRowAxis;
    const [column] = state.theoryColAxis;
    if (!row || !column) throw new Error("Theory axis is empty");

    state.selectTheoryPair({ left: row, right: column });
    vi.advanceTimersByTime(SETTLE);

    expect(onMade).toHaveBeenCalledTimes(1);
    expect(onMade).toHaveBeenCalledWith({
      mode: "ratios",
      leftRatio: "3:1",
      rightRatio: "2:1",
      relationship: "SS",
    });
  });

  it("counts a Levels pick once the drill has built it, and not the drill's own settling", () => {
    const { state, onMade, axis } = createState();
    const [left, right] = axis;
    if (!left || !right) throw new Error("Shape Matrix axis is empty");

    state.selectPair({ left, right });
    state.showRealization(null);
    state.showRealization(fakeRealization("picked", 8));
    vi.advanceTimersByTime(SETTLE);

    expect(onMade).toHaveBeenCalledTimes(1);
    expect(onMade).toHaveBeenCalledWith({
      mode: "levels",
      level: 2,
      relationship: "SS",
      word: "Wpicked",
      sequenceId: "picked",
      sequenceLength: 8,
    });

    // The drill matching the prop relationship to what it built is not a choice.
    state.setPropMode("SO", "settle");
    state.showRealization(fakeRealization("settled"));
    // Nor is the stage's Both / Left / Right switch.
    state.showHands("left");
    vi.advanceTimersByTime(SETTLE * 5);
    expect(onMade).toHaveBeenCalledTimes(1);
  });
});
