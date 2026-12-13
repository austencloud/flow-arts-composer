<script lang="ts" generics="T extends string">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { popIn } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { onDestroy, type Snippet } from "svelte";
  import { opaqueFade } from "#lib/shared/transitions/motion.js";
  import type { PropBuildPreviewOption } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";

  interface Props {
    label?: string;
    value: T;
    options: readonly PropBuildPreviewOption<T>[];
    onchange: (value: T) => void;
    density?: "primary" | "secondary";
    /** Compact fan rails use measured artwork scaling; ordinary 8:3 pickers
     * keep the source framing so their previews never crop. */
    useImageScale?: boolean;
    /**
     * Name the maker under each look. Every card reserves the second line so
     * the house builds sit level with the credited ones.
     */
    showCredit?: boolean;
    /**
     * A bounded host hands the picker its height: the cards stack and share
     * it instead of stopping at the render's 8:3 shape.
     */
    fill?: boolean;
    /**
     * Draws a tile's picture in place of the render, so a host can show the
     * prop the way its own view will draw it. Without one, the render shows.
     */
    preview?: Snippet<[PropBuildPreviewOption<T>]>;
  }

  let {
    label,
    value,
    options,
    onchange,
    density = "primary",
    useImageScale = false,
    showCredit = false,
    fill = false,
    preview,
  }: Props = $props();

  // A look waiting on its maker is shown but never chosen: no click, tap or
  // arrow key reaches it.
  const anyWaiting = $derived(options.some((o) => o.waitingOnMaker));

  function optionAriaLabel(option: PropBuildPreviewOption<T>): string {
    const base = option.designCredit
      ? t("prop_build_picker_design_credit_aria", {
          label: option.label,
          name: option.designCredit.originator,
        })
      : option.label;
    return option.waitingOnMaker
      ? `${base}. ${t("prop_build_picker_waiting_note")}`
      : base;
  }

  // A tap on a waiting look still answers: it says who the look waits on
  // and, when the maker has a page, links to it. On a phone rail the note
  // under the grid is hidden, and a silent tap read as broken (one visitor
  // tapped Lotus Fire seven times in 27 s, 2026-12-11).
  const WAITING_TAP_NOTE_MS = 6000;
  let tappedWaiting = $state<PropBuildPreviewOption<T> | null>(null);
  let tappedWaitingTimer: ReturnType<typeof setTimeout> | undefined;
  // Where the note sits: just under the tapped tile, or just over its bottom
  // edge when the tile is on the last row. A note at the foot of the list can
  // sit below the fold of a short in-app browser.
  let noteTop = $state(0);
  let noteAbove = $state(false);
  const NOTE_ROOM_PX = 120;

  function placeWaitingNote(tile: HTMLElement | null): void {
    const picker = tile?.closest<HTMLElement>(".picker");
    if (!tile || !picker) return;
    const tileBottom = tile.offsetTop + tile.offsetHeight;
    noteAbove = tileBottom + 6 + NOTE_ROOM_PX > picker.offsetHeight;
    noteTop = noteAbove ? tileBottom - 6 : tileBottom + 6;
  }

  function showWaitingNote(option: PropBuildPreviewOption<T> | null): void {
    clearTimeout(tappedWaitingTimer);
    tappedWaiting = option;
    if (option) {
      tappedWaitingTimer = setTimeout(
        () => (tappedWaiting = null),
        WAITING_TAP_NOTE_MS
      );
    }
  }
  onDestroy(() => clearTimeout(tappedWaitingTimer));

  function choose(option: PropBuildPreviewOption<T>, tile?: HTMLElement): void {
    if (option.waitingOnMaker) {
      placeWaitingNote(tile ?? null);
      showWaitingNote(option);
      return;
    }
    showWaitingNote(null);
    onchange(option.id);
  }

  /** The next choosable index from `from`, stepping by `step`, or null. */
  function stepChoosable(from: number, step: 1 | -1): number | null {
    for (let i = 1; i <= options.length; i++) {
      const index = (from + step * i + options.length * 2) % options.length;
      if (!options[index]?.waitingOnMaker) return index;
    }
    return null;
  }

  function moveSelection(event: KeyboardEvent, index: number): void {
    let nextIndex: number | null = null;

    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = stepChoosable(index, 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = stepChoosable(index, -1);
    } else if (event.key === "Home") {
      nextIndex = stepChoosable(-1, 1);
    } else if (event.key === "End") {
      nextIndex = stepChoosable(options.length, -1);
    } else {
      return;
    }

    event.preventDefault();
    if (nextIndex === null) return;
    const option = options[nextIndex];
    if (!option || option.waitingOnMaker) return;

    onchange(option.id);
    const group = (event.currentTarget as HTMLElement).closest(
      '[role="radiogroup"]'
    );
    const buttons =
      group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[nextIndex]?.focus();
  }
