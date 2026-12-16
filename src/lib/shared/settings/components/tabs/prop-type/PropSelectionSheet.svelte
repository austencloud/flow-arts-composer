<!--
  PropSelectionSheet.svelte
  Bottom drawer for selecting props.
  Uses BentoPropGrid to show all variations organized by family.

  Optional per-hand picking: pass handProps to put the Both / Left / Right
  choice at the top (HandPropToolbar).

  Live tiles: while a sequence is loaded in the app's main player, every tile
  plays it with that tile's prop (live-prop-tiles.ts). With no sequence, or
  for a visitor who asked their device for less motion, the tiles stay still.
  Parent controls which prop is selected and handles the selection callback.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { onMount, onDestroy } from "svelte";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { responsiveLayoutManager } from "#lib/shared/create/services/responsive-layout-manager.js";
  import Drawer from "#lib/shared/foundation/ui/Drawer.svelte";
  import DrawerHeader from "#lib/shared/foundation/ui/DrawerHeader.svelte";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import BentoPropGrid from "./BentoPropGrid.svelte";
  import type { PropChiralitySeam } from "./prop-chirality-seam";
  import HandPropToolbar, {
    type HandPropToolbarProps,
  } from "./HandPropToolbar.svelte";
  import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import { peekAnimationPlaybackController } from "#lib/shared/animation-engine/get-animation-playback-controller.js";
  import { LivePropTiles } from "./live-prop-tiles.js";
  import { mirrorPlayback } from "./live-prop-motion.js";

  let {
    isOpen = $bindable(false),
    selectedPropType,
    color = "blue",
    title,
    onSelect,
    handProps,
    onOpenChange,
    onclosed,
    subtitle,
    chirality,
    showColors = true,
    fanAppearance,
    onFanAppearanceChange,
  } = $props<{
    isOpen?: boolean;
    selectedPropType: PropType;
    color?: "blue" | "red";
    title?: string;
    onSelect: (propType: PropType) => void;
    /** Both / Left / Right choice at the top; omit for one shared prop. */
    handProps?: HandPropToolbarProps;
    /** Reports drawer dismissal when the owner does not use two-way binding. */
    onOpenChange?: (open: boolean) => void;
    /** After the sheet has closed, once focus can move back to the host. */
    onclosed?: () => void;
    /** The line under the title; defaults to the standard help line. */
    subtitle?: string;
    /**
     * Buugeng chirality seam, forwarded to the grid. The sheet is opened per
     * hand, so hosts pass the hand this sheet is editing and it writes that
     * hand only — blue A beside red B is the pairing that nests.
     */
    chirality?: PropChiralitySeam;
    /** The picker's own prop-colour control; see BentoPropGrid. */
    showColors?: boolean;
    /** Host-owned appearance; unset edits the global settings. */
    fanAppearance?: FanAppearance;
    onFanAppearanceChange?: (appearance: FanAppearance) => void;
  }>();

  const displayTitle = $derived(title ?? t("settings_props_select_prop"));
  const displaySubtitle = $derived(subtitle ?? t("settings_prop_sheet_help"));

  // The props are the screen: every prop on screen with its whole name and
  // nothing scrolling. The room comes from what surrounds the grid, so the
  // sheet reads its own height and steps those parts aside on short phones.
  // Under SHORT_SHEET the help line goes and the hand row turns compact;
  // under TALL_SHEET the colours are one button beside the Styles button,
  // and above it the full colour block sits under the grid.
  const SHORT_SHEET = 700;
  const TALL_SHEET = 860;
  let sheetHeight = $state(0);
  const shortSheet = $derived(sheetHeight > 0 && sheetHeight < SHORT_SHEET);
  const colorsInline = $derived(sheetHeight > 0 && sheetHeight < TALL_SHEET);

  // The close can come from the sheet (X, backdrop, Escape, drag) or from a
  // host that turns isOpen off; either way the host hears it once.
  let wasOpen = false;
  $effect(() => {
    const open = isOpen;
    if (wasOpen && !open) onclosed?.();
    wasOpen = open;
  });

  // Desktop (side-by-side layout, i.e. nav sidebar present) opens the picker as
  // a full-height RIGHT side drawer instead of a bottom sheet — matches the
  // inbox/messages drawer for consistency. On mobile/narrow viewports it stays
  // a bottom sheet (the iOS full-height fix lives in the [data-placement="bottom"]
  // CSS override below). Driven directly off the layout manager rather than
  // Drawer's respectLayoutMode, which would also tag the overlay with
  // side-by-side-layout and clamp the backdrop to the right half.
  let isSideBySide = $state(false);
  let isDrilled = $state(false);
  let layoutUnsubscribe: (() => void) | null = null;

  onMount(() => {
    isSideBySide = responsiveLayoutManager.shouldUseSideBySideLayout();
    layoutUnsubscribe = responsiveLayoutManager.onLayoutChange(() => {
      isSideBySide = responsiveLayoutManager.shouldUseSideBySideLayout();
    });
  });

  onDestroy(() => layoutUnsubscribe?.());

  const placement = $derived(isSideBySide ? "right" : "bottom");

  // Whether the tiles play: decided as the sheet opens, so the layout is
  // settled before the sheet slides in rather than jumping once it has.
  const reducedMotion =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  const live = $derived(
    isOpen &&
      !reducedMotion &&
      (peekAnimationPlaybackController()?.getMirror() ?? null) !== null
  );
  // A short bottom sheet whose tiles play folds its header into the grid's
  // Colors and Styles row (Wren's call, 2026-12-12): about 60 px more for
  // the tiles, which need more room moving than standing still.
  const folded = $derived(
    live && shortSheet && !isDrilled && placement === "bottom"
  );
  // A styles or details page folds too: its back bar takes the close button
  // and the header above it goes (Austen, 2026-12-15).
  const foldedDrill = $derived(
    live && shortSheet && isDrilled && placement === "bottom"
  );

  let contentEl = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (!live || !contentEl) return;
    const playback = peekAnimationPlaybackController();
    if (!playback) return;
    const source = mirrorPlayback(playback);
    const tiles = new LivePropTiles({
      scope: contentEl,
      motion: source.motion,
      samples: source.samples,
      hands: () =>
        handProps
          ? {
              hand: handProps.hand,
              left: handProps.leftPropType,
              right: handProps.rightPropType,
            }
          : null,
      // The host's seam says how each hand's Buugeng is flipped; the sheet
      // never reads the setting itself (prop-chirality-picker-contract).
      flips: () => {
        const states = [...(chirality?.hands ?? []), chirality?.partner];
        const flipped = (hand: "left" | "right") =>
          states.find((state) => state?.hand === hand)?.flipped ?? false;
        return { left: flipped("left"), right: flipped("right") };
      },
    });
    tiles.start();
    // Test pages read its drawing time (/test/live-prop-picker).
    if (import.meta.env.DEV) {
      (globalThis as { __liveTiles?: LivePropTiles }).__liveTiles = tiles;
    }
    return () => tiles.stop();
  });

  function setOpen(open: boolean) {
    if (!open) isDrilled = false;
    if (isOpen === open) return;
    isOpen = open;
    onOpenChange?.(open);
  }

  function handlePropSelect(propType: PropType) {
    const hapticService = getHapticFeedback();
    hapticService?.trigger("selection");
    // Selection updates the live prop preview while the picker stays available
    // for comparison. Closing is always a separate action: backdrop, X,
    // Escape, or drag-dismiss.
    onSelect(propType);
  }

  function handleClose() {
    const hapticService = getHapticFeedback();
    hapticService?.trigger("selection");
    setOpen(false);
  }
