<!--
  ScenePropPicker composes the canonical prop gallery with controls that only
  exist in a spatial scene. BentoPropGrid owns prop cards, family popovers,
  access rules, and Buugeng chirality. This adapter owns only the supported 3D
  catalog plus fan and finish builds.

  A performer-scoped host receives only the parts a control changed, never
  the whole resolved build: a full build stored as an override would pin every
  part, the triangle grip included, and the global Grip pills would stop
  reaching that performer.
-->
<script lang="ts">
  import {
    propFinishState,
    propHasFanAppearanceOptions,
    propHasFinishVariants,
    type PropBuild,
    type PropFinish,
  } from "@austencloud/scene-3d";
  import { tick } from "svelte";
  import { clampFanBuild } from "#lib/shared/3d/domain/fan-appearance.js";

  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import BentoPropGrid from "#lib/shared/settings/components/tabs/prop-type/BentoPropGrid.svelte";
  import FanAppearancePicker from "#lib/shared/pictograph/prop/components/FanAppearancePicker.svelte";
  import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import { createGlobalChiralitySeam } from "#lib/shared/settings/components/tabs/prop-type/prop-chirality-seam.js";
  import { createLayoutMotion } from "#lib/shared/transitions/layout-flip.js";
  import { motionDuration } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import {
    finishPreviewOptions,
    SCENE_PROP_TYPES,
  } from "../../domain/scene-prop-catalog";
  import { toScenePropType } from "../../domain/scene-prop-type";
  import PropBuildPicker from "./PropBuildPicker.svelte";
  import {
    writeFanAppearance,
    writeFinish,
    type PropBuildPatchSink,
  } from "./scene-prop-build-writes";
  import {
    syncTriadBuildToScene,
    syncTriangleGripToScene,
  } from "./scene-prop-picker-grip-sync.svelte";

  interface Props {
    /** Null means All Performers currently contains more than one prop type. */
    currentProp: PropType | null;
    onSelect: (propType: PropType) => void;
    /** The selected performer's colour becomes this picker's local accent. */
    accentColor?: string;
    showBareHands?: boolean;
    /** Resolved build for a performer-scoped host. Omit for the scene default. */
    build?: PropBuild;
    /**
     * Writes the changed parts into a performer override. Omit to write the
     * scene default.
     */
    onBuildChange?: PropBuildPatchSink;
    /**
     * One page's height in the phone edit view. Every prop then shares the
     * first page, and the styles and builds follow on the next.
     */
    pageHeight?: number;
  }

  let {
    currentProp,
    onSelect,
    accentColor,
    showBareHands = true,
    build: buildOverride,
    onBuildChange,
    pageHeight = 0,
  }: Props = $props();
  const paged = $derived(pageHeight > 0);

  const build = $derived(clampFanBuild(buildOverride ?? propFinishState.build));
  const chirality = createGlobalChiralitySeam();

  // One way, settings to scene: see scene-prop-picker-grip-sync.svelte.ts.
  // A performer-scoped host still keeps its own build in `build` above; this
  // effect only ever writes the scene default, never a performer override.
  $effect(syncTriangleGripToScene);
  $effect(syncTriadBuildToScene);
  const scenePropType = $derived(
    currentProp === null ? null : toScenePropType(currentProp)
  );

  const showFinishes = $derived(
    scenePropType !== null && propHasFinishVariants(scenePropType)
  );
  const showFanAppearance = $derived(
    scenePropType !== null && propHasFanAppearanceOptions(scenePropType)
  );
  const showBuildControls = $derived(showFinishes || showFanAppearance);
  const fanAppearance = $derived<FanAppearance>({
    build: build.fanBuild,
    frameColor: build.fanFrameColor,
    cover: build.fanCover,
  });

  const buildPanelKey = $derived(currentProp ?? "mixed");
  const buildLayoutSignature = $derived(
    [
      buildPanelKey,
      build.fanBuild,
      showFinishes,
      build.fanFrameColor,
      build.fanCover,
    ].join(":")
  );

  const finishOptions = $derived(
    finishPreviewOptions(currentProp ?? PropType.TRIAD)
  );

  function chooseFinish(finish: PropFinish): void {
    writeFinish(finish, onBuildChange);
  }

  function chooseFanAppearance(appearance: FanAppearance): void {
    writeFanAppearance(appearance, onBuildChange);
  }

  let buildStageElement: HTMLDivElement | null = $state(null);
  let previousBuildPanelKey: PropType | "mixed" | null = null;
  let previousBuildLayoutSignature: string | null = null;
  let buildLayoutTransitionToken = 0;

  const buildLayoutMotion = createLayoutMotion({
    getRoot: () => buildStageElement,
    groups: [
      { selector: "[data-build-layout-key]", datasetKey: "buildLayoutKey" },
    ],
    getDuration: () => motionDuration(DURATION.emphasis),
  });

  // Fan add-ons can change the surviving controls' geometry. Capture their old
  // boxes before Svelte recomposes the panel so the change remains legible.
  $effect.pre(() => {
    const panelKey = buildPanelKey;
    const signature = buildLayoutSignature;
    const samePanel = previousBuildPanelKey === panelKey;
    const changed =
      previousBuildLayoutSignature !== null &&
      previousBuildLayoutSignature !== signature;

    previousBuildPanelKey = panelKey;
    previousBuildLayoutSignature = signature;
    if (!samePanel || !changed || !buildStageElement) return;

    const captured = buildLayoutMotion.capture();
    const token = ++buildLayoutTransitionToken;
    void tick().then(() => {
      if (token !== buildLayoutTransitionToken) return;
      if (captured) buildLayoutMotion.play();
    });
  });
