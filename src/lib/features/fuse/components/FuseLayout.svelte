<script lang="ts">
  import { flushSync, tick, untrack } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    flyFade,
    growFade,
    motionDuration,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { startMorph } from "#lib/shared/transitions/results-morph.js";
  import {
    createLayoutMotion,
    LAYOUT_MOTION_DURATION_MS,
  } from "#lib/shared/transitions/layout-flip.js";
  import { holdBackgroundFor } from "#lib/shared/background/shared/state/background-hold.svelte.js";
  import {
    BREAKPOINTS,
    LANDSCAPE_THRESHOLDS,
  } from "#lib/shared/device/domain/constants/device-constants.js";
  import { openSequenceViewer } from "#lib/shared/sequence-viewer/services/sequence-viewer-navigator.js";
  import { isSequenceOverlayOpen } from "#lib/shared/sequence-viewer/state/sequence-viewer-overlay-state.svelte.js";
  import WorkspaceShareSheet from "#lib/features/create/shared/workspace-panel/shared/components/buttons/WorkspaceShareSheet.svelte";
  import SaveToLibraryView from "#lib/features/create/shared/components/SaveToLibraryView.svelte";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import {
    createSequenceData,
    type SequenceData,
  } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    fitsFuseRecipeColumn,
    fitsFuseTallPortraitWorkspace,
    negotiateFuseColumnWidths,
  } from "../services/fuse-workspace-split";
  import { getAnimationVisibilityManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import {
    getEffectsConfigContext,
    setEffectsConfigContext,
  } from "#lib/shared/effects/state/effects-config-context.js";
  import { createEffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import { resolveFuseSideBySide } from "../services/fuse-side-by-side";
  import { fuseRowActions } from "../state/fuse-row-actions-width.svelte";
  import { fuseStageChrome } from "../state/fuse-stage-chrome.svelte";
  import { getFuseContext } from "../context/fuse-context";
  import type { FuseSettingsDestination } from "../domain/fuse-recipe-destination";
  import { fuseRecipePanel } from "../state/fuse-recipe-panel.svelte";
  import type { FuseMode } from "../state/fuse-state.svelte";
  import type { FuseSide } from "../state/fuse-shuffle-pool.svelte";
  import FusePreviewStage from "./FusePreviewStage.svelte";
  import FuseRecipeColumn from "./FuseRecipeColumn.svelte";
  import FuseSettingsDrawer from "./FuseSettingsDrawer.svelte";
  import FuseSourceCard from "./FuseSourceCard.svelte";
  import FuseEditPathScreen from "./FuseEditPathScreen.svelte";
  import FusePathBuilderDialog from "./FusePathBuilderDialog.svelte";
  import FuseWorkspaceHeader from "./FuseWorkspaceHeader.svelte";
  import FuseLinkedRuleRow from "./FuseLinkedRuleRow.svelte";

  const { state: fuseState } = getFuseContext();
  const settings = getSettings();
  // The effects the combined preview wears are the person's own, the same
  // state Construct's player and the viewer use, so a look chosen here
  // follows them out of Fuse. The preview canvases and Customize both
  // read it from this context.
  setEffectsConfigContext(
    getEffectsConfigContext() ??
      getAnimationVisibilityManager().effectsConfigState ??
      createEffectsConfigState()
  );
  let containerElement = $state<HTMLDivElement | null>(null);
  let compact = $state(true);
  let shortLandscape = $state(false);
  // A phone on its side has height for nothing but the result: the Separate |
  // Linked switch joins the controls in the column beside it instead of
  // taking a row of its own above it.
  const headerBeside = $derived(compact && shortLandscape);
  // The rule editor is a recipe destination whenever Linked is on: the rule
  // line in the header (beside the switch on a wide screen, under it on a
  // phone) opens it as its own screen or in the recipe column. Separate has no
  // rule, so a restored `pairing` destination there is retired.
  $effect(() => {
    if (fuseRecipePanel.destination !== "pairing") return;
    if (fuseRecipePanel.content !== "recipe") return;
    if (fuseState.mode === "symmetry") return;
    untrack(() => {
      fuseRecipePanel.destination = null;
      fuseRecipePanel.open = false;
    });
  });
  // The hand whose Edit path screen is open, or null for the workspace.
  let editSide = $state<FuseSide | null>(null);
  let pathBuilderOpen = $state(false);
  let pathBuilderSide = $state<FuseSide | null>(null);
  // Save opens the Save to Library panel Generate and Construct use, for the
  // result as built when Save was pressed: props, public or private, a note,
  // then Save or Cancel. Nothing is saved until that Save.
  let saveSequence = $state.raw<SequenceData | null>(null);
  let saveOpen = $state(false);
  let preparingSave = false;
  let saveReturnFocus: HTMLElement | null = null;
  let saveScreenEl = $state<HTMLDivElement | null>(null);
  // Share opens the shared share sheet over Fuse; the sequence viewer is never
  // involved. The sheet shares the fused result as built when Share was pressed.
  let shareSequence = $state.raw<SequenceData | null>(null);
  let shareOpen = $state(false);
  let resumePreviewAfterShare = false;
  // The recipe opens as its own column on a roomy desktop; narrower, a sheet.
  let fullCard = $state(false);
  let wideWorkspace = $state(false);

  const MIN_LEFT = 340; // the paths never narrower than this
  const LAPTOP_MIN_LEFT = 560;
  const WIDE_COMFORT = 720; // wide screens: what the work area wants
  const WIDE_COMFORT_CAP = 1050;
  const CANVAS_FLOOR = 560; // the result never narrower than this
  // Recipe editing is temporary and benefits from keeping all three regions in
  // view. These floors let a 1440px laptop keep the paths, result, and
  // settings side by side instead of covering the result with a drawer.
  const RECIPE_PATH_FLOOR = 330;
  const RECIPE_CANVAS_FLOOR = 548;
  const RECIPE_MIN_W = 400; // recipe column: narrow enough for a laptop...
  const RECIPE_MAX_W = 620; // ...wide enough that its editors don't stack at 4K
  const CARD_GAP = 14;
  const TALL_PORTRAIT_SPLIT_WIDTH = 520;
  const TALL_PORTRAIT_NARROW_MIN_HEIGHT = 1480;
  const TALL_PORTRAIT_SPLIT_MIN_HEIGHT = 1280;
  const TALL_PORTRAIT_MIN_ASPECT = 2.1;
  // A path's row may be this tall before its steps wrap, as a share of the
  // page, so the result keeps the biggest box. Between 96 and 150px.
  const ROW_BUDGET_SHARE = 0.16;
  const ROW_BUDGET_MIN = 96;
  const ROW_BUDGET_MAX = 150;
  const ACTIONS_FALLBACK_W = 288;

  let containerWidth = $state(0);
  let containerHeight = $state(0);
  let workspaceGridWidth = $state(0);
  let workspaceGridHeight = $state(0);
  let headerHeight = $state(0);
  let workspaceColumnGap = $state(0);
  let workspaceEl = $state<HTMLDivElement | null>(null);
  let layoutRecomposing = $state(false);
  const rowBudget = $derived(
    Math.round(
      Math.min(
        ROW_BUDGET_MAX,
        Math.max(ROW_BUDGET_MIN, containerHeight * ROW_BUDGET_SHARE)
      )
    )
  );

  // The first measured layout is a starting state, not a change: a recipe
  // panel restored open would otherwise slide in from a zero-width track on
  // every load. Held across a painted frame, not just the flush: a CSS
  // transition starts at the style recalc that sees the new track widths, so
  // the class has to still be there for that recalc.
  let layoutResolved = false;
  $effect.pre(() => {
    if ((workspaceGridWidth || containerWidth) <= 0 || layoutResolved) return;
    layoutResolved = true;
    layoutRecomposing = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        layoutRecomposing = false;
      });
    });
  });

  // Desktop shows the recipe as the workspace's own third column; everything
  // narrower keeps the sheet. The gate is arithmetic, not a breakpoint, and it
  // lives in the split service with the rest of the width negotiation — see
  // `fuseRecipeColumnFloor` for why it measures hard floors rather than
  // comfortable ones.
  const RECIPE_COLUMN_FIT = {
    recipeMinWidth: RECIPE_MIN_W,
    pathHardMinWidth: RECIPE_PATH_FLOOR,
    canvasFloor: RECIPE_CANVAS_FLOOR,
    columnGap: CARD_GAP,
  };
  // Measured against the grid's own content box, not the outer container: the
  // workspace has padding, and gating on the wider number let three columns
  // open into a grid ~40px too narrow to seat them. Every column landed on its
  // hard floor and the row still overflowed.
  const recipeColumnFits = $derived(
    fullCard &&
      fitsFuseRecipeColumn(
        workspaceGridWidth || containerWidth,
        RECIPE_COLUMN_FIT
      )
  );
  const recipeColumn = $derived(fuseRecipePanel.open && recipeColumnFits);
  // Where the recipe column fits, the save panel takes that column and the
  // result keeps playing beside it, as Create keeps the sequence beside its
  // save panel. Anywhere narrower, saving is a screen of its own over the
  // page, with the steps in the middle (Create's phone save screen).
  const saveColumn = $derived(saveOpen && recipeColumnFits);
  const saveScreen = $derived(saveOpen && !recipeColumnFits);
  const sideColumn = $derived(recipeColumn || saveColumn);
  // What the three columns are worth to each other. Each states the width it
  // wants and the width it can survive on, and any shortfall is shared between
  // all three rather than dropped on whichever one has no floor of its own —
  // see `negotiateFuseColumnWidths`.
  const columnBudget = (recipeOpen: boolean) =>
    Math.max(
      0,
      (workspaceGridWidth || containerWidth) -
        (recipeOpen ? 2 : 1) * (workspaceColumnGap || CARD_GAP)
    );

  // The two work areas want the same width as each other, and on wide screens
  // that want grows with the window: a fixed 720 left a 4K workspace looking
  // like a laptop layout with dead rail on both sides.
  const workComfort = (budget: number) =>
    wideWorkspace
      ? Math.round(
          Math.min(WIDE_COMFORT_CAP, Math.max(WIDE_COMFORT, budget * 0.3))
        )
      : containerWidth >= 1180
        ? LAPTOP_MIN_LEFT
        : MIN_LEFT;
  const settleColumnWidths = (recipeOpen: boolean) => {
    const budget = columnBudget(recipeOpen);
    const work = workComfort(budget);
    return negotiateFuseColumnWidths(budget, {
      path: {
        comfort: work,
        floor: recipeOpen ? RECIPE_PATH_FLOOR : MIN_LEFT,
      },
      canvas: {
        comfort: Math.max(CANVAS_FLOOR, work),
        floor: recipeOpen ? RECIPE_CANVAS_FLOOR : CANVAS_FLOOR,
      },
      // A recipe that always took its flat quarter of the window was not a
      // party to the negotiation at all — it simply billed the other two. It
      // now concedes with them, down to the width its editors stop fitting in.
      recipe: recipeOpen
        ? {
            comfort: Math.min(
              RECIPE_MAX_W,
              Math.max(RECIPE_MIN_W, containerWidth * 0.26)
            ),
            floor: RECIPE_MIN_W,
          }
        : { comfort: 0, floor: 0 },
    });
  };
  // Two settlements: the recipe panel has to be laid out at its open width even
  // while it is shut, so the panel can be revealed by the growing track instead
  // of sizing to it. A panel that sized to a 0→620px track would spend the
  // whole animation squished, reflowing its own contents every frame.
  const openColumnWidths = $derived(settleColumnWidths(true));
  const columnWidths = $derived(
    sideColumn ? openColumnWidths : settleColumnWidths(false)
  );
  const recipeTargetWidth = $derived(openColumnWidths.recipe);
  const recipeColumnWidth = $derived(sideColumn ? recipeTargetWidth : 0);

  // The grid track animating open is the one moment on this page where the
  // frame budget is fully spoken for, and the animated backdrop repaints a
  // viewport-sized canvas on every one of those frames. It holds its last
  // frame instead, for slightly longer than the transition so the final frame
  // — the one the eye actually lands on — is protected too.
  const RECIPE_TRANSITION_MS = 280;
  const BACKDROP_HOLD_MS = RECIPE_TRANSITION_MS + 60;
  $effect(() => {
    // Reading the width, not the boolean: the track also animates when the
    // column resizes under an open panel.
    recipeColumnWidth;
    untrack(() => holdBackgroundFor("fuse-recipe-track", BACKDROP_HOLD_MS));
  });

  // Closing the recipe collapses its track back to nothing over the same 280ms
  // the opening took, so the panel has to stay on screen for that long — wiped
  // away by its own shrinking track. Unmounting it the instant it closed left
  // those 280ms as an empty widening gap: the result card slid out over blank
  // space instead of over the panel it was replacing, which is the same pop the
  // opening was written to avoid, played backwards.
  //
  // Reopening during the collapse cancels the unmount, so a double-click on the
  // recipe button never tears the panel down and rebuilds it.
  let recipeMounted = $state(false);
  $effect(() => {
    if (recipeColumn) {
      recipeMounted = true;
      return;
    }
    const timer = setTimeout(() => {
      recipeMounted = false;
      // Deferred with the unmount rather than run at close: nulling it while
      // the panel is still visible swaps the open editor back to the settings
      // list for the length of the collapse. Guarded on the recipe actually
      // being shut, because the column also goes away when the window narrows
      // past the fit — there the recipe did not close, it moved into the sheet,
      // and it has to arrive there still showing the editor you had open.
      if (!fuseRecipePanel.open) fuseRecipePanel.destination = null;
    }, motionDuration(RECIPE_TRANSITION_MS));
    return () => clearTimeout(timer);
  });

  // The control that opened the hand settings, the rule or Customize gets
  // focus back when the panel closes, the way Edit path's does. Without it a
  // keyboard user was dropped on the page body, dozens of Tab stops from where
  // they were.
  let recipeReturnFocus: HTMLElement | null = null;

  // What gets focus back when a panel or screen closes: the control that
  // opened it, or, for a menu item, which is gone by then, the menu's own
  // button.
  function focusOpener(): HTMLElement | null {
    let active = document.activeElement;
    const menu =
      active instanceof HTMLElement ? active.closest('[role="menu"]') : null;
    if (menu) {
      active =
        menu.parentElement?.querySelector<HTMLElement>("[aria-haspopup]") ??
        active;
    }
    return active instanceof HTMLElement && active !== document.body
      ? active
      : null;
  }

  function rememberRecipeOpener(): void {
    const opener = focusOpener();
    // Opening one panel from inside another keeps the first opener.
    if (opener?.closest(".fuse-recipe-column, .customize-dock")) return;
    recipeReturnFocus = opener;
  }

  // A control outside this file can open the panel by itself (the Linked
  // badge on the stage opens the rule), so a panel that opens with no opener
  // noted takes whatever has focus at that moment.
  let recipeWasOpen = false;
  $effect(() => {
    const open = fuseRecipePanel.open;
    if (open && !recipeWasOpen && !recipeReturnFocus) rememberRecipeOpener();
    // Closed some other way than closeRecipe: forget the old opener.
    if (!open) recipeReturnFocus = null;
    recipeWasOpen = open;
  });

  // The save panel leaves the way the recipe does: it stays in its column
  // while the track closes over it, switched off so Enter and Escape are no
  // longer its.
  let saveColumnMounted = $state(false);
  $effect(() => {
    if (saveColumn) {
      saveColumnMounted = true;
      return;
    }
    const timer = setTimeout(() => {
      saveColumnMounted = false;
    }, motionDuration(RECIPE_TRANSITION_MS));
    return () => clearTimeout(timer);
  });

  function closeRecipe(): void {
    fuseRecipePanel.open = false;
    const target = recipeReturnFocus;
    recipeReturnFocus = null;
    void tick().then(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }

  // Widening past the column threshold with the sheet open closes the sheet,
  // and Drawer reports that as a close. Ignore it: the recipe did not close, it
  // moved into the column. Only a real dismissal while the sheet is the host
  // puts the recipe away.
  function dismissDrawer(): void {
    if (recipeColumn) return;
    closeRecipe();
  }

  // Read the grid's content box instead of guessing from the outer container.
  // ResizeObserver excludes padding, so this is the whole width the tracks
  // divide up — gap tracks included, which the column negotiation then spends.
  //
  // The gap is read off `row-gap` rather than `column-gap`: the seams between
  // these columns are real tracks, not a uniform gap, precisely so the recipe's
  // seam can collapse to nothing on its own, and that left `column-gap` at 0.
  // Both are the same spacing token, so the row gap still reports it.
  $effect(() => {
    const el = workspaceEl;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (contentWidth: number, contentHeight: number) => {
      const style = getComputedStyle(el);
      workspaceColumnGap =
        Number.parseFloat(style.columnGap) ||
        Number.parseFloat(style.rowGap) ||
        CARD_GAP;
      workspaceGridWidth = Math.max(0, Math.round(contentWidth));
      workspaceGridHeight = Math.max(0, Math.round(contentHeight));
    };
    const initialStyle = getComputedStyle(el);
    measure(
      el.clientWidth -
        (Number.parseFloat(initialStyle.paddingLeft) || 0) -
        (Number.parseFloat(initialStyle.paddingRight) || 0),
      el.clientHeight -
        (Number.parseFloat(initialStyle.paddingTop) || 0) -
        (Number.parseFloat(initialStyle.paddingBottom) || 0)
    );
    const ro = new ResizeObserver(([entry]) => {
      measure(entry?.contentRect.width ?? 0, entry?.contentRect.height ?? 0);
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  // The phone layout is a different interaction, not a squeezed desktop grid.
  // Measuring the tab's actual slot also handles split-screen and foldable
  // layouts where the viewport width says little about the room Fuse receives.
  $effect(() => {
    const element = containerElement;
    if (!element || typeof ResizeObserver === "undefined") return;

    const updateLayoutMode = (width: number, height: number) => {
      // A small phone on its side counts too: at 667x375 the app's rail leaves
      // Fuse 595px, and under the old 600px floor the result was stacked into
      // an 89px thumbnail between the paths' toolbar and the buttons.
      const useShortLandscape =
        width >= BREAKPOINTS.SMALL_MOBILE &&
        width > height &&
        height < LANDSCAPE_THRESHOLDS.MAX_PHONE_HEIGHT;
      const useTallPortrait = fitsFuseTallPortraitWorkspace({
        width,
        height,
        mobileMaxWidth: BREAKPOINTS.PORTRAIT_MOBILE,
        splitMinWidth: TALL_PORTRAIT_SPLIT_WIDTH,
        narrowMinHeight: TALL_PORTRAIT_NARROW_MIN_HEIGHT,
        splitMinHeight: TALL_PORTRAIT_SPLIT_MIN_HEIGHT,
        minAspectRatio: TALL_PORTRAIT_MIN_ASPECT,
      });
      compact =
        (width < BREAKPOINTS.MOBILE && !useTallPortrait) || useShortLandscape;
      shortLandscape = useShortLandscape;
      fullCard = width >= 1100 && height >= 780;
      wideWorkspace = width >= 1680 && height >= 900;
      containerWidth = width;
      containerHeight = height;
    };
    updateLayoutMode(element.clientWidth, element.clientHeight);

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width =
        entry.contentBoxSize[0]?.inlineSize ?? entry.contentRect.width;
      const height =
        entry.contentBoxSize[0]?.blockSize ?? entry.contentRect.height;
      updateLayoutMode(width, height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  });

  // On a short, wide window the stacked layout leaves the result a strip. When
  // the result would be clearly bigger with the two paths in a column beside it,
  // they move there (fuse-side-by-side.ts: arithmetic on the sizes measured, in
  // the language on screen, not a breakpoint). Phones keep their own layout.
  let rowsBeside = $state(false);
  let rowsGliding = $state(false);
  const recipeRoom = $derived(
    sideColumn ? recipeTargetWidth + (workspaceColumnGap || CARD_GAP) : 0
  );
  const sideDecision = $derived(
    compact
      ? null
      : resolveFuseSideBySide({
          width: Math.max(
            0,
            (workspaceGridWidth || containerWidth) - recipeRoom
          ),
          height: workspaceGridHeight,
          headerHeight,
          gap: workspaceColumnGap || CARD_GAP,
          chrome: fuseStageChrome,
          steps: [
            (fuseState.left.sequence?.steps.length ?? 8) + 1,
            (fuseState.right.sequence?.steps.length ?? 8) + 1,
          ],
          rowBudget,
          actionsWidth: fuseRowActions.width || ACTIONS_FALLBACK_W,
          flowWidth: fuseRowActions.flow,
          current: rowsBeside,
          // customizeOpen is declared further down; this is the same test.
          customizeDocked:
            fuseRecipePanel.open &&
            fuseRecipePanel.content === "customize" &&
            !recipeColumn,
        })
  );
  // The first layout is a starting state; only a change after it glides.
  let rowsMotionReady = false;
  $effect(() => {
    if (rowsMotionReady) return;
    if (
      !(workspaceGridHeight > 0 && fuseStageChrome.wrapWidth > 0) ||
      fuseRowActions.flow <= 0
    )
      return;
    const timer = setTimeout(() => {
      rowsMotionReady = true;
    }, 600);
    return () => clearTimeout(timer);
  });
  // Moving the paths beside the result, or back under it, is the shared layout
  // motion: the stage and each row glide from their old boxes to their new ones
  // (layout-flip.ts) instead of jumping. A view transition cannot carry it, for
  // the browser drops one when the window is being resized, which is how this
  // switch is usually reached. The workspace's own track transition steps aside
  // while it plays.
  const rowsMotion = createLayoutMotion({
    getRoot: () => workspaceEl,
    groups: ["preview", "source-left", "source-right"].map((region) => ({
      selector: `[data-fuse-layout-region="${region}"]`,
      datasetKey: "fuseLayoutRegion",
    })),
    getDuration: () => motionDuration(LAYOUT_MOTION_DURATION_MS),
  });
  $effect(() => () => rowsMotion.cancel());
  $effect(() => {
    const want = sideDecision?.sideBySide ?? false;
    untrack(() => {
      if (want === rowsBeside) return;
      if (!rowsMotionReady || !rowsMotion.capture()) {
        rowsBeside = want;
        return;
      }
      rowsGliding = true;
      flushSync(() => {
        rowsBeside = want;
      });
      const flights = rowsMotion.play();
      void Promise.allSettled(flights.map((flight) => flight.finished)).then(
        () => {
          rowsGliding = false;
        }
      );
      if (flights.length === 0) rowsGliding = false;
    });
  });
  const rowsColumnWidth = $derived(
    rowsBeside ? (sideDecision?.columnWidth ?? 0) : 0
  );
  // Beside, the two rows split the height under the header between them, so a
  // row's budget is its half of it.
  const rowHalf = $derived(
    Math.max(
      0,
      Math.floor(
        (workspaceGridHeight -
          headerHeight -
          2 * (workspaceColumnGap || CARD_GAP)) /
          2
      )
    )
  );

  // Building the result pauses the preview, as it does for Share. Coming back
  // from the viewer puts it back the way it was: a result that was playing
  // plays again.
  let resumePreviewAfterViewer = false;

  async function handleOpenViewer(): Promise<void> {
    const wasPlaying = fuseState.clockRunning;
    const sequence = await fuseState.buildFusedSequence();
    if (!sequence) return;

    try {
      openSequenceViewer(sequence, {
        source: "fuse",
        returnPath: "/app/create",
        returnLabel: t("fuse_layout_return_label"),
        initialBpm: fuseState.bpm,
      });
      resumePreviewAfterViewer = wasPlaying;
    } catch (failure) {
      fuseState.reportViewerFailure(failure);
    }
  }

  $effect(() => {
    if (isSequenceOverlayOpen()) return;
    untrack(() => {
      if (!resumePreviewAfterViewer) return;
      resumePreviewAfterViewer = false;
      if (!fuseState.clockRunning) fuseState.toggleClock();
    });
  });

  async function handleShare(): Promise<void> {
    // Building the result pauses the preview. Closing the sheet puts Fuse back
    // the way it was, so a preview that was playing plays again.
    const wasPlaying = fuseState.clockRunning;
    const sequence = await fuseState.buildFusedSequence();
    if (!sequence) return;
    resumePreviewAfterShare = wasPlaying;
    shareSequence = sequence;
    shareOpen = true;
  }

  function closeShare(): void {
    shareOpen = false;
    if (resumePreviewAfterShare && !fuseState.clockRunning) {
      fuseState.toggleClock();
    }
    resumePreviewAfterShare = false;
  }

  async function handleSaveResult(): Promise<void> {
    if (saveOpen || preparingSave) return;
    preparingSave = true;
    const opener = focusOpener();
    try {
      const sequence = await fuseState.buildFusedSequence();
      if (!sequence) return;
      saveSequence = createSequenceData({
        ...sequence,
        intendedProp: {
          leftPropType: settings.leftPropType ?? PropType.STAFF,
          rightPropType: settings.rightPropType ?? PropType.STAFF,
          catDogMode: settings.catDogMode ?? false,
        },
      });
      saveReturnFocus = opener;
      // The panel takes the recipe's place, as Create's save view takes the
      // tools' place.
      fuseRecipePanel.open = false;
      saveOpen = true;
      // The save screen covers the page and makes it inert, which would drop
      // focus to the document: it goes to the screen instead.
      if (saveScreen) {
        await tick();
        saveScreenEl?.focus({ preventScroll: true });
      }
    } finally {
      preparingSave = false;
    }
  }

  function closeSave(): void {
    saveOpen = false;
    const target = saveReturnFocus;
    saveReturnFocus = null;
    void tick().then(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }

  const saveWord = $derived(
    saveSequence?.word || saveSequence?.name || "Fused LOOP"
  );

  // The control that opened the edit screen gets focus back when it closes,
  // once the workspace is no longer inert.
  let editReturnFocus: HTMLElement | null = null;

  function openEditPath(side: FuseSide): void {
    editReturnFocus = focusOpener();
    editSide = side;
  }

  function closeEditPath(): void {
    editSide = null;
    const target = editReturnFocus;
    editReturnFocus = null;
    void tick().then(() => {
      if (target?.isConnected) target.focus();
    });
  }

  let pathBuilderReturnFocus: HTMLElement | null = null;

  function openPathBuilder(side: FuseSide): void {
    pathBuilderReturnFocus = focusOpener();
    pathBuilderSide = side;
    pathBuilderOpen = true;
  }

  function closePathBuilder(): void {
    pathBuilderOpen = false;
    pathBuilderSide = null;
    const target = pathBuilderReturnFocus;
    pathBuilderReturnFocus = null;
    void tick().then(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }

  function openSettings(
    destination: FuseSettingsDestination,
    side?: FuseSide
  ): void {
    if (side) fuseRecipePanel.side = side;
    rememberRecipeOpener();
    fuseRecipePanel.content = "recipe";
    fuseRecipePanel.destination = destination;
    fuseRecipePanel.open = true;
  }

  // On a wide workspace Customize opens in the hand settings' column, in
  // place of them. Where that column does not fit it docks under the result
  // instead of arriving as a sheet over it, so the result stays in view while
  // it is changed. Pressed again while it is showing, the button puts it away.
  const customizeOpen = $derived(
    fuseRecipePanel.open && fuseRecipePanel.content === "customize"
  );
  // On a short laptop the two paths under the result left the stage a strip
  // (1280x600, the height a 720p screen leaves the page): Customize docked in
  // it showed its tabs and a cut-off row of effects beside a thumbnail. While
  // Customize is docked there, the paths step aside and the stage takes the
  // height; Done brings them back. Decided on the rows' height as last shown,
  // so hiding them does not undo the decision.
  const STAGE_DOCK_MIN_PX = 420; // heading, tabs and four rows of effects
  let rowsHeight = $state(0);
  $effect(() => {
    const el = workspaceEl;
    if (!el || compact || typeof ResizeObserver === "undefined") return;
    const rows = [
      ...el.querySelectorAll<HTMLElement>(
        ':scope > [data-fuse-layout-region^="source-"]'
      ),
    ];
    if (rows.length === 0) return;
    const measure = () => {
      const total = rows.reduce((sum, row) => sum + row.offsetHeight, 0);
      // Stepped aside they measure 0; keep the height they were shown at.
      if (total > 0) rowsHeight = total;
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const row of rows) observer.observe(row);
    return () => observer.disconnect();
  });
  const rowsAside = $derived(
    !compact &&
      customizeOpen &&
      !recipeColumn &&
      !rowsBeside &&
      rowsHeight > 0 &&
      workspaceGridHeight -
        headerHeight -
        rowsHeight -
        3 * (workspaceColumnGap || CARD_GAP) <
        STAGE_DOCK_MIN_PX
  );
  // Where Customize has no column it docks inside the preview stage, and the
  // stage recomposes: the solos give way, the result grows and the button row
  // becomes the dock. A view transition carries the result, its frame and that
  // slot from one arrangement to the other (names in FusePreviewStage), the
  // way the Browse filter pane moves. The column has its own width transition.
  // Resolves once the new arrangement is in the page, so focus can follow it.
  function toggleCustomize(): Promise<void> {
    const docking = customizeOpen ? !recipeColumn : !recipeColumnFits;
    const apply = () => {
      if (customizeOpen) {
        // Customize's own button closed it, or the dock's Done, which puts
        // focus back on that button itself.
        fuseRecipePanel.open = false;
        recipeReturnFocus = null;
        return;
      }
      rememberRecipeOpener();
      fuseRecipePanel.content = "customize";
      fuseRecipePanel.open = true;
    };
    if (!docking || typeof document === "undefined") {
      apply();
      return Promise.resolve();
    }
    const root = document.documentElement;
    root.classList.add("fuse-customize-motion");
    const transition = startMorph(apply);
    if (!transition) {
      root.classList.remove("fuse-customize-motion");
      return Promise.resolve();
    }
    void transition.finished
      .catch(() => {})
      .finally(() => root.classList.remove("fuse-customize-motion"));
    return transition.updateCallbackDone.catch(() => {});
  }

  // Each hand's gear opens that hand's settings for new paths, on the list,
  // so the panel always says whose settings these are before anything else.
  function openHandSettings(side: FuseSide): void {
    openSettings(null, side);
  }

  function changeMode(mode: FuseMode): void {
    fuseState.setMode(mode);
  }
</script>

<div class="fuse-container" bind:this={containerElement}>
  <div
    class="fuse-workspace themed-scrollbar"
    bind:this={workspaceEl}
    inert={editSide !== null || saveScreen}
    class:compact-workspace={compact}
    class:header-beside={headerBeside}
    class:short-landscape-workspace={shortLandscape}
    class:full-card-workspace={fullCard}
    class:wide-workspace={wideWorkspace}
    class:recipe-workspace={sideColumn}
    class:layout-recomposing={layoutRecomposing}
    class:rows-beside={rowsBeside && rowsColumnWidth > 0}
    class:rows-gliding={rowsGliding}
    class:rows-aside={rowsAside}
    style:--fuse-rows-w={`${rowsColumnWidth}px`}
    style:--fuse-rows-gap={rowsColumnWidth > 0
      ? `${workspaceColumnGap || CARD_GAP}px`
      : "0px"}
    style:--fuse-recipe-w={`${recipeColumnWidth}px`}
    style:--fuse-recipe-open-w={`${recipeTargetWidth}px`}
    aria-busy={fuseState.isLoadingLength ||
      fuseState.pendingSide !== null ||
      fuseState.isFusing}
  >
    {#snippet modeHeader(bare: boolean)}
      <FuseWorkspaceHeader
        onModeChange={changeMode}
        onOpenRule={() => openSettings("pairing")}
        {compact}
        {bare}
      />
      {#if compact && fuseState.mode === "symmetry"}
        <!-- A phone has no room beside the switch: the rule is one summary row
             under it that drills into the rule editor. -->
        <div transition:growFade>
          <FuseLinkedRuleRow onOpen={() => openSettings("pairing")} />
        </div>
      {/if}
    {/snippet}
    {#snippet besideModeHeader()}
      {@render modeHeader(true)}
    {/snippet}
    {#if !headerBeside}
      <div class="fuse-header-region" bind:clientHeight={headerHeight}>
        {@render modeHeader(false)}
      </div>
    {/if}
    {#if saveColumnMounted && saveSequence}
      <aside
        class="fuse-save-column"
        aria-label={t("create_review_add_to_gallery")}
        inert={!saveColumn}
      >
        <SaveToLibraryView
          sequence={saveSequence}
          word={saveWord}
          analyticsSource="fuse"
          open={saveColumn}
          onClose={closeSave}
        />
      </aside>
    {:else if recipeMounted && fullCard}
      <FuseRecipeColumn
        bind:destination={fuseRecipePanel.destination}
        onClose={closeRecipe}
      />
    {/if}
    <FusePreviewStage
      onOpenViewer={handleOpenViewer}
      onShare={handleShare}
      onSave={handleSaveResult}
      onBuildPath={openPathBuilder}
      onEditPath={openEditPath}
      onOpenSettings={openHandSettings}
      onToggleCustomize={toggleCustomize}
      {customizeOpen}
      customizeDocked={customizeOpen && !recipeColumn}
      {compact}
      sideControls={shortLandscape}
      sideHeader={headerBeside ? besideModeHeader : undefined}
    />
    {#if !compact}
      <!-- The stage is first and takes the height the two paths leave; each
           path is one row under it. -->
      <FuseSourceCard
        side="left"
        rowBudget={rowsBeside ? rowHalf : rowBudget}
        column={rowsBeside}
        onBuildPath={openPathBuilder}
        onEditPath={openEditPath}
        onOpenSettings={openHandSettings}
      />
      <FuseSourceCard
        side="right"
        rowBudget={rowsBeside ? rowHalf : rowBudget}
        column={rowsBeside}
        onBuildPath={openPathBuilder}
        onEditPath={openEditPath}
        onOpenSettings={openHandSettings}
      />
    {/if}
  </div>

  <FuseSettingsDrawer
    isOpen={fuseRecipePanel.open &&
      fuseRecipePanel.content === "recipe" &&
      !recipeColumn &&
      editSide === null}
    bind:destination={fuseRecipePanel.destination}
    onDismiss={dismissDrawer}
  />
  {#if saveScreen && saveSequence}
    <div
      class="fuse-save-screen"
      bind:this={saveScreenEl}
      tabindex="-1"
      transition:flyFade={{ y: 14, duration: DURATION.normal }}
    >
      <SaveToLibraryView
        sequence={saveSequence}
        word={saveWord}
        analyticsSource="fuse"
        screen
        onClose={closeSave}
      />
    </div>
  {/if}
  {#if editSide}
    <FuseEditPathScreen side={editSide} onClose={closeEditPath} />
  {/if}
  <FusePathBuilderDialog
    bind:isOpen={pathBuilderOpen}
    side={pathBuilderSide}
    desktopModal={fullCard}
    onClose={closePathBuilder}
  />
  <WorkspaceShareSheet
    isOpen={shareOpen}
    sequence={shareSequence}
    bpm={fuseState.bpm}
    onClose={closeShare}
  />
</div>

<style>
  .fuse-container {
    --min-touch-target: 48px;
    /* The page's one loud button: the orange Open viewer used to wear. It now
       belongs to Regenerate (a phone's New Left / New Right), and Open viewer
       steps back to the secondary tier. */
    --fuse-accent-fill: linear-gradient(135deg, #f59e0b, #fb923c 50%, #f47d20);
    --fuse-accent-text: #0b0b0f;
    --fuse-accent-shadow: 0 4px 12px rgba(234, 88, 12, 0.28);
    --fuse-accent-shadow-hover: 0 6px 16px rgba(234, 88, 12, 0.38);
    container: fuse / size;
    /* The Edit path screen covers the workspace from inside this box. */
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background:
      radial-gradient(
        circle at 72% 42%,
        color-mix(in srgb, var(--semantic-warning, #f97316) 5%, transparent),
        transparent 38%
      ),
      var(--theme-page-bg, transparent);
  }

  /* The save panel in the recipe's column, pinned to the column's open width
     so the growing track reveals a laid-out panel (see FuseRecipeColumn). */
  .fuse-save-column {
    position: relative;
    isolation: isolate;
    grid-area: recipe;
    display: flex;
    justify-content: flex-end;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: var(--settings-radius-lg, 20px);
    background: var(--theme-panel-bg, rgba(20, 20, 28, 0.92));
  }

  .fuse-save-column > :global(.save-view) {
    flex: 0 0 auto;
    width: var(--fuse-recipe-open-w, 100%);
    min-width: 0;
    height: 100%;
  }

  /* Narrower than the column fits, saving covers the page from inside this
     box, like the Edit path screen: opaque, the workspace inert beneath. */
  .fuse-save-screen {
    position: absolute;
    z-index: 20;
    inset: 0;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background:
      linear-gradient(var(--theme-panel-bg), var(--theme-panel-bg)),
      color-mix(in srgb, var(--theme-text) 6%, black);
  }

  .fuse-save-screen:focus {
    outline: none;
  }

  .fuse-save-screen > :global(.save-view) {
    flex: 1 1 auto;
    min-height: 0;
  }

  .fuse-header-region {
    grid-area: header;
    display: flex;
    flex-direction: column;
    gap: var(--fuse-col-gap);
    min-width: 0;
  }

  /* Layout B: the header, the result as the big stage, then one row for each
     path. The recipe, when it fits, is a column on the right that the other
     three give way to. The page never scrolls. */
  .fuse-workspace {
    --fuse-col-gap: clamp(8px, 1.2cqw, 14px);
    display: grid;
    grid-template-columns:
      minmax(0, 1fr) var(--fuse-rows-gap, 0px) var(--fuse-rows-w, 0px)
      var(--fuse-recipe-seam, 0px) var(--fuse-recipe-w, 0px);
    grid-template-rows: auto minmax(0, 1fr) auto auto;
    grid-template-areas:
      "header header header header header"
      "preview . . . recipe"
      "left . . . recipe"
      "right . . . recipe";
    column-gap: 0;
    row-gap: var(--fuse-col-gap);
    align-content: stretch;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    padding: clamp(10px, 2.5cqw, 20px);
    overflow: hidden;
    transition: grid-template-columns var(--duration-emphasis)
      var(--ease-out, var(--ease-out));
  }

  .fuse-workspace.recipe-workspace {
    --fuse-recipe-seam: var(--fuse-col-gap);
  }

  .fuse-workspace.layout-recomposing {
    transition: none;
  }

  /* A short, wide window: the result takes the left column at the height that
     is left, and the two paths stack in a column beside it, each in its half.
     The column's width is the layout script's (fuse-side-by-side.ts). */
  .fuse-workspace.rows-beside {
    grid-template-rows: auto minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      "header header header header header"
      "preview . left . recipe"
      "preview . right . recipe";
  }

  /* Customize docked on a short laptop: the paths step aside and the result's
     stage takes their height (rowsAside). */
  .fuse-workspace.rows-aside {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "header header header header header"
      "preview . . . recipe";
  }

  .fuse-workspace.rows-aside > :global([data-fuse-layout-region^="source-"]) {
    display: none;
  }

  .fuse-workspace.rows-gliding {
    transition: none;
  }

  /* A phone on its side: the switch sits in the column of controls beside the
     result (FusePreviewStage), and the result takes the whole height. */
  .fuse-workspace.compact-workspace.header-beside {
    grid-template-rows: minmax(0, 1fr);
    grid-template-areas: "preview";
  }

  /* The phone keeps its own arrangement: the switch, then the result with the
     two paths' toolbar inside its stage. */
  .fuse-workspace.compact-workspace {
    --fuse-col-gap: var(--settings-spacing-sm, 8px);
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "header"
      "preview";
    gap: var(--fuse-col-gap);
    padding: var(--settings-spacing-sm, 8px);
    transition: none;
  }

  @container fuse (min-width: 1680px) and (min-height: 900px) {
    .fuse-workspace {
      --min-touch-target: 48px;
      --fuse-col-gap: 18px;
      padding: 24px;
    }
  }

  @container fuse (min-width: 2600px) and (min-height: 1400px) {
    .fuse-workspace {
      --fuse-col-gap: 24px;
      padding: 32px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .fuse-workspace {
      transition: none;
    }

    .fuse-container {
      scroll-behavior: auto;
    }
  }
</style>