</script>

<!-- The folded header: the sheet's title, and its close button and hand row
     after the grid's Colors and Styles buttons. -->
{#snippet foldedTitle()}
  <h2 class="folded-title">{displayTitle}</h2>
{/snippet}
{#snippet foldedClose()}
  <button
    type="button"
    class="folded-close"
    aria-label={t("action_close")}
    onclick={handleClose}
  >
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  </button>
{/snippet}
{#snippet foldedEnd()}
  {@render foldedClose()}
  {#if handProps}
    <div class="folded-hands">
      <HandPropToolbar {handProps} compact />
    </div>
  {/if}
{/snippet}

<Drawer
  {isOpen}
  {placement}
  closeOnBackdrop={true}
  closeOnEscape={true}
  dismissible={true}
  showHandle={true}
  ariaLabel={displayTitle}
  class="prop-selection-drawer"
  onOpenChange={(open) => {
    if (!open) setOpen(false);
  }}
>
  <div
    class="sheet-content"
    bind:clientHeight={sheetHeight}
    bind:this={contentEl}
  >
    {#if !folded && !foldedDrill}
      <DrawerHeader
        title={displayTitle}
        subtitle={shortSheet ? undefined : displaySubtitle}
        onClose={handleClose}
      />
    {/if}

    <div class="picker-body" class:folded={folded || foldedDrill}>
      {#if !isDrilled && handProps && !folded}
        <div
          class="picker-toolbar"
          class:compact={shortSheet}
          transition:growFade={{ axis: "y" }}
        >
          <HandPropToolbar {handProps} compact={shortSheet} />
        </div>
      {/if}

      <BentoPropGrid
        {selectedPropType}
        previewHand={handProps?.hand === "left" || handProps?.hand === "right"
          ? handProps.hand
          : undefined}
        alsoSelectedPropType={handProps?.hand === "both" &&
        handProps.leftPropType !== handProps.rightPropType
          ? handProps.rightPropType
          : null}
        {color}
        title={displayTitle}
        variant="inline"
        flat
        scrollMode="internal"
        fill
        wholeNames
        {colorsInline}
        colorsBelow={!colorsInline}
        isActive={isOpen}
        onDrillChange={(drilled) => (isDrilled = drilled)}
        onSelect={handlePropSelect}
        {chirality}
        {showColors}
        {fanAppearance}
        {onFanAppearanceChange}
        leadHeaded={folded}
        leadStart={folded ? foldedTitle : undefined}
        leadEnd={folded ? foldedEnd : undefined}
        drillEnd={foldedDrill ? foldedClose : undefined}
      />
    </div>
  </div>
</Drawer>

<style>
  .picker-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  /* Bottom drawer sizing. Drawer.css caps the sheet at --sheet-max-width and
     centers it with auto margins (no transform, so drag is unaffected). */
  :global(.prop-selection-drawer[data-placement="bottom"]) {
    /* DEFINITE height, not fit-content. BentoPropGrid's .grid-scroll is a
       flex:1 + overflow:auto region; under an indefinite (fit-content) parent
       iOS WebKit collapses it to its 0 min-size when computing the intrinsic
       height, so the sheet lands at the min-height floor (~half screen) while
       Blink/Android grows to full. A definite height removes the intrinsic-size
       step entirely, so both engines render the same.
       calc(100dvh - safe-area-top): iOS tucks under the notch; on Android the
       top inset is ~0 so it stays pinned to the top (matches the Fold). */
    height: 100vh;
    height: calc(100dvh - var(--safe-top));
    --sheet-max-width: 480px;
    border-radius: var(--sheet-radius-large, 20px)
      var(--sheet-radius-large, 20px) 0 0;
  }

  /* Desktop side drawer: full-height right panel (matches the inbox/messages
     drawer). Wide enough for the grid's six-column layout, so every prop is
     on screen at laptop height instead of behind a scrollbar. Height comes
     from Drawer's right-placement rules (top:0/bottom:0). */
  :global(.prop-selection-drawer[data-placement="right"]) {
    --sheet-width: min(800px, 92vw);
  }

  :global(.prop-selection-drawer) {
    /* Theme panel colors are intentionally translucent on animated canvases.
       A picker needs an opaque reading surface, so keep the active theme wash
       while painting it over the shared solid drawer floor. */
    --sheet-bg:
      linear-gradient(
        var(--theme-panel-bg, rgb(15, 15, 20)),
        var(--theme-panel-bg, rgb(15, 15, 20))
      ),
      var(--sheet-bg-solid, rgb(15, 15, 20));
    --sheet-filter: none;
  }

  /* Content - fills drawer */
  .sheet-content {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 0;
  }

  /* The folded header sits in the grid's lead row; the sheet's top gap stands
     in for the header's padding. */
  .picker-body.folded {
    padding-top: 12px;
  }
  .folded-title {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--theme-text);
    font-size: var(--font-size-lg, 1.125rem);
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The same round close button as DrawerHeader's. */
  .folded-close {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.15));
    border-radius: 50%;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    cursor: pointer;
  }
  .folded-close:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.08));
    color: var(--theme-text, white);
  }
  .folded-close:focus-visible {
    outline: 2px solid var(--theme-accent, #3b82f6);
    outline-offset: 2px;
  }
  .folded-hands {
    flex: 1 0 100%;
  }

  .picker-toolbar {
    flex-shrink: 0;
    padding: 4px 2px 0;
  }
  /* The compact row has no inset of its own; match the grid's. */
  .picker-toolbar.compact {
    padding: 4px 16px 8px;
  }
</style>