</script>

<div
  class="scene-prop-picker"
  class:paged
  style:--prop-page-height={paged ? `${pageHeight}px` : null}
  style:--prop-picker-accent={accentColor || null}
  style:--theme-accent={accentColor || null}
>
  <div
    bind:this={buildStageElement}
    class="build-stage"
    aria-hidden={!showBuildControls}
    inert={!showBuildControls}
  >
    <Crossfade key={buildPanelKey} duration={DURATION.normal} animateHeight>
      {#if showFanAppearance}
        <div data-build-layout-key="fan-build">
          <FanAppearancePicker
            value={fanAppearance}
            onchange={chooseFanAppearance}
          />
        </div>
      {:else if showFinishes}
        <div class="finish-picker">
          <PropBuildPicker
            label="Finish"
            value={build.finish}
            options={finishOptions}
            onchange={chooseFinish}
          />
        </div>
      {:else}
        <div class="build-controls-empty" aria-hidden="true"></div>
      {/if}
    </Crossfade>
  </div>

  <div class="canonical-prop-gallery">
    <BentoPropGrid
      selectedPropType={currentProp}
      color={accentColor ?? "blue"}
      {onSelect}
      variant="inline"
      scrollMode="host"
      flat={paged}
      fill={paged}
      wholeNames={paged}
      stylesAfter={paged}
      sizeInBar={paged}
      allowedProps={SCENE_PROP_TYPES}
      showColors={false}
      {fanAppearance}
      onFanAppearanceChange={chooseFanAppearance}
      includeBareHands={showBareHands}
      {chirality}
    />
  </div>
</div>

<style>
  .scene-prop-picker {
    --prop-picker-accent: var(--theme-accent, #67a8ff);
    container-type: inline-size;
    display: grid;
    gap: 12px;
    min-width: 0;
  }

  .build-stage,
  .canonical-prop-gallery,
  .build-stage :global(.crossfade) {
    min-width: 0;
  }

  .canonical-prop-gallery :global(.grid-scroll) {
    padding: 0;
  }

  /* A page of the phone edit view: every prop on the first page, the styles
     and the builds after it. The grid's scroller is exactly one page tall,
     so the tiles share it. A family opened for its styles hugs its tiles
     instead, and the pages carry them. */
  .scene-prop-picker.paged .canonical-prop-gallery {
    order: -1;
  }

  /* The fan's look opened from its tile shows the same looks the build
     stage would repeat below it. */
  .scene-prop-picker.paged:has(:global(.grid-scroll.drilled)) .build-stage {
    display: none;
  }

  /* A band wide enough seats the fan's nine looks five across (5 + 4), so
     each row of them is one page with nothing left alone. */
  @container (min-width: 30rem) {
    .scene-prop-picker.paged :global(.fan-look-drill .option-grid) {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  .scene-prop-picker.paged .canonical-prop-gallery :global(.prop-grid-root) {
    height: auto;
  }

  .scene-prop-picker.paged .canonical-prop-gallery :global(.grid-scroll:not(.drilled)) {
    flex: none;
    height: var(--prop-page-height);
    overflow: hidden;
  }

  .build-controls-empty {
    height: 0;
  }

  .finish-picker {
    min-width: 0;
  }

  .fan-build-layout {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    align-items: stretch;
    gap: 12px;
    min-width: 0;
  }

  .fan-build-primary {
    --build-option-count: 4;
    grid-column: 1 / -1;
    grid-row: 1;
  }

  @container (max-width: 499px) {
    .fan-build-primary {
      --build-option-count: 2;
    }
  }

  @container (min-width: 620px) and (max-width: 759px) {
    .fan-build-layout.has-customization .fan-build-primary {
      --build-option-count: 2;
    }
  }

  .fan-customization {
    grid-column: 1 / -1;
  }

  @container (min-width: 620px) {
    .fan-build-layout.has-customization .fan-build-primary {
      grid-column: span 8;
    }

    .fan-customization {
      grid-column: 9 / -1;
      grid-row: 1;
    }
  }

  .fan-build-primary,
  .fan-modifier {
    min-width: 0;
  }

  .fan-customization {
    min-width: 0;
    padding: 10px 12px 12px;
    border: 1px solid
      color-mix(in srgb, var(--prop-picker-accent) 22%, transparent);
    border-radius: var(--settings-border-radius-lg, 16px);
    background:
      linear-gradient(
        135deg,
        color-mix(in srgb, var(--prop-picker-accent) 8%, transparent),
        transparent 58%
      ),
      color-mix(in srgb, var(--theme-card-bg) 40%, transparent);
  }

  .customization-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
    color: color-mix(in srgb, var(--prop-picker-accent) 66%, white);
    font-size: var(--font-size-compact, 12px);
    font-weight: 800;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .customization-heading strong {
    color: var(--theme-text-dim);
    font-size: 0.92em;
    font-weight: 700;
    letter-spacing: 0.03em;
  }

  .fan-modifier-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    min-width: 0;
  }

  .cover-modifier {
    grid-column: 1 / -1;
  }

  .fan-modifier-grid.has-frame-color .frame-color-modifier {
    grid-column: 1;
  }

  .fan-modifier-grid.has-frame-color .cover-modifier {
    grid-column: 2;
  }
</style>
