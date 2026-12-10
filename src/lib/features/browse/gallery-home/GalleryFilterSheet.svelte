<!--
GalleryFilterSheet.svelte

The gallery's Filters sheet: the drill's categories in a Drawer (bottom sheet
on mobile, right panel on desktop). Applying a value ADDS to the active
filters — chips dismiss individually — and counts inside the sheet compose
with what's already applied. LOOP and T&D-family values stack live without
closing the sheet.

This is THE filter sheet for every BrowsePanel host that shows a Filters
pill (gallery grid, collections add-sequences picker). It was extracted from
GalleryTab so the composition exists exactly once — hosts that assembled
their own copies drifted (dropdown popovers, stale search) within days.
-->
<script lang="ts">
  import type { BrowseEngine } from "#lib/shared/browse/engine/types.js";
  import { createDrillFilterBindings } from "./drill-filter-bindings.svelte";
  import Drawer from "#lib/shared/foundation/ui/Drawer.svelte";
  import DrawerHeader from "#lib/shared/foundation/ui/DrawerHeader.svelte";
  import GalleryDrill from "./GalleryDrill.svelte";
  import BrowseSheetControls from "#lib/shared/browse/components/BrowseSheetControls.svelte";
  import { tryGetBrowseHeaderContext } from "#lib/shared/browse/context/browse-header-context.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import type { BrowseFilterSurface } from "#lib/shared/analytics/browse-events.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";

  let {
    engine,
    isOpen = $bindable(false),
    isMobile,
    allowSearch = true,
    allowShowAll = true,
    title,
    chooserTitle,
    chooserHint,
    onOpenMandala,
    gridControls,
    surface = null,
  }: {
    engine: BrowseEngine;
    isOpen?: boolean;
    isMobile: boolean;
    /** Builder hosts save criteria, not transient text queries. */
    allowSearch?: boolean;
    /** Builder hosts require at least one criterion. */
    allowShowAll?: boolean;
    /** Host-specific drawer title; the translated "Filters" when omitted. */
    title?: string;
    /** Host-specific chooser copy without duplicating the drill. */
    chooserTitle?: string;
    chooserHint?: string;
    /** Opens the By mandala wall. Hosts without the wall omit it, and the
     * sheet then offers no Mandala tile. The sheet closes first. */
    onOpenMandala?: () => void;
    /** A Browse grid (BrowsePanel's `headerChrome`): on a phone or tablet the
     * sheet also carries the grid's sort, props, applied filters and Select. */
    gridControls?: {
      curatedSortLabel?: string | undefined;
      collectionPropType?: PropType | null | undefined;
      onSaveSmart?: (() => void) | undefined;
      onEnterSelection?: (() => void) | undefined;
    };
    /** Browse's filter path tags its picks for `browse_filter_applied`. */
    surface?: BrowseFilterSurface | null;
  } = $props();

  const header = tryGetBrowseHeaderContext();
  const showGridControls = $derived(!!gridControls && !!header?.compactChrome);
  const enterSelection = $derived(gridControls?.onEnterSelection);

  // Remount the drill per OPEN (fresh section state) — not per close, which
  // would blank the sheet during the drawer's exit slide.
  let epoch = $state(0);
  let wasOpen = false;
  $effect(() => {
    if (isOpen && !wasOpen) epoch += 1;
    wasOpen = isOpen;
  });

  // The one copy of the drill's add/remove rules (FilterWorkspace and the
  // desktop menu row use it too).
  const filters = createDrillFilterBindings(() => engine, {
    surface: () => surface,
  });

  function applySearch(query: string) {
    engine.setSearch(query);
    isOpen = false;
  }

  function showAllResults() {
    filters.clearAll();
    isOpen = false;
  }
</script>

<div style:--drawer-width={isMobile ? "100vw" : "min(480px, 44vw)"}>
  <Drawer
    {isOpen}
    placement={isMobile ? "bottom" : "right"}
    class="filter-sheet-drawer"
    title={title ?? t("browse_ui_filters")}
    onOpenChange={(open) => {
      if (!open) isOpen = false;
    }}
  >
    <DrawerHeader title={title ?? t("browse_ui_filters")} onClose={() => (isOpen = false)} />
    <div class="filter-sheet-content">
      {#if showGridControls}
        <BrowseSheetControls
          {engine}
          curatedSortLabel={gridControls?.curatedSortLabel}
          collectionPropType={gridControls?.collectionPropType}
          onSaveSmart={gridControls?.onSaveSmart}
          onEnterSelection={enterSelection
            ? () => {
                isOpen = false;
                enterSelection();
              }
            : undefined}
        />
      {/if}
      <div class="filter-sheet-drill">
      {#key epoch}
        <!-- Search is absent in Smart Collection builders because the
				     saved spec serializes filters, not text queries. -->
        <GalleryDrill
          variant="sheet"
          pool={engine.allSequences}
          {chooserTitle}
          {chooserHint}
          getCount={(type, value) => engine.getFilteredCount(type, value)}
          onApply={(type, value, label, color) => {
            filters.add(type, value, label, color);
            isOpen = false;
          }}
          activeLoopValues={filters.activeLoopValues}
          onToggleLoop={filters.toggleLoop}
          activeFamilyValues={filters.activeFamilyValues}
          onOpenMandala={onOpenMandala
            ? () => {
                isOpen = false;
                onOpenMandala?.();
              }
            : undefined}
          onToggleFamily={filters.toggleFamily}
          onSearch={allowSearch ? applySearch : undefined}
          showAll={allowShowAll}
          onShowAll={allowShowAll ? showAllResults : undefined}
        />
      {/key}
      </div>
    </div>
  </Drawer>
</div>

<style>
  /* Fixed height (not max-height): the drill's screens differ in height, and a
	   content-sized sheet would resize on every section change. The drill fills
	   this box and each screen scrolls inside it (Crossfade fill mode). */
  .filter-sheet-content {
    background: var(--theme-panel-bg);
    overflow: hidden;
    height: calc(85dvh - 60px);
    display: flex;
    flex-direction: column;
  }

  .filter-sheet-drill {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  /* Right-placement drawer (desktop) is a full-height 100dvh panel — fill the
	   space under the header instead of the bottom-sheet's 85dvh figure, which
	   would leave a dead band at the bottom. */
  :global(.drawer-content[data-placement="right"]) .filter-sheet-content {
    height: auto;
    flex: 1;
    min-height: 0;
  }

  :global(.filter-sheet-drawer.drawer-content) {
    --sheet-bg: var(--theme-panel-bg);
    --sheet-width: var(--drawer-width, min(480px, 44vw));
    --sheet-max-height: 85dvh;
    --sheet-border-radius-top-left: 16px;
    --sheet-border-radius-top-right: 16px;
  }
</style>
