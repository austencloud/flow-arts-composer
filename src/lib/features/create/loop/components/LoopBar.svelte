<!-- LoopBar - two lines: which LOOP is being built, and the one thing to do
     next with a dot for each of the three stages. The name is the picker for
     the kind of LOOP. Make stands in the step grid, where the repeat will be. -->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade, opaqueFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { getLoopBuilderContext } from "../context/loop-builder-context";
  import { recipeLook } from "../domain/loop-families";
  import {
    exactName,
    pickKey,
    readyKey,
    recipeName,
    resultKey,
  } from "../domain/loop-words";

  let {
    menuOpen,
    menuId,
    quiet,
    onToggleMenu,
    onReplay,
    trigger = $bindable(null),
  }: {
    menuOpen: boolean;
    menuId: string;
    /** The words stand over the steps below instead, so only the dots show.
     *  A screen reader still hears them from here. */
    quiet: boolean;
    onToggleMenu: () => void;
    /** Plays the film again while it is showing. */
    onReplay: () => void;
    trigger?: HTMLButtonElement | null;
  } = $props();

  const { state: loop } = getLoopBuilderContext();

  // Stands in a sentence where the mark itself is drawn.
  const MARK = "";
  const STAGES = [
    "create_loop_stage_start",
    "create_loop_stage_steps",
    "create_loop_stage_repeat",
  ] as const;

  /** What a kind of LOOP needs when this start can never close it. */
  const NEEDS = {
    together: "create_loop_say_needs_together",
    apart: "create_loop_say_needs_apart",
    adjacent: "create_loop_say_needs_adjacent",
    other: "create_loop_say_needs_other",
  } as const;

  const info = $derived(recipeLook(loop.recipe, loop.form));
  const icon = $derived(info.icon);
  const away = $derived(loop.view !== "tools");
  const longName = $derived(exactName(loop.recipe, loop.form));
  const shortName = $derived(recipeName(loop.recipe));

  // The name at its most exact wherever it fits: "Rotated LOOP", or a mix
  // with its fractions. Then without them, then in smaller letters, and a
  // long mix in a long language on a phone goes onto two lines. While the
  // film shows, it stays only where it clears the buttons at both ends.
  const GAP = 8;
  /** The name button's own padding and border. */
  const NAME_EDGE = 22;
  let rowWidth = $state(0);
  let backWidth = $state(0);
  let playWidth = $state(0);
  let fullWidth = $state(0);
  let shortWidth = $state(0);
  let smallWidth = $state(0);
  const fits = (width: number) =>
    rowWidth > 0 && width > 0 && width + NAME_EDGE <= rowWidth;
  const level = $derived<"full" | "short" | "small" | "wrap">(
    rowWidth === 0 || fits(fullWidth)
      ? "full"
      : fits(shortWidth)
        ? "short"
        : fits(smallWidth)
          ? "small"
          : "wrap"
  );
  const name = $derived(level === "full" ? longName : shortName);
  // Eased, so the name grows and shrinks from its middle.
  const nameWidth = $derived(
    {
      full: fullWidth,
      short: shortWidth,
      small: smallWidth,
      wrap: Math.max(0, rowWidth - NAME_EDGE),
    }[level]
  );
  const clears = $derived(
    rowWidth > 0 &&
      nameWidth + NAME_EDGE + (Math.max(backWidth, playWidth) + GAP) * 2 <=
        rowWidth
  );

  /** 0 to 2 for the stage being worked on, 3 once the LOOP is made. A LOOP that
   *  an edit has broken loses its last tick. */
  const at = $derived(
    loop.broken
      ? 2
      : ({ start: 0, steps: 1, ready: 2, made: 3 }[loop.stage] as 0 | 1 | 2 | 3)
  );
  const line = $derived.by(() => {
    if (loop.view === "compare") return t("create_loop_compare_line");
    if (loop.made)
      return loop.broken
        ? t("create_loop_done_broken")
        : t(resultKey(loop.made.recipe, loop.made.form));
    if (loop.stage === "ready" && loop.form)
      return t(readyKey(loop.recipe, loop.form));
    if (loop.stage === "start") return t("create_loop_say_start");
    if (loop.needs) return t(NEEDS[loop.needs]);
    // Steps that fit the ending but repeat themselves can't become this LOOP,
    // so "Add steps" alone would leave the person guessing why Make is off.
    if (!loop.marks)
      return t(
        loop.repeats ? "create_loop_say_repeats" : "create_loop_say_any"
      );
    if (loop.closing) return t(pickKey(loop.closers));
    if (loop.noneClose) return t("create_loop_say_none");
    if (loop.repeats) return t("create_loop_say_repeats");
    return t("create_loop_say_steps", { mark: MARK });
  });
  const parts = $derived(line.split(MARK));
  /** A LOOP put back to being steps: one tap undoes that. */
  const wayBack = $derived(!away && loop.setAside && !loop.closing);
  /** This start can never close the kind: the line says what it needs, and
   *  one button goes back to the start picker. */
  const needsStart = $derived(!away && !wayBack && loop.needs !== null);
  const showsStages = $derived(
    !wayBack && !needsStart && !away && !loop.broken && at < 3
  );
  let lineWidth = $state(0);

  function handleNameKey(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !menuOpen) return;
    event.preventDefault();
    event.stopPropagation();
    onToggleMenu();
  }
