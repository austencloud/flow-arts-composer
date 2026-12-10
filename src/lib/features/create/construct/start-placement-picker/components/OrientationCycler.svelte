<!--
OrientationCycler.svelte - Hybrid orientation selector
Three touch targets: left arrow cycles back, right arrow cycles forward, and the
center label opens an anchored popover with all four orientations.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Orientation } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import { Popover } from "bits-ui";
  import { popIn } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";

  interface Props {
    orientation: Orientation;
    onOrientationChange: (orientation: Orientation) => void;
    color?: "blue" | "red";
    centered?: boolean;
    /** Opt in to the four compound orientations between the radial and
     * tangential axes. Construct keeps its existing four-option default. */
    allowInterradial?: boolean;
    /** Name the hand (Left / Right) above the orientation. For a pair of
     * cyclers with no label of their own, which otherwise differ only by
     * colour (and not at all in high-contrast mode). */
    showSide?: boolean;
  }

  const {
    orientation,
    onOrientationChange,
    color,
    centered = false,
    allowInterradial = false,
    showSide = false,
  }: Props = $props();

  interface OrientationOption {
    value: Orientation;
    label: string;
    icon: string;
    hint: string;
    iconRotation?: number;
  }

  const RADIAL_CYCLE_ORDER: Orientation[] = [
    Orientation.IN,
    Orientation.CLOCK,
    Orientation.OUT,
    Orientation.COUNTER,
  ];

  const INTERRADIAL_CYCLE_ORDER: Orientation[] = [
    Orientation.IN,
    Orientation.CLOCK_IN,
    Orientation.CLOCK,
    Orientation.CLOCK_OUT,
    Orientation.OUT,
    Orientation.COUNTER_OUT,
    Orientation.COUNTER,
    Orientation.COUNTER_IN,
  ];

  const CENTER_CYCLE_ORDER: Orientation[] = [
    Orientation.CENTER_N,
    Orientation.CENTER_NW,
    Orientation.CENTER_W,
    Orientation.CENTER_SW,
    Orientation.CENTER_S,
    Orientation.CENTER_SE,
    Orientation.CENTER_E,
    Orientation.CENTER_NE,
  ];

  const RADIAL_ORIENTATIONS: OrientationOption[] = [
    {
      value: Orientation.IN,
      label: "In",
      icon: "fa-compress-arrows-alt",
      hint: "Toward center",
    },
    {
      value: Orientation.CLOCK,
      label: "Clock",
      icon: "fa-redo",
      hint: "Clockwise",
    },
    {
      value: Orientation.OUT,
      label: "Out",
      icon: "fa-expand-arrows-alt",
      hint: "Away from center",
    },
    {
      value: Orientation.COUNTER,
      label: "Counter",
      icon: "fa-undo",
      hint: "Counterclockwise",
    },
  ];

  const INTERRADIAL_ORIENTATIONS: OrientationOption[] = [
    RADIAL_ORIENTATIONS[0]!,
    {
      value: Orientation.CLOCK_IN,
      label: "Clock-in",
      icon: "fa-location-arrow",
      hint: "Between in and clock",
    },
    RADIAL_ORIENTATIONS[1]!,
    {
      value: Orientation.CLOCK_OUT,
      label: "Clock-out",
      icon: "fa-location-arrow",
      hint: "Between clock and out",
    },
    RADIAL_ORIENTATIONS[2]!,
    {
      value: Orientation.COUNTER_OUT,
      label: "Counter-out",
      icon: "fa-location-arrow",
      hint: "Between out and counter",
    },
    RADIAL_ORIENTATIONS[3]!,
    {
      value: Orientation.COUNTER_IN,
      label: "Counter-in",
      icon: "fa-location-arrow",
      hint: "Between counter and in",
    },
  ];

  const CENTER_ORIENTATIONS: OrientationOption[] = [
    {
      value: Orientation.CENTER_N,
      label: "North",
      icon: "fa-arrow-up",
      hint: "Aim north",
    },
    {
      value: Orientation.CENTER_NE,
      label: "Northeast",
      icon: "fa-arrow-up",
      hint: "Aim northeast",
      iconRotation: 45,
    },
    {
      value: Orientation.CENTER_E,
      label: "East",
      icon: "fa-arrow-up",
      hint: "Aim east",
      iconRotation: 90,
    },
    {
      value: Orientation.CENTER_SE,
      label: "Southeast",
      icon: "fa-arrow-up",
      hint: "Aim southeast",
      iconRotation: 135,
    },
    {
      value: Orientation.CENTER_S,
      label: "South",
      icon: "fa-arrow-up",
      hint: "Aim south",
      iconRotation: 180,
    },
    {
      value: Orientation.CENTER_SW,
      label: "Southwest",
      icon: "fa-arrow-up",
      hint: "Aim southwest",
      iconRotation: 225,
    },
    {
      value: Orientation.CENTER_W,
      label: "West",
      icon: "fa-arrow-up",
      hint: "Aim west",
      iconRotation: 270,
    },
    {
      value: Orientation.CENTER_NW,
      label: "Northwest",
      icon: "fa-arrow-up",
      hint: "Aim northwest",
      iconRotation: 315,
    },
  ];

  const cycleOrder = $derived(
    centered
      ? CENTER_CYCLE_ORDER
      : allowInterradial
        ? INTERRADIAL_CYCLE_ORDER
        : RADIAL_CYCLE_ORDER
  );
  const orientationOptions = $derived(
    (centered
      ? CENTER_ORIENTATIONS
      : allowInterradial
        ? INTERRADIAL_ORIENTATIONS
        : RADIAL_ORIENTATIONS
    ).map((option) => ({
      ...option,
      label: t(`create_ui_orientation_${option.value}_label`),
      hint: t(`create_ui_orientation_${option.value}_hint`),
    }))
  );
  const currentDisplay = $derived(
    orientationOptions.find((option) => option.value === orientation) ??
      orientationOptions[0]!
  );

  // Left is the blue prop, right is the red one. The control itself is fully
  // tinted; the word is always in the accessible name, and on screen too
  // when the host asks for `showSide` (`chip-primitives.md`, Blue/Red prop
  // identity).
  const colorLabel = $derived(
    color === "blue"
      ? t("create_ui_left")
      : color === "red"
        ? t("create_ui_right")
        : ""
  );

  let popoverOpen = $state(false);
  // The panel mounts when it opens and leaves once its pop-out has played. A
  // closed panel kept mounted (forceMount) still positioned itself on every
  // scroll and resize, and the first positioning forced a restyle of the
  // whole page in the middle of Construct's opening.
  let panelMounted = $state(false);

  function currentIndex(): number {
    const idx = cycleOrder.indexOf(orientation);
    return idx >= 0 ? idx : 0;
  }

  function cyclePrev() {
    const idx = (currentIndex() + 1) % cycleOrder.length;
    onOrientationChange(cycleOrder[idx]!);
  }

  function cycleNext() {
    const idx = (currentIndex() - 1 + cycleOrder.length) % cycleOrder.length;
    onOrientationChange(cycleOrder[idx]!);
  }

  function handleSelect(value: Orientation) {
    onOrientationChange(value);
    popoverOpen = false;
  }
