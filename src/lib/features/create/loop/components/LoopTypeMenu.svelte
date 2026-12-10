<!-- LoopTypeMenu - the five changes a repeat can make, each with the plain
     words for what it does. Any of them mix. When a mix can go more than one
     way, one list of rows folds open under the changes, each row the whole
     name of a LOOP, and one is picked: a mix that turns makes its other
     changes at the same time or after a full turn, and Rewound joins the
     rest at the same time (+) or one after the other (then). Drops from
     under the name at the top and stays open while the changes are picked. -->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getEscapeLayerManager } from "#lib/shared/keyboard/get-escape-layer-manager.js";
  import {
    createIntrinsicSizeMotion,
    flyFade,
    opaqueFade,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { tick } from "svelte";
  import { getLoopBuilderContext } from "../context/loop-builder-context";
  import { LOOP_FAMILIES } from "../domain/loop-families";
  import {
    recipe,
    toggleChange,
    waysFor,
    type LoopChange,
    type LoopWay,
  } from "../domain/loop-recipe";
  import {
    familyNameKey,
    familyPlainKey,
    recipeName,
  } from "../domain/loop-words";

  let {
    id,
    open,
    onClose,
  }: {
    id: string;
    open: boolean;
    /** Closed by Escape, a tap outside, or one of the two pages it opens. */
    onClose: () => void;
  } = $props();

  const { state: loop } = getLoopBuilderContext();
  let menu = $state<HTMLElement | null>(null);
  let width = $state(0);
  /** Long words in some languages: the plain words go under the names. */
  let stacked = $state(false);

  const items = () =>
    Array.from(
      menu?.querySelectorAll<HTMLButtonElement>(
        ".group button.row, .extras button.row"
      ) ?? []
    ).filter((item) => !item.closest("[inert]"));

  const changes = $derived(loop.recipe.changes);
  const ways = $derived(waysFor(changes));
  // The list of ways stays drawn while it folds away, so it can fold.
  let shown = $state.raw<{
    changes: readonly LoopChange[];
    ways: readonly LoopWay[];
  }>({ changes: [], ways: [] });
  const when = $derived(ways.length > 1);
  /** Whether the list was already open before this change of mix. */
  let stayedOpen = false;
  let wasOpen = false;
  $effect.pre(() => {
    if (ways.length > 1) shown = { changes, ways };
    stayedOpen = wasOpen && when;
    wasOpen = when;
  });

  // While the list stays open, a mix with more or fewer ways grows or shrinks
  // it smoothly instead of jumping; opening and closing fold it as before.
  let whenBox = $state<HTMLElement | null>(null);
  let whenInner = $state<HTMLElement | null>(null);
  $effect(() => {
    const box = whenBox;
    const inner = whenInner;
    if (!box || !inner) return;
    const motion = createIntrinsicSizeMotion(box, { release: true });
    let last = inner.scrollHeight;
    const observer = new ResizeObserver(() => {
      const next = inner.scrollHeight;
      if (stayedOpen && Math.abs(next - last) > 0.5) motion.resize(last, next);
      last = next;
    });
    for (const child of inner.children) observer.observe(child);
    const watch = new MutationObserver(() => {
      observer.disconnect();
      for (const child of inner.children) observer.observe(child);
    });
    watch.observe(inner, { childList: true });
    return () => {
      observer.disconnect();
      watch.disconnect();
      motion.cancel();
    };
  });
  const wayKey = (way: LoopWay) => `${way.rewound ?? ""}/${way.timing}`;
  // Rewound joins by "+" or "then" in its own sense: at the same time, or
  // one after the other, rather than after a full turn.
  const whenLead = $derived(
    shown.changes.includes("rewound")
      ? "create_loop_order_lead"
      : "create_loop_timing_lead"
  );

  $effect(() => {
    if (!open) return;
    void tick().then(() => {
      const all = items();
      const chosen = all.find(
        (item) => item.getAttribute("aria-checked") === "true"
      );
      (chosen ?? all[0])?.focus({ preventScroll: true });
    });
    return getEscapeLayerManager().register({
      id: "loop-type-menu",
      canDismiss: () => true,
      dismiss: onClose,
    });
  });

  $effect(() => {
    if (!open || width === 0) return;
    stacked = false;
    void tick().then(() => {
      const plain = menu?.querySelectorAll<HTMLElement>(".change span") ?? [];
      stacked = Array.from(plain).some((words) => {
        const line = Number.parseFloat(getComputedStyle(words).lineHeight);
        return (
          words.scrollWidth > words.clientWidth + 1 ||
          words.offsetHeight > line * 1.5
        );
      });
    });
  });

  function handleKey(event: KeyboardEvent): void {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const target: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: all.length - 1,
    };
    const next = target[event.key];
    if (next !== undefined) {
      event.preventDefault();
      all[(next + all.length) % all.length]?.focus();
    } else if (event.key === "Tab") {
      onClose();
    } else if (event.key === "Escape") {
      // The app's own Escape leaves an open menu to close itself.
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  function toggle(change: LoopChange): void {
    void loop.chooseRecipe(
      recipe(
        toggleChange(changes, change),
        loop.recipe.timing,
        loop.recipe.rewound
      )
    );
  }

  function choose(way: LoopWay): void {
    void loop.chooseRecipe(recipe(changes, way.timing, way.rewound));
  }

  function compare(): void {
    onClose();
    void loop.compareAll();
  }

  function explain(): void {
    onClose();
    loop.openExplainer();
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="scrim"
    onclick={onClose}
    transition:opaqueFade={{ duration: DURATION.normal }}
  ></div>
  <div
    {id}
    class="menu"
    class:stacked
    role="menu"
    tabindex="-1"
    aria-label={t("create_loop_repeat_lead")}
    bind:this={menu}
    bind:clientWidth={width}
    transition:flyFade={{ y: -12, duration: DURATION.emphasis }}
    onkeydown={handleKey}
  >
    <p class="lead" role="presentation">{t("create_loop_repeat_lead")}</p>
    <div class="group" role="group" aria-label={t("create_loop_repeat_lead")}>
      {#each LOOP_FAMILIES as info (info.id)}
        {@const chosen = changes.includes(info.id)}
        <button
          type="button"
          class="row change"
          style:--loop-ink={info.ink}
          role="menuitemcheckbox"
          aria-checked={chosen}
          tabindex="-1"
          onclick={() => toggle(info.id)}
        >
          <i class="fas {info.icon}" aria-hidden="true"></i>
          <b>{t(familyNameKey(info.id))}</b>
          <span>{t(familyPlainKey(info.id))}</span>
          <i class="fas fa-check tick" class:on={chosen} aria-hidden="true"></i>
        </button>
      {/each}
    </div>
    <div class="when" class:shut={!when} inert={!when} bind:this={whenBox}>
      <div class="when-inner" bind:this={whenInner}>
        {#if shown.ways.length > 1}
          <p class="lead" role="presentation">{t(whenLead)}</p>
          <div class="group" role="group" aria-label={t(whenLead)}>
            {#each shown.ways as way (wayKey(way))}
              {@const chosen =
                when &&
                way.timing === loop.recipe.timing &&
                way.rewound === loop.recipe.rewound}
              <button
                type="button"
                class="row timing"
                role="menuitemradio"
                aria-checked={chosen}
                tabindex="-1"
                onclick={() => choose(way)}
              >
                <b
                  >{recipeName(
                    recipe(shown.changes, way.timing, way.rewound)
                  )}</b
                >
                <i
                  class="fas fa-check tick"
                  class:on={chosen}
                  aria-hidden="true"
                ></i>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </div>
    <div class="extras">
      {#if loop.stepCount > 0}
        <button
          type="button"
          class="row all"
          role="menuitem"
          tabindex="-1"
          onclick={compare}
        >
          <i class="fas fa-table-list" aria-hidden="true"></i>
          <b>{t("create_loop_compare")}</b>
        </button>
      {/if}
      <button
        type="button"
        class="row all"
        role="menuitem"
        tabindex="-1"
        onclick={explain}
      >
        <i class="fas fa-question" aria-hidden="true"></i>
        <b>{t("create_loop_explain_title")}</b>
      </button>
    </div>
  </div>
{/if}

<style>
  /* Under the LOOP bar, so the name stays lit while the menu is open. */
  .scrim {
    position: absolute;
    z-index: 2;
    inset: 0;
    background: color-mix(in srgb, #040812 60%, transparent);
  }

  .menu {
    position: absolute;
    z-index: 4;
    top: calc(var(--loop-tap) + 0.75rem);
    left: 50%;
    display: grid;
    grid-template-columns:
      1.5rem minmax(4.75rem, max-content) minmax(0, 1fr)
      1rem;
    column-gap: 0.625rem;
    box-sizing: border-box;
    width: min(22rem, calc(100% - 1.5rem));
    max-height: calc(100% - var(--loop-tap) - 1.5rem);
    padding: 0.5rem;
    overflow-y: auto; /* scrolls: the changes and times, only in a very short window */
    border: 1px solid var(--theme-stroke);
    border-radius: 1rem;
    background: var(--surface-panel-opaque);
    translate: -50% 0;
  }

  .group,
  .when,
  .when-inner {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }

  /* Folds open under the changes when a mix can happen at different times. */
  .when {
    grid-template-rows: 1fr;
    transition:
      grid-template-rows var(--duration-emphasis) var(--ease-in-out),
      opacity var(--duration-normal) var(--ease-out);
  }

  .when.shut {
    grid-template-rows: 0fr;
    opacity: 0;
  }

  .when-inner {
    align-content: start;
    min-height: 0;
    overflow: hidden;
  }

  .lead {
    grid-column: 1 / -1;
    margin: 0.375rem 0.625rem;
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
  }

  .when .lead {
    margin-top: 0.75rem;
  }

  .row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    width: 100%;
    min-width: 0;
    min-height: var(--loop-tap);
    padding: 0 0.625rem;
    border: 0;
    border-radius: 0.625rem;
    background: transparent;
    color: var(--theme-text);
    font: inherit;
    font-size: var(--font-size-base, 16px);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-out);
  }

  .row i {
    color: var(--loop-ink, var(--theme-text-dim));
    text-align: center;
  }

  .row b {
    font-weight: 650;
  }

  .row span {
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    line-height: 1.2;
    text-wrap: balance;
  }

  /* A tick, not a tint, so several chosen changes never stack into a band. */
  .row .tick {
    grid-column: 4;
    color: var(--loop-ink, var(--theme-text));
    font-size: var(--font-size-compact, 12px);
    opacity: 0;
    scale: 0.6;
    transition:
      opacity var(--duration-fast) var(--ease-out),
      scale var(--duration-normal) var(--ease-out);
  }

  .row .tick.on {
    opacity: 1;
    scale: 1;
  }

  /* A time is named by the LOOP it makes, which can run long. */
  .timing {
    padding-block: 0.25rem;
  }

  .timing b {
    grid-column: 2 / 4;
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    line-height: 1.25;
    text-wrap: balance;
  }

  /* The two pages the menu also opens, side by side under a rule. */
  .extras {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.25rem;
    margin-top: 0.5rem;
    padding-top: 0.25rem;
    border-top: 1px solid var(--theme-stroke);
  }

  .extras .row {
    display: flex;
    grid-column: auto;
    gap: 0.5rem;
    justify-content: center;
    padding-inline: 0.5rem;
    font-size: var(--font-size-min, 14px);
  }

  .extras .row i {
    color: var(--theme-text-dim);
  }

  .extras .row b {
    font-weight: 600;
    white-space: nowrap;
  }

  .stacked .change {
    padding-block: 0.375rem;
  }

  .stacked .change i:first-child {
    grid-row: 1 / 3;
  }

  .stacked .change b {
    grid-row: 1;
    grid-column: 2 / 4;
  }

  .stacked .change span {
    grid-row: 2;
    grid-column: 2 / 4;
  }

  .stacked .change .tick {
    grid-row: 1 / 3;
  }

  /* An upright phone: five changes and five ways fit with nothing scrolling.
     At 360x591 the room under the bar is about 527 - 60 = 467px; with every
     change ticked this adds up to about 452px in English and 442px in
     German. Rows keep 32px. */
  @container loop (max-height: 40rem) {
    .menu {
      padding: 0.375rem;
    }

    .menu > .lead {
      display: none;
    }

    .change,
    .timing,
    .extras .row {
      min-height: 2rem;
    }

    .when .lead {
      margin-block: 0.375rem;
      line-height: 1.25;
    }

    /* A time's name often takes two lines here. Without a little air above
       and below, five of them read as one block of text and nobody can see
       where one choice ends. A one-line name still sits inside its 32px. */
    .timing {
      padding-block: 0.1875rem;
    }

    .timing b {
      grid-column: 1 / 4;
      line-height: 1.2;
    }

    .extras {
      margin-top: 0.25rem;
    }
  }

  /* A phone on its side: the whole list stays in view. */
  @container loop (max-height: 26rem) {
    .menu {
      width: min(28rem, calc(100% - 1.5rem));
      max-height: calc(100% - var(--loop-tap) - 1rem);
      padding: 0.375rem;
    }

    .menu > .lead {
      display: none;
    }

    .when .lead {
      margin-block: 0.25rem;
    }

    .extras {
      margin-top: 0.25rem;
    }
  }

  .row:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: -2px;
  }

  @media (hover: hover) {
    .row:hover {
      background: color-mix(in srgb, var(--theme-text) 5%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .row,
    .row .tick,
    .when {
      transition: none;
    }
  }
</style>
