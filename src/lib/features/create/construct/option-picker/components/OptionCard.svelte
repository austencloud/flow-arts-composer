<!--
OptionCard.svelte - Single clickable option in the picker grid

Single responsibility: Render one pictograph option as a clickable card.
Receives pre-calculated data, just renders it.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { describePictograph } from "#lib/shared/pictograph/shared/domain/utils/pictograph-description.js";
  import type { PreparedPictographData } from "#lib/shared/pictograph/option/prepared-pictograph-data.js";
  import { getLetterBorderColors } from "#lib/shared/pictograph/shared/utils/letter-border-utils.js";
  import OptionCardContent from "./OptionCardContent.svelte";
  import PictographContextMenuHost from "#lib/shared/pictograph/shared/components/context-menu/PictographContextMenuHost.svelte";
  import { tryGetOptionAuditionContext } from "../context/option-audition-context";
  import { tryGetOptionMarkContext } from "../context/option-mark-context";
  import OptionMark from "./OptionMark.svelte";
  import { createHoldToAuditionAttachment } from "../services/hold-to-audition";
  import { noteArrivalOrigin } from "#lib/features/create/shared/workspace-panel/sequence-display/services/arrival-origin.js";

  interface Props {
    pictograph: PreparedPictographData;
    size: number;
    disabled?: boolean;
    leftReversal?: boolean;
    rightReversal?: boolean;
    isContinuation?: boolean;
    onSelect: (pictograph: PreparedPictographData) => void;
  }

  const {
    pictograph,
    size,
    disabled = false,
    leftReversal = false,
    rightReversal = false,
    isContinuation = false,
    onSelect,
  }: Props = $props();

  // Four C choices all read "Add C" to a screen reader. The name stays short;
  // the moves themselves (each hand's motion, from and to) are read after it
  // as the description, in the visitor's language.
  const descriptionId = $props.id();
  const description = $derived(describePictograph(pictograph));

  const borderColors = $derived(getLetterBorderColors(pictograph.letter));
  const auditionContext = tryGetOptionAuditionContext();
  const marks = tryGetOptionMarkContext();
  const mark = $derived(marks?.isMarked(pictograph) ? marks.mark : null);
  const holdToAudition = createHoldToAuditionAttachment({
    isDisabled: () => disabled || !auditionContext,
    onStart: () => auditionContext?.start(pictograph) ?? false,
    onEnd: () => auditionContext?.end(),
  });

  let contextMenuHost: PictographContextMenuHost;

  /*
   * data-ghost-label carries JUST the letter. The presentation-mode ghost
   * narrates the control it is about to press, and with only an aria-label to
   * read it thought out loud in UI copy — "What does Add M. Hold to preview.
   * do?" A label is what a person would call the thing, not what a screen
   * reader says about it.
   */

  function handleClick(event: MouseEvent) {
    if (!disabled) {
      // The step's arrival grows out of this card, so note it first.
      noteArrivalOrigin(event.currentTarget as HTMLElement);
      onSelect(pictograph);
    }
  }

  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    contextMenuHost.openContextMenu(e.clientX, e.clientY);
  }
</script>

<button
  class="option-card"
  class:continuation={isContinuation}
  onclick={handleClick}
  oncontextmenu={handleContextMenu}
  {disabled}
  style:width="{size}px"
  style:height="{size}px"
  style:--border-primary={borderColors.primary}
  style:--border-secondary={borderColors.secondary}
  data-testid="option-card"
  data-option-key={pictograph.id}
  data-marked={mark ? "" : undefined}
  data-letter={pictograph.letter}
  data-ghost="safe"
  data-ghost-kind="option"
  data-ghost-label={pictograph.letter}
  aria-label={`${t("create_option_add_preview", {
    letter: pictograph.letter ?? "",
  })}${mark ? ` ${mark.label}.` : ""}`}
  aria-describedby={descriptionId}
  aria-keyshortcuts="Shift+Space"
  title={t("create_ui_tap_to_add_hold_to_preview")}
  {@attach holdToAudition}
>
  <span id={descriptionId} class="sr-only">{description}</span>
  <OptionCardContent {pictograph} {leftReversal} {rightReversal} />
  <OptionMark {mark} />
</button>

<PictographContextMenuHost bind:this={contextMenuHost} />

<style>
  .option-card {
    background: transparent;
    border: none;
    border-radius: 0;
    padding: 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    box-sizing: border-box;
    overflow: hidden;
    box-shadow: var(--option-card-shadow);
    /* Transform only. `filter` and `box-shadow` tweens re-rasterised the whole
       card — pictograph SVG included — on every frame of a 300ms hover, on a
       grid that mounts dozens of these. The lift now animates on the
       compositor and the brightness cue moved to the veil below. */
    transition: transform var(--duration-emphasis) var(--ease-standard);
    touch-action: manipulation;
    -webkit-touch-callout: none;
    user-select: none;
  }

  /* Hover / focus / audition brightness, as a compositor-friendly veil. */
  .option-card::after {
    content: "";
    position: absolute;
    inset: 0;
    background: #fff;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--duration-emphasis) var(--ease-standard);
  }

  .option-card:disabled {
    cursor: not-allowed;
    pointer-events: none;
  }

  @media (hover: hover) {
    .option-card:hover {
      z-index: 1;
      transform: scale(1.05);
      box-shadow: var(--option-card-shadow-hover);
    }

    .option-card:hover::after {
      opacity: 0.05;
    }
  }

  .option-card:active {
    transform: scale(0.97);
    transition: transform var(--duration-instant) var(--ease-standard);
  }

  .option-card:global(.option-audition-active) {
    z-index: 4;
    transform: translateY(-6px) scale(1.08);
    box-shadow:
      0 0 0 3px
        color-mix(in srgb, var(--theme-accent, #3b82f6) 70%, transparent),
      0 14px 28px -14px
        color-mix(in srgb, var(--border-primary) 70%, transparent),
      var(--option-card-shadow-hover);
    transition: transform var(--duration-emphasis) var(--ease-spring);
  }

  .option-card:global(.option-audition-active)::after {
    opacity: 0.08;
    transition: opacity var(--duration-fast) var(--ease-standard);
  }

  .option-card:focus-visible {
    outline: 2px solid var(--theme-accent, #3b82f6);
    outline-offset: 2px;
  }

  .option-card:focus-visible::after {
    opacity: 0.05;
  }

  /* Continuation indicator - subtle accent border when this option continues the hand path */
  .option-card.continuation {
    box-shadow:
      0 0 0 2px var(--theme-accent, #3b82f6),
      var(--option-card-shadow);
  }

  /* Accessibility: Respect user's motion preferences */
  @media (prefers-reduced-motion: reduce) {
    .option-card {
      transition: none;
    }

    .option-card:hover {
      transform: none;
    }

    .option-card:active {
      transform: scale(0.97);
    }

    .option-card::after {
      transition: none;
    }

    .option-card:global(.option-audition-active) {
      transform: none;
      transition: none;
    }
  }
</style>
