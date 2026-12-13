<!-- StepGrid.svelte - Responsive step grid with display animations -->
<script lang="ts">
  import { isConstructWorkbench } from "#lib/features/create/shared/services/construct-workbench.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getDeviceDetector } from "#lib/shared/device/get-device-detector.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import type { StepClickModifiers } from "#lib/features/create/shared/state/selection/grid-range-selection.js";
  import type { DeviceDetector } from "#lib/shared/device/services/device-detector.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import type { BuildModeId } from "#lib/shared/foundation/ui/ui-types.js";
  import type { StartPlacementData } from "#lib/shared/foundation/domain/models/start-placement-data.js";
  import type { TimeSignatureKey } from "#lib/shared/foundation/domain/models/time-signature.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type { ConstructOptionAudition } from "#lib/shared/create/domain/construct-option-audition.js";
  import type { PendingRepeat } from "#lib/shared/create/domain/loop-goal-display.js";
  import type {
    MandalaPathShape,
    MandalaRenderOptions,
  } from "#lib/shared/mandala/domain/mandala-types.js";
  import { createStepData } from "#lib/shared/foundation/domain/factories/create-step-data.js";
  import { createRootFontRamp } from "#lib/shared/ui/root-font-ramp.svelte.js";
  import { onMount, untrack } from "svelte";
  import {
    createStepGridDisplayState,
    isPendingGenerationAnimation,
    setPendingGenerationAnimation,
    type PictographAuditionRequest,
    type PictographArrivalRequest,
    type PictographStageRequest,
  } from "#lib/features/create/shared/workspace-panel/sequence-display/state/step-grid-display-state.svelte.js";
  import { createScrollState } from "#lib/features/create/shared/workspace-panel/sequence-display/state/scroll-state.svelte.js";
  import { observeSettledResize } from "#lib/shared/panels/panel-motion.js";
  import {
    calculateGridVerticalCenterOffset,
    calculateGridLayout,
    calculateStepWaveBand,
    calculateTimelineUnitSize,
    calculateWorkbenchTimelineRows,
    calculateTimelinePadding,
    clampTimelineUnitSizeToHeight,
    fitTimelineRows,
    timelineRowUnits,
    TIMELINE_FIT_MIN_UNIT,
    TIMELINE_TOUCH_FLOOR,
    WORKBENCH_EDGE_RESERVE,
  } from "#lib/shared/create/utils/grid-calculations.js";
  import { MIN_LEGIBLE_PICTOGRAPH_SIZE } from "#lib/shared/pictograph/shared/domain/constants/pictograph-legibility.js";
  import { formatDurationCompact } from "../../../domain/models/duration-pattern-data";
  import type { ArrivalRect } from "../domain/pictograph-arrival-geometry";
  import { getArrivalPresentedStepCount } from "../domain/pictograph-arrival-layout";
  import { getPictographArrivalPresentation } from "../domain/pictograph-arrival-presentation";
  import PictographArrivalStage from "./PictographArrivalStage.svelte";
  import WorkspaceGrid from "./WorkspaceGrid.svelte";
  import { isConstructPhoneTier } from "#lib/features/create/construct/services/construct-phone-split.js";
  import { generateFoldFit } from "#lib/features/create/shared/components/sequence-actions/sequence-actions-fit.svelte";
  import type { GridJoin } from "@tka/tka-types";
  import { gridJoinCellResolver } from "@tka/render-core";
  import {
    createStableStepIdentities,
    type HistoryTransitionPlan,
  } from "#lib/features/create/shared/services/history-transition-planner.js";

  // Services
  const hapticService = getHapticFeedback();
  const deviceDetector = getDeviceDetector();

  let {
    steps,
    startPlacement = null,
    onStepClick,
    onStartClick,
    onStepDelete,
    onStepLongPress,
    selectedStepNumber = null,
    autoFocusSelectedStep = true,
    removingStepIndex = null,
    removingStepIndices = new Set<number>(),
    isClearing = false,
    historyTransition = null,
    historyTransitionEpoch = 0,
    practiceStepNumber = null,
    isSideBySideLayout = false,
    shouldOrbitAroundCenter = false,
    activeMode = null,
    builderHopProgress = null,
    isTimelineMode = false,
    manualColumnCount = null,
    highlightedSteps = null,
    heightSizingRowThreshold = undefined,
    stableColumnCount = null,
    narrowMaxColumns = null,
    preferWidthSizingOnNarrow = false,
    allowFewStepOverflowOnNarrow = true,
    fitAllSteps = false,
    sizingProfile = "workbench",
    stepIdentityMode = "step",
    stepIdentityPrefix = "step-grid",
    selectedStepNumbers = new Set<number>(),
    isMultiSelectMode = false,
    onStartLongPress,
    onDurationChange,
    onMandalaClick,
    timeSignature = undefined,
    leftPropTypeOverride = undefined,
    rightPropTypeOverride = undefined,
    fanAppearanceOverride = undefined,
    leftBuugengFlippedOverride = undefined,
    rightBuugengFlippedOverride = undefined,
    leftColorOverride = undefined,
    rightColorOverride = undefined,
    sequenceWord = "",
    arrivalSequence = null,
    optionAudition = null,
    onAuditionReady,
    onAuditionCompleted,
    onAuditionDismiss,
    posePicker = false,
    observeScroll = true,
    shrinkToFit = false,
    gridJoin = null,
    pendingRepeat = null,
    partLength = null,
    openedFrom = null,
    figureSteps = null,
  } = $props<{
    steps: ReadonlyArray<StepData> | StepData[];
    startPlacement?: StartPlacementData | StepData | null;
    onStepClick?: (stepNumber: number, modifiers?: StepClickModifiers) => void;
    onStartClick?: () => void;
    onStepDelete?: (stepNumber: number) => void;
    onStepLongPress?: (stepNumber: number) => void;
    selectedStepNumber?: number | null;
    /** Prevent playback-driven selection from stealing focus from nearby UI. */
    autoFocusSelectedStep?: boolean;
    removingStepIndex?: number | null;
    removingStepIndices?: Set<number>;
    isClearing?: boolean;
    historyTransition?: HistoryTransitionPlan | null;
    historyTransitionEpoch?: number;
    practiceStepNumber?: number | null;
    isSideBySideLayout?: boolean;
    shouldOrbitAroundCenter?: boolean;
    activeMode?: BuildModeId | null;
    /**
     * Assemble's running hop, 0 to 1, or null: the slot mandala draws a new
     * beat in on this clock so the line keeps pace with the prop.
     */
    builderHopProgress?: number | null;
    isTimelineMode?: boolean;
    manualColumnCount?: number | null;
    highlightedSteps?: Map<number, { bg: string; border: string }> | null;
    heightSizingRowThreshold?: number;
    stableColumnCount?: number | null;
    narrowMaxColumns?: number | null;
    preferWidthSizingOnNarrow?: boolean;
    allowFewStepOverflowOnNarrow?: boolean;
    /** Fit the whole sequence in the container instead of scrolling it. */
    fitAllSteps?: boolean;
    /** Preview grids trade edit-hover breathing room for larger notation. */
    sizingProfile?: "workbench" | "preview";
    /** Keep visual positions alive while a preview swaps to another sequence. */
    stepIdentityMode?: "step" | "slot";
    /** Namespaces slot identities so independent grids never share motion caches. */
    stepIdentityPrefix?: string;
    selectedStepNumbers?: Set<number>;
    isMultiSelectMode?: boolean;
    onStartLongPress?: () => void;
    onDurationChange?: (stepNumber: number, newDuration: number) => void;
    onMandalaClick?: (
      variant: MandalaRenderOptions["show"],
      pathShape: MandalaPathShape
    ) => void;
    timeSignature?: TimeSignatureKey;
    /** Override prop type for left hand. Used by demos/previews to bypass global settings. */
    leftPropTypeOverride?: PropType;
    /** Override prop type for right hand. Used by demos/previews to bypass global settings. */
    rightPropTypeOverride?: PropType;
    fanAppearanceOverride?: FanAppearance;
    leftBuugengFlippedOverride?: boolean;
    rightBuugengFlippedOverride?: boolean;
    /** Display-only color for the blue-hand prop and arrow. */
    leftColorOverride?: string;
    /** Display-only color for the red-hand prop and arrow. */
    rightColorOverride?: string;
    sequenceWord?: string;
    arrivalSequence?: SequenceData | null;
    optionAudition?: ConstructOptionAudition | null;
    onAuditionReady?: (requestId: number, autoplay: boolean) => void;
    onAuditionCompleted?: (requestId: number) => void;
    onAuditionDismiss?: (requestId: number) => void;
    /**
     * Choose Start picker. Step tiles render pose-only (grid and props) so
     * each reads as the pose after its beat; the start tile keeps its glyphs
     * so it still reads as the current start.
     */
    posePicker?: boolean;
    /** The hidden editor does not need to recompute overflow while playback owns the stage. */
    observeScroll?: boolean;
    /** The save view's card is a still picture of the whole word and a phone
     *  leaves it a short band. It can't be scrolled, so every row has to fit. */
    shrinkToFit?: boolean;
    /**
     * The join of the sequence these steps belong to (`sequence.conjoined`).
     * Every cell, the start cell and the arrival stage draw on the joined
     * grids, as the sequence's card and animation do. Null: one grid.
     */
    gridJoin?: GridJoin | null;
    /** A LOOP's repeat waiting under the steps (the LOOP tab). */
    pendingRepeat?: PendingRepeat | null;
    /** Steps in one repetition of a made LOOP; each starts its own row. */
    partLength?: number | null;
    /** Where the steps a folded LOOP hid begin, once they show. */
    openedFrom?: number | null;
    /** The steps the trail pictures draw, when the grid shows fewer. */
    figureSteps?: ReadonlyArray<StepData> | null;
  }>();

  // State management
  const displayState = createStepGridDisplayState();
  const scrollState = createScrollState();

  // Container dimensions for responsive sizing
  let containerWidth = $state(0);
  let containerHeight = $state(0);
  let containerRef: HTMLElement | undefined = $state();
  let scrollContainerRef: HTMLElement | undefined = $state();
  let workspaceGridRef:
    | {
        captureArrivalLayout: () => void;
        playArrivalLayout: () => void;
      }
    | undefined = $state();

  const activeArrivalRequest = $derived<PictographArrivalRequest | null>(
    isConstructWorkbench(activeMode) ? displayState.arrivalRequest : null
  );
  const activeOptionAudition = $derived(
    isConstructWorkbench(activeMode) ? optionAudition : null
  );
  const activeAuditionRequest = $derived.by(
    (): PictographAuditionRequest | null => {
      if (!activeOptionAudition) return null;

      return {
        intent: "audition",
        stepIndex: activeOptionAudition.stepNumber - 1,
        requestId: activeOptionAudition.requestId,
        owner: "stage",
        phase: "preview",
      };
    }
  );
  const activeStageRequest = $derived<PictographStageRequest | null>(
    activeArrivalRequest ?? activeAuditionRequest
  );
  const activeStageSequence = $derived(
    activeArrivalRequest
      ? arrivalSequence
      : (activeOptionAudition?.sequence ?? null)
  );

  // Committing an option updates the document immediately so undo, saving, and
  // the next option load stay responsive. The grid keeps presenting the prior
  // step list until the staged pictograph begins its landing gesture.
  const presentedStepCount = $derived(
    getArrivalPresentedStepCount(steps.length, activeArrivalRequest)
  );
  // Each cell carries the sequence's join, the way the card cells get it.
  // On one grid the step list passes through as it is.
  const withGridJoin = $derived(gridJoinCellResolver({ conjoined: gridJoin }));
  const presentedSteps = $derived.by(() => {
    const shown =
      presentedStepCount === steps.length
        ? steps
        : steps.slice(0, presentedStepCount);
    return gridJoin ? shown.map(withGridJoin) : shown;
  });
  const figureCells = $derived(
    figureSteps && gridJoin ? figureSteps.map(withGridJoin) : figureSteps
  );
  const presentedStartPlacement = $derived(
    gridJoin && startPlacement ? withGridJoin(startPlacement) : startPlacement
  );

  // A step still on its way in is already counted in the waiting repeat, but
  // the grid shows the old steps until it lands. Until then the repeat that
  // matches what is on screen stays, so the two rows always agree.
  let matchedRepeat: PendingRepeat | null = null;
  const shownRepeat = $derived.by((): PendingRepeat | null => {
    if (!isTimelineMode || !pendingRepeat) {
      matchedRepeat = null;
      return null;
    }
    if (pendingRepeat.count === presentedSteps.length) {
      matchedRepeat = pendingRepeat;
    }
    return matchedRepeat?.count === presentedSteps.length
      ? matchedRepeat
      : null;
  });
  const waitingSteps = $derived.by((): StepData[] => {
    if (!shownRepeat) return [];
    if (shownRepeat.steps) {
      return gridJoin
        ? shownRepeat.steps.map(withGridJoin)
        : [...shownRepeat.steps];
    }
    return presentedSteps.map((step: StepData, index: number) =>
      createStepData({
        id: `loop-slot-${index}`,
        stepNumber: presentedSteps.length + index + 1,
        duration: step.duration,
        isBlank: true,
      })
    );
  });
  const layoutSteps = $derived(
    waitingSteps.length > 0
      ? [...presentedSteps, ...waitingSteps]
      : presentedSteps
  );

  /** Past this, a repetition may wrap so its cells stay readable. */
  const LONGEST_REPETITION_ROW = 8;
  const repetitionLength = $derived(shownRepeat?.count ?? partLength);
  // A repetition of one step stays on one line with the rest, so the grid is
  // never a column of single cells. When the whole LOOP fits, fitTimelineRows
  // may still put it two to a row if that draws it bigger (`fewerPerRow`).
  const rowPartLength = $derived(
    repetitionLength !== null && repetitionLength > 1 ? repetitionLength : null
  );
  const alignedColumnCount = $derived.by(() => {
    if (repetitionLength === null) return manualColumnCount;
    if (repetitionLength === 1) {
      return Math.min(layoutSteps.length, LONGEST_REPETITION_ROW);
    }
    return repetitionLength <= LONGEST_REPETITION_ROW
      ? repetitionLength
      : Math.ceil(repetitionLength / 2);
  });

  // An editable workbench needs room for its selected-cell glow and scale pop.
  // A passive preview has no such interaction, so it spends that edge reserve
  // on the notation instead. WorkspaceGrid consumes this same value as padding
  // so the sizing calculation and painted content box stay aligned.
  const edgeReserve = $derived(
    sizingProfile === "preview" ? 4 : WORKBENCH_EDGE_RESERVE
  );

  // The cell cap is a px constant, so on a surface that ramps its root font for
  // large displays every rem around the grid grows while the pictographs stay
  // 1080p-sized. Scaling the cap by the same ramp keeps them in lockstep. The
  // app shell does not ramp, so this resolves to the stock cap there.
  const BASE_MAX_CELL_SIZE = 200;
  const PREVIEW_MAX_CELL_SIZE = 360;
  const rootFontRamp = createRootFontRamp();
  const rampedMaxCellSize = $derived(rootFontRamp.scaled(BASE_MAX_CELL_SIZE));

  // On Construct's phone tier the workspace is a short band above the option
  // grid. Its usual column table ignores height, so a second row could slide
  // under the rail; there the grid picks whichever column count shows every
  // step largest instead, but only while that stays legible (see
  // legibleCellSize below). Past that the grid keeps legible cells and
  // scrolls. The timeline rows take their beats per row from the same column
  // count.
  const fitsConstructPhoneBand = $derived(
    isConstructWorkbench(activeMode) &&
      isConstructPhoneTier({
        width: containerWidth,
        stacked: !isSideBySideLayout,
      })
  );

  // Generate on a narrow phone folds its settings to one row under a made
  // sequence (GeneratePanel) and hands the workspace that height. The usual
  // column table ignores height, so the steps stayed the size they had above
  // the cards; there the grid fits every step as large as the band allows,
  // like Construct's band, with the same legibility floor.
  const fitsGenerateFoldedBand = $derived(
    activeMode === "generate" && generateFoldFit.active
  );

  // Generate side by side gives the sequence the whole workspace, and the
  // usual table holds a made sequence at the width of a full row: 125px on a
  // 1440x900 laptop with most of the height empty. It fits the same way as
  // the folded band, so a row may hold an even share of a repetition (rows of
  // two) when that draws the steps larger. The legibility floor is unchanged.
  // A phone on its side keeps the usual table: its workspace is too short for
  // the floor, so a fit there pushed the last steps below the edge.
  const GENERATE_FIT_MIN_HEIGHT = 400;
  const fitsGenerateSideBySide = $derived(
    activeMode === "generate" &&
      isSideBySideLayout &&
      sizingProfile === "workbench" &&
      containerHeight >= GENERATE_FIT_MIN_HEIGHT
  );
  const fitsGenerateBand = $derived(
    fitsGenerateFoldedBand || fitsGenerateSideBySide
  );

  // The Create workspace shrinks its pictographs to show the whole sequence
  // down to TIMELINE_FIT_MIN_UNIT (timelineFit below), and past that scrolls
  // rather than shrink them further; embedded and preview grids keep the
  // older policy.
  const legibleCellSize = $derived(
    activeMode !== null && sizingProfile === "workbench"
      ? MIN_LEGIBLE_PICTOGRAPH_SIZE
      : null
  );

  function calculateResponsiveGridLayout(
    stepCount: number,
    manualColumns: number | null | undefined = layoutColumnCount
  ) {
    const isNarrowAssemble =
      activeMode === "assemble" && containerWidth > 0 && containerWidth < 650;
    const responsiveNarrowMaxColumns = isNarrowAssemble
      ? containerWidth <= 360
        ? 2
        : 3
      : preferWidthSizingOnNarrow && containerWidth <= 400
        ? Math.min(narrowMaxColumns ?? 2, 2)
        : narrowMaxColumns;
    return calculateGridLayout(
      stepCount,
      Math.max(0, containerWidth - 2 * edgeReserve),
      Math.max(0, containerHeight - 2 * edgeReserve),
      deviceDetector,
      {
        minCellSize: sizingProfile === "preview" ? 28 : undefined,
        maxCellSize:
          sizingProfile === "preview"
            ? Math.max(rampedMaxCellSize, PREVIEW_MAX_CELL_SIZE)
            : rampedMaxCellSize,
        isSideBySideLayout,
        heightSizingRowThreshold,
        manualColumnCount: manualColumns,
        stableColumnCount:
          isConstructWorkbench(activeMode) && !isTimelineMode
            ? 4
            : stableColumnCount,
        narrowMaxColumns: responsiveNarrowMaxColumns,
        preferWidthSizingOnNarrow:
          isNarrowAssemble || preferWidthSizingOnNarrow,
        allowFewStepOverflowOnNarrow,
        fitAllSteps:
          fitAllSteps || fitsConstructPhoneBand || fitsGenerateBand,
        preferLongRows: activeMode !== null && sizingProfile === "workbench",
        // The folded band's usual layout is already under the legible size
        // (62px on a 360 phone), so its fit runs down to the workspace's own
        // fit floor. Below that a long sequence scrolls as it did before the
        // fold, rather than fitting whole at smaller steps.
        legibleCellSize: fitsGenerateFoldedBand
          ? TIMELINE_FIT_MIN_UNIT
          : legibleCellSize,
        widthPaddingRatio: sizingProfile === "preview" ? 1 : undefined,
        heightPaddingRatio: sizingProfile === "preview" ? 1 : undefined,
      }
    );
  }

  // A LOOP lays one repetition to a row, which on a phone holds its steps at
  // the width of four or more cells whatever the height. In the folded band
  // a row may hold an even share of a repetition instead (two rows of two for
  // a repetition of four), so every repetition still starts a row, when that
  // shows the steps larger. Repetitions past eight already wrap this way.
  // Generate side by side does the same.
  const layoutColumnCount = $derived.by(() => {
    const aligned = alignedColumnCount;
    if (!fitsGenerateBand || aligned === null || aligned === undefined) {
      return aligned;
    }
    let best = aligned;
    let bestSize = calculateResponsiveGridLayout(
      layoutSteps.length,
      aligned
    ).cellSize;
    // Side by side, a narrower row only counts when its rows still fit the
    // height: a long sequence in rows of two came out at the legible floor
    // and scrolled where the full rows showed every step at once.
    const availableHeight = Math.max(0, containerHeight - 2 * edgeReserve);
    for (let columns = aligned - 1; columns >= 2; columns--) {
      if (aligned % columns !== 0) continue;
      const candidate = calculateResponsiveGridLayout(
        layoutSteps.length,
        columns
      );
      const size = candidate.cellSize;
      const fitsHeight =
        !fitsGenerateSideBySide ||
        candidate.rows * size <= availableHeight + 0.5;
      if (size > bestSize && fitsHeight) {
        best = columns;
        bestSize = size;
      }
    }
    return best;
  });

  // Computed grid layout - must use $derived.by for reactive recalculation
  const gridLayout = $derived.by(() =>
    calculateResponsiveGridLayout(layoutSteps.length)
  );

  const standardGridCenterOffset = $derived(
    isTimelineMode
      ? 0
      : calculateGridVerticalCenterOffset(
          containerHeight,
          gridLayout.rows,
          gridLayout.cellSize,
          2 * edgeReserve
        )
  );

  const displayedStandardGridCenterOffset = $derived.by(() => {
    const request = activeArrivalRequest;
    if (
      isTimelineMode ||
      !request ||
      request.phase === "landing" ||
      request.owner === "cell"
    ) {
      return standardGridCenterOffset;
    }

    const previousLayout = calculateResponsiveGridLayout(request.stepIndex);
    return calculateGridVerticalCenterOffset(
      containerHeight,
      previousLayout.rows,
      previousLayout.cellSize,
      2 * edgeReserve
    );
  });

  // Timeline mode: beats per row matches the grid layout's column count so
  // swing/duration sequences show the same number of beats per row as uniform
  // sequences. Manual column count (from LOOP alignment) overrides.
  // LOOP alignment (manualColumnCount) is honored only while a row that wide
  // can still give every cell the 48px touch floor. gridLayout.columns is
  // already capped for the container (8 wide / 4 narrow), so falling back to
  // it keeps a 20-per-repeat LOOP readable instead of stamping out a row of
  // floor-sized slivers that used to run past the wrapper and get clipped.
  const TIMELINE_MIN_UNIT = 48;
  // layoutColumnCount is the LOOP alignment, or an even share of it in
  // Generate's folded band.
  const requestedBeatsPerRow = $derived.by(() => {
    const fallback = gridLayout.columns;
    const aligned = layoutColumnCount;
    if (aligned === null || aligned === undefined) return fallback;
    if (containerWidth <= 0) return aligned;

    const sizingWidth = Math.max(0, containerWidth - 2 * edgeReserve);
    const usable = sizingWidth - calculateTimelinePadding(containerWidth);
    const hasStart = Boolean(startPlacement && !startPlacement.isBlank);
    const maxUnits = Math.floor(usable / TIMELINE_MIN_UNIT);
    const maxBeats = maxUnits - (hasStart ? 1 : 0);

    if (maxBeats >= aligned) return aligned;
    return Math.max(1, Math.min(fallback, maxBeats));
  });
  // A made LOOP on Construct's phone band is the picture the moment is about:
  // the tool panel gives the grid the height the made panel does not need, so
  // its rows fit down to the touch floor instead of scrolling at legible size.
  const madeLoopOnPhoneBand = $derived(
    partLength !== null && partLength > 0 && fitsConstructPhoneBand
  );
  // The Create workspace shows the whole sequence when its cells can stay at
  // least TIMELINE_FIT_MIN_UNIT: smaller cells, or twice as many to a row on
  // a wide host. Past that it keeps legible cells and scrolls.
  const timelineFit = $derived.by(() => {
    if (!isTimelineMode || legibleCellSize === null) return null;
    return fitTimelineRows({
      steps: layoutSteps,
      beatsPerRow: requestedBeatsPerRow,
      sizingWidth: Math.max(0, containerWidth - 2 * edgeReserve),
      containerHeight,
      popReserve: edgeReserve,
      hasStart: Boolean(startPlacement && !startPlacement.isBlank),
      isNarrow: containerWidth > 0 && containerWidth < 650,
      shrinkToFit,
      partLength: rowPartLength,
      minUnit: madeLoopOnPhoneBand ? TIMELINE_TOUCH_FLOOR : undefined,
      fewerPerRow: repetitionLength === 1,
    });
  });
  const timelineBeatsPerRow = $derived(
    timelineFit?.beatsPerRow ?? requestedBeatsPerRow
  );
  const timelineRows = $derived.by(() => {
    if (!isTimelineMode) return [];
    if (timelineFit) return timelineFit.rows;
    return calculateWorkbenchTimelineRows({
      steps: layoutSteps,
      beatsPerRow: timelineBeatsPerRow,
      hasStart: Boolean(startPlacement && !startPlacement.isBlank),
      sizingWidth: Math.max(0, containerWidth - 2 * edgeReserve),
      isNarrow: containerWidth > 0 && containerWidth < 650,
      partLength: rowPartLength,
    });
  });

  const timelineUnitSize = $derived.by(() => {
    if (!isTimelineMode) return 0;
    if (timelineFit) return timelineFit.unitSize;
    const hasStart = Boolean(startPlacement && !startPlacement.isBlank);

    // The widest row's beats, start column included, divide the width, so a
    // long step shrinks every cell instead of pushing later steps off a phone.
    const totalUnits = timelineRowUnits(timelineRows, hasStart);

    // Reserve the .scroll-wrapper padding on each side so cells are
    // sized to the wrapper's CONTENT box, not its full width. This keeps edge
    // cells off the scroll-wrapper/step-grid-container clip boundary, leaving
    // that padding as guaranteed room for the selected/hovered cell's gold
    // border + pop to render without being cut (horizontal AND vertical).
    const sizingWidth = Math.max(0, containerWidth - 2 * edgeReserve);
    const widthBased = calculateTimelineUnitSize(sizingWidth, totalUnits);

    // Constrain by available height so all rows fit without scrolling. A
    // start-placement-only sequence has zero step rows but still renders the
    // start column one cell tall — count it as a row, or the clamp is skipped
    // and the width-based size overflows a short host (Fold portrait: a 354px
    // tile in a 293px wrapper, clipping the props and the letter).
    const rowCount = Math.max(timelineRows.length, hasStart ? 1 : 0);
    // Reached only when timelineFit found no layout: the Create workspace
    // then keeps its pictographs readable and scrolls the rows that no
    // longer fit.
    return clampTimelineUnitSizeToHeight(
      widthBased,
      containerHeight,
      rowCount,
      edgeReserve,
      legibleCellSize
    );
  });

  const timelinePadding = $derived.by(() => {
    return calculateTimelinePadding(containerWidth);
  });

  // Track previous beat state for change detection
  let previousStepCount = 0;
  let previousStepsRef: ReadonlyArray<StepData> | StepData[] = [];
  let isFirstRender = true;

  function handleSingleStepAddition(stepIndex: number) {
    const existingRequest = displayState.arrivalRequest;
    if (
      isConstructWorkbench(activeMode) &&
      existingRequest?.stepIndex === stepIndex &&
      existingRequest.owner === "stage"
    ) {
      return;
    }

    displayState.handleSingleBeatAddition(
      stepIndex,
      isConstructWorkbench(activeMode)
    );
  }

  // Stage the arrival before Svelte updates the grid DOM. This preserves the
  // old visual center while the preview plays instead of letting a new row
  // jump upward before the landing gesture begins.
  $effect.pre(() => {
    const currentStepCount = steps.length;
    const currentArrival = displayState.arrivalRequest;
    if (currentArrival && currentArrival.stepIndex >= currentStepCount) {
      // Undo or replacement removed the staged step. Release the presentation
      // hold before the replacement grid paints so no stale request can keep
      // suppressing its normal layout motion.
      displayState.cancelArrival();
    }

    if (
      isFirstRender ||
      !isConstructWorkbench(activeMode) ||
      currentStepCount !== previousStepCount + 1
    ) {
      return;
    }

    const previousStepsUnchanged =
      previousStepCount === 0 ||
      previousStepsRef[previousStepCount - 1]?.id ===
        steps[previousStepCount - 1]?.id;
    if (!previousStepsUnchanged) return;

    handleSingleStepAddition(currentStepCount - 1);
  });

  // How many diagonal bands the reveal wave spans for the current grid. The
  // last step sits on the furthest band, so it bounds the whole reveal.
  const maxWaveBand = $derived(
    steps.length > 0
      ? calculateStepWaveBand(steps.length - 1, gridLayout.columns)
      : 0
  );

  // Helper to trigger animations
  async function triggerFullAnimation() {
    if (!containerRef) return;
    if (!displayState.isPreparingFullAnimation) return;

    const dispatchEvent = (event: CustomEvent) =>
      containerRef?.dispatchEvent(event);
    const mode = displayState.isSequentialMode ? "sequential" : "all-at-once";

    if (mode === "sequential") {
      await displayState.triggerSequentialAnimation(
        steps,
        dispatchEvent,
        0,
        maxWaveBand
      );
    } else {
      displayState.triggerAllAtOnceAnimation();
    }
  }

  /** Prepare this grid instance for the same cascading reveal used by Generate.
   *  Instance-scoped so embedded workbenches do not animate their neighbors. */
  export function prepareGenerationAnimation(stepCount: number): void {
    displayState.prepareSequenceAnimation(stepCount, "sequential");
  }

  /** Fade this grid instance out ahead of a regeneration reveal. */
  export function clearGenerationAnimation(): void {
    displayState.handleClearSequence();
  }

  // Helper to trigger cycle extension animation (only new beats)
  async function triggerCycleExtensionAnimation(startFromIndex: number) {
    if (!containerRef) return;

    const dispatchEvent = (event: CustomEvent) =>
      containerRef?.dispatchEvent(event);
    await displayState.triggerSequentialAnimation(
      steps,
      dispatchEvent,
      startFromIndex,
      maxWaveBand
    );
  }

  // Handle beat changes and trigger appropriate animations
  $effect(() => {
    const currentStepCount = steps.length;
    const beatsArrayChanged = steps !== previousStepsRef;

    if (isFirstRender && currentStepCount > 0) {
      isFirstRender = false;

      if (isPendingGenerationAnimation()) {
        setPendingGenerationAnimation(false);
        displayState.prepareSequenceAnimation(currentStepCount, "sequential");
        setTimeout(() => {
          triggerFullAnimation();
        }, 10);
      } else if (isConstructWorkbench(activeMode)) {
        // A draft that comes back with a reload is already here when the
        // grid first draws. Show its end, where Construct's choices build
        // on (see the same rule for a sequence arriving whole, below). The
        // scroll area registers in a later effect, so ask after this pass.
        setTimeout(() => scrollState.scrollToBottom("instant"), 0);
      }

      previousStepCount = currentStepCount;
      previousStepsRef = steps;
      return;
    }

    isFirstRender = false;

    if (beatsArrayChanged && currentStepCount > 0) {
      const stepCountDiff = currentStepCount - previousStepCount;

      if (stepCountDiff === 1) {
        if (previousStepCount === 0) {
          handleSingleStepAddition(currentStepCount - 1);
        } else {
          const lastPreviousBeat = previousStepsRef[previousStepCount - 1];
          const lastCurrentBeat = steps[previousStepCount - 1];
          const previousBeatsUnchanged =
            lastPreviousBeat &&
            lastCurrentBeat &&
            lastPreviousBeat.id === lastCurrentBeat.id;

          if (previousBeatsUnchanged) {
            handleSingleStepAddition(currentStepCount - 1);
          } else {
            setTimeout(() => {
              triggerFullAnimation();
            }, 10);
          }
        }
      } else if (stepCountDiff === 0) {
        const firstStepIdMatch = previousStepsRef[0]?.id === steps[0]?.id;
        const lastStepIdMatch =
          previousStepsRef[currentStepCount - 1]?.id ===
          steps[currentStepCount - 1]?.id;

        if (!(firstStepIdMatch && lastStepIdMatch && currentStepCount > 0)) {
          setTimeout(() => {
            triggerFullAnimation();
          }, 10);
        }
      } else if (
        stepCountDiff > 1 &&
        displayState.isWaitingForSequentialAnimation &&
        !displayState.isPreparingFullAnimation
      ) {
        // Cycle extension: only animate the new beats
        const startFrom = previousStepCount;
        setTimeout(() => {
          triggerCycleExtensionAnimation(startFrom);
        }, 10);
      } else {
        setTimeout(() => {
          triggerFullAnimation();
        }, 10);
      }
    } else if (currentStepCount > previousStepCount) {
      const stepsAdded = currentStepCount - previousStepCount;
      if (stepsAdded === 1) {
        handleSingleStepAddition(currentStepCount - 1);
      }
    }

    // Scroll behavior based on how steps were added
    if (currentStepCount > previousStepCount) {
      const stepsAdded = currentStepCount - previousStepCount;
      if (openedFrom !== null && previousStepCount === openedFrom) {
        // A folded LOOP opening: the new steps were there all along, under
        // the runs line, so the window stays where it is. A pass that fits is
        // already at the top, and a long one the person scrolled keeps its
        // place. Following the new end instead landed a small phone on the
        // last pass, with the first scrolled away.
      } else if (
        stepsAdded === 1 &&
        !(
          isConstructWorkbench(activeMode) &&
          displayState.arrivalRequest?.owner === "stage"
        )
      ) {
        // Single step added (constructor/assemble) - scroll to see the new step
        if (!shownRepeat) scrollState.scrollToBottom();
      } else if (
        displayState.isWaitingForSequentialAnimation &&
        !displayState.isPreparingFullAnimation
      ) {
        // Cycle extension - scroll to bottom to reveal new beats
        scrollState.scrollToBottom();
      } else if (isConstructWorkbench(activeMode)) {
        // Construct's choices always continue from the last step, so a
        // sequence that arrives whole (a draft coming back after a reload,
        // or one opened to keep building) shows its end, where the next
        // step goes. It opened at the start, with the choices for a step
        // two rows out of view on a phone.
        scrollState.scrollToBottom();
      } else {
        // Multiple steps added at once (generation) - scroll to top to see start placement
        scrollState.scrollToTop();
      }
    } else if (isConstructWorkbench(activeMode) && beatsArrayChanged) {
      // Undo, Redo and Delete change the sequence from outside the window.
      // The window follows the change: to the new last step when steps went,
      // or to the step that changed back. It used to stay on the step last
      // edited, so on a phone each Undo took a step away out of sight.
      if (currentStepCount < previousStepCount && currentStepCount > 0) {
        revealStep(currentStepCount - 1);
      } else if (currentStepCount === previousStepCount) {
        // An edited step keeps its id, so compare what it holds. A different
        // sequence of the same length (every id new) keeps its scroll.
        const swappedWhole = steps.every(
          (step, index) => step.id !== previousStepsRef[index]?.id
        );
        const first = swappedWhole
          ? -1
          : steps.findIndex((step, index) =>
              stepDiffers(step, previousStepsRef[index])
            );
        if (first >= 0) revealStep(first);
      }
    }

    previousStepCount = currentStepCount;
    previousStepsRef = steps;
  });

  // Event handlers for animation events
  const handleAnimationModeChange = (event: Event) => {
    const customEvent = event as CustomEvent;
    displayState.setAnimationMode(
      customEvent.detail.isSequential ? "sequential" : "all-at-once"
    );
  };

  const handleClearSequenceAnimation = () => {
    displayState.handleClearSequence();
  };

  const handlePrepareSequenceAnimation = (event: Event) => {
    const customEvent = event as CustomEvent;
    displayState.prepareSequenceAnimation(
      customEvent.detail.stepCount,
      customEvent.detail.isSequential ? "sequential" : "all-at-once"
    );
  };

  const handlePrepareCycleExtension = (event: Event) => {
    const customEvent = event as CustomEvent;
    displayState.prepareCycleExtensionAnimation(
      customEvent.detail.totalBeatCount,
      customEvent.detail.existingBeatCount
    );
  };

  onMount(() => {
    window.addEventListener("animation-mode-change", handleAnimationModeChange);
    window.addEventListener(
      "clear-sequence-animation",
      handleClearSequenceAnimation
    );
    window.addEventListener(
      "prepare-sequence-animation",
      handlePrepareSequenceAnimation
    );
    window.addEventListener(
      "prepare-cycle-extension",
      handlePrepareCycleExtension
    );

    return () => {
      window.removeEventListener(
        "animation-mode-change",
        handleAnimationModeChange
      );
      window.removeEventListener(
        "clear-sequence-animation",
        handleClearSequenceAnimation
      );
      window.removeEventListener(
        "prepare-sequence-animation",
        handlePrepareSequenceAnimation
      );
      window.removeEventListener(
        "prepare-cycle-extension",
        handlePrepareCycleExtension
      );
    };
  });

  // Container resize tracking
  $effect(() => {
    if (!containerRef) return;

    const rect = containerRef.getBoundingClientRect();
    containerWidth = rect.width;
    containerHeight = rect.height;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        containerWidth = width;
        containerHeight = height;
      }
    });

    resizeObserver.observe(containerRef);

    return () => {
      resizeObserver.disconnect();
    };
  });

  // Scroll container setup
  $effect(() => {
    if (!scrollContainerRef) return;

    if (!observeScroll) {
      untrack(() => scrollState.setScrollContainer(null));
      return;
    }

    // The state owner reads its current container while publishing overflow.
    // Keep that imperative read out of this effect's dependencies, or cleanup
    // can clear and restore the same container until Svelte reaches its depth
    // guard when the first grid mounts.
    const container = scrollContainerRef;
    untrack(() => scrollState.setScrollContainer(container));

    // The overflow read forces layout; while the tool panel slides it waits
    // for the settle instead of landing in every frame.
    const stopObserving = observeSettledResize(scrollContainerRef, () =>
      untrack(() => scrollState.scheduleScrollbarCheck())
    );

    return () => {
      stopObserving();
      untrack(() => scrollState.setScrollContainer(null));
    };
  });

  function handleStepClick(
    stepNumber: number,
    modifiers?: { range: boolean; toggle: boolean }
  ) {
    hapticService?.trigger("selection");
    // Tell the selection how the beats are laid out, so shift-click can
    // select a column or box instead of every beat in between.
    onStepClick?.(
      stepNumber,
      modifiers && {
        ...modifiers,
        grid: {
          columns: isTimelineMode ? timelineBeatsPerRow : gridLayout.columns,
          stepCount: presentedSteps.length,
        },
      }
    );
  }

  function handleStartClick() {
    hapticService?.trigger("selection");
    onStartClick?.();
  }

  const stepIdentities = $derived.by(() => {
    if (waitingSteps.length > 0) return createStableStepIdentities(layoutSteps);
    return stepIdentityMode === "slot"
      ? steps.map(
          (_step: StepData, index: number) =>
            `${stepIdentityPrefix}:slot:${index}`
        )
      : createStableStepIdentities(steps);
  });
  const getStepKey = (_step: StepData, index: number) =>
    stepIdentities[index] ?? `missing-step:${index}`;

  // Helper to get duration display for a step
  function getDurationDisplay(stepIndex: number): string {
    const beat = layoutSteps[stepIndex] ?? steps[stepIndex];
    const duration = beat?.duration ?? 1.0;
    return formatDurationCompact(duration);
  }

  function stepDiffers(step: StepData, previous: StepData | undefined): boolean {
    if (!previous) return true;
    if (step === previous) return false;
    if (step.id !== previous.id) return true;
    return JSON.stringify(step) !== JSON.stringify(previous);
  }

  // Brings one step into the window by the shortest scroll, keeping the same
  // edge reserve the arrival scroll keeps. Waits for the grid to draw the
  // changed sequence, as scrollToBottom does.
  function revealStep(stepIndex: number) {
    if (!scrollState.autoScrollEnabled) return;
    setTimeout(() => {
      const host = scrollContainerRef;
      const cell = containerRef?.querySelector<HTMLElement>(
        `[data-step-index="${stepIndex}"]`
      );
      if (!host || !cell) return;
      const hostRect = host.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      const hiddenBelow = cellRect.bottom + edgeReserve - hostRect.bottom;
      const hiddenAbove = hostRect.top + edgeReserve - cellRect.top;
      if (hiddenBelow > 0) host.scrollBy({ top: hiddenBelow, behavior: "smooth" });
      else if (hiddenAbove > 0)
        host.scrollBy({ top: -hiddenAbove, behavior: "smooth" });
    }, 100);
  }

  function getArrivalDestinationRect(stepIndex: number): ArrivalRect | null {
    const destination =
      containerRef?.querySelector<HTMLElement>(
        `[data-step-index="${stepIndex}"]`
      ) ?? null;

    // The destination does not exist during preview. Landing inserts it in the
    // final grid, then this synchronous scroll becomes part of the same FLIP
    // measurement so long sequences glide into view instead of landing below
    // the viewport. A waiting repeat sits below the new step, so there the
    // scroll goes only as far as the step.
    if (scrollContainerRef && scrollState.autoScrollEnabled) {
      if (shownRepeat && destination) {
        const host = scrollContainerRef.getBoundingClientRect();
        const cell = destination.getBoundingClientRect();
        const hiddenBelow = cell.bottom + edgeReserve - host.bottom;
        const hiddenAbove = host.top + edgeReserve - cell.top;
        if (hiddenBelow > 0) scrollContainerRef.scrollTop += hiddenBelow;
        else if (hiddenAbove > 0) scrollContainerRef.scrollTop -= hiddenAbove;
      } else {
        scrollContainerRef.scrollTop = scrollContainerRef.scrollHeight;
      }
    }
    workspaceGridRef?.playArrivalLayout();

    if (!destination) return null;

    return destination.getBoundingClientRect();
  }

  function handleBeginArrivalLanding(requestId: number): void {
    // Capture while the grid is still presenting the prior sequence. The state
    // change then releases the final layout inside the stage's flushSync.
    workspaceGridRef?.captureArrivalLayout();
    displayState.beginArrivalLanding(requestId);
  }

  function handleStageComplete(requestId: number) {
    if (activeOptionAudition?.requestId === requestId) {
      onAuditionDismiss?.(requestId);
      return;
    }

    displayState.completeArrival(requestId);
  }
