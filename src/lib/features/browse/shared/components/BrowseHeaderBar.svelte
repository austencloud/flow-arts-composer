<!--
  The one navigation bar across Browse.

  BrowseModule renders it once above the screen Crossfade, so it never moves
  or fades when the content under it changes. The trail comes from the route
  owner (Browse > group > destination > type or name); back is the crumb
  before the current one. Screens add their own pieces through
  BrowseHeaderSlot: a late-loading name, action pills, a selection toolbar
  that takes the whole bar over, and a tint.

  On a phone or tablet it also holds the Source menu (which pile you are
  browsing), the open grid's Filters pill where a grid has one, the scope
  bar's search, and a count line under the title ("14 of 1,578"), so the grid
  gets their bands. The search button swaps the
  row for the field, which stays while there is text: a search is never hidden.

  Fixed logical size (the 4K rule): 44px controls, 64px tall, 56px compact.
-->
<script lang="ts">
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { handleModuleHome } from "#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js";
  import { tryGetBrowseNavigationContext } from "#lib/shared/browse/context/browse-navigation-context.js";
  import { tryGetBrowseHeaderContext } from "#lib/shared/browse/context/browse-header-context.js";
  import {
    browseBackCrumb,
    buildBrowseTrail,
    type BrowseCrumbTarget,
    type BrowseGroupId,
  } from "#lib/shared/browse/navigation/browse-trail.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import {
    Crossfade,
    flyFade,
    growFade,
  } from "#lib/shared/transitions/motion.js";
  import BrowseFiltersPill from "#lib/shared/browse/components/BrowseFiltersPill.svelte";
  import ExpandableSearchBar from "#lib/shared/browse/components/ExpandableSearchBar.svelte";
  import { DURATION } from "#lib/shared/transitions/transitions.js";

  import type { Snippet } from "svelte";

  let {
    compact = false,
    sourceMenu,
    subtitle = null,
    backStep = null,
  }: {
    compact?: boolean;
    /** The Source menu, when the scope bar gives its row to the content. */
    sourceMenu?: Snippet;
    /** A short line under the current title (the pile's count). */
    subtitle?: string | null;
    /** A step back inside the current screen (the laptop's cards back to
     * their ask screen). When set, the back box takes it instead of the
     * trail's crumb, so the page has one back arrow, not two. */
    backStep?: { label: string; onclick: () => void } | null;
  } = $props();

  const navigation = tryGetBrowseNavigationContext();
  const header = tryGetBrowseHeaderContext();

  const trail = $derived(
    buildBrowseTrail({
      location: navigation?.currentLocation ?? null,
      homeOpen: navigationState.isModuleHomeOpen("browse"),
      leafLabel: header?.leaf ?? null,
    })
  );
  const current = $derived(trail[trail.length - 1]);
  const earlier = $derived(trail.slice(0, -1));
  const back = $derived(browseBackCrumb(trail));
  const toolbar = $derived(header?.toolbar ?? null);
  const actions = $derived(header?.actions ?? null);
  const leafContent = $derived(header?.leafContent ?? null);
  const accent = $derived(header?.accent ?? null);
  const search = $derived(header?.search ?? null);
  const filters = $derived(header?.filters ?? null);

  let searchRequested = $state(false);
  const searchShown = $derived(
    !!search && (searchRequested || !!search.value())
  );

  // A screen with no search closes it, so coming back starts from the title.
  $effect(() => {
    if (!search) searchRequested = false;
  });

  function closeSearch(): void {
    searchRequested = false;
    search?.onSearch("");
  }

  // Browse home mounts through its own Crossfade, so the group heading is not
  // there on the frame the crumb is pressed. Look for it over a few frames.
  function scrollToGroup(group: BrowseGroupId, attempts = 12): void {
    if (typeof document === "undefined") return;
    const heading = document.getElementById(`${group}-title`);
    if (heading) {
      heading.scrollIntoView({ block: "start" });
      return;
    }
    if (attempts > 0) {
      requestAnimationFrame(() => scrollToGroup(group, attempts - 1));
    }
  }

  function open(target: BrowseCrumbTarget | null): void {
    if (!target) return;
    if (target.kind === "home") {
      handleModuleHome("browse", "workspace");
      if (target.group) scrollToGroup(target.group);
      return;
    }
    navigation?.navigateTo(target.location);
  }
</script>

<div
  class="browse-header"
  class:compact
  style:--header-accent={accent ?? "var(--theme-accent)"}
