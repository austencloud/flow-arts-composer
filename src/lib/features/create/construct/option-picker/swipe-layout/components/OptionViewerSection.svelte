<!--
OptionViewerSection.svelte - Section component for option picker

Renders a section with:
- Section header with letter type
- Grid of pictographs for that letter type
- Index-keyed slots so props/arrows transition in place on data change
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { describePictograph } from "#lib/shared/pictograph/shared/domain/utils/pictograph-description.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import {
    reversalDetector as _reversalDetector,
    type ReversalDetector,
  } from "#lib/shared/create/services/reversal-detector.js";
  import type { PictographWithReversals } from "#lib/shared/create/services/reversal-detector.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import {
    calculateFitSize as calculateGridFitSize,
    calculateOptimalColumnLayout,
    headerFitsBesideTiles,
  } from "../../services/option-grid-fit-calculator";
  import { onMount, untrack } from "svelte";

  const DEFAULT_COLUMN_OPTIONS: readonly number[] = [4, 6, 8];
  // SectionHeader's height until a rendered one has been measured.
  const HEADER_HEIGHT_GUESS = 54;
  import { observeSettledResize } from "#lib/shared/panels/panel-motion.js";
  import { getLetterBorderColors } from "#lib/shared/pictograph/shared/utils/letter-border-utils.js";
  import OptionPictographCell from "./OptionPictographCell.svelte";
  import SectionHeader from "./SectionHeader.svelte";
  import TypeGroupLabel from "./TypeGroupLabel.svelte";
  import PictographContextMenuHost from "#lib/shared/pictograph/shared/components/context-menu/PictographContextMenuHost.svelte";
  import type { PreparedPictographData } from "#lib/shared/pictograph/option/prepared-pictograph-data.js";
  import { tryGetOptionAuditionContext } from "../../context/option-audition-context";
  import { tryGetOptionMarkContext } from "../../context/option-mark-context";
  import OptionMark from "../../components/OptionMark.svelte";
  import { createHoldToAuditionAttachment } from "../../services/hold-to-audition";
  import DoubleFloatOptionRows from "../../components/DoubleFloatOptionRows.svelte";
  import {
    buildDoubleFloatOptionRows,
    countDoubleFloatPathGroups,
  } from "../../services/double-float-option-groups";
  import { emanate } from "#lib/shared/transitions/emanate.js";
  import { noteArrivalOrigin } from "#lib/features/create/shared/workspace-panel/sequence-display/services/arrival-origin.js";
  import {
    optionCardEmanate,
    tryGetOptionSheetOpeningContext,
  } from "../../context/option-sheet-opening-context";

  // Props - Dark mode is handled via CSS (:root.dark) not prop drilling
  const {
    letterType = "mixed",
    pictographs = [],
    onPictographSelected = () => {},
    layoutConfig,
    currentSequence = [],
    contentAreaBounds = null,
    forcedPictographSize,
    showHeader = true,
    showLabel = false,
    headerOnlyWithRoom = false,
    fitToViewport = false,
    onSlotClicked,
    continuationIndex = null,
    onArrowOffsetChange,
    columnOptions = DEFAULT_COLUMN_OPTIONS,
    inlineGutter,
  } = $props<{
    letterType?: string;
    pictographs?: PictographData[];
    onPictographSelected?: (pictograph: PictographData) => void;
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
    contentAreaBounds?: { left: number; right: number; width: number } | null;
    forcedPictographSize?: number;
    showHeader?: boolean;
    /** A one-line type name above the tiles where the header doesn't fit. */
    showLabel?: boolean;
    /** Show the header only where the tiles can spare the height. Phone-tier
     *  pickers fill their height with the grid. */
    headerOnlyWithRoom?: boolean;
    fitToViewport?: boolean;
    onSlotClicked?: (typeSection: string, slotIndex: number) => void;
    continuationIndex?: number | null;
    /** Reports how far the tiles' center sits below this section's center
     *  (half the header block above them), so the carousel can center its
     *  arrows on the tiles rather than on the header plus tiles. */
    onArrowOffsetChange?: (offset: number) => void;
    /** Column counts the fitted grid may choose between. Construct's rail
     *  tier narrows this so a group of 16 sits as a 4x4 block. */
    columnOptions?: readonly number[];
    /** The grid's side insets in px. The tile size is fitted to the width
     *  less both, so no tile comes closer to the picker's edge. Without it
     *  the grid keeps its 4px insets and fits tiles to the full width. */
    inlineGutter?: { start: number; end: number };
  }>();

  // Each choice's moves, read after its short "Add C" name (see OptionCard).
  const descriptionIdBase = $props.id();

  // Width the fitter must leave free beside the tiles.
  const gutterWidth = $derived(
    inlineGutter ? inlineGutter.start + inlineGutter.end : 0
  );

  // Services - resolve synchronously to avoid first-render sizing issues
  let hapticService: HapticFeedback | null = null;
  const reversalDetector: ReversalDetector = _reversalDetector;
  const auditionContext = tryGetOptionAuditionContext();
  const marks = tryGetOptionMarkContext();
  // Cards arrive from the landed start cell while the sheet opens.
  const sheet = tryGetOptionSheetOpeningContext();

  onMount(() => {
    hapticService = getHapticFeedback();
  });

  // Pictographs are already filtered when passed to this component
  const sectionPictographs = $derived(() => pictographs);

  // Reversal dots describe how each option relates to the sequence the option
  // SET was generated for.
  //
  // Reading the live sequence here meant that committing a step re-derived every
  // mounted cell against options that were about to be replaced wholesale — the
  // dots were added and removed across the whole grid on the very frame the pick
  // lands, then thrown away when the next option set resolved. Keying on array
  // identity is not enough: a reorder hands down a new array holding the same
  // options, which would re-snapshot against the grown sequence. So the snapshot
  // is keyed on set membership, which only changes when the picker genuinely
  // loads a different set of options.
  let frameMembers: ReadonlySet<PictographData> = new Set();
  let frameSequence: PictographData[] = [];
  function sequenceForOptionFrame(frame: PictographData[]): PictographData[] {
    if (
      frame.length !== frameMembers.size ||
      !frame.every((option) => frameMembers.has(option))
    ) {
      frameMembers = new Set(frame);
      frameSequence = untrack(() => currentSequence);
    }
    return frameSequence;
  }

  // Get pictographs with reversal information - updates when the option set changes
  const displayedItems = $derived(() => {
    const frame = sectionPictographs();
    return reversalDetector.detectReversalsForOptions(
      sequenceForOptionFrame(frame),
      frame
    );
  });
  const doubleFloatRows = $derived(() =>
    buildDoubleFloatOptionRows(displayedItems())
  );

  // Reactive container element for measuring available space
  let sectionContainer = $state<HTMLDivElement>();
  let availableWidth = $state(0);
  let availableHeight = $state(0);
  let actualHeaderHeight = $state(0);
  // The last height a visible header measured. Unlike actualHeaderHeight it
  // survives the header leaving, so the room check below stays settled.
  let headerRoomNeeded = $state(HEADER_HEIGHT_GUESS);

  const headerVisible = $derived.by(() => {
    if (!showHeader) return false;
    if (!headerOnlyWithRoom) return true;
    // Double-float rows add their own labels, so tile counts don't give their
    // height.
    if (doubleFloatRows()) return false;
    const width = contentAreaBounds?.width || availableWidth;
    if (!width || !availableHeight) return false;
    return headerFitsBesideTiles({
      itemCount: displayedItems().length,
      availableWidth: width - gutterWidth,
      availableHeight,
      gridGap: parseInt(layoutConfig?.gridGap || "8px"),
      maxSize: layoutConfig?.pictographSize || 144,
      columnOptions,
      headerHeight: headerRoomNeeded,
    });
  });

  // Effect 1: Width measurement from contentAreaBounds or container
  $effect(() => {
    // Use contentAreaBounds if available (from HorizontalSwipeContainer)
    if (contentAreaBounds && contentAreaBounds.width > 0) {
      availableWidth = contentAreaBounds.width;
      return;
    }

    // Otherwise measure container width
    if (!sectionContainer) return;

    // Capture reference for closure (TypeScript flow analysis)
    const container = sectionContainer;

    const measureWidth = () => {
      availableWidth = container.getBoundingClientRect().width;
    };

    // Initial measurement; later ones wait out any tool panel slide.
    measureWidth();
    return observeSettledResize(container, measureWidth);
  });

  // Effect 2: Height measurement from viewport
  // The section container can overflow the viewport, so we need the viewport's actual height
  $effect(() => {
    if (!sectionContainer) return;

    const viewport = sectionContainer.closest(
      ".embla__viewport"
    ) as HTMLElement;
    if (!viewport) return;

    const measureViewportHeight = () => {
      const viewportRect = viewport.getBoundingClientRect();
      const viewportStyles = window.getComputedStyle(viewport);
      const paddingTop = parseFloat(viewportStyles.paddingTop) || 0;
      const paddingBottom = parseFloat(viewportStyles.paddingBottom) || 0;

      // Available height = viewport height minus padding
      availableHeight = viewportRect.height - paddingTop - paddingBottom;
    };

    // Initial measurement; later ones wait out any tool panel slide.
    measureViewportHeight();
    return observeSettledResize(viewport, measureViewportHeight);
  });

  // Effect 3: Header height measurement
  $effect(() => {
    if (!headerVisible) {
      actualHeaderHeight = 0;
      return;
    }

    if (!sectionContainer) return;

    const header = sectionContainer.querySelector(
      ".section-header"
    ) as HTMLElement;
    if (!header) return;

    const measureHeaderHeight = () => {
      const headerRect = header.getBoundingClientRect();
      actualHeaderHeight = headerRect.height;
      if (headerRect.height > 0) headerRoomNeeded = headerRect.height;
    };

    // Initial measurement; later ones wait out any tool panel slide.
    measureHeaderHeight();
    return observeSettledResize(header, measureHeaderHeight);
  });

  // Effect 4: where the tiles sit relative to the section's center. offsetTop
  // ignores the carousel's transforms, and the value only changes when the
  // header block does, so the arrows move at most once per real change.
  $effect(() => {
    const report = onArrowOffsetChange;
    const section = sectionContainer;
    if (!report || !section) return;

    const measure = () => {
      const content =
        section.querySelector<HTMLElement>(":scope > .pictographs-grid") ??
        (section.lastElementChild as HTMLElement | null);
      if (!content) return;
      report((content.offsetTop - section.offsetTop) / 2);
    };

    measure();
    return observeSettledResize(section, measure);
  });

  // Calculate optimal pictograph size and grid columns based on available space
  // CRITICAL: Considers BOTH width AND height constraints to prevent overflow
  // Size calculation delegated to GridFitCalculator service
  const optimalLayout = $derived(() => {
    const groupedRows = doubleFloatRows();
    const rawItemCount = groupedRows
      ? countDoubleFloatPathGroups(groupedRows)
      : displayedItems().length;
    const safeItemCount = Math.max(rawItemCount, 1);
    const maxColumns = layoutConfig?.optionsPerRow || 4;
    const columns = Math.min(maxColumns, safeItemCount);
    const basePictographSize = layoutConfig?.pictographSize || 144;
    const gridGapValue = parseInt(layoutConfig?.gridGap || "8px");
    const targetSize = forcedPictographSize ?? basePictographSize;

    // When fitToViewport is true (mobile + continuous filter), calculate size
    // to ensure all options fit within the container without scrolling
    if (
      fitToViewport &&
      layoutConfig?.containerHeight &&
      layoutConfig?.containerWidth
    ) {
      // Account for header, floating filter button, and padding
      const headerSpace = showHeader ? 50 : 0;
      const filterButtonSpace = 44;
      const horizontalPadding = 24;
      const verticalPadding = 24;
      const effectiveHeight =
        layoutConfig.containerHeight -
        headerSpace -
        filterButtonSpace -
        verticalPadding;
      const effectiveWidth = layoutConfig.containerWidth - horizontalPadding;

      const result = calculateOptimalColumnLayout({
        itemCount: rawItemCount,
        availableWidth: effectiveWidth,
        availableHeight: effectiveHeight,
        gridGap: gridGapValue,
        maxSize: basePictographSize,
        columnOptions,
      });

      return {
        columns: result.columns,
        pictographSize: result.pictographSize,
        gridColumns: result.gridColumns,
      };
    }

    if (forcedPictographSize !== undefined) {
      return {
        columns,
        pictographSize: targetSize,
        gridColumns: `repeat(${columns}, ${targetSize}px)`,
      };
    }

    // Use contentAreaBounds directly if available (the actual space between navigation arrows)
    const measuredWidth = contentAreaBounds?.width || availableWidth;
    const effectiveWidth = measuredWidth
      ? Math.max(0, measuredWidth - gutterWidth)
      : 0;
    const effectiveHeight =
      availableHeight || layoutConfig?.containerHeight || 0;

    // If no available dimensions yet, use conservative fallback
    if (!effectiveWidth || !effectiveHeight) {
      const containerWidth = layoutConfig?.containerWidth || 800;
      const estimatedAvailableWidth = Math.max(containerWidth - 80, 300);

      const result = calculateOptimalColumnLayout({
        itemCount: rawItemCount,
        availableWidth: estimatedAvailableWidth,
        availableHeight: effectiveHeight || 400,
        gridGap: gridGapValue,
        maxSize: basePictographSize,
        columnOptions,
      });

      return {
        columns: result.columns,
        pictographSize: result.pictographSize,
        gridColumns: result.gridColumns,
      };
    }

    // Compare column layouts and pick whichever produces larger pictographs
    const adjustedHeight = effectiveHeight - actualHeaderHeight;
    const result = calculateOptimalColumnLayout({
      itemCount: rawItemCount,
      availableWidth: effectiveWidth,
      availableHeight: adjustedHeight,
      gridGap: gridGapValue,
      maxSize: basePictographSize,
      columnOptions,
    });

    return {
      columns: result.columns,
      pictographSize: result.pictographSize,
      gridColumns: result.gridColumns,
    };
  });

  // Context menu for visibility toggles
  let contextMenuHost: PictographContextMenuHost;

  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    contextMenuHost.openContextMenu(e.clientX, e.clientY);
  }

  function toPictographData(
    pictographWithReversals: PictographWithReversals
  ): PictographData {
    const { leftReversal, rightReversal, ...pictographData } =
      pictographWithReversals;
    return pictographData as PictographData;
  }

  const holdToAudition = createHoldToAuditionAttachment({
    isDisabled: () => !auditionContext,
    onStart: (node) => {
      const index = Number(node.dataset.optionIndex);
      const pictograph = displayedItems()[index];
      return pictograph
        ? (auditionContext?.start(toPictographData(pictograph)) ?? false)
        : false;
    },
    onEnd: () => auditionContext?.end(),
  });

  // Handle pictograph selection
  function handlePictographClick(
    pictographWithReversals: PictographWithReversals,
    index: number
  ) {
    // Trigger haptic feedback for pictograph selection
    hapticService?.trigger("selection");

    // Report slot click for continuation reordering
    onSlotClicked?.(letterType, index);

    // Extract the original PictographData for selection (remove reversal flags)
    onPictographSelected(toPictographData(pictographWithReversals));
  }
