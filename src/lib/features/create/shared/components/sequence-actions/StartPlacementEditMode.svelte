<!--
  StartPlacementEditMode.svelte

  Location and orientation controls for both props in the selected start
  placement. Location changes transform the prop through the whole sequence.

  Phone (upright): 36px controls and the hand picker, in the step editor's
  two start arrangements (editor-layout.ts):
    side  - in the column beside the board, Location over Orientation.
    stack - the hand picker moves up into the editor's title row (its "pick"
            cell) and the card fills the "ctrl" row, Location beside
            Orientation when twoUp, else over it.
-->
<script lang="ts">
  import { t, tDynamic } from "#lib/shared/i18n/i18n.svelte.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import type { TargetHand } from "#lib/shared/create/domain/panel-types.js";
  import { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import PropControlPair from "./PropControlPair.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import PropLocationControl from "./PropLocationControl.svelte";
  import PropOrientationControl from "./PropOrientationControl.svelte";

  interface Props {
    startPlacementData: StepData | null;
    stacked?: boolean;
    compact?: boolean;
    focused?: boolean;
    /** Phone held upright: 36px controls (see the header comment). */
    phone?: boolean;
    /** The step editor's start arrangement on a phone (see header). */
    phoneForm?: "side" | "stack" | null;
    /** Stack only: Location and Orientation fit side by side. */
    twoUp?: boolean;
    activeMoveHand?: HandSide | null;
    repositionDisabled?: boolean;
    isRepositioning?: boolean;
    onOrientationChange: (hand: HandSide, orientation: string) => void;
    onLocationRotate: (
      hand: HandSide,
      direction: "clockwise" | "counterclockwise"
    ) => void;
    onMoveProp: (hand: HandSide) => void;
  }

  let {
    startPlacementData,
    stacked = false,
    compact = false,
    focused = false,
    phone = false,
    phoneForm = null,
    twoUp = true,
    activeMoveHand = null,
    repositionDisabled = false,
    isRepositioning = false,
    onOrientationChange,
    onLocationRotate,
    onMoveProp,
  }: Props = $props();

  const leftMotion = $derived(startPlacementData?.motions?.[HandSide.LEFT]);
  const rightMotion = $derived(startPlacementData?.motions?.[HandSide.RIGHT]);
  const leftLocation = $derived(
    leftMotion?.startLocation ?? GridLocation.CENTER
  );
  const rightLocation = $derived(
    rightMotion?.startLocation ?? GridLocation.CENTER
  );
  const leftOrientation = $derived(leftMotion?.startOrientation ?? "in");
  const rightOrientation = $derived(rightMotion?.startOrientation ?? "in");
  let visibleHand = $state<TargetHand>("left");

  // The hand picker is the shared SegmentedControl: exactly one hand is
  // active, and each option carries its prop tone plus a non-color label.
  const HAND_OPTIONS: {
    value: TargetHand;
    label: string;
    tone: "blue" | "red";
  }[] = $derived([
    { value: "left", label: t("shared_controls_left"), tone: "blue" },
    { value: "right", label: t("shared_controls_right"), tone: "red" },
  ]);

  // Stacked and focused layouts are both too narrow for two cards side by side,
  // so they share the hand picker and show one prop at a time.
  const usesHandPicker = $derived(stacked || focused || phone);

  const statusMessage = $derived(
    isRepositioning
      ? tDynamic("create_action_updating_every_step")
      : repositionDisabled
        ? tDynamic("create_action_location_unavailable_at_center")
        : ""
  );
</script>

{#snippet propControls(
  hand: HandSide,
  location: GridLocation,
  orientation: string
)}
  <div class="prop-controls">
    <div class="control-field">
      <span class="field-label">{t("create_ui_location")}</span>
      <PropLocationControl
        hand={hand === HandSide.LEFT ? "left" : "right"}
        {location}
        active={activeMoveHand === hand}
        disabled={repositionDisabled || isRepositioning}
        {compact}
        onRotate={(direction) => onLocationRotate(hand, direction)}
        onChoose={() => onMoveProp(hand)}
      />
    </div>

    <div class="control-field">
      <span class="field-label">{t("create_ui_orientation")}</span>
      <PropOrientationControl
        hand={hand === HandSide.LEFT ? "left" : "right"}
        {orientation}
        {compact}
        {phone}
        disabled={isRepositioning}
        onOrientationChange={(nextOrientation) =>
          onOrientationChange(hand, nextOrientation)}
        ghostKind="step-edit"
      />
    </div>
  </div>
{/snippet}

