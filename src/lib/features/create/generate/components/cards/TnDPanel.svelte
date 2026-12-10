<!--
  TnDPanel: the grown TnD card. Two sections, Hands and Props, each group Free
  with the shared 3x2 TnDModeGrid. Turn matching is a panel-wide rule because
  prop timing constrains both hands, so it sits in a shared footer instead of
  looking like a seventh prop choice. Presentation only: every change goes
  straight back through a handler and the stage re-renders from the config.

  Hand modes the current LOOP cannot keep arrive in `blockedHandModes` and
  show disabled with the reason; the LOOP overlay does the mirror image for
  its own buttons, so the two cards never let the config hold a pair the
  engine cannot satisfy.

  Match turns is forced on while a prop timing is set: the prop constraint
  needs equal turns on every beat, so the switch would be a lie.

  Each half of the TnD card opens its own side: `section` "hands" or "props"
  shows only that section, titled for it, with Match turns beneath either
  (it is a hand rule that prop timing forces). Without `section` both show.

  A one-sided panel holds a single choice, so picking a mode or Free closes
  it. Match turns is a separate switch and leaves it open.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import GenerationSettingsOverlay from "./GenerationSettingsOverlay.svelte";
  import FilterChipBase from "#lib/shared/browse/components/filter-chips/FilterChipBase.svelte";
  import TnDModeGrid from "#lib/features/choreo-card/components/TnDModeGrid.svelte";
  import RelationshipChoiceChip from "@tka/shape-engine/components/RelationshipChoiceChip.svelte";
  import { type TnDSelection } from "#lib/shared/create/domain/hand-relationship.js";
  import { describeCreateTnDSelection } from "./tnd-presentation";
  import type { VtgMode } from "@tka/shape-domain";
  import type { StartFeasibilityResult } from "#lib/shared/create/domain/start-feasibility.js";

  let {
    handRelationship,
    propRelationship,
    matchHandTurns,
    level,
    blockedHandModes = {},
    startFeasibility = null,
    section = null,
    titleId,
    onHandRelationshipChange,
    onPropRelationshipChange,
    onMatchHandTurnsChange,
    onClose,
  }: {
    handRelationship: TnDSelection;
    propRelationship: TnDSelection;
    matchHandTurns: boolean;
    level: number;
    /** Hand modes the current LOOP rules out, each with its reason. */
    blockedHandModes?: Partial<Record<VtgMode, string>>;
    startFeasibility?: StartFeasibilityResult | null;
    /** The one side the card's tapped half opens; null shows both. */
    section?: "hands" | "props" | null;
    /** The heading's id, so the host stage's aria-labelledby points here. */
    titleId?: string;
    onHandRelationshipChange: (value: TnDSelection) => void;
    onPropRelationshipChange: (value: TnDSelection) => void;
    onMatchHandTurnsChange: (value: boolean) => void;
    onClose: () => void;
  } = $props();

  function pickHand(value: TnDSelection) {
    onHandRelationshipChange(value);
    if (section) onClose();
  }

  function pickProp(value: TnDSelection) {
    onPropRelationshipChange(value);
    if (section) onClose();
  }

  const showHands = $derived(section !== "props");
  const showProps = $derived(section !== "hands");
  const title = $derived(
    section === "hands"
      ? t("create_deep_hand_tnd")
      : section === "props"
        ? t("create_deep_prop_tnd")
        : t("create_ui_timing_and_direction")
  );

  const blockedModes = $derived(Object.keys(blockedHandModes) as VtgMode[]);
  const timingSet = $derived(propRelationship !== "free");
  const turnsAvailable = $derived(level >= 2);
  const turnsLabel = $derived(
    timingSet
      ? t("create_deep_match_turns_required")
      : t("create_deep_match_turns")
  );
  const turnsAriaLabel = $derived(
    timingSet
      ? t("create_deep_match_turns_required_aria")
      : t("create_deep_match_turns")
  );
  const turnsHint = $derived(
    !turnsAvailable
      ? t("create_deep_match_turns_level_hint")
      : timingSet
        ? t("create_deep_match_turns_forced_hint")
        : t("create_deep_match_turns_hint")
  );
</script>

<GenerationSettingsOverlay
  {title}
  {titleId}
  closeLabel={t("create_deep_close_tnd")}
  entrance="none"
  {onClose}
