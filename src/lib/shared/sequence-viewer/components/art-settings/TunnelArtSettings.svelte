<!-- Tunnel settings route each substantial rail section to its presentation owner. -->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { localizedEffortLabel } from "#lib/shared/effort/domain/effort-label.js";
  import { onDestroy, type Snippet } from "svelte";
  import AnimatorInspectorShell from "#lib/shared/animation-panel/components/AnimatorInspectorShell.svelte";
  import AnimatorInspectorFooter from "#lib/shared/animation-panel/components/AnimatorInspectorFooter.svelte";
  import { createGlobalChiralitySeam } from "#lib/shared/settings/components/tabs/prop-type/prop-chirality-seam.js";
  import type { HandPropToolbarProps } from "#lib/shared/settings/components/tabs/prop-type/HandPropToolbar.svelte";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { getPropTypeDisplayInfo } from "#lib/shared/pictograph/prop/domain/prop-type-display-registry.js";
  import { viewingPropLabel } from "#lib/shared/foundation/services/prop-viewing.js";
  import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import { EFFORTS } from "#lib/shared/effort/domain/effort-types.js";
  import { getAnimationVisibilityManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { getAnimationVisibilityContext } from "#lib/shared/animation-engine/state/animation-visibility-context.js";
  import {
    computeDisplaySummary,
    computePlaybackSummary,
    speedRailCopy,
    tunnelRegionLabel,
  } from "#lib/shared/animation-panel/pill-nav/pill-summaries.js";
  import { RAIL_CATEGORY_ACCENTS } from "#lib/shared/animation-panel/pill-nav/rail-category-accents.js";
  import ControlDock, {
    type ControlDockAction,
    type ControlDockTab,
  } from "../ControlDock.svelte";
  import type { TunnelViewController } from "../../tunnel/tunnel-view-controller.svelte";
  import type { PlaybackMode } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
  import TunnelEffectsSettings from "./TunnelEffectsSettings.svelte";
  import { EFFECT_GLYPH_WIDTH } from "#lib/shared/sequence-viewer/components/control-dock-tab-form.js";
  import { effectCatalogLooks } from "#lib/shared/animation-engine/components/effects-panel/effect-catalog-looks.js";
  import { getEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import TunnelDisplaySettings from "./TunnelDisplaySettings.svelte";
  import TunnelLookSettings from "./TunnelLookSettings.svelte";
  import TunnelMotionSettings from "./TunnelMotionSettings.svelte";
  import TunnelPlaybackSettings from "./TunnelPlaybackSettings.svelte";
  import TunnelPropSettings from "./TunnelPropSettings.svelte";
  import TunnelSpeedSettings from "./TunnelSpeedSettings.svelte";
  import { reportArtSetting } from "./art-setting-change";
  import type {
    ArtSettingChangeHandler,
    ArtSettingValue,
    TunnelRailEntry,
    TunnelRailId,
  } from "./art-settings-types";
  import type { PropChiralitySeam } from "#lib/shared/settings/components/tabs/prop-type/prop-chirality-seam.js";
  import {
    animationSettings,
    type AnimationSettingsState,
  } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import { getOptionalViewerAnimatorInspectorContext } from "../../context/viewer-animator-inspector-context";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

  interface Props {
    controller: TunnelViewController;
    layout: "sidebar" | "bottom";
    bottomStartsOpen?: boolean;
    onExport: () => void;
    showExport: boolean;
    showTitle?: boolean;
    onSaveTunnel?: () => void;
    saveTunnelLabel?: string;
    bpm: number;
    playbackMode: PlaybackMode;
    isPlaying: boolean;
    onBpmChange: (bpm: number) => void;
    onPlaybackModeChange: (mode: PlaybackMode) => void;
    onPlaybackToggle: () => void;
    leftPropType: string | null;
    onPropChange?: (propType: PropType) => void;
    /** Phone dock: Props opens the shell's one prop screen; pressed while open. */
    onPropPickerRequest?: () => void;
    propPickerActive?: boolean;
    /** Per-hand picking for hosts that keep a local pair (Tunnel creator). */
    handProps?: HandPropToolbarProps;
    fanAppearance?: FanAppearance;
    onFanAppearanceChange?: (appearance: FanAppearance) => void;
    propChirality?: PropChiralitySeam;
    animationSettingsState?: AnimationSettingsState;
    onArtSettingChange?: ArtSettingChangeHandler;
    exporting: boolean;
    reduceMotion: boolean;
    formationContent?: Snippet<[boolean]>;
    formationSummaryOverride?: string;
    stageAware?: boolean;
    sequence?: SequenceData;
  }

  let {
    controller,
    layout,
    bottomStartsOpen = false,
    onExport,
    showExport,
    showTitle = true,
    onSaveTunnel,
    saveTunnelLabel = t("viewer_detail_save_tunnel"),
    bpm,
    playbackMode,
    isPlaying,
    onBpmChange,
    onPlaybackModeChange,
    onPlaybackToggle,
    leftPropType,
    onPropChange,
    onPropPickerRequest,
    propPickerActive = false,
    handProps,
    fanAppearance,
    propChirality = createGlobalChiralitySeam(),
    animationSettingsState = animationSettings,
    onArtSettingChange,
    exporting,
    reduceMotion,
    formationContent,
    formationSummaryOverride,
    stageAware = false,
    sequence,
  }: Props = $props();

  const viewerAnimatorInspector = getOptionalViewerAnimatorInspectorContext();

  function reportSetting(
    group: string,
    setting: string,
    previousValue: ArtSettingValue,
    value: ArtSettingValue,
    coalesce = false
  ): void {
    reportArtSetting(
      onArtSettingChange,
      group,
      setting,
      previousValue,
      value,
      coalesce
    );
  }

  // The active prop for the Props grid's highlight: the addressed hand's prop
  // when the host passes handProps, otherwise the left prop.
  const selectedPropType = $derived<PropType>(
    (leftPropType as PropType | null) ?? PropType.STAFF
  );
  const visibility =
    getAnimationVisibilityContext() ?? getAnimationVisibilityManager();
  let visibilityVersion = $state(0);
  function onVisibilityChanged(): void {
    visibilityVersion++;
  }
  visibility.registerObserver(onVisibilityChanged);
  onDestroy(() => visibility.unregisterObserver(onVisibilityChanged));

  const activeEffort = $derived.by(() => {
    void visibilityVersion;
    const id = visibility.getEffortPreset();
    return EFFORTS.find((effort) => effort.id === id) ?? EFFORTS[0]!;
  });
  const formationSummary = $derived(
    formationSummaryOverride ??
      `${controller.presetRecipe?.name ?? t("viewer_ui_custom")} · ${controller.performerCount} ${controller.performerCount === 1 ? t("viewer_ui_instance") : t("viewer_ui_instances")}`
  );
  const displaySummary = $derived.by(() => {
    void visibilityVersion;
    const settings = visibility.getSettings();
    return computeDisplaySummary({
      tkaGlyph: settings.tkaGlyph,
      elementalGlyph: settings.elementalGlyph,
      propElementalGlyph: settings.propElementalGlyph,
      stepNumbers: settings.stepNumbers,
      props: settings.props,
      wordHeader: settings.wordHeader,
      mandala: settings.mandala,
      pathLines: settings.leftPathLines || settings.rightPathLines,
      grid: visibility.isGridVisible(),
    });
  });
  const motionMerged = $derived(layout === "sidebar");
  const effectsConfigState = getEffectsConfigContext();
  const tunnelEffectChip = $derived(
    effectsConfigState && effectsConfigState.activeEffect !== "none"
      ? {
          effectId: effectsConfigState.activeEffect,
          look: effectCatalogLooks(effectsConfigState).get(
            effectsConfigState.activeEffect
          ),
        }
      : undefined
  );
  const tunnelRail = $derived<TunnelRailEntry[]>([
    // Shared pages lead in the same order as 2D Animation. Their component,
    // selection state, and section bodies now survive the mode switch; the
    // two Tunnel-only destinations follow them instead of reshuffling the rail.
    {
      id: "effects",
      icon: "fa-wand-magic-sparkles",
      // The effect that is on shows as its painted chip; the wand stays while
      // nothing is on. tunnelDockTabs carries it to the phone dock.
      effectChip: tunnelEffectChip,
      label: t("viewer_ui_effects"),
      summary: t("viewer_ui_effects"),
      accentColor: RAIL_CATEGORY_ACCENTS.effects,
    },
    ...(onPropChange
      ? [
          {
            id: "props" as const,
            propType: selectedPropType,
            fanAppearance,
            // The sidebar rail draws the blue and red pair from this flag;
            // the phone dock reads `propType` alone.
            propPairGlyph: true,
            label: t("viewer_ui_props"),
            summary: handProps
              ? viewingPropLabel({
                  leftPropType: handProps.leftPropType,
                  rightPropType: handProps.rightPropType,
                  catDogMode:
                    handProps.leftPropType !== handProps.rightPropType,
                })
              : getPropTypeDisplayInfo(selectedPropType).label,
            accentColor: RAIL_CATEGORY_ACCENTS.props,
          },
        ]
      : []),
    ...(motionMerged
      ? [
          {
            id: "motion" as const,
            icon: "fa-gauge-high",
            label: t("viewer_ui_motion"),
            summary: localizedEffortLabel(activeEffort.id),
            accentColor: activeEffort.color,
          },
        ]
      : [
          {
            id: "effort" as const,
            label: t("viewer_ui_effort"),
            summary: localizedEffortLabel(activeEffort.id),
            accentColor: activeEffort.color,
          },
          {
            id: "playback" as const,
            icon: "fa-route",
            label: t("viewer_ui_playback"),
            summary: computePlaybackSummary(bpm, playbackMode),
            accentColor: RAIL_CATEGORY_ACCENTS.playback,
          },
        ]),
    {
      id: "display",
      icon: "fa-eye",
      label: t("viewer_ui_display"),
      summary: displaySummary,
      accentColor: RAIL_CATEGORY_ACCENTS.display,
    },
    {
      id: "tunnel",
      icon: "fa-shapes",
      label: t("viewer_ui_formation"),
      summary: formationSummary,
      accentColor: RAIL_CATEGORY_ACCENTS.formation,
    },
    {
      id: "speed",
      icon: "fa-gauge-high",
      ...speedRailCopy(stageAware, controller.hasSpeedOverrides),
      accentColor: RAIL_CATEGORY_ACCENTS.speed,
    },
  ]);

  const tunnelOrder = $derived(tunnelRail.map((pill) => pill.id));
  const controllerRailSection = $derived<TunnelRailId>(
    motionMerged &&
      (controller.section === "effort" || controller.section === "playback")
      ? "motion"
      : controller.section
  );
  const tunnelSection = $derived<TunnelRailId>(
    layout === "sidebar" && viewerAnimatorInspector
      ? ((viewerAnimatorInspector.resolve(tunnelOrder) ??
          "effects") as TunnelRailId)
      : controllerRailSection
  );
  const tunnelSectionLabel = $derived(
    tunnelRail.find((p) => p.id === tunnelSection)?.label ?? ""
  );

  let flyDir = $state(1);

  function rememberTunnelSection(id: TunnelRailId): void {
    if (id === "motion") {
      controller.section = "effort";
    } else if (id !== "display") {
      controller.section = id;
    }
  }

  function selectTunnel(id: TunnelRailId): void {
    const previous = tunnelSection;
    const prev = tunnelOrder.indexOf(tunnelSection);
    const next = tunnelOrder.indexOf(id);
    flyDir = next >= prev ? 1 : -1;
    rememberTunnelSection(id);
    if (layout === "sidebar") viewerAnimatorInspector?.select(id);
    reportSetting("art_navigation", "desktop_tunnel_section", previous, id);
  }

  // The creator's dedicated phone surface opens the saved section immediately.
  let openTunnelTab = $state<TunnelRailId | null>(
    bottomStartsOpen ? controller.section : null
  );
  // The Formation tray's open screen. Closing or leaving the tray returns it
  // to its boxes, as Export's tray does.
  let formationScreen = $state<string | null>(null);
  $effect(() => {
    if (openTunnelTab !== "tunnel") formationScreen = null;
  });
  // Effects and the Formation tray's group screens get the taller tray: the
  // preset cards, and the color pickers a choice opens, need it. The boxes
  // and every other tray fit the usual one.
  const tallTray = $derived(
    openTunnelTab === "effects" ||
      (openTunnelTab === "tunnel" && formationScreen !== null)
  );

  function selectTunnelDock(id: string): void {
    if (exporting) return;
    const tid = id as TunnelRailId;
    const previous = openTunnelTab;
    // Props opens the one prop screen over the stage; no tray stays behind it.
    const toPropScreen = tid === "props" ? onPropPickerRequest : undefined;
    openTunnelTab = toPropScreen || previous === tid ? null : tid;
    if (openTunnelTab) rememberTunnelSection(openTunnelTab);
    toPropScreen?.();
    if (toPropScreen && previous === null) return;
    reportSetting(
      "art_navigation",
      "mobile_tunnel_section",
      previous ?? "closed",
      openTunnelTab ?? "closed"
    );
  }

  const tunnelDockTabs = $derived<ControlDockTab[]>(
    tunnelRail.map((p) => ({
      id: p.id,
      label: p.label,
      icon: p.icon,
      propType: p.propType,
      fanAppearance: p.fanAppearance,
      effectChip: p.effectChip,
      glyphWidth: p.id === "effects" ? EFFECT_GLYPH_WIDTH : undefined,
      accentColor: p.accentColor,
      pressed: p.id === "props" && propPickerActive,
    }))
  );
  const tunnelDockExport = $derived<ControlDockAction>({
    icon: "fa-film",
    label: t("viewer_ui_export_video"),
    accent: true,
    onClick: onExport,
    disabled: exporting,
    busy: exporting,
  });
</script>

{#snippet tunnelSectionBody(id: TunnelRailId, dense: boolean)}
  {#if id === "tunnel"}
    {#if formationContent}
      {@render formationContent(dense)}
    {:else}
      <TunnelLookSettings
        {controller}
        {dense}
        drill={dense}
        bind:drillScreen={formationScreen}
        {onSaveTunnel}
        {saveTunnelLabel}
        {onArtSettingChange}
      />
    {/if}
  {:else if id === "props"}
    <TunnelPropSettings
      {selectedPropType}
      {onPropChange}
      {handProps}
      chirality={propChirality}
      {dense}
    />
  {:else if id === "speed"}
    <TunnelSpeedSettings
      {controller}
      {dense}
      {stageAware}
      {onArtSettingChange}
    />
  {:else if id === "effects"}
    <TunnelEffectsSettings
      {dense}
      {bpm}
      {isPlaying}
      {onBpmChange}
      {onPlaybackToggle}
      {animationSettingsState}
      {onArtSettingChange}
    />
  {:else if id === "effort"}
    <TunnelMotionSettings
      {dense}
      includePlayback={false}
      {bpm}
      {playbackMode}
      {isPlaying}
      {onBpmChange}
      {onPlaybackModeChange}
      {onPlaybackToggle}
      {onArtSettingChange}
    />
  {:else if id === "playback"}
    <TunnelPlaybackSettings
      {dense}
      showTransport={!dense}
      {bpm}
      {playbackMode}
      {isPlaying}
      {onBpmChange}
      {onPlaybackModeChange}
      {onPlaybackToggle}
      {onArtSettingChange}
    />
  {:else if id === "motion"}
    <TunnelMotionSettings
      {bpm}
      {playbackMode}
      {isPlaying}
      {onBpmChange}
      {onPlaybackModeChange}
      {onPlaybackToggle}
      {onArtSettingChange}
    />
  {:else}
    <TunnelDisplaySettings
      {sequence}
      propType={selectedPropType}
      {dense}
      {onArtSettingChange}
    />
  {/if}
{/snippet}

{#if layout === "bottom"}
  <ControlDock
    tabs={tunnelDockTabs}
    activeTab={openTunnelTab}
    onTabSelect={selectTunnelDock}
    trailingAction={showExport ? tunnelDockExport : undefined}
    trayMaxHeight={tallTray ? "min(54vh, 360px)" : "min(33vh, 250px)"}
  >
    {#snippet tray()}
      <div class="dock-dense">
        {#if openTunnelTab}{@render tunnelSectionBody(openTunnelTab, true)}{/if}
      </div>
    {/snippet}
  </ControlDock>
{:else}
  <AnimatorInspectorShell
    pills={tunnelRail}
    activeId={tunnelSection}
    activeLabel={tunnelSectionLabel}
    onSelect={selectTunnel}
    direction={flyDir}
    {reduceMotion}
    fillBody={tunnelSection === "display" || tunnelSection === "effects" ||
      tunnelSection === "effort" || tunnelSection === "motion"}
    fluidBody={tunnelSection === "display" || tunnelSection === "effects" ||
      tunnelSection === "effort" || tunnelSection === "motion"}
    {exporting}
    artPanel
    regionLabel={tunnelRegionLabel(showTitle)}
  >
    {#snippet body()}{@render tunnelSectionBody(tunnelSection, false)}{/snippet}
    {#snippet footer()}
      {#if showExport}
        <AnimatorInspectorFooter
          onAction={onExport}
          label={t("viewer_ui_export_video")}
          icon="fa-film"
          busy={exporting}
          disabled={exporting}
          testId="art-export-button"
        />
      {/if}
    {/snippet}
  </AnimatorInspectorShell>
{/if}
