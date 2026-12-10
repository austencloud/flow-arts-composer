<!--
  Shared ordered prop placement for Learn and Construct.

  PictographContainer owns the visible grid and props. The focused state owners
  add placement history, aiming, keyboard targets, announcements, and haptics.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { untrack } from "svelte";
  import type { Snippet } from "svelte";
  import type { GridJoin } from "@tka/tka-types";
  import { getGridJoinLayout, toJoinedHandPoint } from "@tka/render-core";
  import { pictographJoinedGrids } from "#lib/shared/grid-join/joined-grid-modes.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import {
    GridLocation,
    GridMode,
  } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import type { PropPlacementChange } from "#lib/shared/pictograph/grid/domain/prop-placement.js";
  import {
    getPlacementGridPoints,
    type PlacementGridPoint,
  } from "#lib/shared/pictograph/grid/services/placement-grid-points.js";
  import {
    buildPlacementPictographData,
    buildPlacementPrompt,
    computeGammaGuideArc,
    getPlacementGuideCoordinates,
  } from "#lib/shared/pictograph/grid/services/prop-placement-view-model.js";
  import { createPropPlacementAimState } from "#lib/shared/pictograph/grid/state/prop-placement-aim-state.svelte.js";
  import {
    createPropPlacementMotionState,
    type PlacementMotionMove,
  } from "#lib/shared/pictograph/grid/state/prop-placement-motion.svelte.js";
  import { createPropPlacementState } from "#lib/shared/pictograph/grid/state/prop-placement-state.svelte.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    HandSide,
    Orientation,
  } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import PropPlacementInteractionOverlay from "./PropPlacementInteractionOverlay.svelte";

  interface Props {
    gridMode: GridMode;
    leftPropType?: PropType;
    rightPropType?: PropType;
    leftOrientation?: Orientation;
    rightOrientation?: Orientation;
    initialLeftLocation?: GridLocation | null;
    initialRightLocation?: GridLocation | null;
    betaSwapped?: boolean;
    previewPictographData?: StepData | PictographData | null;
    /** An identified static position uses the normal in-pictograph letter glyph. */
    positionLetter?: PictographData["letter"];
    animateContent?: boolean;
    resetEpoch?: number;
    /** Epoch-counted committed location change to play as an in-place motion. */
    motionMove?: PlacementMotionMove | null;
    showCenter?: boolean;
    hitTargetRadius?: number;
    editAfterCompletion?: boolean;
    dragLocations?: boolean;
    disabled?: boolean;
    leftNoun?: string;
    rightNoun?: string;
    /** A teaching surface can own the instruction beside the board. Empty hides it. */
    promptText?: string;
    /**
     * The line the board keeps up once every prop is placed and none is being
     * moved or aimed, in place of the default ready line. A short board keeps
     * it too, in a row of its own above the tray, instead of hiding it.
     */
    completePrompt?: string;
    /** One 14px line for the prompt instead of a touch-target-tall row, for
        a board with no tray beside its prompt (the phone step editor). */
    compactPrompt?: boolean;
    showUndo?: boolean;
    allowUndoAfterComplete?: boolean;
    renderTray?: boolean;
    showGuideLines?: boolean;
    guideLineType?: "alpha" | "beta" | "gamma";
    guideLineLocations?: {
      left: GridLocation;
      right: GridLocation;
    } | null;
    /**
     * The sequence's grid join. Each hand then draws, and is placed and aimed,
     * on its own grid. Absent or null keeps one grid for both hands.
     */
    gridJoin?: GridJoin | null;
    /** "left" keeps one blue hand on the grid, "right" one red hand; the other is never placed. */
    hands?: "both" | "left" | "right";
    /**
     * With one hand: a press on any point moves the hand there, and every
     * point wears Assemble's ring so the choices show. Needs editAfterCompletion.
     */
    tapToMove?: boolean;
    /**
     * A press picks a point for the hand instead of moving it there: the hand
     * stays put and the grid reports the pick, for a figure that plays the
     * move itself later.
     */
    onPick?: (hand: HandSide, location: GridLocation) => void;
    /** Every point a press acts on wears a resting ring in its hand's colour. */
    restingRings?: boolean;
    /** Counts missed taps; each new count pings those rings once. */
    nudge?: number;
    /** No backdrop behind the grid, so a grid laid over another shows both. */
    transparentBackground?: boolean;
    /** False hides the hands and shows the grid alone, as a self-building figure starts. */
    showProps?: boolean;
    /** False leaves the grid to an `underlay` that draws the same 950-unit grid. */
    showGrid?: boolean;
    /** Art drawn under the pictograph in the grid's own square, such as a live grid. */
    underlay?: Snippet;
    /** Names the pose for assistive tech when the default description misleads. */
    pictographLabel?: string;
    /** Fires once the pictograph has drawn (PictographContainer onReady). */
    onReady?: () => void;
    /** Figure art drawn over the pictograph and under the touch targets, in the grid's own square. */
    figureLayer?: Snippet;
    /** The point a dragged hand would land on now, and which hand; nulls when no drag aims at one. */
    onDragTarget?: (
      location: GridLocation | null,
      hand: HandSide | null
    ) => void;
    onChange?: (change: PropPlacementChange) => void;
    onPlacementComplete?: (
      leftLocation: GridLocation,
      rightLocation: GridLocation
    ) => void;
    onOrientationChange?: (color: HandSide, orientation: Orientation) => void;
  }

  let {
    gridMode,
    leftPropType = PropType.HAND,
    rightPropType = PropType.HAND,
    leftOrientation = Orientation.IN,
    rightOrientation = Orientation.IN,
    initialLeftLocation = null,
    initialRightLocation = null,
    betaSwapped = false,
    previewPictographData = null,
    positionLetter,
    animateContent = false,
    resetEpoch = 0,
    motionMove = null,
    showCenter = false,
    hitTargetRadius = 75,
    editAfterCompletion = false,
    dragLocations = false,
    disabled = false,
    leftNoun = t("pictograph_placement_noun_left_prop"),
    rightNoun = t("pictograph_placement_noun_right_prop"),
    promptText,
    completePrompt,
    compactPrompt = false,
    showUndo = true,
    allowUndoAfterComplete = true,
    renderTray = true,
    showGuideLines = false,
    guideLineType,
    guideLineLocations = null,
    gridJoin = null,
    hands = "both",
    tapToMove = false,
    onPick,
    restingRings = false,
    nudge = 0,
    transparentBackground = false,
    showProps = true,
    showGrid,
    underlay,
    pictographLabel,
    onReady,
    figureLayer,
    onDragTarget,
    onChange = () => {},
    onPlacementComplete,
    onOrientationChange,
  }: Props = $props();

  let hapticService: { trigger: (type: string) => void } | null = null;
  try {
    hapticService = getHapticFeedback() as {
      trigger: (type: string) => void;
    } | null;
  } catch {
    // Haptics are optional on desktop and during SSR.
  }

  const triggerHaptic = () => hapticService?.trigger("selection");
  const activePoints = $derived(getPlacementGridPoints(gridMode, showCenter));
  // Joined grids: each hand's points sit where the renderer draws that hand,
  // on its own grid and shrunk with the joined fit (no expanded viewBox here,
  // so the pictograph and this overlay share one 950-unit frame). The grids
  // are the preview's own, as the renderer draws them.
  const joinLayout = $derived(
    gridJoin
      ? getGridJoinLayout(
          gridJoin,
          previewPictographData
            ? pictographJoinedGrids(previewPictographData)
            : gridMode
        )
      : null
  );
  const handPoints = $derived.by(
    (): Record<HandSide, PlacementGridPoint[]> | null => {
      const layout = joinLayout;
      if (!layout) return null;
      const onGrid = (hand: HandSide) =>
        activePoints.map((point) => ({
          ...point,
          ...toJoinedHandPoint(layout, hand, point),
        }));
      return {
        [HandSide.LEFT]: onGrid(HandSide.LEFT),
        [HandSide.RIGHT]: onGrid(HandSide.RIGHT),
      };
    }
  );
  const pointScale = $derived(joinLayout?.scale ?? 1);
  /** Draws a pictograph on the join's grids; one-grid data passes through. */
  function withJoin<T extends PictographData>(data: T): T;
  function withJoin<T extends PictographData>(data: T | null): T | null;
  function withJoin<T extends PictographData>(data: T | null): T | null {
    return gridJoin && data ? { ...data, conjoined: gridJoin } : data;
  }
  const canAim = $derived(!disabled && onOrientationChange !== undefined);

  const placement = createPropPlacementState(
    {
      getGridMode: () => gridMode,
      getShowCenter: () => showCenter,
      getInitialLeftLocation: () => initialLeftLocation,
      getInitialRightLocation: () => initialRightLocation,
      getResetEpoch: () => resetEpoch,
      getDisabled: () => disabled,
      getEditAfterCompletion: () => editAfterCompletion,
      getShowUndo: () => showUndo,
      getAllowUndoAfterComplete: () => allowUndoAfterComplete,
      getLeftOrientation: () => leftOrientation,
      getRightOrientation: () => rightOrientation,
      getLeftNoun: () => leftNoun,
      getRightNoun: () => rightNoun,
      getActivePoints: () => activePoints,
      getHands: () => hands,
      getTapToMove: () => tapToMove,
      getPickOnly: () => onPick !== undefined,
    },
    {
      triggerHaptic,
      onPick: (hand, location) => onPick?.(hand, location),
      onChange: (change) => onChange(change),
      onPlacementComplete: (left, right) => onPlacementComplete?.(left, right),
      onOrientationChange: (color, orientation) =>
        onOrientationChange?.(color, orientation),
    }
  );

  const aim = createPropPlacementAimState(
    placement,
    {
      getGridMode: () => gridMode,
      getActivePoints: () => activePoints,
      getCanAim: () => canAim,
      getCanDragLocations: () => dragLocations && !disabled,
      getEditAfterCompletion: () => editAfterCompletion,
      getLeftOrientation: () => leftOrientation,
      getRightOrientation: () => rightOrientation,
      getLeftPropType: () => leftPropType,
      getRightPropType: () => rightPropType,
      getBetaSwapped: () => betaSwapped,
      getHandPoints: () => handPoints,
    },
    {
      triggerHaptic,
      onOrientationChange: (color, orientation) =>
        onOrientationChange?.(color, orientation),
    }
  );

  const motion = createPropPlacementMotionState({
    getMove: () => motionMove,
    getGridMode: () => gridMode,
    getLeftPropType: () => leftPropType,
    getRightPropType: () => rightPropType,
    getLeftOrientation: () => leftOrientation,
    getRightOrientation: () => rightOrientation,
    getLeftLocation: () => placement.leftLocation,
    getRightLocation: () => placement.rightLocation,
    getBetaSwapped: () => betaSwapped,
    getPreviewPictographData: () => previewPictographData,
  });

  const prompt = $derived.by(() => {
    // Hands have no visible aim. Keep explicit teaching prompts, but suppress
    // automatic aiming instructions for the hand being placed or edited.
    const promptHand = aim.dragHand ?? placement.activeHand ?? aim.hoverHand;
    const usesHands =
      promptHand === HandSide.LEFT
        ? leftPropType === PropType.HAND
        : promptHand === HandSide.RIGHT
          ? rightPropType === PropType.HAND
          : leftPropType === PropType.HAND && rightPropType === PropType.HAND;
    // With every prop down and none being moved or aimed, a caller's own line
    // stands in for the ready line, hands included.
    const completeLine =
      completePrompt &&
      !disabled &&
      placement.isComplete &&
      placement.activeHand === null &&
      aim.dragHand === null
        ? { parts: null, text: completePrompt }
        : null;
    if (canAim && usesHands) return completeLine ?? { parts: null, text: "" };

    const built = buildPlacementPrompt({
      disabled,
      isComplete: placement.isComplete,
      canAim,
      activeHand: placement.activeHand,
      dragHand: aim.dragHand,
      dragAim: aim.dragAim,
      hoverHand: aim.hoverHand,
      leftLocation: placement.leftLocation,
      rightLocation: placement.rightLocation,
      leftNoun,
      rightNoun,
    });
    return built.parts === null && completeLine ? completeLine : built;
  });

  const pictographData = $derived.by(() =>
    buildPlacementPictographData({
      gridMode,
      leftLocation: placement.leftLocation,
      rightLocation: placement.rightLocation,
      leftOrientation: aim.shownLeftOrientation,
      rightOrientation: aim.shownRightOrientation,
      leftPropType,
      rightPropType,
      betaSwapped,
      previewPictographData,
    })
  );

  const pulseColor = $derived(
    placement.activeHand === HandSide.RIGHT
      ? "var(--prop-red, #ef4444)"
      : "var(--prop-blue, #3b82f6)"
  );
  const guideCoordinates = $derived(
    getPlacementGuideCoordinates(guideLineLocations)
  );
  const gammaArc = $derived(computeGammaGuideArc(guideCoordinates));

  $effect(() => {
    placement.synchronizeInputs();
  });

  $effect(() => {
    [resetEpoch, gridMode, disabled];
    untrack(() => aim.cancelLocationDrag());
  });

  $effect(() => {
    motion.synchronize();
  });

  $effect(() => {
    const target = aim.locationTarget?.location ?? null;
    const hand = target === null ? null : aim.locationDragColor;
    untrack(() => onDragTarget?.(target, hand));
  });

  $effect(() => {
    return () => motion.destroy();
  });

  $effect(() => {
    const pending = aim.pendingOrientation;
    if (!pending) return;
    if (
      placement.committedOrientationFor(pending.color) !== pending.orientation
    ) {
      return;
    }
    untrack(() => aim.retireCommittedPreview());
  });

  export function moveProp(color: HandSide) {
    placement.edit(color);
  }

  export function undoPlacement() {
    aim.cancelLocationDrag();
    placement.undo();
  }

  export function resetPlacement() {
    aim.cancelLocationDrag();
    placement.reset();
  }
