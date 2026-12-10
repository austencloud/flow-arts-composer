<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    startPlacementManager,
    type StartPlacementPlacement,
  } from "#lib/shared/create/services/start-placement-manager.js";
  import PropPlacementGrid from "#lib/shared/pictograph/grid/components/PropPlacementGrid.svelte";
  import type { PropPlacementChange } from "#lib/shared/pictograph/grid/domain/prop-placement.js";
  import {
    GridLocation,
    GridMode,
  } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { normalizeOrientationForLocation } from "#lib/shared/pictograph/grid/domain/orientation-from-drag.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    HandSide,
    type Orientation,
  } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import OrientationCycler from "./OrientationCycler.svelte";
  import { getStartPlacementDisplayLabel } from "../services/start-placement-display-label";

  let {
    gridMode,
    leftPropType,
    rightPropType,
    leftOrientation,
    rightOrientation,
    initialLeftLocation = null,
    initialRightLocation = null,
    onLeftOrientationChange,
    onRightOrientationChange,
    onGridModeChange,
    onApply,
  } = $props<{
    gridMode: GridMode;
    leftPropType: PropType;
    rightPropType: PropType;
    leftOrientation: Orientation;
    rightOrientation: Orientation;
    initialLeftLocation?: GridLocation | null;
    initialRightLocation?: GridLocation | null;
    onLeftOrientationChange: (orientation: Orientation) => void | Promise<void>;
    onRightOrientationChange: (
      orientation: Orientation
    ) => void | Promise<void>;
    onGridModeChange?: (gridMode: GridMode) => void | Promise<void>;
    onApply?: (placement: PictographData) => void | Promise<void>;
  }>();

  let leftLocation = $state<GridLocation | null>(initialLeftLocation);
  let rightLocation = $state<GridLocation | null>(initialRightLocation);
  let isApplying = $state(false);
  let placementWidth = $state(0);
  let placementHeight = $state(0);
  // Reserve the instruction and editing tray when sizing touch targets on small boards.
  const hitTargetRadius = $derived(
    Math.max(
      75,
      (44 * 950) /
        Math.max(128, Math.min(placementWidth, placementHeight - 112)) /
        2
    )
  );
  // Once both props are down a tap on a free point does nothing; moving one
  // takes the Left or Right button first. The board keeps saying so, naming
  // the buttons by their own words (Austen's pick, 12-05: "Hint now,
  // dragging later").
  const moveHint = $derived(
    t("create_build_start_move_hint", {
      left: t("create_ui_left"),
      right: t("create_ui_right"),
    })
  );
  const gridModes = $derived([
    { value: GridMode.DIAMOND, label: t("browse_grid_diamond") },
    { value: GridMode.BOX, label: t("browse_grid_box") },
  ]);

  const builtPlacement = $derived.by((): StartPlacementPlacement | null => {
    if (!leftLocation || !rightLocation) return null;

    return {
      leftLocation,
      rightLocation,
      gridMode,
      leftOrientation: normalizeOrientationForLocation(
        leftOrientation,
        leftLocation
      ),
      rightOrientation: normalizeOrientationForLocation(
        rightOrientation,
        rightLocation
      ),
      leftPropType,
      rightPropType,
      id: "start-built-placement",
    };
  });

  const builtPictograph = $derived.by(() => {
    if (!builtPlacement) return null;
    // A start needs a named TKA placement, and a center point has none. The
    // board shows no center point here, so this only guards a center location
    // handed in from outside.
    if (
      builtPlacement.leftLocation === GridLocation.CENTER ||
      builtPlacement.rightLocation === GridLocation.CENTER
    ) {
      return null;
    }
    return startPlacementManager.createStartPlacementFromLocations(
      builtPlacement
    );
  });

  const canApply = $derived(onApply !== undefined && builtPictograph !== null);

  const placementLabel = $derived(
    builtPictograph ? getStartPlacementDisplayLabel(builtPictograph) : ""
  );

  // Both props can be placed in a combination that has no canonical letter, so
  // the label is not a stand-in for "is it built" — fall back to the generic
  // wording rather than shipping a button that reads "Use ".
  const applyLabel = $derived(
    isApplying
      ? t("create_deep_applying")
      : placementLabel
        ? t("create_deep_use_placement", { label: placementLabel })
        : t("create_deep_use_this_placement")
  );

  function handlePlacementChange(change: PropPlacementChange) {
    leftLocation = change.leftLocation;
    rightLocation = change.rightLocation;
  }

  /** A drag on the grid commits through the same per-hand handlers the cyclers
   *  use, so the cyclers stay in step with whatever the drag just aimed. */
  function handleOrientationChange(color: HandSide, orientation: Orientation) {
    if (color === HandSide.LEFT) {
      void onLeftOrientationChange(orientation);
    } else {
      void onRightOrientationChange(orientation);
    }
  }

  async function handleApply() {
    if (!builtPlacement || !canApply || isApplying) return;
    isApplying = true;
    try {
      if (onApply && builtPictograph) {
        await onApply(builtPictograph);
      }
    } finally {
      isApplying = false;
    }
  }
</script>

