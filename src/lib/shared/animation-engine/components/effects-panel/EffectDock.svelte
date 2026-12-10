<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { effectUiLabel } from "./effect-ui-label";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import EffectLookChips from "./EffectLookChips.svelte";
  import EffectPresetsSection from "./EffectPresetsSection.svelte";
  import type { EffectRegistration } from "./effect-registry";
  import { effectInk } from "./effect-ink";
  import { getThemeMode } from "#lib/shared/theme/state/theme-mode-state.svelte.js";
  import type { PrimaryParamSpec } from "./effect-primary-param";

  /**
   * The active effect's controls, docked beneath the roster.
   *
   * The roster is the point: browsing effects must never navigate. So the one
   * thing you reach for right after picking an effect - its Look, and its
   * headline knob - lives here, under the grid, instead of behind a screen
   * transition. Deep tuning stays one click away via Tune.
   *
   * How the looks present themselves is the host's call, because it depends
   * entirely on the vertical room the host has - see `looks`.
   */
  interface Props {
    registration: EffectRegistration;
    activePresetId: string | null;
    defaultChipId: string;
    customChipId: string;
    customDisabled?: boolean;
    customColors?: { left: string; right: string } | null;
    primarySpec?: PrimaryParamSpec;
    primaryValue: number;
    onSelectPreset: (presetId: string) => void;
    onPrimaryInput: (value: number) => void;
    /** Omitted where deep tuning has no place: the dock is its whole page. */
    onTune?: () => void;
    /** The way back, in the head row, for a dock with no room for a row of its own. */
    onBack?: () => void;
    backLabel?: string;
    tuneLoading?: boolean;
    tuneError?: boolean;
    /** Sidebar opens the full inspector; the popover opens deep tuning. */
    tuneLabel?: string;
    /**
     * How much of each look to show, chosen by how much vertical room the host
     * has:
     *
     * - `rail`  one scrolling row of chips. Constant height whatever the effect,
     *           for the phone tray and the popover, which cannot spare rows.
     * - `wrap`  the same chips on as many rows as it takes.
     * - `tiles` the full thumbnail cards, the same presentation the inspector
     *           uses. The desktop sidebar passes this: it had 250px of dead
     *           space under the dock while the looks were reduced to a word and
     *           a 10px dot, which is the one place a look cannot be judged. A
     *           look you cannot see is a look you will not try.
     *
     * Height varies with the effect under `wrap` and `tiles` (looks run 2..10).
     * The roster above the dock holds still either way and the panel footer is
     * the only thing that moves, which is the arrangement no-layout-shift.md
     * already settled on for this panel.
     *
     * - `fit`   every chip in a grid sharing the height the host gives the dock.
     *           Nothing scrolls, whatever the effect's look count.
     * - `cards` no box: a "Looks" head with Tune, then every look as one card
     *           of one shape with its picture, Original last. The effect's
     *           name is on its tile above, so the head leaves it out.
     */
    looks?: "rail" | "wrap" | "tiles" | "fit" | "cards";
    /** Your look's settings, for its card under `cards`. */
    customPatch?: Record<string, unknown> | null;
  }

  const {
    registration,
    activePresetId,
    defaultChipId,
    customChipId,
    customDisabled = false,
    customColors = null,
    primarySpec,
    primaryValue,
    onSelectPreset,
    onPrimaryInput,
    onTune,
    onBack,
    backLabel = "",
    tuneLoading = false,
    tuneError = false,
    tuneLabel = "",
    looks = "rail",
    customPatch = null,
  }: Props = $props();

  const accent = $derived(effectInk(registration.meta.color, getThemeMode()));

  function handleSliderInput(ev: Event): void {
    onPrimaryInput(parseFloat((ev.currentTarget as HTMLInputElement).value));
  }
</script>

<section
  class="effect-dock"
  class:fit={looks === "fit"}
  class:cards={looks === "cards"}
  style:--effect-accent={accent}
  aria-label={t("effect_deep_effect_controls", {
    effect: effectUiLabel(registration.meta.label),
  })}