{#if !startPlacementData}
  <div class="empty-state">
    <i class="fas fa-compass" aria-hidden="true"></i>
    <p>{t("create_ui_no_start_placement_selected")}</p>
  </div>
{:else}
  <section
    class="start-placement-controls"
    class:compact
    class:focused
    class:phone
    class:side={phoneForm === "side"}
    class:stack={phoneForm === "stack"}
    class:two-up={twoUp}
    aria-busy={isRepositioning}
  >
    <p class="impact-message">
      {t("create_ui_changes_here_update_every_step")}
    </p>
    <span class="screen-reader-status" aria-live="polite">
      {statusMessage}
    </span>

    {#if usesHandPicker}
      <div class="hand-picker-slot">
        <SegmentedControl
          options={HAND_OPTIONS}
          value={visibleHand}
          size={phone ? "phone" : "md"}
          onchange={(hand) => (visibleHand = hand)}
          ariaLabel={tDynamic("create_action_choose_start_placement_prop")}
        />
      </div>
    {/if}

    <div class="pair-slot">
      <PropControlPair
        {stacked}
        {compact}
        labelsHidden={usesHandPicker}
        prominentLabels
        visibleHand={usesHandPicker ? visibleHand : "both"}
      >
        {#snippet leftContent()}
          {@render propControls(HandSide.LEFT, leftLocation, leftOrientation)}
        {/snippet}
        {#snippet rightContent()}
          {@render propControls(
            HandSide.RIGHT,
            rightLocation,
            rightOrientation
          )}
        {/snippet}
      </PropControlPair>
    </div>
  </section>
{/if}

<style>
  .start-placement-controls {
    display: grid;
    gap: 10px;
    width: 100%;
    max-width: clamp(44rem, 72cqw, 68rem);
    margin-inline: auto;
  }

  .start-placement-controls.compact {
    gap: 6px;
  }

  .impact-message {
    margin: 0;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.68));
    font-size: clamp(var(--font-size-min, 14px), 1cqw, 1.125rem);
    line-height: 1.35;
  }

  .screen-reader-status {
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

  .prop-controls {
    display: grid;
    gap: 12px;
    width: 100%;
  }

  .compact .prop-controls {
    gap: 8px;
  }

  /* A short landscape phone cannot show two full cards and leave room for the
     placement board. One prop stays mounted at a time, while its two fields
     share a row and the hand picker keeps the other prop one tap away. */
  .start-placement-controls.focused .prop-controls {
    --prop-cycle-compact-columns: var(--min-touch-target, 44px)
      minmax(52px, 1fr) var(--min-touch-target, 44px);
    --prop-cycle-compact-gap: 4px;
    --prop-cycle-value-gap: 4px;
    --prop-cycle-value-padding: 4px;

    /* Four orientation targets need 44px each, plus the shared control's
       padding and gaps, even beside Location in a short landscape panel. */
    grid-template-columns: minmax(0, 1fr) minmax(190px, 1fr);
    gap: 6px;
  }

  .start-placement-controls.focused .control-field {
    width: 100%;
    min-width: 0;
  }

  /* At this height the sentence costs a quarter of the usable preview. Its
     meaning remains in the hand picker's accessible name, while the regular
     layouts keep the visible reminder. */
  .start-placement-controls.focused .impact-message {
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

  /* Phone: the board is the hero, so the controls tighten to 36px. Tall
     editor: the 42px hand picker, then one card (3px padding) holding
     Location (36 + value + 36) beside Orientation (a 42px track), each under
     a 12px label. The sentence goes to screen readers as in focused mode. */
  .start-placement-controls.phone {
    --compact-hand-card-padding: 3px;
    gap: 4px;
  }

  .start-placement-controls.phone .prop-controls {
    --prop-cycle-button-size: var(--alt-touch-target, 36px);
    --prop-cycle-compact-columns: var(--alt-touch-target, 36px)
      minmax(52px, 64px) var(--alt-touch-target, 36px);
    --prop-cycle-compact-gap: 4px;
    --prop-cycle-value-gap: 4px;
    --prop-cycle-value-padding: 4px;

    grid-template-columns: auto minmax(0, 1fr);
    gap: 4px 6px;
  }

  .start-placement-controls.phone .control-field {
    width: 100%;
    min-width: 0;
    gap: 2px;
  }

  .start-placement-controls.phone .field-label {
    font-size: var(--font-size-compact, 12px);
    line-height: 1.15;
  }

  .start-placement-controls.phone .impact-message {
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

  /* The slots only exist for the stack arrangement; elsewhere they are not
     boxes, so the section's grid lays out the picker and the pair as before. */
  .hand-picker-slot,
  .pair-slot {
    display: contents;
  }

  /* Hands stay physical in every language (Austen, 12-05): in Arabic the page
     mirrors, but the Left / Right hand picker keeps the left hand on the left and the right hand on
     the right, as on the body and in the pictograph. The words inside still
     read right to left. */
  .hand-picker-slot:dir(rtl) :global(.ui-segments) {
    direction: ltr;
  }

  .hand-picker-slot:dir(rtl) :global(.ui-segments > button) {
    direction: rtl;
  }

  /* Side: the controls stand in the column beside the board, so Location and
     Orientation stack. Stack: they share the full width when two fit. */
  .start-placement-controls.phone.side .prop-controls,
  .start-placement-controls.phone.stack:not(.two-up) .prop-controls {
    grid-template-columns: minmax(0, 1fr);
  }

  /* Stack: this section stops being a box, so the picker and the card take
     the step editor's "pick" and "ctrl" cells (StepEditorPanel .form-stack). */
  .start-placement-controls.stack {
    display: contents;
  }

  .start-placement-controls.stack .hand-picker-slot {
    display: block;
    grid-area: pick;
    align-self: center;
  }

  .start-placement-controls.stack .pair-slot {
    display: block;
    grid-area: ctrl;
    min-width: 0;
  }

  .control-field {
    display: grid;
    gap: 6px;
    width: min(100%, clamp(18rem, 28cqw, 24rem));
    margin-inline: auto;
  }

  .field-label {
    color: var(--theme-text, #fff);
    font-size: clamp(var(--font-size-min, 14px), 1cqw, 1.125rem);
    font-weight: 650;
    line-height: 1.25;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 32px 16px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.4));
    text-align: center;
  }

  .empty-state i {
    font-size: 2rem;
    opacity: 0.5;
  }

  .empty-state p {
    margin: 0;
    font-size: var(--font-size-min, 14px);
  }
</style>
