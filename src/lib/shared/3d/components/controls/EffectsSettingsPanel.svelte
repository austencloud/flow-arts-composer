<script lang="ts">
  /**
   * EffectsSettingsPanel - Visual effects controls for 3D viewer
   *
   * The canonical 16 per-tip effects plus one scene-level motion modifier.
   * The performer hub uses the shared illustrated effect catalog.
   *
   * Three scopes, in precedence order:
   *   - `performers` (All-Performers mode): reads/writes EVERY performer's
   *     `setEffect()` as a group radio. The grid shows an effect active only
   *     when all performers share it; toggling broadcasts to all.
   *   - `performer` (single): reads/writes that one performer's override,
   *     inheriting the global default when the override is null.
   *   - neither (global): reads/writes the unified EffectsConfig wildcard via
   *     `getEffectsConfigContext()`.
   * Motion is a scene-level modifier in every scope.
   */

  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import { createEffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import { getScene3DRenderContext } from "#lib/shared/3d/scene-features/state/scene-3d-render-context.js";
  import { createScene3DRenderState } from "#lib/shared/3d/scene-features/state/scene-3d-render-state.svelte.js";
  import {
    EFFECTS,
    getRegistration,
  } from "#lib/shared/animation-engine/components/effects-panel/effect-registry.js";
  import EffectPresetsSection from "#lib/shared/animation-engine/components/effects-panel/EffectPresetsSection.svelte";
  import EffectSelector from "#lib/shared/animation-engine/components/effects-panel/EffectSelector.svelte";
  import EffectPresetThumbnail from "#lib/shared/animation-engine/components/effects-panel/EffectPresetThumbnail.svelte";
  import { createEffectLookPreview } from "#lib/shared/animation-engine/components/effects-panel/effect-look-preview.js";
  import type { EffectPreset } from "#lib/shared/animation-engine/components/effects-panel/presets/types.js";
  import {
    fitEffectCatalog,
    fitEffectPage,
    fitEffectRoster,
  } from "#lib/shared/animation-engine/domain/effect-catalog-fit.js";
  import {
    matchPresetId,
    pickedPresetId,
  } from "#lib/shared/animation-engine/components/effects-panel/presets/match-preset.js";
  import { isEffectId } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import EffectControlStack from "#lib/shared/effects/components/EffectControlStack.svelte";
  import { advancedControls } from "#lib/shared/effects/domain/effect-control-manifest.js";
  import type { EffectId } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import type { CharacterInstanceState } from "#lib/shared/3d/state/character-instance-state.svelte.js";
  import type { EffectType } from "#lib/shared/effects/domain/effects-config.js";
  import { createEffectControlOverrides } from "#lib/shared/effects/effect-control-fields.js";
  import { animationSettings } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import {
    reportViewerControlChange,
    type ViewerControlSink,
  } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import EffectHandDot from "#lib/shared/animation-engine/components/effects-panel/EffectHandDot.svelte";
  import { effectUiLabel } from "#lib/shared/animation-engine/components/effects-panel/effect-ui-label.js";
  import { globalEffectMix } from "./effects-mix.js";
  import { countOwnEffects } from "#lib/shared/3d/domain/performer-effect-follow.js";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import { onDestroy } from "svelte";

  interface Props {
    performer?: CharacterInstanceState | null;
    /** All-Performers mode: apply every change to this whole group. */
    performers?: CharacterInstanceState[] | null;
    onSettingChange?: ViewerControlSink;
    /**
     * Set by a host that owns performer state. Effect changes in either
     * performer scope go here instead of onto the performers themselves.
     * Ignored in global scope, which writes the shared EffectsConfig.
     */
    onEffectEdit?: (effect: EffectType) => boolean;
    /**
     * Set by a host whose scene holds one performer and no edit sink. A pick
     * then writes the shared effect and the performer just follows it: this
     * puts on the build the effect needs and keeps no effect of its own.
     */
    onSharedEffect?: (effect: EffectType) => boolean;
    /**
     * Returns the selected performers to the scene's effect. Absent when the
     * host cannot apply it, which hides the row that offers it.
     */
    onUseSceneEffect?: () => boolean;
    presentation?: "standard" | "performer-hub";
    /** Content room measured by the hub's bounded scroller, excluding its padding. */
    availableHeight?: number;
    /** Reset the host scroller when moving between the catalog and tuning. */
    onNavigate?: () => void;
    /**
     * The height of one page of the performer edit view's band. The hub shows
     * its effects there as one page of pictures, two rows of eight that share
     * the page, and the rows below them (the scene's effect, Scene Motion)
     * take the next page. The intro is left out: the tool's name says it.
     */
    pageHeight?: number;
  }
  let {
    performer = null,
    performers = null,
    onSettingChange,
    onEffectEdit,
    onSharedEffect,
    onUseSceneEffect,
    presentation = "standard",
    availableHeight = 0,
    onNavigate,
    pageHeight = 0,
  }: Props = $props();
  const paged = $derived(presentation === "performer-hub" && pageHeight > 0);
  /**
   * Every effect on the first page, each a picture: six across in three rows
   * in the upright band, four by four in the sideways column, whichever
   * paints bigger pictures. Six across leaves cells after the effects, and
   * Scene Motion and the scene's effect take them, so the band needs no
   * second page.
   */
  const spareControls = $derived(1 + (showOwnEffectRow ? 1 : 0));
  const pageFit = $derived(
    paged
      ? fitEffectPage({
          width: catalogWidth,
          height: pageHeight,
          count: EFFECTS.length,
          spare: spareControls,
        })
      : null
  );
  // An effect's tuning in the band opens on its first page: the name,
  // Disable and All effects, with every look under them. The looks share
  // what the page leaves as one or two rows of small cards.
  let drillHeadHeight = $state(0);
  let presetsWidth = $state(0);
  const LOOK_CARD_CHROME = 39; // name line, padding, gap and border
  const lookFit = $derived.by(() => {
    const count = activeRegistration?.presetGroup.presets.length ?? 0;
    if (!paged || count === 0 || presetsWidth <= 0 || drillHeadHeight <= 0) {
      return null;
    }
    const maxCols = presetsWidth >= 520 ? 6 : 3;
    const rows = Math.ceil(count / maxCols);
    const cols = Math.ceil(count / rows);
    // The header's own margin, the section's gap and the looks' margin.
    const room = pageHeight - drillHeadHeight - 12 - HUB_GAP - 4;
    const card = (room - (rows - 1) * 8) / rows;
    const picture = Math.floor(Math.min(card - LOOK_CARD_CHROME, 110));
    return picture >= 24 ? { cols, picture } : null;
  });

  /** Scene Motion and the scene's effect sit in the grid's spare cells. */
  const controlsInGrid = $derived(
    !!pageFit &&
      pageFit.cols * pageFit.rows - EFFECTS.length >= spareControls
  );

  // Non-empty group => broadcast scope (All-Performers). Takes precedence over
  // the single-performer path.
  const multi = $derived(
    performers && performers.length > 0 ? performers : null
  );
  const trackingPropType = $derived.by(() => {
    if (!multi) {
      return performer?.effectiveProp ?? animationSettings.currentPropType;
    }

    const firstProp = multi[0]?.effectiveProp;
    return firstProp && multi.every((item) => item.effectiveProp === firstProp)
      ? firstProp
      : null;
  });

  const config = getEffectsConfigContext() ?? createEffectsConfigState();
  const scene3DRender = getScene3DRenderContext() ?? createScene3DRenderState();

  // The registry is canonical for order, label, icon, and color. Motion is a
  // scene modifier and intentionally stays outside the 16-effect radio group.
  type EffectKey = EffectType | "motion";
  const effectChips: ReadonlyArray<{
    key: EffectType;
    label: string;
    icon: string;
    color: string;
  }> = EFFECTS.map((effect) => ({
    key: effect.id as EffectType,
    label: effect.label,
    icon: effect.icon.replace(/^fa-/, ""),
    color: effect.color,
  }));
  const motionChip = {
    key: "motion" as const,
    label: "Motion",
    icon: "wind",
    color: "var(--semantic-info)",
  };
  const motionEnabled = $derived(isEnabled("motion"));

  let catalogWidth = $state(0);
  let introHeight = $state(0);
  let motionHeight = $state(0);
  const HUB_GAP = 10;
  // Performers carrying an effect of their own are the ones the scene's
  // effect no longer reaches.
  const ownEffectCount = $derived(
    multi
      ? countOwnEffects(multi)
      : performer
        ? countOwnEffects([performer])
        : 0
  );
  const showOwnEffectRow = $derived(
    presentation === "performer-hub" && !!onUseSceneEffect && ownEffectCount > 0
  );
  // The row grows inside the measured head block, so the list below gives up
  // its room frame by frame as the row opens and takes it back as it closes.
  const catalogRoom = $derived(
    Math.max(0, availableHeight - introHeight - motionHeight - HUB_GAP * 2)
  );
  const catalogFit = $derived.by(() => {
    const box = {
      width: catalogWidth,
      height: catalogRoom,
      count: EFFECTS.length,
    };
    const filled = fitEffectCatalog(box);
    if (filled?.portrait) return filled;
    // A short sheet scrolls the pictures at their natural height. Even a narrow
    // phone keeps pictures by using fewer columns instead of reverting to icons.
    return fitEffectRoster(box) ?? fitEffectRoster({ ...box, columns: 2 });
  });
  const catalogLooks = $derived.by(() => {
    if (presentation !== "performer-hub") return [];
    void config.version;
    return EFFECTS.flatMap((effect) => {
      const group = getRegistration(effect.id)?.presetGroup;
      if (!group || !isEffectId(effect.id)) return [];
      const settings = config.effect(effect.id) as unknown as Record<
        string,
        unknown
      >;
      const presetId =
        pickedPresetId(group, settings, config.activePresets[effect.id]) ??
        matchPresetId(group, settings);
      const preset: EffectPreset = group.presets.find(
        (item) => item.id === presetId
      ) ??
        group.presets[0] ?? {
          id: `${effect.id}-default`,
          name: effect.label,
          previewColor: effect.color,
        };
      return [
        {
          id: effect.id,
          preset,
          model: createEffectLookPreview(effect.id, preset),
        },
      ];
    });
  });

  // The single per-performer effect now uses the canonical EffectType directly
  // (no legacy EffectId translation), so the full 16-effect grid is selectable
  // per performer. Motion stays a scene-level modifier in both modes.
  // The global default a performer inherits when it has no override is the
  // effects-config wildcard.
  // This popover sets both props at once. While the two wear different
  // effects (set elsewhere) no single tile is the answer, so none lights.
  const globalEffect = $derived(
    config.effectsDiffer() ? "none" : config.effectForHand(0)
  );
  // A performer with no effect of its own inherits that same answer, so a
  // mix never lights the left prop's tile alone.
  const inheritedEffect = $derived(globalEffect);
  const performerEffect = $derived.by<EffectKey | null>(() => {
    if (multi) {
      // The group shares an effect only when every performer resolves to the
      // same one; a mixed group reads as "none" (nothing highlighted).
      const first = multi[0]!.rawEffect ?? inheritedEffect;
      const allSame = multi.every(
        (p) => (p.rawEffect ?? inheritedEffect) === first
      );
      return allSame ? first : "none";
    }
    return performer ? (performer.rawEffect ?? inheritedEffect) : null;
  });

  function isEnabled(key: EffectKey): boolean {
    if (key === "motion") {
      return scene3DRender.motion.blur || scene3DRender.motion.speedLines;
    }
    if (multi || performer) {
      return performerEffect === key;
    }
    return globalEffect === key;
  }

  function toggle(key: EffectKey) {
    if (key === "motion") {
      const motionEnabled =
        scene3DRender.motion.blur || scene3DRender.motion.speedLines;
      scene3DRender.updateMotion({
        blur: !motionEnabled,
        speedLines: !motionEnabled,
      });
      reportViewerControlChange(
        onSettingChange,
        "viewer_3d_effects",
        "motion",
        motionEnabled,
        !motionEnabled
      );
      return;
    }
    if (multi) {
      // Group radio: if every performer already has this effect, clicking it
      // turns it off for all; otherwise set every performer to it.
      const allActive = multi.every(
        (p) => (p.rawEffect ?? inheritedEffect) === key
      );
      const next = (allActive ? "none" : key) as EffectType;
      if (onEffectEdit) {
        if (!onEffectEdit(next)) return;
      } else {
        for (const p of multi) p.setEffect(next);
      }
      reportViewerControlChange(
        onSettingChange,
        "viewer_3d_effects",
        "effect",
        performerEffect,
        allActive ? "none" : key
      );
      return;
    }
    if (performer) {
      // Radio: clicking the active effect turns it off ("none"); clicking
      // another replaces it. Reset-to-inherit is the CascadeBadge's job.
      const active = performerEffect === key;
      const next = (active ? "none" : key) as EffectType;
      if (onSharedEffect) {
        if (!onSharedEffect(next)) return;
        config.setEffectFor("both", next);
      } else if (onEffectEdit) {
        if (!onEffectEdit(next)) return;
      } else {
        performer.setEffect(next);
      }
      reportViewerControlChange(
        onSettingChange,
        "viewer_3d_effects",
        "effect",
        performerEffect,
        active ? "none" : key
      );
      return;
    }
    // Global mode - wildcard tip map. Toggling the active effect off returns
    // to "none" so the grid has a consistent off-state semantic.
    const previous = globalEffect;
    const currentlyActive = previous === key;
    config.setTipEffectMap({ "*": { effect: currentlyActive ? "none" : key } });
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "effect",
      previous,
      currentlyActive ? "none" : key
    );
  }

  // A mix marks the tile of each prop's effect with that hand's dot and counts
  // each distinct effect once; matching props read as before.
  const globalMix = $derived(
    globalEffectMix(
      config.effectsDiffer(),
      config.effectForHand(0),
      config.effectForHand(1)
    )
  );
  const showMix = $derived(!multi && !performer && config.effectsDiffer());

  function mixHandLabel(key: string, label: string): string | null {
    if (!showMix) return null;
    const effect = effectUiLabel(label);
    if (globalMix.leftTile === key) {
      return t("effect_deep_tile_left_prop", { effect });
    }
    if (globalMix.rightTile === key) {
      return t("effect_deep_tile_right_prop", { effect });
    }
    return null;
  }

  const globalEnabledCount = $derived(
    globalMix.count +
      (scene3DRender.motion.blur || scene3DRender.motion.speedLines ? 1 : 0)
  );

  // The tuned params live in the shared EffectsConfig (global by design), so the
  // sliders show whenever an effect with a curated 3D knob set is the active
  // one — in every scope, no double-click. The currently-enabled chip IS the
  // selection; its knobs appear above the grid automatically.
  const activeEffectKey = $derived.by<EffectType | null>(() => {
    for (const c of effectChips) {
      if (isEnabled(c.key)) return c.key;
    }
    return null;
  });
  // The active effect's id (if it's a real effect, not motion) — drives the
  // shared control stack rendered above the chip grid.
  const activeEffectId = $derived(
    activeEffectKey && isEffectId(activeEffectKey)
      ? (activeEffectKey as EffectId)
      : null
  );
  const activeRegistration = $derived(
    activeEffectId ? getRegistration(activeEffectId) : undefined
  );
  const activePresetId = $derived.by(() => {
    if (!activeEffectId || !activeRegistration) return null;
    const effectConfig = { ...config.effect(activeEffectId) };
    return matchPresetId(activeRegistration.presetGroup, effectConfig);
  });
  const presetSummary = $derived(
    activeRegistration?.presetGroup.getSummary(config) ?? ""
  );
  const controlOverrides = $derived(
    activeEffectId
      ? createEffectControlOverrides(activeEffectId, config, animationSettings)
      : undefined
  );
  let showAdvanced = $state(false);
  let drilldownEffect = $state<EffectType | null>(null);
  // This panel tunes the 3D viewer, so every manifest read asks for the 3D
  // view's controls.
  const hasAdvanced = $derived(
    activeEffectId ? advancedControls(activeEffectId, "3d").length > 0 : false
  );

  // --- Footer: Copy Diagnostic / Save Defaults / Reset ---
  let copyStatus = $state<"idle" | "copied" | "failed">("idle");
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  function useSceneEffect(): void {
    const previous = performerEffect;
    if (!onUseSceneEffect?.()) return;
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "effect",
      previous,
      "scene"
    );
  }

  function openEffectDetail(effect: EffectType): void {
    if (!isEnabled(effect)) toggle(effect);
    drilldownEffect = effect;
    showAdvanced = false;
    onNavigate?.();
  }

  function closeEffectDetail(): void {
    drilldownEffect = null;
    showAdvanced = false;
    onNavigate?.();
  }

  function disableDrilldownEffect(): void {
    if (drilldownEffect && isEnabled(drilldownEffect)) {
      toggle(drilldownEffect);
    }
    closeEffectDetail();
  }

  async function copyDiagnostic() {
    const diagnostic = Object.fromEntries(
      EFFECTS.map((effect) => [
        effect.id,
        config.config[effect.id as keyof typeof config.config],
      ])
    );
    const json = JSON.stringify(diagnostic, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      copyStatus = "copied";
    } catch {
      console.log("[3d-effect-tuning]", json);
      copyStatus = "failed";
    }
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "diagnostic_copy",
      "requested",
      copyStatus,
      { count: false }
    );
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copyStatus = "idle"), 2500);
  }

  const copyLabel = $derived(
    copyStatus === "copied"
      ? "Copied"
      : copyStatus === "failed"
        ? "Copy failed"
        : "Copy Diagnostic"
  );

  function startCopyDiagnostic(): void {
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "diagnostic_copy",
      null,
      "requested"
    );
    void copyDiagnostic();
  }

  function toggleAdvanced(): void {
    const previous = showAdvanced;
    showAdvanced = !showAdvanced;
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "advanced_open",
      previous,
      showAdvanced
    );
  }

  function saveDefaults(): void {
    config.saveAsBaseline();
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "defaults_action",
      null,
      "save"
    );
  }

  function resetDefaults(): void {
    config.resetToBaseline();
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_effects",
      "defaults_action",
      null,
      "reset"
    );
  }

  function handleEffectSettingChange(
    setting: string,
    previousValue: string | number | boolean | null,
    value: string | number | boolean | null,
    coalesce = false
  ): void {
    reportViewerControlChange(
      onSettingChange,
      `viewer_3d_effect_${activeEffectId ?? "none"}`,
      setting,
      previousValue,
      value,
      { coalesce }
    );
  }

  function selectPreset(presetId: string): void {
    if (!activeRegistration) return;
    const preset = activeRegistration.presetGroup.presets.find(
      (candidate) => candidate.id === presetId
    );
    if (!preset) return;

    const previous = activePresetId ?? "customized";
    const patch = preset.resolvePatch
      ? preset.resolvePatch()
      : (preset.patch ?? {});
    config.applyPreset(
      activeRegistration.presetGroup.effectType,
      preset.id,
      patch
    );
    reportViewerControlChange(
      onSettingChange,
      `viewer_3d_effect_${activeRegistration.presetGroup.effectType}`,
      "preset",
      previous,
      preset.id
    );
  }
