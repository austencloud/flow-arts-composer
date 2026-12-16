<!--
  /test/live-prop-picker — the live picker tiles on a page of their own.

  A generated LOOP plays in the app's main player behind the real Change Prop
  sheet, which plays it in every tile with that tile's prop. Not linked from
  the app.
    ?live=0      no sequence loaded: today's still tiles
    ?hand=left   Left picked (also right): the other hand keeps Double Staff
    ?pause=1     the main animation paused: the tiles keep their own clock
    ?bpm=N       speed
-->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { page } from "$app/state";
  import AnimatorCanvas from "#lib/shared/animation-engine/components/AnimatorCanvas.svelte";
  import { getAnimationPlaybackController } from "#lib/shared/animation-engine/get-animation-playback-controller.js";
  import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";
  import { createAnimationPanelState } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
  import { orientationCycleExtender } from "#lib/features/create/generate/circular/services/orientation-cycle-extender.js";
  import { getGenerationOrchestrator } from "#lib/features/create/generate/shared/get-generation-orchestrator.js";
  import { InfiniteSequenceGenerator } from "#lib/features/landing/services/infinite-sequence-generator.js";
  import type { SpinnerMetricsRepository } from "#lib/features/landing/services/spinner-metrics-repository.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import type { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import PropSelectionSheet from "#lib/shared/settings/components/tabs/prop-type/PropSelectionSheet.svelte";

  const params = page.url.searchParams;
  const live = params.get("live") !== "0";
  const paused = params.get("pause") === "1";
  const bpm = Number(params.get("bpm") ?? 60);
  const startHand = params.get("hand");

  const animationState = createAnimationPanelState({ ephemeral: true });
  let controller: AnimationPlaybackController | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  let hand = $state<"both" | "left" | "right">(
    startHand === "left" || startHand === "right" ? startHand : "both"
  );
  let leftPropType = $state<PropType>(PropType.STAFF);
  let rightPropType = $state<PropType>(PropType.STAFF);
  let sheetOpen = $state(false);
  let ready = $state(false);
  let error = $state("");
  let isPlaying = $state(false);
  let currentStep = $state(0);

  const gridMode = $derived(
    (animationState.sequenceData?.gridMode ?? null) as GridMode | null
  );

  async function startLoop(): Promise<void> {
    const generator = new InfiniteSequenceGenerator(
      getGenerationOrchestrator(),
      // The landing's repository counts every LOOP made in the live database;
      // a test page must never write there.
      { incrementGeneratedCount: async () => 0 } as unknown as SpinnerMetricsRepository,
      orientationCycleExtender
    );
    const next = await generator.generateInitial();
    if (!next) throw new Error("No LOOP came back from the generator.");
    animationState.setShouldLoop(true);
    if (!controller?.initialize(next.sequence, animationState)) {
      throw new Error("Playback failed to start.");
    }
    controller.setSpeed(bpm / 60);
    if (!paused && !animationState.isPlaying) controller.togglePlayback();
    ready = true;
    // The sheet decides at opening whether its tiles play.
    sheetOpen = true;
  }

  onMount(() => {
    controller = getAnimationPlaybackController();
    pollTimer = setInterval(() => {
      if (animationState.isPlaying !== isPlaying) isPlaying = animationState.isPlaying;
      if (animationState.currentStep !== currentStep) currentStep = animationState.currentStep;
    }, 50);

    if (!live) {
      ready = true;
      sheetOpen = true;
      return;
    }
    startLoop().catch((cause: unknown) => {
      error = cause instanceof Error ? cause.message : "The LOOP did not start.";
    });
  });

  onDestroy(() => {
    if (pollTimer !== null) clearInterval(pollTimer);
    controller?.dispose(animationState);
    animationState.dispose();
  });
</script>

<svelte:head>
  <title>Live prop picker test</title>
</svelte:head>

<main class="stage">
  {#if error}
    <p class="error">{error}</p>
  {:else if ready}
    <div class="canvas">
      <AnimatorCanvas
        leftProp={animationState.leftPropState}
        rightProp={animationState.rightPropState}
        leftPropType={String(leftPropType)}
        rightPropType={String(rightPropType)}
        gridVisible
        {gridMode}
        sequenceData={animationState.sequenceData}
        {currentStep}
        {isPlaying}
        hideHeader
        hideProgressBar
        hideStepNumbers
        hideTkaGlyph
        hidePathLines
        disableContextMenu
        fillContainer
      />
    </div>
  {/if}
  {#if !sheetOpen}
    <button class="reopen" type="button" onclick={() => (sheetOpen = true)}>
      Change prop
    </button>
  {/if}
</main>

<PropSelectionSheet
  bind:isOpen={sheetOpen}
  selectedPropType={hand === "right" ? rightPropType : leftPropType}
  color={hand === "right" ? "red" : "blue"}
  onSelect={(next) => {
    if (hand !== "right") leftPropType = next;
    if (hand !== "left") rightPropType = next;
  }}
  handProps={{
    hand,
    leftPropType,
    rightPropType,
    onHandChange: (next) => (hand = next),
  }}
/>

<style>
  .stage {
    /* behind the status bar: a full-bleed backdrop for the test page; the sheet keeps its own safe edges. */
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #05060a;
  }

  .canvas {
    width: min(100vw, 100vh);
    height: min(100vw, 100vh);
  }

  .reopen {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    min-height: 48px;
    padding: 0 20px;
    border-radius: 24px;
    border: 1px solid rgb(255 255 255 / 20%);
    background: rgb(255 255 255 / 8%);
    color: #fff;
    font: inherit;
  }

  .error {
    color: #fff;
  }
</style>
