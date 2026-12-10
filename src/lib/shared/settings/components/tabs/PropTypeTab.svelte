<!--
  PropTypeTab.svelte - Settings > Props.

  One workspace panel, like the other settings tabs, with two sections
  opened by header bands:
  - "Your props": the current props drawn large in the performer's colors,
    the color pair (with, for a full account, the action that copies the
    current look onto their published sequences), and the ten presets. The drawing takes whatever height
    the other two leave, so the section fills its column instead of
    towering over the picker.
  - "Select prop": the Cat Dog switch in the band, then the prop grid, one
    grid for both hands or one per hand.

  Below 54rem the sections stack and the tab scrolls as one page. From
  54rem they sit side by side, split by one seam, and each scrolls on its
  own only when its content truly outgrows the screen (the open color
  editor on a short laptop). The layout reads the tab's own width, so it
  holds in any host.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { getDeviceDetector } from "#lib/shared/device/get-device-detector.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import type { AppSettings, PropPreset } from "../../domain/app-settings";
  import {
    defaultPropPresets,
    presetFromSettings,
    presetSettingsPatch,
    presetSlots,
    presetsMatch,
  } from "../../domain/prop-presets";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { localizedPropName } from "./prop-type/localized-prop-name";
  import PropCompositionPreview from "#lib/shared/pictograph/prop/components/PropCompositionPreview.svelte";
  import { resolveViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
  import { getMotionColor } from "#lib/shared/utils/svg-color-utils.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import type {
    PreviousLooks,
    RestampResult,
  } from "#lib/shared/library/services/published-look-restamp.js";
  import HandPropToolbar from "./prop-type/HandPropToolbar.svelte";
  import { applyHandPick } from "./prop-type/hand-pick";
  import SettingsSectionHeader from "../SettingsSectionHeader.svelte";
  import PresetChipBar from "./prop-type/PresetChipBar.svelte";
  import PrimaryPropColorSettings from "./prop-type/PrimaryPropColorSettings.svelte";
  import BentoPropGrid from "./prop-type/BentoPropGrid.svelte";
  import { previewPair } from "./prop-type/prop-preview-pair";
  import type {
    ChiralityHand,
    PropChiralityHandState,
    PropChiralitySeam,
  } from "./prop-type/prop-chirality-seam";

  const UNDO_TOAST_MS = 6_000;

  let { settings, onUpdate } = $props<{
    settings: AppSettings;
    onUpdate?: (event: { key: string; value: unknown }) => void;
  }>();

  const uid = $props.id();

  let hapticService: HapticFeedback | undefined;
  let hasKeyboard = $state(false);

  // Local mirrors of the settings this tab edits. Every change is written
  // here first and published through onUpdate, so the page answers on the
  // same frame instead of waiting for the settings round trip.
  let selectedLeftPropType = $state(PropType.STAFF);
  let selectedRightPropType = $state(PropType.STAFF);
  let catDogMode = $state(false);
  let leftBuugengFlipped = $state(false);
  let rightBuugengFlipped = $state(false);
  let propPresets = $state<(PropPreset | null)[]>(presetSlots(undefined));
  let selectedPresetIndex = $state(-1);

  // Which hand the one grid sets: both, or one. The picker opens on Both and
  // the choice is never saved; the stored flag only follows whether the two
  // hands differ.
  let hand = $state<"both" | "left" | "right">("both");

  onMount(() => {
    hapticService = getHapticFeedback();
    const deviceDetector = getDeviceDetector();
    const readKeyboard = () => {
      hasKeyboard = deviceDetector?.getCapabilities().hasKeyboard ?? false;
    };
    readKeyboard();
    return deviceDetector?.onCapabilitiesChanged(readKeyboard);
  });

  $effect(() => {
    selectedLeftPropType =
      settings.leftPropType || settings.propType || PropType.STAFF;
    selectedRightPropType =
      settings.rightPropType || settings.propType || PropType.STAFF;
    catDogMode = settings.catDogMode ?? false;
    leftBuugengFlipped = settings.leftBuugengFlipped ?? false;
    rightBuugengFlipped = settings.rightBuugengFlipped ?? false;
    propPresets = presetSlots(settings.propPresets);
    selectedPresetIndex = settings.selectedPresetIndex ?? -1;
  });

  const current = $derived(
    presetFromSettings({
      leftPropType: selectedLeftPropType,
      rightPropType: selectedRightPropType,
      catDogMode,
      leftBuugengFlipped,
      rightBuugengFlipped,
    })
  );
  const pair = $derived(previewPair(current));
  const leftName = $derived(localizedPropName(pair.left));
  const rightName = $derived(localizedPropName(pair.right));
  const splitHands = $derived(pair.left !== pair.right);
  const darkMode = $derived(settings.darkMode ?? true);
  const palette = $derived(
    resolveViewerCustomColorPair(settings.primaryPropColors, {
      left: getMotionColor(HandSide.LEFT, darkMode ? "dark" : "light"),
      right: getMotionColor(HandSide.RIGHT, darkMode ? "dark" : "light"),
    })
  );

  function publish(patch: Partial<AppSettings>) {
    for (const [key, value] of Object.entries(patch)) {
      onUpdate?.({ key, value });
    }
  }

  // ── Presets ────────────────────────────────────────────────────────────

  function applyPreset(index: number) {
    const preset = propPresets[index];
    if (!preset) return;
    hapticService?.trigger("selection");
    const patch = presetSettingsPatch(preset, index);
    selectedPresetIndex = index;
    selectedLeftPropType = preset.leftPropType;
    selectedRightPropType = preset.rightPropType;
    catDogMode = preset.catDogMode;
    leftBuugengFlipped = preset.leftBuugengFlipped ?? false;
    rightBuugengFlipped = preset.rightBuugengFlipped ?? false;
    publish(patch);
  }

  function writePresets(next: (PropPreset | null)[], nextSelected: number) {
    propPresets = next;
    selectedPresetIndex = nextSelected;
    // Nulls stay in the array so every preset keeps its slot and its key.
    publish({ propPresets: next, selectedPresetIndex: nextSelected });
  }

  /** Every preset write can be taken back from the toast it raises. */
  function changePresets(
    next: (PropPreset | null)[],
    nextSelected: number,
    message: string
  ) {
    hapticService?.trigger("selection");
    const previous = [...propPresets];
    const previousSelected = selectedPresetIndex;
    writePresets(next, nextSelected);
    showToast({
      message,
      type: "info",
      duration: UNDO_TOAST_MS,
      action: {
        label: t("settings_preset_undo"),
        onClick: () => writePresets(previous, previousSelected),
      },
    });
  }

  function savePreset(index: number) {
    const next = [...propPresets];
    const replaced = next[index] !== null;
    next[index] = { ...current };
    changePresets(
      next,
      index,
      t(replaced ? "settings_preset_updated" : "settings_preset_saved", {
        n: index + 1,
      })
    );
  }

  function clearPreset(index: number) {
    const next = [...propPresets];
    next[index] = null;
    changePresets(
      next,
      selectedPresetIndex === index ? -1 : selectedPresetIndex,
      t("settings_preset_cleared", { n: index + 1 })
    );
  }

  /** Restores the ten starting presets. The props in use stay as they are. */
  function resetPresets() {
    const defaults = defaultPropPresets();
    changePresets(
      defaults,
      defaults.findIndex((preset) => presetsMatch(preset, current)),
      t("settings_presets_reset")
    );
  }

  // ── Published look ─────────────────────────────────────────────────────
  // Published sequences keep the look they were saved with; viewers never
  // see their own settings on someone's card. This copies the current look
  // onto all of the creator's public sequences, with the same undo toast as
  // a preset write.

  let applyingLook = $state(false);

  // Loaded on press: the library repository and Firestore stay out of the
  // Settings chunk for everyone who never uses this.
  const loadRestamp = () =>
    import("#lib/shared/library/services/published-look-restamp.js");

  async function applyLookToPublished() {
    if (applyingLook) return;
    hapticService?.trigger("selection");
    applyingLook = true;
    try {
      const { restampPublishedLook } = await loadRestamp();
      announceRestamp(await restampPublishedLook());
    } catch (error) {
      console.error("[PropTypeTab] restampPublishedLook failed:", error);
      showToast(t("settings_props_apply_look_error"), "error");
    } finally {
      applyingLook = false;
    }
  }

  function announceRestamp({ updated, failed, previous }: RestampResult) {
    if (updated === 0 && failed === 0) {
      showToast(t("settings_props_apply_look_none"), "info");
      return;
    }
    showToast({
      message:
        failed > 0
          ? t("settings_props_apply_look_partial", { count: updated, failed })
          : t(
              updated === 1
                ? "settings_props_apply_look_done_one"
                : "settings_props_apply_look_done_other",
              { count: updated }
            ),
      type: failed > 0 ? "warning" : "info",
      duration: UNDO_TOAST_MS,
      action: {
        label: t("settings_preset_undo"),
        onClick: () => void undoRestamp(previous),
      },
    });
  }

  async function undoRestamp(previous: PreviousLooks) {
    applyingLook = true;
    try {
      const { restorePublishedLook } = await loadRestamp();
      const { restored, failed } = await restorePublishedLook(previous);
      if (failed > 0) {
        showToast(
          t("settings_props_apply_look_undo_partial", {
            count: restored,
            failed,
          }),
          "warning"
        );
      }
    } catch (error) {
      console.error("[PropTypeTab] restorePublishedLook failed:", error);
      showToast(t("settings_props_apply_look_error"), "error");
    } finally {
      applyingLook = false;
    }
  }

  // ── Prop choice ────────────────────────────────────────────────────────
  // None of these touch the presets. A preset changes only when the
  // performer saves to it; the shelf offers "Update preset N" when the props
  // drift from the one last applied.

  // The one grid. Under Both a pick gives both hands that prop; under Left or
  // Right it changes that hand only.
  function handleInlineSelect(propType: PropType) {
    hapticService?.trigger("selection");
    if (hand === "both") {
      selectedLeftPropType = propType;
      selectedRightPropType = propType;
      catDogMode = false;
      // One write for both hands: two single-hand writes would read as a
      // mixed pair in between.
      onUpdate?.({ key: "propType", value: propType });
      onUpdate?.({ key: "catDogMode", value: false });
      return;
    }
    const next = applyHandPick(
      { left: selectedLeftPropType, right: selectedRightPropType },
      hand,
      propType
    );
    selectedLeftPropType = next.left;
    selectedRightPropType = next.right;
    catDogMode = next.catDogMode;
    onUpdate?.({
      key: hand === "left" ? "leftPropType" : "rightPropType",
      value: propType,
    });
    onUpdate?.({ key: "catDogMode", value: catDogMode });
  }

  // Buugeng chirality. Written through the tab's own local mirrors rather than
  // the global seam, because this tab keeps $state copies of every setting and
  // publishes them through onUpdate — a direct settings write would leave the
  // mirrors (and the preset row that reads them) stale.
  // Each hand keeps its own handedness even when both hands share a prop
  // type. Two buugeng of the same chirality stay apart; two of opposite
  // chirality nest into one shape, so mirroring left onto right would erase the
  // distinction the setting exists to make.
  function setChirality(hand: ChiralityHand, flipped: boolean) {
    hapticService?.trigger("selection");

    if (hand === "left") {
      leftBuugengFlipped = flipped;
      onUpdate?.({ key: "leftBuugengFlipped", value: leftBuugengFlipped });
    } else {
      rightBuugengFlipped = flipped;
      onUpdate?.({ key: "rightBuugengFlipped", value: rightBuugengFlipped });
    }
  }

  function chiralityHand(hand: ChiralityHand): PropChiralityHandState {
    return {
      hand,
      get flipped() {
        return hand === "left" ? leftBuugengFlipped : rightBuugengFlipped;
      },
    };
  }

  function chiralitySeam(...hands: ChiralityHand[]): PropChiralitySeam {
    return { hands: hands.map(chiralityHand), onChange: setChirality };
  }

  const bothHands = chiralitySeam("left", "right");
  const leftHand = chiralitySeam("left");
  const rightHand = chiralitySeam("right");
  const pickerChirality = $derived(
    hand === "both" ? bothHands : hand === "left" ? leftHand : rightHand
  );

  // Side by side (the props-tab query in the styles), the picker card has a
  // definite height, so its grids size their tiles to fill it. Stacked, the
  // tab scrolls and a grid measuring its host would grow what it measures.
  const SIDE_BY_SIDE_REM = 54;
  let tabWidth = $state(0);
  let remPx = $state(16);
  onMount(() => {
    remPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
  });
  const pickerBounded = $derived(tabWidth >= SIDE_BY_SIDE_REM * remPx);

  // Under the side-by-side width (phones, the Fold, an upright tablet) the
  // stacked page scrolled about 1,650px at 360 wide. There it is one fixed
  // frame instead: the props in hand at the top, the picker filling the rest,
  // and colors and presets each behind a box that opens its own screen
  // (settings drill down, they never scroll). Austen, 2026-12-05: "make a
  // mobile-friendly version of that". Nothing draws until the tab is
  // measured, so a phone never flashes the stacked page first.
  const compact = $derived(tabWidth > 0 && !pickerBounded);
  let open = $state<"colors" | "presets" | null>(null);
  const back = () => (open = null);
  $effect(() => {
    if (!compact) open = null;
  });
  const matchingPreset = $derived.by(() => {
    const chosen = propPresets[selectedPresetIndex];
    if (chosen && presetsMatch(chosen, current)) return selectedPresetIndex;
    return propPresets.findIndex(
      (preset) => preset !== null && presetsMatch(preset, current)
    );
  });
