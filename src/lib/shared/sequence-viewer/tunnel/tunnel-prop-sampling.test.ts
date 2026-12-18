import { describe, expect, it } from "vitest";
import { AnimationStateManager } from "#lib/shared/animation-engine/services/animation-state-manager.js";
import { SequenceAnimationOrchestrator } from "#lib/shared/animation-engine/services/sequence-animation-orchestrator.js";
import { AnimationVisibilityStateManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  sampleTunnelProps,
  sampleTunnelPropsUnder,
  tunnelStepIndexAt,
} from "./tunnel-prop-sampling";

describe("tunnelStepIndexAt", () => {
  it("wraps the shared playhead through a performer's own sequence", () => {
    expect(tunnelStepIndexAt(8, 1)).toBe(0);
    expect(tunnelStepIndexAt(8, 8.99)).toBe(7);
    expect(tunnelStepIndexAt(8, 9)).toBe(0);
  });

  it("uses the same speed and stagger phase as the animated layer", () => {
    expect(tunnelStepIndexAt(10, 5, 0, 0.5)).toBe(2);
    expect(tunnelStepIndexAt(10, 5, 3, 0.5)).toBe(5);
    expect(tunnelStepIndexAt(10, 1, -1, 1)).toBe(9);
  });

  it("does not invent a highlighted step for an empty sequence", () => {
    expect(tunnelStepIndexAt(0, 4)).toBeNull();
  });
});

function motion(
  motionType: MotionType,
  startLocation: GridLocation,
  endLocation: GridLocation
) {
  return createMotionData({
    motionType,
    rotationDirection: RotationDirection.CLOCKWISE,
    startLocation,
    endLocation,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.IN,
  });
}

/** Two beats: a pro and an anti in each hand, so Effort and paths both show. */
const twoBeats = {
  word: "test",
  steps: [
    {
      stepNumber: 1,
      motions: {
        left: motion(MotionType.PRO, GridLocation.NORTH, GridLocation.EAST),
        right: motion(MotionType.ANTI, GridLocation.SOUTH, GridLocation.WEST),
      },
    },
    {
      stepNumber: 2,
      motions: {
        left: motion(MotionType.ANTI, GridLocation.EAST, GridLocation.SOUTH),
        right: motion(MotionType.PRO, GridLocation.WEST, GridLocation.NORTH),
      },
    },
  ],
} as unknown as SequenceData;

function expectSamePose(
  actual: { left: PropState; right: PropState },
  expected: { left: PropState; right: PropState }
): void {
  for (const hand of ["left", "right"] as const) {
    for (const key of [
      "centerPathAngle",
      "staffRotationAngle",
      "x",
      "y",
    ] as const) {
      if (expected[hand][key] === undefined) {
        expect(actual[hand][key]).toBeUndefined();
      } else {
        expect(actual[hand][key]).toBeCloseTo(expected[hand][key]!, 9);
      }
    }
  }
}

describe("sampleTunnelPropsUnder", () => {
  // Post Studio's tunnel drew the front pair through the engine on the clip's
  // Effort and paths, and everyone behind it through the plain sampler: Dab
  // in front, Linear behind (Austen's VNY reel, 2026-12-17).
  it("moves a tunnel performer exactly like the front pair on the clip's settings", () => {
    const clip = new AnimationVisibilityStateManager({ ephemeral: true });
    clip.updateSettings({
      effortPreset: "dab",
      pathShape: "linear",
      motionAwarePaths: true,
    });
    const front = new SequenceAnimationOrchestrator(
      new AnimationStateManager()
    );
    front.setVisibilityManager(clip);
    expect(front.initializeWithDomainData(twoBeats)).toBe(true);

    for (const at of [1.25, 1.5, 1.8, 2.3, 2.75]) {
      expectSamePose(
        sampleTunnelPropsUnder(twoBeats, at, clip),
        front.samplePropStateAt(at)
      );
    }
  });

  it("follows a change to the clip's Effort, which the plain sampler ignores", () => {
    const clip = new AnimationVisibilityStateManager({ ephemeral: true });
    clip.updateSettings({ effortPreset: "linear" });
    const linear = sampleTunnelPropsUnder(twoBeats, 1.3, clip);
    expectSamePose(linear, sampleTunnelProps(twoBeats, 1.3));

    clip.updateSettings({ effortPreset: "dab" });
    const dab = sampleTunnelPropsUnder(twoBeats, 1.3, clip);
    expect(dab.left.centerPathAngle).not.toBeCloseTo(
      linear.left.centerPathAngle,
      3
    );
  });
});

describe("a clip's measured effort curve", () => {
  // Tess's measurement of Austen's Σ-VNY- footage (2026-12-17).
  const measured = [
    0, 0.028, 0.054, 0.08, 0.106, 0.133, 0.161, 0.191, 0.223, 0.258, 0.295,
    0.334, 0.374, 0.414, 0.455, 0.497, 0.538, 0.58, 0.62, 0.662, 0.705, 0.748,
    0.791, 0.832, 0.87, 0.906, 0.939, 0.971, 1,
  ];

  it("moves the front pair and everyone behind it the same way, in place of the preset", () => {
    const clip = new AnimationVisibilityStateManager({ ephemeral: true });
    clip.updateSettings({ effortPreset: "dab", effortCurve: measured });
    const front = new SequenceAnimationOrchestrator(
      new AnimationStateManager()
    );
    front.setVisibilityManager(clip);
    expect(front.initializeWithDomainData(twoBeats)).toBe(true);

    for (const at of [1.25, 1.5, 1.8, 2.3, 2.75]) {
      expectSamePose(
        sampleTunnelPropsUnder(twoBeats, at, clip),
        front.samplePropStateAt(at)
      );
    }

    const dab = new AnimationVisibilityStateManager({ ephemeral: true });
    dab.updateSettings({ effortPreset: "dab" });
    expect(
      sampleTunnelPropsUnder(twoBeats, 1.25, clip).left.centerPathAngle
    ).not.toBeCloseTo(
      sampleTunnelPropsUnder(twoBeats, 1.25, dab).left.centerPathAngle,
      3
    );
  });

  it("goes when a preset is picked, so the preset is back in charge", () => {
    const clip = new AnimationVisibilityStateManager({ ephemeral: true });
    clip.updateSettings({ effortPreset: "dab", effortCurve: measured });
    expect(clip.getEffortCurve()).toEqual(measured);

    clip.setEffortPreset("dab");
    expect(clip.getEffortCurve()).toBeNull();
    expect(clip.getSettings().effortCurve ?? null).toBeNull();
  });
});
