<script lang="ts">
  import { onMount } from "svelte";
  import { getLocaleDirection, t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { BrowseViewMode } from "#lib/shared/browse/domain/browse-view-mode.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import OverflowMenu from "#lib/shared/ui/components/OverflowMenu.svelte";
  import FuseVtgPathPicker from "./FuseVtgPathPicker.svelte";
  import FuseSoloLoopPicker from "./FuseSoloLoopPicker.svelte";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import ChoreoCard from "#lib/shared/sequence-viewer/components/ChoreoCard.svelte";
  import ChoreoCardContextMenuHost from "#lib/shared/sequence-viewer/components/choreo-card-context-menu/ChoreoCardContextMenuHost.svelte";
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import FuseLivePathGrid from "./FuseLivePathGrid.svelte";
  import CardInspectModal from "#lib/features/choreo-card/components/CardInspectModal.svelte";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { getSoloPropSaveOrchestrator } from "#lib/features/library/get-solo-prop-save-orchestrator.js";
  import { ensureGuestIdentity } from "#lib/shared/auth/services/guest-identity.js";
  import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { getFuseContext } from "../context/fuse-context";
  import { fuseRuleLabel } from "../domain/fuse-rule";
  import {
    fuseRuleMode,
    fuseTnDElement,
    fuseTnDModeLabel,
  } from "../domain/fuse-tnd-rule";
  import type { FuseSide } from "../state/fuse-shuffle-pool.svelte";
  import { resolveFusePictographMotionFrame } from "../services/fuse-pictograph-motion-frame";
  import { createCircularFuseSoloSequence } from "../services/fuse-solo-sequence";
  import {
    FUSE_ROW_COLUMN_MAX_CELL,
    FUSE_ROW_MAX_CELL,
    fuseRowStacksActions,
    resolveFuseRowGrid,
  } from "../services/fuse-row-grid";
  import {
    fuseColumnRowChrome,
    fuseRowHeadsActions,
  } from "../services/fuse-side-by-side";
  import { fuseRowActions } from "../state/fuse-row-actions-width.svelte";
  import { fuseRecipePanel } from "../state/fuse-recipe-panel.svelte";

  let {
    side,
    compactHero = false,
    toolbarOnly = false,
    rowBudget = 132,
    column = false,
    onBuildPath,
    onEditPath,
    onOpenSettings,
    onEditPairing,
  }: {
    side: FuseSide;
    /** Full-bleed current-step preview used by the phone workspace. */
    compactHero?: boolean;
    /** Compact source identity and actions without a second pictograph. The
     * shared decomposed animator owns the live hand view in this mode. */
    toolbarOnly?: boolean;
    /** The tallest this path's row should be before its steps wrap to another
     * line. FuseLayout sets it from the room, so the result stays the largest
     * thing on the page. */
    rowBudget?: number;
    /** The row stands in the right column beside the result: its name, steps
     * and actions one under the other. `rowBudget` is then the height the whole
     * row may take. */
    column?: boolean;
    onBuildPath: (side: FuseSide) => void;
    /** Opens this hand's Edit path screen: changes to the path on screen. */
    onEditPath: (side: FuseSide) => void;
    /** Opens this hand's settings for new paths, the ones Regenerate uses. */
    onOpenSettings: (side: FuseSide) => void;
    /** Opens the Pairing editor. The follower's footer is the obvious place to
     * click when you want to change the rule that built it, so when a host can
     * open that editor the footer becomes the button rather than dead text. */
    onEditPairing?: () => void;
  } = $props();

  const { state: fuseState } = getFuseContext();
  const settings = getSettings();
  const source = $derived(side === "left" ? fuseState.left : fuseState.right);
  const leftSide = $derived(side === "left");

  // Tells a screen reader whether this hand's settings are showing.
  const settingsOpen = $derived(
    fuseRecipePanel.open &&
      fuseRecipePanel.content === "recipe" &&
      fuseRecipePanel.destination !== "pairing" &&
      fuseRecipePanel.side === side
  );
  const sideWord = $derived(
    t(side === "left" ? "fuse_side_left" : "fuse_side_right")
  );
  const sidePath = $derived(
    t(side === "left" ? "fuse_side_left_path" : "fuse_side_right_path")
  );
  // The saved name and note stay English: they are stored with the LOOP.
  const label = $derived(side === "left" ? "Left" : "Right");
  const viewMode = $derived<BrowseViewMode>({
    subject: "props",
    granularity: "solo",
    hand: side,
  });
  // The path's steps are one flow of square cells (Start first) in the room
  // this row has beside its name and actions; a longer path wraps to a second
  // line instead of shrinking. The width is measured, the count of lines and
  // the cell size follow from it (resolveFuseRowGrid).
  let stageEl = $state<HTMLDivElement | null>(null);
  let stageW = $state(0);
  let stageH = $state(0);
  const sourceControlsDisabled = $derived(
    fuseState.isLoadingLength ||
      fuseState.pendingSide !== null ||
      fuseState.isFusing
  );
  let isSavingLoop = $state(false);
  let inspectedSequence = $state<SequenceData | null>(null);
  let cardContextMenuHost: ChoreoCardContextMenuHost | undefined = $state();

  // Symmetry mode: the driver keeps its source + controls; the follower renders
  // the derived result (fuseState.symmetryPreview) read-only, so this card shows the
  // fused follower hand and hides Back/Shuffle/overflow while symmetry is on.
  // While the pairing editor holds a draft, follow the draft: picking a rule
  // rebuilds this card's steps under the cursor instead of only the fused
  // canvas, and switching the driver moves which card is the derived one.
  const isSymmetryFollower = $derived(
    (fuseState.isPreviewingRelationship || fuseState.mode === "symmetry") &&
      side !== fuseState.previewDriverSide
  );
  const displaySequence = $derived.by(() => {
    // While a rule is being drafted the leader may be playing a path that is
    // not in its deck yet: the one it had on screen when it took the lead.
    const drafted =
      fuseState.isPreviewingRelationship && fuseState.symmetryPreview !== null;
    if (!isSymmetryFollower && !drafted) return source.sequence;

    const preview = fuseState.symmetryPreview;
    const solo =
      side === "left" ? preview?.leftSoloProp : preview?.rightSoloProp;
    if (!solo) return null;

    return createCircularFuseSoloSequence(side, solo);
  });
  // The rule is named by the timing and direction it pins; the operations that
  // realise it are the second line. The mode's element carries the colour and
  // icon, the same ones the Rule editor's chips wear.
  const followerMode = $derived(fuseRuleMode(fuseState.previewRule));
  const followerModeLabel = $derived(fuseTnDModeLabel(followerMode));
  const followerElement = $derived(fuseTnDElement(followerMode));
  const followerTransformLabel = $derived(fuseRuleLabel(fuseState.previewRule));
  const driverLeft = $derived(fuseState.previewDriverSide === "left");
  // "Triangle of Left (Mirror)" in one string per leading hand.
  const followerOf = $derived(
    t(
      driverLeft ? "fuse_card_follower_of_left" : "fuse_card_follower_of_right",
      { mode: followerModeLabel, rule: followerTransformLabel }
    )
  );
  const changeRuleAria = $derived(
    t(
      driverLeft
        ? "fuse_card_change_rule_aria_left"
        : "fuse_card_change_rule_aria_right",
      { mode: followerModeLabel, rule: followerTransformLabel }
    )
  );

  // The playing beat, mapped to a 0-based step index, so the card cell for the
  // step currently on the animation canvas lights up in lockstep. The shared
  // Fuse clock is a continuous float; floor(step % length) is the same index
  // FuseAnimationPreview paints.
  const stepCount = $derived(displaySequence?.steps.length ?? 0);
  const highlightIndex = $derived(
    stepCount > 0
      ? Math.floor(
          ((fuseState.currentStep % stepCount) + stepCount) % stepCount
        )
      : null
  );

  const ROW_GAP = 4;
  const ACTIONS_FALLBACK_W = 288;
  const ACTIONS_FLOW_GAP = 6;
  const hostsGrid = $derived(!compactHero && displaySequence !== null);
  let cardW = $state(0);
  let regenerateRowW = $state(0);
  let editRowW = $state(0);
  // The actions' natural width, published once the leading row has them on
  // screen, so a follower row (a quiet note only) lines up with it.
  $effect(() => {
    const natural = Math.max(regenerateRowW, editRowW);
    if (natural > 0) fuseRowActions.width = natural;
    // The same controls in one line, for the layout's row-height arithmetic.
    if (regenerateRowW > 0 && editRowW > 0) {
      fuseRowActions.flow = regenerateRowW + editRowW + ACTIONS_FLOW_GAP;
    }
  });
  const rowGrid = $derived(
    resolveFuseRowGrid({
      width: stageW,
      steps: stepCount + 1,
      gap: ROW_GAP,
      maxHeight: column
        ? rowBudget - fuseColumnRowChrome(cardW, fuseRowActions.flow)
        : rowBudget,
      maxCell: column ? FUSE_ROW_COLUMN_MAX_CELL : FUSE_ROW_MAX_CELL,
    })
  );
  const actionsW = $derived(fuseRowActions.width || ACTIONS_FALLBACK_W);
  // Name + steps at 72px + actions on one line, or the actions move to their
  // own line under the steps and the steps take the row's whole width.
  const stacked = $derived(
    hostsGrid &&
      !column &&
      fuseRowStacksActions({
        width: cardW,
        steps: stepCount + 1,
        gap: ROW_GAP,
        actionsWidth: actionsW,
      })
  );
  // An upright tablet: with the actions under the steps anyway, the name moves
  // up beside them and the steps take the row's whole width, when that makes
  // the row shorter (fuseRowHeadsActions). The height it frees goes to the
  // result; the layout's arithmetic counts the same row.
  const headed = $derived(
    stacked &&
      fuseRowHeadsActions({
        width: cardW,
        budget: rowBudget,
        steps: stepCount + 1,
        gap: ROW_GAP,
        actionsWidth: actionsW,
        flowWidth: fuseRowActions.flow,
      })
  );
  // A switch between the layouts eases the actions in (two identical
  // keyframes taking turns, so each switch restarts it); the first
  // measurement is a starting state, not a change.
  let swap = $state(0);
  let lastArrangement: string | null = null;
  let lastColumn = column;
  $effect(() => {
    const now = headed ? "headed" : stacked ? "stacked" : "line";
    const col = column;
    if (cardW <= 0) return;
    // Moving into or out of the right column is the layout's own transition.
    if (
      lastArrangement !== null &&
      lastArrangement !== now &&
      lastColumn === col
    ) {
      swap = swap === 1 ? 2 : 1;
    }
    lastArrangement = now;
    lastColumn = col;
  });

  // Phone cards keep one canonical pictograph renderer mounted. Fuse's shared
  // clock drives the same motion geometry used by the Construct arrival stage,
  // so props travel through the beat and arrows reveal with that motion instead
  // of relying on a CSS transition between static pictographs.
  const compactMotionFrame = $derived(
    resolveFusePictographMotionFrame(displaySequence, fuseState.currentStep)
  );
  const compactStep = $derived(compactMotionFrame?.step ?? null);
  const compactStepLabel = $derived(
    compactMotionFrame
      ? `${compactMotionFrame.stepIndex + 1} / ${stepCount}`
      : ""
  );
  let systemPrefersReducedMotion = $state(false);
  const compactMotionProgress = $derived(
    (settings.reducedMotion ?? false) || systemPrefersReducedMotion
      ? null
      : (compactMotionFrame?.motionProgress ?? null)
  );
  const compactArrowOpacity = $derived(
    compactMotionProgress === null ? 1 : compactMotionProgress
  );

  onMount(() => {
    if (!compactHero) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event: MediaQueryListEvent) => {
      systemPrefersReducedMotion = event.matches;
    };
    systemPrefersReducedMotion = query.matches;
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  });

  // Measure the notation stage so the non-full column choice tracks the real
  // card size (tablet side-by-side, portrait, etc.) rather than ChoreoCard's
  // aspect-only autoFit.
  $effect(() => {
    const el = stageEl;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box) {
        stageW = Math.round(box.width);
        stageH = Math.round(box.height);
      }
    });
    ro.observe(el);
    stageW = Math.round(el.clientWidth);
    stageH = Math.round(el.clientHeight);
    return () => ro.disconnect();
  });

  // The next candidate this side's Shuffle will land on, hydrated ahead of time
  // by the pool. Rendering it in a hidden card now bakes its pictographs into
  // the shared cell cache, so the visible swap on Shuffle is a cache hit instead
  // of a cold render. Same props as the live card => identical cache keys.
  const nextSequence = $derived(source.nextSequence);

  // Saved-source selection is solo-only. The picker rejects ordinary two-hand
  // sequences and any solo path without a recognized, seamless LOOP.
  let pickerOpen = $state(false);

  async function openLibraryPicker(): Promise<void> {
    await ensureGuestIdentity();
    pickerOpen = true;
  }

  async function handleLibrarySelect(sequence: SequenceData): Promise<void> {
    await fuseState.setSource(side, sequence, {
      kind: "library",
      id: sequence.id,
      word: sequence.word,
      name: sequence.name,
    });
  }

  async function saveCurrentLoop(
    sequence: SequenceData | null = source.sequence
  ): Promise<void> {
    if (isSavingLoop || !sequence) return;
    const solo =
      side === "left" ? sequence.leftSoloProp : sequence.rightSoloProp;
    if (!solo) {
      showToast(t("fuse_card_toast_not_ready"), "info");
      return;
    }

    isSavingLoop = true;
    try {
      await ensureGuestIdentity();
      const result = await getSoloPropSaveOrchestrator().save(solo, {
        name: `${label} ${solo.length}-step LOOP`,
        notes: "Created in Fuse",
        authoredHand: side,
        ownerId: authState.effectiveUserId ?? undefined,
        ownerDisplayName: authState.user?.displayName ?? undefined,
      });
      showToast(
        result.reusedExisting
          ? t("fuse_card_toast_already_saved")
          : t(
              leftSide
                ? "fuse_card_toast_saved_left"
                : "fuse_card_toast_saved_right"
            ),
        "success"
      );
    } catch (failure) {
      console.error(`[FuseSourceCard] Failed to save ${side} LOOP`, failure);
      showToast(t("fuse_card_toast_save_failed"), "error");
    } finally {
      isSavingLoop = false;
    }
  }

  // VTG source pick: open the flower picker, then inject the chosen single-hand
  // solo path. buildFlowerSequence already returns this side's solo, so
  // setSource extracts it directly. Gated with {#if} so the shape-matrix load
  // only fires on open.
  let vtgOpen = $state(false);

  function openVtgPicker(): void {
    vtgOpen = true;
  }

  function viewChoreoCard(): void {
    if (!source.sequence) return;
    inspectedSequence = source.sequence;
  }

  function openCardContextMenu(event: MouseEvent): void {
    if (!displaySequence) return;
    event.preventDefault();
    cardContextMenuHost?.openContextMenu(event.clientX, event.clientY);
  }

  async function handleVtgSelect(
    sequence: SequenceData,
    label: string
  ): Promise<void> {
    await fuseState.setSource(side, sequence, { kind: "vtg", label });
  }

  const sourceMenuItems = $derived([
    {
      label: t("fuse_card_menu_choose_saved"),
      icon: "fas fa-book",
      action: () => void openLibraryPicker(),
    },
    {
      label: t("fuse_card_menu_choose_shape"),
      icon: "fas fa-fan",
      action: openVtgPicker,
    },
    {
      label: t("fuse_card_menu_build_custom"),
      icon: "fas fa-route",
      action: (): void => onBuildPath(side),
    },
    {
      label: t("fuse_card_menu_view_card"),
      icon: "fas fa-id-card",
      action: viewChoreoCard,
      disabled: !source.sequence,
    },
    {
      label: isSavingLoop
        ? t("fuse_card_menu_saving")
        : t("fuse_card_menu_save"),
      icon: isSavingLoop ? "fas fa-spinner fa-spin" : "fas fa-bookmark",
      action: (): void => {
        void saveCurrentLoop();
      },
      disabled: isSavingLoop || !source.sequence,
    },
  ]);
  // Edit path leads the phone menu: a pencil beside it left too little of the
  // card for the side's name in several languages.
  const compactSourceMenuItems = $derived([
    {
      label: t("fuse_card_edit_path"),
      icon: "fas fa-pen",
      action: (): void => onEditPath(side),
      disabled: !source.sequence,
    },
    {
      label: t("fuse_settings_new_paths_aria"),
      icon: "fas fa-gear",
      action: (): void => onOpenSettings(side),
    },
    ...(source.canGoBack
      ? [
          {
            label: t("fuse_card_menu_previous"),
            icon: "fas fa-arrow-rotate-left",
            action: (): void => {
              fuseState.previous(side);
            },
          },
        ]
      : []),
    ...sourceMenuItems,
  ]);