</script>

{#snippet backButton()}
  <button
    type="button"
    class="icon-button"
    onclick={back}
    aria-label={t("common_back")}
  >
    <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
  </button>
{/snippet}

{#snippet stageFigure()}
        <figure class="stage">
          <div class="stage-art" aria-hidden="true">
            <PropCompositionPreview
              propType={pair.left}
              rightPropType={pair.right}
              size={256}
              pairedGlyph
              darkBackground={darkMode}
              colors={settings.primaryPropColors}
              leftFlipped={pair.leftFlipped}
              rightFlipped={pair.rightFlipped}
            />
          </div>
          <figcaption class="stage-caption">
            <Crossfade key={splitHands ? `${leftName}|${rightName}` : leftName}>
              {#if splitHands}
                <span class="hand-names">
                  <span class="hand-name">
                    <span class="hand-dot" style:background={palette.left}
                    ></span>
                    <span class="visually-hidden"
                      >{t("settings_props_left_hand")}:</span
                    >
                    {leftName}
                  </span>
                  <span class="hand-name">
                    <span class="hand-dot" style:background={palette.right}
                    ></span>
                    <span class="visually-hidden"
                      >{t("settings_props_right_hand")}:</span
                    >
                    {rightName}
                  </span>
                </span>
              {:else}
                <span class="setup-name">{leftName}</span>
              {/if}
            </Crossfade>
          </figcaption>
        </figure>
{/snippet}

{#snippet colorControls()}
        <PrimaryPropColorSettings
          colors={settings.primaryPropColors}
          {darkMode}
          onchange={(value) => onUpdate?.({ key: "primaryPropColors", value })}
        />

        {#if authState.isFullAccount}
          <div class="published-look" transition:growFade>
            <PanelButton
              fullWidth
              disabled={applyingLook}
              ariaBusy={applyingLook}
              onclick={applyLookToPublished}
            >
              <!-- The full label stays in the cell as a ghost, so the shorter
                   busy label never narrows or shortens the button. -->
              <span class="published-look-label">
                <span class="published-look-ghost" aria-hidden="true"
                  >{t("settings_props_apply_look")}</span
                >
                <Crossfade key={applyingLook}>
                  {applyingLook
                    ? t("settings_props_apply_look_busy")
                    : t("settings_props_apply_look")}
                </Crossfade>
              </span>
            </PanelButton>
            <p class="published-look-hint">
              {t("settings_props_apply_look_hint")}
            </p>
          </div>
        {/if}
{/snippet}

{#snippet presetBar()}
        <PresetChipBar
          slots={propPresets}
          {current}
          selectedIndex={selectedPresetIndex}
          colors={settings.primaryPropColors}
          {darkMode}
          fanAppearance={settings.fanAppearance}
          triangleGrip={settings.triangleGrip}
          buugengStyle={settings.buugengStyle}
          triadBuild={settings.triadBuild}
          showShortcuts={hasKeyboard}
          onApply={applyPreset}
          onSave={savePreset}
          onClear={clearPreset}
          onResetAll={resetPresets}
        />
{/snippet}

{#snippet handSwitch(line: "regular" | undefined)}
      <div class="hand-switch">
        <HandPropToolbar
          {line}
          handProps={{
            hand,
            leftPropType: selectedLeftPropType,
            rightPropType: selectedRightPropType,
            onHandChange: (next) => (hand = next),
          }}
        />
      </div>
{/snippet}

{#snippet propGrid(fill: boolean)}
      <div class="hand-grids">
        <div class="hand-grid">
          <!-- On a phone the catalogue packs every prop into the space left,
               names kept whole, as the phone's Change Prop sheet does, so it
               never scrolls (Austen, 2026-12-07: "it still requires
               scrolling"). -->
          <BentoPropGrid
            variant="inline"
            flat={compact}
            wholeNames={compact}
            selectedPropType={hand === "right"
              ? selectedRightPropType
              : selectedLeftPropType}
            previewHand={hand === "both" ? undefined : hand}
            alsoSelectedPropType={hand === "both" &&
            selectedLeftPropType !== selectedRightPropType
              ? selectedRightPropType
              : null}
            color={hand === "right" ? "red" : "blue"}
            showColors={false}
            title={t("settings_props_select_prop")}
            onSelect={handleInlineSelect}
            chirality={pickerChirality}
            {fill}
          />
        </div>
      </div>
{/snippet}

<div class="prop-type-tab" class:compact bind:clientWidth={tabWidth}>
  {#if compact}
    <div class="props-workspace compact-frame">
      <Crossfade key={open ?? "main"} duration={DURATION.normal}>
        {#if open === "colors"}
          <section class="drill-screen" aria-labelledby="{uid}-colors">
            <SettingsSectionHeader
              title={t("settings_colors")}
              headingId="{uid}-colors"
            >
              {#snippet leading()}{@render backButton()}{/snippet}
            </SettingsSectionHeader>
            <div class="setup-body drill-body">
              {@render stageFigure()}
              {@render colorControls()}
            </div>
          </section>
        {:else if open === "presets"}
          <section class="drill-screen" aria-labelledby="{uid}-presets">
            <SettingsSectionHeader
              title={t("settings_presets")}
              headingId="{uid}-presets"
            >
              {#snippet leading()}{@render backButton()}{/snippet}
            </SettingsSectionHeader>
            <div class="setup-body drill-body">
              {@render presetBar()}
            </div>
          </section>
        {:else}
          <div class="compact-main">
            <section class="summary" aria-labelledby="{uid}-setup">
              <h2 class="visually-hidden" id="{uid}-setup">
                {t("settings_props_your_props")}
              </h2>
              <!-- No drawing here: the picked tile below already shows the
                   props in hand, and the Colors screen draws them large.
                   The two boxes share one short row, so the catalogue gets
                   the height. -->
              <div class="drill-rows">
                <div class="drill-row">
                  <span class="drill-label" id="{uid}-colors-label"
                    >{t("settings_colors")}</span
                  >
                  <span class="drill-swatches" aria-hidden="true">
                    <span class="hand-dot" style:background={palette.left}
                    ></span>
                    <span class="hand-dot" style:background={palette.right}
                    ></span>
                  </span>
                  <i
                    class="fa-solid fa-chevron-right drill-chevron"
                    aria-hidden="true"
                  ></i>
                  <button
                    type="button"
                    class="drill-hit"
                    aria-labelledby="{uid}-colors-label"
                    onclick={() => (open = "colors")}
                  ></button>
                </div>
                <div class="drill-row">
                  <span class="drill-label" id="{uid}-presets-label"
                    >{t("settings_presets")}</span
                  >
                  <span class="drill-summary" id="{uid}-presets-summary">
                    {matchingPreset >= 0 ? matchingPreset + 1 : ""}
                  </span>
                  <i
                    class="fa-solid fa-chevron-right drill-chevron"
                    aria-hidden="true"
                  ></i>
                  <button
                    type="button"
                    class="drill-hit"
                    aria-labelledby="{uid}-presets-label {uid}-presets-summary"
                    onclick={() => (open = "presets")}
                  ></button>
                </div>
              </div>
            </section>
            <section class="picker-section" aria-labelledby="{uid}-picker">
              <h2 class="visually-hidden" id="{uid}-picker">
                {t("settings_props_select_prop")}
              </h2>
              {@render handSwitch("regular")}
              {@render propGrid(true)}
            </section>
          </div>
        {/if}
      </Crossfade>
    </div>
  {:else if tabWidth > 0}
  <div class="props-workspace">
    <section
      class="workspace-section setup-section"
      aria-labelledby="{uid}-setup"
    >
      <SettingsSectionHeader
        icon="fas fa-tags"
        title={t("settings_props_your_props")}
        headingId="{uid}-setup"
      />

      <div class="setup-body">
        {@render stageFigure()}
        {@render colorControls()}
        {@render presetBar()}
      </div>
    </section>

    <section
      class="workspace-section picker-section"
      aria-labelledby="{uid}-picker"
    >
      <SettingsSectionHeader
        icon="fas fa-shapes"
        title={t("settings_props_select_prop")}
        headingId="{uid}-picker"
      >
        {#snippet details()}
          <Crossfade key={catDogMode}>
            {catDogMode
              ? t("settings_different_props")
              : t("settings_same_props")}
          </Crossfade>
        {/snippet}
      </SettingsSectionHeader>

      {@render handSwitch(undefined)}
      {@render propGrid(pickerBounded)}
    </section>
  </div>
  {/if}
</div>

<style>
  /* The tab is the page's scroller while the sections stack. Side by side,
     the panel below fits it exactly and each section owns its own overflow. */
  .prop-type-tab {
    display: flex;
    flex-direction: column;
    flex: 1;
    width: 100%;
    max-width: var(--shell-w, 100%);
    min-height: 0;
    margin: 0 auto;
    overflow-y: auto;
    box-sizing: border-box;
    container: props-tab / inline-size;
  }

  /* Matches the Preferences and Account panels: one bordered surface,
     sections opened by header bands and split by hairlines. */
  .props-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 0 0 auto;
    min-width: 0;
    margin: clamp(0.75em, 1.4cqi, 1.75em) clamp(0.75em, 2cqi, 3em);
    overflow: hidden;
    border: 1px solid var(--theme-stroke-strong, var(--theme-stroke));
    border-radius: 1.25em;
    background: color-mix(
      in srgb,
      var(--theme-panel-bg, rgba(0, 0, 0, 0.88)) 14%,
      #070b10 86%
    );
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.35));
    isolation: isolate;
    --settings-row-inline: 1.15em;
  }

  :global(html[data-theme-luminance="bright"]) .props-workspace {
    background: color-mix(
      in srgb,
      var(--theme-panel-bg, rgba(255, 255, 255, 0.88)) 14%,
      #f6f7f9 86%
    );
  }

  .workspace-section {
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: color-mix(in srgb, var(--theme-text) 2%, transparent);
  }

  .workspace-section + .workspace-section {
    border-top: 1px solid var(--theme-stroke);
  }

  /* ── Your props ── */

  .setup-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    padding: 1rem var(--settings-row-inline);
  }

  .stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    margin: 0;
  }

  /* The drawing is square and as large as the stage allows, capped so a
     tall column does not blow a two-prop glyph up past what reads well. */
  .stage-art {
    display: grid;
    place-items: center;
    width: 100%;
    height: 9rem;
    min-height: 0;
    container-type: size;
  }

  .stage-art :global(.prop-composition-preview) {
    width: min(100cqi, 100cqb, 26rem);
    height: min(100cqi, 100cqb, 26rem);
  }

  /* A landscape phone keeps the controls within the first screen. */
  @media (max-height: 30rem) {
    .stage-art {
      height: 6rem;
    }
  }

  .stage-caption {
    display: flex;
    justify-content: center;
    min-height: 1.5rem;
    color: var(--theme-text);
    font-size: var(--font-size-base, 1rem);
    font-weight: 600;
  }

  .hand-names {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.25rem 1rem;
  }

  .hand-name,
  .hand-dot {
    flex: 0 0 auto;
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 50%;
  }

  /* ── Published look ── */

  .published-look {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }

  .published-look-label {
    display: grid;
    justify-items: center;
    text-align: center;
  }

  .published-look-label > :global(*) {
    grid-area: 1 / 1;
  }

  .published-look-ghost {
    visibility: hidden;
  }

  .published-look-hint {
    margin: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    line-height: 1.4;
  }

  /* ── Select prop ── */

  .picker-section {
    container: props-picker / inline-size;
  }

  .hand-switch {
    padding: 0.75rem var(--settings-row-inline) 0;
  }

  .hand-grids {
    display: flex;
    min-height: 0;
  }

  .hand-grid {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  /* ── Phones, the Fold, an upright tablet: one fixed frame ── */

  .prop-type-tab.compact {
    overflow: hidden;
  }

  .compact-frame {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
  }

  .compact-frame > :global(.crossfade) {
    position: absolute;
    inset: 0;
  }

  .compact-frame > :global(.crossfade > .layer) {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .compact-main,
  .drill-screen {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
  }

  /* Colors and Presets side by side in one short row above the picker. */
  .summary {
    padding: 0.625rem var(--settings-row-inline);
    border-bottom: 1px solid var(--theme-stroke);
  }

  .drill-rows {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    min-width: 0;
  }

  /* A box like the Display screen's: the whole face is its one button. */
  .drill-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    min-height: 2.75rem;
    padding: 0 0.625rem;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 0.875rem;
    color: var(--theme-text, #fff);
  }

  .drill-row:hover {
    border-color: var(--theme-accent, #8b7cff);
    background: var(--theme-surface-hover, rgba(255, 255, 255, 0.1));
  }

  .drill-row:has(.drill-hit:focus-visible) {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  /* A long word (German "Voreinstellungen") breaks at a hyphen onto a
     second line inside the box rather than being cut. */
  .drill-label {
    flex: 1 1 auto;
    min-width: 0;
    font-weight: 600;
    line-height: 1.15;
    hyphens: auto;
    overflow-wrap: break-word;
  }

  /* The pair overlaps like two props held together, so a half-width box
     keeps its label whole. */
  .drill-swatches {
    display: flex;
  }

  .drill-swatches .hand-dot + .hand-dot {
    margin-inline-start: -0.3rem;
  }

  .drill-swatches .hand-dot {
    width: 1rem;
    height: 1rem;
    border: 1px solid var(--theme-stroke);
  }

  .drill-summary {
    color: var(--theme-text-dim);
    font-variant-numeric: tabular-nums;
  }

  .drill-chevron {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact);
  }

  .drill-hit {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 0;
    border: none;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .drill-hit:focus-visible {
    outline: none;
  }

  /* The picker takes every pixel the summary leaves; only the catalogue of
     props, a gallery, may scroll inside it. */
  .compact-main .picker-section {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
  }

  .compact-main .hand-switch {
    padding-top: 0.625rem;
  }

  .compact-main .hand-grids {
    flex: 1 1 0;
  }

  .drill-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto; /* scrolls: the colour editor and presets, only when one outgrows a short phone held sideways, so nothing goes out of reach */
  }

  /* The colors screen draws the props above the controls, as large as the
     spare height allows, and gives that height back when a color editor
     opens. */
  .drill-body .stage {
    flex: 1 1 auto;
  }

  .drill-body .stage-art {
    flex: 1 1 6rem;
    height: auto;
    min-height: 6rem;
    max-height: 16rem;
  }

  .icon-button {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    border: 1px solid var(--theme-stroke);
    border-radius: 50%;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  .icon-button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @container props-tab (max-width: 32rem) {
    .props-workspace {
      --settings-row-inline: 0.9rem;
    }
  }

  /* ── Side by side ── */

  @container props-tab (min-width: 54rem) {
    .props-workspace {
      flex: 1 1 0;
      min-height: 0;
      grid-template-columns: clamp(22rem, 34cqi, 28rem) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }

    .workspace-section {
      min-height: 0;
    }

    .workspace-section + .workspace-section {
      border-top: 0;
      border-left: 1px solid var(--theme-stroke);
    }

    /* The gutter is always reserved, so a scrollbar appearing never narrows
       the color editor below its two-column width and keeps itself there.
       The inline padding plus a gutter on each side reads as 1.25rem. */
    .setup-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      scrollbar-gutter: stable both-edges;
      padding: 1.25rem 0.75rem;
      gap: 1.25rem;
    }

    /* The stage absorbs the section's spare height and gives it back when
       the color editor opens, down to the art's floor; past that the
       section scrolls. Art and name stay together, centred in whatever is
       spare. */
    .stage {
      flex: 1 1 auto;
    }

    .stage-art {
      flex: 1 1 9rem;
      height: auto;
      min-height: 7rem;
      max-height: 26rem;
    }

    .hand-grids {
      flex: 1 1 0;
    }
  }

  /* Wide enough for the color editor's two-column layout (42rem inside the
     section's padding and gutters) while the picker keeps eight columns. */
  @container props-tab (min-width: 97.5rem) {
    .props-workspace {
      grid-template-columns: 46rem minmax(0, 1fr);
    }
  }

  @media (prefers-contrast: high) {
    .props-workspace {
      border-width: 2px;
    }
  }
</style>