</script>

<section
  class="picker"
  class:secondary={density === "secondary"}
  class:headingless={!label}
  class:fill
>
  {#if label}
    <div class="picker-heading">
      <span class="picker-label">{label}</span>
    </div>
  {/if}

  <div
    class="option-grid"
    role="radiogroup"
    aria-label={label ?? t("prop_build_picker_options")}
  >
    {#each options as option, index (option.id)}
      <button
        type="button"
        class="option"
        class:selected={value === option.id}
        class:waiting={option.waitingOnMaker}
        role="radio"
        aria-checked={value === option.id}
        aria-disabled={option.waitingOnMaker ? "true" : undefined}
        aria-label={optionAriaLabel(option)}
        title={option.designCredit
          ? t("prop_build_picker_design_credit_title", {
              name: option.designCredit.originator,
            })
          : undefined}
        tabindex={value === option.id ? 0 : -1}
        onclick={(event) => choose(option, event.currentTarget)}
        onkeydown={(event) => moveSelection(event, index)}
      >
        <span class="preview-frame">
          <Crossfade key={option.image} duration={DURATION.normal} fill>
            {#if preview && !option.waitingOnMaker}
              <!-- The app cannot draw a waiting look on the canvas, so its
                   tile keeps the rendered picture. -->
              {@render preview(option)}
            {:else if option.crop}
              <!-- Draw only the painted window, fitted and centred, so a
                   grip-centred capture is not half empty margin. -->
              <svg
                class="preview-art cropped"
                viewBox="{option.crop.x} {option.crop.y} {option.crop
                  .width} {option.crop.height}"
                preserveAspectRatio="xMidYMid meet"
                aria-hidden="true"
                style:--preview-scale={useImageScale
                  ? (option.imageScale ?? 1)
                  : 1}
              >
                <image
                  href={option.image}
                  width={option.crop.imageWidth}
                  height={option.crop.imageHeight}
                />
              </svg>
            {:else}
              <img
                class="preview-art"
                src={option.image}
                alt=""
                draggable="false"
                style:--preview-scale={useImageScale
                  ? (option.imageScale ?? 1)
                  : 1}
              />
            {/if}
          </Crossfade>
        </span>
        <span class="option-label" class:with-credit={showCredit}>
          {#if showCredit}
            <span class="option-name">{option.label}</span>
            {#if option.designCredit}
              <span class="option-credit">{option.designCredit.originator}</span
              >
            {/if}
          {:else}
            {option.label}
          {/if}
        </span>
        {#if option.waitingOnMaker}
          <i class="fas fa-clock waiting-mark" aria-hidden="true"></i>
        {/if}
        {#if value === option.id}
          <span
            class="selected-badge"
            aria-hidden="true"
            transition:popIn={{ duration: DURATION.fast, start: 0.72 }}>✓</span
          >
        {/if}
      </button>
    {/each}
  </div>
  {#if tappedWaiting}
    <div
      class="waiting-tap-note"
      role="status"
      class:above={noteAbove}
      style:top="{noteTop}px"
      transition:opaqueFade={{ duration: DURATION.fast }}
    >
      <i class="fas fa-clock" aria-hidden="true"></i>
      <span class="waiting-tap-words">
        {tappedWaiting.designCredit
          ? t("prop_build_picker_waiting_on_maker", {
              name: tappedWaiting.designCredit.originator,
            })
          : t("prop_build_picker_waiting_note")}
      </span>
      {#if tappedWaiting.designCredit?.sourceUrl}
        <a
          class="waiting-tap-link"
          href={tappedWaiting.designCredit.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          >{t("prop_build_picker_visit_maker", {
            name: tappedWaiting.designCredit.originator,
          })}<i class="fas fa-arrow-up-right-from-square" aria-hidden="true"
          ></i></a
        >
      {/if}
    </div>
  {/if}
  {#if anyWaiting}
    <p class="waiting-note">
      <i class="fas fa-clock" aria-hidden="true"></i>
      {t("prop_build_picker_waiting_note")}
    </p>
  {/if}
</section>

<style>
  /*
    Deliberately NOT a container itself. Container-relative units resolve
    against the nearest ancestor container, so declaring one here would size
    every build card against its own width -- a 600px card and a 300px card
    would both land on the same 14px label. Sizes below ramp against the
    picker as a whole, which is the thing that actually differs between an
    inspector panel and a 4K review deck.
  */
  .picker {
    position: relative;
    min-width: 0;
  }

  /* Laid over the grid right by the tapped tile, so a phone rail with no
     spare row, or a short in-app browser, still shows it where the eye is. */
  .waiting-tap-note {
    position: absolute;
    inset-inline: 8px;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px 12px;
    padding: 10px 14px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: var(--settings-border-radius-lg, 16px);
    background: #0b0d18;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    color: rgba(255, 255, 255, 0.86);
    font-size: var(--font-size-compact, 13px);
    line-height: 1.3;
    text-align: center;
  }

  .waiting-tap-note.above {
    transform: translateY(-100%);
  }

  .waiting-tap-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    color: white;
    font-weight: 650;
    text-decoration: none;
  }

  .waiting-tap-link i {
    opacity: 0.8;
  }

  .picker-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
    margin-bottom: 7px;
  }

  .picker-label {
    display: block;
    flex: 0 0 auto;
    color: rgba(255, 255, 255, 0.58);
    /* Ramps with the container instead of stepping at a breakpoint, so a
       3840px review deck and a 300px inspector panel are the same design at
       two sizes rather than two designs. */
    font-size: clamp(12px, 0.5cqi, 18px);
    font-weight: 750;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .option-grid {
    display: grid;
    grid-template-columns: repeat(var(--build-option-count, 3), minmax(0, 1fr));
    gap: clamp(8px, 1.1cqi, 12px);
    min-width: 0;
  }

  .option {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-width: 0;
    min-height: 44px;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--prop-picker-stroke);
    border-radius: var(--settings-border-radius-lg, 16px);
    background: #070911;
    color: rgba(255, 255, 255, 0.8);
    cursor: pointer;
    transition:
      transform var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      box-shadow var(--duration-fast) var(--ease-standard);
  }

  .preview-frame {
    position: relative;
    display: grid;
    place-items: center;
    /* Every render is 640x240, so the frame takes the image's own shape and
       the picture fills the card exactly at any width -- a guessed height
       stranded a small image inside a wide black bar. `width: 100%` is load
       bearing: without a definite width, a min-height would drive the ratio
       backwards and blow the frame out past the card, cropping the render. */
    aspect-ratio: 8 / 3;
    width: 100%;
    overflow: hidden;
    /* Flat, and exactly the colour the renders were captured on. */
    background: #070911;
  }

  /*
    A folded phone in landscape is 960x412: wide, with almost no vertical
    budget, and the host caps its panel around 240px. Full-height previews
    there push the prop grid below the fold of the panel's own scroller, so
    the picture is what yields -- the labels and the grid do not.
  */
  @media (max-height: 560px) {
    .preview-frame {
      aspect-ratio: auto;
      height: 54px;
      min-height: 0;
    }
  }

  .preview-art {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
    transform: scale(var(--preview-scale));
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  /* A crop ends at the painted edge; keep the art off the card's border. */
  .preview-art.cropped {
    inset: 8% 7%;
    width: 86%;
    height: 84%;
  }

  .preview-frame :global(.crossfade) {
    position: absolute;
    inset: 0;
  }

  .option-label {
    z-index: 1;
    display: flex;
    align-items: center;
    min-height: clamp(36px, 1.5cqi, 54px);
    padding: clamp(8px, 0.42cqi, 14px) clamp(12px, 0.62cqi, 22px);
    overflow: hidden;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(3, 4, 9, 0.96);
    font-size: clamp(14px, 0.62cqi, 24px);
    font-weight: 760;
    line-height: 1.2;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  .option-label.with-credit {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    /* Two lines' worth even when a house build has no maker to name. */
    min-height: calc(2.6em + 2 * clamp(8px, 0.42cqi, 14px));
    white-space: normal;
  }

  .option-name,
  .option-credit {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .option-credit {
    color: rgba(255, 255, 255, 0.46);
    font-size: 0.78em;
    font-weight: 640;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    transition: color var(--duration-fast) var(--ease-standard);
  }

  .option.selected .option-credit {
    color: color-mix(in srgb, var(--prop-picker-accent) 62%, white);
  }

  .option.selected {
    border-color: color-mix(in srgb, var(--prop-picker-accent) 82%, white);
    color: #fff;
    box-shadow:
      0 9px 24px color-mix(in srgb, var(--prop-picker-accent) 24%, transparent),
      inset 0 0 0 2px
        color-mix(in srgb, var(--prop-picker-accent) 46%, transparent);
  }

  .option.selected .option-label {
    border-top-color: color-mix(
      in srgb,
      var(--prop-picker-accent) 24%,
      transparent
    );
    background: color-mix(in srgb, var(--prop-picker-accent) 11%, #030409);
  }

  .selected-badge {
    position: absolute;
    top: 9px;
    right: 9px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: clamp(22px, 0.95cqi, 34px);
    height: clamp(22px, 0.95cqi, 34px);
    border: 1px solid color-mix(in srgb, var(--prop-picker-accent) 70%, white);
    border-radius: 50%;
    background: color-mix(in srgb, var(--prop-picker-accent) 82%, #090b13);
    box-shadow: 0 0 14px
      color-mix(in srgb, var(--prop-picker-accent) 74%, transparent);
    color: #fff;
    font-size: clamp(13px, 0.56cqi, 20px);
    font-weight: 900;
    line-height: 1;
  }

  .option:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--prop-picker-accent) 72%, white);
    outline-offset: 2px;
  }

  .option:not(.waiting):active {
    transform: translateY(0) scale(0.985);
  }

  /* Waiting on the maker: dimmed and flat, with a clock so it never reads as
     merely paler. No lift and no ring; a tap only brings up the note. */
  .option.waiting {
    cursor: default;
    border-style: dashed;
  }

  .option.waiting .preview-frame,
  .option.waiting .option-label {
    opacity: 0.42;
    filter: saturate(0.55);
  }

  .option.waiting:active {
    transform: none;
  }

  .waiting-mark {
    position: absolute;
    top: 9px;
    right: 9px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: clamp(22px, 0.95cqi, 34px);
    height: clamp(22px, 0.95cqi, 34px);
    border-radius: 50%;
    background: rgba(3, 4, 9, 0.82);
    color: rgba(255, 255, 255, 0.78);
    font-size: var(--font-size-compact, 12px);
    pointer-events: none;
  }

  .waiting-note {
    flex: none;
    margin: 8px 0 0;
    color: rgba(255, 255, 255, 0.62);
    font-size: var(--font-size-compact, 12px);
    line-height: 1.3;
  }

  .waiting-note i {
    margin-inline-end: 4px;
  }

  @media (hover: hover) and (pointer: fine) {
    .option:not(.waiting):hover {
      border-color: color-mix(in srgb, var(--prop-picker-accent) 54%, white);
      transform: translateY(-2px);
    }

    .option:not(.waiting):hover .preview-art {
      transform: scale(calc(var(--preview-scale) * 1.04));
    }
  }

  .picker.secondary .option-grid {
    --build-option-count: 2;
  }

  /* Modifiers are deliberately quieter than the primary build choice. The
     check stays unambiguous, but the card no longer competes with Build for
     the strongest accent treatment. */
  .picker.secondary .option.selected {
    border-color: color-mix(in srgb, var(--prop-picker-accent) 44%, white);
    box-shadow:
      0 6px 18px color-mix(in srgb, var(--prop-picker-accent) 14%, transparent),
      inset 0 0 0 1px
        color-mix(in srgb, var(--prop-picker-accent) 28%, transparent);
  }

  .picker.secondary .option.selected .option-label {
    border-top-color: color-mix(
      in srgb,
      var(--prop-picker-accent) 16%,
      transparent
    );
    background: color-mix(in srgb, var(--prop-picker-accent) 6%, #030409);
  }

  .picker.secondary .selected-badge {
    width: clamp(19px, 0.78cqi, 28px);
    height: clamp(19px, 0.78cqi, 28px);
    border-color: color-mix(in srgb, var(--prop-picker-accent) 42%, white);
    background: color-mix(in srgb, var(--prop-picker-accent) 46%, #090b13);
    box-shadow: 0 0 9px
      color-mix(in srgb, var(--prop-picker-accent) 34%, transparent);
    font-size: clamp(11px, 0.46cqi, 16px);
  }

  /* Fill: the cards stack and split the host's height. Props are long and
     flat, so a full-width card frames them larger than a tall half-width one.
     The render keeps its own shape inside the taller frame (the frame is the
     capture colour); rows stop at a readable floor and the host scrolls. */
  .picker.fill {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .picker.fill .option-grid {
    flex: 1;
    min-height: 0;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: minmax(7rem, 1fr);
  }

  .picker.fill .preview-frame {
    aspect-ratio: auto;
    height: auto;
    min-height: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .option,
    .option-label,
    .option-credit,
    .preview-art {
      transition: none;
    }
  }
</style>
