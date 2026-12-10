<!--
  FuseTransformPicker — the symmetry rule editor.

  Two decisions, in order: which path you edit, and how the two hands relate
  in time and direction. The relationship is one of six timing-and-direction
  modes; the rotation and reflection that produce it are resolved by
  fuse-tnd-rule.ts and are never a control here (the composer's result strip
  names them in small type). Quarter modes add one more choice, which
  way round the circle the other hand sits. Invert and Rewind stay as
  independent operations: Invert never touches timing or direction, and
  Rewind keeps them only for symmetric paths, which the composer checks and
  reports under the Rewind switch.

  Both values are owned + persisted by fuse-state as a FuseRule; the composer
  passes drafts.
-->
<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import LOOPIconStrip from "#lib/shared/components/LOOPIconStrip.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import FuseTnDModePicker from "./FuseTnDModePicker.svelte";
  import { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
  import { getFuseContext } from "../context/fuse-context";
  import { fuseComponentColor } from "../domain/fuse-transform-presentation";
  import type { FuseRule } from "../domain/fuse-rule";
  import {
    classifyFuseRule,
    DEFAULT_TND_SELECTION,
    isQuarterMode,
    resolveFuseRule,
    type FuseQuarterOffset,
    type FuseTnDMode,
    type FuseTnDSelection,
  } from "../domain/fuse-tnd-rule";
  import type { FuseSide } from "../state/fuse-shuffle-pool.svelte";

  let {
    driver,
    rule,
    rewindNote = null,
    onDriverChange,
    onRuleChange,
  }: {
    driver?: FuseSide;
    rule?: FuseRule;
    /** What Rewind did to timing and direction on this path, once it is on. */
    rewindNote?: { text: string; breaks: boolean } | null;
    onDriverChange?: (side: FuseSide) => void;
    onRuleChange?: (rule: FuseRule) => void;
  } = $props();

  const { state: fuseState } = getFuseContext();

  // The phone form of the editor: the drawer is a screen of its own there and
  // every row has to fit without a scroll, so the controls take the phone's
  // 36px size and step 1 sits on one row. The drawer is portalled out of the
  // fuse container, so the viewport decides, at the same 480px the composer
  // uses for its phone layout.
  const phoneQuery = new MediaQuery("(max-width: 480px)");
  // A phone on its side under 400px tall takes the same 36px form in its two
  // columns, so the rule editor fits there without a scroll too.
  const sidewaysQuery = new MediaQuery(
    "(max-height: 400px) and (min-width: 600px)"
  );
  const phoneForm = $derived(phoneQuery.current || sidewaysQuery.current);
  const selectedDriver = $derived(driver ?? fuseState.driverSide);
  const selectedRule = $derived(rule ?? fuseState.rule);

  // The rule is the source of truth; the selection is a view of it. A rule
  // the picker cannot express (odd rotation) reads as the default so the
  // panel never renders with nothing chosen.
  const selection = $derived<FuseTnDSelection>(
    classifyFuseRule(selectedRule) ?? DEFAULT_TND_SELECTION
  );

  const disabled = $derived(
    fuseState.isLoadingLength ||
      fuseState.pendingSide !== null ||
      fuseState.isFusing
  );

  const driverOptions = $derived(
    (
      [
        { value: "left", label: t("fuse_side_left"), tone: "blue" },
        { value: "right", label: t("fuse_side_right"), tone: "red" },
      ] as {
        value: FuseSide;
        label: string;
        tone: "blue" | "red";
      }[]
    ).map((option) => ({ ...option, disabled }))
  );

  const offsetOptions = $derived(
    (
      [
        { value: "cw", label: t("fuse_picker_offset_cw") },
        { value: "ccw", label: t("fuse_picker_offset_ccw") },
      ] as { value: FuseQuarterOffset; label: string }[]
    ).map((option) => ({ ...option, disabled }))
  );

  type Operation = {
    id: string;
    label: string;
    detail: string;
    color: string;
    glyph: Set<LOOPComponent>;
    active: boolean;
    toggle: () => void;
  };

  // Left and Right are named whole in each sentence, so a language can order
  // and inflect them as it needs; the two variants are two keys.
  const leftLeads = $derived(selectedDriver === "left");

  const operations = $derived<Operation[]>([
    {
      id: "invert",
      label: t("fuse_rule_invert"),
      detail: t("fuse_picker_invert_detail"),
      color: fuseComponentColor(LOOPComponent.INVERTED),
      glyph: new Set([LOOPComponent.INVERTED]),
      active: selection.invert,
      toggle: () =>
        commitSelection({ ...selection, invert: !selection.invert }),
    },
    {
      id: "rewind",
      label: t("fuse_rule_rewind"),
      detail: t(leftLeads ? "fuse_picker_rewind_detail_left_leads" : "fuse_picker_rewind_detail_right_leads"),
      color: fuseComponentColor(LOOPComponent.REWOUND),
      glyph: new Set([LOOPComponent.REWOUND]),
      active: selection.rewind,
      toggle: () =>
        commitSelection({ ...selection, rewind: !selection.rewind }),
    },
  ]);

  const showOffset = $derived(isQuarterMode(selection.mode));

  function handleDriver(value: FuseSide): void {
    if (onDriverChange) onDriverChange(value);
    else fuseState.setDriver(value);
  }

  function commit(next: FuseRule): void {
    if (onRuleChange) onRuleChange(next);
    else fuseState.setRule(next);
  }

  function commitSelection(next: FuseTnDSelection): void {
    commit(resolveFuseRule(next));
  }

  function chooseMode(
    mode: FuseTnDMode,
    quarterOffset: FuseQuarterOffset = selection.quarterOffset
  ): void {
    commitSelection({ ...selection, mode, quarterOffset });
  }

  function chooseOffset(quarterOffset: FuseQuarterOffset): void {
    commitSelection({ ...selection, quarterOffset });
  }
</script>

<div class="transform-picker" class:phone-form={phoneForm}>
  <!-- Switching never changes what is on screen: the path that takes the lead
       keeps the one it is showing, and the rule is turned round to match. What
       changes is which of the two a later edit starts from, so the help says
       that, and says that switching is safe. -->
  <div class="field" role="group" aria-label={t("fuse_picker_which_leads")}>
    <div class="field-heading">
      <span class="step-number">1</span>
      <div>
        <span class="field-label">{t("fuse_picker_which_leads")}</span>
        <span class="field-help">
          {t(
            leftLeads
              ? "fuse_picker_driver_help_left_leads"
              : "fuse_picker_driver_help_right_leads"
          )}
        </span>
      </div>
    </div>
    <div class="field-control driver-control">
      <SegmentedControl
        options={driverOptions}
        value={selectedDriver}
        onchange={handleDriver}
        color="accent"
        size="md"
      />
    </div>
  </div>

  <div class="rule-field">
    <div class="field-heading">
      <span class="step-number">2</span>
      <div>
        <span class="field-label"
          >{t(
            leftLeads
              ? "fuse_picker_relates_left_leads"
              : "fuse_picker_relates_right_leads"
          )}</span
        >
        <span class="field-help">
          {t(
            leftLeads
              ? "fuse_picker_preview_new_left_leads"
              : "fuse_picker_preview_new_right_leads"
          )}
        </span>
      </div>
    </div>

    <div class="axis mode-axis">
      <span class="axis-label" id="fuse-mode-label"
        >{t("fuse_picker_timing_and_direction")}</span
      >
      <FuseTnDModePicker
        selected={selection.mode}
        {disabled}
        size={phoneForm ? "sm" : "md"}
        onpick={chooseMode}
      />
    </div>

    {#if showOffset}
      <div class="axis offset-axis" transition:growFade={{ axis: "y" }}>
        <span class="axis-label" id="fuse-offset-label"
          >{t(
            leftLeads
              ? "fuse_picker_rotate_path_left_leads"
              : "fuse_picker_rotate_path_right_leads"
          )}</span
        >
        <SegmentedControl
          options={offsetOptions}
          value={selection.quarterOffset}
          onchange={chooseOffset}
          color="accent"
          size="md"
          ariaLabelledby="fuse-offset-label"
        >
          {#snippet optionContent(offset: FuseQuarterOffset)}
            <span class="offset-option">
              <span class="offset-arrow" aria-hidden="true"
                >{offset === "cw" ? "↻" : "↺"}</span
              >
              <span
                >{offset === "cw"
                  ? t("fuse_picker_offset_cw")
                  : t("fuse_picker_offset_ccw")}</span
              >
            </span>
          {/snippet}
        </SegmentedControl>
      </div>
    {/if}

    <!-- Each modifier is independent of the timing and direction selection. -->
    <div class="axis operations-axis">
      <span class="axis-label" id="fuse-operations-label"
        >{t("fuse_picker_options")}</span
      >
      <div
        class="operation-list"
        role="group"
        aria-labelledby="fuse-operations-label"
      >
        {#each operations as operation (operation.id)}
          <button
            type="button"
            role="switch"
            class="operation-toggle"
            class:active={operation.active}
            style:--op-color={operation.color}
            aria-checked={operation.active}
            aria-describedby="fuse-op-{operation.id}-detail"
            title={operation.detail}
            {disabled}
            onclick={operation.toggle}
          >
            <span class="op-glyph" aria-hidden="true">
              <LOOPIconStrip
                activeComponents={operation.glyph}
                size={18}
                showFreeformWhenEmpty={false}
              />
            </span>
            <span class="op-copy">
              <strong>{operation.label}</strong>
              <span class="op-detail" id="fuse-op-{operation.id}-detail">
                {operation.detail}
              </span>
            </span>
            <span class="op-switch" aria-hidden="true"></span>
          </button>
        {/each}
      </div>
    </div>
    <!-- The consequence, measured on the live preview: Rewind pairs each
           beat with one from the other end, so whether timing and direction
           survive depends on the leading path, and the switch alone cannot
           say. -->
    {#if rewindNote}
      <p class="operation-note" class:breaks={rewindNote.breaks} role="status">
        {rewindNote.text}
      </p>
    {/if}
  </div>
</div>

<style>
  /* The picker takes whatever height the editor has to spare, and hands it to
     the rule card below, so a tall pane fills with taller chips instead of a
     band of nothing between the last row and the pinned footer. `1 0 auto`:
     grow, never shrink, so a pane shorter than the form still scrolls it. */
  .transform-picker {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: var(--settings-spacing-md, 14px);
    width: 100%;
    min-width: 0;
  }

  .field,
  .rule-field {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding: clamp(12px, 0.45cqw, 17px);
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: var(--settings-radius-md, 14px);
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.045));
  }

  /* The rule card grows to the pinned footer, and the spare height goes into
     the chip rows themselves rather than between them: the four rows of chips
     (three modes, one of operations) share it evenly, so every chip gets
     taller by the same amount and the rows stay one block. Stretching the card
     without stretching the rows is what used to leave a gap between the mode
     grid and the chips. */
  .rule-field {
    flex: 1 0 auto;
    container-type: inline-size;
  }

  .axis {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  /* The mode grid takes all of the card's spare height; the operations keep
     their natural height under it. */
  .mode-axis {
    flex: 1 0 auto;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .axis-label {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-compact, 12px);
    font-weight: 750;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .operation-list {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  /* Quieter than a mode choice at rest and when on: a tinted ring and a lit
     switch, no glow and no check. The mode is the decision; these adjust it. */
  .operation-toggle {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: var(--min-touch-target, 44px);
    padding: 7px 12px;
    border: 1px solid color-mix(in srgb, var(--op-color) 20%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--op-color) 4%, transparent);
    color: var(--theme-text, #fff);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .operation-toggle:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--op-color) 50%, transparent);
    background: color-mix(in srgb, var(--op-color) 10%, transparent);
  }

  .operation-toggle.active {
    border-color: color-mix(in srgb, var(--op-color) 75%, transparent);
    background: color-mix(in srgb, var(--op-color) 16%, transparent);
  }

  .operation-toggle:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .operation-toggle:focus-visible {
    outline: 2px solid var(--op-color);
    outline-offset: 2px;
  }

  .op-glyph {
    display: grid;
    place-items: center;
    opacity: 0.7;
  }

  .operation-toggle.active .op-glyph {
    opacity: 1;
  }

  .op-copy {
    display: grid;
    gap: 1px;
    min-width: 0;
  }

  .op-copy strong {
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
  }

  .op-detail {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-compact, 12px);
    line-height: 1.3;
  }

  .op-switch {
    position: relative;
    width: 34px;
    height: 20px;
    flex: 0 0 auto;
    border-radius: 999px;
    background: color-mix(in srgb, var(--theme-text, #fff) 16%, transparent);
    transition: background var(--duration-fast) var(--ease-standard);
  }

  .op-switch::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--theme-text, #fff) 70%, transparent);
    transition:
      transform var(--duration-fast) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard);
  }

  .operation-toggle.active .op-switch {
    background: var(--op-color);
  }

  .operation-toggle.active .op-switch::after {
    background: #fff;
    transform: translateX(14px);
  }

  .operation-note {
    margin: 2px 2px 0;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
    font-size: var(--font-size-compact, 12px);
    line-height: 1.35;
  }

  .operation-note.breaks {
    color: color-mix(
      in srgb,
      var(--semantic-warning, #f97316) 55%,
      var(--theme-text, #fff)
    );
  }

  @media (prefers-reduced-motion: reduce) {
    .operation-toggle,
    .op-switch,
    .op-switch::after {
      transition: none;
    }
  }

  .field-heading {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .field-heading > div {
    display: grid;
    gap: 1px;
    min-width: 0;
  }

  .step-number {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 28px;
    height: 28px;
    border: 1px solid
      color-mix(in srgb, var(--theme-accent, #8b6cff) 55%, transparent);
    border-radius: 50%;
    color: var(--theme-text, #fff);
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b6cff) 18%,
      transparent
    );
    font-size: var(--font-size-compact, 12px);
    font-weight: 800;
  }

  .field-label {
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 750;
  }

  .field-help {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-compact, 12px);
    line-height: 1.3;
  }

  .field-control {
    display: flex;
    min-width: 0;
  }

  /* Left and Right are the performer's hands, not reading order: Left stays
     on the left in a right-to-left language too, as on the body and in the
     pictograph. Each button's own word keeps the page's direction. */
  .driver-control {
    width: 100%;
    direction: ltr;
  }

  :global(:root[dir="rtl"]) .driver-control :global(button) {
    direction: rtl;
  }

  .field-control :global(.segmented-control) {
    width: 100%;
  }

  .offset-option {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .offset-arrow {
    font-size: 1.75rem;
    line-height: 1;
  }
  .offset-axis > .axis-label {
    font-size: var(--font-size-min, 14px);
    letter-spacing: normal;
    text-transform: none;
  }
  .offset-axis :global(.segment) {
    min-height: 48px;
  }
  /* Same trade as the composer's short-viewport tiers: the step cards keep their
     numbers and their frames and give up padding first, then the helper line.
     The drawer is portalled out of the `fuse` container, so these are media
     queries. */
  @media (max-height: 1250px) {
    .field,
    .rule-field {
      gap: 8px;
      padding: 8px 10px;
    }
  }

  /* Short panes drop the operation descriptions with the step help and put
     the two switches on one row where both names fit on it, as the phone form
     does; else one to a row. Two fixed halves ran Russian "Инвертировать"
     under its own switch in a laptop's rule column. The description stays the
     switch's accessible description and its tooltip. Rewind's all-clear goes
     too; the warning when it breaks timing and direction stays. */
  @media (max-height: 950px) {
    .field-help,
    .op-detail,
    .operation-note:not(.breaks) {
      display: none;
    }

    .operation-list {
      display: flex;
      flex-wrap: wrap;
    }

    /* Each switch starts at its whole name's width, so a row takes both only
       when both fit, and never runs wider than the column. */
    .operation-toggle {
      flex: 1 1 auto;
      width: max-content;
      max-width: 100%;
    }
  }

  /* The phone form, which has to fit a 360 x 591 window without a scroll:
     step 1 is one 44px row (its heading, on two lines if it has to be, beside
     a 36px Left / Right switch as wide as its two names),
     the six modes are 36px chips (TnDModeGrid size sm), the Quarter rotation
     and the two options are 36px, and the gaps between groups tighten. The
     card stops growing into spare height, so the chips stay 36px and the
     spare height sits above Cancel instead. */
  .phone-form {
    flex: none;
    gap: 8px;
  }

  .phone-form .field,
  .phone-form .rule-field {
    flex: none;
    gap: 6px;
    padding: 6px 10px;
  }

  .phone-form .field {
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  .phone-form .field > .field-heading {
    flex: 1 1 0;
    gap: 8px;
  }

  .phone-form .step-number {
    width: 24px;
    height: 24px;
  }

  .phone-form .field .field-label {
    line-height: 1.2;
    text-wrap: balance;
  }

  /* Never narrower than its two names side by side: the question beside it
     wraps instead, so neither runs out of its box. */
  .phone-form .driver-control {
    flex: 0 0 auto;
    width: max-content;
  }

  .phone-form .driver-control :global(.segment) {
    padding-inline: 7px;
  }

  .phone-form .driver-control :global(.segment),
  .phone-form .offset-axis :global(.segment) {
    min-height: var(--alt-touch-target, 36px);
    padding-block: 0;
  }

  /* A two-line direction stays inside the 36px the one-line one takes. */
  .phone-form .offset-option {
    gap: 6px;
    line-height: 1.2;
  }

  .phone-form .offset-arrow {
    font-size: var(--font-size-xl, 1.25rem);
  }

  .phone-form .axis {
    gap: 4px;
  }

  .phone-form .mode-axis {
    flex: none;
    grid-template-rows: auto auto;
  }

  .phone-form .axis-label {
    line-height: 1.25;
  }

  /* Two to a row where both names fit on one line, else one to a row. */
  .phone-form .operation-list {
    display: flex;
    flex-wrap: wrap;
  }

  .phone-form .operation-toggle {
    flex: 1 1 40%;
    gap: 8px;
    min-width: max-content;
    min-height: var(--alt-touch-target, 36px);
    padding: 0 10px;
    white-space: nowrap;
  }

  .phone-form .operation-note {
    margin: 0 2px;
  }

  @media (max-height: 620px) {
    .phone-form {
      gap: 6px;
    }
  }

  /* A phone held sideways: the sheet fills the screen (FuseSettingsDrawer), so
     the editor is two columns instead of a tall one. The lead and the options
     stand on the left, the six rule tiles on the right, and nothing has to
     scroll. The rule card's own heading goes: the tiles' label and the lead's
     question already say what they are for. */
  @media (max-height: 480px) and (min-width: 600px) {
    .transform-picker {
      display: grid;
      flex: none;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
      grid-template-rows: auto auto 1fr;
      grid-template-areas:
        "lead tiles"
        "options tiles"
        "offset tiles";
      align-content: start;
      gap: 0 10px;
    }

    /* Quarter adds the turn row. Under the lead and the options it ran past
       the sheet's floor (German at 915 x 412 scrolled 115px and cut the row in
       half), so while it shows it takes a third column of its own and the
       sheet keeps the height it had. */
    .transform-picker:has(.offset-axis) {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 0.9fr);
      grid-template-rows: auto auto 1fr;
      grid-template-areas:
        "lead tiles offset"
        "options tiles offset"
        "options note offset";
    }

    .transform-picker:has(.offset-axis) .operation-note {
      grid-area: note;
      margin: 0 2px;
    }

    /* The column is narrow, so its two turns stand one above the other and
       each keeps its words on the button. */
    .transform-picker:has(.offset-axis)
      .offset-axis
      :global(.ui-segments) {
      flex-direction: column;
    }

    .transform-picker .rule-field {
      display: contents;
    }

    .transform-picker .rule-field > .field-heading {
      display: none;
    }

    .transform-picker > .field {
      grid-area: lead;
      margin-bottom: 8px;
    }

    .transform-picker .mode-axis,
    .transform-picker .offset-axis,
    .transform-picker .operations-axis {
      padding: 8px 10px;
      border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
      border-radius: var(--settings-radius-md, 14px);
      background: var(--theme-card-bg, rgba(255, 255, 255, 0.045));
    }

    .transform-picker .mode-axis {
      grid-area: tiles;
      grid-template-rows: auto auto;
      align-self: start;
      margin-bottom: 8px;
    }

    .transform-picker .offset-axis {
      grid-area: offset;
      align-self: start;
      margin-bottom: 8px;
    }

    .transform-picker .operations-axis {
      grid-area: options;
      align-self: start;
      margin-bottom: 8px;
    }

    /* The left column is too narrow for two switches side by side: in Russian
       "Инвертировать" ran under its own switch at 915 x 412. One to a row
       keeps every name whole; the column has the height for it. */
    .transform-picker .operation-list {
      grid-template-columns: minmax(0, 1fr);
    }

    .transform-picker .operation-note {
      grid-column: 1 / -1;
      margin: 6px 2px 0;
    }
  }

  @media (max-height: 400px) and (min-width: 600px) {
    .transform-picker > .field,
    .transform-picker .mode-axis,
    .transform-picker .offset-axis,
    .transform-picker .operations-axis {
      margin-bottom: 6px;
    }
  }

  @media (min-width: 2600px) and (min-height: 1400px) {
    .field,
    .rule-field {
      padding: 20px;
    }

    .step-number {
      width: 36px;
      height: 36px;
    }
  }
</style>
