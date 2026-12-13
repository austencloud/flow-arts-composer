<script lang="ts">
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { BuildModeId } from "#lib/shared/foundation/ui/ui-types.js";
  import type { SequenceState } from "../../../state/sequence-state-orchestrator.svelte";
  import { getCreateModuleContext } from "../../../context/create-module-context";
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import type { LetterSource } from "#lib/shared/create/domain/spell-models.js";
  import type { StepClickModifiers } from "#lib/features/create/shared/state/selection/grid-range-selection.js";
  import type {
    MandalaPathShape,
    MandalaRenderOptions,
  } from "#lib/shared/mandala/domain/mandala-types.js";
  import StepGrid from "./StepGrid.svelte";
  import {
    shownStepNumber,
    foldedTo,
    shownSteps,
  } from "#lib/shared/create/domain/loop-goal-display.js";
  import { opaqueFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { sequenceGridJoin } from "#lib/shared/grid-join/sequence-grid-join.js";
  import { loopDetector as circularLoopDetector } from "#lib/features/create/generate/circular/services/loop-detector.js";
  import { createComponentLogger } from "#lib/shared/utils/debug-logger.js";
  import { getIsTimelineMode } from "../state/timeline-mode.svelte";
  import { updateStepDuration } from "../../../services/step-operations/duration-handler";
  import { UndoOperationType } from "../../../services/undo-manager";
  import {
    logConstructContextPreviewCompleted,
    logConstructContextPreviewReady,
  } from "#lib/features/create/construct/services/construct-analytics.js";

  let {
    sequenceState,
    onStepSelected,
    onStartPlacementSelected,
    onStepDelete,
    onStepLongPress,
    selectedStepNumber = null,
    practiceStepNumber = null,
    isSideBySideLayout = false,
    shouldOrbitAroundCenter = false,
    activeMode = null,
    builderHopProgress = null,
    currentDisplayWord = "",
    letterSources = null,
  } = $props<{
    sequenceState: SequenceState;
    onStepSelected?: (
      stepNumber: number,
      modifiers?: StepClickModifiers
    ) => void;
    onStartPlacementSelected?: () => void;
    onStepDelete?: (stepNumber: number) => void;
    onStepLongPress?: () => void;
    selectedStepNumber?: number | null; // 0=start, 1=first beat, 2=second beat, etc.
    practiceStepNumber?: number | null; // 0=start, 1=first beat, 2=second beat, etc.
    isSideBySideLayout?: boolean;
    shouldOrbitAroundCenter?: boolean;
    activeMode?: BuildModeId | null;
    /**
     * Assemble's running hop, 0 to 1, or null: the slot mandala draws a new
     * beat in on this clock so the line keeps pace with the prop.
     */
    builderHopProgress?: number | null;
    currentDisplayWord?: string;
    /** Optional: When provided for spell tab, enables original vs bridge letter styling */
    letterSources?: LetterSource[] | null;
  }>();

  const logger = createComponentLogger("SequenceDisplay");

  // Services
  const hapticService = getHapticFeedback();

  // Get context for UndoButton and LOOP completion
  const ctx = getCreateModuleContext();
  const { CreateModuleState, panelState } = ctx;

  // LOOP detection - uses the circular LOOPDetector singleton directly
  // (detectLOOPType + SequenceData) rather than the loop-labeler version
  // (detectLOOP + SequenceEntry)

  // Use $derived.by() to ensure Svelte tracks the getters properly
  // when sequenceState is passed as a prop (not a reactive state)
  const currentSequence = $derived.by(() => sequenceState.currentSequence);
  const selectedStartPlacement = $derived.by(
    () => sequenceState.selectedStartPlacement
  );
  const removingStepIndex = $derived.by(() =>
    sequenceState.getRemovingStepIndex()
  );
  const removingStepIndices = $derived.by(() =>
    sequenceState.getRemovingStepIndices()
  );
  const isClearing = $derived.by(() => sequenceState.getIsClearing());
  const historyTransition = $derived.by(
    () => sequenceState.animationState.historyTransition
  );
  const historyTransitionEpoch = $derived.by(
    () => sequenceState.animationState.historyTransitionEpoch
  );
  const isShiftStartMode = $derived(panelState.isShiftStartMode);
  const isTimelineMode = $derived(getIsTimelineMode());
  const optionAudition = $derived(panelState.optionAudition);

  // The LOOP tab's waiting repeat. It belongs to building, so it steps aside
  // while the grid is showing something else: choosing a new start, trying
  // durations, or the card about to be saved.
  const loopGoal = $derived(
    activeMode === "loop" &&
      !panelState.isShiftStartMode &&
      !panelState.isDurationPreviewMode
      ? panelState.loopGoal
      : null
  );
  const pendingRepeat = $derived(
    panelState.isSaveToLibraryPanelOpen || isClearing
      ? null
      : (loopGoal?.pending ?? null)
  );
  // A made LOOP that runs its pass several times shows one pass, with a line
  // under the grid that opens the rest. The card about to be saved shows
  // every step.
  const fold = $derived(
    panelState.isSaveToLibraryPanelOpen ? null : (loopGoal?.fold ?? null)
  );

  // Duration pattern preview renders on this same editable timeline: while a
  // preview session is active, the grid shows the previewed durations without
  // touching the active sequence. Apply/cancel semantics stay with the panel.
  const isDurationPreviewMode = $derived(panelState.isDurationPreviewMode);
  const displaySequence = $derived.by(() =>
    isDurationPreviewMode && panelState.previewSequence
      ? panelState.previewSequence
      : currentSequence
  );
  // A number, so a fold rebuilt at the same size hands the grid the same list
  // and its flourishes run to their end.
  const folded = $derived(foldedTo(fold));
  const stepsOnGrid = $derived(
    shownSteps(displaySequence?.steps ?? [], folded)
  );
  // While folded, the trail pictures still draw the LOOP's whole figure.
  const figureSteps = $derived(
    folded === null ? null : (displaySequence?.steps ?? null)
  );

  // Multi-select highlight: paint every batch-selected beat with the accent
  // ring via the existing StepCell `.highlighted` mechanism. Gold `.selected`
  // stays reserved for single-select (selectedStepNumber is null in multi mode).
  const MULTI_HIGHLIGHT = {
    bg: "rgba(139, 92, 246, 0.24)",
    border: "rgba(139, 92, 246, 0.9)",
  };
  const highlightedSteps = $derived.by(() => {
    if (!sequenceState.isMultiSelectMode) return null;
    // The save view's card shows what will be saved, not what is selected.
    if (panelState.isSaveToLibraryPanelOpen) return null;
    const map = new Map<number, { bg: string; border: string }>();
    for (const n of sequenceState.selectedStepNumbers) {
      map.set(n, MULTI_HIGHLIGHT);
    }
    return map;
  });

  // Reactive LOOP detection drives both the metadata rail and grid alignment.
  const loopDetectionResult = $derived.by(() => {
    if (!currentSequence) return null;
    if ((currentSequence.steps?.length ?? 0) < 2) return null;
    return circularLoopDetector.detectLOOPType(currentSequence);
  });

  // LOOP-aligned column count: align the grid to match the LOOP's slice structure
  // so that each row visually represents one slice of the circular pattern.
  const loopAlignedColumnCount = $derived.by(() => {
    // Gate on circularity, not loopType - a 6-step loop is circular
    // but may not have a recognized loopType (compound detection needs 8+ steps)
    if (!loopDetectionResult?.isCircular) return null;

    const stepCount = currentSequence?.steps?.length ?? 0;
    if (stepCount < 4) return null;

    // Try halving first. If that gives too many columns (>5), quarter instead.
    const halved = stepCount / 2;
    const columns = halved <= 5 ? halved : Math.ceil(stepCount / 4);

    if (!Number.isInteger(halved) && halved <= 5) return null;
    if (columns < 2) return null;

    return columns;
  });

  // Convert selectedStartPlacement (PictographData) to StepData format for StepGrid
  const startPlacementStep = $derived(() => {
    if (!selectedStartPlacement) return null;

    // Create StepData that extends the PictographData
    return {
      ...selectedStartPlacement,
      stepNumber: 0,
      duration: 1,
      leftReversal: false,
      rightReversal: false,
      isBlank: false,
    };
  });

  function handleStepClick(stepNumber: number, modifiers?: StepClickModifiers) {
    hapticService?.trigger("selection");

    // If in shift start mode, use the shift handler instead of normal selection.
    // (Spell's "move start" takes priority over range-select — shift means
    // reorder-start there, not extend-selection.)
    if (panelState.isShiftStartMode && panelState.shiftStartHandler) {
      panelState.shiftStartHandler(stepNumber);
      return;
    }

    onStepSelected?.(stepNumber, modifiers);
  }

  function handleStartPlacementClick() {
    hapticService?.trigger("selection");

    // Choose Start treats the start tile as a pose too (index 0).
    if (panelState.isShiftStartMode && panelState.shiftStartHandler) {
      panelState.shiftStartHandler(0);
      return;
    }

    onStartPlacementSelected?.();
  }

  function handleMandalaClick(
    variant: MandalaRenderOptions["show"],
    pathShape: MandalaPathShape
  ) {
    hapticService?.trigger("selection");
    sequenceState.clearSelection();
    panelState.openMandalaViewer({ variant, pathShape });
  }

  function handleDurationChange(stepNumber: number, newDuration: number) {
    hapticService?.trigger("selection");
    CreateModuleState.pushUndoSnapshot(
      UndoOperationType.MODIFY_BEAT_PROPERTIES
    );
    updateStepDuration(stepNumber, newDuration, CreateModuleState);
  }

  function handleAuditionReady(requestId: number, autoplay: boolean) {
    const audition = panelState.optionAudition;
    if (!audition || audition.requestId !== requestId) return;

    logConstructContextPreviewReady({
      stepNumber: audition.stepNumber,
      latencyMs: performance.now() - audition.activatedAt,
      autoplay,
    });
  }

  function handleAuditionCompleted(requestId: number) {
    const audition = panelState.optionAudition;
    if (!audition || audition.requestId !== requestId) return;

    logConstructContextPreviewCompleted({
      stepNumber: audition.stepNumber,
    });
  }

  function handleAuditionDismiss(requestId: number) {
    if (panelState.optionAudition?.requestId !== requestId) return;
    panelState.exitOptionAudition();
  }
</script>

<div class="sequence-container">
  <div class="content-wrapper">
    <div class="label-and-beatframe-unit">
      <div class="step-grid-wrapper" class:shift-mode={isShiftStartMode}>
        <!-- While the save view is open the card draws the props being saved
             (panelState.savePreviewProps); otherwise the account's own. -->
        <StepGrid
          steps={stepsOnGrid}
          gridJoin={sequenceGridJoin(displaySequence)}
          arrivalSequence={displaySequence}
          {optionAudition}
          startPlacement={startPlacementStep() ?? undefined}
          onStepClick={handleStepClick}
          onStartClick={handleStartPlacementClick}
          posePicker={isShiftStartMode}
          {onStepDelete}
          {onStepLongPress}
          {selectedStepNumber}
          {removingStepIndex}
          {removingStepIndices}
          {isClearing}
          {historyTransition}
          {historyTransitionEpoch}
          {shouldOrbitAroundCenter}
          practiceStepNumber={shownStepNumber(practiceStepNumber, fold)}
          {isSideBySideLayout}
          {activeMode}
          {builderHopProgress}
          {isTimelineMode}
          {highlightedSteps}
          onDurationChange={isDurationPreviewMode
            ? undefined
            : handleDurationChange}
          onMandalaClick={handleMandalaClick}
          onAuditionReady={handleAuditionReady}
          onAuditionCompleted={handleAuditionCompleted}
          onAuditionDismiss={handleAuditionDismiss}
          manualColumnCount={loopAlignedColumnCount}
          {pendingRepeat}
          partLength={loopGoal?.partLength ?? null}
          openedFrom={loopGoal?.openedFrom ?? null}
          {figureSteps}
          sequenceWord={currentDisplayWord}
          observeScroll={!panelState.workspacePlayback}
          shrinkToFit={panelState.isSaveToLibraryPanelOpen}
          leftPropTypeOverride={panelState.savePreviewProps?.leftPropType}
          rightPropTypeOverride={panelState.savePreviewProps?.rightPropType}
        />
      </div>
      {#if fold && !isClearing}
        <div
          class="runs-room"
          transition:opaqueFade={{ duration: DURATION.normal }}
        >
          <button
            type="button"
            class="runs-line"
            aria-expanded={fold.open}
            aria-label="{fold.line}, {fold.count}"
            onclick={fold.toggle}
          >
            <span class="runs-words">{fold.line}</span>
            <span class="runs-count">{fold.count}</span>
            <i
              class="fas fa-chevron-down"
              class:open={fold.open}
              aria-hidden="true"
            ></i>
          </button>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .sequence-container {
    container-type: inline-size;
    container-name: sequence-workspace;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: visible;
    padding: 0; /* Removed padding - parent SequenceDisplay handles top spacing for word label */
    box-sizing: border-box;
    /* No transition: these are the flex ancestors of the step grid. Animating
       `all` made every workspace resize (each added step) tween layout
       properties for the whole emphasis duration. Step arrival is animated by
       StepCell's own compositor-friendly entrance. */
  }

  .content-wrapper {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    flex: 1;
    min-height: 0;
  }

  .label-and-beatframe-unit {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    height: 100%;
    gap: 0;
    flex: 1 1 auto;
    min-height: 0;
  }

  .step-grid-wrapper {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    flex: 1 1 auto;
    min-height: 0;
    border-radius: 12px;
    transition:
      box-shadow var(--duration-normal) var(--ease-standard),
      border-color var(--duration-normal) var(--ease-standard);
  }

  .step-grid-wrapper.shift-mode {
    box-shadow:
      0 0 0 2px rgba(6, 182, 212, 0.5),
      0 0 20px rgba(6, 182, 212, 0.2);
  }

  /* The runs line under a folded LOOP: as wide as the grid's box, in the
     LOOP tab's quiet button look. It takes its height from the grid at once
     and only fades, so the grid never animates its size. */
  .runs-room {
    container: runs-line / inline-size;
    flex: none;
    width: 100%;
  }

  .runs-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    /* Its own minimum too: the site-wide button minimum is 40px on a phone
       and would stretch it past the token. */
    height: var(--alt-touch-target, 36px);
    min-height: var(--alt-touch-target, 36px);
    padding: 0 0.875rem;
    border: 1px solid var(--theme-stroke);
    border-radius: 1.375rem;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    font-family: inherit;
    cursor: pointer;
    transition: background-color var(--duration-normal) var(--ease-out);
  }

  .runs-words {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .runs-count,
  .runs-line i {
    flex: none;
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    white-space: nowrap;
  }

  .runs-line i {
    transition: transform var(--duration-normal) var(--ease-out);
  }

  .runs-line i.open {
    transform: rotate(180deg);
  }

  /* The count shows only where it fits beside the words on one line; the
     words and the arrow always show. */
  @container runs-line (width < 24rem) {
    .runs-count {
      display: none;
    }
  }

  @media (min-width: 48rem) and (min-height: 34rem) {
    .runs-line {
      height: var(--min-touch-target, 44px);
      min-height: var(--min-touch-target, 44px);
    }
  }

  @media (hover: hover) {
    .runs-line:hover {
      background: var(--theme-card-hover-bg);
    }
  }

  .runs-line:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  /* Accessibility: Respect user's motion preferences */
  @media (prefers-reduced-motion: reduce) {
    .sequence-container,
    .content-wrapper,
    .label-and-beatframe-unit,
    .step-grid-wrapper,
    .runs-line,
    .runs-line i {
      transition: none;
    }
  }
</style>