</script>

<div
  data-edit-history-shortcut-scope
  class="placement-grid"
  class:disabled
  class:complete={placement.isComplete}
  class:has-tray={renderTray}
  class:board-only={promptText === "" && !renderTray}
  class:compact-prompt={compactPrompt}
  class:aiming={aim.dragHand !== null}
  class:keeps-complete-prompt={completePrompt !== undefined &&
    promptText === undefined &&
    prompt.text === completePrompt}
>
  {#if promptText ?? prompt.text}
    <p class="prompt-text" data-testid="placement-prompt">
      <span class="prompt-line">
        {#if promptText === undefined && prompt.parts}
          {#each prompt.parts.segments as segment, index (index)}{#if segment.kind === "noun"}<span
                class="prompt-noun"
                class:blue={prompt.parts.color === HandSide.LEFT}
                class:red={prompt.parts.color === HandSide.RIGHT}
                >{segment.text}</span
              >{:else if segment.kind === "aim"}<span class="prompt-aim"
                >{segment.text}</span
              >{:else}{segment.text}{/if}{/each}
        {:else}
          {promptText ?? prompt.text}
        {/if}
      </span>
    </p>
  {/if}

  <div class="grid-area">
    <!-- data-placement-stage: the pose's own square, for callers that carry
         it elsewhere (Construct flies it into the start cell). -->
    <div
      class="grid-wrapper"
      data-placement-stage
      class:animating={motion.active}
      class:can-drag-locations={dragLocations}
      class:grabbed-left={aim.grabbedLocationColor === HandSide.LEFT}
      class:grabbed-right={aim.grabbedLocationColor === HandSide.RIGHT}
      class:drop-outside={aim.locationDragColor !== null && !aim.locationTarget}
      style:--placement-grab-color={aim.grabbedLocationColor === HandSide.RIGHT
        ? "var(--prop-red)"
        : "var(--prop-blue)"}
      class:dragging-left={aim.locationDragColor === HandSide.LEFT}
      class:dragging-right={aim.locationDragColor === HandSide.RIGHT}
      style:--placement-drag-x={`${aim.locationDragDelta.x / pointScale}px`}
      style:--placement-drag-y={`${aim.locationDragDelta.y / pointScale}px`}
      bind:this={aim.gridWrapper}
    >
      {#if underlay}
        <div class="underlay-layer" aria-hidden="true">
          {@render underlay()}
        </div>
      {/if}

      <div class="pictograph-layer" class:over-underlay={Boolean(underlay)}>
        <PictographContainer
          pictographData={withJoin(
            motion.step ??
              (positionLetter !== undefined
                ? { ...pictographData, letter: positionLetter }
                : pictographData)
          )}
          gridMode={previewPictographData ? null : gridMode}
          showTKA={positionLetter !== undefined
            ? true
            : previewPictographData
              ? undefined
              : false}
          showReversals={previewPictographData ? undefined : false}
          showTnD={previewPictographData ? undefined : false}
          showElemental={previewPictographData ? undefined : false}
          showPlacements={previewPictographData ? undefined : false}
          disableTransitions={true}
          {animateContent}
          directPropPositioning={aim.grabbedLocationColor !== null ||
            aim.landing !== null}
          cellIndex={null}
          leftPropTypeOverride={leftPropType}
          rightPropTypeOverride={rightPropType}
          motionStartData={withJoin(motion.startData)}
          motionProgress={motion.active ? motion.progress : null}
          arrowOpacity={motion.active ? 0 : 1}
          {transparentBackground}
          {showProps}
          {showGrid}
          ariaLabel={pictographLabel}
          {onReady}
        />
      </div>

      {#if figureLayer}
        <div class="figure-layer" aria-hidden="true">
          {@render figureLayer()}
        </div>
      {/if}

      <PropPlacementInteractionOverlay
        {placement}
        {aim}
        {activePoints}
        {hitTargetRadius}
        {pulseColor}
        {leftNoun}
        {rightNoun}
        {showGuideLines}
        {guideLineType}
        {guideCoordinates}
        {gammaArc}
        {handPoints}
        {pointScale}
        {restingRings}
        {nudge}
      />
    </div>
  </div>

  {#if renderTray}
    <div class="controls-tray" aria-label={t("pictograph_placement_move_a_prop")}>
      {#if placement.isComplete && editAfterCompletion && !disabled}
        <button
          class="edit-button blue"
          class:active={placement.activeHand === HandSide.LEFT}
          onclick={() => placement.edit(HandSide.LEFT)}
          aria-pressed={placement.activeHand === HandSide.LEFT}
          aria-label={t("pictograph_placement_move_prop", { prop: leftNoun })}
        >
          <span class="label-full" aria-hidden="true"
            >{t("pictograph_placement_move_left")}</span
          >
          <span class="label-short" aria-hidden="true">{t("create_ui_left")}</span>
        </button>
        <button
          class="edit-button red"
          class:active={placement.activeHand === HandSide.RIGHT}
          onclick={() => placement.edit(HandSide.RIGHT)}
          aria-pressed={placement.activeHand === HandSide.RIGHT}
          aria-label={t("pictograph_placement_move_prop", { prop: rightNoun })}
        >
          <span class="label-full" aria-hidden="true"
            >{t("pictograph_placement_move_right")}</span
          >
          <span class="label-short" aria-hidden="true">{t("create_ui_right")}</span>
        </button>
      {/if}

      {#if placement.canUndo}
        <button
          data-undo-shortcut
          data-undo-shortcut-label="Placement"
          class="undo-button"
          onclick={placement.undo}
          aria-label={t("pictograph_placement_undo")}
        >
          {t("mandala_undo")}
        </button>
      {/if}
    </div>
  {/if}

  <div class="sr-only" aria-live="polite" aria-atomic="true">
    {placement.liveAnnouncement}
  </div>
</div>

<style>
  .placement-grid {
    display: grid;
    grid-template-areas:
      "prompt"
      "board"
      "tray";
    grid-template-rows: auto 1fr auto;
    justify-items: center;
    gap: 0.75rem;
    width: 100%;
    height: 100%;
    min-height: 0;
  }

  .placement-grid.disabled {
    pointer-events: none;
    opacity: 0.7;
  }

  .prompt-text {
    grid-area: prompt;
    align-self: center;
    margin: 0;
    min-height: 1.5em;
    color: var(--theme-text, rgba(255, 255, 255, 0.9));
    font-size: max(var(--font-size-min, 14px), 1rem);
    font-weight: 650;
    text-align: center;
  }

  .grid-area {
    grid-area: board;
    width: 100%;
    height: 100%;
    min-height: 8rem;
    display: flex;
    align-items: center;
    justify-content: center;
    container-type: size;
  }

  /* Swipes that start on the board scroll the page where it can scroll;
     each pressable point claims its own touch (PropPlacementInteractionOverlay). */
  .grid-wrapper {
    position: relative;
    touch-action: pan-y;
    width: min(100%, 100cqh);
    min-width: 8rem;
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: 12px;
  }

  .pictograph-layer {
    width: 100%;
    height: 100%;
  }

  .underlay-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .pictograph-layer.over-underlay {
    position: relative;
  }

  /* Figure art shares the pictograph's square and never takes a pointer. */
  .figure-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .dragging-left :global(.left-prop-svg),
  .dragging-right :global(.right-prop-svg) {
    translate: var(--placement-drag-x) var(--placement-drag-y);
    transition: none;
  }
  .dragging-left,
  .dragging-right {
    cursor: grabbing;
  }
  .can-drag-locations.grabbed-left :global(.click-target),
  .can-drag-locations.grabbed-right :global(.click-target) {
    cursor: grabbing;
  }
  .can-drag-locations.drop-outside :global(.click-target) {
    cursor: not-allowed;
  }
  .can-drag-locations :global(.click-target.occupied) {
    display: block;
    cursor: grab;
    touch-action: none;
  }

  /* Props are mid-flight: drag aiming reads live DOM transforms and would
     fight the animation, so the board ignores input until it lands (~350ms). */
  .grid-wrapper.animating {
    pointer-events: none;
  }

  .controls-tray {
    grid-area: tray;
    display: flex;
    gap: 8px;
    width: min(100%, 360px);
    min-height: var(--min-touch-target, 48px);
  }

  /* Hands stay physical in every language (Austen, 12-05): in Arabic the page
     mirrors, but the tray of Move left / Move right buttons keeps the left hand on the left and the right hand on
     the right, as on the body and in the pictograph. The words inside still
     read right to left. */
  .controls-tray:dir(rtl) {
    direction: ltr;
  }

  .controls-tray:dir(rtl) > * {
    direction: rtl;
  }

  .controls-tray > * {
    flex: 1;
    min-width: 0;
  }

  .edit-button,
  .undo-button {
    min-height: var(--min-touch-target, 48px);
    padding: 8px 10px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    border: 1.5px solid var(--theme-stroke);
    border-radius: 10px;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    cursor: pointer;
  }

  .label-short {
    display: none;
  }

  .edit-button.blue {
    border-color: color-mix(
      in srgb,
      var(--prop-blue, #3b82f6) 45%,
      var(--theme-stroke)
    );
    color: color-mix(in srgb, var(--prop-blue, #3b82f6) 45%, var(--theme-text));
  }

  .edit-button.red {
    border-color: color-mix(
      in srgb,
      var(--prop-red, #ef4444) 45%,
      var(--theme-stroke)
    );
    color: color-mix(in srgb, var(--prop-red, #ef4444) 45%, var(--theme-text));
  }

  .edit-button.blue.active {
    border-color: color-mix(
      in srgb,
      var(--prop-blue, #3b82f6) 70%,
      var(--theme-stroke)
    );
    background: color-mix(in srgb, var(--prop-blue, #3b82f6) 15%, transparent);
    color: var(--theme-text);
  }

  .edit-button.red.active {
    border-color: color-mix(
      in srgb,
      var(--prop-red, #ef4444) 70%,
      var(--theme-stroke)
    );
    background: color-mix(in srgb, var(--prop-red, #ef4444) 15%, transparent);
    color: var(--theme-text);
  }

  .prompt-noun,
  .prompt-aim {
    font-weight: 750;
  }

  .prompt-aim {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .prompt-noun.blue {
    color: color-mix(in srgb, var(--prop-blue, #3b82f6) 48%, white);
  }

  .prompt-noun.red {
    color: color-mix(in srgb, var(--prop-red, #ef4444) 62%, white);
  }

  .edit-button:focus-visible,
  .undo-button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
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

  @media (min-width: 1680px) {
    .prompt-text {
      font-size: 1.25rem;
    }

    .edit-button,
    .undo-button {
      min-height: 3.25rem;
      font-size: 1.05rem;
    }

    .controls-tray {
      width: min(100%, 32rem);
      min-height: 3.25rem;
    }
  }

  @media (min-width: 2600px) {
    .prompt-text {
      font-size: 1.7rem;
    }

    .edit-button,
    .undo-button {
      min-height: 4rem;
      font-size: 1.3rem;
    }

    .controls-tray {
      width: min(100%, 44rem);
      min-height: 4rem;
    }
  }

  @container (max-width: 21em) {
    .edit-button,
    .undo-button {
      padding: 8px 6px;
    }

    .label-full {
      display: none;
    }

    .label-short {
      display: inline;
    }
  }

  @media (min-width: 1680px) {
    @container (max-width: 23em) {
      .label-full {
        display: none;
      }

      .label-short {
        display: inline;
      }
    }
  }

  @media (min-width: 2600px) {
    @container (max-width: 27em) {
      .label-full {
        display: none;
      }

      .label-short {
        display: inline;
      }
    }
  }

  @container (max-height: 520px) {
    .placement-grid {
      grid-template-areas:
        "prompt tray"
        "board board";
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: auto 1fr;
      align-items: center;
      gap: 0.4rem 0.5rem;
    }

    .placement-grid.has-tray {
      width: min(100%, calc(100cqh - var(--min-touch-target, 48px) - 0.4rem));
      margin-inline: auto;
    }

    .prompt-text {
      min-height: var(--min-touch-target, 48px);
      display: flex;
      align-items: center;
      justify-content: center;
      line-height: 1.2;
      font-size: var(--font-size-min, 14px);
    }

    .controls-tray {
      width: auto;
      justify-self: end;
    }

    .controls-tray > * {
      flex: 0 0 auto;
    }

    .placement-grid.complete.has-tray .prompt-text {
      display: none;
    }

    .placement-grid.complete.has-tray .controls-tray {
      grid-column: 1 / -1;
      justify-self: center;
    }

    .placement-grid.complete.aiming .prompt-text {
      display: flex;
      grid-column: 1 / -1;
    }

    .placement-grid.complete.aiming .controls-tray {
      display: none;
    }

    /* A caller's complete line stays up on a short board, in a row of its
       own above the tray; the board takes what is left. */
    .placement-grid.complete.has-tray.keeps-complete-prompt {
      grid-template-areas:
        "prompt"
        "tray"
        "board";
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto 1fr;
    }

    .placement-grid.complete.has-tray.keeps-complete-prompt .prompt-text {
      display: flex;
      min-height: 0;
      text-wrap: balance;
    }

    .placement-grid.complete.has-tray.keeps-complete-prompt .controls-tray {
      grid-column: auto;
    }

    .edit-button {
      padding: 8px 12px;
    }

    .label-full {
      display: none;
    }

    .label-short {
      display: inline;
    }
  }
  /* A phone's step editor can leave the board barely 120px of height (the
     hand controls below take the rest). Stacked, the prompt line plus the
     8rem board floor ran past the bottom and the board was cut in half
     (a scan visitor on a 392x735 phone, 2026-11-10). That short, the prompt
     sits beside the board and the board shrinks to the height there is. */
  @container (max-height: 220px) {
    .placement-grid,
    .placement-grid.has-tray {
      grid-template-areas:
        "board prompt"
        "board tray";
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: 1fr auto;
      align-items: center;
      gap: 0.25rem 0.75rem;
      width: 100%;
    }

    .placement-grid .prompt-text,
    .placement-grid.complete.aiming .prompt-text {
      display: flex;
      grid-column: auto;
      justify-content: flex-start;
      text-align: start;
    }

    .placement-grid.complete.has-tray .controls-tray {
      grid-column: auto;
      justify-self: start;
    }

    .grid-area {
      width: 100cqh;
      height: 100cqh;
      min-height: 0;
    }

    .grid-wrapper {
      min-width: 0;
    }
  }

  /* A short container sizes the prompt row to the 48px tray beside it. With
     no tray the row only needs its line, which goes back to the board. */
  .placement-grid.compact-prompt {
    row-gap: 6px;
  }

  .placement-grid.compact-prompt .prompt-text {
    min-height: 0;
    font-size: var(--font-size-min, 14px);
    line-height: 1.2;
  }

  .placement-grid.board-only {
    grid-template-areas: "board";
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: 0;
  }
</style>
