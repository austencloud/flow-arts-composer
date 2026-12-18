<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { Popover } from "bits-ui";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { flyFade, growFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import DisplayPanel from "#lib/shared/animation-engine/components/settings-panels/DisplayPanel.svelte";
  import PathShapePanel from "#lib/shared/animation-engine/components/settings-panels/PathShapePanel.svelte";
  import EffortPanel from "#lib/shared/animation-engine/components/settings-panels/EffortPanel.svelte";
  import PostScopedEffectsPanel from "./PostScopedEffectsPanel.svelte";
  import PostAppearanceChooser from "./PostAppearanceChooser.svelte";
  import { localizedPropName } from "#lib/shared/settings/components/tabs/prop-type/localized-prop-name.js";
  import {
    PROP_PICKER_SECTIONS,
    getBasePropType,
    isPropActive,
  } from "#lib/shared/pictograph/prop/domain/prop-type-display-registry.js";
  import BentoPropGrid from "#lib/shared/settings/components/tabs/prop-type/BentoPropGrid.svelte";
  import IconRailNav from "#lib/shared/animation-panel/pill-nav/IconRailNav.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import ValueSlider from "#lib/shared/ui/components/ValueSlider.svelte";
  import LightsToggleButton from "#lib/shared/ui/components/LightsToggleButton.svelte";
  import { RAIL_CATEGORY_ACCENTS } from "#lib/shared/animation-panel/pill-nav/rail-category-accents.js";
  import { EFFORTS } from "#lib/shared/effort/domain/effort-types.js";
  import { applyEffortCurve } from "#lib/shared/effort/domain/effort-curve.js";
  import type { TimingSection } from "#lib/shared/media-composition/domain/take-timing.js";
  import {
    EFFECT_COLORS,
    EFFECTS,
    EFFECT_LABELS,
    effectNavIcon,
  } from "#lib/shared/animation-engine/components/effects-panel/effect-registry.js";
  import { effectCatalogLooks } from "#lib/shared/animation-engine/components/effects-panel/effect-catalog-looks.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    AnimationVisibilityStateManager,
    getAnimationVisibilityManager,
  } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import {
    animationSettings,
    createAnimationSettingsState,
  } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import { createEffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import { DEFAULT_EFFECTS_CONFIG } from "#lib/shared/effects/domain/defaults.js";
  import { getEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import { TrailMode } from "#lib/shared/animation-engine/domain/types/trail-types.js";
  import type {
    PostAnimationItem,
    PostMovesItem,
  } from "#lib/shared/post-studio-plugin/index.js";
  import { layerTimingParts } from "#lib/shared/share/components/post-studio/builder/post-timing-animation.js";
  import { itemDisplayLabel } from "@austencloud/video-editor/ui";
  import { tkaEditorTranslate } from "#lib/shared/media-composition/state/editor-strings.js";
  import { updateItem } from "@austencloud/video-editor/core";
  import type { PostEditorState } from "#lib/shared/media-composition/state/post-editor-state.svelte.js";
  import {
    postAnimationEffectsConfig,
    postAnimationTrailSettings,
  } from "#lib/shared/media-composition/domain/post-animation-effects.svelte.js";
  import { tkaEditorOf } from "./tka-editor-context";
  import { tunnelLookClips, tunnelLookFor } from "../tunnel-look";

  type Section = "props" | "effects" | "efforts" | "display";
  const ALL_SECTIONS: readonly Section[] = [
    "props",
    "effects",
    "efforts",
    "display",
  ];

  let {
    editor,
    item = null,
    appearanceOverride,
    onAppearanceChange,
    appearanceKey,
    scopeLabel,
    timingSection = null,
    timingSectionLabel,
    locked,
    fill = false,
    defaultPropType = PropType.STAFF,
    sections = ALL_SECTIONS,
    tunnelScope = "tunnel",
  }: {
    editor: PostEditorState;
    item?: PostAnimationItem | PostMovesItem | null;
    appearanceOverride?: PostAnimationItem["animationAppearance"] | null;
    /**
     * Takes each change instead of the item. `changed` names the flags this
     * change moved, so a look that only overrides some of them can keep the
     * rest following another.
     */
    onAppearanceChange?: (
      appearance: NonNullable<PostAnimationItem["animationAppearance"]>,
      settingKey: string | undefined,
      changed: (keyof NonNullable<PostAnimationItem["animationAppearance"]>)[]
    ) => void;
    appearanceKey?: string;
    scopeLabel?: string;
    timingSection?: TimingSection | null;
    timingSectionLabel?: string;
    locked: boolean;
    /** Fit the editor's bounded tool area; mapping accordions stay intrinsic. */
    fill?: boolean;
    defaultPropType?: PropType;
    /** Which sections to offer, in the rail's order. One section shows without the rail. */
    sections?: readonly Section[];
    /**
     * On a clip that draws part of a tunnel: "tunnel" carries each change to
     * every clip of that tunnel, "clip" keeps it on this one.
     */
    tunnelScope?: "tunnel" | "clip";
  } = $props();

  const id = $props.id();
  let pickedSection = $state<Section | null>(null);
  const activeSection = $derived(
    pickedSection && sections.includes(pickedSection)
      ? pickedSection
      : sections.includes("display")
        ? "display"
        : (sections[0] ?? "display")
  );
  let pickedPropType = $state<PropType | undefined>();
  const DEFAULT_MANDALA_THICKNESS = 2.5;
  let mandalaThickness = $state(DEFAULT_MANDALA_THICKNESS);
  let mandalaShown = $state(true);
  const inheritedVisibility = getAnimationVisibilityManager();
  let inheritedEffort = $state(inheritedVisibility.getEffortPreset());
  const syncInheritedEffort = () => {
    inheritedEffort = inheritedVisibility.getEffortPreset();
  };
  inheritedVisibility.registerObserver(syncInheritedEffort);
  onDestroy(() => inheritedVisibility.unregisterObserver(syncInheritedEffort));
  const appliedEffort = $derived(
    (item?.animationAppearance ?? appearanceOverride)?.effortPreset ??
      inheritedEffort
  );
  /** A measured curve on the clip replaces its preset for every performer. */
  const appliedCustom = $derived(
    Boolean((item?.animationAppearance ?? appearanceOverride)?.effortCurve)
  );
  const appliedEffortLabel = $derived(
    appliedCustom
      ? "Custom"
      : (EFFORTS.find((effort) => effort.id === appliedEffort)?.label ??
          appliedEffort)
  );
  const appliedScope = $derived(
    scopeLabel ??
      (item
        ? (item.label ??
          itemDisplayLabel(
            tkaEditorTranslate,
            item,
            editor.project,
            tkaEditorOf(editor)?.plugin ?? null
          ))
        : "Timing preview")
  );
  const timingParts = $derived(
    item
      ? layerTimingParts(editor.project, item, (takeId) =>
          editor.timing(takeId)
        )
      : []
  );
  const customParts = $derived(
    timingParts.filter(
      (part) => part.landingHoldRatio > 0 || part.movedLandings > 0
    )
  );
  const hasCustomTiming = $derived(
    item
      ? customParts.length > 0
      : !!timingSection &&
          ((timingSection.landingHoldRatio ?? 0) > 0 ||
            timingSection.overrides.length > 0)
  );
  let timingDetailsOpen = $state(false);
  const timingSummary = $derived.by(() => {
    const parts = item
      ? customParts
      : timingSection
        ? [
            {
              landingHoldRatio: timingSection.landingHoldRatio ?? 0,
              movedLandings: timingSection.overrides.length,
            },
          ]
        : [];
    const holds = [
      ...new Set(
        parts.map((part) => part.landingHoldRatio).filter((ratio) => ratio > 0)
      ),
    ];
    const moved = parts.reduce((sum, part) => sum + part.movedLandings, 0);
    const details: string[] = [];
    if (holds.length === 1)
      details.push(Math.round(holds[0]! * 100) + "% landing hold");
    else if (holds.length > 1) details.push("Varying landing holds");
    if (moved > 0)
      details.push(
        moved + (moved === 1 ? " adjusted landing" : " adjusted landings")
      );
    if (
      item &&
      timingParts.some(
        (part) => part.landingHoldRatio === 0 && part.movedLandings === 0
      )
    )
      details.push("part of this layer");
    return details.join(" · ");
  });
  const otherCustomLayer = $derived.by(() => {
    if (!item) return null;
    const candidates = editor.project.tracks
      .flatMap((track) => track.items)
      .filter(
        (candidate): candidate is PostAnimationItem | PostMovesItem =>
          candidate.id !== item.id &&
          (candidate.kind === "animation" || candidate.kind === "moves")
      )
      .sort((a, b) => Number(b.kind === "moves") - Number(a.kind === "moves"));
    for (const candidate of candidates) {
      const parts = layerTimingParts(editor.project, candidate, (takeId) =>
        editor.timing(takeId)
      );
      const custom = parts.find(
        (part) => part.landingHoldRatio > 0 || part.movedLandings > 0
      );
      if (custom) return { item: candidate, part: custom };
    }
    return null;
  });
  const visibility = new AnimationVisibilityStateManager({ ephemeral: true });
  let darkMode = $state(visibility.isDarkMode());
  let effortPreset = $state(visibility.getEffortPreset());
  let effortCurve = $state.raw(visibility.getEffortCurve());
  let pathShape = $state(visibility.getPathShape());
  let motionAware = $state(visibility.getMotionAwarePaths());
  const propCount = $derived(
    PROP_PICKER_SECTIONS.flatMap((section) => section.props).filter(
      (prop) => prop === getBasePropType(prop) && isPropActive(prop)
    ).length
  );
  const effortLabel = $derived(
    effortCurve
      ? "Custom"
      : (EFFORTS.find((effort) => effort.id === effortPreset)?.label ??
          "Linear")
  );
  /** The measured curve drawn small, time across and progress up. */
  const effortCurvePath = $derived.by(() => {
    if (!effortCurve) return "";
    const samples = 48;
    const values = Array.from({ length: samples + 1 }, (_, i) =>
      applyEffortCurve(effortCurve!, i / samples)
    );
    const low = Math.min(0, ...values);
    const high = Math.max(1, ...values);
    const y = (value: number) => 32 - ((value - low) / (high - low)) * 28;
    return values
      .map(
        (value, i) =>
          `${i ? "L" : "M"}${(2 + (i / samples) * 52).toFixed(1)} ${y(value).toFixed(1)}`
      )
      .join(" ");
  });
  const pathLabel = $derived(
    motionAware
      ? "Hybrid"
      : pathShape === "linear"
        ? "Linear"
        : pathShape === "concave"
          ? "Concave"
          : "Arc"
  );
  function updateSummary(): void {
    effortPreset = visibility.getEffortPreset();
    effortCurve = visibility.getEffortCurve();
    pathShape = visibility.getPathShape();
    motionAware = visibility.getMotionAwarePaths();
  }
  visibility.registerObserver(updateSummary);
  onDestroy(() => visibility.unregisterObserver(updateSummary));
  const sourceEffects = getEffectsConfigContext();
  const initialEffects = sourceEffects?.snapshot() ?? DEFAULT_EFFECTS_CONFIG;
  const initialTrail = animationSettings.snapshot().trail;
  const trailSettings = createAnimationSettingsState({ ephemeral: true });
  const trailEffects = createEffectsConfigState(initialEffects, {
    persist: false,
  });
  trailSettings.replaceAll(animationSettings.snapshot());
  const pills = $derived(
    [
      {
        id: "props" as const,
        label: "Props",
        propType: pickedPropType ?? defaultPropType,
        propPairGlyph: true,
        accentColor: RAIL_CATEGORY_ACCENTS.props,
      },
      {
        id: "effects" as const,
        label: "Effects",
        icon: effectNavIcon(trailEffects.activeEffect),
        effectChip:
          trailEffects.activeEffect !== "none"
            ? {
                effectId: trailEffects.activeEffect,
                look: effectCatalogLooks(trailEffects).get(
                  trailEffects.activeEffect
                ),
              }
            : undefined,
        accentColor:
          EFFECT_COLORS[trailEffects.activeEffect] ??
          RAIL_CATEGORY_ACCENTS.effects,
      },
      {
        id: "efforts" as const,
        label: "Efforts",
        accentColor:
          EFFORTS.find((effort) => effort.id === appliedEffort)?.color ??
          EFFORTS[0]!.color,
      },
      {
        id: "display" as const,
        label: "Display",
        icon: "fa-eye",
        accentColor: RAIL_CATEGORY_ACCENTS.display,
      },
    ].filter((pill) => sections.includes(pill.id))
  );
  const keys = [
    "gridMode",
    "props",
    "tkaGlyph",
    "elementalGlyph",
    "propElementalGlyph",
    "stepNumbers",
    "progressBar",
    "wordHeader",
    "mandala",
    "leftPathLines",
    "rightPathLines",
    "pathShape",
    "motionAwarePaths",
    "effortPreset",
    "darkMode",
  ] as const;
  let syncing = false;
  let effectsWereEdited = false;
  type Appearance = NonNullable<PostAnimationItem["animationAppearance"]>;
  /** The look as last shown or saved, to tell which flags a change moved. */
  let lastSnapshot: Appearance | null = null;

  $effect(() => {
    const appearance = item?.animationAppearance ?? appearanceOverride;
    const effortPreset = appearance?.effortPreset ?? inheritedEffort;
    untrack(() => {
      syncing = true;
      try {
        visibility.updateSettings({
          ...getAnimationVisibilityManager().getSettings(),
          wordHeader: false,
          ...appearance,
          effortPreset,
          effortCurve: appearance?.effortCurve ?? null,
          darkMode: appearance?.darkMode ?? true,
        });
        darkMode = visibility.isDarkMode();
        const trail = appearance?.trail;
        pickedPropType = appearance?.propType;
        mandalaThickness =
          appearance?.mandalaThickness ?? DEFAULT_MANDALA_THICKNESS;
        effectsWereEdited = !!appearance?.effects || !!trail;
        const nextEffects = postAnimationEffectsConfig(
          appearance,
          initialEffects
        );
        trailSettings.updateSettings({
          trail: postAnimationTrailSettings(initialTrail, nextEffects, trail),
        });
        trailEffects.replace(nextEffects);
        lastSnapshot = snapshot();
      } finally {
        syncing = false;
      }
    });
  });

  function snapshot(): Appearance {
    const settings = visibility.getSettings();
    const appearance = Object.fromEntries(
      keys.map((key) => [key, settings[key]])
    ) as Appearance;
    const curve = visibility.getEffortCurve();
    if (curve) appearance.effortCurve = [...curve];
    if (pickedPropType) appearance.propType = pickedPropType;
    if (mandalaThickness !== DEFAULT_MANDALA_THICKNESS)
      appearance.mandalaThickness = mandalaThickness;
    if (effectsWereEdited) {
      appearance.effects = trailEffects.snapshot();
      const trails = trailEffects.trails;
      const savedTrailSettings = trailSettings.snapshot().trail;
      appearance.trail = {
        enabled: trailEffects.activeEffect === "trails",
        trackingMode: trailSettings.trail.trackingMode,
        thickness: trails.thickness,
        brightness: trails.brightness,
        tailLength: trailSettings.trail.tailLength,
        leftColor: trails.leftColor,
        rightColor: trails.rightColor,
        settings: {
          ...savedTrailSettings,
          mode:
            trailEffects.activeEffect === "trails" &&
            savedTrailSettings.mode === TrailMode.OFF
              ? TrailMode.FADE
              : savedTrailSettings.mode,
        },
      };
    }
    return appearance;
  }

  // A tunnel built as many clips (the whole cast, then each person and hand)
  // keeps a look on each one, so a change made on one clip used to leave the
  // rest as they were (Austen, 2026-12-17: "it appears to only affect one of
  // the performers in the tunnel"). A change reaches the whole tunnel unless
  // this clip alone is picked.
  const tunnelClips = $derived(
    item?.kind === "animation" && !onAppearanceChange
      ? tunnelLookClips(editor.project, item.id)
      : []
  );

  function save(settingKey?: string): void {
    if (syncing || locked) return;
    const appearance = snapshot();
    const previous: Partial<Appearance> = lastSnapshot ?? {};
    lastSnapshot = appearance;
    const changed = [
      ...new Set([...Object.keys(previous), ...Object.keys(appearance)]),
    ].filter(
      (key) =>
        JSON.stringify(previous[key as keyof Appearance]) !==
        JSON.stringify(appearance[key as keyof Appearance])
    ) as (keyof Appearance)[];
    if (onAppearanceChange) {
      onAppearanceChange(appearance, settingKey, changed);
      return;
    }
    if (!item) return;
    const itemId = item.id;
    const others =
      tunnelScope === "tunnel" && changed.length > 0
        ? tunnelClips
            .filter((clip) => clip.id !== itemId)
            .map((clip) => clip.id)
        : [];
    const change = (
      project: Parameters<typeof updateItem>[0],
      ctx: Parameters<typeof updateItem>[3]
    ) => {
      let next = updateItem(
        project,
        itemId,
        { animationAppearance: appearance },
        ctx
      );
      for (const otherId of others) {
        const other = next.tracks
          .flatMap((track) => track.items)
          .find((candidate) => candidate.id === otherId) as
          | PostAnimationItem
          | undefined;
        next = updateItem(
          next,
          otherId,
          {
            animationAppearance: tunnelLookFor(
              other?.animationAppearance,
              appearance,
              changed
            ),
          },
          ctx
        );
      }
      return next;
    };
    if (settingKey)
      editor.editSetting(
        `${appearanceKey ?? itemId}:effects:${settingKey}`,
        change
      );
    else editor.edit(change);
  }
  const syncMandalaShown = () => {
    mandalaShown = visibility.getVisibility("mandala");
  };
  syncMandalaShown();
  visibility.registerObserver(syncMandalaShown);
  onDestroy(() => visibility.unregisterObserver(syncMandalaShown));
  visibility.registerObserver(save);
  onDestroy(() => visibility.unregisterObserver(save));

  function saveEffects(settingKey: string): void {
    effectsWereEdited = true;
    save(settingKey);
  }
</script>

<div class="appearance-tool" class:fill>
  {#if locked}
    <p>Unlock this layer to change its appearance.</p>
  {:else}
    {#if sections.length > 1}
      <div class="section-navigation">
        <IconRailNav
          {pills}
          activeId={activeSection}
          onSelect={(section) => (pickedSection = section)}
          orientation="horizontal"
          compact
          panelIdPrefix={id}
          ariaLabel="Animation appearance"
        />
      </div>
    {/if}
    <div
      class="section-content"
      class:display={activeSection === "display"}
      id="{id}-{activeSection}-panel"
      role="tabpanel"
      aria-labelledby="{id}-{activeSection}-tab"
      tabindex="0"
    >
      {#if activeSection === "props"}
        <PostAppearanceChooser
          title="Props"
          value={localizedPropName(pickedPropType ?? defaultPropType)}
          {fill}
          count={propCount}
          tileWidth={96}
          tileHeight={108}
          insetX={24}
          chromeHeight={16}
          scrollViewport={{ minColumns: 2, visibleRows: 1.5 }}
        >
          {#snippet children(bounded)}
            <BentoPropGrid
              selectedPropType={pickedPropType ?? defaultPropType}
              onSelect={(propType) => {
                pickedPropType = propType;
                save();
              }}
              showColors={false}
              showAppearance={false}
              scrollMode={bounded ? "internal" : "host"}
              variant="inline"
              flat
              tileDensity="inspector"
            />
          {/snippet}
        </PostAppearanceChooser>
      {:else if activeSection === "effects"}
        <PostAppearanceChooser
          title="Effects"
          value={EFFECT_LABELS[trailEffects.activeEffect] ?? "Off"}
          {fill}
          count={EFFECTS.length}
          tileWidth={96}
          tileHeight={72}
          chromeHeight={52}
          selectedDetail={trailEffects.activeEffect !== "none"}
          minSelectedHeight={trailEffects.activeEffect === "led" ? 350 : 220}
        >
          {#snippet children(bounded)}
            <PostScopedEffectsPanel
              fill={bounded}
              effects={trailEffects}
              animationSettingsState={trailSettings}
              onSettingChange={saveEffects}
            />
          {/snippet}
        </PostAppearanceChooser>
      {:else if activeSection === "efforts"}
        <Popover.Root bind:open={timingDetailsOpen}>
          <Popover.Trigger>
            {#snippet child({ props })}
              <button {...props} class="movement-overview" type="button">
                <span class="movement-heading"
                  ><strong
                    >{hasCustomTiming
                      ? "Custom timing"
                      : "Movement: " + appliedEffortLabel}</strong
                  ><span aria-hidden="true">›</span></span
                >
                <span
                  >{appliedScope}{hasCustomTiming
                    ? " · Base: " + appliedEffortLabel
                    : ""}</span
                >
                {#if hasCustomTiming}<span>{timingSummary}</span>{/if}
              </button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="end"
              sideOffset={8}
              collisionPadding={12}
              forceMount
            >
              {#snippet child({ open, wrapperProps, props })}
                <div {...wrapperProps}>
                  {#if open}
                    <div
                      {...props}
                      class="timing-popover themed-scrollbar"
                      role="dialog"
                      aria-label="Movement timing"
                      transition:flyFade={{ y: -4, duration: DURATION.fast }}
                    >
                      {@render timingDetails()}
                    </div>
                  {/if}
                </div>
              {/snippet}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <PostAppearanceChooser
          title={hasCustomTiming
            ? "Base movement and paths"
            : "Movement and paths"}
          value={`${effortLabel} · ${pathLabel} paths`}
          {fill}
          count={EFFORTS.length}
          tileWidth={104}
          tileHeight={88}
          chromeHeight={140}
          columnChoices={[1, 2, 4]}
        >
          {#snippet children(bounded)}
            <div class="efforts-controls" class:bounded>
              <PathShapePanel
                visibilityManagerOverride={visibility}
                showHelp={false}
              />
              <div class="effort-section">
                <h3>{hasCustomTiming ? "Base movement" : "Movement style"}</h3>
                {#if effortCurve}
                  <div
                    class="custom-effort"
                    role="status"
                    transition:growFade={{ duration: DURATION.normal }}
                  >
                    <svg
                      class="custom-effort-curve"
                      viewBox="0 0 56 34"
                      aria-hidden="true"
                    >
                      <path d={effortCurvePath} />
                    </svg>
                    <span
                      ><strong>Custom</strong>, measured from the footage. A
                      style below replaces it.</span
                    >
                  </div>
                {/if}
                <EffortPanel
                  visibilityManagerOverride={visibility}
                  fit={bounded}
                />
              </div>
            </div>
          {/snippet}
        </PostAppearanceChooser>
      {:else}
        <div class="canvas-rows">
          <div class="canvas-theme">
            <span>Canvas theme</span>
            <LightsToggleButton
              lightsOn={!darkMode}
              onToggle={() => {
                visibility.setDarkMode(!darkMode);
                darkMode = visibility.isDarkMode();
              }}
              showLabel
            />
          </div>
          {#if item?.kind === "animation"}
            {@const animation = item}
            <div class="canvas-theme">
              <span>{t("post_editor_ground")}</span>
              <SegmentedControl
                color="accent"
                density="compact"
                options={[
                  { value: "panel", label: t("post_editor_ground_panel") },
                  { value: "clear", label: t("post_editor_ground_clear") },
                ]}
                value={animation.ground ?? "panel"}
                onchange={(value) =>
                  editor.editSetting(`${animation.id}:ground`, (project, ctx) =>
                    updateItem(
                      project,
                      animation.id,
                      { ground: value === "clear" ? "clear" : null },
                      ctx
                    )
                  )}
                ariaLabel={t("post_editor_ground")}
              />
            </div>
          {/if}
        </div>
        <DisplayPanel
          compact
          {fill}
          grow={fill}
          stretch={fill}
          sequence={editor.sequence}
          propType={pickedPropType ?? defaultPropType}
          visibilityManagerOverride={visibility}
          animationSettingsOverride={trailSettings}
        />
        <ValueSlider
          label="Mandala thickness"
          value={mandalaThickness}
          min={1}
          max={12}
          step={0.5}
          origin={DEFAULT_MANDALA_THICKNESS}
          format={(value) => `${value.toFixed(1)} px`}
          disabled={!mandalaShown}
          onchange={(value) => {
            mandalaThickness = value;
            save("mandalaThickness");
          }}
        />
      {/if}
    </div>
  {/if}
</div>

{#snippet timingDetails()}
  <div class="timing-header">
    <div>
      <h3>{hasCustomTiming ? "Custom timing" : "Movement timing"}</h3>
      <p>
        {appliedScope} · {hasCustomTiming ? "Base: " : ""}{appliedEffortLabel}
      </p>
    </div>
    <button
      class="timing-close"
      type="button"
      aria-label="Close movement timing"
      onclick={() => (timingDetailsOpen = false)}
    >
      <i class="fas fa-xmark" aria-hidden="true"></i>
    </button>
  </div>
  {#if !item && timingSection}
    <p class="preview-detail">
      {timingSectionLabel ?? "Selected section"}
      {#if (timingSection.landingHoldRatio ?? 0) > 0}
        · {Math.round((timingSection.landingHoldRatio ?? 0) * 100)}% landing
        hold
      {/if}
      {#if timingSection.overrides.length > 0}
        · {timingSection.overrides.length}
        {timingSection.overrides.length === 1 ? "landing" : "landings"} moved by hand
      {/if}
    </p>
  {/if}
  {#if customParts.length > 0}
    <ul class="timing-parts">
      {#each timingParts as part (`${part.takeId}:${part.sectionIndex}:${part.start}`)}
        <li>
          <span class="take-label"
            >{editor.takes.find((take) => take.id === part.takeId)?.label ??
              "Take"}</span
          >
          <div class="timing-part-detail">
            <span class="time-range"
              >{part.start.toFixed(1)}–{part.end.toFixed(1)}s</span
            >
            <span>
              {part.landingHoldRatio > 0
                ? `${Math.round(part.landingHoldRatio * 100)}% landing hold`
                : "No landing hold"}{part.movedLandings > 0
                ? ` · ${part.movedLandings} ${part.movedLandings === 1 ? "landing" : "landings"} moved by hand`
                : ""}
            </span>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if otherCustomLayer}
    <button
      class="other-layer"
      type="button"
      onclick={() => {
        editor.selectedItemId = otherCustomLayer!.item.id;
        timingDetailsOpen = false;
      }}
    >
      <span
        >View {otherCustomLayer.item.label ??
          itemDisplayLabel(
            tkaEditorTranslate,
            otherCustomLayer.item,
            editor.project,
            tkaEditorOf(editor)?.plugin ?? null
          )}
      </span><span aria-hidden="true">›</span>
    </button>
  {/if}
{/snippet}

<style>
  .movement-overview {
    flex: none;
    display: grid;
    gap: 0.25rem;
    width: 100%;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--theme-stroke, #484755);
    border-radius: 0.625rem;
    background: var(--theme-card-bg, #181820);
    color: var(--theme-text, #fff);
    font: inherit;
    font-size: var(--font-size-sm, 0.875rem);
    text-align: left;
    cursor: pointer;
  }
  .movement-overview .movement-heading {
    justify-content: space-between;
  }
  .movement-overview:focus-visible {
    outline: 2px solid var(--theme-accent, currentColor);
    outline-offset: 2px;
  }
  .timing-popover {
    box-sizing: border-box;
    width: min(22rem, calc(100vw - 24px));
    max-width: var(--bits-popover-content-available-width);
    max-height: var(--bits-popover-content-available-height);
    padding: 0.75rem;
    border: 1px solid var(--theme-stroke-strong, #484755);
    border-radius: 0.75rem;
    background-color: var(--theme-bg-deep, #08080c);
    background-image: linear-gradient(
      var(--theme-panel-bg, #101014),
      var(--theme-panel-bg, #101014)
    );
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    line-height: 1.45;
    overflow: auto;
    overscroll-behavior: contain;
    z-index: var(--z-dropdown, 1000);
    outline: none;
    transform-origin: var(--bits-popover-content-transform-origin);
  }
  .timing-header {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: 0.5rem;
  }
  .timing-header h3 {
    font-size: 1rem;
  }
  .timing-header p,
  .preview-detail {
    margin: 0.25rem 0 0;
    color: var(--theme-text-secondary, #aaa);
  }
  .timing-close {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
    margin: -0.375rem -0.375rem 0 0;
    border: 0;
    border-radius: 0.5rem;
    background: transparent;
    color: var(--theme-text-secondary, #aaa);
    cursor: pointer;
  }
  .timing-close:hover,
  .other-layer:hover {
    background: var(--theme-card-bg, #181820);
    color: var(--theme-text, #fff);
  }
  .timing-close:focus-visible {
    outline: 2px solid var(--theme-accent, currentColor);
    outline-offset: -2px;
  }
  .timing-parts {
    list-style: none;
    margin: 0.75rem 0;
    padding: 0;
  }
  .timing-parts li {
    padding: 0.625rem 0;
    border-top: 1px solid var(--theme-stroke, #484755);
  }
  .take-label {
    font-weight: 600;
  }
  .timing-part-detail {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    margin-top: 0.25rem;
  }
  .time-range {
    color: var(--theme-text-secondary, #aaa);
    font-variant-numeric: tabular-nums;
  }

  .appearance-tool {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }
  .appearance-tool.fill {
    flex: 1;
    min-height: 0;
  }
  .canvas-rows {
    display: grid;
    flex: none;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
    gap: 0.5rem 1.5rem;
  }
  .canvas-theme {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .canvas-theme > span {
    flex: none;
  }
  .section-navigation {
    flex: none;
    padding: 0;
    background: var(--theme-panel-bg, #08080c);
  }
  .section-content {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    padding-bottom: 0;
  }
  .section-content.display {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-bottom: 0;
  }
  .fill .section-content {
    flex: 1;
    min-height: 0;
  }
  .section-content:focus-visible {
    outline: 2px solid var(--theme-accent, #8b6cff);
    outline-offset: -2px;
  }
  .effort-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .efforts-controls {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .efforts-controls.bounded {
    flex: 1;
    min-height: 0;
  }
  .bounded .effort-section {
    flex: 1;
    min-height: 0;
  }
  .custom-effort {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-height: var(--min-touch-target, 44px);
    padding: 0.375rem 0.625rem;
    border: 1px solid var(--theme-accent, #8b6cff);
    border-radius: 0.5rem;
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b6cff) 14%,
      transparent
    );
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    line-height: 1.3;
  }
  .custom-effort-curve {
    flex: none;
    width: 56px;
    height: 34px;
  }
  .custom-effort-curve path {
    fill: none;
    stroke: var(--theme-accent, #8b6cff);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .movement-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.625rem;
  }
  .movement-heading strong {
    font-size: 1rem;
  }
  .other-layer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    min-height: var(--min-touch-target, 44px);
    padding: 0.5rem;
    border: 1px solid var(--theme-stroke, #484755);
    border-radius: 0.5rem;
    background: transparent;
    color: var(--theme-text, #fff);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .other-layer:focus-visible {
    outline: 2px solid var(--theme-accent, currentColor);
    outline-offset: 2px;
  }
  h3 {
    margin: 0;
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
  }
</style>