</script>

<div class="step-grid-container" bind:this={containerRef}>
  {#if steps.length === 0 && (!startPlacement || startPlacement.isBlank)}
    <div class="empty-grid-message">
      <span class="empty-icon">📋</span>
      <span class="empty-text">{t("empty_no_sequence_loaded")}</span>
    </div>
  {:else}
    <WorkspaceGrid
      bind:this={workspaceGridRef}
      steps={layoutSteps}
      waiting={shownRepeat
        ? {
            from: presentedSteps.length,
            ready: shownRepeat.ready,
            maker: shownRepeat.maker,
          }
        : null}
      {openedFrom}
      figureSteps={figureCells}
      startPlacement={presentedStartPlacement}
      {isTimelineMode}
      {gridLayout}
      standardGridCenterOffset={displayedStandardGridCenterOffset}
      {timelineRows}
      {timelineUnitSize}
      {timelinePadding}
      {displayState}
      {scrollState}
      edgePadding={edgeReserve}
      {selectedStepNumber}
      {autoFocusSelectedStep}
      {practiceStepNumber}
      {activeMode}
      {builderHopProgress}
      {removingStepIndex}
      {removingStepIndices}
      {isClearing}
      {historyTransition}
      {historyTransitionEpoch}
      animateStepMembership={stepIdentityMode === "slot"}
      {highlightedSteps}
      onStepClick={handleStepClick}
      onStartClick={handleStartClick}
      {onStepDelete}
      {onStepLongPress}
      {onDurationChange}
      {onMandalaClick}
      {getStepKey}
      {getDurationDisplay}
      {leftPropTypeOverride}
      {rightPropTypeOverride}
      {fanAppearanceOverride}
      {leftBuugengFlippedOverride}
      {rightBuugengFlippedOverride}
      {leftColorOverride}
      {rightColorOverride}
      {posePicker}
      {sequenceWord}
      arrivalRequest={activeArrivalRequest}
      bind:scrollContainerRef
    />

    {#if activeStageRequest && activeStageSequence}
      {#key `${activeStageRequest.intent}:${activeStageRequest.requestId}`}
        <PictographArrivalStage
          request={activeStageRequest}
          sequence={activeStageSequence}
          {gridJoin}
          presentation={getPictographArrivalPresentation({
            constructPhoneTier: fitsConstructPhoneBand,
          })}
          getDestinationRect={getArrivalDestinationRect}
          onBeginLanding={handleBeginArrivalLanding}
          onBeginHandoff={displayState.beginArrivalHandoff}
          onComplete={handleStageComplete}
          onReady={onAuditionReady}
          onMotionComplete={onAuditionCompleted}
          {leftPropTypeOverride}
          {rightPropTypeOverride}
          {leftColorOverride}
          {rightColorOverride}
        />
      {/key}
    {/if}
  {/if}
</div>

<style>
  .step-grid-container {
    position: relative;
    background: transparent;
    border-radius: 12px;
    overflow: hidden;
    width: 100%;
    height: 100%;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    container: step-grid / size;
  }

  .empty-grid-message {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    gap: 8px;
    color: var(--theme-text-dim);
    font-size: 0.9rem;
  }

  .empty-icon {
    font-size: 2rem;
    opacity: 0.6;
  }

  .empty-text {
    font-weight: 500;
  }
</style>
