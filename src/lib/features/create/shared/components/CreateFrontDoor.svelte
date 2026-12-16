<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { onMount, tick, untrack } from "svelte";
  import type { Section } from "#lib/shared/navigation/domain/types.js";
  import type { CreateFrontDoorSource } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import LastUsedBadge from "#lib/shared/components/LastUsedBadge.svelte";
  import {
    createRenderActivityGate,
    renderGateTarget,
  } from "#lib/shared/render-gating/render-activity-gate.js";
  import { runAfterNamedRouteMorphIdle } from "#lib/shared/transitions/named-route-morph-state.svelte.js";
  import {
    logCreateFrontDoorViewed,
    logCreateMethodSelected,
  } from "../services/create-entry-analytics";
  import { createMethodPreviewReveal } from "../state/method-preview-reveal.svelte";
  import { createMethodPreviewTurns } from "../state/method-preview-turns.svelte";
  import CreateMethodPreview from "./method-previews/CreateMethodPreview.svelte";
  import {
    bootScreenCovers,
    FIRST_VIEW_WAIT_MS,
    holdBootScreen,
    runAfterBootScreen,
    runOnceBootScreenLifts,
  } from "#lib/shared/application/services/boot-screen.js";
  import { yieldToScheduler } from "#lib/shared/foundation/utils/background-scheduling.js";
  import { methodPreviewHold } from "./method-previews/method-preview-hold";
  import { holdBackgroundFor } from "#lib/shared/background/shared/state/background-hold.svelte.js";
  import {
    PRESS_BACKDROP_KEY,
    PRESS_BACKDROP_MS,
  } from "../services/create-entry-choreography";
  import {
    METHOD_PREVIEW_SCENES,
    warmMethodPreviewScenes,
  } from "./method-previews/method-preview-scenes";
  import {
    decodeStill,
    stillsForBoard,
  } from "./method-previews/method-preview-stills";
  import { createMethodPreviewStartup } from "../state/method-preview-startup.svelte";
  import { orderMethodBoard } from "../domain/method-board-order";

  let {
    methods,
    active,
    source,
    lastUsedMode = null,
    enteringMethodId = null,
    waitingMethodId = null,
    departing = false,
    onWarm,
    onSelect,
  }: {
    methods: Section[];
    active: boolean;
    source: CreateFrontDoorSource;
    lastUsedMode?: string | null;
    /** The method a tap is entering while its workspace gets ready. Its card
     *  keeps the pressed look so the wait reads as the tap being taken. */
    enteringMethodId?: string | null;
    /** The method a tap is waiting on, its workspace's code still loading. */
    waitingMethodId?: string | null;
    /** The board is clearing for a choreographed entry and takes no more taps. */
    departing?: boolean;
    /** Fetch a method's code ahead of the tap, once a card is pointed at. */
    onWarm?: (methodId: string) => void;
    onSelect: (methodId: string, card: HTMLElement) => void;
  } = $props();

  // The method used last takes the top card. It is read as the board opens,
  // so no card changes place in front of the visitor: a method chosen here
  // takes the top card the next time the board opens. Coming back before an
  // entry has finished finds the board still partly on screen, and it stays
  // as it was.
  let topMethod = $state<string | null>(untrack(() => lastUsedMode));
  $effect.pre(() => {
    if (!active) return;
    untrack(() => {
      if (enteringMethodId === null) topMethod = lastUsedMode;
    });
  });
  const orderedMethods = $derived(orderMethodBoard(methods, topMethod));
  let wasActive = false;
  let haptics: ReturnType<typeof getHapticFeedback> | null = null;

  // Each card shows its method at work, and the cards take turns (spec:
  // docs/superpowers/specs/2026-10-06-create-method-previews-design.md).
  // A method without a preview scene keeps its icon box.
  function hasScene(methodId: string): boolean {
    return Object.hasOwn(METHOD_PREVIEW_SCENES, methodId);
  }

  const sceneOrder = (): string[] =>
    orderedMethods
      .filter((method) => hasScene(method.id))
      .map((method) => method.id);

  // The cards arrive together: each holds its tint until the scenes are
  // ready, then they fade in as one wave in board order. A card takes turns
  // once it has arrived.
  const reveal = createMethodPreviewReveal({
    order: sceneOrder,
    onReveal: (methodId) => turns.notifyReady(methodId),
    covered: bootScreenCovers,
  });

  const turns = createMethodPreviewTurns({
    order: sceneOrder,
    isReady: (methodId) => reveal.isRevealed(methodId),
    // The turns wait for the boot screen to leave, then for the route morph,
    // then for the cards' wave to settle.
    defer: (go) => {
      let cancelMorphIdle = (): void => {};
      let cancelWave = (): void => {};
      const cancelBoot = runAfterBootScreen(() => {
        cancelMorphIdle = runAfterNamedRouteMorphIdle(() => {
          cancelWave = reveal.afterWave(go);
        });
      });
      return () => {
        cancelBoot();
        cancelMorphIdle();
        cancelWave();
      };
    },
  });

  // When the board opens while the boot screen still covers the page (the
  // board is the visit's first view), the screen stays up until the board is
  // whole, so no card is an empty tint when it leaves (Austen, 2026-10-31).
  // A board that can show stills of its scenes' finished pictures waits
  // only for those, and its scenes load one at a time after the screen
  // lifts; any other board waits for every card's scene to draw or fail
  // (method-preview-startup.svelte.ts, spec:
  // docs/superpowers/specs/2026-12-09-create-stills-design.md). A visit that
  // lands on a workspace never opens the board behind it, so it does not
  // hold. The hold may run to FIRST_VIEW_WAIT_MS after `ready`, the limit
  // Browse's first view uses. Opened later from inside Create, none of this
  // applies and the board loads as before. If the hold runs out first, the
  // ready cards arrive as the screen leaves.
  let boardEl = $state<HTMLElement | null>(null);
  let cancelLeavingReveal = (): void => {};

  const startup = createMethodPreviewStartup({
    order: sceneOrder,
    covered: bootScreenCovers,
    hold: () => holdBootScreen("create-previews", FIRST_VIEW_WAIT_MS),
    chooseStills: () =>
      boardEl ? stillsForBoard(boardEl, sceneOrder()) : null,
    decode: decodeStill,
    warm: (ids) => warmMethodPreviewScenes(ids),
    afterLift: runOnceBootScreenLifts,
    yieldToMain: yieldToScheduler,
    // After the cards' instant reveal reaches the page, so the screen
    // starts to leave on a whole board.
    afterUpdate: (go) => void tick().then(go),
    mark: (name) => {
      try {
        performance.mark(name);
      } catch {
        // Marks are timing only.
      }
    },
  });

  /** A method was chosen: its entry runs, and the scene loads stay paused. */
  let chosen = false;

  function holdForPreviews(): void {
    if (startup.mode !== "idle") {
      chosen = false;
      startup.resume();
      return;
    }
    startup.open();
    if (startup.mode === "scenes" && bootScreenCovers()) {
      cancelLeavingReveal = runAfterBootScreen(() => reveal.revealNow());
    }
  }

  function handleReady(methodId: string): void {
    reveal.notifyReady(methodId);
    startup.settle(methodId);
  }

  function handleFailed(methodId: string): void {
    reveal.notifyFailed(methodId);
    startup.settle(methodId);
  }

  // Turns pause while the page is hidden or the board is off screen.
  const previewGate = createRenderActivityGate({
    name: "create-method-previews",
  });

  // CreateModule keeps the front door mounted behind a workspace, so the
  // previews mount the first time the board opens, not on every Create route.
  let previewsWanted = $state(false);

  // The system setting reports changes through its media query.
  let systemMotion = $state(0);
  const appReducedMotion = $derived(getSettings().reducedMotion ?? false);

  onMount(() => {
    try {
      haptics = getHapticFeedback();
    } catch {
      // A browser without haptics still gets the complete button interaction.
    }

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotionChange = (): void => {
      systemMotion += 1;
    };
    motionQuery.addEventListener("change", onMotionChange);

    turns.setActive(previewGate.active);
    const unsubscribe = previewGate.subscribe((value) =>
      turns.setActive(value)
    );

    return () => {
      startup.dispose();
      cancelLeavingReveal();
      motionQuery.removeEventListener("change", onMotionChange);
      unsubscribe();
      previewGate.dispose();
      turns.dispose();
      reveal.dispose();
    };
  });

  // Opening the board starts two rounds and closing it ends them. A change
  // to either reduce-motion setting starts over, so the turns stop at once
  // when motion is reduced and come back when it is not.
  $effect(() => {
    const open = active;
    void systemMotion;
    void appReducedMotion;
    untrack(() => {
      if (!open) {
        startup.release();
        turns.stop();
        return;
      }
      holdForPreviews();
      previewsWanted = true;
      turns.start();
    });
  });

  $effect(() => {
    if (active && !wasActive) {
      logCreateFrontDoorViewed({
        source,
        methodCount: orderedMethods.length,
      });
    }
    wasActive = active;
  });

  function selectMethod(methodId: string, trigger: HTMLButtonElement): void {
    haptics?.trigger("selection");
    logCreateMethodSelected({
      method: methodId,
      source,
      isLastUsed: methodId === lastUsedMode,
    });
    trigger.blur();
    // Choosing a method ends the turns, and no further scene starts loading
    // behind the entry.
    turns.stop();
    chosen = true;
    startup.pause();
    onSelect(methodId, trigger);
  }

  function warmMethod(methodId: string): void {
    onWarm?.(methodId);
  }

  function accessibleName(method: Section): string | undefined {
    const values = {
      name: t(method.labelKey),
      description: t(method.descKey),
    };
    if (method.id === lastUsedMode) {
      return t("create_ui_last_used_method", values);
    }
    return undefined;
  }
