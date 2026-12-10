<!--
  The one live canvas in Fuse. The shared Fuse clock supplies a continuous
  step, while this component owns the animation engine and in-place path swaps.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import AnimatorCanvas from "#lib/shared/animation-engine/components/AnimatorCanvas.svelte";
  import SplitCanvasView from "#lib/shared/animation-engine/components/SplitCanvasView.svelte";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import { createPlaybackControllerFactory } from "#lib/shared/animation-engine/create-playback-controller-factory.js";
  import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";
  import { createAnimationPanelState } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
  import { animationSettings } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { resolveFusePreviewTrackingMode } from "#lib/features/fuse/services/fuse-preview-trail-config.js";
  import { getFuseDisplay } from "#lib/features/fuse/state/fuse-display.js";
  import { getEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import { ensureMotionData } from "#lib/shared/sequence-viewer/services/sequence-motion-loader.js";
  import type { MandalaHandRevealMap } from "#lib/shared/mandala/domain/mandala-overlay-types.js";
  import type { PoseGlideHands } from "#lib/shared/animation-engine/services/pose-glide.js";
  import {
    FuseRedrawTimeline,
    fuseChangedHands,
    fuseClockStep,
    fuseRedrawTimings,
    type FuseHand,
  } from "#lib/features/fuse/services/fuse-redraw-timeline.js";

  let {
    sequence,
    currentStep = 0,
    isPlaying = false,
    decomposed = false,
    leader = null,
    onError,
    onToggle,
  }: {
    sequence: SequenceData;
    currentStep?: number;
    isPlaying?: boolean;
    /** The two hands' own previews sit as insets in the stage's top corners,
     * playing in step with the combined result. False only while the Customize
     * dock has taken their room. */
    decomposed?: boolean;
    /** Linked: the hand the other follows. Its new path draws in first. */
    leader?: FuseHand | null;
    onError?: (error: Error) => void;
    onToggle?: () => void;
  } = $props();

  // The engine boots with a "staff" default and only consults settings after the
  // first paint, crossfading staff->saved a beat in. Passing the saved prop types
  // as explicit overrides makes the first frame render the correct prop, no fade.
  const settings = getSettings();
  // What the canvas shows, as Customize sets it. The canonical elemental glyph
  // derives its element from each live step, so a four-step VTG relationship
  // stays steady and a genuinely changing relationship changes with the
  // animation.
  const fuseDisplay = getFuseDisplay();
  // The effects FuseLayout provides: the person's own, which Customize
  // changes. The split solos inherit the same state from context.
  const effectsConfigState = getEffectsConfigContext() ?? undefined;

  const previewTrailSettings = $derived({
    ...animationSettings.trail,
    // The capture point follows the same prop contract as the Choreo Card:
    // unilateral props trace one central tip; bilateral props trace both. The
    // guide and live trail receive this same setting.
    trackingMode: resolveFusePreviewTrackingMode(
      settings.leftPropType,
      settings.rightPropType
    ),
  });

  let controller = $state<AnimationPlaybackController | null>(null);
  const animState = createAnimationPanelState({ ephemeral: true });
  let initialized = $state(false);
  let totalSteps = $state(0);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let initializationGeneration = 0;
  let destroyed = false;
  let hasLoadedSequence = false;

  // Regenerate redraws the changed hand instead of swapping in one frame: its
  // old path unwinds while the old sequence plays on, the sequence swaps once
  // the unwind is done and the new data is ready, its prop glides over and the
  // new path draws in. The timeline owns the timing; this loop applies it.
  const redraw = new FuseRedrawTimeline(fuseRedrawTimings);
  let mandalaHandReveal = $state<MandalaHandRevealMap | null>(null);
  let transitionHands = $state<PoseGlideHands | null>(null);
  /** The sequence the canvas plays now, as Fuse handed it in. */
  let playingSequence: SequenceData | null = null;
  /** The newest sequence, loaded and waiting for its swap. */
  let pendingSwap: {
    generation: number;
    input: SequenceData;
    full: SequenceData;
  } | null = null;
  let redrawFrame = 0;

  /**
   * Swaps the playing sequence in place. The shared clock is applied at once,
   * at its fractional position inside the beat, so the hand that did not
   * change stays exactly where it was.
   */
  function applySequence(
    activeController: AnimationPlaybackController,
    input: SequenceData,
    full: SequenceData,
    glides: PoseGlideHands
  ): void {
    transitionHands = glides;
    activeController.updateSequenceData(full);
    playingSequence = input;
    totalSteps = full.steps.length || 1;
    const syncedBeat = fuseClockStep(untrack(() => currentStep), totalSteps);
    activeController.calculateStateForStep(syncedBeat);
    animState.setCurrentStep(syncedBeat);
  }

  function redrawTick(now: number): void {
    redrawFrame = 0;
    const activeController = controller;
    const swap = pendingSwap;
    if (destroyed || !activeController) return;
    if (
      swap &&
      swap.generation === initializationGeneration &&
      redraw.canSwap(now)
    ) {
      pendingSwap = null;
      applySequence(activeController, swap.input, swap.full, redraw.swap(now));
    }
    mandalaHandReveal = redraw.sample(now);
    if (!redraw.idle || pendingSwap) {
      redrawFrame = requestAnimationFrame(redrawTick);
    }
  }

  function runRedraw(): void {
    if (redrawFrame === 0 && !destroyed) {
      redrawFrame = requestAnimationFrame(redrawTick);
    }
  }

  const animCurrentStep = $derived(animState.currentStep);
  const leftPropState = $derived(animState.leftPropState);
  const rightPropState = $derived(animState.rightPropState);
  const sequenceData = $derived(animState.sequenceData ?? sequence);

  const stepData = $derived.by(() => {
    const activeSequence = sequenceData;
    if (!activeSequence) return null;
    if (animCurrentStep < 1) return activeSequence.startPlacement ?? null;
    const index = Math.min(
      Math.max(0, Math.floor(animCurrentStep) - 1),
      (activeSequence.steps.length || 1) - 1
    );
    return activeSequence.steps[index] ?? null;
  });

  const gridMode = $derived(sequenceData?.gridMode ?? sequence.gridMode);
  const activeLetter = $derived(stepData?.letter ?? null);

  function failInitialization(message: string, cause: unknown): void {
    const failure = cause instanceof Error ? cause : new Error(String(cause));
    error = message;
    loading = false;
    initialized = false;
    onError?.(failure);
  }

  onMount(() => {
    try {
      controller = createPlaybackControllerFactory(fuseDisplay);
    } catch (cause) {
      failInitialization(t("fuse_preview_unavailable"), cause);
    }
  });

  onDestroy(() => {
    destroyed = true;
    initializationGeneration += 1;
    if (redrawFrame) cancelAnimationFrame(redrawFrame);
    controller?.dispose();
    animState.dispose();
  });

  $effect(() => {
    const activeController = controller;
    const inputSequence = sequence;
    if (!activeController) return;

    const generation = ++initializationGeneration;
    let cancelled = false;
    error = null;

    // Only the first sequence owns a loading screen. Later Shuffle and Back
    // requests leave the live canvas mounted while the replacement is prepared.
    if (!hasLoadedSequence) {
      loading = true;
      initialized = false;
      totalSteps = 0;
    } else {
      // A later sequence: the changed hands start unwinding now, while the
      // old sequence keeps playing and the new one loads. A newer request
      // replaces any sequence still waiting for its swap.
      pendingSwap = null;
      // Read untracked: only a new sequence starts a redraw.
      untrack(() =>
        redraw.begin(
          performance.now(),
          fuseChangedHands(playingSequence, inputSequence),
          leader
        )
      );
      runRedraw();
    }

    void (async () => {
      try {
        const fullSequence = await ensureMotionData(inputSequence);
        if (cancelled || destroyed || generation !== initializationGeneration) {
          return;
        }
        if (!fullSequence) {
          failInitialization(
            t("fuse_preview_unavailable"),
            new Error("Sequence motion data could not be loaded")
          );
          return;
        }

        if (hasLoadedSequence) {
          // The controller's update path keeps its owner and canvas alive.
          // The redraw loop swaps it in once the old path has unwound.
          pendingSwap = {
            generation,
            input: inputSequence,
            full: fullSequence,
          };
          runRedraw();
          return;
        } else {
          animState.reset();
          animState.setShouldLoop(true);
          if (!activeController.initialize(fullSequence, animState)) {
            failInitialization(
              t("fuse_preview_unavailable"),
              new Error("The animation controller rejected the fused sequence")
            );
            return;
          }
          hasLoadedSequence = true;
          playingSequence = inputSequence;
        }

        totalSteps = fullSequence.steps.length || 1;
        const beat = untrack(() => currentStep);
        const syncedBeat = fuseClockStep(beat, totalSteps);
        activeController.calculateStateForStep(syncedBeat);
        animState.setCurrentStep(syncedBeat);
        initialized = true;
        loading = false;
      } catch (cause) {
        if (cancelled || destroyed || generation !== initializationGeneration) {
          return;
        }
        failInitialization(t("fuse_preview_unavailable"), cause);
      }
    })();

    return () => {
      cancelled = true;
    };
  });

  // calculateStateForStep reads the shared clock without starting a second
  // playback loop. Pausing Fuse therefore pauses every visual beat together.
  $effect(() => {
    const beat = currentStep;
    const activeController = controller;
    if (!initialized || !activeController || totalSteps <= 0) return;

    untrack(() => {
      const wrappedBeat = fuseClockStep(beat, totalSteps);
      activeController.calculateStateForStep(wrappedBeat);
      animState.setCurrentStep(wrappedBeat);
    });
  });
</script>

<div
  class="fuse-animation-preview"
  class:decomposed
  aria-hidden="true"
>
  {#if loading}
    <div class="state-message">
      <i class="fas fa-spinner fa-spin" aria-hidden="true"></i>
      <span>{t("fuse_preview_preparing")}</span>
    </div>
  {:else if error}
    <div class="state-message error-message">{error}</div>
  {:else}
    <div class="preview-unit">
      {#if decomposed}
        <SplitCanvasView
          leftProp={leftPropState}
          rightProp={rightPropState}
          leftPropType={settings.leftPropType}
          rightPropType={settings.rightPropType}
          trailSettings={previewTrailSettings}
          visibilityManagerOverride={fuseDisplay}
          gridVisible={true}
          {gridMode}
          letter={activeLetter}
          {stepData}
          {sequenceData}
          {transitionHands}
          {mandalaHandReveal}
          currentStep={animCurrentStep}
          {isPlaying}
          expandRequested={true}
          resizePaused={false}
        />
      {/if}

      <div class="canvas-wrap">
        <AnimatorCanvas
          leftProp={leftPropState}
          rightProp={rightPropState}
          leftPropType={settings.leftPropType}
          rightPropType={settings.rightPropType}
          trailSettings={previewTrailSettings}
          {effectsConfigState}
          gridVisible={true}
          {gridMode}
          letter={activeLetter}
          {stepData}
          {sequenceData}
          {transitionHands}
          {mandalaHandReveal}
          currentStep={animCurrentStep}
          {isPlaying}
          visibilityManagerOverride={fuseDisplay}
          word={null}
          hideProgressBar={true}
          hideTkaGlyph={false}
          hideStepNumbers={false}
          progressBarVariant="minimal"
          fillContainer={true}
          tapToToggle={true}
          onPlaybackToggle={() => onToggle?.()}
          hideDisassembleAction={true}
          hoverHint="badge"
        />
      </div>
    </div>
  {/if}
</div>

<style>
  .fuse-animation-preview,
  .preview-unit,
  .canvas-wrap {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  /* The hero is the square the frame track can hold, in every arrangement; the
     frame track (the `fuse-frame` size container on FusePreviewStage's
     frame-wrap) is the one authority for it. The frame's 1px border comes off
     both axes. */
  .fuse-animation-preview {
    --frame-w: calc(100cqw - 2px);
    --frame-h: calc(100cqh - 2px);
    --hero: min(var(--frame-w), var(--frame-h));
    --inset-gap: var(--settings-spacing-sm, 8px);
    /* A frame taller than it is wide (an upright phone with height to spare)
       has a band over the hero that the hero cannot use. */
    --band: max(0px, calc(var(--frame-h) - var(--hero)));
    /* The hands' own previews: about a fifth of the hero, never under 72px.
       Where the frame has that band, they grow to fill it, side by side,
       instead of leaving it empty. */
    --inset: max(
      72px,
      calc(var(--hero) * 0.2),
      min(
        calc(var(--band) - 2 * var(--inset-gap)),
        calc((var(--frame-w) - 3 * var(--inset-gap)) / 2)
      )
    );
  }

  /* The stage's own layers (the hero over the frame, the hands' corner
     pictures over the hero) stay inside the stage. Without this their raised
     layers outrank a path card's More menu that opens over the stage, and on
     an upright tablet the stage drew over the menu's first item. */
  .preview-unit {
    isolation: isolate;
    flex: 0 0 auto;
    width: 100%;
    height: 100%;
  }

  .canvas-wrap {
    z-index: 1;
    flex: 0 0 auto;
    width: var(--hero);
    height: var(--hero);
  }

  /* With the hands' previews up, the hero sits at the frame's foot, under
     them. In a square or wide frame that is where it already was. */
  .decomposed .canvas-wrap {
    align-self: flex-end;
  }

  /* Left sits in the top-left corner of the stage and Right in the top-right,
     over the stage's own corners and never over the hero's centre. The
     canvases stay mounted in both states and only fade, so the redraw plays
     in them while they are in view. */
  .decomposed .preview-unit :global(.split-canvases) {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: block;
    width: 100%;
    height: 100%;
    max-height: none;
    pointer-events: none;
  }

  .decomposed .preview-unit :global(.split-canvas) {
    position: absolute;
    /* Centred in the band over the hero when they have reached their width
       and the band is taller still; otherwise one gap down from the top. */
    top: max(var(--inset-gap), calc((var(--band) - var(--inset)) / 2));
    width: var(--inset);
    height: var(--inset);
    overflow: hidden;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: var(--settings-radius-md, 14px);
    background: color-mix(in srgb, var(--theme-panel-bg, #0c0e16) 88%, black);
  }

  .decomposed .preview-unit :global(.split-canvas:first-child) {
    left: var(--inset-gap);
  }

  .decomposed .preview-unit :global(.split-canvas:last-child) {
    right: var(--inset-gap);
  }

  .state-message {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--settings-spacing-sm, 8px);
    min-height: 180px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    font-size: var(--font-size-min, 14px);
  }

  .error-message {
    color: var(--semantic-error, #fca5a5);
  }

  @media (prefers-reduced-motion: reduce) {
    .fa-spin {
      animation: none;
    }
  }
</style>
