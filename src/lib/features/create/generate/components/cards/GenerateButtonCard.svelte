<!--
GenerateButtonCard.svelte - Generate button as a card in the grid
Always renders as a pure button. Word input is now in WordInputCard.
-->
<script lang="ts">
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { onMount } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { UIGenerationConfig } from "../../state/generate-config.svelte";
  import type { StartEndOptions } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
  import FontAwesomeIcon from "#lib/shared/foundation/ui/FontAwesomeIcon.svelte";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import { uiConfigToGenerationOptions } from "#lib/shared/create/utils/config-mapper.js";
  import type { GenerationOptions } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
  import type { StartFeasibilityResult } from "#lib/shared/create/domain/start-feasibility.js";

  let {
    isGenerating,
    hasSettingsChanged = false,
    onGenerateClicked,
    config,
    startEndOptions = null,
    suspendPulse = false,
    startFeasibility = null,
    regenerate = false,
  } = $props<{
    isGenerating: boolean;
    hasSettingsChanged?: boolean;
    /** Reads "Regenerate" even when nothing changed: the folded settings row
     *  shows it under a sequence the same recipe made. */
    regenerate?: boolean;
    onGenerateClicked: (options: GenerationOptions) => Promise<void>;
    config: UIGenerationConfig;
    startEndOptions?: StartEndOptions | null;
    suspendPulse?: boolean;
    startFeasibility?: StartFeasibilityResult | null;
  }>();

  /** The scale at the middle of the subtlePulse keyframes below. */
  const PULSE_PEAK = 0.015;

  const noValidStart = $derived(startFeasibility?.feasible === false);
  const isDisabled = $derived(isGenerating || noValidStart);

  let buttonLabel = $derived(
    isGenerating
      ? t("generator_button_generating")
      : noValidStart
        ? t("create_deep_no_valid_start")
        : hasSettingsChanged || regenerate
          ? t("generator_button_regenerate")
          : t("generator_button")
  );

  let buttonIcon = $derived(
    (hasSettingsChanged || regenerate) && !isGenerating
      ? "arrows-rotate"
      : "dice"
  );

  let hapticService: HapticFeedback | null = $state(null);
  let buttonElement: HTMLButtonElement | undefined = $state();
  let wasPulseSuspended = false;

  $effect.pre(() => {
    if (!suspendPulse) {
      wasPulseSuspended = false;
      return;
    }

    if (wasPulseSuspended || !buttonElement) return;

    buttonElement.style.setProperty(
      "--generate-pulse-settle-from",
      `scale(${pulseScaleNow(buttonElement)})`
    );
    wasPulseSuspended = true;
  });

  // Where the pulse is right now, worked out from the running animation's
  // clock. Reading the computed transform instead forced a full page layout,
  // and this runs inside the tap that opens a card, while the card's panel is
  // being built.
  function pulseScaleNow(button: HTMLElement): number {
    const pulse = button
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName.endsWith("subtlePulse")
      );
    const progress = pulse?.effect?.getComputedTiming().progress;
    if (progress == null) return 1;
    // Up to the peak at the halfway keyframe and back, each half eased
    // in and out (smoothstep stands in for ease-in-out at this size).
    const half = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
    return 1 + PULSE_PEAK * half * half * (3 - 2 * half);
  }

  onMount(() => {
    hapticService = getHapticFeedback();
  });

  async function handleClick() {
    if (isDisabled) return;
    hapticService?.trigger("selection");
    const generationOptions = uiConfigToGenerationOptions(
      config,
      PropType.FAN,
      startEndOptions
    );
    await onGenerateClicked(generationOptions);
  }
</script>

<button
  bind:this={buttonElement}
  class="generate-button-card"
  class:dirty={hasSettingsChanged && !isGenerating}
  class:pulse-suspended={suspendPulse}
  onclick={handleClick}
  disabled={isDisabled}
  type="button"
  aria-label={buttonLabel}
  title={noValidStart ? startFeasibility?.reason : undefined}
  data-ghost="safe"
  data-ghost-kind="generate"
  data-ghost-label="Generate"
>
  <div class="button-content">
    <FontAwesomeIcon icon={buttonIcon} style="solid" />
    <span>{buttonLabel}</span>
  </div>
</button>

<style>
  .generate-button-card {
    width: 100%;
    height: 100%;
    border: none;

    background: linear-gradient(
      135deg,
      color-mix(
          in srgb,
          var(--semantic-success, var(--semantic-success)) 85%,
          #065f46
        )
        0%,
      var(--semantic-success, var(--semantic-success)) 25%,
      color-mix(
          in srgb,
          var(--semantic-success, var(--semantic-success)) 100%,
          #a7f3d0
        )
        50%,
      var(--semantic-success, var(--semantic-success)) 75%,
      color-mix(
          in srgb,
          var(--semantic-success, var(--semantic-success)) 85%,
          #065f46
        )
        100%
    );

    /* Only the transform pulse loops, so the compositor runs it. The gradient
       fills the button exactly, so the old background-position "flow" never
       moved; it only repainted the button every frame. */
    animation: subtlePulse var(--generate-pulse-duration, 2s) ease-in-out
      infinite;

    color: var(--theme-text, white);
    border-radius: 20px;

    font-size: var(--card-text-size);
    font-weight: var(--card-text-weight);
    letter-spacing: var(--card-text-spacing);
    text-shadow: var(--card-text-shadow);

    cursor: pointer;
    transition:
      outline var(--duration-emphasis) var(--ease-standard),
      filter var(--duration-emphasis) var(--ease-standard),
      transform var(--duration-emphasis) var(--ease-standard),
      text-shadow var(--duration-emphasis) var(--ease-standard),
      opacity var(--duration-emphasis) var(--ease-standard);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .generate-button-card:focus-visible {
    outline: 2px solid var(--theme-text, white);
    outline-offset: 2px;
  }

  .button-content {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    gap: 0.5em;
  }

  .generate-button-card:hover:not(:disabled) {
    filter: brightness(1.2) saturate(1.15);
    transform: scale(1.02);

    text-shadow:
      0 2px 6px rgba(0, 0, 0, 0.6),
      0 0 25px color-mix(in srgb, var(--theme-text) 40%, transparent);

    --generate-pulse-duration: 1.5s;
  }

  .generate-button-card.pulse-suspended:not(:disabled) {
    animation: settlePulse var(--duration-emphasis) var(--ease-out) both;
  }

  .generate-button-card:active:not(:disabled) {
    transform: scale(0.98);
    transition:
      outline var(--duration-instant) var(--ease-standard),
      filter var(--duration-instant) var(--ease-standard),
      transform var(--duration-instant) var(--ease-standard),
      text-shadow var(--duration-instant) var(--ease-standard),
      opacity var(--duration-instant) var(--ease-standard);
  }

  button.generate-button-card:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    animation: none;
    filter: grayscale(0.5);
  }

  /* Mobile: Disable hover effects */
  @media (max-width: 768px) {
    .generate-button-card:hover:not(:disabled) {
      transform: none;
      filter: none;
    }

    .generate-button-card:focus:not(:disabled) {
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .generate-button-card {
      animation: none;
    }
  }

  @keyframes subtlePulse {
    0%,
    100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.015);
    }
  }

  @keyframes settlePulse {
    from {
      transform: var(--generate-pulse-settle-from, scale(1));
    }

    to {
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .generate-button-card {
      animation: none;
    }

    .generate-button-card:hover:not(:disabled) {
      animation: none;
    }
  }
</style>
