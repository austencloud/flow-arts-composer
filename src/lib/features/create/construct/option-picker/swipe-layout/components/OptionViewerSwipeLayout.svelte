<!--
OptionViewerSwipeLayout.svelte - Horizontal swipe panel navigation

Displays option sections as swipeable panels using HorizontalSwipeContainer.
Each section becomes a full-width panel that users can swipe through.

Features:
- Horizontal panel swiping
- Panel position persistence in sessionStorage
- In-place pictograph transitions on option change
- Content area bounds for optimal sizing
-->

<script lang="ts">
  import { Collapsible, Popover } from "bits-ui";
  import type { EmblaCarouselType } from "embla-carousel";
  import type { Snippet } from "svelte";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import HorizontalSwipeContainer from "#lib/shared/foundation/ui/HorizontalSwipeContainer.svelte";
  import { runAtBackgroundPriority } from "#lib/shared/foundation/utils/background-scheduling.js";
  import { bootProfiler } from "#lib/shared/analytics/boot-profiler.js";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    flyFade,
    growFade,
    opaqueFade,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import LetterTypeGuide from "../../components/LetterTypeGuide.svelte";
  import OptionPickerIconButton from "../../components/OptionPickerIconButton.svelte";
  import { tryGetOptionMarkContext } from "../../context/option-mark-context";
  import type { OrganizedSection } from "../../domain/option-picker-types";
  import {
    getLetterTypeGroupDescriptor,
    getLetterTypeGroupPresentation,
    LETTER_TYPE_GROUP_DESCRIPTORS,
    type LetterTypeGroupDescriptor,
    type LetterTypeGroupKey,
  } from "../../services/section-title-formatter";
  import {
    optionSheetControlIn,
    tryGetOptionSheetOpeningContext,
  } from "../../context/option-sheet-opening-context";
  import {
    CONSTRUCT_TYPE_RAIL_COLUMN_OPTIONS,
    CONSTRUCT_TYPE_RAIL_WIDTH,
    constructPhoneGridGutter,
  } from "../../../services/construct-phone-split";
  import OptionPicker456Group from "./OptionViewer456Group.svelte";
  import OptionViewerSection from "./OptionViewerSection.svelte";

  const {
    organizedPictographs = [],
    onPictographSelected = () => {},
    onSectionChange = () => {},
    layoutConfig,
    currentSequence = [],
    onSlotClicked,
    getContinuationIndex,
    onLetterTypeGroupSelected = () => {},
    settingsEnabled = false,
    settingsContent,
    settingsHasTurnRows = true,
    tuckedSettings,
    openIntoWorkspace = false,
    phoneTier = false,
    typeRail = false,
    railColumns,
  } = $props<{
    organizedPictographs?: OrganizedSection[];
    onPictographSelected?: (pictograph: PictographData) => void;
    onSectionChange?: (sectionIndex: number) => void;
    layoutConfig?: {
      optionsPerRow: number;
      pictographSize: number;
      spacing: number;
      containerWidth: number;
      containerHeight: number;
      gridColumns: string;
      gridGap: string;
    };
    currentSequence?: PictographData[];
    onSlotClicked?: (typeSection: string, slotIndex: number) => void;
    getContinuationIndex?: (sectionTitle: string) => number | null;
    onLetterTypeGroupSelected?: (
      group: LetterTypeGroupKey,
      source: "selector" | "carousel"
    ) => void;
    settingsEnabled?: boolean;
    settingsContent?: Snippet;
    settingsHasTurnRows?: boolean;
    /** For a host that keeps the settings out of sight: what they are set to,
     *  and whether they are changing the list. The type names above the options
     *  step back too, and the tab strip holds its width, so its settings button
     *  is in one place for opening and for closing. */
    tuckedSettings?: { label: string; inUse: boolean };
    openIntoWorkspace?: boolean;
    /** A stacked phone-width picker. Its letter-type tabs name the selected
     *  group and, with the swipe, move between groups, so the arrows' gutters
     *  go back to the grid and the type heading takes only height the grid
     *  leaves over. */
    phoneTier?: boolean;
    /** The phone tier on a wide, short picker (the unfolded Fold): the tabs
     *  stand in a rail down the left edge so the grid keeps the full height,
     *  the settings and guide open upward over the workspace so the grid
     *  stays in view, and the grid holds to the rail tier's columns (a 4x4
     *  block for 16 options). */
    typeRail?: boolean;
    /** The rail tier's four-column grid. Defaults to a rail on the phone
     *  tier; a host that asks for the rail on a wider picker passes false. */
    railColumns?: boolean;
  }>();

  type UtilityPanel = "settings" | "info";

  const PANEL_STORAGE_KEY = "tka-option-picker-panel";
  const componentId = $props.id();
  const defaultGroup = LETTER_TYPE_GROUP_DESCRIPTORS[0]!;
  const utilityPanelId = `${componentId}-utility-panel`;
  const settingsTriggerId = `${componentId}-settings-trigger`;
  const infoTriggerId = `${componentId}-info-trigger`;

  // Load panel position from storage (non-reactive, only read once on initialization)
  function getInitialPanelIndex(): number {
    if (typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem(PANEL_STORAGE_KEY);
        const panelIndex = stored ? parseInt(stored, 10) : 0;
        return isNaN(panelIndex)
          ? 0
          : Math.min(
              LETTER_TYPE_GROUP_DESCRIPTORS.length - 1,
              Math.max(0, panelIndex)
            );
      } catch {
        return 0;
      }
    }
    return 0;
  }

  const initialPanelIndex = getInitialPanelIndex();

  // The phone tier's side gutters; wider tiers keep the grid's own insets.
  const gridGutter = $derived(
    phoneTier ? constructPhoneGridGutter(typeRail) : undefined
  );

  // ===== State =====
  let contentAreaBounds = $state<{
    left: number;
    right: number;
    width: number;
  } | null>(null);
  let emblaApi = $state<EmblaCarouselType | undefined>();
  let activePanelIndex = $state(initialPanelIndex);
  let mountedPanels = $state<number[]>([initialPanelIndex]);
  let pendingPanelIndex = $state<number | null>(null);
  let pendingDirectPanelIndex: number | null = null;
  let activeUtilityPanel = $state<UtilityPanel | null>(null);
  let renderedUtilityPanel = $state<UtilityPanel>("info");
  let utilityAnchor = $state<HTMLElement | null>(null);
  // The rail's tray spans the whole picker, so it anchors to the layout and
  // takes its width from it.
  let layoutElement = $state<HTMLElement | null>(null);
  let layoutWidth = $state(0);
  // The workspace popover owns the tray wherever the picker is stacked. On
  // the rail tier it opens over the workspace above the whole picker: the
  // workspace isn't needed while options are being tuned, and the grid stays
  // in view to show what the settings change.
  const usePopoverTray = $derived(openIntoWorkspace || typeRail);
  // A rail picker beside the workspace (a phone held sideways) has no room
  // above it, so its tray opens to the left, over the workspace.
  const trayBeside = $derived(typeRail && !openIntoWorkspace);

  // Only render section content when bounds are ready to prevent size burst
  const boundsReady = $derived(() => {
    const ready = contentAreaBounds !== null && contentAreaBounds.width > 0;
    return ready;
  });
  const activePanel = $derived(
    organizedPictographs[activePanelIndex] ?? organizedPictographs[0]
  );
  const canWarmPanels = $derived(boundsReady());

  // Types 1-3 put a header above their tiles and center the two together, so
  // the tiles' center sits half a header below the viewport's. Each section
  // reports that offset; the arrows follow the active panel's. Types 4-6
  // center their rows as a whole, so their arrows sit on the viewport center.
  let sectionArrowOffsets = $state<Record<number, number>>({});
  function isGroupedSection(section: OrganizedSection | undefined) {
    return section?.title === "Types 4-6" || section?.type === "grouped";
  }
  function setSectionArrowOffset(index: number, offset: number) {
    if (sectionArrowOffsets[index] === offset) return;
    sectionArrowOffsets = { ...sectionArrowOffsets, [index]: offset };
  }
  const arrowCenterOffset = $derived.by(() => {
    if (phoneTier) return null;
    if (!activePanel || activePanel.pictographs.length === 0) return 0;
    if (isGroupedSection(activePanel)) return 0;
    // Before the active panel has measured, borrow a sibling's: Types 1-3
    // share one header, so the arrows do not move when it reports.
    return (
      sectionArrowOffsets[activePanelIndex] ??
      Object.values(sectionArrowOffsets)[0] ??
      0
    );
  });

  function mountPanel(index: number) {
    if (!mountedPanels.includes(index))
      mountedPanels = [...mountedPanels, index];
  }

  function prepareForNavigation() {
    mountedPanels = organizedPictographs.map(
      (_: OrganizedSection, index: number) => index
    );
  }

  // Give the selected pictographs a paint before preparing each hidden group.
  // Keep the slide boxes present throughout so swipe distances never change.
  $effect(() => {
    if (!canWarmPanels) return;
    const count = organizedPictographs.length;
    const finish = bootProfiler.startSpan("construct:carousel-mount", {
      panels: count,
    });
    let cancelled = false;
    let frame = 0;

    function scheduleNextPanel() {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          bootProfiler.milestone("construct:carousel-yielded");
          runAtBackgroundPriority(() => {
            if (cancelled) return;
            const next = Array.from(
              { length: count },
              (_, index) => index
            ).find((index) => !mountedPanels.includes(index));
            if (next === undefined) {
              finish();
              return;
            }
            mountPanel(next);
            scheduleNextPanel();
          });
        });
      });
    }

    scheduleNextPanel();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      finish("cancelled");
    };
  });

  $effect(() => {
    const api = emblaApi;
    if (!api) return;
    // A drag may cross several slides before background warming has finished.
    // Prepare them on pointer-down, before the first movement can expose one.
    api.on("pointerDown", prepareForNavigation);
    return () => {
      api.off("pointerDown", prepareForNavigation);
    };
  });
  const activeGroup = $derived(
    getLetterTypeGroupDescriptor(activePanel?.title ?? "") ?? defaultGroup
  );
  const groupPresentations = $derived(
    new Map(
      LETTER_TYPE_GROUP_DESCRIPTORS.map((group) => [
        group.key,
        getLetterTypeGroupPresentation(group, (descriptor) =>
          t(descriptor.translationKey)
        ),
      ])
    )
  );
  function getLocalizedGroupPresentation(group: LetterTypeGroupDescriptor) {
    return (
      groupPresentations.get(group.key) ??
      getLetterTypeGroupPresentation(group, (descriptor) =>
        t(descriptor.translationKey)
      )
    );
  }
  function optionCountLabel(name: string, count: number): string {
    return t(
      count === 1
        ? "create_type_option_count_one"
        : "create_type_option_count_other",
      { name, count }
    );
  }
  const activeGroupKey = $derived(activeGroup.key);
  const activeGroupPresentation = $derived(
    getLocalizedGroupPresentation(activeGroup)
  );
  const activeOptionCount = $derived(activePanel?.pictographs.length ?? 0);
  const utilityOpen = $derived(activeUtilityPanel !== null);
  const utilityPanelLabel = $derived(
    renderedUtilityPanel === "settings"
      ? t("create_deep_option_settings")
      : t("create_deep_letter_type_guide")
  );
  // The tab around the list can point out some steps (the LOOP tab marks the
  // ones that close the LOOP). A marked step on a page that is not open would
  // go unseen, so the tab of every page that holds one carries the same mark.
  const optionMarks = tryGetOptionMarkContext();
  const tabMark = $derived(optionMarks?.mark ?? null);
  const markedGroups = $derived(
    new Set(
      tabMark
        ? organizedPictographs
            .filter((section: OrganizedSection) =>
              section.pictographs.some((option) =>
                optionMarks!.isMarked(option)
              )
            )
            .map((section: OrganizedSection) => section.title)
        : []
    )
  );
  const typeOptions = $derived(
    LETTER_TYPE_GROUP_DESCRIPTORS.map((group, index) => {
      const presentation = getLocalizedGroupPresentation(group);
      const optionCount =
        organizedPictographs.find(
          (section: OrganizedSection) => section.title === group.key
        )?.pictographs.length ?? 0;
      const counted = optionCountLabel(
        presentation.accessibleName,
        optionCount
      );
      return {
        value: group.key,
        label: presentation.accessibleName,
        ariaLabel:
          tabMark && markedGroups.has(group.key)
            ? `${counted}. ${tabMark.label}.`
            : counted,
        id: `${componentId}-type-tab-${index}`,
        controls: `${componentId}-type-panel-${index}`,
      };
    })
  );

  $effect(() => {
    if (!emblaApi || pendingPanelIndex === null) return;
    emblaApi.scrollTo(pendingPanelIndex);
    pendingPanelIndex = null;
  });

  $effect(() => {
    if (!settingsEnabled && activeUtilityPanel === "settings") {
      activeUtilityPanel = null;
    }
  });

  // ===== Event Handlers =====
  function handlePanelChange(panelIndex: number) {
    mountPanel(panelIndex);
    const previousPanelIndex = activePanelIndex;
    activePanelIndex =
      organizedPictographs.length === 0
        ? 0
        : Math.min(organizedPictographs.length - 1, Math.max(0, panelIndex));

    const wasDirectSelection =
      pendingDirectPanelIndex !== null &&
      pendingDirectPanelIndex === activePanelIndex;
    if (pendingDirectPanelIndex !== null) {
      pendingDirectPanelIndex = null;
    }
    if (!wasDirectSelection && activePanelIndex !== previousPanelIndex) {
      const selectedGroup = getLetterTypeGroupDescriptor(
        organizedPictographs[activePanelIndex]?.title ?? ""
      );
      if (selectedGroup) {
        onLetterTypeGroupSelected(selectedGroup.key, "carousel");
      }
    }

    // Save panel position to sessionStorage
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(PANEL_STORAGE_KEY, panelIndex.toString());
      } catch (error) {
        console.error(
          "❌ Failed to save panel position to sessionStorage:",
          error
        );
      }
    }

    // Notify parent of section change for header update
    onSectionChange(panelIndex);
  }

  function handleTypeSelect(type: LetterTypeGroupKey) {
    const panelIndex = organizedPictographs.findIndex(
      (section: OrganizedSection) => section.title === type
    );
    if (panelIndex === -1) return;
    // A direct jump can expose intermediate slides along its animated path.
    prepareForNavigation();

    onLetterTypeGroupSelected(type, "selector");
    pendingDirectPanelIndex = panelIndex;
    if (emblaApi) {
      emblaApi.scrollTo(panelIndex);
    } else {
      pendingPanelIndex = panelIndex;
    }
  }

  function handleContentAreaChange(bounds: {
    left: number;
    right: number;
    width: number;
  }) {
    contentAreaBounds = bounds;
  }

  function toggleUtilityPanel(panel: UtilityPanel) {
    if (activeUtilityPanel === panel) {
      activeUtilityPanel = null;
      return;
    }

    renderedUtilityPanel = panel;
    activeUtilityPanel = panel;
  }

  // The rail's tray anchors to the whole picker, so a tap on the grid does
  // not count as outside it. Picking an option is the end of tuning, so it
  // closes the tray here; tabs and swipes leave it open to compare groups.
  function selectPictograph(pictograph: PictographData) {
    if (usePopoverTray) activeUtilityPanel = null;
    onPictographSelected(pictograph);
  }

  function closeUtilityPanel() {
    const triggerId =
      activeUtilityPanel === "settings" ? settingsTriggerId : infoTriggerId;
    activeUtilityPanel = null;
    requestAnimationFrame(() => document.getElementById(triggerId)?.focus());
  }

  function handlePopoverOpenChange(open: boolean) {
    if (!open) {
      activeUtilityPanel = null;
    }
  }

  function handleUtilityKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || activeUtilityPanel === null) return;

    event.preventDefault();
    closeUtilityPanel();
  }

  // The type tabs are one row of the opening sheet's wave, between the turn
  // rows above and the option cards below. Side by side they follow the
  // header's fade by a beat instead of standing there before it.
  const sheetOpening = tryGetOptionSheetOpeningContext();
  const tabsIn = (node: Element) =>
    optionSheetControlIn(node, { sheet: sheetOpening, below: true });
