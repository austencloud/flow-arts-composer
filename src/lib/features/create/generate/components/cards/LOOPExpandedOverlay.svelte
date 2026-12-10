<!--
LOOPExpandedOverlay.svelte - Expanded LOOP selection that covers the card grid
Animates forward in z-axis and expands to fill the container space
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { popIn } from "#lib/shared/transitions/motion.js";
  import { onMount, tick, untrack } from "svelte";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import { motionDuration } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import {
    buildLoopSpec,
    generateLOOPType,
    effectiveInversionInterval,
  } from "#lib/shared/create/services/loop-type-utils.js";
  import { gateRhythm } from "#lib/shared/create/services/loop-rhythm-gating.js";
  import { LOOPComponent } from "#lib/features/create/generate/shared/domain/constants/loop-components.js";
  import {
    LOOPType,
    Period,
  } from "../../circular/domain/models/circular-models";
  import {
    generateLoopName,
    loopNameFromWire,
    loopTypeWords,
  } from "#lib/shared/create/services/loop-name.js";
  import LOOPComponentGrid from "../modals/LOOPComponentGrid.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import LoopOverlayHeader from "./LoopOverlayHeader.svelte";
  import LoopRhythmConfigurator from "./LoopRhythmConfigurator.svelte";
  import LoopSelectionSummary from "./LoopSelectionSummary.svelte";
  import {
    loopComponentLabel,
    loopComponentDescription,
  } from "../loop-component-presentation";
  import { describeCreateTnDSelection } from "./tnd-presentation";
  import {
    buildLoopOverlayModel,
    normalizeReflectionSelection,
    type LoopRhythmValue,
  } from "./loop-expanded-overlay-model";
  import type { TnDSelection } from "#lib/shared/create/domain/hand-relationship.js";

  let {
    currentType,
    selectedComponents,
    onChange,
    onClose,
    entrance = "scale",
    titleId,
    onLoopDisable,
    rhythm,
    sequenceLength,
    onRhythmChange,
    handRelationship,
    closedByExtend = false,
    onPickNeedsFit,
  } = $props<{
    currentType: LOOPType;
    selectedComponents: Set<LOOPComponent>;
    onChange: (loopType: LOOPType) => void;
    onClose: () => void;
    /** "none" when a host transition (the card morph) is already carrying the
     *  panel in; the root then skips its own scale entrance. "none" also
     *  skips the outro; the decision made at open time applies to the close. */
    entrance?: "scale" | "none";
    /** Forwarded to LoopOverlayHeader as the heading's id, so a host stage's
     *  aria-labelledby points at the title this overlay actually renders. */
    titleId?: string;
    onLoopDisable?: () => void;
    layout?: "grid" | "list" | "responsive";
    /** Current rhythm + context for the Rhythm tier. All optional — absent = tier hidden (legacy callers unaffected). */
    rhythm?: LoopRhythmValue;
    sequenceLength?: number;
    onRhythmChange?: (updates: Partial<LoopRhythmValue>) => void;
    /** The hand mode from the TnD card; reflection modes narrow the LOOP
        choices here. Absent reads as Free (legacy callers unaffected). */
    handRelationship?: TnDSelection;
    /** A typed word that nothing constrains is closed by Extend's LOOP. */
    closedByExtend?: boolean;
    /** A Single pick the current length can't hold (Quartered at 14 steps).
        The host writes it anyway, bending the rest of the recipe or the
        length, and returns false when nothing fits. Absent: the pick is only
        shown with the reason, and closing the panel drops it. */
    onPickNeedsFit?: (pick: {
      loopType: LOOPType;
      rhythm?: Partial<LoopRhythmValue>;
    }) => boolean;
  }>();

  let hapticService: HapticFeedback | null = null;
  let overlayElement: HTMLDivElement;
  let drawerHeightAnimation: Animation | null = null;
  let pendingCloseTimer: ReturnType<typeof setTimeout> | null = null;
  // A reopened multi-component combo lands on the Combo screen it was applied
  // from, not back on Single (the overlay remounts per open — props are nulled
  // on close — so mount-time init is the reopen path).
  let isMultiSelectMode = $state(selectedComponents.size > 1);
  // Both local copies start from the props, and the effects below write only
  // when a prop really differs. The panel mounts inside the tap that opens
  // it, and a fresh copy written there ran every settings switch again in
  // that same tap, each one measuring the whole page twice.
  let localSelectedComponents = $state(
    normalizeReflectionSelection(new Set<LOOPComponent>(selectedComponents))
  );
  // One list for the life of the panel. The switch animates its options as a
  // keyed list, and a fresh array on every render made it measure both
  // options, a full-page layout each time, inside the tap that opens the card.
  const modeOptions = $derived([
    { value: "single", label: t("create_deep_single") },
    { value: "combo", label: t("create_deep_combo") },
  ]);

  // Sync local state with prop changes
  $effect(() => {
    const next = normalizeReflectionSelection(
      new Set<LOOPComponent>(selectedComponents)
    );
    const current = untrack(() => localSelectedComponents);
    if (
      next.size !== current.size ||
      [...next].some((component) => !current.has(component))
    ) {
      localSelectedComponents = next;
    }
    if (selectedComponents.size > 1) {
      isMultiSelectMode = true;
    }
  });

  // Combo edits stay local until Apply. Single LOOP settings write through as
  // soon as they form a valid configuration, while this local copy keeps an
  // invalid choice visible long enough to explain what needs changing.
  let localRhythm = $state<LoopRhythmValue>(
    rhythm
      ? { ...rhythm }
      : {
          rotationInterval: 2,
          inversionInterval: 2,
          inversionMode: "expand",
          reflectionAxis:
            currentType === LOOPType.FLIPPED ? "east-west" : "north-south",
        }
  );

  $effect(() => {
    if (!rhythm) return;
    const next: LoopRhythmValue = { ...rhythm };
    const current = untrack(() => localRhythm);
    if (
      next.rotationInterval !== current.rotationInterval ||
      next.inversionInterval !== current.inversionInterval ||
      next.inversionMode !== current.inversionMode ||
      next.reflectionAxis !== current.reflectionAxis
    ) {
      localRhythm = next;
    }
  });

  onMount(() => {
    hapticService = getHapticFeedback();
    return () => {
      drawerHeightAnimation?.cancel();
      if (pendingCloseTimer !== null) clearTimeout(pendingCloseTimer);
    };
  });

  // The pure model owns compatibility, validation, and display decisions. The
  // component keeps the interaction lifecycle that crosses DOM boundaries.
  const overlayModel = $derived.by(() =>
    buildLoopOverlayModel({
      selectedComponents: localSelectedComponents,
      isMultiSelectMode,
      rhythm: localRhythm,
      rhythmControlsAvailable: !!rhythm && !!onRhythmChange,
      detailComponent: null,
      sequenceLength,
      handRelationship,
    })
  );
  // Named from the spec that will run: the one drawn in the timeline, or
  // Extend's when a typed word is closed by it.
  const selectionName = $derived.by(() => {
    const type = generateLOOPType(localSelectedComponents);
    if (closedByExtend && type) {
      return generateLoopName(
        type,
        localRhythm.rotationInterval === 4 ? Period.QUARTERED : Period.HALVED,
        undefined,
        true
      );
    }
    return overlayModel.specWire
      ? loopNameFromWire(overlayModel.specWire)
      : loopTypeWords(type);
  });
  const explanationText = $derived.by(() => {
    const components = Array.from(localSelectedComponents);
    if (components.length === 0)
      return t("create_deep_loop_select_explanation");
    if (components.length === 1)
      return loopComponentDescription(components[0]!);
    // The Apply button says the name, so it is not said twice.
    return overlayModel.isImplemented ? "" : selectionName;
  });
  const isImplemented = $derived(overlayModel.isImplemented);
  const disabledComponents = $derived(overlayModel.disabledComponents);
  const disabledReasons = $derived.by(() => {
    const reasons = { ...overlayModel.disabledReasons };
    for (const component of Object.keys(reasons) as LOOPComponent[]) {
      reasons[component] = t("create_deep_loop_incompatible_hands", {
        hands: describeCreateTnDSelection(handRelationship ?? "free"),
      });
    }
    return reasons;
  });
  const reflectionAxisOptions = $derived(overlayModel.reflectionAxisOptions);
  const quarteredAvailable = $derived(overlayModel.quarteredAvailable);
  const quarterInversionAvailable = $derived(
    overlayModel.quarterInversionAvailable
  );
  const selectionCount = $derived(overlayModel.selectionCount);
  const configurableComponents = $derived(overlayModel.configurableComponents);
  const specWire = $derived(overlayModel.specWire);
  const rhythmGate = $derived(overlayModel.rhythmGate);
  const wordMathText = $derived.by(() => {
    if (!rhythmGate) return null;
    if (!rhythmGate.ok) {
      if (rhythmGate.reason.startsWith("No LOOP type"))
        return t("create_deep_loop_no_match");
      if (rhythmGate.reason.startsWith("Too short"))
        return t("create_deep_loop_too_short");
      const match = rhythmGate.reason.match(
        /^(\d+) beats can't split into (\d+) equal parts$/
      );
      return match?.[1] && match[2]
        ? t("create_deep_loop_cannot_split", {
            beats: match[1],
            parts: match[2],
          })
        : rhythmGate.reason;
    }
    return t("create_deep_loop_word_math", {
      seed: rhythmGate.seedLength,
      multiplier: rhythmGate.multiplier,
      total: sequenceLength ?? 0,
      overlay:
        localSelectedComponents.has(LOOPComponent.INVERTED) &&
        localRhythm.inversionMode === "overlay"
          ? t("create_deep_loop_word_math_overlay")
          : "",
    });
  });
  const inversionCaption = $derived(
    localRhythm.inversionMode === "overlay"
      ? t(
          effectiveInversionInterval(localRhythm) === 4
            ? "create_deep_inversion_quarter_caption"
            : "create_deep_inversion_half_caption"
        )
      : t("create_deep_inversion_expand_caption")
  );
  const buttonText = $derived.by(() => {
    if (selectionCount === 0) return t("create_deep_select_components");
    if (!isImplemented) return t("create_deep_combo_unsupported");
    return t("create_deep_apply_component", { component: selectionName });
  });
  // The button keeps room for the longest name, so it holds still while a
  // combo is built up.
  const longestButtonText = $derived.by(() => {
    const everyPart = buildLoopSpec(
      new Set([
        LOOPComponent.ROTATED,
        LOOPComponent.MIRRORED,
        LOOPComponent.SWAPPED,
        LOOPComponent.INVERTED,
      ]),
      { rotationInterval: 4, inversionInterval: 4, inversionMode: "overlay" }
    );
    return everyPart
      ? t("create_deep_apply_component", {
          component: loopNameFromWire(everyPart),
        })
      : "";
  });

  function hasComponentConfigurator(component: LOOPComponent): boolean {
    if (!rhythm || !onRhythmChange) return false;
    return (
      component === LOOPComponent.ROTATED ||
      component === LOOPComponent.INVERTED ||
      component === LOOPComponent.MIRRORED
    );
  }

  function handleToggle(component: LOOPComponent) {
    hapticService?.trigger("selection");

    // Single changes apply immediately; settings stay below stable choices.
    if (!isMultiSelectMode) {
      const nextComponents = new Set([component]);
      localSelectedComponents = nextComponents;
      const newLoopType = generateLOOPType(nextComponents);
      if (newLoopType === null) return;

      const nextRhythmGate =
        sequenceLength === undefined
          ? null
          : gateRhythm(nextComponents, localRhythm, sequenceLength);
      const isValid = !nextRhythmGate || nextRhythmGate.ok;

      // A pick the length can't hold still lands when the host can fit it,
      // so closing the panel keeps what was picked.
      let applied = isValid;
      if (isValid) onChange(newLoopType);
      else applied = onPickNeedsFit?.({ loopType: newLoopType }) ?? false;

      if (hasComponentConfigurator(component)) return;

      if (applied) onClose();
      return;
    }

    // Multi-select mode: Toggle selection
    const newSet = new Set(localSelectedComponents);
    if (newSet.has(component)) {
      newSet.delete(component);
    } else {
      newSet.add(component);
    }
    localSelectedComponents = newSet;
  }

  async function handleModeChange(isMulti: boolean) {
    if (isMulti === isMultiSelectMode) return;

    hapticService?.trigger("selection");

    const drawer = overlayElement?.closest<HTMLElement>(".loop-drawer-sheet");
    const animationDuration = motionDuration(DURATION.dramatic);
    const shouldAnimateDrawer =
      drawer !== null &&
      drawer.dataset.placement === "bottom" &&
      animationDuration > 0;

    // Single ends at its content while Combo fills the phone. Numeric
    // endpoints keep that intrinsic-height morph smooth in iPhone WebKit too.
    const startHeight = shouldAnimateDrawer
      ? drawer.getBoundingClientRect().height
      : 0;

    drawerHeightAnimation?.cancel();
    drawerHeightAnimation = null;
    if (!isMulti && localSelectedComponents.size > 1) {
      // A committed combo has no honest preselection in Single mode. Leave the
      // active combo untouched until the user chooses the single LOOP that
      // should replace it.
      localSelectedComponents = new Set();
    }
    isMultiSelectMode = isMulti;

    if (!shouldAnimateDrawer) return;

    await tick();
    if (!drawer.isConnected) return;

    const endHeight = drawer.getBoundingClientRect().height;
    if (Math.abs(startHeight - endHeight) < 1) return;

    const easing =
      getComputedStyle(drawer).getPropertyValue("--ease-out").trim() ||
      "cubic-bezier(0.16, 1, 0.3, 1)";
    const animation = drawer.animate(
      [{ height: `${startHeight}px` }, { height: `${endHeight}px` }],
      { duration: animationDuration, easing }
    );

    drawerHeightAnimation = animation;
    void animation.finished
      .catch(() => undefined)
      .finally(() => {
        if (drawerHeightAnimation === animation) {
          drawerHeightAnimation = null;
        }
      });
  }

  function updateRhythm(updates: Partial<LoopRhythmValue>) {
    hapticService?.trigger("selection");
    const nextRhythm = { ...localRhythm, ...updates };

    localRhythm = nextRhythm;
    if (isMultiSelectMode || selectionCount === 0) return;

    const newLoopType = generateLOOPType(localSelectedComponents);
    if (newLoopType === null) return;
    const nextRhythmGate =
      sequenceLength === undefined
        ? null
        : gateRhythm(localSelectedComponents, nextRhythm, sequenceLength);
    if (nextRhythmGate && !nextRhythmGate.ok) {
      // The length can't split this rhythm. Write it anyway when the host can
      // move the length; otherwise it stays shown with the reason.
      if (!onPickNeedsFit?.({ loopType: newLoopType, rhythm: updates })) return;
    } else {
      onRhythmChange?.(updates);
      onChange(newLoopType);
    }

    // Rotation period and reflection axis are terminal picks: the value is
    // already applied, so the open drawer only costs a manual dismiss.
    // Close after a beat so the segment indicator lands first. Inversion
    // keeps two controls (timing + build mode) and must stay open.
    if ("rotationInterval" in updates || "reflectionAxis" in updates) {
      if (pendingCloseTimer !== null) clearTimeout(pendingCloseTimer);
      pendingCloseTimer = setTimeout(() => {
        pendingCloseTimer = null;
        onClose();
      }, motionDuration(DURATION.emphasis));
    }
  }

  function applyAndClose() {
    if (selectionCount === 0) return;

    const newLoopType = generateLOOPType(localSelectedComponents);
    if (newLoopType === null) return; // unmapped combo — Apply is disabled anyway

    // Rhythm changes are LOCAL until Apply — fire the diff BEFORE onChange so
    // the config-mapper reads both the new rhythm and the new loop type on
    // the next generate.
    if (rhythm && onRhythmChange) {
      const diff: Partial<LoopRhythmValue> = {};
      if (localRhythm.rotationInterval !== rhythm.rotationInterval) {
        diff.rotationInterval = localRhythm.rotationInterval;
      }
      if (localRhythm.inversionInterval !== rhythm.inversionInterval) {
        diff.inversionInterval = localRhythm.inversionInterval;
      }
      if (localRhythm.inversionMode !== rhythm.inversionMode) {
        diff.inversionMode = localRhythm.inversionMode;
      }
      if (localRhythm.reflectionAxis !== rhythm.reflectionAxis) {
        diff.reflectionAxis = localRhythm.reflectionAxis;
      }
      if (Object.keys(diff).length > 0) {
        onRhythmChange(diff);
      }
    }

    onChange(newLoopType);
    onClose();
  }

  function handleConfirm() {
    if (selectionCount === 0 || !isImplemented) return;
    if (rhythmGate && !rhythmGate.ok) return;
    hapticService?.trigger("selection");
    applyAndClose();
  }

  function handleClose() {
    hapticService?.trigger("selection");
    onClose();
  }

  function handleDisableLoop() {
    hapticService?.trigger("selection");
    onLoopDisable?.();
  }
