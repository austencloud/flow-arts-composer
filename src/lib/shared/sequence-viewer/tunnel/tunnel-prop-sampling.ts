import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
import { interpolatePropAngles } from "#lib/shared/animation-engine/services/prop-interpolator.js";
import type { AnimationVisibilityStateManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
import { easeBeat } from "#lib/shared/effort/domain/effort-curve.js";
import { stepToIndexProgress } from "./tunnel-fold-math";

const DEFAULT_PROP_STATE: PropState = {
  centerPathAngle: 0,
  staffRotationAngle: 0,
};

/**
 * Resolve the cell that is being performed by one tunnel layer.
 *
 * This is the index counterpart to {@link sampleTunnelProps}: the canvas and
 * the choreography card must wrap speed and stagger in exactly the same way or
 * the border can point at a plausible-looking but incorrect pictograph.
 */
function tunnelStepFrameAt(
  length: number,
  currentStep: number,
  offset = 0,
  speed = 1
): { idx: number; progress: number } | null {
  const effectiveStep = tunnelEffectiveStepAt(
    length,
    currentStep,
    offset,
    speed
  );
  if (effectiveStep === null) return null;
  return stepToIndexProgress(effectiveStep, length);
}

/**
 * The playhead one tunnel layer performs at, on the same 1-indexed fractional
 * scale as `currentStep` (the start position is below 1). Stagger and Speed
 * shift and scale it, wrapped into the layer's own length. The 3D cast samples
 * each performer here too, so 2D and 3D land on the same beat.
 */
export function tunnelEffectiveStepAt(
  length: number,
  currentStep: number,
  offset = 0,
  speed = 1
): number | null {
  if (length <= 0) return null;
  if (speed !== 1 || offset !== 0) {
    let beat = (currentStep - 1) * speed + offset;
    beat = ((beat % length) + length) % length;
    return beat + 1;
  }
  if (currentStep - 1 >= length) return ((currentStep - 1) % length) + 1;
  return currentStep;
}

export function tunnelStepIndexAt(
  length: number,
  currentStep: number,
  offset = 0,
  speed = 1
): number | null {
  return tunnelStepFrameAt(length, currentStep, offset, speed)?.idx ?? null;
}

/**
 * Sample one sequence's left+right prop states at the shared tunnel playhead.
 * `currentStep` is 1-indexed fractional (the start position is < 1). `ease`
 * optionally reshapes the within-step progress — the live controller passes the
 * global Effort easing so every kaleidoscope copy honors the sidebar's Effort
 * preset in lockstep; the judging gallery passes none (linear).
 *
 * `offset` (steps) and `speed` (rate) are the per-copy Stagger + Speed
 * modulators: the effective beat is `(beat × speed) + offset`, wrapped into the
 * sequence so a staggered/faster arm shows a different moment. Defaults (0, 1)
 * leave the playhead untouched — identical to a plain sample.
 *
 * `vm` supplies the path settings (shape, motion-aware paths); without one the
 * app's own settings apply.
 *
 * Shared by {@link TunnelViewController} (live kaleidoscope) and the
 * `/test/tunnel-looks` gallery so both derive props identically.
 */
export function sampleTunnelProps(
  seq: SequenceData,
  currentStep: number,
  ease?: (progress: number) => number,
  offset = 0,
  speed = 1,
  vm?: AnimationVisibilityStateManager
): { left: PropState; right: PropState } {
  const steps = seq.steps ?? [];
  const length = steps.length;
  if (length === 0) {
    return {
      left: { ...DEFAULT_PROP_STATE },
      right: { ...DEFAULT_PROP_STATE },
    };
  }
  const { idx, progress } = tunnelStepFrameAt(
    length,
    currentStep,
    offset,
    speed
  ) ?? { idx: 0, progress: 0 };
  const step = steps[idx];
  if (!step)
    return {
      left: { ...DEFAULT_PROP_STATE },
      right: { ...DEFAULT_PROP_STATE },
    };
  const eased = ease ? ease(progress) : progress;
  const r = interpolatePropAngles(step, eased, vm);
  return {
    left: r.isValid
      ? (r.leftAngles ?? { ...DEFAULT_PROP_STATE })
      : { ...DEFAULT_PROP_STATE },
    right: r.isValid
      ? (r.rightAngles ?? { ...DEFAULT_PROP_STATE })
      : { ...DEFAULT_PROP_STATE },
  };
}

/**
 * Sample one tunnel performer the way the canvas's own pair moves under `vm`:
 * its Effort, or the measured curve that replaces it, reshapes the
 * within-step progress and its path settings choose the path. A Post Studio clip scopes one manager to itself, so every
 * performer behind the front pair moves on the clip's Effort and paths too.
 */
export function sampleTunnelPropsUnder(
  seq: SequenceData,
  currentStep: number,
  vm: AnimationVisibilityStateManager
): { left: PropState; right: PropState } {
  const effort = vm.getEffortPreset();
  const curve = vm.getEffortCurve();
  return sampleTunnelProps(
    seq,
    currentStep,
    (progress) => easeBeat(effort, curve, progress),
    0,
    1,
    vm
  );
}
