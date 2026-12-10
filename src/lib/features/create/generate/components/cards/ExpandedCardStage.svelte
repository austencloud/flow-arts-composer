<!--
  ExpandedCardStage: the grown generate card.

  Renders whichever of Customize, LOOP and Setups is open (panelState.
  openGenerateCard) and claims that card's view-transition name, so the morph
  in generate-card-morph.ts carries the card wrapper's box here and back.

  Two destinations for one component:
  - side-by-side (isDesktopLayout): in place, absolute inside .card-grid,
    which the container renders this into through its expandedCard snippet.
    The grid is the cards' footprint (centered, capped per breakpoint), so
    the grown card never overhangs it. The Level toolbar above stays.
    Three cards leave it for the viewport on a short window: LOOP under 700px
    of window (centered), and Customize or Timing when the footprint is under 480px
    (fill on a window under 520px tall, a phone on its side; float above).
  - stacked: portaled to the app's overlay layer and fixed to the viewport,
    bottom nav included. It cannot stay inside the settings container:
    `container-type: size` applies layout containment, which makes the
    container the containing block for fixed descendants. It goes to the app
    layer rather than <body> so it stacks with the app's drawers and modals: a
    sign-in box a card asks for (z 600) has to paint over the card (z 400),
    and the app shell is a stacking context of its own, so a card on <body>
    painted over every modal inside it. Three ways to present there:
    - fill: on a phone held upright, Customize and Timing take the whole
      screen. LOOP and Setups stay bottom panels even there, sized by their
      content: a full screen for Setups was mostly blank, and taps on the
      blank part did nothing.
    - float: on a window wider than a phone and at least 760px tall (an
      unfolded foldable, a tablet held upright, a tall browser pane), the
      grown card floats centered over a dimmed backdrop. A full-screen panel
      there was mostly empty space and hid the sequence it was configuring,
      and a panel on the bottom edge left most of the screen empty above it.
    - sheet: on a shorter window wider than a phone, the grown card is a
      panel along the bottom edge over the same backdrop.

  No backdrop beside the desktop stage: the workspace beside the grown card
  stays live. On desktop, a click outside closes the card without consuming
  the interaction, so the workspace control underneath still works; the Level
  strip is the exception, since the card follows the level. A tap on
  the backdrop behind a bottom or floating panel closes it. X and Escape
  close everywhere, and so does the system Back (Android's back gesture),
  through the same close watcher the app's sheets and sign-in box use. No
  history entry is pushed, so closing by X leaves Back where it was.
  Focus moves in on open and back to the card that opened it on close. The
  {#key destination} remount on a layout flip (desktop <-> stacked) drops the
  panel's local state and focus along with it; acceptable for a resize or fold
  event, which is rare and not mid-task.

  Customize stays built between opens. Its thirty-two pictograph tiles took
  several times longer to build than any other panel, and building them inside
  the tap's morph held the motion back. The panel is built once, while the page
  is idle, in a hidden parking spot; an open moves the built panel into the
  stage root and a close moves it back.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { innerHeight, innerWidth } from "svelte/reactivity/window";
  import { appOverlayLayer, portal } from "../modals/portal";
  import { watchBackOnlyToClose } from "#lib/shared/foundation/ui/modal/helpers/back-close-watcher.js";
  import { claimedViewTransitionName } from "#lib/shared/transitions/claimed-view-transition-name.js";
  import {
    createIntrinsicSizeMotion,
    opaqueFade,
    popIn,
    reducedMotion,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { getEscapeLayerManager } from "#lib/shared/keyboard/get-escape-layer-manager.js";
  import { isEditableKeyboardTarget } from "#lib/shared/keyboard/domain/shortcut-target-resolution.js";
  import type { PanelCoordinationState } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
  import {
    generateCardMorphName,
    lastGenerateCardMorphRan,
    morphGenerateCard,
  } from "../../shared/services/generate-card-morph";
  import CustomizeExpandedOverlay from "./CustomizeExpandedOverlay.svelte";
  import GenerationSettingsOverlay from "./GenerationSettingsOverlay.svelte";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import { generateCardFlight } from "../../shared/state/generate-card-flight.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import LOOPExpandedOverlay from "./LOOPExpandedOverlay.svelte";
  import SetupsPanel from "../presets/SetupsPanel.svelte";
  import TnDPanel from "./TnDPanel.svelte";
  import { expandedCardTitleId } from "./expanded-card-stage-props";
  import type { CustomizeOverlayProps } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
  import type {
    LoopStageProps,
    SetupsStageProps,
    TnDStageProps,
  } from "./expanded-card-stage-props";

  let {
    panelState,
    isDesktopLayout,
    loop,
    setups,
    tnd,
    footprintHeight = 0,
  }: {
    panelState: PanelCoordinationState;
    isDesktopLayout: boolean;
    /** Height of the cards' footprint (.card-grid) on side-by-side layouts,
     *  measured by the container; 0 while unmeasured. */
    footprintHeight?: number;
    loop: LoopStageProps;
    setups: SetupsStageProps;
    tnd: TnDStageProps;
  } = $props();

  const openCard = $derived(panelState.openGenerateCard);
  // Read on demand: only an open card needs the viewport. A window binding
  // read it as the stage mounted, forcing a layout of the half-built panel
  // every time Generate came back.
  const viewportHeight = $derived(innerHeight.current ?? 1000);
  const viewportWidth = $derived(innerWidth.current ?? 1000);
  // Customize stays in the cards' footprint only while that footprint is tall
  // enough for its headers and a grid of sixteen drawings at phone size. Under
  // it (a sideways phone, a short laptop window) the grid was a scrolling slot
  // of half-rows, so it takes the window instead. An unmeasured footprint
  // keeps the stage.
  // Timing and direction (one side: Free, six modes and Match turns) needs
  // about the same: in a shorter footprint it scrolled, down to a slot that
  // showed only Free on a sideways phone. It leaves the same way.
  const CUSTOMIZE_STAGE_MIN_HEIGHT = 480;
  const leavesShortFootprint = $derived(
    (openCard === "customize" || openCard === "tnd") &&
      footprintHeight > 0 &&
      footprintHeight < CUSTOMIZE_STAGE_MIN_HEIGHT
  );
  const destination = $derived(
    isDesktopLayout &&
      !(openCard === "loop" && viewportHeight < 700) &&
      !leavesShortFootprint
      ? "stage"
      : "viewport"
  );
  // A side-by-side window this short is a phone on its side: Customize takes
  // the whole screen there, as it does on a phone held upright.
  const SIDEWAYS_PHONE_MAX_HEIGHT = 520;
  // Widths up to this are a phone held upright, where a settings panel needs
  // the whole screen.
  const PHONE_MAX_WIDTH = 600;
  // From this height a stacked window has more room than a bottom panel uses,
  // so the panel floats centered instead of resting on the bottom edge with
  // most of the screen empty above it.
  const FLOAT_MIN_HEIGHT = 760;
  // How the viewport destination presents on a stacked layout. A phone fills
  // the screen, except LOOP and Setups, which stay bottom panels there
  // whatever the height. Anything wider floats on a tall window and rests on the bottom
  // edge on a short one. A desktop window too short for the LOOP stage keeps
  // its centered panel; Customize or Timing leaving a short footprint fills a sideways
  // phone and floats on anything taller.
  const presentation = $derived(
    destination !== "viewport"
      ? "stage"
      : isDesktopLayout
        ? openCard === "customize" || openCard === "tnd"
          ? viewportHeight < SIDEWAYS_PHONE_MAX_HEIGHT
            ? "fill"
            : "float"
          : "centered"
        : viewportWidth <= PHONE_MAX_WIDTH
          ? openCard === "loop" || openCard === "preset"
            ? "sheet"
            : "fill"
          : viewportHeight >= FLOAT_MIN_HEIGHT
            ? "float"
            : "sheet"
  );
  const customize = $derived(panelState.customizeOverlayProps);

  // The props the kept Customize panel is built from: the open snapshot while
  // open, otherwise the card's latest. Held, never cleared, so a close leaves
  // the panel built.
  let retainedCustomize = $state<CustomizeOverlayProps | null>(null);
  $effect.pre(() => {
    const next = customize ?? panelState.customizeOverlayPrimer;
    if (next) retainedCustomize = next;
  });
  // While the morph carries Customize open, the stage shows the panel's frame
  // and title only. Its tiles are thousands of elements; laying them out and
  // snapshotting them before the motion could start held a phone's tap back
  // for over a second, and they then had to be redrawn on every frame of it.
  const customizeStandIn = $derived(
    openCard === "customize" && generateCardFlight.opening === "customize"
  );
  // The kept panel is built while the page is idle. A first open that beats
  // that build waits for the landing too, rather than building in the tap.
  let customizeMountAllowed = $state(false);
  $effect.pre(() => {
    if (retainedCustomize && !customizeStandIn) customizeMountAllowed = true;
  });
  // Set when a stand-in gives way to the real panel, so only those contents
  // arrive with motion. A plain open already has the stage's own entrance.
  let customizeArriving = $state(false);
  $effect.pre(() => {
    if (customizeStandIn) customizeArriving = true;
    else if (openCard !== "customize") customizeArriving = false;
  });
  let customizeParking = $state<HTMLElement | null>(null);
  let customizeHost = $state<HTMLElement | null>(null);

  // Moves the built Customize panel into a stage root while Customize is
  // open, and back to its parking spot otherwise. On teardown the root has
  // already left the document, so the panel goes with it and is returned to
  // the parking spot from there.
  function holdCustomize(
    node: HTMLElement,
    params: { held: boolean; host: HTMLElement | null }
  ) {
    let current = params;
    const place = ({ held, host }: typeof params) => {
      if (!host) return;
      if (held) {
        if (host.parentNode !== node) node.append(host);
      } else if (host.parentNode === node) {
        customizeParking?.append(host);
      }
    };
    place(params);
    return {
      update(next: typeof params) {
        current = next;
        place(next);
      },
      destroy() {
        place({ ...current, held: false });
      },
    };
  }

  let root = $state<HTMLElement | null>(null);
  let editorHandoffInFlight = false;

  // A morph already carried the card in (or reduced motion says skip motion
  // entirely), so the stage root just appears; otherwise it scales in on its
  // own, the same panel-covers-a-card motion GenerationSettingsOverlay used
  // to do locally. Read fresh on every open, not cached, since a morph vs.
  // plain open is decided per-call. Svelte reads it again for the outro once
  // the intro has ended, so a close reflects the most recent morph call: a
  // close that went through morphGenerateCard is instant, and an external
  // plain close (closeAllPanels from another panel opener) inherits whatever
  // the previous call decided. That is a zero or a 250ms scale-out, never a
  // flicker, so it is left alone.
  function stageEntrance() {
    return lastGenerateCardMorphRan() || reducedMotion()
      ? { start: 1, duration: 0 }
      : { start: 0.95, duration: DURATION.normal };
  }

  // The bottom panel's backdrop fades on a plain open. A morph's own
  // crossfade of the page already brings it in, so it does not fade twice.
  function backdropMotion() {
    return {
      duration:
        lastGenerateCardMorphRan() || reducedMotion() ? 0 : DURATION.normal,
    };
  }

  // Svelte's scale and fade read the node's computed style before they start,
  // even at zero duration. After a morph that read lands inside the view
  // transition callback and lays out the panel it just mounted, so a
  // motionless entrance or exit skips the transition outright.
  function stageScale(
    node: HTMLElement,
    params: { duration: number; start: number }
  ) {
    return params.duration === 0 ? { duration: 0 } : popIn(node, params);
  }

  function backdropFade(node: Element, params: { duration: number }) {
    return params.duration === 0 ? { duration: 0 } : opaqueFade(node, params);
  }

  // A pre-effect, not $effect: its teardown has to run before the {#if}
  // below detaches the root. A morph close gives the root a zero-length
  // outro, so the block removes it synchronously, and Chrome moves focus to
  // <body> the moment a focused element leaves the DOM. A plain $effect
  // teardown runs after that and finds nothing inside the root to hand back.
  $effect.pre(() => {
    const card = openCard;
    if (!card) return;
    void tick().then(() => root?.focus({ preventScroll: true }));
    return () => {
      // Runs when the card changes or closes. Return focus to the card that
      // opened us, but only if focus is still somewhere inside this stage.
      // If it already moved elsewhere (e.g. the user clicked into the grid
      // before the close finished), pulling it back would be a surprise.
      if (!root?.contains(document.activeElement)) return;
      const wrapper = document.querySelector<HTMLElement>(
        `.card-wrapper[data-card-id="${card}"] button, .card-wrapper[data-card-id="${card}"] [tabindex="0"]`
      );
      if (card !== "loop") {
        wrapper?.focus({ preventScroll: true });
      }
    };
  });

  // Escape closes through the same layer manager that closes drawers and
  // modals, so a competing Escape shortcut never has to guess which layer
  // the user meant.
  $effect(() => {
    if (!openCard) return;
    return getEscapeLayerManager().register({
      id: "generate:expanded-card",
      canDismiss: () => true,
      dismiss: close,
    });
  });

  // The system Back closes the open card and leaves the page where it is.
  // Without this, Android's back gesture walked the history out of Generate
  // with the card still open. A sign-in box the card opens registers its own
  // watcher later, so Back closes that first.
  $effect(() => {
    if (!openCard) return;
    return watchBackOnlyToClose(close);
  });

  // Setups on a bottom panel is sized by its content, which changes height
  // when a tab, a sign-in answer or a list arrives. The panel moves to each
  // new height through the shared intrinsic-size owner instead of snapping.
  // A content change is a DOM change, so a MutationObserver (a microtask,
  // before paint) measures the new natural height and starts the motion from
  // the height on screen. A ResizeObserver only keeps that height current for
  // changes that are not mutations (a rotation); it never writes, because a
  // resize started inside it changed the observed box and raised a
  // ResizeObserver loop error. The frame returns to content sizing when the
  // ease lands.
  function followContentHeight(node: HTMLElement, active: boolean) {
    let motion: ReturnType<typeof createIntrinsicSizeMotion> | null = null;
    let mutations: MutationObserver | null = null;
    let sizes: ResizeObserver | null = null;
    let settled = 0;
    const follow = () => {
      if (!motion) return;
      const from = motion.currentSize() ?? settled;
      motion.cancel();
      const next = node.offsetHeight;
      settled = next;
      motion.resize(from, next);
    };
    const start = (on: boolean) => {
      mutations?.disconnect();
      sizes?.disconnect();
      motion?.cancel();
      mutations = null;
      sizes = null;
      motion = null;
      if (
        !on ||
        typeof MutationObserver === "undefined" ||
        typeof ResizeObserver === "undefined"
      )
        return;
      motion = createIntrinsicSizeMotion(node, { release: true });
      settled = node.offsetHeight;
      mutations = new MutationObserver(follow);
      // Not `style`: the motion writes the root's own height there.
      mutations.observe(node, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["class", "hidden"],
      });
      sizes = new ResizeObserver(() => {
        if (motion && motion.currentSize() === null)
          settled = node.offsetHeight;
      });
      sizes.observe(node);
    };
    start(active);
    return {
      update: start,
      destroy: () => start(false),
    };
  }

  // The side-by-side stage is intentionally non-modal: the workspace around
  // it remains actionable. Close after the click bubbles through its target,
  // so the outside control receives its normal interaction before the stage
  // changes the grid geometry. Never prevent or stop the event. If that
  // interaction requested the shared editor drawer, hold the drawer closed
  // until the card has visibly returned to its tile. The selected step still
  // highlights immediately, so the click is acknowledged while the two major
  // surfaces trade the right-hand workspace in a readable order.
  // The viewport destination fills the screen, so it keeps the explicit X
  // and Escape routes instead of manufacturing an unreachable click-away.
  $effect(() => {
    if (!openCard || destination !== "stage") return;

    const card = openCard;
    const dismissFromOutside = (event: MouseEvent): void => {
      if (!root || event.composedPath().includes(root)) return;
      // Controls the grown card reads from (the Level strip): changing one
      // changes what the card shows, so the card stays open to show it.
      if (
        event
          .composedPath()
          .some(
            (target) =>
              target instanceof HTMLElement &&
              target.dataset.keepsGenerateCard !== undefined
          )
      )
        return;

      // Svelte delegates component click handlers above the native document
      // listener. Defer to the next task so every delegated selection effect
      // has settled before deciding whether this was an editor handoff, a card
      // replacement, or only a plain dismissal.
      setTimeout(() => {
        // An outside card can replace this one in its own click handler. Do not
        // let the old stage's listener immediately close the new card.
        if (panelState.openGenerateCard !== card) return;

        if (panelState.pendingGenerateCardEditorHandoff) {
          startEditorHandoff();
        } else {
          close();
        }
      }, 0);
    };

    document.addEventListener("click", dismissFromOutside);
    return () => {
      document.removeEventListener("click", dismissFromOutside);
    };
  });

  // Most editor requests originate from a click outside the grown card and
  // are handled by the bubbling listener above. Keep this reactive fallback
  // for keyboard/programmatic selection paths so they receive the same
  // choreography instead of leaving a request waiting behind the card.
  $effect(() => {
    if (!openCard || !panelState.pendingGenerateCardEditorHandoff) return;
    startEditorHandoff();
  });

  function startEditorHandoff() {
    if (
      editorHandoffInFlight ||
      !openCard ||
      !panelState.pendingGenerateCardEditorHandoff
    ) {
      return;
    }

    editorHandoffInFlight = true;
    closeThen(() => {
      panelState.completeGenerateCardEditorHandoff();
      editorHandoffInFlight = false;
    });
  }

  // Panels wire this straight to a button's onclick, which hands it the click
  // event. Taking no arguments keeps that event out of closeThen's onSettled,
  // where it was called as a function once the morph settled (session triage,
  // "e is not a function" after closing Generator setups).
  function close() {
    closeThen();
  }

  function closeThen(onSettled?: () => void) {
    const card = openCard;
    if (!card) return;
    const returnLoopFocus =
      card === "loop" && !onSettled && !!root?.contains(document.activeElement);
    morphGenerateCard(card, () => panelState.closeGenerateCard(), {
      onSettled:
        onSettled || returnLoopFocus
          ? () => {
              onSettled?.();
              // The LOOP tile stays hidden through the card morph. A Svelte
              // tick lands too early, so focus it only after morph settlement.
              // Leave any newer focus target alone.
              if (
                !returnLoopFocus ||
                panelState.openGenerateCard ||
                document.activeElement !== document.body
              ) {
                return;
              }
              document
                .querySelector<HTMLElement>(
                  '.card-wrapper[data-card-id="loop"] button, .card-wrapper[data-card-id="loop"] [tabindex="0"]'
                )
                ?.focus({ preventScroll: true });
            }
          : undefined,
    });
  }

  // Focus inside a non-modal dialog owns the first Escape; the global
  // shortcut defers to it (see shouldDeferEscapeShortcut's role="dialog"
  // check), so it is answered here instead.
  //
  // Two ways a nested field can keep this Escape for itself: it already
  // handled the key (defaultPrevented), such as SavedSetupRow's rename input
  // canceling its own rename, or it is an editable target that has not called
  // preventDefault but still owns the first press by the escape-routing
  // contract. Either way the stage defers instead of closing on top of it.
  //
  // The stage checks only editable targets and defaultPrevented rather than
  // the shared shouldDeferEscapeShortcut owner list, because its own root is
  // already a non-modal role="dialog" answering the first Escape; applying
  // that list again here would have the stage defer to itself. LOOP's
  // selected component button does carry aria-expanded="true", one of the
  // list's other owners, and the stage intentionally still closes on top of
  // it: that button owns no Escape press of its own. [role='tree'],
  // [data-escape-shortcut-local] owners, and fullscreen are likewise not
  // deferred here, and none of Customize, LOOP, or Setups mounts something
  // that actually handles Escape itself.
  function onKeydown(event: KeyboardEvent): void {
    if (
      event.key !== "Escape" ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      event.defaultPrevented ||
      isEditableKeyboardTarget(event.target)
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    close();
  }
</script>

{#snippet body(titleId: string)}
  {#if openCard === "customize" && customizeStandIn}
    <!-- The real panel's own frame and header, so nothing that stays moves
         when the tiles arrive. No title id: the kept panel holds it. -->
    <GenerationSettingsOverlay
      title={t("create_ui_customize")}
      closeLabel={t("create_deep_close_customize")}
      onClose={close}
      entrance="none"
    >
      {#snippet actions()}
        {#if retainedCustomize?.onResetAll}
          <!-- Holds the header at the real panel's height, so the title and
               close button stay still when it lands. -->
          <span class="stand-in-action" aria-hidden="true" inert>
            <PanelButton variant="quiet">
              {t("settings_preset_reset_all")}
            </PanelButton>
          </span>
        {/if}
      {/snippet}
      {#snippet children()}{/snippet}
    </GenerationSettingsOverlay>
  {:else if openCard === "customize"}
    <!-- The kept panel, moved in by holdCustomize. -->
  {:else if openCard === "loop" && panelState.loopSelectedComponents && panelState.loopOnChange && panelState.loopCurrentType}
    <LOOPExpandedOverlay
      currentType={panelState.loopCurrentType}
      selectedComponents={panelState.loopSelectedComponents}
      onChange={panelState.loopOnChange}
      onClose={close}
      entrance="none"
      onLoopDisable={loop.onLoopDisable}
      rhythm={loop.rhythm}
      sequenceLength={loop.sequenceLength}
      onRhythmChange={loop.onRhythmChange}
      handRelationship={loop.handRelationship}
      closedByExtend={loop.closedByExtend}
      onPickNeedsFit={loop.onPickNeedsFit}
      layout="responsive"
      {titleId}
    />
  {:else if openCard === "tnd"}
    <TnDPanel
      handRelationship={tnd.handRelationship}
      propRelationship={tnd.propRelationship}
      matchHandTurns={tnd.matchHandTurns}
      level={tnd.level}
      blockedHandModes={tnd.blockedHandModes}
      startFeasibility={tnd.startFeasibility}
      section={panelState.tndPanelSection}
      onHandRelationshipChange={tnd.onHandRelationshipChange}
      onPropRelationshipChange={tnd.onPropRelationshipChange}
      onMatchHandTurnsChange={tnd.onMatchHandTurnsChange}
      onClose={close}
      {titleId}
    />
  {:else if openCard === "preset"}
    <SetupsPanel
      favoriteState={setups.favoriteState}
      isSignedOut={setups.isSignedOut}
      isPreview={setups.isPreview}
      isAnonymous={setups.isAnonymous}
      authKnown={setups.authKnown}
      onApply={setups.onApply}
      onRequestSaveAccount={setups.onRequestSaveAccount}
      onRequestSignIn={setups.onRequestSignIn}
      onClose={close}
      {titleId}
    />
  {/if}
{/snippet}

{#if retainedCustomize && customizeMountAllowed}
  {@const kept = retainedCustomize}
  <div class="customize-parking" bind:this={customizeParking}>
    <div class="customize-host" bind:this={customizeHost}>
      <CustomizeExpandedOverlay
        constraintPreset={kept.constraintPreset}
        handPathMode={kept.handPathMode}
        motionTypeFilter={kept.motionTypeFilter}
        startEndOptions={kept.startEndOptions}
        level={kept.level}
        gridMode={kept.gridMode}
        isFreeformMode={kept.isFreeformMode}
        styleBaseline={kept.styleBaseline}
        onConstraintPresetChange={kept.onConstraintPresetChange}
        onHandPathModeChange={kept.onHandPathModeChange}
        onMotionTypeFilterChange={kept.onMotionTypeFilterChange}
        onStartEndChange={kept.onStartEndChange}
        onResetAll={kept.onResetAll}
        onClose={close}
        entrance="none"
        active={openCard === "customize" && !customizeStandIn}
        session={kept}
        titleId={expandedCardTitleId("customize")}
      />
    </div>
  </div>
{/if}

{#key destination}
  {#if destination === "viewport"}
    {#if openCard && (presentation === "sheet" || presentation === "float")}
      <!-- Pointer-only: X and Escape are the keyboard and screen reader
           routes to the same close. -->
      <div
        class="expanded-card-backdrop"
        aria-hidden="true"
        onclick={() => close()}
        use:portal={appOverlayLayer()}
        transition:backdropFade={backdropMotion()}
      ></div>
    {/if}
    {#if openCard}
      <div
        class="expanded-card-stage"
        data-destination="viewport"
        data-presentation={presentation}
        data-card-id={openCard}
        data-contents-arriving={customizeArriving && !customizeStandIn
          ? ""
          : undefined}
        role="dialog"
        aria-labelledby={expandedCardTitleId(openCard)}
        tabindex="-1"
        bind:this={root}
        onkeydown={onKeydown}
        use:holdCustomize={{
          held: openCard === "customize" && !customizeStandIn,
          host: customizeHost,
        }}
        use:portal={appOverlayLayer()}
        use:followContentHeight={presentation === "sheet" &&
          openCard === "preset"}
        use:claimedViewTransitionName={{
          name: generateCardMorphName(openCard),
        }}
        transition:stageScale={stageEntrance()}
      >
        {@render body(expandedCardTitleId(openCard))}
      </div>
    {/if}
  {:else if openCard}
    <div
      class="expanded-card-stage"
      data-destination="stage"
      data-card-id={openCard}
      data-contents-arriving={customizeArriving && !customizeStandIn
        ? ""
        : undefined}
      role="dialog"
      aria-labelledby={expandedCardTitleId(openCard)}
      tabindex="-1"
      bind:this={root}
      onkeydown={onKeydown}
      use:holdCustomize={{
        held: openCard === "customize" && !customizeStandIn,
        host: customizeHost,
      }}
      use:claimedViewTransitionName={{
        name: generateCardMorphName(openCard),
      }}
      transition:stageScale={stageEntrance()}
    >
      {@render body(expandedCardTitleId(openCard))}
    </div>
  {/if}
{/key}

<style>
  .expanded-card-stage {
    /* The panels inside are absolute inset 0 (GenerationSettingsOverlay and
       LOOPExpandedOverlay both are), so this box is what sets their size. */
  }

  .customize-parking {
    display: none;
  }

  /* No box of its own: the panel inside sizes to the stage root. The
     presentation rules below reach through it with :global, since it is
     moved into the root at runtime where the compiler cannot see it. */
  .customize-host {
    display: contents;
  }

  /* The tiles and header actions arrive once the stand-in has landed; the
     frame, title and close button were already there. */
  .expanded-card-stage[data-contents-arriving]
    > :global(.customize-host)
    > :global(.generation-settings-overlay)
    > :global(:not(.overlay-header)),
  .expanded-card-stage[data-contents-arriving]
    > :global(.customize-host)
    :global(.overlay-header > :not(.overlay-title, .close-button)) {
    animation: card-contents-arrive var(--duration-normal) var(--ease-out) both;
  }

  .stand-in-action {
    display: contents;
    visibility: hidden;
  }

  @keyframes card-contents-arrive {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  .expanded-card-stage:focus-visible {
    outline: 2px solid var(--primary-color, #6366f1);
    outline-offset: 2px;
  }

  .expanded-card-stage[data-destination="stage"] {
    position: absolute;
    inset: 0;
    z-index: 100;
  }

  .expanded-card-stage[data-destination="stage"][data-card-id="loop"] {
    /* Use the card area as the height limit, including for a long Combo. */
    display: flex;
    align-items: center;
    justify-content: center;
    width: min(100%, 880px);
    height: 100%;
    margin-inline: auto;
  }

  /* The cards' box is shorter than a Combo with its settings and summary
     (527px against 564px on a 1440x900 laptop), and the choices scrolled
     inside the panel. The panel stays centred on the cards but may grow into
     the empty bands above and below them, up to the settings area under the
     Level bar (100cqh is the settings-grid container). */
  .expanded-card-stage[data-destination="stage"][data-card-id="loop"]
    > :global(.loop-expanded-overlay) {
    position: relative;
    inset: auto;
    width: 100%;
    min-height: 0;
    max-height: max(
      100%,
      calc(100cqh - var(--generate-level-toolbar-height, 4.75rem) - 1.5rem)
    );
  }

  /* A phone held upright, or Customize or Timing on a phone held sideways: the whole
     screen, bottom nav included. */
  .expanded-card-stage[data-presentation="fill"] {
    /* behind the status bar: the stage's surface runs under it; the panel inside pads below it */
    position: fixed;
    inset: 0;
    z-index: var(--z-drawer, 400);
    background: var(--theme-surface, #101018);
  }

  /* Edge to edge: the overlay chrome's rounded border is for the in-grid
     case. */
  .expanded-card-stage[data-presentation="fill"]
    > :global(.generation-settings-overlay),
  .expanded-card-stage[data-presentation="fill"]
    > :global(.customize-host)
    > :global(.generation-settings-overlay) {
    border-radius: 0;
    border: none;
    /* The panel's own background runs under the status bar, so its words
       start below it with no seam. */
    padding-top: calc(16px + var(--safe-top));
    padding-bottom: calc(16px + var(--safe-bottom));
    /* A phone on its side has its notch on one of these. */
    padding-left: calc(16px + var(--safe-left));
    padding-right: calc(16px + var(--safe-right));
  }

  /* A desktop window too short for the LOOP stage: centered over the dimmed
     workspace. */
  .expanded-card-stage[data-presentation="centered"] {
    position: fixed;
    inset: 0;
    z-index: var(--z-drawer, 400);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: calc(16px + var(--safe-top)) 16px 16px;
    background: color-mix(
      in srgb,
      var(--theme-surface, #101018) 76%,
      transparent
    );
  }

  .expanded-card-stage[data-presentation="centered"]
    > :global(.loop-expanded-overlay) {
    position: relative;
    inset: auto;
    width: min(100%, 880px);
    max-height: calc(100dvh - 32px - var(--safe-top));
  }

  .expanded-card-backdrop {
    /* behind the status bar: a dim with no content of its own */
    position: fixed;
    inset: 0;
    z-index: var(--z-drawer, 400);
    background: color-mix(
      in srgb,
      var(--theme-surface, #101018) 76%,
      transparent
    );
  }

  /* The bottom panel. The stage root is the panel's own box, not a full-screen
     layer around it, so the card morph carries the card into the panel. The
     height fits Timing and direction (460px), Setups and LOOP without
     scrolling at an unfolded foldable's 707px width. Customize gets a taller
     box below, and its overview fits whatever box it gets. */
  .expanded-card-stage[data-presentation="sheet"] {
    position: fixed;
    inset: auto 0 0;
    z-index: calc(var(--z-drawer, 400) + 1);
    width: min(100%, 880px);
    height: min(30rem, calc(100dvh - 16px - var(--safe-top)));
    margin-inline: auto;
  }

  /* Customize draws its sixteen-cell placement previews as large as its box
     allows (customize-overview-layout.ts). In a 30rem box they dropped to
     plain rows, so it takes up to 46rem wherever the window has it. */
  .expanded-card-stage[data-presentation="sheet"][data-card-id="customize"] {
    height: min(46rem, calc(100dvh - 16px - var(--safe-top)));
  }

  /* LOOP's content has a height of its own (a Combo is taller than a Single),
     so it sizes its panel. */
  .expanded-card-stage[data-presentation="sheet"][data-card-id="loop"] {
    height: auto;
  }

  .expanded-card-stage[data-presentation="sheet"][data-card-id="loop"]
    > :global(.loop-expanded-overlay) {
    position: relative;
    inset: auto;
    max-height: calc(100dvh - 16px - var(--safe-top));
  }

  /* Setups sizes its panel by its content, up to the screen less a strip of
     the dimmed page to tap away on. With a long list the panel stops there
     and only the list scrolls. followContentHeight moves the height. */
  .expanded-card-stage[data-presentation="sheet"][data-card-id="preset"] {
    display: flex;
    flex-direction: column;
    height: auto;
    max-height: calc(100dvh - 16px - var(--safe-top));
    overflow: hidden;
  }

  .expanded-card-stage[data-presentation="sheet"][data-card-id="preset"]
    > :global(.generation-settings-overlay) {
    position: relative;
    inset: auto;
    flex: 1 1 auto;
    min-height: 0;
  }

  /* The panel rests on the bottom edge: only its top corners round. */
  .expanded-card-stage[data-presentation="sheet"]
    > :global(.generation-settings-overlay),
  .expanded-card-stage[data-presentation="sheet"]
    > :global(.customize-host)
    > :global(.generation-settings-overlay),
  .expanded-card-stage[data-presentation="sheet"]
    > :global(.loop-expanded-overlay) {
    border-bottom: none;
    border-end-start-radius: 0;
    border-end-end-radius: 0;
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }

  /* A stacked window with room to spare: the panel floats centered over the
     dimmed workspace. The root is still the panel's own box, so the card
     morph lands in it, and the panel keeps its full rounded border. */
  .expanded-card-stage[data-presentation="float"] {
    position: fixed;
    inset: 0;
    top: var(--safe-top);
    margin: auto;
    z-index: calc(var(--z-drawer, 400) + 1);
    width: min(100% - 32px, 880px);
    height: min(30rem, calc(100dvh - 32px - var(--safe-top)));
  }

  /* 46rem fits Customize's two placement previews at their width-capped size
     beside the Style controls, up to the 880px width. */
  .expanded-card-stage[data-presentation="float"][data-card-id="customize"] {
    height: min(46rem, calc(100dvh - 32px - var(--safe-top)));
  }

  /* LOOP's content sizes its panel (a Combo is taller than a Single). */
  .expanded-card-stage[data-presentation="float"][data-card-id="loop"] {
    height: fit-content;
    max-height: calc(100dvh - 32px - var(--safe-top));
  }

  .expanded-card-stage[data-presentation="float"][data-card-id="loop"]
    > :global(.loop-expanded-overlay) {
    position: relative;
    inset: auto;
    max-height: calc(100dvh - 32px - var(--safe-top));
  }
</style>
