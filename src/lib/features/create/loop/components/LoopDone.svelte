<!-- LoopDone - the end of the road: says the LOOP is made and what can be done
     with it. It stands where the step list was, so a made LOOP never looks like
     one more step to add. -->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { untrack } from "svelte";
  import { getLoopBuilderContext } from "../context/loop-builder-context";
  import { recipeLook } from "../domain/loop-families";

  let {
    compact = false,
    need = $bindable(0),
  }: {
    /** The stacked phone tier's form: news in one row, the three buttons in
     *  a row, sized from the width alone. */
    compact?: boolean;
    /** The compact form's height, padding included, measured from what it
     *  shows. On a phone the tool panel asks for no more. Zero otherwise. */
    need?: number;
  } = $props();

  const { state: loop } = getLoopBuilderContext();
  const info = $derived(recipeLook(loop.recipe, loop.form));

  let fitHeight = $state(0);
  let padding = $state(0);
  $effect(() => {
    need = compact && fitHeight > 0 ? Math.ceil(fitHeight + padding) : 0;
  });
  $effect(() => () => (need = 0));

  function measurePadding(node: HTMLElement): void {
    const style = getComputedStyle(node);
    padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  }

  // The button that led here is on its way out, so keyboard and screen reader
  // land on the news. Make stands in the step grid, outside this panel, so
  // the LOOP says when a press of Make brought the news. A LOOP that shows
  // again after a reload, Undo or a visit to another tab leaves focus alone.
  function land(node: HTMLElement): void {
    const fromMake = untrack(() => loop.takeMadeNews());
    if (fromMake || document.activeElement?.closest(".workbench")) {
      node.focus({ preventScroll: true });
    }
  }
</script>

<section
  class="done"
  class:compact
  style:--loop-color={info.color}
  style:--loop-ink={info.ink}
  style:--loop-on={info.on}
  {@attach measurePadding}
