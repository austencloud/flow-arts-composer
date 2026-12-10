<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { tick } from "svelte";
  import { effectUiLabel } from "./effect-ui-label";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type {
    EffectId,
    EffectsConfigState,
  } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import type { EffectControlOverrides } from "#lib/shared/effects/effect-control-fields.js";
  import {
    advancedControls,
    primaryControls,
  } from "#lib/shared/effects/domain/effect-control-manifest.js";
  import EffectControlStack from "#lib/shared/effects/components/EffectControlStack.svelte";
  import EffectPresetsSection from "./EffectPresetsSection.svelte";
  import EffectLookChips from "./EffectLookChips.svelte";
  import LedCustomize from "./customize/LedCustomize.svelte";
  import type { EffectRegistration } from "./effect-registry";
  import { effectInk } from "./effect-ink";
  import ActiveEffectChip from "./ActiveEffectChip.svelte";
  import { effectCatalogLooks } from "./effect-catalog-looks";
  import { getThemeMode } from "#lib/shared/theme/state/theme-mode-state.svelte.js";

  type SettingValue = string | number | boolean | null;

  interface Props {
    effect: EffectId;
    registration: EffectRegistration;
    config: EffectsConfigState;
    activePresetId: string | null;
    defaultChipId: string;
    customChipId: string;
    customDisabled: boolean;
    customColors: { left: string; right: string } | null;
    summary: string;
    propType?: string | null;
    overrides?: EffectControlOverrides;
    onBack: () => void;
    showBack?: boolean;
    pagedRichDetail?: boolean;
    compactPresets?: boolean;
    boundedFine?: boolean;
    /** A phone dock under the player: one compact row per control (looks as
     *  chips, colours, each slider, the anchor) and no section titles. */
    dock?: boolean;
    /** Off when the host draws the back button, name and power button in its
     *  own header row (EffectTuneHeading). */
    showHeader?: boolean;
    onDisable: () => void;
    onSelectPreset: (presetId: string) => void;
    onSettingChange?: (
      setting: string,
      previousValue: SettingValue,
      value: SettingValue,
      coalesce?: boolean
    ) => void;
  }

  let {
    effect,
    registration,
    config,
    activePresetId,
    defaultChipId,
    customChipId,
    customDisabled,
    customColors,
    summary,
    propType = null,
    overrides,
    onBack,
    showBack = true,
    pagedRichDetail = false,
    compactPresets = false,
    boundedFine = false,
    dock = false,
    showHeader = true,
    onDisable,
    onSelectPreset,
    onSettingChange,
  }: Props = $props();

  const accent = $derived(effectInk(registration.meta.color, getThemeMode()));
  const look = $derived(effectCatalogLooks(config).get(effect));

  let fineTuningOpen = $state(false);
  let selectedFineControl = $state(0);
  let tuningSection = $state<HTMLElement | null>(null);
  let loadAttempt = $state(0);
  const tuningId = $props.id();

  async function focusTuning(): Promise<void> {
    fineTuningOpen = false;
    await tick();
    tuningSection?.focus();
    tuningSection?.scrollIntoView({ block: "nearest" });
  }
  // This inspector tunes the 2D canvas, so every manifest read asks for the 2D
  // view's controls.
  const fineControls = $derived(advancedControls(effect, "2d"));
  const selectedFineControlId = $derived(
    (fineControls[selectedFineControl] ?? fineControls[0])?.id
  );
  const hasLooks = $derived(registration.presetGroup.presets.length > 0);

  // Some effects have nothing the flat-field manifest can address — LED's
  // device, strip pattern, and shutter are structured config, not scalars, so
  // its manifest entry is deliberately empty. Those effects ship a hand-built
  // panel instead, and without this the section rendered its title over an
  // empty stack.
  //
  // Loaded through a derived promise rather than `$effect`: this component has
  // a prop named `effect`, and inside it `$effect` parses as a store
  // subscription, not the rune.
  const usesRichPanel = $derived(primaryControls(effect, "2d").length === 0);
  const richPanel = $derived.by(() => {
    void loadAttempt;
    return usesRichPanel && effect !== "led"
      ? registration.customizeComponent()
      : null;
  });
</script>

<div
  class="inspector"
  class:fine-open={fineTuningOpen}
  class:compact-presets={compactPresets}
  class:bounded-fine={boundedFine}
  class:dock
  style:--effect-accent={accent}
  style:--effect-accent-soft={`${accent}22`}
