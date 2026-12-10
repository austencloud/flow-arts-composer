import type { WebGLRenderer } from "three";

import { QualityTier, TIER_CONFIGS } from "../effects/types";
import type { QualityTierConfig } from "../effects/types";
import type { QualityTierDetector } from "../effects/quality/quality-tier-detector";

interface AdaptiveResolutionLevel {
  maxPixelRatio: number;
}

interface AdaptiveQualityOptions {
  devicePixelRatio?: number;
  /**
   * Sees every frame the governor is handed, with its active flag, before the
   * governor acts on it. Both renderer paths report frames only through
   * `observeFrame`, so a reader here needs no frame clock of its own.
   */
  frameObserver?: (deltaSeconds: number, active: boolean) => void;
}

const RESOLUTION_LEVELS: readonly AdaptiveResolutionLevel[] = [
  { maxPixelRatio: 0.5 },
  { maxPixelRatio: 1 },
  { maxPixelRatio: 1.25 },
  { maxPixelRatio: 1.5 },
  { maxPixelRatio: 2 },
];

const INITIAL_LEVEL: Record<QualityTier, number> = {
  [QualityTier.LOW]: 1,
  [QualityTier.MEDIUM]: 2,
  [QualityTier.HIGH]: 4,
};

const MINIMUM_LEVEL: Record<QualityTier, number> = {
  [QualityTier.LOW]: 0,
  [QualityTier.MEDIUM]: 1,
  [QualityTier.HIGH]: 1,
};

const MAX_LEVEL: Record<QualityTier, number> = {
  [QualityTier.LOW]: 2,
  [QualityTier.MEDIUM]: 3,
  [QualityTier.HIGH]: 4,
};

const SAMPLE_SECONDS = 0.25;
const SLOW_FPS = 50;
const SEVERELY_SLOW_FPS = 35;
const HEALTHY_FPS = 57;
const DOWNGRADE_SAMPLES = 8;
const DOWNGRADE_VOTES = 6;
const SEVERE_SAMPLES = 4;
const SEVERE_VOTES = 3;
const UPGRADE_SAMPLES = 24;
const UPGRADE_VOTES = 21;
const SEVERE_RECOVERY_DELAY_SECONDS = 60;
const SUSTAINED_RECOVERY_DELAY_SECONDS = 15;
// Healthy time at the lowered tier's top resolution before the content tier
// steps back up. Each restore doubles it, so a machine that keeps tipping over
// settles on the lower look instead of flapping.
const TIER_RECOVERY_SECONDS = 60;

const TIER_RANK: Record<QualityTier, number> = {
  [QualityTier.LOW]: 0,
  [QualityTier.MEDIUM]: 1,
  [QualityTier.HIGH]: 2,
};

export const ADAPTIVE_QUALITY_SETTLE_SECONDS = 3;
export const ADAPTIVE_QUALITY_SETTLE_FRAMES = 30;

