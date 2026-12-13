<script lang="ts">
  /**
   * AssembleCompleteActions
   *
   * What Assemble shows over the workspace once a sequence is complete: the
   * Multiply and Build Another row above the button bar, and, while Multiply
   * is on, the finished sequence as a tunnel (AssembleMultiplyView) in the
   * room between the header and that row. The Create layout mounts this one
   * piece and keeps it out of theater (sideways phones), where the player
   * takes the whole screen.
   *
   * Multiply hands the room over from the in-place player: the tunnel fades in
   * over the player, which stops once it is covered; turning Multiply off
   * plays the one sequence again under the tunnel as it fades away. Play
   * while the tunnel shows turns Multiply off. It saves nothing.
   *
   * There is no Multiply on a sideways phone (the tunnel would get a strip
   * about 200px tall) or in the save view, whose preview is the step
   * pictures or the player beside the form. `covering` tells the layout when
   * the tunnel is over the workspace, so it can make what is underneath inert.
   */
  import { onDestroy } from "svelte";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import LazyMount from "#lib/shared/components/LazyMount.svelte";
  import type { PanelCoordinationState } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { ASSEMBLE_COMPLETE_ROW_ROOM } from "#lib/features/create/shared/services/assemble-complete-playback.js";
  import { opaqueFade, reducedMotion } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { isSidewaysViewport } from "#lib/shared/ui/sideways-viewport.js";
  import {
    DEFAULT_MULTIPLY_COUNT,
    type MultiplyCount,
  } from "../services/assemble-multiply";

  let {
    panelState,
    sequence,
    revision,
    top,
    barHeight,
    saveView,
    onbuildanother,
    covering = $bindable(false),
  }: {
    panelState: PanelCoordinationState;
    sequence: SequenceData | null;
    /** The sequence revision the player starts from when Multiply turns off. */
    revision: number;
    /** Header height: the tunnel starts below it. */
    top: number;
    /** The button bar's measured height: the row sits just above it. */
    barHeight: number;
    /** The save view keeps the step pictures or the player as its preview. */
    saveView: boolean;
    onbuildanother: () => void;
    /** True while the tunnel is over the workspace. */
    covering?: boolean;
  } = $props();

  /** The row's gap above the bar; ASSEMBLE_COMPLETE_ROW_ROOM is the row. */
  const ROW_GAP = 16;

  let multiplyOn = $state(false);
  /** Set from the tap until the tunnel has faded in over the player. */
  let handingOver = false;
  let count = $state<MultiplyCount>(DEFAULT_MULTIPLY_COUNT);

  const sideways = $derived(isSidewaysViewport());
  const offered = $derived(!sideways && !saveView);
  const showTunnel = $derived(multiplyOn && offered && !!sequence);

  $effect(() => {
    covering = showTunnel;
  });

  // A binding keeps its last value, so the tunnel stops covering on the way out.
  onDestroy(() => {
    covering = false;
  });

  // Turning sideways or opening the save view turns Multiply off.
  $effect(() => {
    if (!offered) multiplyOn = false;
  });

  // Play while the tunnel shows hands the room back to the player.
  $effect(() => {
    if (
      multiplyOn &&
      !handingOver &&
      (panelState.workspacePlayback || panelState.workspacePlaybackPreparation)
    ) {
      multiplyOn = false;
    }
  });

  function toggleMultiply() {
    if (multiplyOn) {
      multiplyOn = false;
      if (sequence) {
        panelState.startWorkspacePlayback(sequence, revision, "assemble");
      }
      return;
    }
    multiplyOn = true;
    // Without motion there is no fade to wait for.
    if (reducedMotion()) panelState.stopWorkspacePlayback();
    else handingOver = true;
  }

  // The player stops once the tunnel covers it, so the step pictures it
  // returns to never show in between.
  function covered() {
    if (!handingOver) return;
    handingOver = false;
    if (multiplyOn) panelState.stopWorkspacePlayback();
  }
</script>

{#if showTunnel}
  <div
    class="multiply-layer"
    style:top="{top}px"
    style:bottom="{barHeight + ASSEMBLE_COMPLETE_ROW_ROOM}px"
    in:opaqueFade={{ duration: DURATION.normal }}
    out:opaqueFade={{ duration: DURATION.normal, delay: DURATION.normal }}
    onintroend={covered}
  >
    <LazyMount
      loader={() => import("./AssembleMultiplyView.svelte")}
      active
      keepAlive={false}
      debugName="AssembleMultiplyView"
      props={{
        sequence,
        count,
        oncountchange: (next: MultiplyCount) => (count = next),
      }}
    />
  </div>
{/if}

<div class="complete-row" style:bottom="{barHeight + ROW_GAP}px">
  {#if offered}
    <button
      class="complete-row-btn"
      class:active={multiplyOn}
      aria-pressed={multiplyOn}
      onclick={toggleMultiply}
    >
      <i class="fas fa-users" aria-hidden="true"></i>
      <span>{t("create_ui_assemble_multiply")}</span>
    </button>
  {/if}
  <button class="complete-row-btn" onclick={onbuildanother}>
    <i class="fas fa-plus" aria-hidden="true"></i>
    <span>{t("create_ui_build_another")}</span>
  </button>
</div>

<style>
  /* The row sits above the button bar, centred over the workspace. */
  .complete-row {
    position: absolute;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
    gap: var(--settings-spacing-sm, 8px);
    padding-inline: var(--settings-spacing-sm, 8px);
    z-index: 20;
    pointer-events: none;
  }

  .complete-row-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 24px;
    border-radius: 14px;
    border: 1.5px solid var(--theme-accent, #6366f1);
    background: color-mix(
      in srgb,
      var(--theme-accent, #6366f1) 15%,
      var(--theme-panel-bg, rgba(18, 18, 28, 0.98))
    );
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    cursor: pointer;
    pointer-events: auto;
    min-height: var(--min-touch-target, 44px);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
    transition: background var(--duration-fast) var(--ease-standard);
  }

  .complete-row-btn:hover {
    background: color-mix(
      in srgb,
      var(--theme-accent, #6366f1) 30%,
      var(--theme-panel-bg, rgba(18, 18, 28, 0.98))
    );
  }

  .complete-row-btn.active {
    background: color-mix(
      in srgb,
      var(--theme-accent, #6366f1) 45%,
      var(--theme-panel-bg, rgba(18, 18, 28, 0.98))
    );
  }

  .complete-row-btn:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 3px;
  }

  .complete-row-btn i {
    font-size: 0.85em;
  }

  /* The tunnel takes the room between the header and the row, over the step
     pictures it stands in for. */
  .multiply-layer {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 15;
    padding: var(--settings-spacing-sm, 8px);
    background: color-mix(
      in srgb,
      var(--theme-panel-bg, rgba(18, 18, 28, 0.98)) 90%,
      transparent
    );
    backdrop-filter: blur(16px);
  }

  /* Two buttons share the row on a narrow phone; longer words (German,
     Russian) keep both inside the screen. */
  @container (max-width: 420px) {
    .complete-row-btn {
      padding-inline: 14px;
      gap: 6px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .complete-row-btn {
      transition: none;
    }
  }
</style>