</script>

<section
  class="source-card {side}-source"
  data-fuse-layout-region="source-{side}"
  class:loading={source.isLoading}
  class:compact-hero={compactHero}
  class:compact-toolbar={toolbarOnly}
  class:path-row={!compactHero}
  class:column
  class:stacked
  class:headed
  data-swap={swap}
  style:--row-actions-w="{actionsW}px"
  bind:clientWidth={cardW}
  aria-label={sidePath}
  aria-busy={source.isLoading}
>
  {#if toolbarOnly}
    <div class="compact-toolbar-identity">
      <span class="source-dot" aria-hidden="true"></span>
      <strong>{sideWord}</strong>
      <span class="toolbar-step">{compactStepLabel}</span>
    </div>
  {:else if !compactHero}
    <h3 class="source-identity">
      <span class="source-dot" aria-hidden="true"></span>
      {sidePath}
    </h3>
  {/if}

  <div
    class="notation-stage"
    class:hosts-grid={hostsGrid}
    style:height={hostsGrid ? `${rowGrid.height}px` : null}
    bind:this={stageEl}
    oncontextmenu={openCardContextMenu}
    role="group"
    aria-label={t(
      leftSide ? "fuse_card_notation_left" : "fuse_card_notation_right"
    )}
  >
    {#if compactHero && compactStep}
      <div class="compact-live-pictograph">
        <PictographContainer
          pictographData={compactStep}
          disableTransitions={true}
          showGrid={true}
          showTKA={false}
          showReversals={true}
          showNonRadialPoints={false}
          showTnD={false}
          showElemental={false}
          showPlacements={false}
          showHandPoints={true}
          visibleHand={side}
          darkMode={true}
          leftPropTypeOverride={settings.leftPropType}
          rightPropTypeOverride={settings.rightPropType}
          stepNumberOverride={false}
          cellIndex={0}
          transitionKey={`fuse-${side}-compact`}
          motionStartData={compactMotionFrame?.motionStartData ?? null}
          motionProgress={compactMotionProgress}
          arrowOpacity={compactArrowOpacity}
        />
      </div>
    {:else if displaySequence}
      <div class="notation-scroll themed-scrollbar">
        <FuseLivePathGrid
          sequence={displaySequence}
          {side}
          columns={rowGrid.columns}
          cellSize={rowGrid.cell}
          includeStart={true}
          inline={true}
          gap={ROW_GAP}
          highlightedStepIndex={fuseState.waitingAtStart
            ? null
            : highlightIndex}
          startHighlighted={fuseState.waitingAtStart}
          onStepSeek={(stepIndex) => fuseState.seekToStep(stepIndex, stepCount)}
          onStartSeek={() => fuseState.seekToStart()}
          leftPropType={settings.leftPropType}
          rightPropType={settings.rightPropType}
        />
      </div>
    {:else if source.isLoading || isSymmetryFollower}
      <div class="notation-skeleton" aria-hidden="true"></div>
    {:else}
      <p class="notation-empty">{t("fuse_card_no_notation")}</p>
    {/if}

    {#if compactHero && displaySequence}
      <span class="compact-step-position" aria-hidden="true">
        {compactStepLabel}
      </span>
    {/if}

    {#if source.isLoading && displaySequence && !isSymmetryFollower}
      <div class="notation-loading" aria-hidden="true">
        <i class="fas fa-spinner fa-spin"></i>
      </div>
    {/if}
  </div>

  {#if compactHero}
    {#if isSymmetryFollower}
      <svelte:element
        this={onEditPairing ? "button" : "span"}
        class="compact-derived-indicator"
        class:interactive={Boolean(onEditPairing)}
        type={onEditPairing ? "button" : undefined}
        role={onEditPairing ? undefined : "status"}
        onclick={onEditPairing}
        style="--rule-accent: {followerElement.accentColor}"
        title={followerOf}
        aria-label={onEditPairing ? changeRuleAria : followerOf}
      >
        <img class="rule-icon" src={followerElement.iconPath} alt="" />
      </svelte:element>
    {:else}
      <div class="compact-source-tools">
        <OverflowMenu
          items={compactSourceMenuItems}
          disabled={sourceControlsDisabled}
          ariaLabel={t(
            leftSide ? "fuse_card_options_left" : "fuse_card_options_right"
          )}
          placement="bottom"
          align={side}
        />
      </div>
    {/if}
  {/if}

  {#if !compactHero}
    <!-- The row's actions. In Linked the follower has no Regenerate, only a
         quiet note of whose path it follows; the two trade places in one cell,
         so the row keeps its size. Regenerate is the card's verb and takes the
         page's accent; Previous is its small neighbour, Edit path and More sit
         under it. -->
    <div class="row-actions">
      <Crossfade key={isSymmetryFollower} duration={DURATION.normal}>
        {#if isSymmetryFollower}
          <span
            class="follows-note"
            role="status"
            style="--rule-accent: {followerElement.accentColor}"
            title={followerOf}
          >
            {t(
              driverLeft ? "fuse_card_follows_left" : "fuse_card_follows_right"
            )}
          </span>
        {:else}
          <div class="source-actions">
            <div class="regenerate-row" bind:offsetWidth={regenerateRowW}>
              <div class="quiet-action previous-slot">
                <PanelButton
                  variant="secondary"
                  fullWidth={true}
                  disabled={sourceControlsDisabled || !source.canGoBack}
                  ariaLabel={t("fuse_card_previous")}
                  onclick={() => fuseState.previous(side)}
                >
                  <i class="fas fa-arrow-rotate-left" aria-hidden="true"></i>
                </PanelButton>
              </div>
              <!-- The one button most people will press: the page's accent.
                   Its gear holds the settings this hand's next new path is
                   made from, joined to the button that uses them, so they never
                   read as a change to the path already on screen. -->
              <div class="shuffle-slot">
                <PanelButton
                  variant="primary"
                  fullWidth={true}
                  disabled={sourceControlsDisabled || !source.sequence}
                  onclick={() => void fuseState.shuffle(side)}
                >
                  <i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i>
                  {t("fuse_card_regenerate")}
                </PanelButton>
                <button
                  type="button"
                  class="regenerate-settings"
                  disabled={sourceControlsDisabled}
                  aria-expanded={settingsOpen}
                  aria-label={t(
                    leftSide
                      ? "fuse_settings_title_left"
                      : "fuse_settings_title_right"
                  )}
                  title={t(
                    leftSide
                      ? "fuse_settings_title_left"
                      : "fuse_settings_title_right"
                  )}
                  onclick={() => onOpenSettings(side)}
                >
                  <i class="fas fa-gear" aria-hidden="true"></i>
                </button>
              </div>
            </div>
            <div class="edit-row" bind:offsetWidth={editRowW}>
              <div class="edit-slot">
                <PanelButton
                  variant="secondary"
                  fullWidth={true}
                  disabled={sourceControlsDisabled || !source.sequence}
                  ariaLabel={t(
                    leftSide ? "fuse_edit_title_left" : "fuse_edit_title_right"
                  )}
                  onclick={() => onEditPath(side)}
                >
                  <i class="fas fa-pen" aria-hidden="true"></i>
                  {t("fuse_card_edit_path")}
                </PanelButton>
              </div>
              <!-- The menu lines up with More's edge at the row's end and opens
                   inward: its right edge in English, its left in Arabic, where
                   the row is mirrored. Lined up on the right in Arabic it
                   opened past the screen's left edge on an upright tablet. -->
              <div class="source-more quiet-action">
                <OverflowMenu
                  items={sourceMenuItems}
                  disabled={sourceControlsDisabled}
                  ariaLabel={t(
                    leftSide
                      ? "fuse_card_more_actions_left"
                      : "fuse_card_more_actions_right"
                  )}
                  align={getLocaleDirection() === "rtl" ? "left" : "right"}
                  triggerPresentation="labelled"
                >
                  {#snippet trigger()}
                    <span>{t("fuse_card_more")}</span>
                    <i class="fas fa-chevron-down" aria-hidden="true"></i>
                  {/snippet}
                </OverflowMenu>
              </div>
            </div>
          </div>
        {/if}
      </Crossfade>
    </div>
  {/if}
</section>

{#if displaySequence}
  <ChoreoCardContextMenuHost
    bind:this={cardContextMenuHost}
    sequence={displaySequence}
    onSaveToLibrary={() => saveCurrentLoop(displaySequence)}
    includePictographSection={false}
  />
{/if}

{#if nextSequence && !isSymmetryFollower && !toolbarOnly}
  {#key nextSequence}
    <div class="prewarm" aria-hidden="true">
      <ChoreoCard
        sequence={nextSequence}
        browseViewMode={viewMode}
        columnCount={rowGrid.columns}
        startPlacementLayoutOverride={null}
        includeStartPlacement={false}
        showMandala={false}
        showWord={false}
        showStepNumbers={true}
        showDifficultyLevel={false}
        showNotes={false}
        showLoopGlyph={false}
        darkMode={true}
        leftPropType={settings.leftPropType}
        rightPropType={settings.rightPropType}
        hideSoloHeader={true}
        fitWidth={true}
      />
    </div>
  {/key}
{/if}

{#if pickerOpen}
  <FuseSoloLoopPicker
    open
    {side}
    length={source.recipe.requestedLength}
    onSelect={handleLibrarySelect}
    onClose={() => (pickerOpen = false)}
  />
{/if}

{#if vtgOpen}
  <FuseVtgPathPicker
    {side}
    onSelect={handleVtgSelect}
    onClose={() => (vtgOpen = false)}
  />
{/if}

{#if inspectedSequence}
  <CardInspectModal
    sequence={inspectedSequence}
    presentation="live"
    browseViewMode={viewMode}
    leftPropType={settings.leftPropType}
    rightPropType={settings.rightPropType}
    onClose={() => (inspectedSequence = null)}
  />
{/if}

<style>
  .source-card {
    --source-color: var(--prop-blue, #2196f3);
    container: fuse-source / inline-size;
    position: relative;
    min-width: 0;
  }

  /* A path is one row, with no box around it: its name and colour dot, its
     steps in one line, then its actions. A hairline, not a coloured edge,
     tells the two rows apart. */
  .source-card.path-row {
    display: grid;
    grid-template-columns:
      minmax(0, var(--row-identity-w, 118px))
      minmax(0, 1fr)
      var(--row-actions-w, 288px);
    grid-template-areas: "identity steps actions";
    align-items: center;
    column-gap: 14px;
    row-gap: 6px;
    padding-block: 6px;
  }

  .right-source.path-row {
    border-top: 1px solid
      color-mix(in srgb, var(--theme-stroke) 70%, transparent);
  }

  /* Without the width for the steps at 72px beside the actions, the actions
     move to their own line under the steps and the steps take the row's whole
     width (the script decides: it knows the actions' real width in this
     language). */
  .source-card.path-row.stacked {
    grid-template-columns: minmax(0, var(--row-identity-w, 118px)) minmax(
        0,
        1fr
      );
    grid-template-areas:
      "identity steps"
      ". actions";
  }

  /* An upright tablet: the name and the actions share the top line and the
     steps take the row's whole width under them, one line where they wrapped
     to two beside the name (the script decides, from the actions' real width
     in this language). */
  .source-card.path-row.stacked.headed {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      "identity actions"
      "steps steps";
  }

  /* Beside the result: the name, the steps, then the actions, one under the
     other, in the column the layout gives the two rows. */
  .source-card.path-row.column {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      "identity"
      "steps"
      "actions";
    align-self: center;
  }

  .left-source {
    grid-area: left;
  }

  .right-source {
    --source-color: var(--prop-red, #f44336);
    grid-area: right;
  }

  .source-card.loading.compact-hero {
    border-style: dashed;
  }

  .notation-empty {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    min-height: 150px;
    padding: 18px;
    margin: 0;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.58));
    font-size: var(--font-size-min, 14px);
    text-align: center;
  }

  .notation-skeleton {
    background: color-mix(in srgb, var(--theme-text, white) 8%, transparent);
    animation: loading-pulse 1.4s ease-in-out infinite;
  }

  .notation-stage {
    position: relative;
    isolation: isolate;
    flex: 1 1 180px;
    min-height: 150px;
    overflow: hidden;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: var(--settings-radius-md, 14px);
    background: var(--theme-panel-bg);
  }

  /* The row's steps have no frame of their own: the cells are the picture.
     The height follows the cells, and eases when a path's length changes it. */
  .path-row .notation-stage {
    grid-area: steps;
    flex: none;
    min-height: 0;
    min-width: 0;
    overflow: visible;
    border: 0;
    border-radius: 0;
    background: transparent;
    transition: height var(--duration-normal) var(--ease-standard);
  }

  .path-row .notation-scroll {
    overflow: visible;
  }

  .path-row .notation-empty,
  .path-row .notation-skeleton {
    min-height: 72px;
  }

  .source-identity {
    grid-area: identity;
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 20px;
    margin: 0;
    color: var(--theme-text, white);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    line-height: 1;
  }

  .notation-scroll {
    position: relative;
    z-index: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .compact-live-pictograph {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .compact-step-position {
    position: absolute;
    z-index: 2;
    bottom: 7px;
    left: 7px;
    min-width: 7ch;
    padding: 4px 6px;
    border-radius: 999px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.72));
    background: var(--theme-panel-bg);
    font-size: var(--font-size-min, 14px);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    white-space: nowrap;
  }

  .compact-source-tools,
  .compact-derived-indicator {
    position: absolute;
    z-index: 4;
    top: 14px;
    right: 14px;
  }

  .compact-source-tools {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .compact-derived-indicator {
    --rule-accent: var(--theme-accent, #8b5cf6);
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid
      color-mix(in srgb, var(--rule-accent) 62%, var(--theme-stroke));
    border-radius: 50%;
    background: color-mix(
      in srgb,
      var(--rule-accent) 20%,
      var(--theme-panel-bg)
    );
  }

  .compact-derived-indicator .rule-icon {
    width: 1.25rem;
    height: 1.25rem;
  }

  /* Pressable, it keeps the round badge's size and place: it sits where the
     Left chip keeps its menu button, and opens the rule that built this path.
     Its name is the label a screen reader hears. */
  .compact-derived-indicator.interactive {
    width: 36px;
    height: 36px;
    padding: 0;
    color: var(--theme-text);
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  @media (hover: hover) and (pointer: fine) {
    .compact-derived-indicator.interactive:hover {
      border-color: var(--rule-accent);
      background: color-mix(
        in srgb,
        var(--rule-accent) 32%,
        var(--theme-panel-bg)
      );
    }
  }

  .compact-derived-indicator.interactive:focus-visible {
    outline: 2px solid var(--source-color);
    outline-offset: 2px;
  }

  .notation-skeleton {
    width: 100%;
    height: 100%;
  }

  /* Instant response to Shuffle: the old card stays put while the next path
     loads, with a colored spinner over it so the tap registers immediately. */
  .notation-loading {
    position: absolute;
    z-index: 3;
    top: 8px;
    right: 8px;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    color: color-mix(in srgb, var(--source-color) 85%, white);
    background: var(--theme-panel-bg);
    font-size: 14px;
  }

  /* The actions are as wide as their longest label needs in this language
     (the script measures it); the steps get what is left. */
  .row-actions {
    grid-area: actions;
    justify-self: end;
    min-width: 0;
    width: max-content;
  }

  .stacked .row-actions,
  .column .row-actions {
    justify-self: start;
    max-width: 100%;
  }

  /* Regenerate over Edit path and More, in the actions' column. The accent is
     the one the page's Open viewer used to wear (--fuse-accent-*, FuseLayout),
     which is how the page says which button is the verb. */
  .source-actions {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  /* Stacked: the same four controls side by side. */
  .stacked .source-actions,
  .column .source-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
  }

  /* Beside the name, at the row's far end, in one line (the script only
     chooses this when the line holds them). */
  .stacked.headed .row-actions {
    justify-self: end;
  }

  .stacked.headed .source-actions {
    flex-wrap: nowrap;
  }

  .regenerate-row,
  .edit-row {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .stacked .regenerate-row,
  .stacked .edit-row,
  .column .regenerate-row,
  .column .edit-row {
    flex: none;
  }

  .regenerate-row {
    grid-template-columns: var(--min-touch-target, 44px) auto;
  }

  .edit-row {
    grid-template-columns: auto auto;
  }

  .path-row[data-swap="1"] .row-actions {
    animation: actions-settle-a var(--duration-normal)
      var(--ease-standard, ease) both;
  }

  .path-row[data-swap="2"] .row-actions {
    animation: actions-settle-b var(--duration-normal)
      var(--ease-standard, ease) both;
  }

  @keyframes actions-settle-a {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }

  @keyframes actions-settle-b {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }

  .source-more,
  .source-more :global(.overflow-menu) {
    width: 100%;
    min-width: 0;
  }

  .source-more :global(.overflow-dropdown) {
    min-width: 230px;
  }

  .source-actions :global(.panel-btn) {
    width: 100%;
    min-width: 0;
    padding-inline: 10px;
    white-space: nowrap;
  }

  /* The quiet tier: no fill, a faint outline, dimmer words, and the
     secondary surface back on hover so it still answers the pointer. */
  .quiet-action :global(.panel-btn),
  .quiet-action :global(.overflow-trigger.labelled-trigger) {
    border-color: color-mix(in srgb, var(--theme-stroke) 60%, transparent);
    background: transparent;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
  }

  .quiet-action :global(.panel-btn:hover:not(:disabled)),
  .quiet-action
    :global(.overflow-trigger.labelled-trigger:not(:disabled):hover) {
    border-color: var(--theme-stroke);
    background: var(--theme-card-bg);
    color: var(--theme-text, #fff);
  }

  /* The follower has no Regenerate: one small, quiet line says whose path it
     follows. */
  .follows-note {
    display: block;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    text-align: end;
  }

  .column .follows-note {
    text-align: start;
  }

  .rule-icon {
    width: 1.5rem;
    height: 1.5rem;
    object-fit: contain;
  }

  .shuffle-slot {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--min-touch-target, 44px);
  }

  .shuffle-slot > :global(.panel-btn) {
    border-start-end-radius: 0;
    border-end-end-radius: 0;
  }

  .shuffle-slot :global(.panel-btn.panel-btn),
  .shuffle-slot :global(.panel-btn.panel-btn--primary),
  .regenerate-settings {
    border-color: transparent;
    background: var(--fuse-accent-fill, var(--theme-accent));
    color: var(--fuse-accent-text, var(--theme-text-on-accent, #0b0b0f));
    box-shadow: var(--fuse-accent-shadow, none);
    font-weight: 700;
  }

  .regenerate-settings {
    display: grid;
    place-items: center;
    min-height: var(--min-touch-target, 44px);
    border-start-end-radius: 8px;
    border-end-end-radius: 8px;
    cursor: pointer;
  }

  /* Longhand in its own rule: replay serializes it whole (see
     replay-css-shorthand.test.ts). */
  .regenerate-settings {
    border-left: 1px solid color-mix(in srgb, black 24%, transparent);
  }

  .regenerate-settings:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .shuffle-slot :global(.panel-btn:focus-visible),
  .regenerate-settings:focus-visible {
    outline: 2px solid var(--theme-text, #fff);
    outline-offset: 2px;
  }

  /* Hidden pre-render of the next Shuffle candidate — off-screen, no hit
     testing, fixed size so the cells actually rasterize into the cache. */
  .prewarm {
    position: absolute;
    left: -10000px;
    top: 0;
    width: 240px;
    height: 300px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  @keyframes loading-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.9;
    }
  }

  @media (hover: hover) and (pointer: fine) {
    .regenerate-settings:hover:not(:disabled),
    .shuffle-slot :global(.panel-btn.panel-btn.panel-btn:hover:not(:disabled)) {
      background: var(--fuse-accent-fill, var(--theme-accent));
      box-shadow: var(--fuse-accent-shadow-hover, none);
    }
  }

  .source-card.compact-hero {
    display: flex;
    flex-direction: column;
    border: 1px solid transparent;
    height: 100%;
    min-height: 0;
    gap: 0;
    padding: 7px;
    overflow: visible;
    border-color: color-mix(
      in srgb,
      var(--source-color) 52%,
      var(--theme-stroke, transparent)
    );
    border-radius: var(--settings-radius-md, 14px);
    /* The prop identity belongs to the whole card — border, wash, and a full
       ring — never a bar down one edge. See no-left-edge-accent-bar.md. */
    box-shadow: 0 0 0 1px
      color-mix(in srgb, var(--source-color) 40%, transparent);
    background:
      linear-gradient(
        145deg,
        color-mix(in srgb, var(--source-color) 13%, transparent),
        transparent 50%
      ),
      var(--theme-card-bg, rgba(255, 255, 255, 0.045));
  }

  /* The phone toolbar form: 36px controls (layout law, Tap size) in a 40px
     card. At 360 wide each card is 159px: 2 border + 6 + 2 padding leaves 149,
     the menu button takes 36 and the column gap 6, and the label ("Right" over
     "16 / 16") gets the remaining 107px. At 344 it gets 99, which holds the
     longest side name and its dot ("Izquierda", 74). */
  .source-card.compact-hero.compact-toolbar {
    --min-touch-target: var(--alt-touch-target, 36px);
    flex-direction: row;
    align-items: center;
    column-gap: 6px;
    height: calc(var(--min-touch-target) + 4px);
    min-height: calc(var(--min-touch-target) + 4px);
    padding: 1px 2px 1px 6px;
    overflow: visible;
  }

  /* The open menu's rows keep the full-size targets the dropdown had before
     the toolbar's buttons went to 36px. */
  .compact-toolbar :global(.overflow-dropdown) {
    --min-touch-target: 48px;
    width: max-content;
    max-width: min(340px, calc(100vw - 32px));
  }

  /* Opens from the card's own edge, not the trigger's, so the menu has the
     whole screen's width and its longest name stays on one line. */
  .source-card.compact-toolbar {
    position: relative;
  }

  .compact-toolbar :global(.overflow-menu) {
    position: static;
  }

  /* A short phone has about 300px under the cards, and the menu can hold eight
     rows. */
  @media (max-height: 660px) {
    .compact-toolbar :global(.overflow-dropdown) {
      --min-touch-target: var(--alt-touch-target, 36px);
    }

    .compact-toolbar :global(.overflow-item) {
      padding-block: 6px;
    }
  }

  .compact-toolbar .notation-stage {
    display: none;
  }

  .compact-toolbar-identity {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    column-gap: 4px;
    min-width: 0;
    color: var(--theme-text, white);
  }

  .compact-toolbar-identity strong {
    min-width: 0;
    /* Sideways only: Arabic letters reach below this tight line. */
    overflow-x: clip;
    font-size: var(--font-size-min, 14px);
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source-dot {
    grid-row: 1 / span 2;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--source-color);
    box-shadow: 0 0 10px
      color-mix(in srgb, var(--source-color) 72%, transparent);
  }

  .toolbar-step {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
    font-variant-numeric: tabular-nums;
    line-height: 1;
    white-space: nowrap;
  }

  .compact-toolbar .compact-source-tools,
  .compact-toolbar .compact-derived-indicator {
    position: static;
    flex: 0 0 auto;
    margin-left: auto;
  }

  .compact-toolbar .compact-source-tools {
    gap: 4px;
  }

  .compact-toolbar .compact-derived-indicator {
    width: auto;
    min-width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
  }

  /* The compact menu is intentionally local to its source card. Raise that
     card while the trigger/menu owns focus so adjacent controls cannot paint
     over the lower transform actions. */
  .source-card.compact-hero:focus-within {
    z-index: 30;
  }

  .compact-hero .notation-stage {
    flex: 1 1 0;
    min-height: 0;
    border-color: color-mix(
      in srgb,
      var(--source-color) 24%,
      var(--theme-stroke, transparent)
    );
    border-radius: calc(var(--settings-radius-md, 14px) - 3px);
  }

  .compact-hero .notation-scroll {
    overflow: hidden;
  }

  .compact-hero .notation-loading {
    top: 50%;
    right: auto;
    left: 50%;
    transform: translate(-50%, -50%);
  }

  .compact-hero :global(.overflow-trigger) {
    width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
    border-color: color-mix(
      in srgb,
      var(--source-color) 38%,
      var(--theme-stroke, transparent)
    );
    background: color-mix(
      in srgb,
      var(--source-color) 12%,
      var(--theme-card-bg, #161821)
    );
  }

  .compact-hero :global(.overflow-dropdown) {
    min-width: 210px;
  }

  @media (prefers-reduced-motion: reduce) {
    .row-actions,
    .notation-skeleton,
    .notation-loading .fa-spin {
      animation: none;
    }
  }

  /* A tablet (short side 600 or more) gets the law's 44px targets; the
     36px phone size is for phones. */
  @media (min-width: 600px) and (min-height: 600px) {
    .source-card.compact-hero.compact-toolbar {
      --min-touch-target: 44px;
    }
  }
</style>
