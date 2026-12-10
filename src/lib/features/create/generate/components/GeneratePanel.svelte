<!--
GeneratePanel.svelte - Clean, focused generation panel component

Card-based architecture with integrated Generate button:
- Settings: CardBasedSettingsContainer.svelte (card grid with all controls)
- Generate button: GenerateButtonCard.svelte (integrated into card grid)
- Config state: generateConfigState.svelte.ts
- Generation actions: generateActionsState.svelte.ts
- Device state: generateDeviceState.svelte.ts
- Responsive padding: State-driven for sync with workspace animation
- Tour: Guided tour offered first-run via GenerateEmptyState; also via voice
-->
<script lang="ts">
  import { stepRerollBridge } from "#lib/features/create/shared/state/step-reroll-bridge.svelte.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getDeviceDetector } from "#lib/shared/device/get-device-detector.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { SequenceState } from "#lib/features/create/shared/state/sequence-state-orchestrator.svelte.js";
  import { tryGetCreateModuleContext } from "#lib/features/create/shared/context/create-module-context.js";
  import type { DeviceDetector } from "#lib/shared/device/services/device-detector.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import { onMount } from "svelte";
  import { createDeviceState } from "../state/generate-device.svelte";
  import {
    createGenerationActionsState,
    type GenerationAnimationTarget,
  } from "../state/generate-actions.svelte";
  import { createGenerationConfigState } from "../state/generate-config.svelte";
  import { createStartEndOptionsState } from "../state/start-end-options-state.svelte";
  import { createSpellModeState } from "../state/spell-mode-state.svelte";
  import CardBasedSettingsContainer from "./CardBasedSettingsContainer.svelte";
  import WordInputOverlay from "./cards/WordInputOverlay.svelte";
  import { spellSettingsConstrain } from "../state/spell-constraint-relaxation";
  import ExpandedCardStage from "./cards/ExpandedCardStage.svelte";
  import { morphGenerateCard } from "../shared/services/generate-card-morph";
  import { createFavoriteState } from "../state/favorite-state.svelte";
  import {
    captureSetupSnapshot,
    type SetupSnapshot,
  } from "../domain/setup-snapshot";
  import type { ActiveSetupSource } from "../domain/models/favorite-config";
  import type { GeneratorHelpId } from "#lib/shared/create/domain/generator-help-content.js";
  import { generateTourState } from "#lib/shared/onboarding/state/generate-tour-state.svelte.js";
  import GeneratePanelTour from "#lib/shared/onboarding/components/generate-tour/GeneratePanelTour.svelte";
  import {
    setGeneratorVoiceRef,
    type GeneratorVoiceRef,
  } from "#lib/shared/create/state/generator-voice-ref.svelte.js";
  import { uiConfigToGenerationOptions } from "../shared/utils/config-mapper";
  import { generationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
  import type { StartFeasibilityResult } from "#lib/shared/create/domain/start-feasibility.js";
  import type { GenerationOptions } from "../shared/domain/models/generate-models";
  import { LOOPType, Period } from "../circular/domain/models/circular-models";
  import { handModesBlockedByLoop } from "#lib/shared/create/services/loop-type-utils.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { PropType as PropTypeEnum } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { settingsService } from "#lib/shared/settings/state/settings-state.svelte.js";
  import {
    authState,
    getEffectiveUserId,
  } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { authDrawerState } from "#lib/shared/auth/state/auth-drawer-state.svelte.js";
  import { userPreviewState } from "#lib/shared/debug/state/user-preview-state.svelte.js";
  import {
    getMaxSteps,
    resolveAccessTier,
  } from "#lib/shared/auth/domain/access-tier.js";
  import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import { resolveLoopPick, type LoopPick } from "../state/loop-pick-fit";
  import { isPremiumOrAbove } from "#lib/shared/auth/domain/models/user-role.js";
  import GenerateFoldedSettings from "./GenerateFoldedSettings.svelte";
  import GenerateButtonCard from "./cards/GenerateButtonCard.svelte";
  import { summarizeSetup } from "../domain/setup-summary";
  import { generateFoldFit } from "#lib/features/create/shared/components/sequence-actions/sequence-actions-fit.svelte";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { onDestroy } from "svelte";
  // Get context for panel coordination (optional - may not be available in all contexts)
  const context = tryGetCreateModuleContext();
  const panelState = context?.panelState;

  // Props
  let {
    sequenceState,
    isDesktop = false,
    generateCurrent = $bindable(null),
    captureCurrentSetup = $bindable(null),
    applySetup = $bindable(null),
    generationAnimationTarget = null,
    foldable = false,
    hidden = false,
  }: {
    sequenceState: SequenceState;
    isDesktop?: boolean;
    /** Create's own tool panel: on a narrow phone the cards may fold to one
     *  row under a sequence. Other hosts (the Tunnel drawer) keep the cards. */
    foldable?: boolean;
    /** Kept mounted under the save view or the step editor. A folded row
     *  stays folded there but stops asking the layout for less room. */
    hidden?: boolean;
    /** Programmatic access to the exact recipe used by the Generate card. */
    generateCurrent?: (() => Promise<void>) | null;
    /** Read/apply hooks for embedded workbenches that persist performer-scoped
     * generator provenance without duplicating Generate's config state. */
    captureCurrentSetup?: (() => SetupSnapshot) | null;
    applySetup?: ((setup: SetupSnapshot) => void) | null;
    /** Optional embedded workbench that owns this generation's reveal. */
    generationAnimationTarget?: GenerationAnimationTarget | null;
  } = $props();

  // Animation is always sequential with gentle bloom
  const isSequentialAnimation = true;

  const configState = createGenerationConfigState();
  const spellModeState = createSpellModeState();
  const actionsState = createGenerationActionsState(
    () => sequenceState,
    () => isSequentialAnimation,
    () => configState.config,
    () => spellModeState,
    (type, metadata) =>
      context?.CreateModuleState.pushUndoSnapshotForSequenceState(
        type,
        sequenceState,
        metadata
      ),
    () => generationAnimationTarget
  );
  const deviceState = createDeviceState();
  const startEndState = createStartEndOptionsState(
    undefined,
    configState.config.gridMode
  );
  let startFeasibility = $state<StartFeasibilityResult | null>(null);

  // This checks only whether a first step exists in the real variation data.
  // It does not promise that the full sequence or LOOP can be completed.
  $effect(() => {
    if (hasWord) {
      startFeasibility = null;
      return;
    }
    const options = uiConfigToGenerationOptions(
      configState.config,
      PropTypeEnum.FAN,
      startEndState.options
    );
    let current = true;
    startFeasibility = null;
    void generationOrchestrator.checkStartFeasibility(options).then(
      (result) => {
        if (current) startFeasibility = result;
      },
      () => {
        // A loading failure is not evidence that the recipe is impossible.
        // Let the normal generation path report its own error.
        if (current) startFeasibility = null;
      }
    );
    return () => {
      current = false;
    };
  });

  // A LOOP owns its endpoint. Keep the Customize state honest across every
  // enable path, including the LOOP picker, saved setups, and restored sessions.
  $effect(() => {
    startEndState.reconcileLoopEnabled(configState.config.loopEnabled);
  });

  const favoriteState = createFavoriteState(() =>
    captureSetupSnapshot(configState.config, startEndState.options)
  );

  // Guest LOOP gating: guests only get rotated LOOPs; tapping a gated LOOP
  // opens a sign-up nudge (the conversion channel).
  const accessTier = $derived(
    resolveAccessTier(
      authState.isAuthenticated,
      authState.isAnonymous,
      isPremiumOrAbove(authState.role)
    )
  );
  // A Single LOOP pick the length can't hold (Quartered at 14 steps) still
  // lands: the pick wins and the length moves to the nearest one that fits.
  // It used to be shown but never saved, so closing the panel dropped it
  // (Austen, 2026-11-14). The toast says what moved and offers the way back.
  function fitLoopPick(pick: LoopPick): boolean {
    const before = configState.config;
    const fields = resolveLoopPick(before, pick, getMaxSteps(accessTier));
    if (!fields) return false;
    const previous = {
      loopType: before.loopType,
      loopEnabled: before.loopEnabled,
      period: before.period,
      inversionInterval: before.inversionInterval,
      inversionMode: before.inversionMode,
      reflectionAxis: before.reflectionAxis,
      length: before.length,
    };
    configState.updateConfig(fields);
    if (fields.length !== previous.length) {
      showToast({
        message: t("generator_length_changed_for_loop", {
          count: fields.length,
        }),
        type: "info",
        duration: 6_000,
        action: {
          label: t("settings_undo"),
          onClick: () => configState.updateConfig(previous),
        },
      });
    }
    return true;
  }

  // Spell mode: derived from word presence (if there's a word, it's spell mode)
  const hasWord = $derived(!!spellModeState.inputWord?.trim());
  const isMobile = $derived(deviceState.isMobile);
  const isSignedOut = $derived(getEffectiveUserId() === null);
  const isPreview = $derived(userPreviewState.isActive);
  const isAnonymousViewer = $derived(
    !authState.isAuthenticated || authState.isAnonymous
  );
  // A guest who makes an account keeps the same uid, so the key also carries
  // the guest flag and an account made from a guest session reloads the lists.
  const favoriteIdentityKey = () =>
    `${getEffectiveUserId() ?? ""}|${isAnonymousViewer ? "guest" : "member"}`;
  let favoriteIdentity = $state<string>(favoriteIdentityKey());

  $effect(() => {
    const initialized = authState.initialized;
    const nextIdentity = favoriteIdentityKey();
    if (!initialized || nextIdentity === favoriteIdentity) return;

    favoriteIdentity = nextIdentity;
    void favoriteState.loadPersonal();
    void favoriteState.loadCommunity();
  });

  function handleApplySource(source: ActiveSetupSource): void {
    const saved =
      source.kind === "setup"
        ? favoriteState.setups.find((setup) => setup.id === source.setupId)
        : favoriteState.communitySetups.find(
            (setup) =>
              setup.userId === source.userId && setup.setupId === source.setupId
          );
    if (!saved) return;

    const snapshot = captureSetupSnapshot(
      saved.config,
      saved.startEndOptions ?? null
    );
    applySetupSnapshot(snapshot);
    if (spellModeState.inputWord?.trim()) {
      spellModeState.setInputWord("");
    }
    favoriteState.setActiveSource(
      source,
      captureSetupSnapshot(configState.config, startEndState.options)
    );
    // Applying a setup shrinks the grown card the same way Escape does.
    if (panelState?.isPresetDrawerOpen) {
      morphGenerateCard("preset", () => panelState.closePresetDrawer());
    }
  }

  async function handleGenerate(options: GenerationOptions | null) {
    if (hasWord) {
      await actionsState.onSpellGenerate();
    } else if (options) {
      await actionsState.onGenerateClicked(options);
    }
  }

  async function generateCurrentRecipe(): Promise<void> {
    if (hasWord) {
      await handleGenerate(null);
      return;
    }
    await handleGenerate(
      uiConfigToGenerationOptions(
        configState.config,
        PropTypeEnum.FAN,
        startEndState.options
      )
    );
  }

  // Reroll one step from the step editor, under the options that made the
  // sequence (step-reroll-bridge says why it goes through a bridge).
  $effect(() =>
    stepRerollBridge.attach({
      canReroll: (sequence) => actionsState.canRerollStep(sequence),
      reroll: (stepNumber) => actionsState.rerollStep(stepNumber),
      get busy() {
        return actionsState.isRerolling;
      },
    })
  );

  $effect(() => {
    generateCurrent = generateCurrentRecipe;
    return () => {
      generateCurrent = null;
    };
  });

  function captureCurrentSetupSnapshot(): SetupSnapshot {
    return captureSetupSnapshot(configState.config, startEndState.options);
  }

  function applySetupSnapshot(setup: SetupSnapshot): void {
    configState.replaceConfig(setup.config);
    startEndState.setGridMode(configState.config.gridMode);
    if (setup.startEndOptions) startEndState.setOptions(setup.startEndOptions);
    else startEndState.resetOptions(configState.config.gridMode);
  }

  $effect(() => {
    captureCurrentSetup = captureCurrentSetupSnapshot;
    applySetup = applySetupSnapshot;
    return () => {
      captureCurrentSetup = null;
      applySetup = null;
    };
  });

  const hasSettingsChanged = $derived.by(() => {
    const last = actionsState.lastGeneratedConfig;
    if (!last) return false;
    const cur = configState.config;
    return (
      cur.loopEnabled !== last.loopEnabled ||
      cur.length !== last.length ||
      cur.level !== last.level ||
      cur.turnIntensity !== last.turnIntensity ||
      cur.gridMode !== last.gridMode ||
      cur.propContinuity !== last.propContinuity ||
      cur.loopType !== last.loopType ||
      cur.period !== last.period ||
      cur.reflectionAxis !== last.reflectionAxis ||
      cur.inversionInterval !== last.inversionInterval ||
      cur.inversionMode !== last.inversionMode ||
      cur.constraintPreset !== last.constraintPreset ||
      cur.handPathMode !== last.handPathMode ||
      cur.motionTypeFilter !== last.motionTypeFilter ||
      cur.handRelationship !== last.handRelationship ||
      cur.propRelationship !== last.propRelationship ||
      cur.matchHandTurns !== last.matchHandTurns
    );
  });

  // On a narrow phone a made sequence drew about 66px a step while the cards
  // kept more than half the screen. Once a sequence exists the cards fold to
  // one row (the recipe and Regenerate) and the tool panel asks the layout for
  // only that row, so the sequence takes the rest. Tapping the row opens the
  // cards until the next Generate folds them again (Austen, 2026-12-05).
  // The width matches GENERATE_COMPACT_MIN_WIDTH in StandardWorkspaceLayout:
  // wider panels lay the cards out in one line and need no fold.
  const FOLD_MAX_WIDTH = 630;
  let panelWidth = $state(0);
  let panelHeight = $state(0);
  let bodyHeight = $state(0);
  let foldedRowHeight = $state(0);
  let settingsReopened = $state(false);
  const hasSequence = $derived(
    (sequenceState.currentSequence?.steps?.length ?? 0) > 0
  );
  const folded = $derived(
    foldable &&
      !!context &&
      !context.layout.shouldUseSideBySideLayout &&
      panelWidth > 0 &&
      panelWidth < FOLD_MAX_WIDTH &&
      hasSequence &&
      !settingsReopened &&
      !generateTourState.isActive &&
      !panelState?.openGenerateCard
  );
  // Each Generate folds the cards again, so the new sequence lands with room.
  $effect(() => {
    if (actionsState.isGenerating) settingsReopened = false;
  });
  // The panel's own chrome plus the row. The row's height comes from its
  // content, not the panel, so shrinking the panel cannot change the ask.
  // Sequence Actions makes its own ask while open; this one stands down.
  const foldAsk = $derived(
    folded &&
      !hidden &&
      !panelState?.isSequenceActionsPanelOpen &&
      foldedRowHeight > 0 &&
      panelHeight > 0 &&
      bodyHeight > 0
      ? panelHeight - bodyHeight + foldedRowHeight
      : 0
  );
  $effect(() => {
    generateFoldFit.set(foldAsk);
  });
  onDestroy(() => generateFoldFit.set(0));
  const foldedSummary = $derived(
    summarizeSetup(
      configState.config,
      hasWord ? spellModeState.inputWord : null
    )
  );

  let hapticService = $state<HapticFeedback | null>(null);

  onMount(() => {
    try {
      const deviceService = getDeviceDetector();
      deviceState.initializeDevice(deviceService);
    } catch (error) {
      // Fallback handled in deviceState
    }
    try {
      hapticService = getHapticFeedback();
    } catch {
      // Optional service
    }

    // Register voice control ref so voice commands can access generator state
    const voiceRef: GeneratorVoiceRef = {
      getConfig: () => configState.config,
      updateConfig: (updates) => configState.updateConfig(updates),
      triggerGeneration: () => {
        if (hasWord) {
          actionsState.onSpellGenerate();
        } else {
          const propType =
            (settingsService.settings.leftPropType as PropType) ||
            PropTypeEnum.STAFF;
          const options = uiConfigToGenerationOptions(
            configState.config,
            propType
          );
          actionsState.onGenerateClicked(options);
        }
      },
      openHelpForControl: (_controlId: GeneratorHelpId) => {
        generateTourState.start();
      },
      getCurrentPropType: () =>
        settingsService.settings.leftPropType || "staff",
    };
    setGeneratorVoiceRef(voiceRef);

    return () => {
      setGeneratorVoiceRef(null);
    };
  });
</script>

<div
  class="generate-panel"
  data-layout={deviceState.layoutMode}
  data-allow-scroll={deviceState.shouldAllowScrolling}
  data-is-desktop={isDesktop}
  style="--min-touch-target: {deviceState.minTouchTarget}px; --element-spacing: {deviceState.elementSpacing}px;"
  role="region"
  aria-label={t("create_ui_generator_settings_panel")}
  bind:clientWidth={panelWidth}
  bind:clientHeight={panelHeight}
>
  <div class="generate-panel-inner">
    <div class="generate-panel-body" bind:clientHeight={bodyHeight}>
      <Crossfade key={folded} fill duration={DURATION.emphasis}>
        {#if folded}
          <GenerateFoldedSettings
            summary={foldedSummary}
            onOpen={() => (settingsReopened = true)}
            bind:height={foldedRowHeight}
          >
            {#snippet regenerate()}
              <GenerateButtonCard
                isGenerating={actionsState.isGenerating}
                {hasSettingsChanged}
                onGenerateClicked={handleGenerate}
                config={configState.config}
                startEndOptions={startEndState.options}
                {startFeasibility}
                regenerate
              />
            {/snippet}
          </GenerateFoldedSettings>
        {:else}
          <div class="generate-cards-layer">
            <CardBasedSettingsContainer
              config={configState.config}
              isFreeformMode={!hasWord}
              updateConfig={configState.updateConfig}
              resetConfig={configState.resetConfig}
              isGenerating={actionsState.isGenerating}
              onGenerateClicked={handleGenerate}
              {startEndState}
              {hasSettingsChanged}
              {startFeasibility}
              wordInputValue={spellModeState.inputWord}
              onWordInput={(v) => spellModeState.setInputWord(v)}
              onWordSubmit={() => handleGenerate(null)}
              {isMobile}
              isDesktopLayout={isDesktop}
              onOpenWordInput={() => spellModeState.openWordInput()}
              {favoriteState}
            >
              {#snippet expandedCard(footprintHeight: number)}
                {#if panelState}
                  <ExpandedCardStage
                    {panelState}
                    isDesktopLayout={isDesktop}
                    {footprintHeight}
                    loop={{
                      rhythm: {
                        rotationInterval:
                          configState.config.period === Period.QUARTERED
                            ? 4
                            : 2,
                        inversionInterval:
                          configState.config.inversionInterval ?? 2,
                        inversionMode:
                          configState.config.inversionMode ?? "expand",
                        reflectionAxis:
                          configState.config.reflectionAxis ??
                          (configState.config.loopType === LOOPType.FLIPPED
                            ? "east-west"
                            : "north-south"),
                      },
                      sequenceLength: configState.config.length,
                      handRelationship: configState.config.handRelationship,
                      closedByExtend:
                        !!spellModeState.inputWord.trim() &&
                        !spellSettingsConstrain(configState.config),
                      onLoopDisable: () => {
                        morphGenerateCard("loop", () =>
                          panelState.closeLOOPPanel()
                        );
                        configState.updateConfig({ loopEnabled: false });
                      },
                      onPickNeedsFit: fitLoopPick,
                      onRhythmChange: (u) =>
                        configState.updateConfig({
                          ...(u.rotationInterval
                            ? {
                                period:
                                  u.rotationInterval === 4
                                    ? Period.QUARTERED
                                    : Period.HALVED,
                              }
                            : {}),
                          ...(u.inversionInterval
                            ? { inversionInterval: u.inversionInterval }
                            : {}),
                          ...(u.inversionMode
                            ? { inversionMode: u.inversionMode }
                            : {}),
                          ...(u.reflectionAxis
                            ? { reflectionAxis: u.reflectionAxis }
                            : {}),
                        }),
                    }}
                    tnd={{
                      handRelationship:
                        configState.config.handRelationship ?? "free",
                      propRelationship:
                        configState.config.propRelationship ?? "free",
                      matchHandTurns:
                        configState.config.matchHandTurns ?? false,
                      level: configState.config.level,
                      blockedHandModes: handModesBlockedByLoop(
                        configState.config.loopEnabled
                          ? configState.config.loopType
                          : null
                      ),
                      startFeasibility,
                      onHandRelationshipChange: (value) =>
                        configState.updateConfig({ handRelationship: value }),
                      onPropRelationshipChange: (value) =>
                        configState.updateConfig({ propRelationship: value }),
                      onMatchHandTurnsChange: (value) =>
                        configState.updateConfig({ matchHandTurns: value }),
                    }}
                    setups={{
                      favoriteState,
                      isSignedOut,
                      isPreview,
                      isAnonymous: isAnonymousViewer,
                      authKnown: authState.initialized,
                      onApply: handleApplySource,
                      onRequestSaveAccount: () =>
                        authDrawerState.show("signup", "save-setup"),
                      onRequestSignIn: () =>
                        authDrawerState.showOnRequest("signin", "saved-setups"),
                    }}
                  />
                {/if}
              {/snippet}
            </CardBasedSettingsContainer>
          </div>
        {/if}
      </Crossfade>
    </div>
  </div>
</div>

<!-- Word input overlay - rendered outside the panel div so it can cover the full viewport on mobile -->
{#if spellModeState.isWordInputOpen}
  <WordInputOverlay
    wordValue={spellModeState.inputWord}
    onWordChange={(v) => spellModeState.setInputWord(v)}
    onClose={() => spellModeState.closeWordInput()}
  />
{/if}

<GeneratePanelTour level={configState.config.level} />

<style>
  .generate-panel {
    container-type: size;
    container-name: generate-panel;
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: visible;
    gap: 0;
    --settings-panel-inline-inset: 0.25rem;
  }

  .generate-panel-inner {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: stretch; /* Default: fill space (stacked layouts) */
    min-height: 0;
    /* Mobile: Minimal vertical padding to maximize space for cards */
    padding-block: 0.25rem;
    /* Smooth transition for padding changes (syncs with var(--duration-dramatic) workspace animation) */
    transition: padding var(--duration-dramatic) var(--ease-standard);
  }

  /* The cards or their folded row. The crossfade's layers fill this box, so
     it holds the room the cards stretched into before. */
  .generate-panel-body {
    flex: 1 1 auto;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .generate-panel-body > :global(.crossfade) {
    flex: 1 1 auto;
    height: auto;
    min-height: 0;
  }

  /* Lays the cards out exactly as .generate-panel-inner did before the
     crossfade came between them. */
  .generate-cards-layer {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: stretch;
    height: 100%;
    min-height: 0;
  }

  @media (min-width: 1024px) {
    .generate-cards-layer {
      justify-content: center;
    }
  }

  /* Desktop: center cards vertically since we constrain their height, remove vertical padding */
  @media (min-width: 1024px) {
    .generate-panel-inner {
      justify-content: center;
      padding-block: 0;
    }
  }

  /* Wide squarish displays (like Z-Fold unfolded): add horizontal padding
     to prevent the generate panel from looking too stretched */
  @container generate-panel (min-width: 700px) {
    .generate-panel-inner {
      --settings-panel-inline-inset: min(8cqi, 64px);
    }
  }

  /* Very wide landscape displays: more aggressive padding */
  @container generate-panel (min-aspect-ratio: 1.5) and (min-width: 800px) {
    .generate-panel-inner {
      --settings-panel-inline-inset: min(10cqi, 96px);
    }
  }

  /* Ensure no scrolling is forced when not appropriate */
  .generate-panel[data-allow-scroll="false"] {
    overflow: hidden;
  }
</style>
