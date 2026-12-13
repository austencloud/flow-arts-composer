<!-- LoopWorkbench - Construct's own pickers under a LOOP bar. A finished LOOP
     takes the pickers' place, and so do its film and all five side by side. -->
<script lang="ts">
  import { setOptionControlsHostContext } from "#lib/features/create/construct/option-picker/context/option-controls-host-context.js";
  import { setOptionMarkContext } from "#lib/features/create/construct/option-picker/context/option-mark-context.js";
  import { isConstructPhoneTier } from "#lib/features/create/construct/services/construct-phone-split.js";
  import { loopMadeFit } from "#lib/features/create/shared/components/sequence-actions/sequence-actions-fit.svelte";
  import { getCreateModuleContext } from "#lib/features/create/shared/context/create-module-context.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { onDestroy, untrack, type Snippet } from "svelte";
  import { getLoopBuilderContext } from "../context/loop-builder-context";
  import { recipeLook } from "../domain/loop-families";
  import { pickKey } from "../domain/loop-words";
  import { madeLoopPanelAsk } from "../domain/made-loop-fit";
  import LoopBar from "./LoopBar.svelte";
  import LoopCompare from "./LoopCompare.svelte";
  import LoopDone from "./LoopDone.svelte";
  import LoopExplainer from "./LoopExplainer.svelte";
  import LoopFilm from "./LoopFilm.svelte";
  import LoopTypeMenu from "./LoopTypeMenu.svelte";

  let {
    tools,
  }: {
    /** Construct's start and step pickers. */
    tools: Snippet<[boolean]>;
  } = $props();

  const { state: loop } = getLoopBuilderContext();
  const { layout, panelState } = getCreateModuleContext();
  const menuId = "loop-type-menu-list";

  let menuOpen = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
  let film = $state<LoopFilm | null>(null);
  let stageHeight = $state(0);

  const shown = $derived.by(() => {
    if (loop.view === "watch" && loop.made) return "watch";
    if (loop.view === "compare") return "compare";
    return loop.stage === "made" ? "done" : "tools";
  });
  /** The closing steps can spare a line above them for what they are. On a
   *  short phone the bar, right above, says it instead. */
  const roomy = $derived(stageHeight >= 320);

  // On a phone the made LOOP in the step grid is the picture that matters.
  // While its panel shows, the tool panel asks the layout for only the height
  // the bar and that panel fill, and the grid takes the rest. The film, all
  // five, the pickers, Sequence Actions' drawer (it asks for its own height),
  // a step open in the editor, side by side and wider screens keep the usual
  // split (madeLoopPanelAsk).
  let workbenchHeight = $state(0);
  let workbenchWidth = $state(0);
  let doneNeed = $state(0);
  // On the stacked phone tier the made panel takes its compact form, sized
  // from its width alone, so shrinking the tool panel to fit it cannot reflow
  // it and ask again (see sequence-actions-panel-height). Elsewhere the panel
  // keeps its usual form and asks for nothing.
  const compact = $derived(
    isConstructPhoneTier({
      width: workbenchWidth,
      stacked: !layout.shouldUseSideBySideLayout,
    })
  );
  const ask = $derived(
    madeLoopPanelAsk({
      showsMade: shown === "done",
      compact,
      drawerOpen: panelState.isSequenceActionsPanelOpen,
      stepOpen: panelState.isStepEditorPanelOpen,
      doneNeed,
      workbenchHeight,
      stageHeight,
    })
  );
  $effect(() => {
    loopMadeFit.set(ask);
  });
  onDestroy(() => loopMadeFit.set(0));

  // Construct's list puts this mark on the steps that close the LOOP, and
  // stands them together on a page of their own when Make asks for one.
  const mark = $derived.by(() => {
    if (!loop.marks) return null;
    const { icon, color, on } = recipeLook(loop.recipe, null);
    return { icon, color, on, label: t("create_loop_mark_label") };
  });
  setOptionMarkContext({
    get mark() {
      return mark;
    },
    get onlyMarked() {
      return loop.closing;
    },
    title: (count) => (roomy ? t(pickKey(count)) : null),
    showAll: {
      get label() {
        return t("create_loop_show_all");
      },
      press: loop.showAllSteps,
    },
    isMarked: loop.isMarked,
    onListed: loop.noteListed,
  });
  // The bar says what to do next; the steps come straight after it.
  setOptionControlsHostContext({ preferTucked: () => true });

  function closeMenu(): void {
    if (!menuOpen) return;
    menuOpen = false;
    trigger?.focus({ preventScroll: true });
  }

  // The menu stays open while changes are picked in it, whatever a pick does
  // to the steps. Make stands in the step grid, outside this panel, so a
  // press of Make closes the menu.
  $effect(() => {
    void loop.presses;
    untrack(closeMenu);
  });
  // So does any other press outside this panel: Undo, or a step in the grid.
  let bench = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !bench?.contains(event.target))
        closeMenu();
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  });

  onDestroy(() => (menuOpen = false));
</script>

<div
  class="workbench"
  bind:this={bench}
  bind:clientHeight={workbenchHeight}
  bind:clientWidth={workbenchWidth}
>
  <LoopBar
    {menuOpen}
    {menuId}
    quiet={roomy && loop.closing && shown === "tools"}
    onToggleMenu={() => (menuOpen = !menuOpen)}
    onReplay={() => film?.replay()}
    bind:trigger
  />
  <div class="stage" bind:clientHeight={stageHeight}>
    <!-- The pickers stay mounted under the film and All five, so they come
         back already drawn. -->
    <div class="tools" class:away={shown !== "tools"} inert={shown !== "tools"}>
      {@render tools(true)}
    </div>
    <div class="over" class:idle={shown === "tools"}>
      <Crossfade key={shown} fill duration={DURATION.emphasis}>
        {#if shown === "watch" && loop.made}
          <LoopFilm made={loop.made} bind:this={film} />
        {:else if shown === "compare"}
          <LoopCompare />
        {:else if shown === "done"}
          <LoopDone {compact} bind:need={doneNeed} />
        {/if}
      </Crossfade>
    </div>
  </div>
  <LoopTypeMenu id={menuId} open={menuOpen} onClose={closeMenu} />
  <LoopExplainer />
</div>

<style>
  .workbench {
    --loop-tab: #ec4899;
    --loop-tap: var(--alt-touch-target, 36px);
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    color: var(--theme-text);
    container: loop / size;
  }

  /* Construct's pickers lift their own rows (the filter row sits at z-index
     20); kept in a layer of their own, they stay under the LOOP bar and the
     LOOP type menu. */
  .stage {
    position: relative;
    isolation: isolate;
    display: grid;
    flex: 1;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-height: 0;
  }

  .tools,
  .over {
    position: relative;
    grid-area: 1 / 1;
    min-width: 0;
    min-height: 0;
  }

  /* Construct's pickers size themselves against the room they really get,
     under the bar, not the whole panel. */
  .tools {
    display: flex;
    flex-direction: column;
    container: tool-panel / size;
    transition:
      opacity var(--duration-normal) var(--ease-standard) var(--duration-normal),
      visibility 0s linear var(--duration-normal);
  }

  .tools.away {
    opacity: 0;
    visibility: hidden;
    transition:
      opacity var(--duration-normal) var(--ease-standard),
      visibility 0s linear var(--duration-normal);
  }

  .over.idle {
    pointer-events: none;
  }

  /* Tablets and computers: full-size buttons. */
  @media (min-width: 48rem) and (min-height: 34rem) {
    .workbench {
      --loop-tap: var(--min-touch-target, 44px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tools,
    .tools.away {
      transition: none;
    }
  }
</style>
