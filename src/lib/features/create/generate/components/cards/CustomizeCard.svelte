<!--
CustomizeCard.svelte - Single card absorbing Style and Start/End
Shows the settings that actually differ from this surface's baseline, capped
to three rows. Click opens the expanded overlay.
(Rhythm was removed pending a finished rhythm-preset design.)
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import type {
    CustomizeOverlayProps,
    StartEndOptions,
    PanelCoordinationState,
  } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
  import { onMount, getContext, untrack } from "svelte";
  import { customizeOverlayWasOpen } from "#lib/shared/create/state/customize-overlay-hmr.js";
  import { tryGetCreateModuleContext } from "../../../shared/context/create-module-context";
  import { morphGenerateCard } from "../../shared/services/generate-card-morph";
  import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { whenMotionSettled } from "#lib/shared/foundation/utils/background-scheduling.js";
  import CardHeader from "./shared/CardHeader.svelte";
  import {
    buildCustomizeSummary,
    capSummaryFacts,
    summaryRowBudget,
    PRODUCTION_STYLE_BASELINE,
    type CustomizeStyleBaseline,
  } from "./customize-summary";

  let {
    constraintPreset,
    handPathMode,
    motionTypeFilter,
    startEndOptions,
    level = 3,
    gridMode = GridMode.DIAMOND,
    isFreeformMode = true,
    styleBaseline = PRODUCTION_STYLE_BASELINE,
    onConstraintPresetChange,
    onHandPathModeChange,
    onMotionTypeFilterChange,
    onStartEndChange,
    onResetAll = null,
    color = "linear-gradient(135deg, #06b6d4 0%, #0891b2 50%, #0e7490 100%)",
    shadowColor = "190deg 75% 50%",
    cardIndex = 0,
    headerFontSize = "var(--font-size-compact, 12px)",
  } = $props<{
    constraintPreset: "smooth" | "mixed" | "choppy";
    handPathMode: "smooth" | "mixed" | "choppy";
    motionTypeFilter: "no-dash" | "prefer-dash" | null;
    startEndOptions?: StartEndOptions;
    level?: number;
    gridMode?: GridMode;
    isFreeformMode?: boolean;
    /**
     * What "untouched" means on THIS surface. The public Composer demo opens
     * on its own recipe, so without this it would report two changes the
     * visitor never made.
     */
    styleBaseline?: CustomizeStyleBaseline;
    onConstraintPresetChange: (v: "smooth" | "mixed" | "choppy") => void;
    onHandPathModeChange: (v: "smooth" | "mixed" | "choppy") => void;
    onMotionTypeFilterChange: (v: "no-dash" | "mixed" | "prefer-dash") => void;
    onStartEndChange?: (options: StartEndOptions) => void;
    onResetAll?: (() => void) | null;
    color?: string;
    shadowColor?: string;
    cardIndex?: number;
    headerFontSize?: string;
  }>();

  let hapticService: HapticFeedback | null = $state(null);
  const panelState = getContext<PanelCoordinationState>("panelState");

  // Once primed, keep the stage's closed panel current: a grid change made
  // here redraws its tiles now, while nothing is animating, not on the next
  // open.
  let primed = $state(false);
  $effect(() => {
    if (primed) panelState?.primeCustomizeOverlay?.(overlayProps());
  });

  // The Level strip stays usable beside the open panel, and the level decides
  // which start orientations the panel offers, so a level change reaches the
  // open panel too, with the orientations the change brought into range.
  let lastLevel = untrack(() => level);
  $effect(() => {
    const next = level;
    if (next === lastLevel) return;
    lastLevel = next;
    untrack(() => panelState?.refreshCustomizeOverlay?.(overlayProps()));
  });

  onMount(() => {
    hapticService = getHapticFeedback();

    // Put the overlay back after a hot reload (development only). The card is
    // the only place that holds the live settings and their change callbacks,
    // so reopening from here hands the overlay working controls rather than the
    // stale snapshot the previous state object was holding when Vite replaced it.
    if (customizeOverlayWasOpen() && !panelState?.isCustomizeOverlayOpen) {
      openOverlay();
    }
  });

  // Let the stage build the panel while the page is idle, so its thirty-two
  // pictographs are not built inside the first tap's morph. Arriving from the
  // Create board, the first idle moment falls inside the crossfade onto this
  // panel, so the build waits until that fade has finished. An idle moment can
  // also fall between the frames of another card's morph, so it waits for that
  // too.
  const methodEntry = tryGetCreateModuleContext()?.methodEntry;
  $effect(() => {
    if (primed || methodEntry?.arriving) return;
    let cancelled = false;
    const prime = () => {
      void whenMotionSettled().then(() => {
        if (!cancelled) primed = true;
      });
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prime, { timeout: 4000 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const id = window.setTimeout(prime, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  });

  // One pass answers both questions: is anything non-default, and what is it.
  // isDefault comes straight from the fact list, so the word "Default" can
  // never disagree with the rows underneath it.
  const summary = $derived(
    buildCustomizeSummary(
      {
        constraintPreset,
        handPathMode,
        motionTypeFilter,
        startEndOptions,
        gridMode,
      },
      styleBaseline
    )
  );

  // What fits on THIS card. The grid squeezes this row hardest — at 375x667
  // the card is 64px tall with a 28px summary band, room for one row — so the
  // budget is measured rather than fixed at three. The full list still reaches
  // the accessible name either way.
  // Read from the resize observer rather than `bind:clientHeight`, which also
  // reads the height synchronously as the card mounts and forces a layout of
  // the whole half-built Generate panel. The observer reports before the first
  // paint, and the button has no border, so its border box is its client box.
  let cardBox = $state<readonly ResizeObserverSize[]>();
  const cardHeight = $derived(Math.round(cardBox?.[0]?.blockSize ?? 0));
  const summaryLines = $derived(
    capSummaryFacts(summary.facts, summaryRowBudget(cardHeight))
  );

  function handleClick() {
    hapticService?.trigger("selection");
    morphGenerateCard("customize", openOverlay);
  }

  function openOverlay() {
    panelState?.openCustomizeOverlay?.(overlayProps());
  }

  function overlayProps(): CustomizeOverlayProps {
    return {
      constraintPreset,
      handPathMode,
      motionTypeFilter,
      startEndOptions: startEndOptions ?? null,
      level,
      gridMode,
      isFreeformMode,
      styleBaseline,
      onConstraintPresetChange,
      onHandPathModeChange,
      onMotionTypeFilterChange,
      onStartEndChange: onStartEndChange ?? null,
      onResetAll: onResetAll ?? null,
    };
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleClick();
    }
  }
</script>

<button
  class="customize-card"
  style="--card-color: {color}; --shadow-color: {shadowColor}; --card-index: {cardIndex};"
  bind:borderBoxSize={cardBox}
  onclick={handleClick}
  onkeydown={handleKeydown}
  aria-label={t("create_ui_customize_card_label", {
    summary: summary.accessibleSummary,
  })}
>
  <CardHeader title={t("create_ui_customize")} {headerFontSize} />
  {#if summary.isDefault}
    <div class="card-value">{t("create_ui_default")}</div>
  {:else}
    <div class="card-summary" data-rows={summaryLines.length}>
      {#each summaryLines as line}
        <span class="summary-line">{line}</span>
      {/each}
    </div>
  {/if}
</button>

<style>
  .customize-card {
    container-type: size;
    container-name: customize-card;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 100%;
    min-height: 0;
    min-width: 0;
    padding: clamp(6px, 2cqh, 12px) clamp(4px, 1.5cqw, 8px);
    border-radius: 16px;
    background: var(--card-color);
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    cursor: pointer;
    color: white;
    text-align: center;
    border: none;
    font-family: inherit;

    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.12),
      0 1px 2px hsl(var(--shadow-color) / 0.15),
      0 2px 4px hsl(var(--shadow-color) / 0.12),
      0 4px 8px hsl(var(--shadow-color) / 0.1),
      inset 0 1px 0 var(--theme-stroke);

    /* Only what hover and press change. `all` also eased the container-unit
       padding, so every resize of the panel re-laid the grid out each frame. */
    transition:
      transform var(--duration-emphasis) var(--ease-standard),
      box-shadow var(--duration-emphasis) var(--ease-standard),
      filter var(--duration-emphasis) var(--ease-standard);
  }

  /* Glossy sheen */
  .customize-card::after {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 60%;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--theme-text) 30%, transparent) 0%,
      color-mix(in srgb, var(--theme-text) 15%, transparent) 40%,
      color-mix(in srgb, var(--theme-text) 5%, transparent) 70%,
      transparent 100%
    );
    border-radius: 16px 16px 0 0;
    pointer-events: none;
    z-index: 1;
  }

  @media (hover: hover) {
    .customize-card:hover {
      transform: translateY(-2px);
      filter: brightness(1.08);
      box-shadow:
        0 2px 4px hsl(var(--shadow-color) / 0.12),
        0 4px 8px hsl(var(--shadow-color) / 0.1),
        0 8px 16px hsl(var(--shadow-color) / 0.08),
        0 16px 24px hsl(var(--shadow-color) / 0.06),
        0 0 40px hsl(var(--shadow-color) / 0.25);
    }
  }

  .customize-card:active {
    transform: translateY(0) scale(0.98);
    transition:
      transform var(--duration-instant) var(--ease-standard),
      box-shadow var(--duration-instant) var(--ease-standard),
      filter var(--duration-instant) var(--ease-standard);
  }

  .card-value {
    font-size: var(--card-text-size);
    font-weight: var(--card-text-weight);
    letter-spacing: var(--card-text-spacing);
    text-shadow: var(--card-text-shadow);
    color: white;
    text-align: center;
    line-height: 1.1;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    /* A two-word value ("По умолчанию") wraps at the space instead of running
       past the card; a single long word still never leaves it. */
    white-space: normal;
    text-wrap: balance;
    overflow-wrap: break-word;
    min-width: 0;
    width: 100%;
    margin: clamp(2px, 0.5cqh, 4px) 0;
    position: relative;
    z-index: 2;
  }

  /* Same flexible middle band as .card-value, so switching between Default and
     a summary never resizes the card. overflow:hidden is the backstop — the
     grid and card wrappers keep overflow visible for popovers, so the text has
     to contain itself. */
  .card-summary {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: clamp(1px, 0.5cqh, 4px);
    flex: 1;
    min-height: 0;
    width: 100%;
    overflow: hidden;
    margin: clamp(2px, 0.5cqh, 4px) 0;
    position: relative;
    z-index: 2;
  }

  .summary-line {
    font-size: var(--card-text-size);
    font-weight: var(--card-text-weight);
    letter-spacing: var(--card-text-spacing);
    color: white;
    text-shadow: var(--card-text-shadow);
    /* overflow:hidden drives the ellipsis, and it clips vertically too — 1.1
       leading is tighter than the font's ink box, so descenders were being
       shaved off "Props: Choppy". */
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  /* Scale down as rows stack, as a fraction of the shared card text size
     rather than the card's own width: the desktop grid is capped at 750px, so
     a cqw ramp would freeze at ~10px while every sibling card's value grew to
     30px at 4K. The LOOP card's long-label tiers use the same two fractions,
     so the pair reads as siblings. */
  .card-summary[data-rows="2"] .summary-line {
    font-size: clamp(
      15px,
      calc(var(--card-text-size, clamp(16px, 2.2vmin, 30px)) * 0.62),
      22px
    );
    font-weight: 600;
    letter-spacing: 0;
  }

  /* The floors matter: the base size is vmin-driven, so a short viewport
     (1440x900) would otherwise put three rows at ~10px inside a band with
     95px of room. */
  .card-summary[data-rows="3"] .summary-line {
    font-size: clamp(
      13px,
      calc(var(--card-text-size, clamp(16px, 2.2vmin, 30px)) * 0.5),
      16px
    );
    font-weight: 600;
    letter-spacing: 0;
  }

  .customize-card:focus-visible {
    outline: 2px solid var(--theme-stroke-strong);
    outline-offset: 3px;
  }

  @media (prefers-reduced-motion: reduce) {
    .customize-card {
      transition: none;
    }
  }
</style>