</script>

<section
  class="effects-settings"
  class:hub-presentation={presentation === "performer-hub"}
  class:paged
  style:gap={presentation === "performer-hub" ? `${HUB_GAP}px` : undefined}
>
  {#if presentation === "performer-hub"}
    {#if drilldownEffect && activeEffectId === drilldownEffect && activeRegistration}
      <div
        class="effect-drill-header"
        data-page-open-first
        bind:offsetHeight={drillHeadHeight}
      >
        <button class="back-button" type="button" onclick={closeEffectDetail}>
          <i class="fas fa-arrow-left" aria-hidden="true"></i>
          <span>All effects</span>
        </button>
        <div class="effect-drill-title">
          <strong>{activeRegistration.meta.label}</strong>
          <span>Presets and controls</span>
        </div>
        <button
          class="disable-effect"
          type="button"
          onclick={disableDrilldownEffect}
        >
          Disable
        </button>
      </div>

      <div
        class="effect-presets"
        class:band-looks={!!lookFit}
        bind:clientWidth={presetsWidth}
        style:--band-look-cols={lookFit?.cols}
        style:--band-look-picture={lookFit ? `${lookFit.picture}px` : undefined}
      >
        <EffectPresetsSection
          cards={!!lookFit}
          showHeading={!lookFit}
          presetGroup={activeRegistration.presetGroup}
          {activePresetId}
          propType={trackingPropType}
          onSelectPreset={selectPreset}
          effectLabel={activeRegistration.meta.label}
          accentColor={activeRegistration.meta.color}
          summary={presetSummary}
          showSummary={false}
          showCustomize={false}
        />
      </div>

      <div class="effect-controls">
        <EffectControlStack
          effect={activeEffectId}
          {config}
          view="3d"
          propType={trackingPropType}
          overrides={controlOverrides}
          onSettingChange={handleEffectSettingChange}
        />
        {#if hasAdvanced}
          <button
            type="button"
            class="advanced-toggle"
            aria-expanded={showAdvanced}
            onclick={toggleAdvanced}
          >
            <i
              class="fas fa-{showAdvanced ? 'chevron-up' : 'chevron-down'}"
              aria-hidden="true"
            ></i>
            Advanced
          </button>
          {#if showAdvanced}
            <EffectControlStack
              effect={activeEffectId}
              {config}
              view="3d"
              propType={trackingPropType}
              overrides={controlOverrides}
              tiers={["advanced"]}
              onSettingChange={handleEffectSettingChange}
            />
          {/if}
        {/if}
      </div>
    {:else}
      <!-- A page has no room for an empty head and the gap before it. -->
      {#if !paged || (showOwnEffectRow && !controlsInGrid)}
      <div class="effects-head" bind:offsetHeight={introHeight}>
        {#if !paged}
        <div class="effects-intro">
          <strong>Choose an effect</strong>
          <span
            >Selection applies to the current performer scope. Open any effect
            to tune it.</span
          >
        </div>
        {/if}

        {#if showOwnEffectRow && !controlsInGrid}
          <div class="own-effect-row" transition:growFade>
            <span class="own-effect-text"
              >{ownEffectCount === 1
                ? "This performer has its own effect."
                : `${ownEffectCount} performers have their own effect.`}</span
            >
            <button
              type="button"
              class="own-effect-button"
              onclick={useSceneEffect}>Use the scene's effect</button
            >
          </div>
        {/if}
      </div>
      {/if}

      <div
        class="hub-effect-catalog"
        class:paged
        bind:clientWidth={catalogWidth}
        style:height={paged
          ? `${pageHeight}px`
          : catalogFit?.fill
            ? `${catalogRoom}px`
            : undefined}
        data-page-item={paged ? "" : undefined}
      >
        <EffectSelector
          dock={paged}
          pictures={pageFit}
          activeEffect={activeEffectKey ?? "none"}
          activeAction="tune"
          pair={!multi && !performer?.rawEffect && config.effectsDiffer()
            ? { left: config.effectForHand(0), right: config.effectForHand(1) }
            : undefined}
          onSelect={(effect) => {
            if (isEffectId(effect)) openEffectDetail(effect);
          }}
          catalog={catalogFit}
          trailing={controlsInGrid ? gridControls : undefined}
        >
          {#snippet portrait(effectId: string)}
            {@const look = catalogLooks.find((item) => item.id === effectId)}
            {#if look}
              <EffectPresetThumbnail
                effectType={effectId}
                preset={look.preset}
                legacyModel={look.model}
                propType={trackingPropType}
                active={activeEffectKey === effectId}
              />
            {/if}
          {/snippet}
        </EffectSelector>
      </div>

      {#snippet gridControls()}
        <button
          type="button"
          class="grid-control"
          class:active={motionEnabled}
          style="--color: {motionChip.color}"
          onclick={() => toggle(motionChip.key)}
          aria-label={motionEnabled
            ? "Disable Scene Motion"
            : "Enable Scene Motion"}
          aria-pressed={motionEnabled}
        >
          <i class="fas fa-{motionChip.icon}" aria-hidden="true"></i>
          <span class="grid-control-name">Scene Motion</span>
          <span class="grid-control-state">{motionEnabled ? "On" : "Off"}</span>
        </button>
        {#if showOwnEffectRow}
          <button
            type="button"
            class="grid-control"
            onclick={useSceneEffect}
            title={ownEffectCount === 1
              ? "This performer has its own effect."
              : `${ownEffectCount} performers have their own effect.`}
          >
            <i class="fas fa-rotate-left" aria-hidden="true"></i>
            <span class="grid-control-name">Use the scene's effect</span>
          </button>
        {/if}
      {/snippet}

      {#if !controlsInGrid}
      <div
        class="scene-modifier hub-scene-modifier"
        bind:offsetHeight={motionHeight}
      >
        <div class="scene-copy">
          <strong>Scene Motion</strong>
          <span>Global motion blur and speed lines</span>
        </div>
        <button
          class="effect-chip modifier-chip"
          class:active={motionEnabled}
          style="--color: {motionChip.color}"
          onclick={() => toggle(motionChip.key)}
          aria-label={motionEnabled
            ? "Disable Scene Motion"
            : "Enable Scene Motion"}
          aria-pressed={motionEnabled}
        >
          <i class="fas fa-{motionChip.icon}" aria-hidden="true"></i>
          <span>{motionEnabled ? "On" : "Off"}</span>
        </button>
      </div>
      {/if}
    {/if}
  {:else}
    <h3>{t("viewer3d_effects")}</h3>
    <div class="effect-chips">
      {#each effectChips as effect}
        {@const enabled = isEnabled(effect.key)}
        {@const handLabel = mixHandLabel(effect.key, effect.label)}
        <button
          class="effect-chip"
          class:active={enabled}
          style="--color: {effect.color}"
          onclick={() => toggle(effect.key)}
          aria-label={handLabel ??
            (enabled ? effect.label : `Enable ${effect.label}`)}
          aria-pressed={enabled}
          title={enabled ? effect.label : "Click to enable"}
        >
          <i class="fas fa-{effect.icon}" aria-hidden="true"></i>
          <span>{effect.label}</span>
          {#if showMix}
            <span class="hand-dot-slot left"
              ><EffectHandDot
                hand="left"
                visible={globalMix.leftTile === effect.key}
              /></span
            >
            <span class="hand-dot-slot right"
              ><EffectHandDot
                hand="right"
                visible={globalMix.rightTile === effect.key}
              /></span
            >
          {/if}
        </button>
      {/each}
    </div>

    <div class="scene-modifier">
      <span class="scene-modifier-label">Scene</span>
      <button
        class="effect-chip modifier-chip"
        class:active={motionEnabled}
        style="--color: {motionChip.color}"
        onclick={() => toggle(motionChip.key)}
        aria-label={motionEnabled
          ? motionChip.label
          : `Enable ${motionChip.label}`}
        aria-pressed={motionEnabled}
      >
        <i class="fas fa-{motionChip.icon}" aria-hidden="true"></i>
        <span>{motionChip.label}</span>
      </button>
    </div>

    {#if activeRegistration}
      <div class="effect-presets">
        <EffectPresetsSection
          presetGroup={activeRegistration.presetGroup}
          {activePresetId}
          propType={trackingPropType}
          onSelectPreset={selectPreset}
          effectLabel={activeRegistration.meta.label}
          accentColor={activeRegistration.meta.color}
          summary={presetSummary}
          showSummary={false}
          showCustomize={false}
        />
      </div>
    {/if}

    {#if activeEffectId}
      <div class="effect-controls">
        <EffectControlStack
          effect={activeEffectId}
          {config}
          view="3d"
          propType={trackingPropType}
          overrides={controlOverrides}
          onSettingChange={handleEffectSettingChange}
        />
        {#if hasAdvanced}
          <button
            type="button"
            class="advanced-toggle"
            aria-expanded={showAdvanced}
            onclick={toggleAdvanced}
          >
            <i
              class="fas fa-{showAdvanced ? 'chevron-up' : 'chevron-down'}"
              aria-hidden="true"
            ></i>
            Advanced
          </button>
          {#if showAdvanced}
            <EffectControlStack
              effect={activeEffectId}
              {config}
              view="3d"
              propType={trackingPropType}
              overrides={controlOverrides}
              tiers={["advanced"]}
              onSettingChange={handleEffectSettingChange}
            />
          {/if}
        {/if}
      </div>
    {/if}

    {#if multi || performer}
      {#if performerEffect && performerEffect !== "none"}
        <div class="active-count">1 effect active</div>
      {/if}
    {:else if globalEnabledCount > 0}
      <div class="active-count">
        {globalEnabledCount} effect{globalEnabledCount > 1 ? "s" : ""} active
      </div>
    {/if}

    <div class="tune-footer">
      <button
        class="footer-btn copy-btn"
        class:copied={copyStatus === "copied"}
        class:failed={copyStatus === "failed"}
        onclick={startCopyDiagnostic}
        title="Copy current effect tuning as JSON"
      >
        {copyLabel}
      </button>
      <button
        data-save-shortcut
        class="footer-btn"
        onclick={saveDefaults}
        title="Save current tuning as the default Reset returns to"
        >Save Defaults</button
      >
      <button
        class="footer-btn"
        onclick={resetDefaults}
        title="Reset tuning to the saved default">Reset</button
      >
    </div>
  {/if}
</section>

<style>
  .effects-settings {
    padding: 1rem;
    background: var(--theme-card-bg);
    border-radius: 12px;
    border: 1px solid var(--theme-stroke);
    container-type: inline-size;
  }

  .effects-settings.hub-presentation {
    padding: 0;
    border: none;
    background: transparent;
  }

  .effects-intro,
  .effect-drill-title,
  .scene-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .effects-intro {
    flex: none;
  }

  .effects-intro strong,
  .effect-drill-title strong,
  .scene-copy strong {
    color: var(--theme-text);
    font-size: 15px;
    line-height: 1.2;
  }

  .effects-intro span,
  .effect-drill-title span,
  .scene-copy span {
    color: var(--theme-text-dim);
    font-size: 14px;
    line-height: 1.35;
  }

  h3 {
    margin: 0 0 0.75rem;
    font-size: var(--font-size-compact, 0.75rem);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--theme-text-dim);
  }

  /* Two rows of square touch-target buttons that flow into columns and expand
     widthwise (horizontal scroll past the panel width). */
  .effect-chips {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(2, 1fr);
    grid-auto-columns: 64px;
    gap: 0.5rem;
    overflow-x: auto;
    overflow-y: hidden;
    padding-bottom: 0.35rem;
    scrollbar-width: thin;
    scrollbar-color: var(--theme-stroke-strong) transparent;
  }

  .effect-chip {
    width: 64px;
    height: 64px;
    min-height: var(--min-touch-target);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    background: var(--theme-panel-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: 14px;
    color: var(--theme-text-dim);
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background var(--duration-fast),
      border-color var(--duration-fast),
      color var(--duration-fast),
      opacity var(--duration-fast);
  }

  .effect-chip {
    position: relative;
  }

  /* Hand dots: 4px in from the tile's edge (inside its 1px border), left hand
     top left, right hand top right, out of flow like the tray's. */
  .effect-chip .hand-dot-slot {
    position: absolute;
    top: calc(4px - 1px);
    display: block;
    width: 6px;
    height: 6px;
    max-width: none;
    overflow: visible;
    pointer-events: none;
  }
  .effect-chip .hand-dot-slot.left {
    left: calc(4px - 1px);
  }
  .effect-chip .hand-dot-slot.right {
    right: calc(4px - 1px);
  }

  .effect-chip span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Icons carry their effect color at all times (matches the 2D panel), dimmed
     a touch until active. */
  .effect-chip i {
    font-size: 1.1rem;
    color: var(--color);
    opacity: 0.85;
    transition:
      background var(--duration-fast),
      border-color var(--duration-fast),
      color var(--duration-fast),
      opacity var(--duration-fast);
  }

  .effect-chip:hover {
    background: var(--theme-card-hover-bg);
    color: var(--theme-text);
    border-color: var(--theme-stroke-strong);
  }

  .effect-chip:hover i {
    opacity: 1;
  }

  .effect-chip.active {
    background: color-mix(in srgb, var(--color) 20%, transparent);
    border-color: var(--color);
    color: var(--theme-text);
  }

  .effect-chip.active i {
    color: var(--color);
    opacity: 1;
  }

  .scene-modifier {
    margin-top: 0.55rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--theme-stroke);
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .scene-modifier-label {
    min-width: 3rem;
    color: var(--theme-text-dim);
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .modifier-chip {
    width: 64px;
    flex: 0 0 64px;
  }

  .effect-presets {
    margin-top: 0.2rem;
  }

  /* The band's first page: every look a small card in one or two rows. The
     supporting line stays for screen readers. */
  .effect-presets.band-looks :global(.look-cards) {
    grid-template-columns: repeat(var(--band-look-cols), minmax(0, 1fr));
  }

  .effect-presets.band-looks :global(.look-card .preview-area) {
    height: var(--band-look-picture);
    aspect-ratio: auto;
  }

  .effect-presets.band-looks :global(.look-card .preset-name) {
    overflow: hidden;
    font-size: var(--font-size-compact, 12px);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .effect-presets.band-looks :global(.look-card .preset-trait) {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Active effect's control stack, rendered above the chip grid. */
  .effect-controls {
    margin-top: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .advanced-toggle {
    align-self: flex-start;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    background: none;
    border: none;
    color: var(--theme-text-dim);
    min-height: 44px;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    padding: 0 0.6rem;
  }
  .advanced-toggle:hover {
    color: var(--theme-text);
  }
  .advanced-toggle i {
    font-size: 0.7rem;
  }

  .active-count {
    margin-top: 0.75rem;
    font-size: 14px;
    color: var(--theme-text-dim);
    text-align: center;
  }

  /* Footer actions: equal thirds so the Copy label swapping
     ("Copy Diagnostic" → "Copied") can't reflow its neighbours. */
  .tune-footer {
    /* The parent (.effects-section) gives .effect-chips order:10; this keeps the
       Save/Reset/Copy row below the chip grid while the tuning sliders float
       above it. */
    order: 11;
    margin-top: 0.75rem;
    display: flex;
    gap: 0.4rem;
  }

  .footer-btn {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 0 0.4rem;
    background: var(--theme-panel-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: 8px;
    color: var(--theme-text-dim);
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition:
      background var(--duration-fast),
      border-color var(--duration-fast),
      color var(--duration-fast);
  }

  .footer-btn:hover {
    background: var(--theme-card-hover-bg);
    color: var(--theme-text);
    border-color: var(--theme-stroke-strong);
  }

  .copy-btn.copied {
    color: var(--semantic-success);
    border-color: var(--semantic-success);
  }

  .copy-btn.failed {
    color: var(--semantic-error);
    border-color: var(--semantic-error);
  }

  .effects-head {
    flex: none;
  }

  /* In the edit view's band the pictures are the first page; the scene's
     effect row and Scene Motion follow them onto the next. */
  .effects-settings.paged .effects-head {
    order: 2;
  }

  .effects-settings.paged .scene-modifier {
    order: 3;
  }

  .effects-settings.paged .own-effect-row {
    margin-top: 0;
  }

  /* A fingertip's room on a phone. */
  .effects-settings.paged .own-effect-button {
    min-height: 44px;
  }

  /* Scene Motion and the scene's effect in the grid's spare cells: the
     effect tile's frame, a glyph over a name that wraps at 12px. */
  .grid-control {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    min-height: 44px;
    padding: 2px 4px;
    border: 1.5px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: 9px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    line-height: 1.2;
    text-align: center;
    cursor: pointer;
  }

  .grid-control i {
    font-size: var(--font-size-sm);
  }

  .grid-control.active {
    border-color: var(--color, var(--theme-accent));
    background: color-mix(in srgb, var(--color, var(--theme-accent)) 16%, transparent);
    color: var(--theme-text);
  }

  .grid-control-name {
    overflow-wrap: anywhere;
  }

  .grid-control-state {
    font-weight: 800;
  }

  .grid-control:hover {
    background: var(--theme-card-hover-bg);
  }

  /* Upright, short controls go two across, so a tuning page holds them and
     Advanced together. */
  .effects-settings.paged {
    container: effects-band / inline-size;
  }

  @container effects-band (min-width: 520px) {
    .effects-settings.paged .effect-controls {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: center;
      gap: 0.6rem 16px;
    }

    .effects-settings.paged .effect-controls :global(.control-stack) {
      display: contents;
    }

    .effects-settings.paged .effect-controls .advanced-toggle {
      justify-self: start;
    }
  }

  .own-effect-row {
    display: flex;
    margin-top: 10px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 8px 10px;
    border: 1px solid var(--theme-stroke);
    border-radius: 10px;
    background: var(--surface-inset);
  }

  .own-effect-text {
    flex: 1 1 12ch;
    min-width: 0;
    color: var(--theme-text);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .own-effect-button {
    flex: none;
    min-height: 40px;
    padding: 0 14px;
    border: 1px solid var(--theme-stroke-strong);
    border-radius: 9px;
    background: var(--theme-panel-bg);
    color: var(--theme-text);
    cursor: pointer;
    font-size: var(--font-size-sm);
    font-weight: 700;
  }

  .own-effect-button:hover {
    background: var(--theme-card-hover-bg);
  }

  .hub-effect-catalog {
    display: flex;
    flex-direction: column;
    flex: none;
    min-width: 0;
  }

  .hub-scene-modifier {
    flex: none;
    margin-top: 0;
    justify-content: space-between;
    min-height: 68px;
    padding: 8px 10px;
    border: 1px solid var(--theme-stroke);
    border-radius: 10px;
    background: var(--surface-inset);
  }

  .effect-drill-header {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
  }

  .back-button,
  .disable-effect {
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--theme-stroke-strong);
    border-radius: 9px;
    background: var(--theme-panel-bg);
    color: var(--theme-text);
    cursor: pointer;
    font-size: 14px;
    font-weight: 700;
  }

  .back-button {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .back-button:hover {
    background: var(--theme-card-hover-bg);
  }

  .disable-effect {
    color: var(--semantic-error);
    border-color: color-mix(in srgb, var(--semantic-error) 38%, transparent);
  }

  .disable-effect:hover {
    background: color-mix(in srgb, var(--semantic-error) 12%, transparent);
  }

  button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @media (max-width: 400px) {
    .effect-chips {
      grid-auto-columns: 56px;
    }
    .effect-chip {
      width: 56px;
      height: 56px;
    }

    .effect-drill-header {
      grid-template-columns: 1fr auto;
    }

    .effect-drill-title {
      grid-row: 2;
      grid-column: 1 / -1;
    }
  }
</style>