>
  <div class="dock-head">
    {#if onBack}
      <button
        type="button"
        class="dock-back"
        onclick={onBack}
        aria-label={backLabel}
        title={backLabel}
      >
        <i class={actionIconClass("back")} aria-hidden="true"></i>
      </button>
    {/if}
    {#if looks === "cards"}
      <span class="dock-looks">{t("effect_deep_looks")}</span>
    {:else}
      <span class="dock-identity">
        <i class="fas {registration.meta.icon} dock-icon" aria-hidden="true"
        ></i>
        <span class="dock-name">{effectUiLabel(registration.meta.label)}</span>
      </span>
    {/if}
    {#if onTune}
      <button
        type="button"
        class="tune-btn"
        onclick={onTune}
        disabled={tuneLoading}
      >
        <i class="fas fa-sliders" aria-hidden="true"></i>
        <span
          >{tuneLoading
            ? t("effect_deep_tune_loading")
            : tuneLabel || t("effect_deep_tune")}</span
        >
      </button>
    {/if}
  </div>
  {#if tuneError}
    <p class="tune-error" role="alert">{t("effect_deep_tune_load_failed")}</p>
  {/if}

  {#if looks === "cards"}
    <EffectPresetsSection
      presetGroup={registration.presetGroup}
      {activePresetId}
      {defaultChipId}
      {customChipId}
      {customDisabled}
      {customColors}
      {customPatch}
      accentColor={accent}
      effectLabel={registration.meta.label}
      {onSelectPreset}
      showHeading={false}
      showSummary={false}
      showCustomize={false}
      cards
    />
  {:else if looks === "tiles"}
    <!-- The inspector's own Looks section, rendered here rather than
         reimplemented: one owner for the thumbnail presentation, so the dock and
         the inspector can never drift apart on what a look looks like
         (never-hand-roll.md). The dock supplies its own identity header and
         primary slider, so the summary row and the Customize button stay off -
         Tune in the header already goes there. -->
    <EffectPresetsSection
      presetGroup={registration.presetGroup}
      {activePresetId}
      {defaultChipId}
      {customChipId}
      {customDisabled}
      {customColors}
      accentColor={accent}
      effectLabel={registration.meta.label}
      {onSelectPreset}
      showSummary={false}
      showCustomize={false}
    />
  {:else}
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
      wrap={looks === "wrap"}
      fit={looks === "fit"}
    />
  {/if}

  {#if primarySpec}
    <div class="slider-row">
      <span class="slider-label">{effectUiLabel(primarySpec.label)}</span>
      <input
        type="range"
        class="slider"
        min={primarySpec.min}
        max={primarySpec.max}
        step={primarySpec.step}
        value={primaryValue}
        oninput={handleSliderInput}
        aria-label={t("effect_deep_param_for_effect", {
          param: effectUiLabel(primarySpec.label),
          effect: effectUiLabel(registration.meta.label),
        })}
      />
      <span class="slider-val">{primarySpec.format(primaryValue)}</span>
    </div>
  {/if}
</section>

<style>
  .effect-dock {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.625rem;
    border-radius: 0.75rem;
    border: 1px solid color-mix(in srgb, var(--effect-accent) 28%, transparent);
    background: color-mix(in srgb, var(--effect-accent) 7%, transparent);
    min-width: 0;
  }

  .dock-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  /* The whole page: the head and slider keep their heights, and the looks
     share what is left. */
  .effect-dock.fit {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
    box-sizing: border-box;
    gap: 0.25rem;
    padding: 0.25rem 0.375rem;
    overflow: hidden;
  }

  .dock-back {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 0.5rem;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.03));
    color: var(--theme-text, white);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background var(--duration-fast) var(--ease-standard);
  }

  .dock-back:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.07));
  }

  .dock-back:focus-visible {
    outline: 2px solid var(--effect-accent);
    outline-offset: 2px;
  }

  .dock-identity {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1 1 auto;
    min-width: 0;
  }

  .dock-icon {
    font-size: 1rem;
    color: var(--effect-accent);
    flex-shrink: 0;
  }

  .dock-name {
    font-size: 0.8125rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--theme-text, white);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* A real button, not a text link - it is the primary action of this dock
     (clickables-look-like-buttons.md). */
  .tune-btn {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    min-height: var(--min-touch-target, 44px);
    padding: 0 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid color-mix(in srgb, var(--effect-accent) 45%, transparent);
    background: color-mix(in srgb, var(--effect-accent) 16%, transparent);
    color: var(--theme-text, white);
    font-size: var(--font-size-compact, 12px);
    font-weight: 650;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      outline var(--duration-fast) var(--ease-standard),
      opacity var(--duration-fast) var(--ease-standard);
  }

  .tune-btn:hover {
    background: color-mix(in srgb, var(--effect-accent) 26%, transparent);
    border-color: color-mix(in srgb, var(--effect-accent) 70%, transparent);
  }

  .tune-btn:focus-visible {
    outline: 2px solid var(--effect-accent);
    outline-offset: 2px;
  }

  .tune-btn:disabled {
    cursor: wait;
    opacity: 0.7;
  }

  .tune-error {
    margin: 0;
    color: var(--theme-error, #ff8b8b);
    font-size: var(--font-size-compact, 12px);
  }

  .slider-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .slider-label {
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.55));
    flex-shrink: 0;
  }

  .slider {
    flex: 1 1 auto;
    min-width: 0;
    height: 22px;
    appearance: none;
    -webkit-appearance: none;
    background: transparent;
    cursor: pointer;
  }
  .slider::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 3px;
    background: var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }
  .slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 16px;
    height: 16px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--theme-text, white);
    cursor: pointer;
  }
  .slider::-moz-range-track {
    height: 6px;
    border-radius: 3px;
    background: var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }
  .slider::-moz-range-progress {
    height: 6px;
    border-radius: 3px;
    background: var(--effect-accent);
  }
  .slider::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: none;
    border-radius: 50%;
    background: var(--theme-text, white);
    cursor: pointer;
  }

  /* Tabular figures: the value changes as you drag, and a proportional 0.55 is
     a different width from 0.11 - which would shove the slider (no-layout-shift). */
  .slider-val {
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--theme-text, white);
    min-width: 2.75rem;
    text-align: right;
    flex-shrink: 0;
  }

  /* ── Cards: no box, words at reading size ── */
  .effect-dock.cards {
    gap: 8px;
    padding: 0;
    border: none;
    border-radius: 0;
    background: none;
  }

  .dock-looks {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--font-size-md, 16px);
    font-weight: 700;
    color: var(--theme-text, white);
  }

  .effect-dock.cards .tune-btn,
  .effect-dock.cards .slider-label,
  .effect-dock.cards .slider-val {
    font-size: var(--font-size-min, 14px);
    letter-spacing: 0;
    text-transform: none;
  }

  .effect-dock.cards .slider-label {
    font-weight: 600;
    color: var(--theme-text, white);
  }

  /* The slider is the row's whole target: its box is the 44px row, with
     the track centred in it. */
  .effect-dock.cards .slider-row {
    min-height: var(--min-touch-target, 44px);
  }

  .effect-dock.cards .slider {
    height: var(--min-touch-target, 44px);
  }

  @media (prefers-reduced-motion: reduce) {
    .tune-btn,
    .dock-back {
      transition: none;
    }
  }
</style>