</script>

<section
  class="front-door"
  bind:this={boardEl}
  class:departing
  aria-labelledby="create-front-door-title"
>
  <div class="front-door-inner" class:two-methods={orderedMethods.length === 2}>
    <header class="front-door-header">
      <h1 id="create-front-door-title">
        {t("create_ui_how_do_you_want_to_create")}
      </h1>
    </header>

    <div
      class="method-index"
      role="list"
      aria-label={t("create_ui_creation_methods")}
      data-method-count={orderedMethods.length}
      data-playing-method={turns.playingId}
      use:renderGateTarget={previewGate}
    >
      {#each orderedMethods as method, index (method.id)}
        <!-- On the two-column phone board the top card gets its own row only
             when that leaves the rest in even pairs. The first two cards are
             the larger ones on a desktop. -->
        <div
          class="method-item"
          class:primary-method={index < 2}
          class:top-method={index === 0 && orderedMethods.length % 2 === 1}
          role="listitem"
        >
          <button
            type="button"
            class="method-card"
            class:entering={method.id === enteringMethodId}
            data-entry-wait={method.id === waitingMethodId ? "" : undefined}
            data-method-id={method.id}
            style:--method-color={method.color ?? "var(--theme-accent)"}
            aria-label={accessibleName(method)}
            onclick={(event) => selectMethod(method.id, event.currentTarget)}
            onpointerenter={() => warmMethod(method.id)}
            onpointerdown={() => {
              // A press is a tap on its way: the next scene waits.
              startup.pause();
              // The backdrop's frames would sit between the press and its
              // release; the entry holds it from there on.
              holdBackgroundFor(PRESS_BACKDROP_KEY, PRESS_BACKDROP_MS);
              warmMethod(method.id);
            }}
            onpointerup={() => {
              // A press that ends in no tap (the pointer left the card) lets
              // the loads carry on. The tap's click comes before this runs.
              setTimeout(() => {
                if (!chosen) startup.resume();
              }, 0);
            }}
            onpointercancel={() => {
              if (!chosen) startup.resume();
            }}
            onfocus={() => warmMethod(method.id)}
            use:methodPreviewHold={{ turns, id: method.id }}
          >
            {#if method.id === lastUsedMode}
              <LastUsedBadge />
            {/if}

            <span class="method-stage" aria-hidden="true">
              {#if hasScene(method.id)}
                {#if previewsWanted}
                  <CreateMethodPreview
                    methodId={method.id}
                    color={method.color ?? "var(--theme-accent)"}
                    open={active}
                    still={startup.stillFor(method.id)}
                    loadAllowed={startup.mayLoad(method.id)}
                    loadNow={startup.mode === "stills"}
                    revealed={startup.stillFor(method.id) !== null ||
                      reveal.isRevealed(method.id)}
                    instant={startup.stillFor(method.id) !== null ||
                      reveal.isInstant(method.id)}
                    playing={turns.playingId === method.id}
                    turn={turns.turn}
                    onrun={turns.runStarted}
                    onready={handleReady}
                    onfailed={handleFailed}
                    loadBehindBootScreen
                  />
                {/if}
              {:else}
                <span class="method-icon">{@html method.icon}</span>
              {/if}
            </span>

            <span class="method-copy">
              <span class="method-name"
                >{#if hasScene(method.id)}<span
                    class="method-glyph"
                    aria-hidden="true">{@html method.icon}</span
                  >{/if}{t(method.labelKey)}</span
              >
              {#if method.descKey}
                <span class="method-description">{t(method.descKey)}</span>
              {/if}
            </span>
          </button>
        </div>
      {/each}
    </div>
  </div>
</section>

<style>
  .front-door {
    width: 100%;
    height: 100%;
    /* The leaving cards file into the navigation past the board's edge, and
       that must not show a scrollbar. Hidden from the start: switching it on
       at the tap laid the whole board out again inside the press's task. */
    overflow: hidden auto;
    container: create-entry / size;
  }

  .front-door.departing {
    pointer-events: none;
  }

  .front-door-inner {
    width: calc(100% - clamp(20px, 3cqi, 80px));
    min-height: 100%;
    margin: 0 auto;
    padding-block: clamp(20px, 4cqh, 52px);
    box-sizing: border-box;
    display: grid;
    grid-template-rows: auto minmax(min-content, 1fr);
    gap: clamp(16px, 2.5cqh, 24px);
  }

  .front-door-header {
    width: 100%;
    text-align: center;
  }

  h1 {
    margin: 0;
    color: var(--theme-text);
    font-size: var(--font-size-3xl, 1.875rem);
    font-weight: 720;
    line-height: 1.08;
    letter-spacing: -0.025em;
    text-wrap: balance;
  }

  /* Each card holds a stage for its preview, then its words. A strip stage
     sits above the words and takes the room its row has; a square stage
     sits beside them (spec: Placement). --preview-min is a strip's least
     height and --preview-side a square's side. Each tier sets both from the
     room its cards have, and a square never makes its card taller. */
  .method-index {
    --preview-min: 40px;
    --preview-side: clamp(40px, 9cqh, 62px);

    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    /* A card takes two rows, its stage and its words. Cards side by side
       share both, so their stages match and their names line up. */
    grid-auto-rows: 1fr auto;
    column-gap: 8px;
    row-gap: 16px;
    width: 100%;
    padding-top: 12px;
    box-sizing: border-box;
  }

  .method-item {
    min-width: 0;
    grid-row: span 2;
    display: grid;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
  }

  .method-item.top-method {
    grid-column: 1 / -1;
  }

  .method-card {
    --last-used-badge-accent: var(--method-color);

    position: relative;
    grid-row: 1 / -1;
    width: 100%;
    min-width: 0;
    display: grid;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
    row-gap: 12px;
    column-gap: 12px;
    padding: 14px;
    box-sizing: border-box;
    border: 1px solid
      color-mix(in srgb, var(--method-color) 30%, var(--theme-stroke));
    border-radius: var(--radius-2026-md, 14px);
    background: color-mix(
      in srgb,
      var(--method-color) 11%,
      var(--theme-card-bg)
    );
    color: var(--theme-text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--transition-normal),
      border-color var(--transition-normal),
      transform var(--duration-instant) var(--ease-standard);
  }

  /* The top card, alone on its row, sets its square beside its words. */
  .method-item.top-method .method-card {
    min-height: 92px;
    grid-template-rows: none;
    grid-template-columns: var(--preview-side) minmax(0, 1fr);
    align-items: center;
  }

  .method-card:hover {
    background: color-mix(
      in srgb,
      var(--method-color) 18%,
      var(--theme-card-bg)
    );
    border-color: color-mix(
      in srgb,
      var(--method-color) 58%,
      var(--theme-stroke-strong)
    );
  }

  /* The press shows under the finger at once: the tap itself only lands on
     release, and the entry starts from wherever this dip has got to. The
     color steps at once: fading it repainted the card every frame of the
     press (about 30 ms a frame at 4x CPU slowdown), which held back the
     release and the entry behind it. */
  .method-card:active {
    transition: transform var(--duration-instant) var(--ease-standard);
    transform: scale(0.97);
    background: color-mix(
      in srgb,
      var(--method-color) 28%,
      var(--theme-card-bg)
    );
  }

  .method-card:focus-visible {
    z-index: 1;
    outline: 3px solid
      color-mix(in srgb, var(--method-color) 76%, var(--theme-text));
    outline-offset: 2px;
  }

  .method-stage {
    position: relative;
    grid-row: 1;
    grid-column: 1;
    display: grid;
    align-items: center;
    justify-items: start;
    min-width: 0;
    min-height: var(--preview-min);
    border-radius: var(--radius-2026-sm, 10px);
  }

  .method-item.top-method .method-stage {
    width: var(--preview-side);
    aspect-ratio: 1;
    min-height: 0;
    justify-items: center;
  }

  /* A method without a preview scene keeps its icon box in the stage. */
  .method-icon {
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
    border: 1px solid
      color-mix(in srgb, var(--method-color) 42%, var(--theme-stroke));
    border-radius: var(--radius-2026-sm, 10px);
    background: color-mix(
      in srgb,
      var(--method-color) 20%,
      var(--theme-card-bg)
    );
    color: var(--method-color);
    font-size: var(--font-size-base, 1rem);
    flex: 0 0 auto;
  }

  .method-copy {
    grid-row: 2;
    grid-column: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .method-item.top-method .method-copy {
    grid-row: 1;
    grid-column: 2;
  }

  .method-name {
    color: var(--theme-text);
    font-size: var(--font-size-lg, 1.125rem);
    font-weight: 720;
    line-height: 1.15;
  }

  /* The method's icon stays beside its name. */
  .method-glyph {
    display: inline-block;
    margin-inline-end: 0.4em;
    color: var(--method-color);
    font-size: 0.9em;
  }

  .method-description {
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    line-height: 1.42;
    text-wrap: pretty;
  }

  @container create-entry (min-width: 480px) and (max-width: 1199px) {
    .front-door-inner {
      width: calc(100% - 28px);
    }

    .method-index {
      --preview-min: clamp(44px, 6cqi, 56px);
      --preview-side: clamp(56px, 12cqi, 102px);
    }

    .method-card {
      --settings-method-icon-size: clamp(44px, 6cqi, 56px);
      column-gap: 14px;
      padding: 14px;
    }

    .method-item.top-method .method-card {
      min-height: 132px;
    }

    .method-icon {
      width: var(--settings-method-icon-size);
      height: var(--settings-method-icon-size);
      font-size: var(--font-size-lg, 1.125rem);
    }

    .method-name {
      font-size: clamp(1.125rem, 2.8cqi, 1.5rem);
    }

    .method-description {
      font-size: clamp(14px, 1.9cqi, 1rem);
    }
  }

  /* A short landscape board sets every card's square beside its words and
     the rows share the height. The square grows with the board; below
     960px tall it stays under about 172px, well inside a card's row. From
     960px tall the stages stay above the words, where a strip the card's
     full width shows more than any square beside them. */
  @container create-entry (min-width: 480px) and (max-width: 1199px) and (orientation: landscape) and (max-height: 959px) {
    .method-index {
      --preview-side: max(49px, min(18cqi, 18cqh));
      grid-auto-rows: minmax(min-content, 1fr);
    }

    .method-item {
      grid-row: auto;
      display: flex;
    }

    .method-card,
    .method-item.top-method .method-card {
      min-height: 132px;
      grid-template-rows: none;
      grid-template-columns: var(--preview-side) minmax(0, 1fr);
      align-items: start;
    }

    .method-stage,
    .method-item.top-method .method-stage {
      width: var(--preview-side);
      aspect-ratio: 1;
      min-height: 0;
      justify-items: center;
    }

    .method-copy,
    .method-item.top-method .method-copy {
      grid-row: 1;
      grid-column: 2;
    }
  }

  /* Seven methods at tablet width: the top card on its own row, then two rows of
     three, so the board keeps its three rows and never scrolls. */
  @container create-entry (min-width: 620px) and (max-width: 1199px) {
    .method-index[data-method-count="7"] {
      --preview-side: clamp(48px, 9cqi, 80px);
      grid-template-columns: repeat(3, minmax(0, 1fr));
      row-gap: 10px;
    }

    .method-index[data-method-count="7"] .method-description {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      overflow: hidden;
    }
  }

  @container create-entry (max-width: 619px) {
    .two-methods .method-index {
      --preview-side: clamp(48px, 16cqi, 74px);
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: 1fr;
    }

    .two-methods .method-item {
      grid-column: 1 / -1;
      grid-row: auto;
      display: flex;
    }

    .two-methods .method-card,
    .two-methods .method-item.top-method .method-card {
      min-height: 112px;
      grid-template-rows: none;
      grid-template-columns: var(--preview-side) minmax(0, 1fr);
      align-items: center;
      column-gap: 16px;
      padding: 18px;
    }

    .two-methods .method-stage,
    .two-methods .method-item.top-method .method-stage {
      width: var(--preview-side);
      aspect-ratio: 1;
      min-height: 0;
      justify-items: center;
    }

    .two-methods .method-copy,
    .two-methods .method-item.top-method .method-copy {
      grid-row: 1;
      grid-column: 2;
    }
  }

  /* A portrait phone board (three or more methods) never scrolls. The frame
     is the container's height, the rows share what is left under the header
     and are equal, and each card's stage gives way first (down to
     --preview-min). Cards keep the shared stage and words rows, so stages
     match and names line up across a pair. Type sizes never change: a short
     board tightens its gaps, clamps the blurb to two lines, then hides it
     (never one clipped line); the name always shows. The "Last used" badge
     is out of flow, so it adds no height. */
  @container create-entry (max-width: 619px) and (orientation: portrait) {
    .front-door-inner:not(.two-methods) {
      height: 100%;
      min-height: 0;
      grid-template-rows: auto minmax(0, 1fr);
    }

    .front-door-inner:not(.two-methods) .method-index {
      min-height: 0;
      grid-auto-rows: minmax(0, 1fr) auto;
    }

    /* The top card alone on the first row keeps the height its card needs; an
       equal share of the board was 10px short on a 375 x 812 phone, so the
       next row drew over its bottom edge. The rows below share the rest. */
    .front-door-inner:not(.two-methods)
      .method-index:has(> .method-item.top-method:first-child) {
      grid-template-rows: auto auto;
    }

    .front-door-inner:not(.two-methods) .method-item:not(.top-method),
    .front-door-inner:not(.two-methods)
      .method-item:not(.top-method)
      .method-card {
      min-height: 0;
    }

    .front-door-inner:not(.two-methods) .method-copy {
      min-height: 0;
      overflow: hidden;
    }

    .front-door-inner:not(.two-methods) .method-description {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
      overflow: hidden;
    }
  }

  /* On all but the tallest phones the rows under the top card have no height
     to spare: a third line in the top card pushed their previews over their
     names. */
  @container create-entry (max-width: 619px) and (orientation: portrait) and (max-height: 800px) {
    .front-door-inner:not(.two-methods) .top-method .method-description {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }

  @container create-entry (max-width: 619px) and (orientation: portrait) and (max-height: 700px) {
    .front-door-inner:not(.two-methods) {
      padding-block: 12px;
      gap: 8px;
    }

    .front-door-inner:not(.two-methods) .method-index {
      row-gap: 8px;
    }

    .front-door-inner:not(.two-methods)
      .method-item:not(.top-method)
      .method-card {
      row-gap: 8px;
      padding: 10px;
    }

    .front-door-inner:not(.two-methods) .method-description {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }

  @container create-entry (max-width: 619px) and (orientation: portrait) and (max-height: 600px) {
    .front-door-inner:not(.two-methods) .method-description {
      display: none;
    }
  }

  /* Foldables keep two readable columns. Four secondary cards only fit
     once each card has room for its stage, padding, and description. */
  @container create-entry (min-width: 1200px) {
    .front-door-inner {
      width: calc(100% - clamp(48px, 6cqi, 160px));
      max-width: 1440px;
      grid-template-rows: auto auto;
      align-content: center;
      gap: 28px;
      padding-block: 40px;
    }

    /* Two primary cards fill the first row and the secondary cards share
       the second, so no card ever wraps alone. Three methods sit in one
       row of three. */
    .method-index {
      --preview-min: clamp(64px, 11cqh, 180px);
      --preview-side: clamp(72px, 9.5cqi, 134px);
      grid-template-columns: repeat(12, minmax(0, 1fr));
      grid-auto-rows: auto;
      column-gap: 20px;
      row-gap: 28px;
    }

    h1 {
      font-size: clamp(2.5rem, 3cqi, 3rem);
    }

    .method-item.primary-method {
      grid-column: span 6;
    }

    .method-item:not(.primary-method),
    .method-index[data-method-count="3"] .method-item {
      grid-column: span 4;
    }

    .method-index[data-method-count="4"] .method-item:not(.primary-method) {
      grid-column: span 6;
    }

    .method-index[data-method-count="6"] .method-item:not(.primary-method),
    .method-index[data-method-count="7"] .method-item:not(.primary-method) {
      grid-column: span 3;
    }

    /* Seven methods make a row of three and a row of four. */
    .method-index[data-method-count="7"]
      .method-item.method-item.method-item:nth-child(-n + 3) {
      grid-column: span 4;
    }

    .method-card {
      --settings-method-icon-size: 48px;
      row-gap: 20px;
      column-gap: 20px;
      padding: 28px;
      background: color-mix(
        in srgb,
        var(--method-color) 6%,
        var(--theme-card-bg)
      );
    }

    /* Primary cards set a strip four steps wide above their words, so the
       first two methods show their steps the largest. A
       square beside the words left them smaller than the strips below.
       These rules also undo the top card's own-row square on an odd board. */
    .method-item.primary-method .method-card {
      --settings-method-icon-size: 72px;
      min-height: 0;
      grid-template-rows: subgrid;
      grid-template-columns: minmax(0, 1fr);
      align-items: normal;
      padding: 32px;
      background: color-mix(
        in srgb,
        var(--method-color) 11%,
        var(--theme-card-bg)
      );
    }

    .method-item.primary-method .method-stage {
      width: 100%;
      aspect-ratio: 4;
    }

    .method-item.primary-method .method-copy {
      grid-row: 2;
      grid-column: 1;
    }

    /* All three cards of a three-method board set the square beside their
       words. */
    .method-index[data-method-count="3"] .method-card {
      min-height: 200px;
      grid-template-rows: none;
      grid-template-columns: var(--preview-side) minmax(0, 1fr);
      align-items: start;
      column-gap: 24px;
      padding: 32px;
    }

    .method-index[data-method-count="3"] .method-stage {
      width: var(--preview-side);
      aspect-ratio: 1;
      min-height: 0;
      justify-items: center;
    }

    .method-index[data-method-count="3"] .method-copy {
      grid-row: 1;
      grid-column: 2;
    }

    .method-icon {
      width: var(--settings-method-icon-size);
      height: var(--settings-method-icon-size);
      font-size: 1.25rem;
    }

    .primary-method .method-icon {
      font-size: 1.75rem;
    }

    .method-copy {
      gap: 8px;
    }

    .method-name {
      font-size: 1.5rem;
    }

    .primary-method .method-name {
      font-size: 2rem;
    }

    .method-description {
      font-size: 1rem;
      max-width: 38ch;
      text-wrap: pretty;
    }

    .primary-method .method-description {
      font-size: 1.125rem;
    }
  }

  /* A larger window adds breathing room around the decision. It doesn't
     enlarge the controls or separate related choices across the monitor. */
  @container create-entry (min-width: 2000px) {
    .front-door-inner {
      max-width: 1600px;
    }
  }

  @container create-entry (max-height: 640px) and (min-width: 760px) {
    .front-door-inner {
      width: calc(100% - 28px);
      gap: 8px;
      padding-block: 6px 8px;
    }

    h1 {
      font-size: var(--font-size-3xl, 1.875rem);
    }

    .method-index {
      --preview-side: clamp(36px, 20cqh, 86px);
      grid-auto-rows: minmax(min-content, 1fr);
      column-gap: 6px;
      row-gap: 16px;
    }

    .method-item {
      grid-row: auto;
      display: flex;
    }

    .method-card,
    .method-item.primary-method .method-card,
    .method-item.top-method .method-card,
    .method-index[data-method-count="3"] .method-card {
      min-height: 104px;
      grid-template-rows: none;
      grid-template-columns: var(--preview-side) minmax(0, 1fr);
      align-items: start;
      column-gap: 10px;
      padding: 8px 12px;
    }

    .method-stage,
    .method-item.primary-method .method-stage,
    .method-item.top-method .method-stage,
    .method-index[data-method-count="3"] .method-stage {
      width: var(--preview-side);
      aspect-ratio: 1;
      min-height: 0;
      justify-items: center;
    }

    .method-copy,
    .method-item.primary-method .method-copy,
    .method-item.top-method .method-copy,
    .method-index[data-method-count="3"] .method-copy {
      grid-row: 1;
      grid-column: 2;
      gap: 2px;
    }

    .method-icon {
      width: 36px;
      height: 36px;
      font-size: var(--font-size-base, 1rem);
    }

    .primary-method .method-icon {
      font-size: var(--font-size-base, 1rem);
    }

    .method-name,
    .primary-method .method-name {
      font-size: var(--font-size-lg, 1.125rem);
    }

    .method-description,
    .primary-method .method-description {
      font-size: var(--font-size-min, 14px);
      line-height: 1.25;
    }
  }

  /* A phone held sideways, like the Fold's cover screen turned on its side,
     is often under 360px tall once the browser bar shows. Three rows of
     cards can't fit there, so the methods sit three to a row in two rows
     that share the height, each square beside its words, under a smaller
     title. */
  @container create-entry (max-height: 480px) and (min-width: 760px) {
    .front-door-inner {
      height: 100%;
      grid-template-rows: auto minmax(0, 1fr);
      gap: 0;
      padding-block: 4px 8px;
    }

    h1 {
      font-size: var(--font-size-xl, 1.25rem);
    }

    .method-index {
      --preview-side: clamp(48px, 24cqh, 96px);
      grid-template-columns: repeat(6, minmax(0, 1fr));
      grid-auto-rows: minmax(0, 1fr);
      column-gap: 8px;
      row-gap: 12px;
      padding-top: 12px;
    }

    .method-index .method-item,
    .method-index .method-item.primary-method,
    .method-index .method-item.top-method,
    .method-index[data-method-count] .method-item:not(.primary-method) {
      grid-column: span 2;
    }

    /* Two or four methods sit two to a row; with five, the last two share
       the second row. */
    .method-index[data-method-count="2"] .method-item.method-item,
    .method-index[data-method-count="4"] .method-item.method-item,
    .method-index[data-method-count="5"]
      .method-item.method-item:nth-child(n + 4) {
      grid-column: span 3;
    }

    /* Seven still make two rows: three, then four. */
    .method-index[data-method-count="7"] {
      --preview-side: clamp(36px, 11cqh, 48px);
      grid-template-columns: repeat(12, minmax(0, 1fr));
    }

    .method-index[data-method-count="7"] .method-card.method-card {
      column-gap: 8px;
      padding-inline: 8px;
    }

    .method-index[data-method-count="7"] .method-item.method-item.method-item {
      grid-column: span 3;
    }

    .method-index[data-method-count="7"]
      .method-item.method-item.method-item:nth-child(-n + 3) {
      grid-column: span 4;
    }

    .method-index .method-item.method-item:only-child {
      grid-column: 1 / -1;
    }

    .method-card,
    .method-item.primary-method .method-card,
    .method-item.top-method .method-card,
    .method-index[data-method-count="3"] .method-card {
      min-height: 0;
      align-items: center;
      padding: 8px 10px;
    }
  }

  /* The tapped card while its workspace gets ready: the pressed tint over
     the whole card and the hover ring around it, and the press's dip held
     (a tap can wait here for its workspace's code). Written to outrank every
     tier's resting background, so the tap reads as taken at any width. */
  .method-index .method-item .method-card.entering {
    transform: scale(0.97);
    background: color-mix(
      in srgb,
      var(--method-color) 22%,
      var(--theme-card-bg)
    );
    border-color: color-mix(
      in srgb,
      var(--method-color) 58%,
      var(--theme-stroke-strong)
    );
  }

  /* A tap waiting on the board for its workspace's code stops the previews,
     and a scene cut mid-run fades through its tint, taking the button away
     while its dice turns (CreateEntryFlight's turnInPlace). Important author
     styles outrank animations, so the waiting card's scene stays in view and
     only settles on its finished picture. */
  .method-card[data-entry-wait] .method-stage :global(.scene) {
    opacity: 1 !important;
  }

  @media (prefers-reduced-motion: reduce) {
    .method-card {
      transition: none;
    }

    .method-card:active,
    .method-index .method-item .method-card.entering {
      transform: none;
    }
  }
</style>