export function createAdaptiveQualityState(
  detector: QualityTierDetector,
  options: AdaptiveQualityOptions = {}
) {
  const nativePixelRatio = Math.max(
    1,
    options.devicePixelRatio ??
      (typeof window === "undefined" ? 1 : window.devicePixelRatio)
  );

  const initialTier = detector.currentTier;
  // The capability ceiling. Recovery never raises the content tier above it.
  let detectedTier = initialTier;
  let contentTier = $state(initialTier);
  let levelIndex = $state(INITIAL_LEVEL[initialTier]);
  let minimumLevel = MINIMUM_LEVEL[initialTier];
  let maximumLevel = $state(MAX_LEVEL[initialTier]);
  let fps = $state(0);
  let initialized = $state(false);

  let sampleElapsed = 0;
  let sampleFrames = 0;
  let recentSamples: number[] = [];
  let baselineReported = false;
  let upgradeDelaySeconds = 0;
  let settleSecondsRemaining = 0;
  let settleFramesRemaining = 0;
  let wasActive = false;
  let tierRecoveryProgress = 0;
  let tierRecoveryRequiredSeconds = TIER_RECOVERY_SECONDS;

  function resetSamples(): void {
    sampleElapsed = 0;
    sampleFrames = 0;
    recentSamples = [];
  }

  function armSettleWindow(): void {
    settleSecondsRemaining = ADAPTIVE_QUALITY_SETTLE_SECONDS;
    settleFramesRemaining = ADAPTIVE_QUALITY_SETTLE_FRAMES;
    // Every level change, tier change, stall, and resume passes through here,
    // so the recovery clock restarts with each of them.
    tierRecoveryProgress = 0;
    resetSamples();
  }

  function currentDpr(): string {
    return Math.min(
      nativePixelRatio,
      RESOLUTION_LEVELS[levelIndex]!.maxPixelRatio
    ).toFixed(2);
  }

  function setLevel(nextLevel: number, reason: string): void {
    const clamped = Math.max(minimumLevel, Math.min(maximumLevel, nextLevel));
    if (clamped === levelIndex) return;

    levelIndex = clamped;
    armSettleWindow();

    const level = RESOLUTION_LEVELS[levelIndex]!;
    console.info(
      `[AdaptiveQuality] ${reason}: ${Math.min(nativePixelRatio, level.maxPixelRatio).toFixed(2)} DPR at ${contentTier} visual fidelity (${fps} fps)`
    );
  }

  // The content tier steps down at the resolution floor and steps back up only
  // after a long healthy stretch (a minute, doubling each time): shadows and
  // bloom popping in and out reads worse than a stable lower look. Resolution
  // still climbs inside the lower tier whenever frame headroom returns.
  function stepContentTierDown(reason: string): boolean {
    const nextTier =
      contentTier === QualityTier.HIGH
        ? QualityTier.MEDIUM
        : contentTier === QualityTier.MEDIUM
          ? QualityTier.LOW
          : null;
    if (nextTier === null) return false;

    contentTier = nextTier;
    if (!detector.hasOverride) {
      minimumLevel = MINIMUM_LEVEL[nextTier];
      maximumLevel = MAX_LEVEL[nextTier];
    }
    levelIndex = Math.max(minimumLevel, Math.min(maximumLevel, levelIndex));
    armSettleWindow();

    const level = RESOLUTION_LEVELS[levelIndex]!;
    console.info(
      `[AdaptiveQuality] ${reason}: lowered visual fidelity to ${contentTier} at ${Math.min(nativePixelRatio, level.maxPixelRatio).toFixed(2)} DPR (${fps} fps)`
    );
    return true;
  }

  function stepContentTierUp(reason: string): boolean {
    const nextTier =
      contentTier === QualityTier.LOW
        ? QualityTier.MEDIUM
        : contentTier === QualityTier.MEDIUM
          ? QualityTier.HIGH
          : null;
    if (nextTier === null || TIER_RANK[nextTier] > TIER_RANK[detectedTier]) {
      return false;
    }

    contentTier = nextTier;
    if (!detector.hasOverride) {
      minimumLevel = MINIMUM_LEVEL[nextTier];
      maximumLevel = MAX_LEVEL[nextTier];
    }
    // Keep the current resolution; it climbs through the normal upgrade votes.
    levelIndex = Math.max(minimumLevel, Math.min(maximumLevel, levelIndex));
    tierRecoveryRequiredSeconds *= 2;
    armSettleWindow();

    console.info(
      `[AdaptiveQuality] ${reason}: restored visual fidelity to ${contentTier} at ${currentDpr()} DPR (${fps} fps)`
    );
    return true;
  }

  // Healthy samples count only while the tier sits below its detected ceiling
  // and resolution is already at that tier's top; a slow sample starts over.
  function trackTierRecovery(sample: number): void {
    if (
      TIER_RANK[contentTier] >= TIER_RANK[detectedTier] ||
      levelIndex !== maximumLevel
    ) {
      tierRecoveryProgress = 0;
      return;
    }
    if (sample >= HEALTHY_FPS) {
      tierRecoveryProgress += SAMPLE_SECONDS;
    } else if (sample < SLOW_FPS) {
      tierRecoveryProgress = 0;
    }
  }

  function evaluateTierRecovery(): void {
    if (
      detector.hasOverride ||
      upgradeDelaySeconds > 0 ||
      tierRecoveryProgress + 1e-6 < tierRecoveryRequiredSeconds
    ) {
      return;
    }
    stepContentTierUp("sustained frame headroom");
  }

  function initialize(renderer: WebGLRenderer): void {
    if (initialized) return;

    detectedTier = detector.detectFromRenderer(renderer);
    contentTier = detectedTier;
    levelIndex = INITIAL_LEVEL[detectedTier];
    minimumLevel = MINIMUM_LEVEL[detectedTier];
    maximumLevel = detector.hasOverride ? levelIndex : MAX_LEVEL[detectedTier];
    initialized = true;
    baselineReported = false;
    armSettleWindow();
    wasActive = false;

    const level = RESOLUTION_LEVELS[levelIndex]!;
    console.info(
      `[AdaptiveQuality] initialized: ${contentTier} visual fidelity at ${Math.min(nativePixelRatio, level.maxPixelRatio).toFixed(2)} DPR`
    );
  }

  function evaluateSamples(): void {
    if (detector.hasOverride) return;

    const severeWindow = recentSamples.slice(-SEVERE_SAMPLES);
    if (
      severeWindow.length === SEVERE_SAMPLES &&
      severeWindow.filter((sample) => sample < SEVERELY_SLOW_FPS).length >=
        SEVERE_VOTES
    ) {
      // A failed quality probe should not come back six seconds later and tank
      // the same scene again. Give the phone time to cool before retrying it.
      upgradeDelaySeconds = Math.max(
        upgradeDelaySeconds,
        SEVERE_RECOVERY_DELAY_SECONDS
      );
      if (levelIndex > minimumLevel) {
        setLevel(levelIndex - 2, "severe frame pressure");
        return;
      }
      // Resolution adapts first. At its floor, the content tier gives up
      // shadows, bloom, and lights only once a full downgrade window of
      // samples has accumulated at the floor, not after the shorter severe
      // window alone.
      if (recentSamples.length >= DOWNGRADE_SAMPLES) {
        stepContentTierDown("severe frame pressure");
      }
      return;
    }

    const downgradeWindow = recentSamples.slice(-DOWNGRADE_SAMPLES);
    if (
      downgradeWindow.length === DOWNGRADE_SAMPLES &&
      downgradeWindow.filter((sample) => sample < SLOW_FPS).length >=
        DOWNGRADE_VOTES
    ) {
      upgradeDelaySeconds = Math.max(
        upgradeDelaySeconds,
        SUSTAINED_RECOVERY_DELAY_SECONDS
      );
      if (levelIndex === minimumLevel) {
        stepContentTierDown("sustained frame pressure");
      } else {
        setLevel(levelIndex - 1, "sustained frame pressure");
      }
      return;
    }

    const upgradeWindow = recentSamples.slice(-UPGRADE_SAMPLES);
    if (
      upgradeDelaySeconds <= 0 &&
      levelIndex < maximumLevel &&
      upgradeWindow.length === UPGRADE_SAMPLES &&
      upgradeWindow.filter((sample) => sample >= HEALTHY_FPS).length >=
        UPGRADE_VOTES
    ) {
      setLevel(levelIndex + 1, "sustained frame headroom");
      return;
    }

    if (!baselineReported && recentSamples.length >= DOWNGRADE_SAMPLES) {
      const average = Math.round(
        recentSamples.reduce((sum, sample) => sum + sample, 0) /
          recentSamples.length
      );
      baselineReported = true;
      console.info(
        `[AdaptiveQuality] stable baseline: ${average} fps at level ${levelIndex}`
      );
    }
  }

  function observeFrame(deltaSeconds: number, active: boolean): void {
    options.frameObserver?.(deltaSeconds, active);
    if (!active) {
      resetSamples();
      tierRecoveryProgress = 0;
      wasActive = false;
      return;
    }

    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;

    if (!wasActive) {
      wasActive = true;
      armSettleWindow();
    }

    // Starting or resuming playback wakes lazy scene work that is unrelated to
    // steady-state rendering cost. Let those uploads and allocations settle so
    // a capable machine is not judged by its first few frames.
    if (settleSecondsRemaining > 0 || settleFramesRemaining > 0) {
      settleSecondsRemaining = Math.max(
        0,
        settleSecondsRemaining - deltaSeconds
      );
      settleFramesRemaining = Math.max(0, settleFramesRemaining - 1);
      resetSamples();
      return;
    }

    // A background/resume gap is not a rendering-quality signal. Browser
    // visibility normally filters it, and this catches the remaining cases.
    // Keep the settling tail out too; uploads queued behind the stall can make
    // the next few frames just as misleading as the gap itself.
    if (deltaSeconds > 1) {
      armSettleWindow();
      return;
    }

    upgradeDelaySeconds = Math.max(0, upgradeDelaySeconds - deltaSeconds);
    sampleElapsed += deltaSeconds;
    sampleFrames += 1;
    if (sampleElapsed + 1e-6 < SAMPLE_SECONDS) return;

    fps = Math.round(sampleFrames / sampleElapsed);
    recentSamples.push(fps);
    if (recentSamples.length > UPGRADE_SAMPLES) recentSamples.shift();

    sampleElapsed = 0;
    sampleFrames = 0;
    trackTierRecovery(fps);

    // A sample that already moved resolution or the tier does not also get to
    // restore the tier; the next settled stretch decides that.
    const levelBefore = levelIndex;
    const tierBefore = contentTier;
    evaluateSamples();
    if (levelIndex === levelBefore && contentTier === tierBefore) {
      evaluateTierRecovery();
    }
  }

  return {
    initialize,
    observeFrame,
    armSettleWindow,
    get initialized(): boolean {
      return initialized;
    },
    get fps(): number {
      return fps;
    },
    // The visual-fidelity tier. It starts from renderer detection and does not
    // follow every resolution change.
    get tier(): QualityTier {
      return contentTier;
    },
    // Frame pressure lowers pixel density first. Only after the resolution
    // floor is reached and pressure persists does the content tier step down
    // (HIGH -> MEDIUM -> LOW). It steps back up, never past the detected tier,
    // only after a long healthy stretch at the lowered tier's top resolution
    // (a minute, doubling each time), so authored effects do not pop in and
    // out. Each step is logged.
    get contentTier(): QualityTier {
      return contentTier;
    },
    get config(): QualityTierConfig {
      return TIER_CONFIGS[contentTier];
    },
    get pixelRatio(): number {
      return Math.min(
        nativePixelRatio,
        RESOLUTION_LEVELS[levelIndex]!.maxPixelRatio
      );
    },
    get resolutionLevel(): number {
      return levelIndex;
    },
  };
}

export type AdaptiveQualityState = ReturnType<
  typeof createAdaptiveQualityState
>;