>
  <Crossfade
    key={toolbar ? "toolbar" : searchShown ? "search" : "trail"}
    duration={DURATION.fast}
    fill
  >
    {#if toolbar}
      <div class="toolbar-layer">
        {@render toolbar()}
      </div>
    {:else if searchShown && search}
      <div class="trail-row">
        <div class="back-slot">
          <PanelButton
            variant="secondary"
            ariaLabel={t("browse_clear_search")}
            title={t("browse_clear_search")}
            onclick={closeSearch}
          >
            <i class="fas fa-chevron-left" aria-hidden="true"></i>
          </PanelButton>
        </div>
        <div class="search-field">
          <ExpandableSearchBar
            pinned
            autofocus={searchRequested}
            name="browse-search"
            value={search.value()}
            placeholder={search.placeholder()}
            onSearch={search.onSearch}
          />
        </div>
      </div>
    {:else}
      <!-- A phone row with a screen's own buttons as well as the Source menu
           or Filters (a collection: Follow, its menu, Source, Filters,
           search) has no room for words: those two shrink to their icons,
           so every button stays on the screen and the title keeps a slot. -->
      <div
        class="trail-row"
        class:crowded={compact &&
          !!actions &&
          !!sourceMenu &&
          !!filters &&
          !!search}
      >
        <!-- The back box keeps its space on Browse home so the trail never
             shifts sideways when it appears. -->
        <div class="back-slot">
          {#if backStep}
            <PanelButton
              variant="secondary"
              ariaLabel={t("browse_verified_back_to", {
                destination: backStep.label,
              })}
              title={t("browse_verified_back_to", {
                destination: backStep.label,
              })}
              onclick={backStep.onclick}
            >
              <i class="fas fa-chevron-left" aria-hidden="true"></i>
            </PanelButton>
          {:else if back}
            <PanelButton
              variant="secondary"
              ariaLabel={t("browse_verified_back_to", {
                destination: back.label,
              })}
              title={t("browse_verified_back_to", { destination: back.label })}
              onclick={() => open(back.target)}
            >
              <i class="fas fa-chevron-left" aria-hidden="true"></i>
            </PanelButton>
          {/if}
        </div>

        <nav class="trail" aria-label={t("module_browse")}>
          <ol class="crumbs">
            {#each earlier as crumb (crumb.id)}
              <li class="crumb crumb-earlier">
                {#if crumb.target}
                  <PanelButton
                    variant="quiet"
                    onclick={() => open(crumb.target)}
                  >
                    {crumb.label}
                  </PanelButton>
                {:else}
                  <span class="crumb-text">{crumb.label}</span>
                {/if}
                <i
                  class="fas fa-chevron-right crumb-separator"
                  aria-hidden="true"
                ></i>
              </li>
            {/each}
            <li class="crumb crumb-current" aria-current="page">
              {#if leafContent}
                <div class="leaf-editor">{@render leafContent()}</div>
              {:else if current}
                <!-- Swap, not overlap: the old title leaves before the new
                     one is readable, so two words never share the slot. -->
                <Crossfade
                  key={current.label}
                  duration={DURATION.fast}
                  mode="swap"
                >
                  <h1 class="current-label" class:pending={!current.label}>
                    <!-- A typed name ("8-step caps") keeps its own direction
                         on a right-to-left page. -->
                    <bdi>{current.label}</bdi>
                  </h1>
                </Crossfade>
                {#if subtitle !== null}
                  <!-- Grows in from zero height: the title, centred with it,
                       glides up 8px instead of jumping. -->
                  <span
                    class="current-subtitle"
                    transition:growFade={{ duration: DURATION.normal }}
                    >{subtitle}</span
                  >
                {/if}
              {/if}
            </li>
          </ol>
        </nav>

        <div class="actions">
          {#if actions}
            <!-- A screen's buttons arrive and leave as one group, like the
                 Filters and search slots beside them, never one by one. -->
            <span class="action-slot" transition:flyFade>
              {@render actions()}
            </span>
          {/if}
          {#if sourceMenu}
            <span class="action-slot source-slot" transition:flyFade>
              {@render sourceMenu()}
            </span>
          {/if}
          {#if filters}
            <span class="action-slot" transition:flyFade>
              <BrowseFiltersPill
                engine={filters.engine()}
                onOpen={filters.open}
                label="filters"
                pending={filters.pending?.() ?? false}
                pendingCount={filters.pendingCount?.() ?? null}
              />
            </span>
          {/if}
          {#if search}
            <span class="action-slot search-action" transition:flyFade>
              <PanelButton
                variant="secondary"
                ariaLabel={t("browse_open_search")}
                title={search.placeholder()}
                onclick={() => (searchRequested = true)}
              >
                <i class="fas fa-search" aria-hidden="true"></i>
              </PanelButton>
            </span>
          {/if}
        </div>
      </div>
    {/if}
  </Crossfade>
</div>

<style>
  .browse-header {
    position: relative;
    flex: 0 0 auto;
    height: 64px;
    container: browse-header / inline-size;
    border-bottom: 1px solid
      color-mix(in srgb, var(--theme-text, #fff) 10%, transparent);
    background: color-mix(
      in srgb,
      var(--theme-background, #090b16) 88%,
      transparent
    );
  }

  .browse-header.compact {
    height: 56px;
  }

  .toolbar-layer,
  .trail-row {
    display: flex;
    align-items: center;
    height: 100%;
    min-width: 0;
  }

  .toolbar-layer > :global(*) {
    width: 100%;
  }

  .trail-row {
    gap: 10px;
    padding: 0 clamp(12px, 2cqi, 28px);
  }

  .compact .trail-row {
    gap: 6px;
    padding-inline: 8px;
  }

  .back-slot {
    display: flex;
    flex: 0 0 44px;
    width: 44px;
    height: 44px;
  }

  .back-slot :global(.panel-btn) {
    width: 44px;
    padding: 0;
  }

  .trail {
    flex: 1 1 auto;
    min-width: 0;
  }

  .crumbs {
    display: flex;
    align-items: center;
    gap: 2px;
    margin: 0;
    padding: 0;
    min-width: 0;
    list-style: none;
  }

  .crumb {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: 0 0 auto;
    min-width: 0;
  }

  .crumb-current {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
  }

  .crumb-earlier :global(.panel-btn) {
    padding-inline: 12px;
    font-weight: 600;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
    white-space: nowrap;
  }

  .crumb-earlier :global(.panel-btn:hover) {
    color: var(--theme-text, #fff);
  }

  .crumb-text {
    padding: 0 12px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
    font-weight: 600;
    white-space: nowrap;
  }

  .crumb-separator {
    flex: 0 0 auto;
    font-size: 11px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.4));
  }

  .current-label {
    margin: 0;
    padding: 0 10px;
    min-height: 44px;
    display: flex;
    align-items: center;
    color: var(--theme-text, #fff);
    font-size: var(--font-size-md, 16px);
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The count line: 12px under the title, which keeps the 56px bar. The
     title gives up its 44px floor to make room; with the line at zero height
     the title text sits exactly where the floor centred it, so the switch
     itself moves nothing and growFade carries the rest. */
  .crumb-current:has(.current-subtitle) {
    display: grid;
    align-content: center;
  }
  .crumb-current:has(.current-subtitle) .current-label {
    min-height: 0;
  }
  .current-subtitle {
    display: block;
    padding: 0 10px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
    font-size: var(--font-size-compact, 12px);
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .source-slot {
    min-width: 0;
    flex: 0 1 auto;
  }

  /* Crowded phone row: Source and Filters become 44px icon buttons. The
     names stay in their accessible labels; a collection writes its whole
     name on the line under the bar, which also keeps the count. */
  .crowded .source-slot :global(.chip-label),
  .crowded .source-slot :global(.chip-arrow),
  .crowded .action-slot :global(.filters-pill-count) {
    display: none;
  }
  /* The title's Crossfade box takes the slot's width, so a long name ends in
     "…" instead of being cut mid-letter. */
  .crowded .crumb-current > :global(*) {
    min-width: 0;
    max-width: 100%;
  }
  /* A flex title never shows "…"; a block one with a 44px line does. */
  .crowded .current-label {
    display: block;
    line-height: 44px;
    /* A Latin name in an Arabic page keeps its start: "Gag…", not "…APs". */
    unicode-bidi: plaintext;
  }
  .crowded .source-slot :global(.filter-chip),
  .crowded .action-slot :global(.filters-pill) {
    min-width: 44px;
    padding-inline: 0;
    justify-content: center;
  }

  /* A name still loading keeps its slot so the row does not jump. */
  .current-label.pending {
    min-width: 8ch;
  }

  .leaf-editor {
    display: flex;
    align-items: center;
    min-width: min(100%, 18rem);
    max-width: 28rem;
    height: 44px;
  }

  .leaf-editor :global(input) {
    width: 100%;
    height: 44px;
    padding: 0 14px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    border: 1.5px solid
      color-mix(in srgb, var(--header-accent) 45%, transparent);
    border-radius: 12px;
    color: var(--theme-text, #fff);
    font-family: inherit;
    font-size: var(--font-size-sm, 14px);
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex: 0 0 auto;
    gap: 10px;
  }

  .compact .actions {
    gap: 6px;
  }

  .action-slot {
    display: flex;
    flex: 0 0 auto;
  }

  .search-action :global(.panel-btn) {
    width: 44px;
    padding: 0;
  }

  .search-field {
    flex: 1 1 auto;
    min-width: 0;
  }

  .compact .crumb-earlier {
    display: none;
  }
</style>
