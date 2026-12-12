<!--
  BrowseToolbar - Unified sort choice + search + result count + optional source toggle.
  Replaces both SequenceTopBarControls (gallery) and PickerToolbar (picker).

  Layout (left to right):
  1. Source toggle (if showSourceToggle && engine.canSwitchSource)
  2. Sort choice — every order as a visible button
  3. ExpandableSearchBar
  4. Result count (right-aligned, tabular-nums)
-->
<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { formatNumber } from "#lib/shared/i18n/i18n-formatters.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { localizeFilterChip, showsMandalaStill } from "./localize-filter-chip";
  import type { Snippet } from "svelte";
  import type { BrowseEngine } from "../engine/types";
  import { BrowseSortMethod } from "#lib/shared/browse/domain/enums/browse-enums.js";
  import SortChoice from "#lib/features/browse/shared/components/SortChoice.svelte";
  import BrowseFiltersPill from "./BrowseFiltersPill.svelte";
  import BrowseZoomControl from "./BrowseZoomControl.svelte";
  import { browseSortOptions } from "./browse-sort-options";
  import ExpandableSearchBar from "#lib/shared/browse/components/ExpandableSearchBar.svelte";
  import LevelFilterChip from "#lib/shared/browse/components/filter-chips/LevelFilterChip.svelte";
  import FavoritesFilterChip from "#lib/shared/browse/components/filter-chips/FavoritesFilterChip.svelte";
  import LengthFilterChip from "#lib/shared/browse/components/filter-chips/LengthFilterChip.svelte";
  import LOOPFilterChip from "#lib/shared/browse/components/filter-chips/LOOPFilterChip.svelte";
  import FilterChipBase from "#lib/shared/browse/components/filter-chips/FilterChipBase.svelte";
  import MandalaFilterStill from "#lib/shared/browse/components/filter-chips/MandalaFilterStill.svelte";
  import { BrowseFilterType } from "#lib/shared/persistence/domain/enums/filtering-enums.js";
  import type { SequenceSource } from "../engine/types";
  // Every mutation below changes the visible result set. Routed through the one
  // morph seam so the grid rearranges instead of blinking wherever a host has
  // declared a live results grid (the gallery split pane today); inert
  // everywhere else — see shared/transitions/results-morph.
  import { withResultsMorph } from "#lib/shared/transitions/results-morph.js";

  interface Props {
    engine: BrowseEngine;
    showSourceToggle?: boolean;
    /** Renders a leading back pill (e.g. "← Start here") inside the toolbar —
     * keeps the back affordance without spending a whole band on it. */
    onBack?: () => void;
    backLabel?: string;
    /** Hide the inline search (host provides its own entry point, e.g. the
     * drill front door's search field). */
    hideSearch?: boolean;
    /** Bottom-sheet filter pattern: renders a Filters pill (with active-count
     * badge) and hides the inline selector chips — the sheet owns them. */
    onOpenFilters?: () => void;
    /** The host already owns a complete filter surface (the gallery split
     * pane's left column), so the inline selector chips would be a second,
     * contradicting copy of it. Sort, zoom and the count stay. */
    hideFilterChips?: boolean;
    /** Enters multi-selection mode. Kept host-owned because only personal
     * library surfaces can file a selection into collections. */
    onEnterSelection?: () => void;
    /** Names the host pool's own order and offers it as a sort option (e.g.
     * "Collection order"). Omit and no Curated option appears. */
    curatedSortLabel?: string;
    /** Panel is the original self-contained strip. Embedded lets a host page
     * supply the surrounding surface while this component keeps the controls. */
    variant?: "panel" | "embedded";
    /** Host-visible total for contextual counts such as "10 of 15 shown". */
    resultTotal?: number;
    /** One-row chrome (BrowsePanel at 900px+): the applied-filter chips,
     * rendered beside the Filters pill instead of on a band of their own.
     * Takes the row's slack, so everything after it sits at the right. */
    inlineChips?: Snippet;
    /** One-row chrome: controls that join Select and zoom at the right end
     * (the prop viewing control). */
    trailing?: Snippet;
  }

  let {
    engine,
    showSourceToggle = false,
    onBack,
    backLabel,
    hideSearch = false,
    onOpenFilters,
    hideFilterChips = false,
    onEnterSelection,
    curatedSortLabel,
    variant = "panel",
    resultTotal,
    inlineChips,
    trailing,
  }: Props = $props();

  const effectiveBackLabel = $derived(backLabel ?? t("browse_ui_start_here"));

  // While the pool loads or a filter is still working out its answer, the
  // count is not an answer yet: an ellipsis holds its place instead of "0".
  const countPending = $derived(engine.isLoading || engine.isResolvingFilters);

  // Sort choice

  const isHandsMode = $derived(engine.viewMode.subject === "hands");

  const visibleSortOptions = $derived(
    browseSortOptions({
      handsMode: isHandsMode,
      curatedLabel: curatedSortLabel,
    })
  );

  function handleSortSelect(method: BrowseSortMethod) {
    withResultsMorph(() => engine.setSort(method, engine.sortDirection));
  }

  // Inline filter state (wide screens only — mirrors BrowseFilterBar)

  const activeLevel = $derived.by(() => {
    const f = engine.activeFilters.get("difficulty");
    return f ? (f.value as number) : null;
  });

  const isFavoritesActive = $derived(engine.activeFilters.has("favorites"));

  const activeLength = $derived.by(() => {
    const f = engine.activeFilters.get("length");
    return f && !f.locked ? (f.value as number) : null;
  });

  const hasLengthConstraint = $derived.by(() => {
    const f = engine.activeFilters.get("length");
    return f?.locked ?? false;
  });

  function handleLevelSelect(level: number | null) {
    withResultsMorph(() => {
      if (level == null) engine.removeFilter("difficulty");
      else
        engine.addFilter(
          BrowseFilterType.DIFFICULTY,
          level,
          t("browse_audit_level_number", { level }),
          "var(--semantic-info)"
        );
    });
  }

  function handleFavoritesToggle(active: boolean) {
    withResultsMorph(() => {
      if (active)
        engine.addFilter(
          BrowseFilterType.FAVORITES,
          true,
          "Favorites",
          "#ec4899"
        );
      else engine.removeFilter("favorites");
    });
  }

  function handleLengthSelect(length: number | null) {
    withResultsMorph(() => {
      if (length == null) engine.removeFilter("length");
      else
        engine.addFilter(
          BrowseFilterType.LENGTH,
          length,
          `${length} steps`,
          "#f59e0b"
        );
    });
  }

  // Loop filters live under composite keys ("cap_type:<value>") so several can
  // stack — find by type, not by key. The dropdown shows the first (its
  // single-select semantics replace all loop filters on change).
  const activeLoopComponent = $derived.by(() => {
    for (const f of engine.activeFilters.values()) {
      if (f.type === BrowseFilterType.LOOP_TYPE && !f.locked)
        return f.value as string;
    }
    return null;
  });

  const LOOP_FILTER_COLORS: Record<string, string> = {
    "component:rotated_halved": "#36c3ff",
    "component:rotated_quartered": "#36c3ff",
    "component:mirrored": "#6F2DA8",
    "component:flipped": "#6F2DA8",
    "component:swapped": "#2ecc71",
    "component:inverted": "#eb7d00",
    "component:rewound": "#00bcd4",
  };

  function handleLoopSelect(value: string | null) {
    // removeFilter("cap_type") clears ALL stacked loop filters (prefix-aware) —
    // the dropdown is single-select, so a new pick replaces the whole stack.
    withResultsMorph(() => {
      if (value == null) engine.removeFilter("cap_type");
      else {
        engine.removeFilter("cap_type");
        const label = value.startsWith("component:")
          ? value
              .slice("component:".length)
              .replace(/_/g, " ")
              .replace(/\b\w/g, (c) => c.toUpperCase())
          : value;
        engine.addFilter(
          BrowseFilterType.LOOP_TYPE,
          value,
          label,
          LOOP_FILTER_COLORS[value] ?? "#8b5cf6"
        );
      }
    });
  }

  // Active filters the selector chips don't cover (drill picks: letter,
  // position, owner, recent…) plus locked constraints — rendered as
  // dismissible chips inline, mirroring BrowseFilterBar's merged row.
  const SELECTOR_TYPES = new Set([
    "difficulty",
    "favorites",
    "length",
    "cap_type",
  ]);
  const extraChips = $derived(
    engine.allFilterChips.filter(
      (chip) => chip.locked || !SELECTOR_TYPES.has(String(chip.type))
    )
  );

  function handleDismissChip(typeKey: string) {
    withResultsMorph(() => engine.removeFilter(typeKey));
  }

  function handleClearAll() {
    withResultsMorph(() => engine.clearUserFilters());
  }

  // ---------------------------------------------------------------------------
  // Source toggle
  // ---------------------------------------------------------------------------

  async function handleSourceChange(source: SequenceSource) {
    await engine.setSource(source);
  }