</script>

<div
  bind:this={overlayElement}
  class="loop-expanded-overlay"
  class:combo-mode={isMultiSelectMode}
  transition:popIn={{
    start: entrance === "none" ? 1 : 0.95,
    duration: entrance === "none" ? 0 : DURATION.emphasis,
  }}
>
  <!-- Has no box of its own except in the short, wide two-column layout. -->
  <div class="overlay-layout">
  <LoopOverlayHeader
    {titleId}
    onClose={handleClose}
    onDisable={onLoopDisable ? handleDisableLoop : undefined}
  />

  {#snippet modeSelector()}
    <div class="mode-selector">
      <SegmentedControl
        options={modeOptions}
        value={isMultiSelectMode ? "combo" : "single"}
        onchange={(v) => handleModeChange(v === "combo")}
        size="sm"
        color="accent"
      />
    </div>
  {/snippet}

  <div class="picker-content themed-scrollbar">
    {@render modeSelector()}
    <div class="grid-container">
      <LOOPComponentGrid
        selectedComponents={localSelectedComponents}
        {disabledComponents}
        {disabledReasons}
        {isMultiSelectMode}
        layout="grid"
        compactChooser
        onToggleComponent={handleToggle}
      />
    </div>

    {#if selectionCount === 1 && !isMultiSelectMode}
      <p class="selection-description">
        {loopComponentDescription(Array.from(localSelectedComponents)[0]!)}
      </p>
    {/if}

    {#if rhythm && onRhythmChange && configurableComponents.size > 0}
      <div class="settings-list">
        {#each [LOOPComponent.ROTATED, LOOPComponent.INVERTED, LOOPComponent.MIRRORED] as component}
          {#if configurableComponents.has(component)}
            <section
              class="settings-section"
              aria-label={loopComponentLabel(component)}
            >
              {#if isMultiSelectMode}
                <h3>{loopComponentLabel(component)}</h3>
              {/if}
              <LoopRhythmConfigurator
                {component}
                rhythm={localRhythm}
                {inversionCaption}
                statusReason={!isMultiSelectMode && rhythmGate && !rhythmGate.ok
                  ? rhythmGate.reason
                  : undefined}
                idPrefix={`loop-${component.toLowerCase()}`}
                {reflectionAxisOptions}
                {quarteredAvailable}
                {quarterInversionAvailable}
                onChange={updateRhythm}
              />
            </section>
          {/if}
        {/each}
      </div>
    {/if}
  </div>

  {#if isMultiSelectMode}
    <LoopSelectionSummary
      {wordMathText}
      {specWire}
      {explanationText}
      {isImplemented}
      {selectionCount}
      {rhythmGate}
      {buttonText}
      {longestButtonText}
      onConfirm={handleConfirm}
    />
  {/if}
  </div>
</div>

<style>
  .loop-expanded-overlay {
    position: absolute;
    inset: 0;
    z-index: 100;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    /* Theme panel washes can be translucent. Give the picker an opaque floor
       so the Generate cards never read through its choices or settings. */
    background:
      linear-gradient(
        var(--theme-panel-bg, rgba(18, 18, 28, 0.98)),
        var(--theme-panel-bg, rgba(18, 18, 28, 0.98))
      ),
      #12141c;
    border: 1px solid var(--theme-stroke);
    border-radius: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.26);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .picker-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    flex-shrink: 0;
  }
  .mode-selector {
    width: min(100%, 280px);
    margin-inline: auto;
    flex-shrink: 0;
  }
  .grid-container {
    container-type: inline-size;
    flex-shrink: 0;
    min-width: 0;
  }
  .selection-description {
    align-self: center;
    width: min(100%, 480px);
    margin: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-sm, 14px);
    line-height: 1.45;
  }
  .settings-list {
    display: flex;
    flex-direction: column;
    align-self: center;
    gap: 14px;
    width: min(100%, 480px);
    min-width: 0;
  }
  .settings-section {
    container-type: inline-size;
  }
  .settings-section + .settings-section {
    padding-top: 14px;
    border-top: 1px solid var(--theme-stroke);
  }
  .settings-section h3 {
    margin: 0 0 8px;
    color: var(--theme-text);
    font-size: var(--font-size-sm, 14px);
    font-weight: 700;
  }
  @media (max-width: 768px) {
    .loop-expanded-overlay {
      padding: 12px;
    }
  }

  /* A phone held sideways (about 915x412) gives the panel about 380px of
     height; a stacked Combo needs about 560, so its settings scrolled under
     the Apply bar. When the panel itself is wide (700px or more) and the
     window short, it uses its width instead: Single / Combo and the choices
     on the left, settings, step count and Apply on the right. Single uses the
     same columns so the switch stays under the finger. The panel's own width
     decides, so Composer's 400px LOOP drawer keeps its stacked layout. */
  .loop-expanded-overlay {
    container: loop-panel / inline-size;
  }
  .overlay-layout {
    display: contents;
  }
  @media (max-height: 500px) {
    @container loop-panel (min-width: 700px) {
      .overlay-layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        grid-template-rows: auto auto minmax(0, 1fr) auto auto;
        grid-template-areas:
          "head head"
          "mode settings"
          "grid settings"
          "grid details"
          "grid apply";
        column-gap: 16px;
        row-gap: 4px;
        align-content: start;
        flex: 1 1 auto;
        min-height: 0;
      }
      .loop-expanded-overlay:not(.combo-mode) .overlay-layout {
        grid-template-areas:
          "head head"
          "mode desc"
          "grid settings"
          "grid ."
          "grid .";
      }
      .loop-expanded-overlay {
        padding: 12px;
      }
      .overlay-layout > :global(:first-child) {
        grid-area: head;
      }
      .picker-content {
        display: contents;
      }
      .mode-selector {
        grid-area: mode;
      }
      .grid-container {
        grid-area: grid;
      }
      .selection-description {
        grid-area: desc;
        align-self: start;
        width: 100%;
      }
      /* Two configurable choices need about 420px of settings; that column
         scrolls on its own so the step count and Apply stay in view. */
      .settings-list {
        grid-area: settings;
        align-self: stretch;
        width: 100%;
        min-height: 0;
        overflow-y: auto; /* scrolls: the settings of two picked choices, on a sideways phone */
        overscroll-behavior: contain;
      }
      .overlay-layout > :global(.combo-details) {
        grid-area: details;
        align-self: start;
      }
      .overlay-layout > :global(.mobile-loop-status) {
        grid-area: details;
        align-self: end;
      }
      /* The one-line description is dropped here, as on phones under 768px
         wide; the step count and its strip stay. */
      .overlay-layout :global(.explanation-text) {
        display: none;
      }
      .overlay-layout > :global(.apply-dock) {
        grid-area: apply;
        align-self: end;
        position: static;
        margin: 0;
        padding: 0;
        background: none;
      }
      .overlay-layout :global(.apply-button) {
        padding-block: 8px;
      }
    }
  }
</style>
