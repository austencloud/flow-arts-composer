<script lang="ts">
  import { t, tDynamic } from "#lib/shared/i18n/i18n.svelte.js";
  import { formatList } from "#lib/shared/i18n/i18n-formatters.js";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { createLayoutMotion } from "#lib/shared/transitions/layout-flip.js";
  import {
    arrive,
    createIntrinsicSizeMotion,
    growFade,
    motionDuration,
    type IntrinsicSizeMotion,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { Crossfade, reducedMotion } from "#lib/shared/transitions/motion.js";
  import {
    announcePictographEdit,
    pictographEditTravelling,
  } from "#lib/shared/pictograph/shared/state/pictograph-edit-motion.svelte.js";
  import type { PictographEdit } from "#lib/shared/pictograph/shared/services/pictograph-edit-travel.js";
  import UndoButton from "#lib/features/create/shared/workspace-panel/shared/components/buttons/UndoButton.svelte";
  import ClearSequenceButton from "#lib/features/create/shared/workspace-panel/shared/components/buttons/ClearSequenceButton.svelte";
  import SequenceTransformActions from "#lib/shared/create/components/SequenceTransformActions.svelte";
  import GridModeToggle from "#lib/features/create/construct/shared/components/GridModeToggle.svelte";
  import "#lib/shared/selection/selection.css";
  import PropPlacementGrid from "#lib/shared/pictograph/grid/components/PropPlacementGrid.svelte";
  import LessonBoardSlot from "../live-board/LessonBoardSlot.svelte";
  import { getLiveLessonBoard } from "../live-board/live-lesson-board.svelte";
  import { MOTION_MAP_HOME } from "#lib/shared/guide-topics/hand-motions-topic.js";
  import { warmHandMotionsIntroWhenIdle } from "../motions/warm-hand-motions-intro";
  import {
    GridMode,
    type GridLocation,
  } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import type { PropPlacementChange } from "#lib/shared/pictograph/grid/domain/prop-placement.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import { getExperiencePersistence } from "../../../state/experience-persistence.svelte";
  import {
    PLACEMENT_TYPE_INFO,
    type PlacementType,
  } from "../../../domain/constants/placement-quiz-data";
  import type { ExperienceViewMode } from "../../../domain/types";
  import LessonStageFrame from "../LessonStageFrame.svelte";
  import LessonStageHeading from "../LessonStageHeading.svelte";
  import LessonStageControls from "../LessonStageControls.svelte";
  import {
    createPlacementWorkshopState,
    PLACEMENT_SUCCESS_HOLD_MS,
  } from "./placement-experience-state.svelte";
  import PlacementSlots, { type PlacementSlot } from "./PlacementSlots.svelte";
  import {
    PLACEMENT_KINDS,
    PLACEMENT_LETTERS,
    placementKindFor,
    placementExample,
    placementPairPreview,
    transformPlacement,
    changePlacementGrid,
  } from "./hand-placement-lesson";

  let {
    onComplete,
    onBack,
    viewMode = "step",
    readingOpen = false,
    arrivedFrom = null,
  } = $props<{
    onComplete?: (nextConceptId?: string) => void;
    onBack?: () => void;
    viewMode?: ExperienceViewMode;
    readingOpen?: boolean;
    arrivedFrom?: string | null;
  }>();

  /**
   * Hand Motions opens on the blue hand alone on West of the diamond grid.
   * Continue settles the board into that picture before it flies there, and
   * Previous from Hand Motions lands back on it, so the hand the learner
   * sees is one hand the whole way (Austen, 2026-10-15).
   */
  const NEXT_LESSON = "hand-motions-intro";
  const HANDOFF = { left: MOTION_MAP_HOME, right: null };
  const backFromMotions = untrack(() => arrivedFrom === NEXT_LESSON);
  const liveBoard = getLiveLessonBoard();

  const workshop = createPlacementWorkshopState(
    getExperiencePersistence("hand-placements"),
    untrack(() => viewMode === "scroll")
  );
  let grid = $state<ReturnType<typeof PropPlacementGrid> | null>(null);
  let boardElement: HTMLDivElement;
  let forwardButton = $state<HTMLButtonElement | null>(null);
  let gridMode = $state<GridMode>(
    workshop.phase === "explore" || backFromMotions
      ? GridMode.DIAMOND
      : GridMode.BOX
  );
  let preset = $state<{
    left: GridLocation | null;
    right: GridLocation | null;
  }>(
    backFromMotions && workshop.canFinish
      ? HANDOFF
      : workshop.canFinish
        ? placementExample("beta", GridMode.BOX)
        : { left: null, right: null }
  );
  let placement = $state<PropPlacementChange>(
    untrack(() => ({
      leftLocation: preset.left,
      rightLocation: preset.right,
      activeHand: preset.left
        ? preset.right
          ? null
          : HandSide.RIGHT
        : HandSide.LEFT,
      complete: preset.left !== null && preset.right !== null,
      canUndo: false,
    }))
  );
  let epoch = $state(0);
  /** Counts taps that hit nothing during a round; the board answers each by
   * pinging a ring from the points a tap would work on. */
  let missedTaps = $state(0);
  let pressStartedOnPoint = false;
  // A transform, an example or Clear replaces the whole pair, which restarts
  // the grid's own edit history. The pairs they replaced stay here so Undo can
  // step back past them once the grid has nothing left to undo.
  // A pair a transform made also keeps that transform, so Undo glides back
  // the way it came.
  let replacedPairs = $state<
    {
      left: GridLocation | null;
      right: GridLocation | null;
      edit?: PictographEdit;
    }[]
  >([]);
  /** The placement just built, which its slot answers. */
  let lit = $state<PlacementType | null>(null);
  let builds = $state(0);
  /** A build of a placement already in this round's set. Its prompt names
   * the build and points at one still missing, since in production learners
   * rebuilt the same placement over and over while the prompt only asked
   * for a left hand again (Porto and Saint Paul, 2026-10). */
  let repeated = $state<PlacementType | null>(null);
  // In each round a built placement holds for a beat and then the hands
  // leave the board, so each placement is built fresh rather than dragged
  // from the last one. Once all three are found the next round starts by
  // itself, with no Next button (Austen, 2026-10-14).
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  function cancelClear() {
    clearTimeout(clearTimer);
    clearTimer = undefined;
  }
  function scheduleClear() {
    cancelClear();
    const builtEpoch = epoch;
    clearTimer = setTimeout(() => {
      clearTimer = undefined;
      if (workshop.canFinish || epoch !== builtEpoch) return;
      replacePair(null, null);
      if (workshop.roundDone) void nextRound();
    }, PLACEMENT_SUCCESS_HOLD_MS);
  }
  onDestroy(cancelClear);
  let boardWidth = $state(300);
  let boardHeight = $state(320);
  let experienceElement: HTMLDivElement;
  const built = $derived(
    placementKindFor(placement.leftLocation, placement.rightLocation)
  );
  // While the hands travel to a transformed pair, the symbol and the answer
  // cards keep the pair they left, and change as the hands arrive.
  let held = $state<{
    left: GridLocation | null;
    right: GridLocation | null;
  } | null>(null);
  let holdFrame = 0;
  const shown = $derived(
    held ?? { left: placement.leftLocation, right: placement.rightLocation }
  );
  const shownBuilt = $derived(placementKindFor(shown.left, shown.right));
  function holdUntilLanded(from: {
    left: GridLocation | null;
    right: GridLocation | null;
  }) {
    held ??= from;
    cancelAnimationFrame(holdFrame);
    const startedAt = performance.now();
    const check = () => {
      if (!pictographEditTravelling() || performance.now() - startedAt > 1500) {
        held = null;
        holdFrame = 0;
        return;
      }
      holdFrame = requestAnimationFrame(check);
    };
    holdFrame = requestAnimationFrame(check);
  }
  onDestroy(() => cancelAnimationFrame(holdFrame));
  const stageMotion = createLayoutMotion({
    getRoot: () => experienceElement,
    groups: [
      { selector: "[data-placement-layout]", datasetKey: "placementLayout" },
    ],
    getDuration: () => motionDuration(DURATION.emphasis),
    resize: "layout",
  });
  // Free play adds taller tools to the hand-controls row; its height eases
  // so the stage around it glides instead of hopping a few pixels.
  let handControls = $state<HTMLDivElement>();
  let rowMotion: IntrinsicSizeMotion | undefined;
  let rowResizing = $state(false);
  $effect(() => {
    if (!handControls) return;
    const motion = createIntrinsicSizeMotion(handControls, { release: true });
    rowMotion = motion;
    return () => motion.cancel();
  });
  function resizeRow(from: number | undefined) {
    if (from === undefined || !handControls || !rowMotion) return;
    rowMotion.cancel();
    const animation = rowMotion.resize(from, handControls.offsetHeight);
    if (!animation) return;
    rowResizing = true;
    const settle = () => (rowResizing = false);
    animation.addEventListener("finish", settle, { once: true });
    animation.addEventListener("cancel", settle, { once: true });
  }
  let hasRendered = false;
  $effect.pre(() => {
    // Only learning-state changes recompose the stage. Pointer aiming stays
    // with the grid and must never start a layout animation.
    [workshop.phase];
    if (hasRendered) {
      untrack(() => stageMotion.capture());
      const rowBefore = untrack(
        () => rowMotion?.currentSize() ?? handControls?.offsetHeight
      );
      void tick().then(() => {
        // The row holds its old height first, so the stage glide measures
        // the layout the row then eases out of.
        resizeRow(rowBefore);
        stageMotion.play();
      });
    }
    hasRendered = true;
  });
  onDestroy(() => stageMotion.cancel());

  /** Continue was pressed: the board is settling before Hand Motions. */
  let leaving = $state(false);
  /** This round's placements not yet found, in alpha, beta, gamma order. */
  const missing = $derived(
    workshop.canFinish
      ? []
      : PLACEMENT_KINDS.filter((kind) => !workshop.found.includes(kind))
  );
  const repeatHint = $derived(
    repeated && missing.length > 0
      ? `${t("learn_ui_placement_again", {
          placement: PLACEMENT_TYPE_INFO[repeated].label,
        })} ${tDynamic(`learn_ui_placement_try_${missing[0]}`)}`
      : ""
  );
  const instruction = $derived(
    leaving ||
      (!workshop.canFinish &&
        placement.complete &&
        placement.activeHand === null)
      ? ""
      : repeatHint &&
          !placement.leftLocation &&
          placement.activeHand === HandSide.LEFT
        ? repeatHint
        : placement.activeHand === HandSide.LEFT
          ? t("learn_ui_tap_left_hand")
          : placement.activeHand === HandSide.RIGHT
            ? t("learn_ui_place_right_hand")
            : t("learn_ui_drag_or_tap_hand")
  );

  // The hand the task line asks for, drawn beside it. A line that is not
  // about one hand (free play, a repeat hint, nothing to do) draws none.
  const taskHand = $derived(
    !instruction || (repeatHint && instruction === repeatHint)
      ? null
      : placement.activeHand
  );

  // The board comes first. Grid modes, transforms and the worked examples
  // only appear once all three are found on both grids.
  const freePlay = $derived(workshop.canFinish);

  function placementBrief(kind: PlacementType) {
    return tDynamic(`guide_topic_placements_${kind}_brief`);
  }
  const handHistory = {
    get canUndo() {
      return placement.canUndo || replacedPairs.length > 0;
    },
    canRedo: false,
    undo() {
      if (placement.canUndo) {
        grid?.undoPlacement();
        return true;
      }
      const previous = replacedPairs.at(-1);
      if (!previous) return false;
      replacedPairs = replacedPairs.slice(0, -1);
      loadPair(previous.left, previous.right, previous.edit && inverse(previous.edit));
      return true;
    },
    redo() {
      return false;
    },
  };
  const examples = $derived(
    PLACEMENT_KINDS.map((kind) => ({
      kind,
      pair: workshop.examplePair(kind, gridMode),
      data: placementPairPreview(
        workshop.examplePair(kind, gridMode),
        gridMode
      ),
    }))
  );
  // A slot fills with the learner's own pair, on this round's grid, once
  // found. Free play shows all three and loads each onto the board.
  const slots = $derived<PlacementSlot[]>(
    examples.map(({ kind, pair, data }) => {
      const found = workshop.found.includes(kind);
      return {
        kind,
        pictureKey: `${gridMode}:${pair.left}:${pair.right}`,
        picture: found ? data : null,
        caption: found ? placementBrief(kind) : null,
        checked: !freePlay && found,
        target: false,
        correction: false,
        selected:
          freePlay && shown.left === pair.left && shown.right === pair.right,
      };
    })
  );
  const labels = (kinds: readonly PlacementType[]) =>
    formatList(kinds.map((kind) => PLACEMENT_TYPE_INFO[kind].label));
  // The lead keeps score: what this round has found and what is left, so
  // the cards read as a set being filled rather than a choice to make.
  const lead = $derived(
    workshop.canFinish
      ? t("learn_ui_keep_exploring_instruction")
      : workshop.roundDone
        ? t("learn_ui_placements_all_found")
        : workshop.found.length > 0
        ? t("learn_ui_placements_progress", {
            found: labels(workshop.found),
            missing: labels(missing),
          })
        : workshop.phase === "box"
          ? t("learn_ui_find_three_box_grid")
          : t("learn_ui_placements_find_three")
  );

  const POINT_TARGET = ".click-target.tappable";
  function notePress(event: PointerEvent) {
    pressStartedOnPoint = !!(event.target as Element | null)?.closest?.(
      POINT_TARGET
    );
  }
  /** A tap on a tile answers on the board's points. Only in the rounds:
   * free play's tiles are buttons. */
  function tileTap() {
    if (!freePlay) missedTaps++;
  }
  /** A tap on the board away from a point answers the same way. */
  function missedTap(event: MouseEvent) {
    if (freePlay) return;
    const onPoint =
      pressStartedOnPoint ||
      !!(event.target as Element | null)?.closest?.(POINT_TARGET);
    pressStartedOnPoint = false;
    if (!onPoint) missedTaps++;
  }

  function changed(change: PropPlacementChange) {
    const moved =
      change.leftLocation !== placement.leftLocation ||
      change.rightLocation !== placement.rightLocation;
    placement = change;
    if (moved || change.activeHand !== null) cancelClear();
    if (change.complete && change.activeHand === null)
      workshop.rememberPlacement(
        change.leftLocation,
        change.rightLocation,
        gridMode
      );
    if (!moved) return;
    const kind = placementKindFor(change.leftLocation, change.rightLocation);
    const settled = change.complete && change.activeHand === null;
    if (freePlay || !kind || !settled) return;
    repeated = workshop.found.includes(kind) ? kind : null;
    workshop.discover(kind);
    lit = kind;
    builds++;
    scheduleClear();
  }

  /** The transform that takes a pair back to where it was. */
  function inverse(edit: PictographEdit): PictographEdit {
    return edit.kind === "rotate"
      ? {
          ...edit,
          direction:
            edit.direction === "clockwise" ? "counterclockwise" : "clockwise",
        }
      : edit;
  }

  function loadPair(
    left: GridLocation | null,
    right: GridLocation | null,
    edit?: PictographEdit
  ) {
    // Announced before the new pair commits, so the grid's hands travel to it
    // instead of jumping. Reduced motion keeps the jump.
    if (
      edit &&
      !reducedMotion() &&
      (left !== placement.leftLocation || right !== placement.rightLocation)
    ) {
      announcePictographEdit(edit);
      holdUntilLanded({
        left: placement.leftLocation,
        right: placement.rightLocation,
      });
    }
    workshop.rememberPlacement(left, right, gridMode);
    preset = { left, right };
    placement = {
      leftLocation: left,
      rightLocation: right,
      complete: left !== null && right !== null,
      activeHand: left ? (right ? null : HandSide.RIGHT) : HandSide.LEFT,
      canUndo: false,
    };
    epoch++;
  }

  function replacePair(
    left: GridLocation | null,
    right: GridLocation | null,
    edit?: PictographEdit
  ) {
    // Swapping two hands on one point changes nothing worth undoing.
    if (left === placement.leftLocation && right === placement.rightLocation)
      return;
    replacedPairs = [
      ...replacedPairs,
      { left: placement.leftLocation, right: placement.rightLocation, edit },
    ];
    loadPair(left, right, edit);
  }

  function study(kind: PlacementType) {
    const example = workshop.examplePair(kind, gridMode);
    replacePair(example.left, example.right);
  }

  // Same 45-degree steps and reflection axes as the app's transform tools:
  // Rotate turns a quarter turn either way, Mirror reflects left-right and
  // Flip reflects top-bottom.
  function transform(
    action: "rotate" | "mirror" | "flip" | "swap",
    rotationSteps = 2
  ) {
    if (!placement.leftLocation || !placement.rightLocation || !built) return;
    const result = transformPlacement(
      placement.leftLocation,
      placement.rightLocation,
      action === "flip" ? "mirror" : action,
      { rotationSteps, reflectionAxis: action === "flip" ? 2 : 0 }
    );
    const edit: PictographEdit =
      action === "rotate"
        ? {
            kind: "rotate",
            direction: rotationSteps > 0 ? "clockwise" : "counterclockwise",
            steps: Math.abs(rotationSteps),
          }
        : action === "swap"
          ? { kind: "swap", beside: true }
          : {
              kind: "reflect",
              axis: action === "flip" ? "horizontal" : "vertical",
            };
    replacePair(result.left, result.right, edit);
  }

  function changeGrid(mode: GridMode) {
    if (mode === gridMode) return;
    const pair = changePlacementGrid(
      placement.leftLocation,
      placement.rightLocation,
      gridMode,
      mode
    );
    gridMode = mode;
    replacedPairs = [];
    loadPair(pair.left, pair.right);
  }

  /** Diamond done: the board turns into the box grid. Box done: free play. */
  async function nextRound() {
    if (!workshop.advance()) return;
    replacedPairs = [];
    lit = null;
    repeated = null;
    if (workshop.phase === "box") {
      gridMode = GridMode.BOX;
      loadPair(null, null);
    }
    await tick();
    if (workshop.canFinish) forwardButton?.focus();
    else boardElement.focus({ preventScroll: true });
  }

  // Hand Motions comes next; its opening pictures are prepared while the
  // learner is here, so they play the moment the board lands there.
  onMount(warmHandMotionsIntroWhenIdle);

  // Continue leaves at once (Austen, 2026-10-15): the hands used to slide
  // to Hand Motions' start point first, a wait before anything happened.
  // The board flies on its own and the next lesson's blue hand rides it.
  function finish() {
    if (!workshop.canFinish || leaving) return;
    leaving = true;
    cancelClear();
    onComplete?.(NEXT_LESSON);
  }

  export function handleBack() {
    onBack?.();
  }
</script>

<div class="placements-experience" bind:this={experienceElement}>
  <LessonStageFrame artifactLayout="workshop">
    {#snippet heading()}
      <div data-placement-stage="heading" aria-live="polite" aria-atomic="true">
        <LessonStageHeading
          key={`${workshop.phase}:${workshop.found.length}`}
          title={t("learn_ui_hand_placements")}
        >
          <p>{lead}</p>
        </LessonStageHeading>
      </div>
    {/snippet}

    {#snippet artifact()}
      <div
        class="workshop"
        class:free-play={freePlay}
        data-placement-layout="workshop"
      >
        <div class="current-task" aria-live="polite">
          <Crossfade key={`${taskHand ?? "none"}:${instruction}`}>
            {#if instruction}
              <span class="task-line">
                {#if taskHand}
                  <span class="task-hand" data-hand={taskHand} aria-hidden="true"
                  ></span>
                {/if}
                <span class="task-text">{instruction}</span>
              </span>
            {/if}
          </Crossfade>
        </div>

        <div class="stage-row">
          <!-- On a phone this cell is the space left for the board, which
               sizes itself to the cell's smaller side. -->
          <div class="board-cell">
            <!-- A tap that misses a point is answered on the board; the
                 points stay the only things to press. -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
            <div
              class="board"
              data-placement-stage="board"
              onpointerdowncapture={notePress}
              onclickcapture={missedTap}
              bind:this={boardElement}
              {@attach (node) => {
                // Back from Hand Motions, the hands ride the board in.
                if (backFromMotions) liveBoard?.follow(node);
              }}
              tabindex="-1"
              role="group"
              aria-label={t("learn_ui_hand_placement_grid")}
              bind:clientWidth={boardWidth}
              bind:clientHeight={boardHeight}
            >
              <PropPlacementGrid
                bind:this={grid}
                {gridMode}
                positionLetter={shownBuilt ? PLACEMENT_LETTERS[shownBuilt] : null}
                pictographLabel={shownBuilt
                  ? `${PLACEMENT_TYPE_INFO[shownBuilt].label}. ${placementBrief(shownBuilt)}`
                  : t("learn_ui_your_placement")}
                animateContent={true}
                leftPropType={PropType.HAND}
                rightPropType={PropType.HAND}
                leftNoun={t("pictograph_placement_noun_left_hand")}
                rightNoun={t("pictograph_placement_noun_right_hand")}
                promptText=""
                initialLeftLocation={preset.left}
                initialRightLocation={preset.right}
                resetEpoch={epoch}
                hitTargetRadius={Math.max(
                  75,
                  (44 * 950) /
                    Math.max(128, Math.min(boardWidth, boardHeight)) /
                    2
                )}
                editAfterCompletion
                restingRings={!freePlay}
                nudge={missedTaps}
                dragLocations
                renderTray={false}
                showGrid={false}
                transparentBackground
                onChange={changed}
              >
                {#snippet underlay()}
                  <LessonBoardSlot
                    phase={gridMode === GridMode.BOX ? "box" : "diamond"}
                    look="pictograph"
                  />
                {/snippet}
              </PropPlacementGrid>
              <span class="sr-only" aria-live="polite"
                >{shownBuilt ? PLACEMENT_TYPE_INFO[shownBuilt].label : ""}</span
              >
            </div>
          </div>

          <!-- Not a control in the rounds: a tap here answers on the board. -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="placement-slots" onclick={tileTap}>
            <PlacementSlots
              {slots}
              {lit}
              {builds}
              onStudy={freePlay ? study : undefined}
            />
          </div>
        </div>

        <div
          class="hand-controls"
          data-placement-stage="editing"
          data-resizing={rowResizing || undefined}
          bind:this={handControls}
          role="group"
          aria-label={t("learn_ui_move_hands")}
        >
          <!-- Undo and Clear glide over on the stage motion while the
               free-play tools arrive beside them. -->
          <div class="history-controls" data-placement-layout="history">
            <UndoButton CreateModuleState={handHistory} />
            <ClearSequenceButton
              disabled={!placement.leftLocation && !placement.rightLocation}
              label={t("learn_ui_clear_both_hands")}
              onclick={() => replacePair(null, null)}
            />
          </div>
          {#if freePlay}
            <div class="free-play-tool" in:arrive={{ index: 0 }}>
              <GridModeToggle
                currentGridMode={gridMode}
                onGridModeChange={changeGrid}
              />
            </div>
            <div
              class="transform-controls"
              role="group"
              aria-label={t("learn_ui_transform_both_hands")}
              in:arrive={{ index: 1 }}
            >
              <SequenceTransformActions
                toolbar
                hasSequence={Boolean(built)}
                hasSelection={false}
                isTransforming={false}
                showEditInConstructor={false}
                actionSubject={t("learn_ui_placement_subject")}
                rotationDegrees={90}
                onMirror={() => transform("mirror")}
                onFlip={() => transform("flip")}
                onSwap={() => transform("swap")}
                onRotateCCW={() => transform("rotate", -2)}
                onRotateCW={() => transform("rotate", 2)}
              />
            </div>
          {/if}
        </div>
      </div>
    {/snippet}

    {#snippet controls()}
      <nav
        class="lesson-navigation"
        aria-label={t("learn_ui_lesson_navigation")}
      >
        {#if freePlay}
          <div class="continue-arrival" in:growFade>
            <LessonStageControls
              label={t("learn_ui_continue_hand_motions")}
              currentStep={1}
              totalSteps={1}
              showProgress={false}
              bind:actionRef={forwardButton}
              onAction={finish}
            />
          </div>
        {/if}
      </nav>
    {/snippet}
  </LessonStageFrame>
</div>

<style>
  .placements-experience {
    container-type: inline-size;
    display: flex;
    flex: 1 0 auto;
    width: 100%;
    min-height: 100%;
    color: var(--theme-text);
    /* The heading above and the hand controls and Continue below take
       about 28rem; the board gets the rest so Continue stays on screen, and
       leaves the slot column its width beside it. */
    --placement-board-size: clamp(
      18rem,
      min(
        calc(100svh - 28rem),
        calc(100cqw - var(--placement-panel-width) - 3rem)
      ),
      52rem
    );
    --placement-panel-width: clamp(15rem, 26cqw, 21rem);
    --lesson-workshop-max: 78rem;
  }
  .workshop {
    display: grid;
    justify-items: center;
    gap: 0.75rem;
    width: 100%;
  }
  /* The task is the loudest line of words here: above the subtitle, in full
     text colour, at a fixed size per breakpoint (never one that scales with
     the window). Its height is fixed too, so the board stays put as the
     sentence changes or goes empty. */
  .current-task {
    --task-size: 1.375rem;
    display: flex;
    align-items: center;
    justify-content: center;
    height: calc(var(--task-size) * 1.45);
    max-width: 100%;
    font-size: var(--task-size);
    font-weight: 600;
    line-height: 1.25;
    color: var(--theme-text);
  }
  .task-line {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.6em;
    max-width: 100%;
  }
  .task-text {
    text-wrap: balance;
    text-align: left;
  }
  /* The board's own hand artwork, in the colour the board draws that hand;
     the right hand is mirrored as on the board. About 1.6 times cap height. */
  .task-hand {
    flex: none;
    height: 1.15em;
    aspect-ratio: 3 / 4;
    background: var(--task-hand-color);
    mask: url("/images/props/hand.svg") center / contain no-repeat;
  }
  .task-hand[data-hand="left"] {
    --task-hand-color: var(--dm-motion-blue);
  }
  .task-hand[data-hand="right"] {
    --task-hand-color: var(--dm-motion-red);
    transform: scaleX(-1);
  }
  .stage-row {
    display: grid;
    grid-template-columns: var(--placement-board-size) var(
        --placement-panel-width
      );
    align-items: center;
    gap: clamp(1rem, 2.5cqw, 2rem);
    max-width: 100%;
  }
  .board-cell {
    display: contents;
  }
  .board {
    position: relative;
    aspect-ratio: 1;
    width: 100%;
    min-width: 0;
  }
  .placement-slots {
    min-width: 0;
  }
  .lesson-navigation {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
  }
  .lesson-navigation :global(.lesson-stage-controls) {
    width: 100%;
  }
  .hand-controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 0.5rem;
    --workspace-action-width: auto;
    --workspace-action-gap: 0.5rem;
    --workspace-action-padding-inline: 1rem;
    --workspace-action-radius: 999px;
    --workspace-action-label-display: inline;
  }
  .hand-controls[data-resizing] {
    overflow: clip;
  }
  .history-controls,
  .transform-controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: inherit;
  }
  /* Undo shows only its icon here (its word stays hidden, as in the
     Composer's narrow workspace), but the button's own width follows this
     row's `auto` and counted the hidden word, so it came out about twice
     the height. Icon-only means a circle at the touch target. */
  .history-controls :global(.undo-button) {
    width: var(--min-touch-target);
    padding-inline: 0;
    gap: 0;
  }
  .history-controls :global(.undo-button .workspace-action-label) {
    display: none;
  }
  .continue-arrival {
    width: 100%;
  }
  p {
    margin: 0 auto;
    font-size: 1rem;
    line-height: 1.5;
    max-width: 38ch;
    color: var(--theme-text-dim);
    text-wrap: balance;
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

  /* Narrow stages stack the slots under the board, as do portrait screens,
     where the slots beside the board would leave it a third of the width. */
  @container (max-width: 44rem) {
    .stage-row {
      /* The row sizes itself, since a percentage track inside a centred,
         shrink-to-fit row collapses to its content's minimum. */
      width: min(100%, var(--placement-board-size));
      grid-template-columns: minmax(0, 1fr);
      justify-items: center;
      gap: 0.75rem;
    }
    .placement-slots {
      width: 100%;
    }
  }
  @media (max-aspect-ratio: 1 / 1) {
    .placements-experience {
      --placement-board-size: clamp(18rem, calc(100svh - 33rem), 52rem);
    }
    .stage-row {
      /* The row sizes itself, since a percentage track inside a centred,
         shrink-to-fit row collapses to its content's minimum. */
      width: min(100%, var(--placement-board-size));
      grid-template-columns: minmax(0, 1fr);
      justify-items: center;
      gap: 0.75rem;
    }
    .placement-slots {
      width: 100%;
    }
  }

  /* Phones leave room under the board for the slot row above Continue. */
  @media (max-width: 760px) {
    .placements-experience {
      --placement-board-size: max(
        14rem,
        min(calc(100cqw - 1.5rem), calc(100svh - 26rem), 26rem)
      );
    }
  }

  @media (min-width: 2400px) and (min-height: 1700px) {
    .placements-experience {
      --placement-board-size: 64rem;
      --placement-panel-width: 28rem;
      --lesson-workshop-max: 104rem;
    }
  }

  /* A short, wide window (a laptop browser under its toolbars, 1280x571).
     The phone fill below does not reach it, and the board's 18rem floor and
     the answer column's tile size kept the lesson about 606px tall, so
     Continue sat below any window under about 670px and Undo and Clear were
     cut in the shortest (Lupe's card 11). As in Hand Motions' short windows,
     the heading moves up into the row of Back and Read, the gaps close, and
     the board and the answer column share the height the words leave, so a
     lead that takes two lines (German) shrinks the board, not the screen.
     A phone held sideways (480px tall or less) keeps its own layout. */
  @media (min-width: 768px) and (max-height: 700px) and (min-height: 480.02px) {
    .placements-experience {
      flex: 1 1 0;
      height: 100%;
      min-height: 0;
    }

    .placements-experience :global(.lesson-stage-frame.workshop) {
      height: 100%;
      min-height: 0;
      gap: 0.5rem;
      padding-top: 1.25rem;
    }

    /* The artifact takes what the heading and Continue leave. */
    .placements-experience
      :global(.lesson-stage-frame.workshop .stage-artifact) {
      flex: 1 1 0;
      height: auto;
      min-height: 0;
      container-type: size;
    }

    .placements-experience
      :global(.lesson-stage-frame.workshop .artifact-inner.wide) {
      height: 100cqh;
    }

    .placements-experience :global(.stage-controls) {
      min-height: 3.25rem;
    }

    .workshop {
      height: 100%;
      grid-template-rows: auto minmax(0, 1fr) auto;
      gap: 0.5rem;
    }

    /* The row between the task line and Undo and Clear is what is left, so
       a row of tools that wraps makes the board smaller, not the lesson
       taller. The board is as tall as the row, beside the answers. */
    .stage-row {
      display: flex;
      justify-content: center;
      align-items: center;
      width: 100%;
      height: 100%;
      min-height: 0;
      container: placement-row / size;
    }

    .board {
      flex: none;
      width: max(
        8rem,
        min(100cqh, calc(100cqw - var(--placement-panel-width) - 2rem), 52rem)
      );
    }

    .placement-slots {
      flex: none;
      width: var(--placement-panel-width);
    }

    /* The three answer rows share the board's height. */
    .placement-slots :global(.slots) {
      --slot-art: clamp(2.5rem, calc(100cqh / 3 - 1.75rem), 7rem);
      gap: 0.4rem;
    }

    .placement-slots :global(.slots li) {
      padding-block: 0.4rem;
    }

    /* An empty tile's symbol keeps to its smaller picture. */
    .placement-slots :global(.slots .symbol) {
      font-size: calc(var(--slot-art) * 0.6);
    }

    /* Too short a row for three described tiles (a window near 480px tall):
       each tile keeps its picture and name, and its line stays for screen
       readers, as on a phone. */
    @container placement-row (max-height: 15rem) {
      .placement-slots :global(.slots .caption) {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }

      .placement-slots :global(.slots li .name) {
        grid-row: 1 / span 2;
        align-self: center;
      }
    }
  }

  /* Phone: the lesson fills the space between its strip and controls with
     no scrolling. The task line, the slots and the hand controls keep their
     height and the board takes what is left, so the answer cards and Undo
     and Clear stay on screen above Continue. Free play's extra tools join
     Undo and Clear as one row of icons; each keeps its accessible name. */
  @media (max-width: 639.98px), (max-width: 767.98px) and (max-height: 700px) {
    .placements-experience {
      flex: 1 1 0;
      height: 100%;
      min-height: 0;
    }
    .workshop {
      height: 100%;
      grid-template-rows: auto minmax(0, 1fr) auto;
      gap: 0.375rem;
    }
    .current-task {
      --task-size: 1.125rem;
      /* Two lines, since a longer language wraps on the narrowest phones. */
      height: calc(var(--task-size) * 2.5);
    }
    .stage-row {
      width: 100%;
      height: 100%;
      min-height: 0;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) auto;
      align-items: stretch;
      justify-items: center;
      gap: 0.375rem;
    }
    .board-cell {
      display: grid;
      place-items: center;
      width: 100%;
      min-height: 0;
      container-type: size;
    }
    .board {
      width: min(100cqw, 100cqh);
    }
    .placement-slots {
      width: min(100%, 24rem);
    }
    .hand-controls {
      --min-touch-target: 2.5rem;
      gap: 0.375rem;
    }
    .free-play .hand-controls {
      --min-touch-target: 2.25rem;
      --workspace-action-label-display: none;
      --workspace-action-width: 2.25rem;
      --workspace-action-padding-inline: 0;
      --workspace-action-radius: 50%;
      flex-wrap: nowrap;
      gap: 0.3rem;
    }
    .free-play .history-controls,
    .free-play .transform-controls {
      flex-wrap: nowrap;
    }
    .free-play .hand-controls :global(.grid-mode-toggle) {
      width: 2.25rem;
      min-width: 2.25rem;
      height: 2.25rem;
      padding: 0;
      border-radius: 50%;
    }
    .free-play .hand-controls :global(.grid-mode-toggle .mode-label) {
      display: none;
    }
    .free-play .hand-controls :global(.toolbar .section-grid) {
      flex-wrap: nowrap;
      gap: 0.3rem;
    }
    .free-play .hand-controls :global(.toolbar .grid-btn) {
      width: 2.25rem;
      min-width: 2.25rem;
      height: 2.25rem;
      padding: 0;
    }
    .free-play .hand-controls :global(.toolbar .btn-text) {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .correction-target circle {
      animation: none;
    }
  }
</style>