</script>

<div
  class="option-viewer-section"
  bind:this={sectionContainer}
  style:--section-width={contentAreaBounds
    ? `${contentAreaBounds.width}px`
    : "100%"}
  data-letter-type={letterType}
>
  <!-- Section Header -->
  {#if headerVisible}
    <SectionHeader {letterType} />
  {:else if showLabel}
    <TypeGroupLabel {letterType} />
  {/if}

  <!-- Section Content - Index-keyed so components stay mounted,
       arrows/props transition in place via their own CSS transforms -->
  {#if doubleFloatRows()}
    <DoubleFloatOptionRows
      rows={doubleFloatRows()!}
      previewSize={optimalLayout().pictographSize}
      {continuationIndex}
      onSelect={(option, originalIndex) => {
        const displayed = displayedItems()[originalIndex];
        if (displayed) handlePictographClick(displayed, originalIndex);
        else onPictographSelected(option);
      }}
    />
  {:else}
    <div
      class="pictographs-grid"
      style:padding-inline={inlineGutter
        ? `${inlineGutter.start}px ${inlineGutter.end}px`
        : undefined}
      style:grid-template-columns={optimalLayout().gridColumns}
      style:gap={layoutConfig?.gridGap || "16px"}
    >
      {#each displayedItems() as pictograph, index (index)}
        {@const borderColors = getLetterBorderColors(pictograph.letter)}
        {@const mark = marks?.isMarked(pictograph) ? marks.mark : null}
        {@const descriptionId = `${descriptionIdBase}-${index}`}
        <button
          class="pictograph-option"
          class:continuation={continuationIndex === index}
          onclick={(event) => {
            // The step's arrival grows out of this option, so note it first.
            noteArrivalOrigin(event.currentTarget);
            handlePictographClick(pictograph, index);
          }}
          oncontextmenu={handleContextMenu}
          style:width="{optimalLayout().pictographSize}px"
          style:height="{optimalLayout().pictographSize}px"
          style:--border-primary={borderColors.primary}
          style:--border-secondary={borderColors.secondary}
          style:--pictograph-size="{optimalLayout().pictographSize}px"
          data-testid="option-item"
          data-option-key={pictograph.id}
          data-marked={mark ? "" : undefined}
          data-letter={pictograph.letter}
          data-option-index={index}
          data-ghost="safe"
          data-ghost-kind="option"
          aria-label={`${t("create_option_add_preview", {
            letter: pictograph.letter ?? t("create_option_movement"),
          })}${mark ? ` ${mark.label}.` : ""}`}
          aria-describedby={descriptionId}
          aria-keyshortcuts="Shift+Space"
          title={t("create_ui_tap_to_add_hold_to_preview")}
          {@attach holdToAudition}
          in:emanate|global={optionCardEmanate(sheet, index)}
        >
          <span id={descriptionId} class="sr-only"
            >{describePictograph(pictograph)}</span
          >
          <OptionPictographCell
            pictographData={pictograph as PreparedPictographData}
            leftReversal={pictograph.leftReversal || false}
            rightReversal={pictograph.rightReversal || false}
          />
          <OptionMark {mark} />
        </button>
      {/each}
    </div>
  {/if}
</div>

<PictographContextMenuHost bind:this={contextMenuHost} />

<style>
  .option-viewer-section {
    /* Use the content area bounds width when available */
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 100%; /* Prevent section from exceeding container width */
    max-height: 100%; /* Prevent section from exceeding container height */
    box-sizing: border-box;
    overflow: hidden; /* Clip any overflow rather than letting it spill */
  }

  .pictographs-grid {
    display: grid;
    justify-content: center;
    justify-items: center;
    align-content: start; /* Align grid rows to top, close to header */
    width: 100%;
    max-width: 100%; /* Prevent grid from exceeding container width */
    gap: 8px;
    padding: 0 4px; /* Prevent edge clipping when grid is centered */
    box-sizing: border-box;
    overflow: hidden; /* Clip any overflow */
  }

  .pictograph-option {
    background: transparent;
    border: none;
    border-radius: 0px;
    padding: 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    box-sizing: border-box;
    overflow: hidden;
    box-shadow: var(--option-card-shadow);
    /* Transform only. `filter` and `box-shadow` tweens re-rasterised the whole
       cell — pictograph SVG included — on every frame of a 300ms hover, on a
       grid that mounts dozens of these. The lift now animates on the compositor
       and the brightness cue moved to the veil below. */
    transition: transform var(--duration-emphasis) var(--ease-standard);
    touch-action: manipulation;
    -webkit-touch-callout: none;
    user-select: none;
  }

  /* Hover / focus / audition brightness, as a compositor-friendly veil. */
  .pictograph-option::after {
    content: "";
    position: absolute;
    inset: 0;
    background: #fff;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--duration-emphasis) var(--ease-standard);
  }

  .pictograph-option.continuation {
    box-shadow:
      0 0 0 2px var(--theme-accent, #3b82f6),
      var(--option-card-shadow);
  }

  .pictograph-option:disabled {
    cursor: not-allowed;
    pointer-events: none;
  }

  /* Desktop hover - only on hover-capable devices */
  @media (hover: hover) {
    .pictograph-option:hover {
      z-index: 1;
      transform: scale(1.05);
      box-shadow: var(--option-card-shadow-hover);
    }

    .pictograph-option:hover::after {
      opacity: 0.05;
    }
  }

  /* Mobile/universal active state */
  .pictograph-option:active {
    transform: scale(0.97);
  }

  .pictograph-option:global(.option-audition-active) {
    z-index: 4;
    transform: translateY(-6px) scale(1.08);
    box-shadow:
      0 0 0 3px
        color-mix(in srgb, var(--theme-accent, #3b82f6) 70%, transparent),
      0 14px 28px -14px
        color-mix(in srgb, var(--border-primary) 70%, transparent),
      var(--option-card-shadow-hover);
    transition: transform var(--duration-emphasis) var(--ease-spring);
  }

  .pictograph-option:global(.option-audition-active)::after {
    opacity: 0.08;
    transition: opacity var(--duration-fast) var(--ease-standard);
  }

  .pictograph-option:focus-visible {
    outline: 2px solid var(--theme-accent, #3b82f6);
    outline-offset: 2px;
  }

  .pictograph-option:focus-visible::after {
    opacity: 0.05;
  }

  @media (prefers-reduced-motion: reduce) {
    .pictograph-option,
    .pictograph-option::after {
      transition: none;
    }

    .pictograph-option:hover,
    .pictograph-option:global(.option-audition-active) {
      transform: none;
    }
  }
</style>