</script>

<div
  class="orientation-cycler"
  class:color-blue={color === "blue"}
  class:color-red={color === "red"}
>
  <button
    class="cycle-arrow"
    onclick={cyclePrev}
    aria-label={t("create_ui_previous_orientation", { side: colorLabel })}
  >
    <i class="fas fa-chevron-left" aria-hidden="true"></i>
  </button>

  <Popover.Root
    bind:open={popoverOpen}
    onOpenChange={(open) => {
      if (open) panelMounted = true;
    }}
  >
    <Popover.Trigger>
      {#snippet child({ props })}
        <button
          {...props}
          class="cycle-center"
          class:with-side={showSide && colorLabel !== ""}
          aria-label={t("create_ui_orientation_options", {
            side: colorLabel,
            orientation: currentDisplay.label,
          })}
        >
          {#if showSide && colorLabel !== ""}
            <span class="trigger-side">{colorLabel}</span>
          {/if}
          <span class="trigger-label">{currentDisplay.label}</span>
        </button>
      {/snippet}
    </Popover.Trigger>

    {#if panelMounted}
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={8}
          align="center"
          avoidCollisions={true}
          collisionPadding={12}
          forceMount
        >
          {#snippet child({ open, wrapperProps, props })}
            <div {...wrapperProps}>
              {#if open}
                <div
                  {...props}
                  class="orientation-popover"
                  class:color-blue={color === "blue"}
                  class:color-red={color === "red"}
                  in:popIn|global={{
                    duration: DURATION.fast,
                    start: 0.92,
                  }}
                  out:popIn={{
                    duration: DURATION.instant,
                    start: 0.95,
                  }}
                  onoutroend={() => {
                    if (!popoverOpen) panelMounted = false;
                  }}
                >
                  <div class="orientation-options">
                    {#each orientationOptions as opt (opt.value)}
                      <button
                        class="orientation-option"
                        class:selected={opt.value === orientation}
                        onclick={() => handleSelect(opt.value)}
                        aria-pressed={opt.value === orientation}
                        aria-label="{opt.label}: {opt.hint}"
                      >
                        <i
                          class="fas {opt.icon}"
                          style:transform={opt.iconRotation === undefined
                            ? undefined
                            : `rotate(${opt.iconRotation}deg)`}
                          aria-hidden="true"
                        ></i>
                        <div class="option-text">
                          <span class="option-label">{opt.label}</span>
                          <span class="option-hint">{opt.hint}</span>
                        </div>
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          {/snippet}
        </Popover.Content>
      </Popover.Portal>
    {/if}
  </Popover.Root>

  <button
    class="cycle-arrow"
    onclick={cycleNext}
    aria-label={t("create_ui_next_orientation", { side: colorLabel })}
  >
    <i class="fas fa-chevron-right" aria-hidden="true"></i>
  </button>
</div>

<style>
  .orientation-cycler {
    display: flex;
    align-items: stretch;
    flex: 1;
    min-height: var(--min-touch-target, 48px);
    background: var(--theme-card-bg);
    border: 1.5px solid var(--theme-stroke);
    border-radius: 12px;
    overflow: hidden;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }

  /* The -text hand colors stay readable on the theme; the raw prop navy
     vanishes against a dark background */
  .orientation-cycler.color-blue {
    border-color: color-mix(
      in srgb,
      var(--prop-blue-text, #818cf8) 45%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--prop-blue-text, #818cf8) 8%,
      transparent
    );
  }

  .orientation-cycler.color-red {
    border-color: color-mix(
      in srgb,
      var(--prop-red-text, #f87171) 45%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--prop-red-text, #f87171) 8%,
      transparent
    );
  }

  /* Shared button reset */
  .cycle-arrow,
  .cycle-center {
    border: none;
    background: none;
    color: var(--theme-text);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    -webkit-tap-highlight-color: transparent;
    /* People tap the arrows several times fast to walk through the cycle.
       Without this a phone reads the second tap of a pair as a double-tap
       zoom gesture and drops it, so the label stops keeping up with the
       taps and the arrow feels dead. */
    touch-action: manipulation;
    transition: background var(--transition-fast);
  }

  /* Taps on the old 12px chevrons registered as dead clicks: the glyph is
     what people aim at, so it is big enough to see and hit inside the 48px
     target. */
  .cycle-arrow {
    flex: 3;
    font-size: 20px;
    opacity: 0.8;
  }

  .cycle-arrow i {
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  .cycle-center {
    flex: 4;
    gap: 8px;
    padding: 10px 4px;
    font-size: var(--font-size-min);
    font-weight: 600;
    letter-spacing: 0.3px;
    white-space: nowrap;
  }

  /* The hand's name sits over the orientation, in the hand's own colour, so
     the pair reads apart by word as well as by tint. Two short lines fit the
     44px landscape cycler as well as the 48px one. */
  .cycle-center.with-side {
    flex-direction: column;
    gap: 0;
    padding-block: 2px;
    line-height: 1.15;
  }

  .trigger-side {
    font-size: var(--font-size-compact);
    font-weight: 600;
    letter-spacing: normal;
    color: var(--theme-text-dim);
  }

  .color-blue .trigger-side {
    color: var(--prop-blue-text, #818cf8);
  }

  .color-red .trigger-side {
    color: var(--prop-red-text, #f87171);
  }

  @media (hover: hover) {
    .cycle-arrow:hover {
      background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.08));
      opacity: 1;
    }

    .cycle-center:hover {
      background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.06));
    }
  }

  .cycle-arrow:active,
  .cycle-center:active {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.12));
    transition: background var(--transition-micro);
  }

  /* The press shows on the arrow itself, not only in a faint background. */
  .cycle-arrow:active {
    background: color-mix(in srgb, var(--theme-text) 18%, transparent);
    opacity: 1;
  }

  .cycle-arrow:active i {
    transform: scale(0.85);
  }

  /* In Arabic the row mirrors and "previous" sits on the right, so each
     chevron turns to point outward, away from the word. */
  .cycle-arrow:dir(rtl) i {
    transform: scaleX(-1);
  }

  .cycle-arrow:dir(rtl):active i {
    transform: scale(-0.85, 0.85);
  }

  .cycle-arrow:focus-visible,
  .cycle-center:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: -2px;
  }

  /* In a narrow picker the 3:4:3 split left the word 57px at 360 wide, and
     "Vers l'intérieur", "Hacia dentro" and "Nach innen" ran under the
     arrows. The arrows keep a 40px target, the word gets the rest and may take
     a second line. */
  @container (max-width: 500px) {
    .cycle-arrow {
      flex: 0 0 40px;
      padding: 0;
    }

    .cycle-center {
      flex: 1 1 0;
      min-width: 0;
      padding: 8px 4px;
      white-space: normal;
      text-align: center;
      line-height: 1.1;
      hyphens: auto;
      overflow-wrap: break-word;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .cycle-arrow,
    .cycle-center,
    .cycle-arrow i {
      transition: none;
    }
  }

  /* ============================================
     Popover panel — portalled, anchored above the cycler
     ============================================ */
  .orientation-popover {
    --sheet-bg: var(--theme-panel-bg, rgba(18, 18, 28, 0.98));
    z-index: 1000;
    padding: 10px;
    background: var(--sheet-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: 14px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55);
  }

  /* The hand's color tints the whole frame, never one edge */
  .orientation-popover.color-blue {
    border-color: color-mix(
      in srgb,
      var(--prop-blue-text, #818cf8) 45%,
      var(--theme-stroke)
    );
  }

  .orientation-popover.color-red {
    border-color: color-mix(
      in srgb,
      var(--prop-red-text, #f87171) 45%,
      var(--theme-stroke)
    );
  }

  .orientation-options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .orientation-option {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    background: var(--theme-card-bg);
    border: 1.5px solid var(--theme-stroke);
    border-radius: 10px;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    min-height: var(--min-touch-target, 48px);
    transition:
      background var(--transition-fast),
      border-color var(--transition-fast);
  }

  .orientation-option i {
    font-size: 16px;
    opacity: 0.8;
    color: var(--theme-text);
    flex-shrink: 0;
  }

  .option-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
  }

  .option-label {
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    color: var(--theme-text);
  }

  .option-hint {
    font-size: var(--font-size-compact, 12px);
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.5));
    white-space: nowrap;
  }

  .orientation-popover.color-blue .orientation-option.selected {
    border-color: color-mix(
      in srgb,
      var(--prop-blue, #3b82f6) 60%,
      transparent
    );
    background: var(--prop-blue-bg, rgba(59, 130, 246, 0.15));
  }

  .orientation-popover.color-red .orientation-option.selected {
    border-color: color-mix(in srgb, var(--prop-red, #ef4444) 60%, transparent);
    background: var(--prop-red-bg, rgba(239, 68, 68, 0.15));
  }

  @media (hover: hover) {
    .orientation-option:hover:not(.selected) {
      background: var(--theme-card-hover-bg);
      border-color: var(--theme-stroke-strong);
    }
  }

  .orientation-option:active {
    transform: scale(0.98);
  }

  .orientation-option:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .orientation-option {
      transition: none;
    }

    .orientation-option:active {
      transform: none;
    }
  }
</style>