>
  <div class="tnd-host">
    <div class="tnd-panel" class:single={section !== null}>
      {#if showHands}
        <section class="tnd-section" aria-labelledby="tnd-hands-heading">
          <div class="section-head">
            <h4 class="section-title" id="tnd-hands-heading">
              {t("create_ui_hands")}
            </h4>
            <span class="section-value"
              >{describeCreateTnDSelection(handRelationship)}</span
            >
          </div>
          <div class="choice-stack">
            <RelationshipChoiceChip
              compact
              accent="var(--theme-accent, #38bdf8)"
              timing={t("create_deep_free")}
              direction={t("create_deep_no_constraints")}
              active={handRelationship === "free"}
              ariaLabel={t("create_deep_free_hands")}
              onpick={() => pickHand("free")}
            />
            <TnDModeGrid
              fullLabels
              selected={handRelationship === "free" ? null : handRelationship}
              disabledModes={blockedModes}
              reasons={blockedHandModes}
              ariaLabel={t("create_deep_hand_tnd")}
              onpick={pickHand}
            />
          </div>
        </section>
      {/if}

      {#if showProps}
        <section class="tnd-section" aria-labelledby="tnd-props-heading">
          <div class="section-head">
            <h4 class="section-title" id="tnd-props-heading">
              {t("create_ui_props")}
            </h4>
            <span class="section-value"
              >{describeCreateTnDSelection(propRelationship)}</span
            >
          </div>
          <div class="choice-stack">
            <RelationshipChoiceChip
              compact
              accent="var(--theme-accent, #38bdf8)"
              timing={t("create_deep_free")}
              direction={t("create_deep_no_constraints")}
              active={propRelationship === "free"}
              ariaLabel={t("create_deep_free_props")}
              onpick={() => pickProp("free")}
            />
            <TnDModeGrid
              fullLabels
              selected={propRelationship === "free" ? null : propRelationship}
              ariaLabel={t("create_deep_prop_tnd")}
              onpick={pickProp}
            />
          </div>
        </section>
      {/if}

      {#if startFeasibility?.feasible === false}
        <div class="feasibility-warning" role="status">
          <strong>{t("create_ui_no_valid_starting_move")}</strong>
          <span>{t("create_deep_no_valid_start_hint")}</span>
        </div>
      {/if}

      <div class="turns-row" aria-labelledby="turn-matching-title">
        <div class="turns-copy">
          <h4 class="turns-title" id="turn-matching-title">
            {t("create_ui_turn_matching")}
          </h4>
          <p class="turns-hint">{turnsHint}</p>
        </div>
        <FilterChipBase
          label={turnsLabel}
          icon={timingSet ? "fas fa-lock" : undefined}
          mode="toggle"
          emphasis="soft"
          size="sm"
          labelScale="readable"
          active={matchHandTurns || timingSet}
          disabled={!turnsAvailable || timingSet}
          ariaLabel={turnsAriaLabel}
          onclick={() => onMatchHandTurnsChange(!matchHandTurns)}
        />
      </div>
    </div>
  </div>
</GenerationSettingsOverlay>

<style>
  /* The overlay chrome is absolute inset 0 in the stage; this host scrolls
     inside it and is the container the two-column split reads. */
  .tnd-host {
    container-type: size;
    container-name: tnd-panel;
    height: 100%;
    min-height: 0;
    overflow: auto;
  }

  .tnd-panel {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(12px, 3cqi, 24px);
    min-height: 100%;
    padding: clamp(8px, 2cqi, 16px);
  }

  @container tnd-panel (max-width: 359px) {
    .tnd-panel {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* One side only: a single column across the whole panel. */
  .tnd-panel.single {
    grid-template-columns: minmax(0, 1fr);
  }

  .tnd-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .choice-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
  }

  .choice-stack > :global(.relationship-choice) {
    min-height: 4.5rem;
    --choice-copy-size: var(--font-size-base, 1rem);
  }

  .choice-stack > :global(.relationship-choice .choice-dot) {
    width: 0.9rem;
    height: 0.9rem;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .section-title {
    margin: 0;
    font-size: var(--font-size-min, 0.875rem);
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--theme-text, #fff);
  }

  .section-value {
    font-size: var(--font-size-min, 0.875rem);
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
  }

  .turns-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "copy control";
    align-items: center;
    gap: 12px;
    margin-top: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
  }

  .feasibility-warning {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    grid-column: 1 / -1;
    align-items: baseline;
    padding: 10px 12px;
    border: 1px solid var(--semantic-warning, #f59e0b);
    border-radius: 12px;
    background: color-mix(
      in srgb,
      var(--semantic-warning, #f59e0b) 12%,
      transparent
    );
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 0.875rem);
    line-height: 1.35;
  }

  .feasibility-warning strong {
    color: var(--semantic-warning, #f59e0b);
  }

  .turns-row :global(.filter-chip) {
    grid-area: control;
    justify-self: end;
  }

  .turns-copy {
    grid-area: copy;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .turns-title {
    margin: 0;
    font-size: var(--font-size-min, 0.875rem);
    font-weight: 700;
    color: var(--theme-text, #fff);
  }

  .turns-hint {
    margin: 0;
    font-size: var(--font-size-min, 0.875rem);
    line-height: 1.35;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
  }

  @container tnd-panel (max-width: 359px) {
    .turns-row {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        "control"
        "copy";
    }

    .turns-row :global(.filter-chip) {
      justify-self: start;
    }
  }

  /* A middle-width stage is often height-constrained even in a tall browser
     window. Keep Hands and Props alongside each other here; stacking both
     complete grids makes the bottom choices disappear behind a scrollbar. */
  @container tnd-panel (min-width: 360px) and (max-width: 560px) {
    .tnd-panel {
      align-content: center;
      gap: clamp(10px, 2cqi, 16px);
      padding: 8px;
    }

    .tnd-section,
    .choice-stack {
      gap: 6px;
    }

    .choice-stack > :global(.relationship-choice) {
      min-height: 3.75rem;
    }

    .choice-stack :global(.mode-grid) {
      gap: 6px;
    }

    .choice-stack :global(.mode-grid .relationship-choice) {
      flex-direction: column;
      gap: 2px;
      min-height: 68px;
      padding: 2px 4px;
      text-align: center;
    }

    .choice-stack :global(.mode-grid .choice-icon) {
      width: 1.75rem;
      height: 1.75rem;
    }

    .choice-stack :global(.mode-grid .choice-copy) {
      width: 100%;
    }

    .choice-stack :global(.mode-grid .choice-copy strong) {
      font-size: var(--font-size-min, 0.875rem);
    }

    .turns-row {
      margin-top: 0;
      padding-top: 8px;
    }
  }

  /* Roomy expanded stages should feel like a control surface, not a compact
     popover stranded at the top. Once there is enough height to preserve the
     labels and the Match turns explanation, the six choices share the
     remaining room. Short stages keep the content-sized layout and scroll. */
  @container tnd-panel (min-width: 561px) and (min-height: 22rem) {
    .tnd-panel {
      grid-template-rows: minmax(0, 1fr) auto;
      column-gap: clamp(20px, 4cqi, 48px);
      padding: clamp(12px, 2cqi, 24px);
    }

    .tnd-section {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      gap: clamp(12px, 1.5cqh, 24px);
    }

    .choice-stack {
      display: grid;
      grid-template-rows: 4.5rem minmax(0, 1fr);
      gap: clamp(10px, 1.25cqh, 18px);
    }

    .choice-stack :global(.mode-grid) {
      width: 100%;
      height: 100%;
      align-self: start;
    }

    .turns-row {
      margin-top: 0;
      padding-top: clamp(12px, 1.5cqh, 20px);
    }
  }
  /* One side only: the section fills the panel top to bottom at every size,
     the six modes sharing the height left under Free, so no band of empty
     space sits above or below. Icons and words grow with the panel's height
     to fill the taller tiles. Placed last so it wins over the size tiers. */
  .tnd-panel.single {
    grid-template-rows: minmax(0, 1fr);
    grid-auto-rows: auto;
    align-content: stretch;
  }

  .tnd-panel.single .tnd-section,
  .tnd-panel.single .choice-stack {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }

  .tnd-panel.single .choice-stack :global(.mode-grid) {
    height: 100%;
    min-height: 13rem;
  }

  .tnd-panel.single .choice-stack :global(.mode-grid .choice-icon) {
    width: clamp(1.75rem, 7cqh, 4rem);
    height: clamp(1.75rem, 7cqh, 4rem);
  }

  .tnd-panel.single .choice-stack :global(.mode-grid .choice-copy strong) {
    font-size: clamp(
      var(--font-size-min, 0.875rem),
      2.4cqh,
      var(--font-size-lg, 1.25rem)
    );
  }

  /* One side on a short, wide panel (a phone on its side, the floating panel
     on a laptop or tablet): Free above six
     modes did not fit the height and scrolled, so the modes move beside Free
     and Match turns runs along the foot. */
  @container tnd-panel (min-width: 561px) and (max-height: 26rem) {
    .tnd-panel.single .tnd-section {
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      grid-template-rows: auto minmax(0, 1fr);
      column-gap: clamp(16px, 3cqi, 32px);
    }

    .tnd-panel.single .choice-stack {
      display: contents;
    }

    .tnd-panel.single .section-head {
      grid-column: 1;
      grid-row: 1;
    }

    .tnd-panel.single .choice-stack > :global(.relationship-choice) {
      grid-column: 1;
      grid-row: 2;
      align-self: start;
    }

    .tnd-panel.single .choice-stack :global(.mode-grid) {
      grid-column: 2;
      grid-row: 1 / -1;
      min-height: 0;
    }

    .tnd-panel.single .turns-row {
      margin-top: 0;
      padding-top: 8px;
    }
  }
</style>