>
  {#if showHeader}<header class="inspector-header" class:without-back={!showBack}>
    {#if showBack}<button class="back-action" type="button" onclick={onBack}>
        <span class="back-arrow" aria-hidden="true">
          <i class={actionIconClass("back")} aria-hidden="true"></i>
        </span>
        <span>{t("effect_deep_all_effects")}</span>
      </button>{/if}

    <span class="effect-identity">
      <span class="effect-picture" aria-hidden="true">
        {#if look}
          <ActiveEffectChip
            effectId={effect}
            {look}
            width={dock ? 29 : 72}
            height={dock ? 20 : 48}
            radius={dock ? 4 : 10}
          />
        {:else}
          <i class="fas {registration.meta.icon}"></i>
        {/if}
      </span>
      <span class="effect-name">{effectUiLabel(registration.meta.label)}</span>
    </span>

    <button
      class="off-action"
      type="button"
      onclick={onDisable}
      aria-label={t("effect_deep_turn_off_effect", {
        effect: effectUiLabel(registration.meta.label),
      })}
    >
      <i class="fas fa-power-off" aria-hidden="true"></i>
      <span>{t("effect_deep_off")}</span>
    </button>
  </header>{/if}

  {#if dock}
    <!-- One row of chips, a swatch of each look beside its name. Original is
         always there, so it is this effect's reset. A row with more looks
         than fit scrolls sideways (EffectLookChips fades the cut edge). -->
    <section class="inspector-section looks-section">
      <EffectLookChips
        presetGroup={registration.presetGroup}
        {activePresetId}
        {defaultChipId}
        {customChipId}
        {customDisabled}
        {customColors}
        accentColor={accent}
        effectLabel={registration.meta.label}
        onSelect={onSelectPreset}
        dock
      />
    </section>
  {:else if hasLooks}
    <section class="inspector-section looks-section">
      <EffectPresetsSection
        presetGroup={registration.presetGroup}
        {activePresetId}
        {propType}
        {defaultChipId}
        {customChipId}
        {customDisabled}
        {customColors}
        {onSelectPreset}
        effectLabel={registration.meta.label}
        accentColor={accent}
        {summary}
        showSummary={false}
        onCustomize={focusTuning}
        customizeTarget={tuningId}
      />
    </section>
  {/if}

  <div class="tuning-column">
    {#if !boundedFine || !fineTuningOpen}<section
        class="inspector-section tune-section"
        id={tuningId}
        bind:this={tuningSection}
        tabindex="-1"
        aria-label={t("effect_deep_tune_effect", {
          effect: effectUiLabel(registration.meta.label),
        })}
      >
        <!-- No help line here. Every control in this section already writes to
           the canvas the instant it moves, so saying so cost a row of height
           and told the user nothing they were not about to see. -->
        {#if !dock}<span class="section-title">{t("effect_deep_tune_look")}</span
          >{/if}
        {#if effect === "led"}
          <LedCustomize {onBack} embedded paged={pagedRichDetail} />
        {:else if richPanel}
          {#await richPanel}
            <p class="load-status" role="status">
              {t("effect_deep_tune_loading")}
            </p>
          {:then mod}
            {@const Panel = mod.default}
            <Panel {onBack} embedded paged={false} />
          {:catch}
            <div class="load-status">
              <p role="alert">{t("effect_deep_tune_load_failed")}</p>
              <button
                type="button"
                class="back-action"
                onclick={() => loadAttempt++}
              >
                {t("effect_deep_tune")}
              </button>
            </div>
          {/await}
        {:else}
          <EffectControlStack
            {effect}
            {config}
            view="2d"
            tiers={["primary", "tracking"]}
            {propType}
            {overrides}
            {onSettingChange}
          />
        {/if}
      </section>{/if}

    {#if fineControls.length > 0}
      <section class="inspector-section fine-section">
        <button
          class="fine-toggle"
          class:open={fineTuningOpen}
          type="button"
          aria-expanded={fineTuningOpen}
          onclick={() => (fineTuningOpen = !fineTuningOpen)}
        >
          <span class="fine-copy">
            <span class="section-title">{t("effect_deep_fine_tuning")}</span>
            <span class="section-help">
              {fineControls.length}
              {t(
                fineControls.length === 1
                  ? "effect_deep_control"
                  : "effect_deep_controls"
              )}
            </span>
          </span>
          <i class="fas fa-chevron-down" aria-hidden="true"></i>
        </button>

        {#if fineTuningOpen}
          <div class="fine-controls">
            {#if boundedFine}
              <div
                class="fine-pages"
                role="group"
                aria-label={t("effect_deep_fine_tuning")}
              >
                {#each fineControls as control, index (control.id)}
                  <button
                    type="button"
                    aria-pressed={selectedFineControl === index}
                    class:active={selectedFineControl === index}
                    onclick={() => (selectedFineControl = index)}
                    >{control.label}</button
                  >
                {/each}
              </div>
            {/if}
            <EffectControlStack
              {effect}
              {config}
              view="2d"
              tiers={["advanced"]}
              only={boundedFine && selectedFineControlId
                ? [selectedFineControlId]
                : undefined}
              {propType}
              {overrides}
              {onSettingChange}
            />
          </div>
        {/if}
      </section>
    {/if}
  </div>
</div>

<style>
  .inspector {
    display: flex;
    flex-direction: column;
    min-width: 0;
    container: effect-inspector / inline-size;
    --theme-accent: var(--effect-accent);
  }

  .inspector-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      "identity identity"
      "back off";
    align-items: center;
    gap: 8px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.07));
  }

  .inspector-header.without-back {
    grid-template-areas: "identity off";
  }

  .back-action,
  .off-action {
    min-height: var(--min-touch-target, 44px);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0 13px;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: 10px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    color: var(--theme-text, rgba(255, 255, 255, 0.85));
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    cursor: pointer;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  /* Leaving the inspector is the one thing you reach for blind, so it is not
     styled like its neighbour: accent-tinted at rest, a circular arrow badge
     for a target the eye lands on without hunting, and a wider hit area. */
  .back-action {
    grid-area: back;
    justify-self: start;
    gap: 0.5rem;
    padding: 0 0.875rem 0 0.4375rem;
    border-color: color-mix(in srgb, var(--effect-accent) 38%, transparent);
    background: var(--effect-accent-soft);
    font-size: 0.9375rem;
  }

  .back-arrow {
    display: grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    flex-shrink: 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--effect-accent) 24%, transparent);
    color: var(--effect-accent);
    font-size: 0.875rem;
  }

  .back-arrow i {
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  .back-action:hover {
    border-color: color-mix(in srgb, var(--effect-accent) 62%, transparent);
    background: color-mix(in srgb, var(--effect-accent) 18%, transparent);
    color: var(--theme-text, white);
  }

  .back-action:hover .back-arrow {
    background: color-mix(in srgb, var(--effect-accent) 40%, transparent);
  }

  .back-action:hover .back-arrow i {
    transform: translateX(-2px);
  }

  .off-action {
    grid-area: off;
    justify-self: end;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.58));
  }

  .off-action:hover {
    border-color: color-mix(
      in srgb,
      var(--semantic-danger, #ef4444) 45%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-danger, #ef4444) 9%,
      transparent
    );
    color: var(--semantic-danger, #ef4444);
  }

  .back-action:focus-visible,
  .off-action:focus-visible,
  .fine-toggle:focus-visible {
    outline: 2px solid var(--effect-accent);
    outline-offset: 2px;
  }

  .effect-identity {
    grid-area: identity;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    min-width: 0;
  }

  /* Which effect am I in? The glyph answers that before the word does, so it
     is sized to be read at a glance rather than to sit politely beside the
     label - a full accent ring plus a tinted field, never a bar down one edge
     (no-left-edge-accent-bar.md). */
  .effect-picture {
    flex: none;
    display: grid;
    place-items: center;
    color: var(--effect-accent);
    font-size: 1.5rem;
  }

  .effect-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--theme-text, white);
    font-size: clamp(18px, 1.45vw, 22px);
    font-weight: 750;
    line-height: 1.1;
  }

  .inspector-section {
    padding: 16px;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.07));
  }

  .tune-section {
    display: grid;
    gap: 14px;
  }

  .tune-section:focus-visible {
    outline: 2px solid var(--effect-accent);
    outline-offset: -2px;
  }

  .load-status {
    min-height: 100px;
    margin: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
  }

  .tuning-column {
    display: contents;
  }

  .looks-section {
    border-top: 0;
  }

  .fine-copy {
    display: grid;
    gap: 2px;
  }

  .section-title {
    color: var(--theme-text, white);
    font-size: var(--font-size-min, 14px);
    font-weight: 720;
    line-height: 1.2;
  }

  .section-help {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.5));
    font-size: var(--font-size-compact, 12px);
    line-height: 1.3;
  }

  .fine-section {
    padding: 0;
  }

  .fine-toggle {
    width: 100%;
    min-height: 62px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    border: 0;
    background: transparent;
    color: var(--theme-text, white);
    text-align: left;
    cursor: pointer;
  }

  .fine-toggle:hover {
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.035));
  }

  .fine-toggle i {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.5));
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  .fine-toggle.open i {
    transform: rotate(180deg);
  }

  .fine-controls {
    padding: 0 16px 16px;
  }

  .fine-pages {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-block: 8px 12px;
  }

  .fine-pages button {
    min-height: var(--min-touch-target, 44px);
    padding: 6px 10px;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 8px;
    color: var(--theme-text, white);
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    cursor: pointer;
  }

  .fine-pages button.active {
    border-color: var(--effect-accent);
    color: var(--effect-accent);
  }

  @container effect-inspector (max-width: 26rem) {
    .off-action span {
      display: none;
    }

    .off-action {
      width: var(--min-touch-target, 44px);
      padding: 0;
    }
  }

  /* 27rem, not 32rem. The sidebar inspector is ~30rem, so the wider seam never
     fired there and the header spent two rows - 129px - on three controls that
     fit one 78px row. That reclaimed height is what keeps the whole inspector
     on one screen. */
  @container effect-inspector (min-width: 27rem) {
    .inspector-header {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: "back identity off";
    }

    .effect-identity {
      justify-content: center;
    }
  }

  /* Once the panel is wide enough, the look gallery sits BESIDE the controls
     instead of above them, so the inspector's height becomes the taller of the
     two columns rather than their sum. That is what lets every effect - Goo's
     seven looks, Pulse's palette grid - fit one screen without scrolling.

     Keyed off the panel's own container rather than Post Studio's, so every
     host that gives the panel this much width gets the composition. The cards
     stay vertical at this first seam; their previews are still readable. */
  @container effects-panel (min-width: 35rem) {
    .inspector {
      display: grid;
      grid-template-columns: minmax(0, 1.08fr) minmax(15rem, 0.92fr);
      grid-template-areas:
        "header header"
        "looks tuning";
      align-items: start;
    }

    .inspector-header {
      grid-area: header;
    }

    .looks-section {
      grid-area: looks;
    }

    .tuning-column {
      grid-area: tuning;
      display: flex;
      flex-direction: column;
      min-width: 0;
      align-self: start;
      margin: 18px 20px 18px 0;
      border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
      border-radius: 12px;
      background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
      overflow: hidden;
    }

    .tune-section {
      border-top: 0;
    }

    .inspector-section {
      padding: 18px 20px;
    }

    /* Re-assert what .fine-section already says outside this block. The rule
       above lands later in source order at equal specificity, so without this
       the fine-tuning row paid 36px of section padding on top of the padding
       its own button already carries - a doubled inset, and the 30px that put
       Pulse over the fold at 1920x1080. */
    .fine-section {
      padding: 0;
    }

    .fine-toggle {
      padding-inline: 20px;
    }

    .looks-section :global(.anchor-grid) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .fine-controls {
      padding-inline: 20px;
    }
  }

  /* A larger inspector turns each look into a horizontal study while keeping
     the same gallery-and-controls composition. */
  @container effects-panel (min-width: 52rem) {
    .inspector {
      grid-template-columns: minmax(0, 1.12fr) minmax(20rem, 0.88fr);
    }

    .inspector:not(.compact-presets) .looks-section :global(.preset-grid) {
      grid-template-columns: 1fr;
      gap: 10px;
    }

    .inspector:not(.compact-presets) .looks-section :global(.preset-card) {
      display: grid;
      grid-template-columns: minmax(13rem, 1.45fr) minmax(8rem, 0.55fr);
      grid-template-rows: auto 1fr;
      align-items: center;
      column-gap: 14px;
      row-gap: 4px;
      padding: 10px;
    }

    .inspector:not(.compact-presets) .looks-section :global(.preview-area) {
      grid-column: 1;
      grid-row: 1 / span 2;
    }

    .inspector:not(.compact-presets) .looks-section :global(.preset-name),
    .inspector:not(.compact-presets) .looks-section :global(.preset-trait) {
      grid-column: 2;
    }

    .inspector:not(.compact-presets) .looks-section :global(.preset-name) {
      align-self: end;
    }

    .inspector:not(.compact-presets) .looks-section :global(.preset-trait) {
      align-self: start;
    }
  }

  /* ── Phone dock ──
     One row per control, 6px apart, inside 6px of padding. For Trails with
     the heading in the host's header: looks 36 + colours 36 + three sliders
     at 32 + anchor 32 + five 6px gaps + 12px padding = 242px, inside the
     245px body of a 360x670 phone. The control stack is the shared one
     (EffectControlStack); only its arrangement changes here. */
  .inspector.dock {
    gap: 6px;
    padding: 6px 12px;
  }

  .inspector.dock .inspector-section {
    padding: 0;
    border-top: 0;
  }

  .inspector.dock .tune-section {
    gap: 6px;
  }

  /* The heading row, when the host has no header to carry it: back, name and
     power on one 36px line. */
  .inspector.dock .inspector-header {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "back identity off";
    gap: 8px;
    padding: 0;
    border-bottom: 0;
  }

  .inspector.dock .back-action,
  .inspector.dock .off-action {
    min-height: var(--alt-touch-target, 36px);
    font-size: var(--font-size-min, 14px);
  }

  .inspector.dock .off-action {
    width: var(--alt-touch-target, 36px);
    padding: 0;
  }

  .inspector.dock .off-action span {
    display: none;
  }

  .inspector.dock .back-arrow {
    width: 1.5rem;
    height: 1.5rem;
  }

  .inspector.dock .effect-identity {
    gap: 8px;
    justify-content: center;
  }

  .inspector.dock .effect-picture {
    font-size: var(--font-size-base, 1rem);
  }

  .inspector.dock .effect-name {
    font-size: var(--font-size-min, 14px);
  }

  /* Sliders, the anchor and any other full row take the width; the colour
     pair and its Rainbow chip share one 32px line. Rows sit 4px apart so the
     whole view fits a 232px dock (a 360 x 640 phone) without scrolling. */
  .inspector.dock :global(.control-stack) {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 10px;
    row-gap: 4px;
  }

  .inspector.dock :global(.control-stack .ctl-row) {
    flex: 1 0 100%;
    min-width: 0;
    height: var(--min-touch-target-compact, 32px);
    grid-template-columns: 4.5rem minmax(0, 1fr) 2.75rem;
    gap: 8px;
  }

  .inspector.dock :global(.control-stack .ctl-row-wide) {
    grid-template-columns: 4.5rem minmax(0, 1fr);
  }

  .inspector.dock :global(.control-stack .ctl-row:has(.ctl-pair)),
  .inspector.dock :global(.control-stack .ctl-row:has(> .ctl-chip)) {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    height: var(--min-touch-target-compact, 32px);
  }

  .inspector.dock :global(.control-stack .ctl-row:has(.ctl-pair) > .ctl-label) {
    width: 4.5rem;
  }

  /* The touch floor would make the chip 44px and the shared line with it. */
  .inspector.dock :global(.control-stack .ctl-row > .ctl-chip) {
    min-height: 0;
    height: var(--min-touch-target-compact, 32px);
  }

  /* The chip names itself ("Rainbow"); a label beside it says it twice. */
  .inspector.dock :global(.control-stack .ctl-row:has(> .ctl-chip) > .ctl-label) {
    display: none;
  }

  /* The segmented anchor row at 32px. Its four names share the width, and
     "Pinky + Thumb" may take two lines inside its segment. */
  .inspector.dock :global(.control-stack .ctl-row .ui-segments) {
    height: var(--min-touch-target-compact, 32px);
    padding: 2px;
  }

  .inspector.dock :global(.control-stack .ctl-row .ui-segments button) {
    min-width: 0;
    min-height: 0;
    padding: 0 3px;
    font-size: var(--font-size-compact, 12px);
    line-height: 1.05;
    white-space: normal;
    text-align: center;
  }

  .inspector.dock .fine-toggle {
    min-height: var(--alt-touch-target, 36px);
    padding: 0;
  }

  .inspector.dock .fine-controls {
    padding: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .back-action,
    .off-action,
    .back-arrow i,
    .fine-toggle i {
      transition: none;
    }

    .back-action:hover .back-arrow i {
      transform: none;
    }
  }
</style>