</script>

{#snippet letterTypeGroupLabel(groupKey: LetterTypeGroupKey)}
  {@const group = getLetterTypeGroupDescriptor(groupKey) ?? defaultGroup}
  {@const presentation = getLocalizedGroupPresentation(group)}
  <span class="letter-type-group-label" aria-hidden="true">
    <span class="letter-type-group-compact">
      <span class="letter-type-group-number"
        >{group.shortLabel}{#if tabMark && markedGroups.has(group.key)}<span
            class="letter-type-group-mark"
            style:--mark-color={tabMark.color}
            style:--mark-on={tabMark.on}
            transition:opaqueFade={{ duration: DURATION.normal }}
            ><i class="fas {tabMark.icon}"></i></span
          >{/if}</span
      >
      <span class="letter-type-group-palette">
        {#each presentation.paletteColors as color}
          <span
            class="letter-type-group-palette-color"
            style:background-color={color}
          ></span>
        {/each}
      </span>
    </span>
  </span>
{/snippet}

{#snippet typeNavigation()}
  <div
    class="type-navigation"
    class:without-settings={!settingsEnabled || !settingsContent}
    in:tabsIn|global
  >
    {#if settingsEnabled && settingsContent}
      <div class="type-navigation-edge">
        <OptionPickerIconButton
          id={settingsTriggerId}
          icon="fa-sliders"
          density="compact"
          inUse={tuckedSettings?.inUse}
          active={activeUtilityPanel === "settings"}
          aria-label={tuckedSettings?.label ?? t("create_ui_option_settings")}
          title={t("create_ui_option_settings")}
          aria-expanded={activeUtilityPanel === "settings"}
          aria-controls={utilityPanelId}
          onclick={() => toggleUtilityPanel("settings")}
          onkeydown={handleUtilityKeydown}
        />
      </div>
    {/if}

    <div class="type-navigation-selector">
      <SegmentedControl
        options={typeOptions}
        value={activeGroupKey}
        onchange={handleTypeSelect}
        columns={typeRail ? 1 : undefined}
        color="accent"
        size="md"
        density="tight"
        semantics="tabs"
        ariaLabel={t("create_deep_letter_type")}
        optionContent={letterTypeGroupLabel}
      />
    </div>

    <div class="type-navigation-edge">
      <OptionPickerIconButton
        id={infoTriggerId}
        icon="fa-circle-info"
        density="compact"
        active={activeUtilityPanel === "info"}
        aria-label={t("create_ui_explain_letter_types")}
        title={t("create_ui_letter_type_guide")}
        aria-expanded={activeUtilityPanel === "info"}
        aria-controls={utilityPanelId}
        onclick={() => toggleUtilityPanel("info")}
        onkeydown={handleUtilityKeydown}
      />
    </div>

    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {optionCountLabel(activeGroupPresentation.accessibleName, activeOptionCount)}
    </p>
  </div>
{/snippet}

{#snippet utilityPanelContents()}
  <div
    class="utility-stage"
    class:settings-stage={renderedUtilityPanel === "settings"}
    class:single-row-settings-stage={renderedUtilityPanel === "settings" &&
      !settingsHasTurnRows}
  >
    <Crossfade key={renderedUtilityPanel} duration={DURATION.normal} fill>
      {#if renderedUtilityPanel === "settings" && settingsContent}
        <div class="settings-panel themed-scrollbar">
          {@render settingsContent()}
        </div>
      {:else}
        <LetterTypeGuide />
      {/if}
    </Crossfade>
  </div>
{/snippet}

<div
  class="swipe-layout"
  class:type-rail={typeRail}
  style:--type-rail-width={`${CONSTRUCT_TYPE_RAIL_WIDTH}px`}
  bind:this={layoutElement}
  bind:clientWidth={layoutWidth}
>
  <div
    class="utility-shell"
    class:expanded={utilityOpen && !typeRail}
    class:steady={!!tuckedSettings && !typeRail}
    class:workspace-placement={openIntoWorkspace && !typeRail}
  >
    {#if usePopoverTray}
      <Popover.Root open={utilityOpen} onOpenChange={handlePopoverOpenChange}>
        <div class="utility-surface" bind:this={utilityAnchor}>
          {@render typeNavigation()}
        </div>

        <Popover.Portal>
          <Popover.Content
            customAnchor={typeRail ? layoutElement : utilityAnchor}
            side={trayBeside ? "left" : "top"}
            align="center"
            sideOffset={typeRail ? 4 : 0}
            avoidCollisions={false}
            forceMount
          >
            {#snippet child({ open: contentOpen, wrapperProps, props })}
              <div {...wrapperProps}>
                {#if contentOpen}
                  <div
                    {...props}
                    id={utilityPanelId}
                    class="workspace-utility-panel"
                    class:rail-placement={typeRail}
                    class:beside={trayBeside}
                    style:--rail-tray-width={typeRail && !trayBeside
                      ? `${Math.max(0, layoutWidth - 8)}px`
                      : null}
                    role="region"
                    aria-label={utilityPanelLabel}
                    onkeydown={handleUtilityKeydown}
                    transition:flyFade={trayBeside
                      ? { x: 8, duration: DURATION.normal }
                      : { y: 8, duration: DURATION.normal }}
                  >
                    {#if typeRail}
                      <!-- Away from its trigger, the tray names itself and
                           says how to leave, so closing it never takes a
                           guess tap on the grid. -->
                      <div class="rail-tray-header">
                        <Crossfade key={renderedUtilityPanel} duration={DURATION.normal}>
                          <span class="rail-tray-title">{utilityPanelLabel}</span>
                        </Crossfade>
                        <OptionPickerIconButton
                          icon="fa-xmark"
                          density="compact"
                          aria-label={t("common_close")}
                          title={t("common_close")}
                          onclick={closeUtilityPanel}
                        />
                      </div>
                    {/if}
                    {@render utilityPanelContents()}
                  </div>
                {/if}
              </div>
            {/snippet}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    {:else}
      <Collapsible.Root open={utilityOpen}>
        <div class="utility-surface">
          {@render typeNavigation()}

          <!-- Mounted on opening, so the tray grows from its tabs already
               showing what was asked for, with nothing to fade out first. -->
          <Collapsible.Content id={utilityPanelId} forceMount>
            {#snippet child({ open: contentOpen, props })}
              {#if contentOpen}
                <div
                  {...props}
                  class="utility-disclosure"
                  role="region"
                  aria-label={utilityPanelLabel}
                  onkeydown={handleUtilityKeydown}
                  transition:growFade={{ duration: DURATION.emphasis }}
                >
                  {@render utilityPanelContents()}
                </div>
              {/if}
            {/snippet}
          </Collapsible.Content>
        </div>
      </Collapsible.Root>
    {/if}
  </div>

  <div class="carousel-area">
    <HorizontalSwipeContainer
      showArrows={!phoneTier && !typeRail}
      showIndicators={false}
      {initialPanelIndex}
      onPanelChange={handlePanelChange}
      onContentAreaChange={handleContentAreaChange}
      freezeNavigation={false}
      loop={true}
      height="100%"
      width="100%"
      preservePosition={true}
      storageKey={PANEL_STORAGE_KEY}
      {arrowCenterOffset}
      axis={typeRail ? "y" : "x"}
      bind:emblaApiRef={emblaApi}
    >
      {#each organizedPictographs as section, index (section.title)}
        <div
          id={`${componentId}-type-panel-${index}`}
          class="panel"
          data-panel-index={index}
          data-section-type={section.type || "individual"}
          role="tabpanel"
          aria-labelledby={`${componentId}-type-tab-${index}`}
          aria-hidden={index !== activePanelIndex}
          inert={index !== activePanelIndex}
          tabindex={index === activePanelIndex ? 0 : -1}
        >
          <div class="option-viewer-body">
            {#if section.pictographs.length === 0}
              <!-- Empty feedback does not need measurements, so it appears on the first frame. -->
              <div class="empty-type-group" role="status">
                <p>
                  {t("create_construct_no_pictographs_prefix")}
                  {getLocalizedGroupPresentation(
                    getLetterTypeGroupDescriptor(section.title) ?? defaultGroup
                  ).accessibleName}
                  {t("create_construct_no_pictographs_suffix")}
                </p>
                <span
                  >{t(
                    "create_ui_try_another_letter_type_or_adjust_the_option_settings"
                  )}</span
                >
              </div>
            {:else if boundsReady() && (index === activePanelIndex || mountedPanels.includes(index))}
              <!-- Wait for bounds before rendering pictographs to prevent size burst on mobile -->
              {#if isGroupedSection(section)}
                <!-- Grouped section (Types 4-6) -->
                <OptionPicker456Group
                  pictographs={section.pictographs}
                  onPictographSelected={selectPictograph}
                  containerWidth={contentAreaBounds?.width ||
                    layoutConfig?.containerWidth ||
                    800}
                  containerHeight={layoutConfig?.containerHeight || 600}
                  gridGap={layoutConfig?.gridGap || "8px"}
                  {currentSequence}
                  {contentAreaBounds}
                  inlineGutter={gridGutter}
                />
              {:else}
                <!-- Individual section (Types 1-3) -->
                <OptionViewerSection
                  letterType={section.title}
                  pictographs={section.pictographs}
                  onPictographSelected={selectPictograph}
                  {layoutConfig}
                  {currentSequence}
                  {contentAreaBounds}
                  showHeader={!tuckedSettings}
                  headerOnlyWithRoom={phoneTier}
                  inlineGutter={gridGutter}
                  columnOptions={(railColumns ?? (typeRail && phoneTier))
                    ? CONSTRUCT_TYPE_RAIL_COLUMN_OPTIONS
                    : undefined}
                  {onSlotClicked}
                  continuationIndex={getContinuationIndex?.(section.title) ??
                    null}
                  onArrowOffsetChange={(offset) =>
                    setSectionArrowOffset(index, offset)}
                />
              {/if}
            {/if}
          </div>
        </div>
      {/each}
    </HorizontalSwipeContainer>
  </div>
</div>

<style>
  .swipe-layout {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
  }

  .utility-shell {
    position: relative;
    z-index: 20;
    flex: 0 0 auto;
    width: min(calc(100% - 8px), 23rem);
    margin-inline: auto;
    transition: width var(--duration-emphasis)
      var(--ease-out, var(--ease-standard-out));
  }

  .utility-shell.expanded,
  .utility-shell.steady {
    width: min(calc(100% - 8px), 36rem);
  }

  .utility-surface {
    position: relative;
  }

  .type-navigation {
    position: relative;
    display: grid;
    grid-template-columns:
      var(--min-touch-target, 44px) minmax(0, 1fr)
      var(--min-touch-target, 44px);
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 100%;
    min-height: calc(var(--min-touch-target, 44px) + 4px);
    padding: 1px;
    box-sizing: border-box;
    background-color: #12141c;
    background-image: linear-gradient(
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98)),
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98))
    );
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
    border-radius: var(--radius-lg, 12px);
    transition:
      border-radius var(--duration-normal)
        var(--ease-out, var(--ease-standard-out)),
      border-color var(--duration-normal)
        var(--ease-out, var(--ease-standard-out));
  }

  .expanded .type-navigation {
    border-bottom-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-radius: var(--radius-lg, 12px) var(--radius-lg, 12px) 0 0;
  }

  .type-navigation.without-settings {
    grid-template-columns: minmax(0, 1fr) var(--min-touch-target, 44px);
  }

  .workspace-placement.expanded .type-navigation {
    border-top-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-bottom-color: var(--theme-stroke, rgba(255, 255, 255, 0.14));
    border-radius: 0 0 var(--radius-lg, 12px) var(--radius-lg, 12px);
  }

  .workspace-utility-panel {
    position: relative;
    z-index: var(--z-dropdown, 1000);
    box-sizing: border-box;
    width: min(
      36rem,
      calc(100vw - 8px),
      var(--bits-popover-anchor-width, 36rem),
      var(--bits-popover-content-available-width, 36rem)
    );
    max-height: min(
      21rem,
      var(--bits-popover-content-available-height, calc(100dvh - 8px))
    );
    min-height: 0;
    overflow: hidden;
    color: var(--theme-text, #ffffff);
    background-color: #12141c;
    background-image: linear-gradient(
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98)),
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98))
    );
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-radius: var(--radius-xl, 16px) var(--radius-xl, 16px) 0 0;
    transform-origin: var(
      --bits-popover-content-transform-origin,
      bottom center
    );
    container-type: inline-size;
  }

  /* Its own rule: in one rule with the var() shorthand above, replays lose that shorthand. */
  .workspace-utility-panel {
    border-bottom: 0;
  }

  .workspace-utility-panel .utility-stage {
    height: min(
      var(--settings-utility-stage-height),
      var(--bits-popover-content-available-height, calc(100dvh - 8px))
    );
  }

  /* On the rail tier the tray opens over the workspace above the whole
     picker: a whole card as wide as the picker, so the grid stays in view
     below it. A header names it and holds its close button. */
  .workspace-utility-panel.rail-placement {
    --rail-tray-header-height: 44px;

    display: flex;
    flex-direction: column;
    width: var(--rail-tray-width, 36rem);
    max-height: var(--bits-popover-content-available-height, 21rem);
    border-bottom: 1px solid
      var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-radius: var(--radius-xl, 16px);
  }

  .rail-tray-header {
    display: flex;
    flex: 0 0 var(--rail-tray-header-height);
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-inline: 14px 4px;
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
  }

  .rail-tray-title {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  /* 26rem stops short of the app's nav rail on a sideways Fold cover. */
  .workspace-utility-panel.rail-placement.beside {
    width: min(26rem, var(--bits-popover-content-available-width, 26rem));
    max-height: calc(var(--bits-popover-content-available-height, 21rem) - 8px);
  }

  .workspace-utility-panel.rail-placement .utility-stage {
    height: min(
      var(--settings-utility-stage-height),
      calc(
        var(--bits-popover-content-available-height, 21rem) -
          var(--rail-tray-header-height) - 2px
      )
    );
  }

  /* With the hands stacked (a picker under 40rem wide) Level 3 needs two
     turn rows under Options and Level; side by side it needs one. */
  .workspace-utility-panel.rail-placement .utility-stage.settings-stage {
    --settings-utility-stage-height: 15rem;
  }

  @container (min-width: 40rem) {
    .workspace-utility-panel.rail-placement .utility-stage.settings-stage {
      --settings-utility-stage-height: 10.25rem;
    }
  }

  .utility-disclosure {
    position: absolute;
    top: 100%;
    right: 0;
    left: 0;
    z-index: 3;
    box-sizing: border-box;
    overflow: hidden;
    background-color: #12141c;
    background-image: linear-gradient(
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98)),
      var(--theme-panel-bg, rgba(10, 18, 30, 0.98))
    );
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-radius: 0 0 var(--radius-xl, 16px) var(--radius-xl, 16px);
  }

  /* Its own rule: in one rule with the var() shorthand above, replays lose that shorthand. */
  .utility-disclosure {
    border-top: 0;
  }

  .utility-stage {
    --settings-utility-stage-height: 21rem;

    width: 100%;
    height: min(var(--settings-utility-stage-height), calc(100cqh - 48px));
    min-height: 0;
    container-type: size;
    transition: height var(--duration-emphasis)
      var(--ease-out, var(--ease-standard-out));
  }

  /* Levels 2–3 need both turn rows. This height fits the complete Level 3
     palette, with the Options count under its filter, without leaving the
     guide's extra reading space below it. */
  .utility-stage.settings-stage {
    --settings-utility-stage-height: 15rem;
  }

  /* Level 1 has no turn rows, so its tray hugs the Options/Level row instead
     of preserving space for controls that are not present. */
  .utility-stage.single-row-settings-stage {
    --settings-utility-stage-height: 5.5rem;
  }

  .settings-panel {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .type-navigation-edge {
    display: flex;
    width: 40px;
    height: 38px;
    align-items: center;
    justify-content: center;
  }

  .type-navigation-selector {
    width: 100%;
    min-width: 0;
  }

  .type-navigation-selector :global(.segmented-control) {
    box-sizing: border-box;
  }

  .letter-type-group-label {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: center;
    line-height: 1.1;
  }

  .letter-type-group-compact {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    font-weight: 750;
    line-height: 1;
  }

  .letter-type-group-number {
    position: relative;
    font-variant-numeric: tabular-nums;
  }

  /* The mark hangs off the number's top corner and takes no room of its
     own, so no tab changes size when it comes or goes. */
  .letter-type-group-mark {
    position: absolute;
    top: -7px;
    inset-inline-start: calc(100% - 2px);
    display: grid;
    width: 12px;
    aspect-ratio: 1;
    place-items: center;
    border-radius: 50%;
    background: var(--mark-color);
    color: var(--mark-on);
    /* 7px, written as seven twelfths of the smallest text size: sizes here
       come from the type roles, never a bare number. */
    font-size: calc(var(--font-size-compact) * 7 / 12);
    pointer-events: none;
  }

  /* The rail's tabs are narrow: beside "4-6" the mark would sit about 1 px
     from the tab's edge. Up and in a little, it keeps 3 px clear and stays
     off the number. */
  .type-rail .letter-type-group-mark {
    top: -9px;
    inset-inline-start: calc(100% - 4px);
  }

  .letter-type-group-palette {
    display: flex;
    width: 28px;
    height: 3px;
    overflow: hidden;
    border-radius: 999px;
    opacity: 0.58;
    transition:
      opacity var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .letter-type-group-palette-color {
    flex: 1;
    min-width: 0;
  }

  /* The shared SegmentedControl hard-codes a 44px button in its package
     CSS, so the tabs follow the layout's touch target from here: 44px as
     usual, 40px on Construct's phone tier. */
  .type-navigation :global(.ui-segments button) {
    min-width: var(--min-touch-target, 44px);
    min-height: var(--min-touch-target, 44px);
  }

  .type-navigation :global(.segmented-control.accent .segment.selected) {
    background: color-mix(in srgb, var(--theme-text) 14%, var(--theme-card-bg));
    box-shadow: inset 0 0 0 1px
      color-mix(in srgb, var(--theme-text) 18%, transparent);
  }

  .type-navigation :global(.segment.selected) {
    color: var(--theme-text);
  }

  :global(.segment.selected) .letter-type-group-palette {
    opacity: 1;
    box-shadow: 0 0 5px color-mix(in srgb, var(--theme-text) 24%, transparent);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .carousel-area {
    position: relative;
    z-index: 1;
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
  }

  /* Rail tier: the same navigation shell, stood on its side down the
     picker's left edge, with the carousel taking the rest of the width.
     Settings, the tabs and the guide stack from the top. The bar is only
     as tall as they are: on a short rail the tabs shrink to fit, and on a
     tall one (the Composer's stacked demo on a tablet) they stop at 18rem,
     about 72px a tab, and the bar ends under the guide button instead of
     running empty to the foot. */
  .swipe-layout.type-rail {
    flex-direction: row;
  }

  .type-rail .utility-shell {
    display: flex;
    flex-direction: column;
    align-self: flex-start;
    width: var(--type-rail-width);
    max-height: 100%;
    margin-inline: 0;
    transition: none;
  }

  .type-rail .utility-surface {
    display: flex;
    flex-direction: column;
    flex: 0 1 auto;
    min-height: 0;
  }

  .type-rail .type-navigation,
  .type-rail .type-navigation.without-settings {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: 0 1 auto;
    min-height: 0;
  }

  .type-rail .type-navigation-edge {
    flex: 0 0 auto;
  }

  .type-rail .type-navigation-selector {
    display: flex;
    flex-direction: column;
    flex: 0 1 18rem;
    align-self: stretch;
    min-height: 0;
  }

  .type-rail .type-navigation-selector :global(.segmented-control) {
    flex: 1 1 auto;
    min-height: 0;
    grid-auto-rows: minmax(0, 1fr);
  }

  .type-rail .carousel-area {
    width: auto;
    min-width: 0;
    height: 100%;
  }

  .panel {
    width: 100%;
    height: 100%;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
  }

  .option-viewer-body {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center; /* Center content vertically */
    /* Dynamic offset calculated per-panel based on actual header heights */
    /* Uses CSS custom property set by applyCentering action */
    /* Removed transition to prevent layout shifts during option changes */
  }

  .empty-type-group {
    width: min(100%, 28rem);
    margin: auto;
    padding: 1rem;
    border: 1px solid var(--theme-stroke);
    border-radius: 8px;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    text-align: center;
  }

  .empty-type-group p {
    margin: 0 0 0.35rem;
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .empty-type-group span {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact);
  }

  @container (min-width: 32rem) {
    .utility-stage {
      --settings-utility-stage-height: 14rem;
    }

    .utility-stage.settings-stage {
      --settings-utility-stage-height: 15rem;
    }

    .utility-stage.single-row-settings-stage {
      --settings-utility-stage-height: 5.5rem;
    }
  }

  /* Tall inline pickers have room to dedicate to the open utility tray. Short
     inline pickers layer it over the grid. Stacked phones use the workspace
     popover above the header instead of this disclosure. */
  @container (min-height: 40rem) {
    .utility-disclosure {
      position: relative;
      top: auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .utility-shell,
    .type-navigation,
    .utility-stage,
    .workspace-utility-panel {
      transition: none;
    }
  }
</style>