</script>

<div class="browse-toolbar" class:embedded={variant === "embedded"}>
  <!-- 0. Leading back pill -->
  {#if onBack}
    <button
      type="button"
      class="back-pill"
      onclick={onBack}
      aria-label={effectiveBackLabel}
    >
      <i class={actionIconClass("back")} aria-hidden="true"></i>
      <span class="back-pill-label">{effectiveBackLabel}</span>
    </button>
  {/if}

  <!-- 1. Source toggle -->
  {#if showSourceToggle && engine.canSwitchSource}
    <div
      class="source-toggle"
      role="group"
      aria-label={t("browse_ui_sequence_source")}
    >
      <button
        type="button"
        class="source-btn"
        class:active={engine.source === "community"}
        onclick={() => handleSourceChange("community")}
        aria-pressed={engine.source === "community"}
      >
        {t("browse_audit_community")}
      </button>
      <button
        type="button"
        class="source-btn"
        class:active={engine.source === "my-library"}
        onclick={() => handleSourceChange("my-library")}
        aria-pressed={engine.source === "my-library"}
      >
        {t("browse_audit_my_library")}
      </button>
    </div>
  {/if}

  <!-- 3. Sort choice -->
  <SortChoice
    options={visibleSortOptions}
    currentMethod={engine.sortMethod}
    onSortChange={handleSortSelect}
  />

  <!-- 3b. Filters pill (bottom-sheet pattern) -->
  {#if onOpenFilters}
    <BrowseFiltersPill {engine} onOpen={onOpenFilters} />
  {/if}

  <!-- 3b. Applied chips beside the Filters pill (one-row chrome) -->
  {#if inlineChips}
    <div class="applied-slot">{@render inlineChips()}</div>
  {/if}

  <!-- 4. Inline filter chips (wide screens only; sheet pattern replaces them) -->
  {#if !onOpenFilters && !hideFilterChips}
    <span class="toolbar-divider" aria-hidden="true"></span>
    <div
      class="inline-filters"
      role="toolbar"
      aria-label={t("browse_ui_filter_options")}
    >
      {#if !isHandsMode}
        <LevelFilterChip
          {activeLevel}
          availableLevels={engine.availableLevels}
          onSelect={handleLevelSelect}
          getFilteredCount={engine.getFilteredCount.bind(engine)}
        />
      {/if}
      <FavoritesFilterChip
        active={isFavoritesActive}
        onToggle={handleFavoritesToggle}
      />
      {#if !hasLengthConstraint}
        <LengthFilterChip
          {activeLength}
          availableLengths={engine.availableLengths as number[]}
          onSelect={handleLengthSelect}
          getFilteredCount={engine.getFilteredCount.bind(engine)}
        />
      {/if}
      <LOOPFilterChip
        activeValue={activeLoopComponent}
        loopTypeCounts={engine.loopTypeCounts}
        onSelect={handleLoopSelect}
      />

      <!-- Keyed by map key, not type — stacked loop filters share a type. -->
      {#each extraChips as chip (chip.key)}
        <span class="active-chip" style="--chip-color: {chip.chipColor};">
          {#if chip.locked}
            <i class="fas fa-lock chip-lock" aria-hidden="true"></i>
          {/if}
          {#if showsMandalaStill(chip)}
            <MandalaFilterStill value={chip.value} />
            <span class="sr-only">{localizeFilterChip(chip)}</span>
          {:else}
            <span class="chip-label">{localizeFilterChip(chip)}</span>
          {/if}
          {#if !chip.locked}
            <button
              class="chip-dismiss"
              type="button"
              aria-label={t("browse_audit_remove_filter", {
                filter: localizeFilterChip(chip),
              })}
              onclick={(e) => {
                e.stopPropagation();
                handleDismissChip(chip.key);
              }}
            >
              <i class="fas fa-times" aria-hidden="true"></i>
            </button>
          {/if}
        </span>
      {/each}

      {#if engine.hasActiveFilters}
        <button
          class="clear-all-btn"
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            handleClearAll();
          }}
        >
          {t("browse_clear_all")}
        </button>
      {/if}
    </div>
  {/if}

  <!-- 4a. Right-hand group (one-row chrome): viewing control, then Select
       and zoom below. The slot's auto margin pushes the group to the end. -->
  {#if trailing}
    <div class="trailing-slot">{@render trailing()}</div>
  {/if}

  {#if onEnterSelection}
    <FilterChipBase
      label={t("browse_ui_select")}
      icon="fas fa-circle-check"
      mode="action"
      size="sm"
      onclick={onEnterSelection}
    />
  {/if}

  <!-- 4b. Grid zoom (fine pointers only) -->
  <BrowseZoomControl {engine} />

  <!-- 5. ExpandableSearchBar -->
  {#if !hideSearch}
    <div class="search-slot">
      <ExpandableSearchBar
        onSearch={(q) => withResultsMorph(() => engine.setSearch(q))}
        value={engine.searchQuery}
        placeholder={t("browse_ui_search_sequences")}
        expansionAnchor="end"
      />
    </div>
  {/if}

  <!-- 6. Result count (word drops on narrow screens, number stays).
       Sheet-pattern hosts carry the count inside the Filters pill instead. -->
  {#if !onOpenFilters}
    <span class="result-count" aria-live="polite" aria-atomic="true">
      {#if resultTotal !== undefined && resultTotal !== engine.resultCount}
        {t("browse_verified_results_shown", {
          count: formatNumber(engine.resultCount),
          total: formatNumber(resultTotal),
        })}
      {:else}
        <span class="count-number"
          >{countPending ? "…" : formatNumber(engine.resultCount)}</span
        >{engine.isLibraryComplete || countPending ? "" : "+"}<span
          class="result-count-word"
          >&nbsp;{t(
            engine.resultCount === 1 && !countPending
              ? "browse_audit_sequence"
              : "browse_audit_sequences"
          )}</span
        >
      {/if}
    </span>
  {/if}
</div>

<style>
  .browse-toolbar {
    display: flex;
    align-items: center;
    gap: var(--spacing-sm, 8px);
    padding: var(--spacing-sm, 8px) var(--spacing-md, 16px);
    background: var(--theme-panel-bg);
    width: 100%;
    min-height: var(--min-touch-target, 48px);
  }

  /* Collection details already provide the page surface. Leaving the toolbar
     transparent keeps it in the title/grid rhythm instead of drawing a dark
     rectangle across the entire canvas. The controls remain real card
     surfaces, and the divider is the only boundary the row needs. */
  .browse-toolbar.embedded {
    padding: var(--spacing-sm, 8px) var(--spacing-lg, 24px)
      var(--spacing-md, 16px);
    background: transparent;
    border-bottom: 1px solid
      color-mix(in srgb, var(--theme-stroke) 72%, transparent);
  }

  .browse-toolbar.embedded .search-slot {
    flex: 0 0 auto;
  }

  .browse-toolbar.embedded .result-count {
    margin-left: 0;
    padding-inline: var(--spacing-xs, 4px);
    font-weight: 600;
  }

  .back-pill {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 12px;
    min-height: var(--min-touch-target, 48px);
    background: transparent;
    border: 1px solid var(--theme-stroke);
    border-radius: 999px;
    color: var(--theme-text);
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard);
  }

  .back-pill:hover {
    border-color: var(--theme-accent);
    background: color-mix(in srgb, var(--theme-accent) 8%, transparent);
  }

  .back-pill:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  /* ---- Source toggle ---- */
  .source-toggle {
    display: flex;
    align-items: center;
    background: var(--theme-card-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: var(--border-radius-md, 10px);
    padding: 2px;
    gap: 2px;
    flex-shrink: 0;
  }

  .source-btn {
    padding: 0 var(--spacing-sm, 8px);
    height: calc(var(--min-touch-target, 48px) - 8px);
    min-height: 32px;
    background: transparent;
    border: none;
    border-radius: var(--border-radius-sm, 6px);
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  /* Touch screens get the full target. The 36px button is a mouse size; on a
     phone it sat under the 44px floor while every neighbour met it. */
  @media (pointer: coarse) {
    .source-btn {
      height: var(--min-touch-target, 44px);
    }
  }

  .source-btn:hover {
    color: var(--theme-text);
  }

  .source-btn.active {
    background: var(--theme-accent);
    color: #fff;
  }

  .source-btn:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 1px;
  }

  /* ---- Inline filters (wide only) ---- */
  .inline-filters {
    display: none;
    align-items: center;
    gap: var(--spacing-sm, 8px);
    flex-shrink: 1;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .inline-filters::-webkit-scrollbar {
    display: none;
  }

  .inline-filters :global(button),
  .inline-filters :global(.filter-chip) {
    flex-shrink: 0;
  }

  .toolbar-divider {
    display: none;
    width: 1px;
    height: 24px;
    background: color-mix(in srgb, var(--theme-text) 15%, transparent);
    flex-shrink: 0;
  }

  /* Two digits wide, so the ellipsis shown while counting and a short count
     take the same room. */
  .count-number {
    display: inline-block;
    min-width: 2ch;
    text-align: end;
  }

  /* One-row chrome slots. The applied chips take the row's slack so the
     trailing group lands at the right edge; when there are no chips the
     trailing slot's own auto margin does the same job. */
  .applied-slot {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
  }

  .applied-slot > :global(.browse-filter-bar) {
    flex: 1 1 auto;
    min-width: 0;
  }

  .trailing-slot {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-left: auto;
  }

  /* Only one auto margin per row, or the slack splits between them. */
  .trailing-slot ~ .result-count,
  .browse-toolbar.embedded .trailing-slot ~ :global(.zoom-control) {
    margin-left: 0;
  }

  /* Inline active chips — same visual language as BrowseFilterBar's chips.
     A solid tint and a strong border: at 12% the chips vanished into the
     scene behind the panel. */
  .active-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--spacing-sm, 8px);
    padding: 4px 8px 4px 12px;
    min-height: 28px;
    background: color-mix(in srgb, var(--chip-color) 30%, transparent);
    border: 1px solid color-mix(in srgb, var(--chip-color) 70%, transparent);
    border-radius: 100px;
    color: var(--theme-text);
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .chip-lock {
    font-size: 9px;
    opacity: 0.5;
    flex-shrink: 0;
  }

  .chip-label {
    line-height: 1;
  }

  .chip-dismiss {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    /* Beat the global 44px button floor — the WCAG target lives on the
       ::before hit zone, not the visible glyph. */
    min-width: 16px;
    min-height: 16px;
    padding: 0;
    background: color-mix(in srgb, var(--theme-text, white) 15%, transparent);
    border: none;
    border-radius: 50%;
    color: var(--theme-text);
    font-size: 9px;
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
  }

  .chip-dismiss::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    min-width: 44px;
    min-height: 44px;
  }

  .chip-dismiss:hover {
    background: color-mix(in srgb, var(--theme-text, white) 25%, transparent);
  }

  .clear-all-btn {
    padding: 4px var(--spacing-md, 12px);
    min-height: 28px;
    background: transparent;
    border: 1px solid var(--theme-stroke);
    border-radius: 100px;
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .clear-all-btn:hover {
    color: var(--semantic-error);
    border-color: color-mix(in srgb, var(--semantic-error) 30%, transparent);
  }

  @container gallery (min-width: 900px) {
    .browse-toolbar :global(.sort-choice .sort-name.rest) {
      display: inline;
    }
    .inline-filters {
      display: flex;
    }
    .toolbar-divider {
      display: block;
    }
  }

  @media (hover: hover) and (pointer: fine) {
    .browse-toolbar.embedded :global(.zoom-control) {
      margin-left: auto;
    }
  }

  .search-slot {
    flex: 1;
    /* Never narrower than the 44px button it holds: with `min-width: 0` a
       375px phone shrank the slot to 35px and the button ran into the result
       count beside it. */
    min-width: var(--min-touch-target, 44px);
    display: flex;
    align-items: center;
  }

  .result-count {
    flex-shrink: 0;
    margin-left: auto;
    font-size: var(--font-size-compact, 12px);
    color: var(--theme-text-dim);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* ---- Mobile (max-width: 520px) ---- */
  @media (max-width: 520px) {
    /* Back, source toggle, sort, search and count total 384px at 8px gaps and
       8px button padding, 9px more than an iPhone SE. Two points off each gap
       and each toggle label pays for the search slot's floor above. */
    .browse-toolbar {
      gap: 6px;
    }

    .source-btn {
      padding: 0 6px;
    }

    .browse-toolbar :global(.sort-name) {
      display: none;
    }

    .back-pill-label {
      display: none;
    }

    .result-count-word {
      display: none;
    }
  }

  /* A phone held sideways: the row is the only band above the grid, so it
     keeps to its controls' height and the count keeps its number only
     (BrowsePanel folds the viewing control into this row there). */
  @media (max-height: 480px) and (min-width: 700px) {
    .browse-toolbar {
      min-height: 0;
      padding-block: 6px;
    }

    .result-count-word {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .source-btn {
      transition: none !important;
      animation: none !important;
    }
  }
</style>
