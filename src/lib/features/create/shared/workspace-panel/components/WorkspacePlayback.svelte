<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import InlineAnimationPlayer from "#lib/features/browse/sequences/display/components/media-viewer/InlineAnimationPlayer.svelte";
  import StepStrip from "#lib/shared/timeline/StepStrip.svelte";
  import StagePauseButton from "#lib/shared/animation-engine/components/controls/StagePauseButton.svelte";
  import EffectQuickSwitch from "#lib/shared/animation-engine/components/effects-panel/EffectQuickSwitch.svelte";
  import {
    createEffectsConfigState,
    type EffectsConfigState,
  } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import { getAnimationVisibilityManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { isTheaterViewport } from "#lib/features/create/shared/services/workspace-theater.js";

  let {
    sequence,
    active,
    run,
    onready,
    onerror,
    onStepChange,
    onPlaybackChange,
    onclose,
    onEffectSheetChange,
    theaterActions,
    saving = false,
    leftPropType = null,
    rightPropType = null,
  }: {
    sequence: SequenceData;
    active: boolean;
    /** Advances for every explicit Play so a retained engine restarts cleanly. */
    run: number;
    /** Fires only after the retained canvas has painted its first frame. */
    onready: (run: number) => void;
    /** Cancels a pending Play when the animation engine cannot load its data. */
    onerror: (run: number) => void;
    onStepChange?: (step: number) => void;
    onPlaybackChange?: (run: number, step: number, playing: boolean) => void;
    /** Returns the workspace to the editable card. Rendered as a corner X so
     *  the preview carries its own exit instead of relying on Stop or Escape.
     *  Not while saving: the switch's Card option sits right under the player. */
    onclose?: () => void;
    /** The effect list is open as a sheet docked over the workspace's button
     *  row (a phone held upright), or closed again. The row steps aside for it
     *  and returns once the sheet has sunk. */
    onEffectSheetChange?: (open: boolean) => void;
    /** Viewer, Share and Stop for theater mode, where the workspace's bottom
     *  bar steps aside and they sit in a column beside the rail. */
    theaterActions?: Snippet;
    /** The save view is open beside the player. Theater's Viewer would close
     *  the form and its Stop repeats the switch's Card, so that column goes. */
    saving?: boolean;
    /** The props the save view is about to save. Null draws the account's
     *  own props, as the player always has. */
    leftPropType?: string | null;
    rightPropType?: string | null;
  } = $props();

  // Sideways on a phone the player is three columns: canvas, a vertical
  // notation rail, then the actions. The CSS reads the same query.
  const theater = $derived(isTheaterViewport());

  let currentStep = $state(0);
  let playing = $state(false);
  let startedRun = $state<number | null>(null);
  let seek: ((step: number) => void) | null = null;
  // CanvasSurface reports its first painted frame once for this retained
  // component. Subsequent Play runs only need their new sequence data loaded.
  let canvasInitialized = $state(false);
  let loadedRun = $state<number | null>(null);
  let playerStage = $state<HTMLElement | null>(null);
  let playbackArea = $state<HTMLElement | null>(null);
  let playbackLayout = $state<HTMLElement | null>(null);
  let playbackMedia = $state<HTMLElement | null>(null);
  let notationRail = $state<HTMLElement | null>(null);
  /** Where the open effect picker sits, or null while it is closed. */
  let effectPickerArrangement = $state<string | null>(null);
  /** How far the open effect picker lifts the player, in px, and shrinks it
   *  from its top edge. */
  let effectPickerLift = $state(0);
  let effectPickerScale = $state(1);
  /** How far the open effect picker slides the player sideways, in px,
   *  negative to the left, so its side panel takes the empty room beside the
   *  player on a wide, short screen. */
  let effectPickerShift = $state(0);
  const visibilityManager = getAnimationVisibilityManager();
  let effectsConfigState = $state<EffectsConfigState>(
    visibilityManager.effectsConfigState ?? createEffectsConfigState()
  );
  const loadIdentity = $derived(`${sequence.id}:${run}`);

  /** Where the effect picker may sit: the app's content area, so it can cover
   *  the settings panel beside the player or the idle toolbar under it, but
   *  never the app's sidebar or bottom navigation. */
  const effectPickerBounds = $derived(
    playbackArea?.closest<HTMLElement>("#main-content") ?? playbackArea
  );

  /** The player where it rests, centred in its layout at its own size, so
   *  the effect picker's fit gives the same answer while the player is lifted,
   *  shrunk or slid aside for it, or easing back. The lift, the shrink and
   *  the slide are a transform: the layout's box and the transform on screen
   *  (mid-transition included) say where the rest is. */
  function playerAtRest() {
    if (!playbackLayout || !playbackMedia || !playerStage) return null;
    const layout = playbackLayout.getBoundingClientRect();
    const media = playbackMedia.getBoundingClientRect();
    const stage = playerStage.getBoundingClientRect();
    const transform = getComputedStyle(playbackMedia).transform;
    const scale =
      transform && transform !== "none" ? new DOMMatrix(transform).a || 1 : 1;
    // It shrinks from its top centre, which slides with it; at rest that
    // centre is the layout's.
    const centre = media.left + media.width / 2;
    const restCentre = layout.left + layout.width / 2;
    const top = layout.top + (layout.height - media.height / scale) / 2;
    return {
      room: Math.max(0, top - layout.top),
      beside: Math.max(0, (layout.width - media.width / scale) / 2),
      stage: new DOMRect(
        restCentre + (stage.left - centre) / scale,
        top + (stage.top - media.top) / scale,
        stage.width / scale,
        stage.height / scale
      ),
      scale,
    };
  }

  /** The empty room above the player, which the effect picker's docked
   *  sheet may lift it into, and the player's box at rest. */
  function effectPickerRoomAbove() {
    const rest = playerAtRest();
    return { room: rest?.room ?? 0, rest: rest?.stage ?? null };
  }

  /** The empty room on either side of the player, which the effect picker's
   *  side panel may slide it into. */
  function effectPickerRoomBeside() {
    return playerAtRest()?.beside ?? 0;
  }

  /** What the effect picker may cover under the player's controls, with the
   *  player at rest: the notation rail when it is open under the canvas,
   *  whole (it lifts with the player), otherwise the empty space down to the
   *  workspace's toolbar. In theater mode the rail stands beside the canvas,
   *  so only the space below counts. */
  function effectPickerRoomBelow() {
    const rest = playerAtRest();
    if (!playbackArea || !playerStage || !rest) return 0;
    const rail = notationRail?.getBoundingClientRect();
    if (!theater && rail && rail.height > 1) {
      return (
        (rail.bottom - playerStage.getBoundingClientRect().bottom) / rest.scale
      );
    }
    return playbackArea.getBoundingClientRect().bottom - rest.stage.bottom;
  }

  $effect(() => {
    const syncEffectsConfig = () => {
      effectsConfigState =
        visibilityManager.effectsConfigState ?? effectsConfigState;
    };
    visibilityManager.registerObserver(syncEffectsConfig);
    syncEffectsConfig();
    return () => visibilityManager.unregisterObserver(syncEffectsConfig);
  });

  function confirmReady() {
    if (canvasInitialized && loadedRun === run) onready(run);
  }

  $effect(() => {
    if (!active || startedRun === run) return;
    startedRun = run;
    playing = true;
  });

  $effect(() => {
    onPlaybackChange?.(run, currentStep, playing);
  });
</script>

<!-- The scrubber row ends with the effect button. Opening the full viewer is
     the rail's labeled Viewer button, beside Play. -->
{#snippet scrubberEnd()}
  <EffectQuickSwitch
    {effectsConfigState}
    player={playerStage}
    bounds={effectPickerBounds}
    roomBelow={effectPickerRoomBelow}
    roomAbove={effectPickerRoomAbove}
    roomBeside={effectPickerRoomBeside}
    onLift={(px, scale) => {
      effectPickerLift = px;
      effectPickerScale = scale;
    }}
    onShift={(px) => (effectPickerShift = px)}
    onArrange={(arrangement) => (effectPickerArrangement = arrangement)}
    onSheet={(open) => onEffectSheetChange?.(open)}
  />
{/snippet}

<div
  class="workspace-playback"
  data-testid="workspace-playback"
  bind:this={playbackArea}
>
  <div class="playback-layout" bind:this={playbackLayout}>
    <!-- Foreground for the workspace's click-background-to-close: taps here
         pause, seek, or scrub instead. -->
    <div
      class="playback-media"
      data-playback-foreground
      class:without-actions={saving}
      bind:this={playbackMedia}
      style:--picker-lift="{effectPickerLift}px"
      style:--picker-scale={effectPickerScale}
      style:--picker-shift="{effectPickerShift}px"
    >
      <div class="player-stage" bind:this={playerStage}>
        <InlineAnimationPlayer
          {sequence}
          {leftPropType}
          {rightPropType}
          sequenceLoadKey={loadIdentity}
          chrome="minimal"
          fill
          scrubbable
          videoDownload
          scrubberTrailing={scrubberEnd}
          hoverHint="none"
          autoPlay={active}
          autoPlayDelay={0}
          playbackAllowed={active}
          resumeWhenPlaybackAllowed
          externalPlaying={active ? playing : false}
          {effectsConfigState}
          onReady={(loadedIdentity) => {
            if (loadedIdentity !== loadIdentity) return;
            loadedRun = run;
            confirmReady();
          }}
          onCanvasInitialized={() => {
            canvasInitialized = true;
            confirmReady();
          }}
          onLoadError={(_message, failedIdentity) => {
            if (failedIdentity === loadIdentity) onerror(run);
          }}
          onExternalPlayingChange={(nextPlaying) => {
            playing = nextPlaying;
          }}
          onStepChange={(step) => {
            currentStep = step;
            onStepChange?.(step);
          }}
          onSeekRef={(callback) => (seek = callback)}
        />
        <!-- Pause rides on the picture, in the corner opposite the X, so the
             scrubber row holds the scrubber and the effect pill only. -->
        <div class="stage-pause-corner" data-picker-passthrough>
          <StagePauseButton
            {playing}
            onToggle={() => {
              playing = !playing;
            }}
          />
        </div>
        {#if onclose && !saving}
          <button
            type="button"
            class="close-preview"
            onclick={onclose}
            aria-label={t("create_ui_close_preview")}
            title={t("create_ui_close_preview")}
          >
            <i class="fas fa-times" aria-hidden="true"></i>
          </button>
        {/if}
      </div>
      <div
        class="notation-rail"
        class:under-picker={effectPickerArrangement === "dock" ||
          (!theater && effectPickerArrangement === "below")}
        bind:this={notationRail}
        role="group"
        aria-label={t("create_ui_sequence_pictographs")}
      >
        <!-- Full rail height even while the rail is opening, so the strip
             builds its cells once at their final size. -->
        <div class="rail-content">
          <StepStrip
            {sequence}
            {currentStep}
            bpm={60}
            density="compact"
            presentation="strip"
            orientation={theater ? "vertical" : "horizontal"}
            fillHeight
            onCellClick={(step) => seek?.(step)}
          />
        </div>
      </div>
      {#if theater && !saving}
        <!-- Its column is reserved whenever the layout is theater, so the
             canvas never resizes as the buttons arrive or leave. -->
        <div class="theater-actions">
          {#if active && theaterActions}
            <!-- Each action carries its own presence, in its snippet. -->
            <div class="theater-actions-stack">
              {@render theaterActions()}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .workspace-playback {
    position: relative;
    width: 100%;
    height: 100%;
    container-type: size;
  }
  /* How far the notation rail is open, 0 to 1. Registered so it can var(--ease-standard), and
     not inherited so easing it restyles only .playback-media instead of every
     pictograph inside the player. */
  @property --rail-open {
    syntax: "<number>";
    inherits: false;
    initial-value: 0;
  }
  /* How far the effect picker's docked sheet lifts the player into the empty
     room above it, and shrinks it from its top edge where that is not enough.
     Not inherited, so setting them restyles only .playback-media. */
  @property --picker-lift {
    syntax: "<length>";
    inherits: false;
    initial-value: 0px;
  }
  @property --picker-scale {
    syntax: "<number>";
    inherits: false;
    initial-value: 1;
  }
  /* How far the effect picker's side panel slides the player into the empty
     room beside it. */
  @property --picker-shift {
    syntax: "<length>";
    inherits: false;
    initial-value: 0px;
  }
  /* playerCanvasBox (playback-poster.ts) mirrors this layout and
     .playback-media's square, so Play's poster stands where the canvas will
     paint. Change them together. */
  .playback-layout {
    /* Left unresolved here: the container units resolve against this box
       wherever the size is read. */
    --rail-size: clamp(72px, 14cqh, 104px);
    --sequence-seek-target-size: var(--min-touch-target, 44px);
    position: absolute;
    inset: 4px 12px 8px;
    container-type: size;
  }
  .playback-media {
    cursor: default;
    position: absolute;
    left: 50%;
    top: 50%;
    /* Centred, and lifted while the effect picker's docked sheet needs the
       room above (shrunk from its top edge where even that is short): the
       player slides up as the sheet rises under it, and back down as it
       closes, the whole animation always above the sheet. Slid sideways the
       same way while the side panel takes the empty room beside it. A
       transform, so the canvas keeps its size and buffer and only the
       compositor scales it. */
    transform: translate(
        calc(-50% + var(--picker-shift)),
        calc(-50% - var(--picker-lift))
      )
      scale(var(--picker-scale));
    transform-origin: top center;
    display: grid;
    /* The canvas stays square in the height the seek target and the open part
       of the rail leave. The sums are written out, not shared through a
       variable: an inherited variable that changes while the rail eases would
       restyle the whole player every frame. */
    grid-template-rows: minmax(0, 1fr) calc(var(--rail-open) * var(--rail-size));
    width: min(
      100cqw,
      calc(
        100cqh - var(--rail-open) * var(--rail-size) -
          var(--sequence-seek-target-size)
      )
    );
    height: calc(
      min(
          100cqw,
          calc(
            100cqh - var(--rail-open) * var(--rail-size) -
              var(--sequence-seek-target-size)
          )
        ) +
        var(--sequence-seek-target-size) + var(--rail-open) * var(--rail-size)
    );
    transition:
      --rail-open var(--duration-emphasis) var(--ease-out),
      transform var(--duration-normal) var(--ease-standard);
  }
  .player-stage {
    position: relative;
    min-height: 0;
  }
  /* Corner exit. Sits over the canvas's empty top-right, matching the quiet
     chrome of the rest of the preview: a translucent disc that only firms up
     on hover. */
  .close-preview {
    position: absolute;
    top: 8px;
    right: 8px;
    /* The animator canvas is position:relative at z-index 3; sit above it or
       taps fall through to its tap-to-pause handler. */
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--theme-text, #fff) 12%, transparent);
    color: var(--theme-text, #fff);
    font-size: var(--font-size-sm, 14px);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background var(--duration-fast) var(--ease-standard-out),
      opacity var(--duration-fast) var(--ease-standard-out);
  }
  @media (hover: hover) and (pointer: fine) {
    .close-preview:hover {
      background: color-mix(in srgb, var(--theme-text, #fff) 24%, transparent);
    }
  }
  .close-preview:active {
    opacity: 0.6;
  }
  .close-preview:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }
  /* Pause / play, bottom right of the canvas: 8px in from its right and
     bottom edges, the mirror of the X at top right. The canvas ends where the
     scrubber row (the seek target's height) begins. Above the animator canvas
     (z-index 3) so a tap here is not the canvas's tap-to-pause. */
  .stage-pause-corner {
    position: absolute;
    right: 8px;
    bottom: calc(var(--sequence-seek-target-size) + 8px);
    z-index: 4;
  }
  /* Always laid out, closed until there is height for it, so its cells are
     built with the player rather than in the middle of Play's growth. Phones
     get the rail too: it sits under the canvas at every width. */
  .notation-rail {
    min-height: 0;
    overflow: hidden;
    visibility: hidden;
    opacity: 0;
    transition:
      opacity var(--duration-emphasis) var(--ease-out),
      visibility var(--duration-emphasis);
  }
  .rail-content {
    height: var(--rail-size);
  }
  /* Tall enough: the rail eases open while the canvas keeps growing. The
     canvas and the rail read the same container, so the canvas can never give
     up room before the rail is there to fill it. */
  @container (min-height: 360px) {
    .playback-media {
      --rail-open: 1;
    }
    .notation-rail {
      visibility: visible;
      opacity: 1;
    }
  }
  /* Theater mode: a phone on its side, previewing. The workspace's chrome has
     stepped aside (workspace-theater.ts holds the same query), so the player
     is three columns centred as one group: the square canvas with its
     scrubber beneath, the notation rail standing beside it at full height,
     and Viewer, Share and Stop. The rail is always open here, so the
     under-canvas --rail-open sums give way to their own: the canvas takes the
     height the scrubber leaves, unless the width runs out first. After the
     container rule above so it wins at a tall-enough sideways height. */
  @media (max-height: 480px) and (min-width: 700px) {
    .playback-layout {
      --theater-rail: clamp(72px, 14cqw, 104px);
      /* Stop keeps Play's 50px floor; Viewer and Share use the touch size. */
      --theater-actions: max(var(--min-touch-target, 44px), 50px);
      --theater-gap: 8px;
    }
    .playback-media {
      --theater-canvas: min(
        100cqh - var(--sequence-seek-target-size),
        100cqw - var(--theater-rail) - var(--theater-actions) - 2 *
          var(--theater-gap)
      );
      grid-template-columns: var(--theater-canvas) var(--theater-rail) var(
          --theater-actions
        );
      grid-template-rows: minmax(0, 1fr);
      column-gap: var(--theater-gap);
      width: calc(
        var(--theater-canvas) + var(--theater-rail) + var(--theater-actions) +
          2 * var(--theater-gap)
      );
      height: calc(var(--theater-canvas) + var(--sequence-seek-target-size));
    }
    /* Beside the save form: the canvas and the rail, with no actions column. */
    .playback-media.without-actions {
      --theater-canvas: min(
        100cqh - var(--sequence-seek-target-size),
        100cqw - var(--theater-rail) - var(--theater-gap)
      );
      grid-template-columns: var(--theater-canvas) var(--theater-rail);
      width: calc(
        var(--theater-canvas) + var(--theater-rail) + var(--theater-gap)
      );
    }
    .notation-rail {
      visibility: visible;
      opacity: 1;
    }
    .rail-content {
      height: 100%;
    }
  }
  .theater-actions {
    display: grid;
    place-items: center;
    min-height: 0;
    /* Icon-only round controls, as the short-landscape bottom bar draws
       them. */
    --workspace-action-label-display: none;
    --workspace-action-width: var(--min-touch-target, 44px);
    --workspace-action-gap: 0;
    --workspace-action-padding-inline: 0;
    --workspace-action-radius: 50%;
    --share-trigger-label-display: none;
    --share-trigger-width: var(--min-touch-target, 44px);
    --share-trigger-gap: 0;
    --share-trigger-padding-inline: 0;
    --share-trigger-radius: 50%;
  }
  .theater-actions-stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  /* The effect picker's row floats over the rail, or docks over the toolbar
     across the rail's lower edge on a short phone: the rail fades out behind
     it, so pictographs do not show through or get cut off by the row. */
  .notation-rail.under-picker {
    opacity: 0;
    pointer-events: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .playback-media,
    .notation-rail {
      transition: none;
    }
  }
</style>