>
  <div class="fit" bind:offsetHeight={fitHeight}>
    <div class="news">
      <Crossfade key={loop.broken} mode="swap">
        {#if loop.broken}
          <div class="lines">
            <span class="badge broken" aria-hidden="true">
              <i class="fas fa-exclamation"></i>
            </span>
            <h2>{t("create_loop_say_broken")}</h2>
            <!-- In the compact form the hint under the buttons is the one
                 read aloud. -->
            <p aria-hidden={compact ? "true" : undefined}>
              {t("create_loop_done_turns")}
            </p>
          </div>
        {:else}
          <div class="lines">
            <span class="badge" aria-hidden="true">
              <i class="fas fa-check"></i>
            </span>
            <h2 tabindex="-1" {@attach land}>{t("create_loop_done_title")}</h2>
            <p>{t("create_loop_done_line")}</p>
          </div>
        {/if}
      </Crossfade>
    </div>

    <div class="acts">
      <button type="button" class="act first" onclick={loop.watch}>
        <i class="fas fa-play" aria-hidden="true"></i>
        <span>{t("create_loop_watch")}</span>
      </button>
      <button type="button" class="act" onclick={() => void loop.compareAll()}>
        <i class="fas fa-table-list" aria-hidden="true"></i>
        <span>{t("create_loop_compare")}</span>
      </button>
      <button type="button" class="act" onclick={loop.addMore}>
        <i class="fas fa-plus" aria-hidden="true"></i>
        <span>{t("create_loop_done_more")}</span>
      </button>
    </div>

    <p
      class="turns"
      class:said={loop.broken}
      aria-hidden={!compact && loop.broken ? "true" : undefined}
    >
      {t("create_loop_done_turns")}
    </p>
  </div>
</section>

<style>
  .done {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    height: 100%;
    padding: 0.75rem;
    text-align: center;
  }

  .fit {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: clamp(0.75rem, 3cqb, 1.5rem);
    width: 100%;
  }

  .news {
    max-width: 100%;
  }

  .lines {
    display: grid;
    justify-items: center;
    gap: 0.25rem;
  }

  .badge {
    display: grid;
    width: clamp(2rem, 8cqb, 3.5rem);
    aspect-ratio: 1;
    margin-bottom: 0.25rem;
    place-items: center;
    border-radius: 50%;
    background: var(--loop-color);
    color: var(--loop-on);
    font-size: clamp(
      var(--font-size-min, 14px),
      3.4cqb,
      var(--font-size-2xl, 24px)
    );
  }

  .badge.broken {
    background: var(--semantic-warning, #f59e0b);
    color: #0b0f17;
  }

  h2,
  p {
    margin: 0;
  }

  h2 {
    font-size: var(--font-size-lg, 18px);
    font-weight: 650;
    line-height: 1.25;
    text-wrap: balance;
    outline: none;
  }

  .lines p {
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    line-height: 1.35;
    text-wrap: balance;
  }

  .acts {
    display: grid;
    gap: 0.5rem;
    width: min(20rem, 100%);
  }

  .act {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.625rem;
    min-width: 0;
    min-height: var(--loop-tap);
    padding: 0 1rem;
    border: 1px solid var(--theme-stroke);
    border-radius: 1.375rem;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    font: inherit;
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-out);
    -webkit-tap-highlight-color: transparent;
  }

  .act i {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
  }

  .act.first {
    border-color: var(--loop-ink);
  }

  .act.first i {
    color: var(--loop-ink);
  }

  .turns {
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    text-wrap: balance;
    transition: opacity var(--duration-normal) var(--ease-standard);
  }

  /* A broken LOOP says this line up with the news. It keeps its place here so
     the buttons stay where they are. */
  .turns.said {
    opacity: 0;
  }

  @container loop (min-width: 40rem) {
    .done:not(.compact) h2 {
      font-size: var(--font-size-2xl, 24px);
    }

    .done:not(.compact) .lines p {
      font-size: var(--font-size-base, 16px);
    }
  }

  /* A wide panel: the three side by side. */
  @container loop (min-width: 44rem) {
    .done:not(.compact) .acts {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      width: min(44rem, 100%);
    }
  }

  /* A phone on its side: the words alone, then the buttons. */
  @container loop (max-height: 20rem) {
    .done:not(.compact) {
      padding-block: 0.375rem;
    }

    .done:not(.compact) .fit {
      gap: 0.5rem;
    }

    .done:not(.compact) .badge,
    .done:not(.compact) .turns {
      display: none;
    }
  }

  /* The stacked phone tier: the made LOOP in the grid is the picture that
     matters, so this panel stays small. The news in one row, the three
     buttons in one row, the hint under them. Nothing here is sized from the
     panel's height, because there the panel's height follows this content. */
  .compact .fit {
    gap: 0.625rem;
  }

  .compact .lines {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
  }

  .compact .badge {
    flex: none;
    width: 1.5rem;
    margin-bottom: 0;
    font-size: var(--font-size-min, 14px);
  }

  .compact .lines p {
    display: none;
  }

  .compact .acts {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: min(28rem, 100%);
  }

  .compact .act {
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem 0.25rem;
    border-radius: 0.875rem;
    line-height: 1.2;
  }

  .compact .act span {
    max-width: 100%;
    overflow-wrap: break-word;
    text-wrap: balance;
  }

  .compact .act i {
    font-size: var(--font-size-base, 16px);
  }

  .compact .turns {
    line-height: 1.35;
  }

  /* The hint is read aloud in this form, so a broken LOOP keeps it. */
  .compact .turns.said {
    opacity: 1;
  }

  /* A short phone: the buttons give up their icons and the panel its spare
     padding, so a made LOOP's rows fit above it. The viewport's height decides,
     never the panel's, since the panel's height follows this content. */
  @media (max-height: 640px) {
    .compact {
      padding-block: 0.5rem;
    }

    .compact .fit {
      gap: 0.375rem;
    }

    .compact .act {
      padding-block: 0.25rem;
    }

    .compact .act i {
      display: none;
    }
  }

  .act:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .act:hover {
      background: var(--theme-card-hover-bg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .act,
    .turns {
      transition: none;
    }
  }
</style>