<div class="placement-builder" data-testid="build-start-placement">
  <div class="builder-layout">
    <div
      class="placement-area"
      bind:clientWidth={placementWidth}
      bind:clientHeight={placementHeight}
    >
      <PropPlacementGrid
        {gridMode}
        {leftPropType}
        {rightPropType}
        {leftOrientation}
        {rightOrientation}
        {initialLeftLocation}
        {initialRightLocation}
        {hitTargetRadius}
        editAfterCompletion
        completePrompt={moveHint}
        onChange={handlePlacementChange}
        onOrientationChange={handleOrientationChange}
      />
    </div>
    <div class="builder-controls">
      <div
        class="orientation-controls"
        role="group"
        aria-label={t("create_ui_prop_orientations")}
      >
        <div class="prop-control">
          <div class="prop-label">
            <span class="prop-dot"></span>{t("create_ui_left_prop")}
          </div>
          <OrientationCycler
            orientation={leftOrientation}
            onOrientationChange={onLeftOrientationChange}
            color="blue"
            centered={leftLocation === GridLocation.CENTER}
          />
        </div>
        <div class="prop-control">
          <div class="prop-label">
            <span class="prop-dot right"></span>{t("create_review_right_prop")}
          </div>
          <OrientationCycler
            orientation={rightOrientation}
            onOrientationChange={onRightOrientationChange}
            color="red"
            centered={rightLocation === GridLocation.CENTER}
          />
        </div>
      </div>
      {#if onGridModeChange}
        <div class="grid-mode-control">
          <span class="control-label">{t("generator_grid")}</span>
          <SegmentedControl
            options={gridModes}
            value={gridMode}
            onchange={(mode) => void onGridModeChange?.(mode)}
            ariaLabel={t("create_deep_placement_grid")}
            color="accent"
            size="md"
          />
        </div>
      {/if}
      <div class="apply-control" class:full-width={!onGridModeChange}>
        <PanelButton
          variant="primary"
          fullWidth
          disabled={!canApply || isApplying}
          ariaBusy={isApplying}
          onclick={handleApply}
        >
          {applyLabel}
        </PanelButton>
      </div>
      <p class="sr-only" aria-live="polite" aria-atomic="true">
        {placementLabel ? `Placement recognized: ${placementLabel}.` : ""}
      </p>
    </div>
  </div>
</div>

<style>
  .placement-builder {
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 12px;
    box-sizing: border-box;
    container: placement-builder / size;
    display: grid;
    justify-items: center;
    align-items: start;
  }
  .builder-layout {
    display: flex;
    flex-direction: column;
    width: min(100%, 34rem);
    height: min(100%, 46rem);
    min-height: 0;
    padding: 16px;
    box-sizing: border-box;
    border: 1px solid var(--theme-stroke);
    border-radius: 16px;
    background: var(--theme-panel-bg);
    gap: 16px;
  }
  .placement-area {
    flex: 1;
    min-width: 0;
    min-height: 0;
    container-type: size;
  }
  .builder-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: end;
    gap: 16px 12px;
    flex-shrink: 0;
  }
  .orientation-controls {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  /* Hands stay physical in every language (Austen, 12-05): in Arabic the page
     mirrors, but the pair of prop controls keeps the left hand on the left and the right hand on
     the right, as on the body and in the pictograph. The words inside still
     read right to left. */
  .orientation-controls:dir(rtl) {
    direction: ltr;
  }

  .orientation-controls:dir(rtl) > * {
    direction: rtl;
  }
  .prop-control,
  .grid-mode-control {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .prop-label,
  .control-label {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--theme-text);
    font-size: 14px;
    font-weight: 600;
  }
  .prop-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--prop-blue);
  }
  .prop-dot.right {
    background: var(--prop-red);
  }
  .apply-control {
    min-width: 0;
  }
  .apply-control.full-width {
    grid-column: 1 / -1;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
  }
  @container placement-builder (min-width: 700px) {
    .builder-layout {
      flex-direction: row;
      width: min(100%, 56rem);
      height: min(100%, 38rem);
      padding: 24px;
      gap: 24px;
    }
    .builder-controls {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      align-self: center;
      width: 15rem;
      gap: 24px;
    }
    .orientation-controls {
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
    }
  }
  @container placement-builder (max-height: 520px) {
    .builder-layout {
      padding: 12px;
      gap: 12px;
    }
    .builder-controls,
    .orientation-controls {
      gap: 10px;
    }
  }
  @container placement-builder (min-width: 600px) and (max-height: 400px) {
    .builder-layout {
      flex-direction: row;
      width: min(100%, calc(100cqh + 18rem), 56rem);
    }
    .builder-controls {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      align-self: center;
      width: 15rem;
    }

    .prop-control,
    .grid-mode-control {
      gap: 4px;
    }
  }

  /* A sideways Fold cover with the browser bar showing leaves under 300px,
     too short for four controls in one column. The prop dials take one
     column and the grid and apply button the next, beside the grid. */
  @container placement-builder (min-width: 600px) and (max-height: 300px) {
    .builder-layout {
      width: min(100%, calc(100cqh + 32rem), 60rem);
      padding: 8px;
      gap: 12px;
    }
    .builder-controls {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      grid-template-rows: auto auto;
      align-content: center;
      align-items: end;
      width: 30rem;
      gap: 10px 12px;
    }
    .orientation-controls {
      grid-column: 1;
      grid-row: 1 / span 2;
      align-self: center;
      gap: 6px;
    }
    .grid-mode-control,
    .apply-control,
    .apply-control.full-width {
      grid-column: 2;
    }
  }
  @container placement-builder (min-width: 1000px) and (min-height: 560px) {
    .builder-layout {
      width: min(100%, calc(100cqh + 24rem), 110rem);
      height: min(100%, 84rem);
      align-self: center;
      padding: 24px;
      gap: clamp(32px, 4cqw, 80px);
      border: 0;
      background: transparent;
    }

    .builder-controls {
      width: clamp(17rem, 22cqw, 22rem);
      gap: 32px;
    }

    .orientation-controls {
      gap: 28px;
    }

    .prop-label,
    .control-label {
      font-size: 16px;
    }
  }
</style>