</script>

<header
  class="bar"
  class:menu-open={menuOpen}
  style:--loop-color={info.color}
  style:--loop-ink={info.ink}
  style:--loop-on={info.on}
>
  <div class="row" bind:clientWidth={rowWidth}>
    <!-- The names and the buttons, drawn out of sight, so their room is known. -->
    <span class="sizers name" aria-hidden="true">
      <span class="name-words" bind:offsetWidth={fullWidth}>
        <i class="fas {icon}"></i>
        <span>{longName}</span>
        <i class="fas fa-chevron-down chevron"></i>
      </span>
      <span class="name-words" bind:offsetWidth={shortWidth}>
        <i class="fas {icon}"></i>
        <span>{shortName}</span>
        <i class="fas fa-chevron-down chevron"></i>
      </span>
      <span class="name-words small" bind:offsetWidth={smallWidth}>
        <i class="fas {icon}"></i>
        <span>{shortName}</span>
        <i class="fas fa-chevron-down chevron"></i>
      </span>
      <span class="loop-act" bind:offsetWidth={backWidth}>
        <i class="fas fa-chevron-left"></i>
        <span>{t("common_back")}</span>
      </span>
      <span class="loop-act" bind:offsetWidth={playWidth}>
        <i class="fas fa-rotate-right"></i>
        <span>{t("create_loop_play_again")}</span>
      </span>
    </span>
    {#if away}
      <div class="back" transition:opaqueFade={{ duration: DURATION.normal }}>
        <button type="button" class="loop-act" onclick={loop.backToTools}>
          <i class="fas fa-chevron-left" aria-hidden="true"></i>
          <span>{t("common_back")}</span>
        </button>
      </div>
    {/if}
    {#if !away || (clears && loop.view === "watch")}
      <div class="title" transition:opaqueFade={{ duration: DURATION.normal }}>
        <button
          type="button"
          class="name"
          class:open={menuOpen}
          class:small={level === "small" || level === "wrap"}
          class:wrap={level === "wrap"}
          bind:this={trigger}
          onclick={onToggleMenu}
          onkeydown={handleNameKey}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          aria-label={`${t("create_loop_kind_label")}: ${longName}`}
        >
          <span
            class="name-room"
            style:width={nameWidth > 0 ? `${nameWidth}px` : null}
          >
            <Crossfade key={`${name} ${icon} ${level}`}>
              <span class="name-words">
                <i class="fas {icon}" aria-hidden="true"></i>
                <span>{name}</span>
                <i class="fas fa-chevron-down chevron" aria-hidden="true"></i>
              </span>
            </Crossfade>
          </span>
        </button>
      </div>
    {/if}

    {#if loop.view === "watch"}
      <div class="again" transition:opaqueFade={{ duration: DURATION.normal }}>
        <button type="button" class="loop-act" onclick={onReplay}>
          <i class="fas fa-rotate-right" aria-hidden="true"></i>
          <span>{t("create_loop_play_again")}</span>
        </button>
      </div>
    {/if}
  </div>

  <ol class="visually-hidden">
    {#each STAGES as stage, index (stage)}
      <li aria-current={index === at ? "step" : undefined}>{t(stage)}</li>
    {/each}
  </ol>

  <div class="say" class:hushed={menuOpen}>
    <span
      class="stages"
      class:gone={!showsStages}
      class:alone={quiet}
      aria-hidden="true"
    >
      {#each STAGES as stage, index (stage)}
        <span class="dot" class:done={index < at} class:now={index === at}
        ></span>
      {/each}
    </span>
    {#snippet lineWords()}
      {#if needsStart}
        <p class="needs-words">{line}</p>
        <button type="button" class="way" onclick={loop.changeStart}>
          <i class="fas fa-chevron-left" aria-hidden="true"></i>
          <span>{t("create_loop_change_start")}</span>
        </button>
      {:else if wayBack}
        <button type="button" class="way" onclick={loop.backToMade}>
          <i class="fas fa-chevron-left" aria-hidden="true"></i>
          <span>{t("create_loop_done_back")}</span>
        </button>
      {:else}
        <p>
          {#if loop.broken && !away}
            <span class="chip" aria-hidden="true">
              <i class="fas fa-exclamation"></i>
            </span>
          {/if}
          <span class="words"
            >{#each parts as part, index (index)}{#if index > 0}<span
                  class="mark"
                  role="img"
                  aria-label={shortName}><i class="fas {info.icon}"></i></span
                >{/if}<span>{part}</span>{/each}</span
          >
        </p>
      {/if}
    {/snippet}
    <!-- Its width is eased, so the dots slide as the words change. -->
    <div
      class="line"
      class:quiet
      style:width={quiet ? "0px" : lineWidth > 0 ? `${lineWidth}px` : null}
      aria-live="polite"
    >
      <Crossfade
        key={wayBack ? "back" : needsStart ? `needs ${line}` : line}
        mode="swap"
      >
        <!-- Words that were out of sight stay so as they leave. -->
        <div class="line-size" class:unseen={quiet} class:needs={needsStart}>
          {@render lineWords()}
        </div>
      </Crossfade>
    </div>
    <!-- The words now shown, drawn again out of sight, so the box knows their
         width. They can't be measured inside the swap: a line that comes back
         while it is still fading out (after a step, the ready line can show
         for an instant and give way) returns as it was and never measures
         again, and the box kept the width of the line that flashed. -->
    <div class="sizers" aria-hidden="true">
      <div
        class="line-size"
        class:needs={needsStart}
        bind:offsetWidth={lineWidth}
      >
        {@render lineWords()}
      </div>
    </div>
  </div>
</header>

<style>
  .bar {
    position: relative;
    z-index: 3;
    flex: none;
    box-sizing: border-box;
    padding: 0.375rem 0.75rem;
    border-bottom: 1px solid var(--theme-stroke);
  }

  /* Taps beside the buttons reach what closes the menu. */
  .bar.menu-open {
    pointer-events: none;
  }

  .menu-open button {
    pointer-events: auto;
  }

  .row {
    position: relative;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    align-items: center;
    min-height: var(--loop-tap);
  }

  .back,
  .title,
  .again {
    grid-area: 1 / 1;
    max-width: 100%;
  }

  .back {
    justify-self: start;
  }

  .title {
    justify-self: center;
  }

  .again {
    justify-self: end;
  }

  button {
    min-width: 0;
    min-height: 0;
    border: 0;
    color: var(--theme-text);
    font: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .loop-act {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: var(--loop-tap);
    padding: 0 0.875rem;
    border: 1px solid var(--theme-stroke);
    border-radius: 1.375rem;
    background: var(--theme-card-bg);
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    white-space: nowrap;
    transition: background-color var(--duration-normal) var(--ease-out);
  }

  .loop-act i {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
  }

  .name {
    position: relative;
    display: flex;
    align-items: center;
    height: var(--loop-tap);
    padding: 0 0.625rem;
    /* The name is the only way to the other kinds of LOOP. Drawn as bare
       words it read as a heading and nobody thought to press it, so it
       wears the same outline and fill as the buttons beside it. */
    border: 1px solid var(--theme-stroke);
    border-radius: 1.375rem;
    background: var(--theme-card-bg);
    font-size: var(--font-size-base, 16px);
    font-weight: 650;
    white-space: nowrap;
    transition:
      background-color var(--duration-normal) var(--ease-out),
      border-color var(--duration-normal) var(--ease-out);
  }

  /* A long mix: smaller letters, and on two balanced lines if need be. Two
     lines of the small size still sit inside the button's height. */
  .name.small,
  .name-words.small {
    font-size: var(--font-size-min, 14px);
  }

  .name.wrap {
    white-space: normal;
  }

  .name.wrap .name-words {
    line-height: 1.15;
    text-align: center;
    text-wrap: balance;
  }

  .name.open {
    border-color: var(--theme-stroke);
    background: var(--theme-card-hover-bg);
  }

  .sizers {
    position: absolute;
    inset-inline-start: 0;
    top: 0;
    display: grid;
    justify-items: start;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
  }

  .name-room {
    display: flex;
    transition: width var(--duration-normal) var(--ease-in-out);
  }

  .name-words {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }

  .name-words i {
    color: var(--loop-ink);
  }

  .name-words .chevron {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    transition: rotate var(--duration-emphasis) var(--ease-in-out);
  }

  .name.open .chevron {
    rotate: 180deg;
  }

  .say {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 1.75rem;
    transition: opacity var(--duration-fast) var(--ease-out);
  }

  .say.hushed {
    opacity: 0;
  }

  /* One dot for each stage: behind you, where you are, still to come. */
  .stages {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.1875rem;
    width: 2rem;
    margin-inline-end: 0.5rem;
    overflow: hidden;
    transition:
      width var(--duration-emphasis) var(--ease-in-out),
      margin var(--duration-emphasis) var(--ease-in-out),
      opacity var(--duration-normal) var(--ease-out);
  }

  .stages.gone {
    width: 0;
    margin: 0;
    opacity: 0;
  }

  .stages.alone {
    margin: 0;
  }

  .dot {
    flex: none;
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 0.1875rem;
    background: color-mix(in srgb, var(--theme-text) 28%, transparent);
    transition:
      width var(--duration-emphasis) var(--ease-in-out),
      background-color var(--duration-normal) var(--ease-out);
  }

  .dot.done,
  .dot.now {
    background: var(--loop-ink);
  }

  .dot.now {
    width: 0.875rem;
  }

  .line {
    display: grid;
    min-width: 0;
    transition:
      width var(--duration-emphasis) var(--ease-in-out),
      opacity var(--duration-fast) var(--ease-out);
  }

  .line.quiet {
    overflow: hidden;
    opacity: 0;
  }

  .line-size {
    width: max-content;
  }

  .unseen {
    opacity: 0;
  }

  /* The words and the way back to the start picker on one row where they
     fit; on a phone the button goes under the words, and long words wrap
     onto two balanced lines inside the bar. */
  .line-size.needs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.25rem 0.75rem;
    max-width: calc(100cqi - 1.5rem);
    padding-block: 0.125rem;
  }

  .needs-words {
    display: block;
    line-height: 1.35;
    white-space: normal;
    text-align: center;
    text-wrap: balance;
  }

  .needs .way {
    margin-inline: 0;
  }

  p {
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    line-height: 1.75rem;
    white-space: nowrap;
  }

  /* Laid out as a row so the mark sits on the middle of the words and never
     makes the line taller. */
  .words {
    display: inline-flex;
    align-items: center;
    white-space: pre;
  }

  .way {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    height: 1.75rem;
    margin-inline: auto;
    padding: 0 0.75rem;
    border: 1px solid var(--theme-stroke);
    border-radius: 0.875rem;
    background: var(--theme-card-bg);
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    white-space: nowrap;
  }

  /* Easier to hit than it looks. */
  .way::after {
    position: absolute;
    inset: -0.375rem 0;
    content: "";
  }

  .way i {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
  }

  .chip,
  .mark {
    display: inline-grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    border-radius: 50%;
    font-weight: 700;
    line-height: 1;
  }

  .chip {
    width: 1.375rem;
    height: 1.375rem;
    margin-inline-end: 0.5rem;
    background: var(--semantic-warning, #f59e0b);
    color: #0b0f17;
    font-size: var(--font-size-compact, 12px);
  }

  .mark {
    width: 1.25em;
    height: 1.25em;
    margin-inline: 0.0625em;
    background: var(--loop-color);
    color: var(--loop-on);
  }

  .mark i {
    font-size: 60%;
  }

  /* A wide panel has room for the next size up of each. */
  @container loop (min-width: 40rem) {
    .name {
      font-size: var(--font-size-xl, 20px);
    }

    p {
      font-size: var(--font-size-base, 16px);
    }
  }

  button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .way:hover,
    .loop-act:hover,
    .name:hover {
      background: var(--theme-card-hover-bg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron,
    .name,
    .name-room,
    .loop-act,
    .stages,
    .dot,
    .line,
    .say {
      transition: none;
    }
  }
</style>
