<!--
ToggleCard.svelte - Card for binary toggle options
Shows BOTH options (stacked, or side by side when the card is wide) with clear
active/inactive states. A card that is short and too narrow to hold the pair
side by side (Generate's Grid card in a 115x53 cell on a 360px phone) shows
what its stepper siblings show instead: the heading and the chosen option
alone, centred at the sibling value size. A tap still switches the option.
-->
<script lang="ts" generics="T">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { onMount } from "svelte";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { createToggleCardState } from "../../state/toggle-card-state.svelte";
  import CardHeader from "./shared/CardHeader.svelte";
  import ToggleOption from "./ToggleOption.svelte";

  let {
    title,
    option1,
    option2,
    activeOption,
    onToggle,
    color = "var(--semantic-info)",
    shadowColor = "0deg 0% 0%",
    gridColumnSpan = 2,
    cardIndex = 0,
    headerFontSize = "var(--font-size-compact, 12px)",
    appearance = "vivid",
  } = $props<{
    title: string;
    icon?: string;
    option1: { value: T; label: string; icon?: string };
    option2: { value: T; label: string; icon?: string };
    activeOption: T;
    onToggle: (newValue: T) => void;
    color?: string;
    shadowColor?: string;
    gridColumnSpan?: number;
    cardIndex?: number;
    headerFontSize?: string;
    appearance?: "vivid" | "quiet";
  }>();

  // Create state using factory function - only created once!
  // IMPORTANT: Do NOT use $derived here - it would recreate state on every
  // activeOption change, breaking touch tracking and service initialization.
  // Instead, pass getters so values are read at call time.
  const state = createToggleCardState({
    getOption1: () => option1,
    getOption2: () => option2,
    getActiveOption: () => activeOption,
    getOnToggle: () => onToggle,
  });

  // Simple derived state stays in component
  const isOption1Active = $derived(activeOption === option1.value);
  const isOption2Active = $derived(activeOption === option2.value);

  const activeChoice = $derived(isOption1Active ? option1 : option2);

  // The single value keeps its icon only while the name fits beside it: a
  // long name (ダイヤモンド, Quadrato) drops the icon before it loses letters.
  function dropIconWhenCramped(node: HTMLElement, _label: string) {
    const check = () => {
      node.classList.remove("cramped");
      const label = node.querySelector<HTMLElement>(".option-label");
      if (label && label.scrollWidth > label.clientWidth + 0.5) {
        node.classList.add("cramped");
      }
    };
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return {
      update: check,
      destroy: () => observer.disconnect(),
    };
  }

  onMount(() => {
    let cleanup: (() => void) | null = null;

    state.initialize().then((cleanupFn) => {
      cleanup = cleanupFn;
    });

    return () => {
      cleanup?.();
    };
  });
</script>

<button
  bind:this={state.cardElement}
  class="toggle-card"
  class:landscape-mobile={state.isLandscapeMobile}
  class:quiet={appearance === "quiet"}
  style="--card-color: {color}; --shadow-color: {shadowColor}; --card-index: {cardIndex}; grid-column: span {gridColumnSpan};"
  onclick={state.handleClick}
  onkeydown={state.handleKeydown}
  ontouchstart={state.handleTouchStart}
  ontouchend={state.handleTouchEnd}
  ontouchcancel={state.handleTouchCancel}
  aria-label={t("create_deep_toggle_card_aria", {
    title,
    value: activeOption === option1.value ? option1.label : option2.label,
  })}
  data-ghost="safe"
  data-ghost-kind="generate-option"
  data-ghost-label={title}
>
  <!-- No box of its own (display: contents) except on a short, wide card,
       where it seats the heading beside the pair (see the container query). -->
  <div class="toggle-body">
    <div class="card-header-wrapper">
      <CardHeader {title} {headerFontSize} />
    </div>

    <!-- Toggle Options Container -->
    <div class="toggle-options">
      <ToggleOption
        label={option1.label}
        icon={option1.icon}
        isActive={isOption1Active}
        isLandscapeMobile={state.isLandscapeMobile}
        optionsAreSideBySide={state.optionsAreSideBySide}
      />
      <ToggleOption
        label={option2.label}
        icon={option2.icon}
        isActive={isOption2Active}
        isLandscapeMobile={state.isLandscapeMobile}
        optionsAreSideBySide={state.optionsAreSideBySide}
      />
    </div>
  </div>

  <!-- Short, narrow card: the chosen option alone (see the container query). -->
  <div class="single-value">
    <Crossfade key={activeChoice.value} duration={DURATION.normal}>
      <span class="value-fit" use:dropIconWhenCramped={activeChoice.label}>
        <ToggleOption
          label={activeChoice.label}
          icon={activeChoice.icon}
          isActive={true}
          isLandscapeMobile={false}
          solo={true}
        />
      </span>
    </Crossfade>
  </div>
</button>

<style>
  .toggle-card {
    /* Enable container queries to detect card aspect ratio */
    container-type: size;
    container-name: toggle-card;

    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;

    width: 100%;
    height: 100%;
    min-height: 0;
    min-width: 0;

    /* Container-aware padding - scales with card size */
    padding: clamp(4px, 1.5cqh, 8px) clamp(3px, 1cqw, 6px);

    /* Modern border-radius matching BaseCard */
    border-radius: 16px;
    background: var(--card-color);

    /* Touch optimization: eliminates 300ms tap delay, allows clicks with slight movement */
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;

    /* Layered shadows matching BaseCard + inner highlight for 3D depth */
    box-shadow:
      0 1px 2px hsl(var(--shadow-color) / 0.15),
      0 2px 4px hsl(var(--shadow-color) / 0.12),
      0 4px 8px hsl(var(--shadow-color) / 0.1),
      /* Inner highlight for 3D effect */ inset 0 1px 0 var(--theme-stroke);

    /* Only what hover and press change. `all` also eased the container-unit
       padding, so every resize of the panel re-laid the grid out each frame. */
    transition:
      transform var(--duration-emphasis) var(--ease-standard),
      box-shadow var(--duration-emphasis) var(--ease-standard),
      filter var(--duration-emphasis) var(--ease-standard),
      background-color var(--duration-emphasis) var(--ease-standard),
      border-color var(--duration-emphasis) var(--ease-standard);
    overflow: visible; /* Allow hover effects to overflow and pop over neighbors */
    color: white;
    text-align: center;
    cursor: pointer;
  }

  /* The quiet card is a bordered plate, so its options need a gutter from the
     border: with the vivid card's 3px the chosen option's own ring sat on the
     card's edge and the pair read as cramped. */
  .toggle-card.quiet {
    --card-title-letter-spacing: 0;
    --card-title-transform: none;
    padding: clamp(6px, 2cqh, 10px) clamp(8px, 3cqw, 14px)
      clamp(6px, 2.5cqh, 10px);
    border: 1px solid var(--theme-stroke);
    background: var(--theme-card-bg);
    box-shadow: none;
    color: var(--theme-text);
  }

  .toggle-card.quiet .toggle-options :global(.toggle-option) {
    padding-inline: clamp(6px, 2cqw, 12px);
  }

  .toggle-card.quiet::after {
    display: none;
  }

  /* 🌟 GLOSSY SHEEN OVERLAY - Creates 3D glass effect */
  .toggle-card::after {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 60%; /* Cover top 60% */
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--theme-text) 30%, transparent) 0%,
      color-mix(in srgb, var(--theme-text) 15%, transparent) 40%,
      color-mix(in srgb, var(--theme-text) 5%, transparent) 70%,
      transparent 100%
    );
    border-radius: 16px 16px 0 0;
    pointer-events: none;
    z-index: 1; /* Above background, below content */
  }

  /* 🖱️ DESKTOP HOVER - Only on hover-capable devices (prevents mobile stuck hover) */
  @media (hover: hover) {
    .toggle-card.quiet:hover {
      border-color: var(--theme-stroke-strong);
      background: var(--theme-card-hover-bg);
      box-shadow: none;
      filter: none;
      transform: translateY(-1px);
    }

    .toggle-card:hover {
      transform: scale(1.02);
      filter: brightness(1.05);
      box-shadow:
        0 2px 4px hsl(var(--shadow-color) / 0.12),
        0 4px 8px hsl(var(--shadow-color) / 0.1),
        0 8px 16px hsl(var(--shadow-color) / 0.08),
        0 16px 24px hsl(var(--shadow-color) / 0.06),
        inset 0 1px 0 var(--theme-stroke);
    }
  }

  /* 🎯 ELASTIC PRESS - Universal click/tap feedback for ALL devices */
  .toggle-card:active {
    transform: scale(0.97);
    transition: transform var(--duration-instant) var(--ease-standard);
  }

  .toggle-card.quiet:active {
    box-shadow: none;
    transform: scale(0.99);
  }

  .toggle-card:focus-within {
    outline-offset: 3px;
  }

  /* 🎯 HEADER WRAPPER - Hide header when card height < 85px */
  .card-header-wrapper {
    width: 100%;
    display: block;
  }

  /* Hide header when card is too short (< 65px) */
  @container toggle-card (height < 65px) {
    .card-header-wrapper {
      display: none;
    }

    /* Center toggle options when header is hidden */
    .toggle-options {
      justify-content: center;
    }
  }

  /* Shrink icons and text when card is short (< 95px) to prevent overflow */
  @container toggle-card (height < 95px) {
    .toggle-options :global(.option-icon) {
      font-size: clamp(12px, 2cqh, 18px);
    }
    .toggle-options :global(.option-label) {
      font-size: clamp(12px, 5cqi, 16px);
    }
  }

  .toggle-options {
    display: flex;
    /* DEFAULT: Vertical (top/bottom) layout - looks nicer and more readable */
    /* Only switches to horizontal when container height is severely constrained */
    flex-direction: column;
    gap: clamp(3px, 1.5cqi, 6px);
    width: 100%;
    flex: 1;
  }

  /* 🎯 COMPACT MODE: Reduce padding in landscape mobile */
  .toggle-card.landscape-mobile {
    /* Reduce card padding to maximize internal space */
    padding: clamp(2px, 0.5cqh, 4px) clamp(2px, 0.5cqw, 4px);
  }

  .toggle-card.landscape-mobile .toggle-options {
    gap: clamp(2px, 0.5cqi, 4px); /* Minimal gap */
  }

  /* 🎯 UNIFIED LAYOUT CONTROL: Pure CSS Container Query (2025 Gold Standard) */
  /* Switch to horizontal layout ONLY when card is significantly wider than tall */
  /* Aspect ratio > 3.5:1 ensures vertical layout stays for most reasonable card sizes */
  /* No JavaScript needed - browser-native, performant, declarative */
  /* A card under 70px tall (a phone held sideways) has no room for two
     stacked options either: Diamond and Box squashed to slivers. */
  @container toggle-card (aspect-ratio > 3.5) or (height < 70px) {
    .toggle-options {
      flex-direction: row; /* Horizontal stacking when card is wide */
      justify-content: center;
      gap: clamp(6px, 2cqi, 12px);
    }
  }

  /* A short card (under 70px) no wider than 3.5:1 cannot hold both options
     side by side: at 115x53 "Diamond" and "Box" ran 18px past the card. It
     shows the heading and the chosen option alone, like the stepper cards
     beside it, whose value sits centred on the card at clamp(18px, 5cqh,
     28px). Placed after the under-65px rule so the heading stays. Wider cards
     (over 3.5:1) keep the pair side by side; taller ones keep it stacked. */
  .single-value {
    display: none;
  }

  .toggle-body {
    display: contents;
  }

  /* A short card wider than 3.5:1 (a phone held sideways) hid its heading
     under 65px, so the Grid card was the one card on the screen with no name.
     There the heading sits beside the pair, as the Word card's does. Under
     300px wide (level 3 puts a third card in the row) the pair needs all of
     it, so the card stays as it was. */
  @container toggle-card (height < 65px) and (aspect-ratio > 3.5) and (width >= 300px) {
    .toggle-body {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: clamp(4px, 1.5cqi, 8px);
      width: 100%;
      height: 100%;
    }

    .card-header-wrapper {
      display: block;
      flex: none;
      width: auto;
    }

    /* The header measures nothing of its own (an inline-size container), so
       it sizes to its word here; side padding off, as on the Word card. */
    .card-header-wrapper :global(.card-header-container) {
      container-type: normal;
      width: auto;
    }

    .card-header-wrapper :global(.card-header) {
      padding-inline: clamp(6px, 3cqi, 12px) 0;
      width: auto;
    }

    .card-header-wrapper :global(.card-title) {
      flex: none;
      overflow: visible;
    }

    .toggle-options {
      flex: 1 1 auto;
      min-width: 0;
      align-self: stretch;
    }
  }

  @container toggle-card (height < 70px) and (aspect-ratio <= 3.5) {
    .card-header-wrapper {
      display: block;
    }

    .toggle-options {
      display: none;
    }

    .single-value {
      position: absolute;
      top: 50%;
      left: 4px;
      right: 4px;
      z-index: 2;
      display: flex;
      justify-content: center;
      transform: translateY(-50%);
      pointer-events: none;
    }

    .single-value > :global(.crossfade) {
      max-width: 100%;
    }
  }

  .value-fit {
    display: flex;
    justify-content: center;
    min-width: 0;
    max-width: 100%;
  }

  .value-fit:global(.cramped) :global(.option-icon) {
    display: none;
  }

  /* Accessibility: Respect user's motion preferences (WCAG AAA) */
  @media (prefers-reduced-motion: reduce) {
    .toggle-card {
      animation: none;
    }
  }
</style>
