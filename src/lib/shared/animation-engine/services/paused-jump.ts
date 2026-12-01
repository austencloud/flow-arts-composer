/**
 * Decides whether a paused scrub or step moved the props to a different place.
 *
 * While playing, a seek or loop seam is already handled by the loop detector.
 * While paused, the user can jump anywhere, and every tip-following effect
 * would otherwise draw a straight line from the old tip position to the new
 * one. Steps of half a beat or less (Post Studio advances in small paused
 * steps) are continuous motion and never count.
 */
export const PAUSED_JUMP_MIN_BEATS = 0.5;

export interface PausedJumpInput {
  isPlaying: boolean;
  /** False until a frame has drawn `previousStep` in this run. */
  previousStepDrawn: boolean;
  previousStep: number;
  currentStep: number;
  /** A seamless loop's end meets its start, so the short way round counts. */
  isSeamlesslyLoopable?: boolean;
  /** Sequence length in beats, when known. */
  totalSteps?: number | null;
}

export function isPausedJump(input: PausedJumpInput): boolean {
  if (input.isPlaying || !input.previousStepDrawn) return false;
  const d = Math.abs(input.currentStep - input.previousStep);
  if (!Number.isFinite(d)) return false;
  const n = input.totalSteps;
  const distance =
    input.isSeamlesslyLoopable && n != null && Number.isFinite(n) && n > 0
      ? Math.min(d, Math.abs(n - d))
      : d;
  return distance > PAUSED_JUMP_MIN_BEATS;
}
