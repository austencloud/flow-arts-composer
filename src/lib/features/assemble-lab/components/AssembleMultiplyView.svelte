<script lang="ts">
  /**
   * AssembleMultiplyView
   *
   * Multiply, after Assemble's Complete: the finished sequence as a tunnel,
   * copies of it turned around the centre, with a 2 / 4 / 8 switch under it.
   * The tunnel is the viewer's own TunnelArtView, set up the way the Tunnel
   * method preview (method-previews/TunnelScene.svelte) sets one up: its own
   * effects, visibility, animation settings and colours, and a controller that
   * saves nothing, so neither the viewer's settings nor the sequence change.
   * The front performer keeps red and blue; the copies take the tunnel's
   * colours by place. When it opens, the copies bloom out of the one
   * performer with the viewer's own bloom (copyReveal).
   */
  import { cubicOut } from "svelte/easing";
  import { Tween } from "svelte/motion";
  import { createAnimationSettingsState } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import { AnimationVisibilityStateManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { DEFAULT_EFFECTS_CONFIG } from "#lib/shared/effects/domain/defaults.js";
  import { setEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import { createEffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { DEFAULT_VIEWER_CUSTOM_COLORS } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
  import { createViewerCustomColorState } from "#lib/shared/sequence-viewer/state/viewer-custom-colors-state.svelte.js";
  import TunnelArtView from "#lib/shared/sequence-viewer/tunnel/TunnelArtView.svelte";
  import { TunnelViewController } from "#lib/shared/sequence-viewer/tunnel/tunnel-view-controller.svelte.js";
  import { DEFAULT_TUNNEL_VIEW_STATE } from "#lib/shared/sequence-viewer/tunnel/tunnel-view-state.js";
  import { reducedMotion } from "#lib/shared/transitions/motion.js";
  import { TUNNEL_REVEAL_DURATION } from "#lib/shared/sequence-viewer/tunnel/tunnel-layer-reveal.js";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import {
    MULTIPLY_COUNTS,
    multiplyPresetId,
    type MultiplyCount,
  } from "../services/assemble-multiply";

  let {
    sequence,
    count,
    oncountchange,
  }: {
    sequence: SequenceData;
    count: MultiplyCount;
    oncountchange: (count: MultiplyCount) => void;
  } = $props();

  const effects = createEffectsConfigState(
    { ...DEFAULT_EFFECTS_CONFIG, tipEffectMap: {}, activeEffect: "none" },
    { persist: false }
  );
  setEffectsConfigContext(effects);
  const visibility = new AnimationVisibilityStateManager({ ephemeral: true });
  const settings = createAnimationSettingsState({ ephemeral: true });

  const controller = new TunnelViewController({
    getSequence: () => sequence,
    initialViewState: DEFAULT_TUNNEL_VIEW_STATE,
    persistViewState: false,
    visibilityManager: visibility,
    customColorState: createViewerCustomColorState({
      ...DEFAULT_VIEWER_CUSTOM_COLORS,
    }),
  });
  controller.active = true;
  $effect.pre(() => {
    controller.applyPreset(multiplyPresetId(count));
  });

  let step = $state(1);
  let canvasReady = $state(false);
  /** How far the copies have bloomed out of the one performer. */
  const copies = new Tween(reducedMotion() ? 1 : 0, { easing: cubicOut });
  $effect(() => {
    if (!canvasReady || !controller.layersReady) return;
    void copies.set(1, { duration: TUNNEL_REVEAL_DURATION });
  });

  const options = MULTIPLY_COUNTS.map((value) => ({
    value: String(value),
    label: String(value),
  }));
</script>

<div class="multiply">
  <div class="stage">
    <TunnelArtView
      decorative
      {sequence}
      {controller}
      animationSettingsState={settings}
      visibilityManager={visibility}
      playing
      bind:currentStep={step}
      stageFit="contain"
      copyReveal={copies.current}
      onCanvasReady={(canvas) => (canvasReady = canvas !== null)}
    />
  </div>
  <div class="count">
    <SegmentedControl
      {options}
      value={String(count)}
      onchange={(value) => oncountchange(Number(value) as MultiplyCount)}
      color="accent"
      semantics="radiogroup"
      ariaLabel={t("create_ui_performers")}
    />
  </div>
</div>

<style>
  .multiply {
    container-type: size;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--settings-spacing-md, 12px);
    width: 100%;
    height: 100%;
    min-height: 0;
  }

  /* The tunnel's own dark tile, as square as the room allows, leaving the
     switch its row underneath. */
  .stage {
    position: relative;
    width: min(100cqw, calc(100cqh - 72px));
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: 12px;
    border: 1px solid var(--theme-stroke);
  }

  .count {
    flex: none;
  }
</style>
