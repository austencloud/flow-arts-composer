<!--
  SequenceActionsPanel.svelte

  Panel for sequence-wide operations: transforms, patterns, extend.
  Individual beat editing (turns, rotation) is handled by StepEditorPanel.
-->
<script lang="ts">
  import { isConstructWorkbench } from "#lib/features/create/shared/services/construct-workbench.js";
  import { getLocale, t, tDynamic } from "#lib/shared/i18n/i18n.svelte.js";
  import { getExtensionFlowCoordinator } from "#lib/features/create/shared/get-extension-flow-coordinator.js";
  import { copyToClipboard } from "#lib/features/create/shared/services/sequence-json-exporter.js";
  import * as sequenceTransferHandlerModule from "#lib/features/create/shared/services/sequence-transfer-handler.js";
  import * as subDrawerStatePersisterModule from "#lib/features/create/shared/services/sub-drawer-state-persister.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import type { ExtensionAnalysis } from "../../services/sequence-extender";
  import type { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
  import type { Letter } from "#lib/shared/foundation/domain/models/letter.js";
  import { UndoOperationType } from "../../services/undo-manager";
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { BREAKPOINTS } from "#lib/shared/device/domain/constants/device-constants.js";
  import { getCreateModuleContext } from "../../context/create-module-context";
  import { toast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import {
    isAdmin,
    authState,
  } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { authDrawerState } from "#lib/shared/auth/state/auth-drawer-state.svelte.js";
  import type { AuthNudgeTrigger } from "#lib/shared/auth/domain/auth-nudge-trigger.js";
  import { resolveAccessTier } from "#lib/shared/auth/domain/access-tier.js";
  import { isPremiumOrAbove } from "#lib/shared/auth/domain/models/user-role.js";
  import { createSequenceActionsPanelState } from "../../state/sequence-actions-panel-state.svelte";
  import { createSequenceActionsOrchestrator } from "../../services/sequence-actions-orchestrator";
  import { flyFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";

  import CreatePanelDrawer from "../CreatePanelDrawer.svelte";
  import SequencePreviewDialog from "./SequencePreviewDialog.svelte";
  import SequenceTransformActions from "#lib/shared/create/components/SequenceTransformActions.svelte";
  import TransformHelpOverlay from "../transform-help/TransformHelpOverlay.svelte";
  import TransformDetailModal from "../transform-help/TransformDetailModal.svelte";
  import TurnPatternView from "./TurnPatternView.svelte";

  import type { ActionHelpId } from "../../domain/transforms/transform-help-content";
  import DirectionView from "./DirectionView.svelte";
  import type { DirectionDrillRoute } from "./direction-drill-route";
  import DurationPatternView from "./DurationPatternView.svelte";
  import ExtendView from "./ExtendView.svelte";
  import StepGridSection from "./StepGridSection.svelte";
  import { sequenceGridJoin } from "#lib/shared/grid-join/sequence-grid-join.js";
  import GridJoinSection from "#lib/shared/grid-join/GridJoinSection.svelte";
  import { tryGetGridJoinContext } from "#lib/shared/grid-join/grid-join-controller.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import FirstStepConfirmDialog from "./FirstStepConfirmDialog.svelte";
  import HandSelector from "./HandSelector.svelte";
  import MobileHandSelector from "./MobileHandSelector.svelte";
  import MobileActionToolbar from "./MobileActionToolbar.svelte";
  import ShareButton from "../../workspace-panel/shared/components/buttons/ShareButton.svelte";
  import {
    fittedToolPanelHeight,
    getSequenceActionsPanelHeight,
  } from "./sequence-actions-panel-height";
  import { sequenceActionsFit } from "./sequence-actions-fit.svelte";
  import { openSequenceViewer } from "#lib/shared/sequence-viewer/services/sequence-viewer-navigator.js";
  import { getReturnContext } from "#lib/shared/coordinators/sequence-handoff.svelte.js";

  interface Props {
    show: boolean;
    onClose?: () => void;
    /** Deterministic entry points used by the isolated responsive review route. */
    initialSubView?:
      | "turnPattern"
      | "duration"
      | "rotation"
      | "extend"
      | "gridJoin"
      | null;
    initialDirectionRoute?: DirectionDrillRoute;
    initialRotationMode?: "apply" | "save";
    initialActionCategory?: "transform" | "patterns" | "grid" | "edit";
    initialExtensionAnalysis?: ExtensionAnalysis | null;
    initialHelpAction?: ActionHelpId | null;
    persistReviewState?: boolean;
  }

  let {
    show,
    onClose,
    initialSubView = null,
    initialDirectionRoute = "hub",
    initialRotationMode = "apply",
    initialActionCategory,
    initialExtensionAnalysis = null,
    initialHelpAction = null,
    persistReviewState = true,
  }: Props = $props();

  // Context and state
  const ctx = getCreateModuleContext();
  const { CreateModuleState, panelState, layout } = ctx;
  // Use $derived.by() to ensure reactive property tracking through function calls
  const activeSequenceState = $derived.by(() =>
    CreateModuleState.getActiveTabSequenceState()
  );
  const sequence = $derived.by(() => activeSequenceState.currentSequence);
  const hasSequence = $derived.by(() => activeSequenceState.hasSequence());
  const isInConstructTab = $derived(
    isConstructWorkbench(navigationState.currentCreateMode)
  );
  const isSideBySideLayout = $derived(layout.shouldUseSideBySideLayout);

  // Track viewport width reactively for compact mode detection
  let viewportWidth = $state(
    typeof window !== "undefined" ? window.innerWidth : 1000
  );
  let viewportHeight = $state(
    typeof window !== "undefined" ? window.innerHeight : 800
  );

  // Swap is disabled when only one hand is selected (swap requires both hands)
  const isSwapDisabled = $derived(panelState.targetHand !== "both");

  $effect(() => {
    if (typeof window === "undefined") return;
    viewportWidth = window.innerWidth; // Update on mount
    viewportHeight = window.innerHeight;
    const handleResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  });

  const isMobileLayout = $derived(!isSideBySideLayout);
  // The compact phone Assemble rail keeps one quiet row, so Share lives here
  // instead.
  const showHeaderShare = $derived(
    panelState.isWorkspaceRailCompact && hasSequence && !!sequence
  );

  // Keep the sequence visible above the actions whenever the workspace and
  // controls are stacked. Phone-sized layouts still use the compact toolbar,
  // but the drawer only replaces the controls at the bottom of the screen.
  const useWorkspaceContextLayout = $derived(!isSideBySideLayout);

  // Compact mode for mobile portrait - horizontal icon+text layout
  // Applies to most mobile widths, disabled at tablet/desktop widths
  const useCompactMode = $derived(
    !isSideBySideLayout && viewportWidth < BREAKPOINTS.PORTRAIT_MOBILE
  );

  // The desktop grid sizes its tiles from this box (see `fitBox` on
  // SequenceTransformActions). Both bindings are the padded client box, so
  // the 12px padding on each side comes off here. The client height is an
  // integer rounded down while the content can be a fraction taller, so one
  // pixel of slack keeps a fitted stack from showing a scrollbar.
  const CONTROLS_PADDING = 12;
  let controlsWidth = $state(0);
  let controlsHeight = $state(0);
  const controlsFitBox = $derived({
    width: controlsWidth - CONTROLS_PADDING * 2,
    height: controlsHeight - CONTROLS_PADDING * 2 - 1,
  });

  const basePanelHeight = $derived(
    panelState.navigationBarHeight + panelState.toolPanelHeight
  );

  // Services
  const hapticService = getHapticFeedback();
  const extensionFlowCoordinator = getExtensionFlowCoordinator();
  const subDrawerPersister = subDrawerStatePersisterModule;
  const transferHandler = sequenceTransferHandlerModule;

  const viewState = createSequenceActionsPanelState({
    initialSubView,
    initialDirectionRoute,
    initialExtensionAnalysis,
    initialHelpAction,
  });
  const actionOrchestrator = createSequenceActionsOrchestrator({
    getSequenceState: () => activeSequenceState,
    getTargetHand: () => panelState.targetHand,
    hapticService,
    pushUndoSnapshot: (type, sourceState) =>
      CreateModuleState.pushUndoSnapshotForSequenceState(type, sourceState),
    executeTransformAction: (action, options) => {
      const dispatcher = ctx.getSequenceTransformActions();
      return dispatcher
        ? dispatcher.execute(action, options)
        : Promise.resolve({
            status: "unavailable" as const,
            message: "Sequence actions are still loading",
          });
    },
    busyState: viewState,
    extensionFlowCoordinator,
    finishShiftStart: () => {
      panelState.exitShiftStartMode();
      viewState.finishShiftStart();
    },
    copySequenceJson: copyToClipboard,
  });

  // The drawer owns layout and DOM effects. The state owner handles all panel
  // navigation, transient extension data, dialogs, and operation guards.
  let isOpen = $state(false);
  const isTransforming = $derived(viewState.isTransforming);
  const isExtending = $derived(viewState.isExtending);
  const helpMode = $derived(viewState.helpMode);
  const selectedTransform = $derived(viewState.selectedTransform);
  const helpEntry = $derived(viewState.helpEntry);
  const subView = $derived(viewState.subView);
  const directionRoute = $derived(viewState.directionRoute);
  const extensionAnalysis = $derived(viewState.extensionAnalysis);
  const circularizationOptions = $derived(viewState.circularizationOptions);
  const directUnavailableReason = $derived(viewState.directUnavailableReason);
  const pendingSequenceTransfer = $derived(viewState.pendingSequenceTransfer);
  const showShiftConfirmDialog = $derived(viewState.showShiftConfirmDialog);
  const pendingShiftStepNumber = $derived(viewState.pendingShiftStepNumber);

  // The root actions keep the exact workspace-controls footprint. A deeper
  // task earns one more control row, but never at the cost of hiding the
  // sequence that the task is editing.
  const panelHeight = $derived.by(() => {
    return getSequenceActionsPanelHeight({
      basePanelHeight,
      viewportHeight,
      workspaceContext: useWorkspaceContextLayout,
      hasDrilldown: subView !== null,
    });
  });

  // Above the workspace the root actions are two rows of tiles, and the
  // drawer copied the option picker's height, so a tall stacked screen left
  // empty drawer under them while the step grid stayed squeezed. While the
  // root actions show, the layout shrinks the tool panel until the drawer
  // body fits them, and the step grid takes the rest. A drill-down drops the
  // fit and gets its usual height back.
  let rootHeaderHeight = $state(0);
  let rootToolbarHeight = $state(0);

  // The root header's title steps aside when the row has no room for it
  // beside Back and the actions in this language (Russian at 844 x 390 ran it
  // under Help). The width rules below still decide where it shows at all;
  // this only keeps it from colliding. The title keeps its own width while
  // set aside (see .panel-title.no-room), so the check reads the same either way.
  let rootHeaderEl = $state<HTMLElement | null>(null);
  let rootTitleEl = $state<HTMLElement | null>(null);
  let rootTitleNoRoom = $state(false);
  $effect(() => {
    const header = rootHeaderEl;
    const title = rootTitleEl;
    if (!header || !title || typeof ResizeObserver === "undefined") return;
    void getLocale();
    void showHeaderShare;
    void isMobileLayout;
    const measure = () => {
      const style = getComputedStyle(header);
      const inner =
        header.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      const gap = parseFloat(style.columnGap) || 0;
      const shown = [...header.children].filter(
        (child) => (child as HTMLElement).offsetWidth > 0
      ) as HTMLElement[];
      let used = gap * Math.max(0, shown.length - 1);
      for (const child of shown) {
        if (child.contains(title)) {
          const lead = [...child.children].filter(
            (part) => part !== title && (part as HTMLElement).offsetWidth > 0
          ) as HTMLElement[];
          const leadGap = parseFloat(getComputedStyle(child).columnGap) || 0;
          // A squeezed button reports its squeezed box; its content is its width.
          for (const part of lead) {
            used += Math.max(part.offsetWidth, part.scrollWidth);
          }
          if (getComputedStyle(title).display !== "none") {
            used +=
              Math.max(title.offsetWidth, title.scrollWidth) +
              leadGap * lead.length;
          }
        } else {
          used += child.offsetWidth;
        }
      }
      rootTitleNoRoom = used > inner + 0.5;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    measure();
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  });
  const fittedHeight = $derived(
    isOpen && useWorkspaceContextLayout && subView === null
      ? fittedToolPanelHeight({
          contentHeight:
            rootHeaderHeight > 0 && rootToolbarHeight > 0
              ? rootHeaderHeight + rootToolbarHeight
              : 0,
          navigationBarHeight: panelState.navigationBarHeight,
        })
      : 0
  );
  $effect(() => {
    sequenceActionsFit.set(fittedHeight);
  });
  $effect(() => () => sequenceActionsFit.set(0));

  const subViewTitle = $derived(viewState.subViewTitle);
  const backLabel = $derived(viewState.backLabel);
  const subViewSubtitle = $derived(viewState.subViewSubtitle);

  // This follows the same one-layer drill motion as SettingsDrillPanel. An
  // outgoing transition would leave the old board interactive underneath the
  // new one, so the old board exits synchronously and only the arriving board
  // moves. That makes push and back exact counterparts.
  let reducedMotion = $state(
    typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  $effect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
    };
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  });

  const NAV_TRAVEL = 30;
  const navEnterX = $derived(NAV_TRAVEL * viewState.navDirection);
  const navDuration = $derived(reducedMotion ? 0 : DURATION.normal);
  const navigationKey = $derived(
    subView === "rotation"
      ? `${subView}:${directionRoute}`
      : (subView ?? "root")
  );

  // Auto-save active sub-drawer to sessionStorage
  // Only clears if restoration is complete (prevents clearing saved state on mount)
  $effect(() => {
    if (!subDrawerPersister || !persistReviewState) return;

    const activeDrawer = viewState.getPersistedSubDrawer();

    if (activeDrawer) {
      subDrawerPersister.setActiveSubDrawer(activeDrawer);
    } else if (viewState.restorationComplete) {
      // Only clear if restoration is done - prevents clearing on initial mount
      subDrawerPersister.clearSubDrawer();
    }
  });

  // Shift start mode uses panelState for cross-component coordination
  const isShiftStartMode = $derived(panelState.isShiftStartMode);

  // Sync isOpen with show prop, reset restore flag on close
  $effect(() => {
    isOpen = show;
    if (!show) {
      viewState.resetRestorationOnClose();
    }
  });

  // Keyboard focus. The drawer can't use its focus trap: that makes the whole
  // workspace inert (a step click must still reach the grid and swap in the
  // step editor), and its document-wide Tab handler would pull focus out of
  // the help and confirm dialogs, which render outside the drawer. So Tab
  // wraps here, on the drawer itself, and closing from inside the panel
  // hands focus back to whatever opened it, normally the Actions button.
  // A close caused by picking a step leaves focus on that step.
  let panelElement = $state<HTMLElement | null>(null);
  let openedFrom: HTMLElement | null = null;
  let wasOpen = false;

  function drawerOf(element: HTMLElement | null): HTMLElement | null {
    return element?.closest<HTMLElement>('[role="dialog"]') ?? null;
  }

  function tabStopsIn(container: HTMLElement): HTMLElement[] {
    return Array.from(
      container.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => {
      if (element.tabIndex < 0 || element.closest("[inert]")) return false;
      return (
        getComputedStyle(element).visibility !== "hidden" &&
        element.getClientRects().length > 0
      );
    });
  }

  $effect(() => {
    const drawer = isOpen ? drawerOf(panelElement) : null;
    if (!drawer) return;
    const wrapTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) return;
      const stops = tabStopsIn(drawer);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === drawer)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    drawer.addEventListener("keydown", wrapTab);
    return () => drawer.removeEventListener("keydown", wrapTab);
  });

  $effect(() => {
    const open = isOpen;
    if (open && !wasOpen) {
      const active = document.activeElement;
      openedFrom =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    } else if (!open && wasOpen) {
      returnFocusAfterClose(drawerOf(panelElement));
    }
    wasOpen = open;
  });

  function returnFocusAfterClose(drawer: HTMLElement | null) {
    const target = openedFrom?.isConnected
      ? openedFrom
      : document.querySelector<HTMLElement>(
          '[data-testid="sequence-actions-button"]'
        );
    openedFrom = null;
    const focusLeftThePanel = () => {
      const active = document.activeElement;
      return (
        !!active &&
        active !== document.body &&
        !(drawer?.contains(active) ?? false)
      );
    };
    if (!target || focusLeftThePanel()) return;
    // After the close settles: the workspace buttons it hid are back.
    setTimeout(() => {
      if (!focusLeftThePanel()) target.focus();
    }, 0);
  }

  // The workspace controls intentionally float above ordinary drawers. In the
  // context-preserving layout they are not relevant, so hide them while the
  // lower actions surface is open and restore them on close or resize.
  const workspaceContextBodyClass = "sequence-actions-workspace-context";
  $effect(() => {
    if (typeof document === "undefined") return;

    if (isOpen && useWorkspaceContextLayout) {
      document.body.classList.add(workspaceContextBodyClass);
    } else {
      document.body.classList.remove(workspaceContextBodyClass);
    }

    return () => document.body.classList.remove(workspaceContextBodyClass);
  });

  // Beat selection state (for displaying in beat grid)
  const selectedStepNumber = $derived.by(
    () => activeSequenceState.selectedStepNumber
  );
  const hasSelection = $derived(selectedStepNumber !== null);

  // Extension availability - check if sequence can be extended
  const canExtend = $derived.by(() => {
    if (!sequence || !extensionFlowCoordinator) return false;
    return extensionFlowCoordinator.canExtend(sequence);
  });

  // Shift start availability - need at least 2 steps
  const canShiftStart = $derived(
    !!(sequence && sequence.steps && sequence.steps.length >= 2)
  );

  // Note: Services are resolved at module scope from ITI container

  // Restore sub-drawer state when panel opens.
  // Opens the sub-drawer immediately so user goes straight to
  // Duration/Extend/Turns/Rotation without seeing the actions grid first.
  $effect(() => {
    if (!persistReviewState) {
      viewState.skipRestoration();
      return;
    }
    if (isOpen && !viewState.hasRestoredSubView && subDrawerPersister) {
      const restoredSubDrawer = subDrawerPersister.getActiveSubDrawer();
      const restoreEffect = viewState.restoreSubView(restoredSubDrawer);
      if (restoreEffect === "enter-duration-preview") {
        // Restore must run the same entry side effects as handleDuration():
        // without an active preview session, DurationPatternView's onPreview
        // no-ops and pattern changes silently don't show on the timeline
        // until the user backs out and re-enters.
        if (isSideBySideLayout && sequence) {
          panelState.enterDurationPreviewMode(sequence);
        }
      } else if (restoreEffect === "start-extend-flow") {
        // Extend is transient and never auto-persisted (see auto-save effect),
        // so a stored "extend" only comes from a direct persisted launch.
        // Recompute the analysis against the CURRENT sequence instead of
        // restoring a stale empty view. handleExtend
        // sets subView="extend" on success, or leaves the actions grid showing
        // (subView stays null) when the sequence isn't extendable.
        void handleExtend();
      }
    }
  });

  // The Grid group changes the sequence's join through Create's controller,
  // which records each change as an undoable edit. Hosts without one (the
  // review route) get no Grid tile.
  const gridJoinController = tryGetGridJoinContext();
  const gridJoinPictograph = $derived(
    sequence?.startPlacement ?? sequence?.startingPlacement ?? null
  );
  const gridJoinPropTypes = $derived.by(() => {
    const settings = getSettings();
    return {
      left: settings.leftPropType ?? settings.propType,
      right: settings.rightPropType ?? settings.propType,
    };
  });
  const handleGridJoin = $derived(
    gridJoinController
      ? () => {
          hapticService?.trigger("selection");
          viewState.openGridJoin();
        }
      : undefined
  );

  const handleMirror = actionOrchestrator.mirror;
  const handleSwap = actionOrchestrator.swap;
  const handleRewind = actionOrchestrator.rewind;
  const handleFlip = actionOrchestrator.flip;
  const handleInvert = actionOrchestrator.invert;
  const handleRotateCW = actionOrchestrator.rotateClockwise;
  const handleRotateCCW = actionOrchestrator.rotateCounterclockwise;

  function handlePreview() {
    if (!sequence) return;
    hapticService?.trigger("selection");
    handleClose();
    const { returnPath, returnLabel } = getReturnContext();
    openSequenceViewer(sequence, {
      source: "create_workspace",
      returnPath,
      returnLabel,
    });
  }

  function handleTurnPattern() {
    hapticService?.trigger("selection");
    viewState.openTurnPatterns();
  }

  /** Back out of an inline sub-view, reverting any per-view side effects. */
  function exitSubView() {
    hapticService?.trigger("selection");
    const effect = viewState.exitSubView();
    if (
      effect === "discard-duration-preview" &&
      panelState.isDurationPreviewMode
    ) {
      panelState.exitDurationPreviewMode(false);
    }
  }

  function handleTurnPatternApply(result: {
    sequence: SequenceData;
    warnings?: readonly string[];
  }) {
    actionOrchestrator.applyPattern(
      UndoOperationType.APPLY_TURN_PATTERN,
      result.sequence
    );
  }

  function handleRotationDirection() {
    hapticService?.trigger("selection");
    viewState.openDirection();
  }

  function handleDirectionRouteChange(route: DirectionDrillRoute) {
    hapticService?.trigger("selection");
    viewState.changeDirectionRoute(route);
  }

  function handleRotationDirectionApply(result: {
    sequence: SequenceData;
    warnings?: readonly string[];
  }) {
    actionOrchestrator.applyPattern(
      UndoOperationType.APPLY_ROTATION_PATTERN,
      result.sequence
    );
  }

  function handleReversalApply(result: {
    sequence: SequenceData;
    warnings?: readonly string[];
  }) {
    actionOrchestrator.applyPattern(
      UndoOperationType.APPLY_ROTATION_PATTERN,
      result.sequence
    );
  }

  function handleDuration() {
    hapticService?.trigger("selection");
    viewState.openDuration();
    if (isSideBySideLayout && sequence) {
      panelState.enterDurationPreviewMode(sequence);
    }
  }

  function handleDurationApply(result: {
    sequence: SequenceData;
    warnings?: readonly string[];
  }) {
    actionOrchestrator.applyPattern(
      UndoOperationType.APPLY_DURATION_PATTERN,
      result.sequence,
      () => {
        if (panelState.isDurationPreviewMode) {
          panelState.exitDurationPreviewMode(true);
        }
      }
    );
    viewState.completeDuration();
  }

  function handleDurationPreview(result: {
    sequence: SequenceData;
    warnings?: readonly string[];
  }) {
    if (panelState.isDurationPreviewMode) {
      panelState.setPreviewSequence(result.sequence);
    }
  }

  async function handleExtend() {
    const result = await actionOrchestrator.startExtension();
    if (result.status === "completed") {
      viewState.openExtend(result.value);
    } else if (result.status === "failed") {
      toast.warning(result.message);
    }
  }

  /**
   * Handle bridge pictograph selection - immediately appends to sequence
   * and re-analyzes to show LOOP options.
   */
  async function handleBridgeAppend(bridgeLetter: Letter) {
    const result = await actionOrchestrator.appendBridge(bridgeLetter);
    if (result.status === "completed") {
      viewState.updateExtensionAfterBridge(result.value.analysis);
      toast.success(result.value.message);
    } else if (result.status === "failed") {
      toast.error(result.message);
    }
  }

  /**
   * Handle LOOP selection - applies the LOOP to extend the sequence.
   * Bridge letter (if any) has already been appended by handleBridgeAppend.
   */
  async function handleExtendApply(loopType: LOOPType) {
    const result = await actionOrchestrator.applyLoop(loopType);
    if (result.status === "completed") {
      toast.success(result.value.message);
      viewState.completeExtension();
    } else if (result.status === "failed") {
      toast.warning(result.message);
    }
  }

  /**
   * Repeat the sequence until the props return to their start orientation.
   * The placement already closed; only orientation is still open, so no LOOP
   * transform is involved.
   */
  function handleOrientationRepeat() {
    const result = actionOrchestrator.applyOrientationRepeat();
    if (result.status === "completed") {
      toast.success(result.value.message);
      viewState.completeExtension();
    } else if (result.status === "failed") {
      toast.warning(result.message);
    }
  }

  function handleEditInConstructor() {
    if (!sequence || !transferHandler) return;
    hapticService?.trigger("selection");

    const constructTabState = ctx.constructTabState;
    if (!constructTabState?.sequenceState) return;

    const currentConstructorSequence =
      constructTabState.sequenceState.currentSequence;
    const hasSequence = constructTabState.sequenceState.hasSequence();

    const result = transferHandler.checkTransfer(
      sequence,
      currentConstructorSequence,
      hasSequence
    );

    switch (result.action) {
      case "already-loaded":
        toast.info(t("create_ui_sequence_already_loaded"));
        handleClose();
        navigationState.setActiveTab("construct");
        break;
      case "confirm-needed":
        viewState.requestTransferConfirmation(result.pendingSequence);
        break;
      case "transfer":
        performSequenceTransfer(result.sequence);
        break;
    }
  }

  async function performSequenceTransfer(sequenceToTransfer: SequenceData) {
    if (!transferHandler) return;
    const constructTabState = ctx.constructTabState;
    if (!constructTabState?.sequenceState) return;

    // Create properly typed object for transfer (TypeScript narrowing doesn't apply to the whole object)
    const transferTarget = {
      sequenceState: constructTabState.sequenceState,
      syncGridModeFromSequence: constructTabState.syncGridModeFromSequence,
      setSelectedStartPlacement: constructTabState.setSelectedStartPlacement,
      setShowStartPlacementPicker:
        constructTabState.setShowStartPlacementPicker,
      syncPickerStateWithSequence:
        constructTabState.syncPickerStateWithSequence,
    };

    await transferHandler.executeTransfer(sequenceToTransfer, transferTarget);

    // Close panel and switch tab AFTER state is saved
    handleClose();
    navigationState.setActiveTab("construct");
  }

  function handleClose() {
    hapticService?.trigger("selection");
    if (isShiftStartMode) cancelShiftStart();
    onClose?.();
  }

  function handleStepSelect(stepNumber: number) {
    hapticService?.trigger("selection");
    activeSequenceState.selectStep(stepNumber);
    // Opening Beat Editor is handled by the auto-open effect
  }

  function handleOpenBeatEditor() {
    hapticService?.trigger("selection");
    panelState.openStepEditorPanel();
  }

  function handleShiftStart() {
    if (!sequence || !canShiftStart) return;
    hapticService?.trigger("selection");
    panelState.enterShiftStartMode(handleShiftStartPoseSelect);
    toast.info(t("create_ui_tap_start_pose"));
  }

  /** `tileIndex` is the tapped pose: 0 for the start tile, 1..n for steps. */
  function handleShiftStartPoseSelect(tileIndex: number) {
    hapticService?.trigger("selection");
    const result = actionOrchestrator.analyzeShiftStart(tileIndex);
    if (!result) return;

    switch (result.action) {
      case "no-op":
        toast.info(result.reason);
        panelState.exitShiftStartMode();
        viewState.finishShiftStart();
        break;
      case "immediate":
        void executeShiftStart(result.targetStepNumber);
        break;
      case "confirm-needed":
        viewState.requestShiftConfirmation(result.targetStepNumber);
        break;
    }
  }

  async function executeShiftStart(targetStepNumber: number) {
    const result = await actionOrchestrator.shiftStart(targetStepNumber);
    if (result.status === "completed") toast.success(result.value.message);
    else if (result.status === "failed") toast.error(result.message);
  }

  function cancelShiftStart() {
    panelState.exitShiftStartMode();
    viewState.finishShiftStart();
  }

  // ===== GUEST GATE: PATTERNS SECTION =====
  // Guests keep Transform and Edit; the Patterns tools are an account perk.
  // A locked tile stays tappable and routes straight to the contextual auth
  // screen (no intermediate nudge — same policy as the LOOP gate, Austen
  // 2026-08-10). Help mode is unaffected: the grid intercepts clicks before
  // these handlers when help is active, so learning stays free.
  const patternsLocked = $derived(
    resolveAccessTier(
      authState.isAuthenticated,
      authState.isAnonymous,
      isPremiumOrAbove(authState.role)
    ) === "guest"
  );

  function gatedPattern(
    action: () => void | Promise<void>,
    trigger: AuthNudgeTrigger
  ): () => void {
    return () => {
      if (patternsLocked) {
        authDrawerState.show("signup", trigger);
        return;
      }
      void action();
    };
  }

  const gatedTurnPattern = gatedPattern(handleTurnPattern, "turn-pattern");
  const gatedRotationDirection = gatedPattern(
    handleRotationDirection,
    "rotation-direction"
  );
  const gatedDuration = gatedPattern(handleDuration, "duration-pattern");
  const gatedRewind = gatedPattern(async () => {
    await handleRewind();
  }, "rewind-sequence");
  const gatedExtend = gatedPattern(handleExtend, "extend-sequence");
  const gatedShiftStart = gatedPattern(handleShiftStart, "choose-start");

  async function handleCopySequenceJson() {
    const result = await actionOrchestrator.copySequenceJson();
    if (result.status === "completed") {
      toast.success(t("create_ui_json_copied"));
    } else if (result.status === "failed") {
      toast.error(result.message);
    }
  }

  // ===== HELP MODE HANDLERS =====
  // Toggle body class for z-index boosting (drawer needs to be above backdrop)
  $effect(() => {
    if (helpMode === "selecting") {
      document.body.classList.add("help-mode-active");
    } else {
      document.body.classList.remove("help-mode-active");
    }
    return () => document.body.classList.remove("help-mode-active");
  });

  function enterHelpMode() {
    hapticService?.trigger("selection");
    viewState.enterHelpMode();
  }

  function selectTransformHelp(actionId: ActionHelpId) {
    hapticService?.trigger("selection");
    viewState.selectTransformHelp(actionId);
  }

  function closeDetailModal() {
    viewState.closeHelpDetail();
  }

  function exitHelpMode() {
    viewState.exitHelpMode();
  }

  /** Mobile long-press help: skip "selecting" mode, go directly to viewing */
  function handleHelpRequest(actionId: ActionHelpId) {
    viewState.openDirectHelp(actionId);
  }
</script>

<CreatePanelDrawer
  bind:isOpen
  panelName="sequence-actions"
  combinedPanelHeight={panelHeight}
  fullHeightOnMobile={!useWorkspaceContextLayout}
  showHandle={true}
  closeOnBackdrop={true}
  focusTrap={false}
  lockScroll={false}
  ariaLabel={tDynamic("create_action_sequence_actions_panel")}
  onClose={handleClose}
>
  <div
    bind:this={panelElement}
    class="editor-panel"
    class:help-active={helpMode === "selecting"}
    class:workspace-context={useWorkspaceContextLayout}
  >
    {#key navigationKey}
      <div
        class="view-layer"
        in:flyFade|local={{
          x: navEnterX,
          duration: navDuration,
        }}
      >
        {#if subView}
          <!-- Inline drill-down: sub-view swaps the panel content in place -->
          <div class="compact-header sub">
            <button
              type="button"
              class="icon-btn back"
              onclick={exitSubView}
              aria-label={backLabel}
            >
              <i class="fas fa-chevron-left" aria-hidden="true"></i>
              <span class="button-label">{t("learn_back")}</span>
            </button>
            <div class="sub-title">
              <h2 class="panel-title">{subViewTitle}</h2>
              {#if subViewSubtitle}
                <p class="sub-subtitle">{subViewSubtitle}</p>
              {/if}
            </div>
            <div class="header-actions">
              <button
                type="button"
                class="icon-btn close"
                onclick={handleClose}
                aria-label={t("action_close")}
              >
                <i class="fas fa-times" aria-hidden="true"></i>
                <span class="button-label">{t("action_close")}</span>
              </button>
            </div>
          </div>
          <div class="sub-view-body">
            {#if subView === "turnPattern"}
              <TurnPatternView {sequence} onApply={handleTurnPatternApply} />
            {:else if subView === "duration"}
              <DurationPatternView
                {sequence}
                onPreview={handleDurationPreview}
                onApply={handleDurationApply}
              />
            {:else if subView === "rotation"}
              <DirectionView
                {sequence}
                targetHand={panelState.targetHand}
                route={directionRoute}
                {initialRotationMode}
                onRouteChange={handleDirectionRouteChange}
                onReversalApply={handleReversalApply}
                onRotationApply={handleRotationDirectionApply}
              />
            {:else if subView === "gridJoin"}
              <GridJoinSection
                pictograph={gridJoinPictograph}
                leftPropType={gridJoinPropTypes.left}
                rightPropType={gridJoinPropTypes.right}
                fill
                compact={isMobileLayout}
              />
            {:else if subView === "extend"}
              <ExtendView
                analysis={extensionAnalysis}
                {circularizationOptions}
                {directUnavailableReason}
                isApplying={isExtending}
                onBridgeAppend={handleBridgeAppend}
                onApply={handleExtendApply}
                onOrientationRepeat={handleOrientationRepeat}
              />
            {/if}
          </div>
        {:else}
          <!-- Simple header with title and actions -->
          <div
            class="compact-header"
            class:dimmed={helpMode === "selecting"}
            class:has-share={showHeaderShare}
            bind:offsetHeight={rootHeaderHeight}
            bind:this={rootHeaderEl}
          >
            <div class="header-lead">
              <button
                type="button"
                class="icon-btn back"
                onclick={handleClose}
                aria-label={t("create_ui_back_to_workspace")}
              >
                <i class="fas fa-chevron-left" aria-hidden="true"></i>
                <span class="button-label">{t("learn_back")}</span>
              </button>
              <h2
                class="panel-title"
                class:no-room={rootTitleNoRoom}
                bind:this={rootTitleEl}
              >
                {t("create_ui_sequence_actions")}
              </h2>
            </div>

            {#if isMobileLayout}
              <!-- Mobile: inline segmented hand selector in header -->
              <MobileHandSelector
                value={panelState.targetHand}
                onChange={(hand) => panelState.setTargetHand(hand)}
              />
            {/if}

            <div class="header-actions">
              {#if isAdmin() && hasSequence}
                <button
                  type="button"
                  class="icon-btn copy"
                  onclick={handleCopySequenceJson}
                  aria-label={t("create_ui_copy_json_for_this_sequence")}
                  title={t("create_ui_copy_json_for_this_sequence")}
                >
                  <i class="fas fa-code" aria-hidden="true"></i>
                  <span class="button-label">{t("create_ui_copy_json")}</span>
                </button>
              {/if}
              {#if !isMobileLayout}
                <button
                  type="button"
                  class="icon-btn help"
                  class:active={helpMode === "selecting"}
                  onclick={enterHelpMode}
                  aria-label={t("create_ui_help_with_transform_actions")}
                >
                  <i class="fas fa-circle-question" aria-hidden="true"></i>
                  <span class="button-label">{t("create_ui_help")}</span>
                </button>
              {/if}
              {#if showHeaderShare}
                <div class="header-share">
                  <ShareButton {sequence} useMobileSheet={true} />
                </div>
              {/if}
              <button
                type="button"
                class="icon-btn close"
                onclick={handleClose}
                aria-label={t("action_close")}
              >
                <i class="fas fa-times" aria-hidden="true"></i>
                <span class="button-label">{t("action_close")}</span>
              </button>
            </div>
          </div>

          <!-- Hand selector for single-hand transforms (desktop only) -->
          {#if !isMobileLayout}
            <div class:dimmed={helpMode === "selecting"}>
              <HandSelector
                value={panelState.targetHand}
                onChange={(hand) => panelState.setTargetHand(hand)}
              />
            </div>
          {/if}

          <!-- Beat grid display: shows on mobile, takes all available space -->
          {#if hasSequence && isSideBySideLayout === false && sequence && !useWorkspaceContextLayout}
            <div
              class="step-grid-wrapper"
              class:dimmed={helpMode === "selecting"}
            >
              <StepGridSection
                steps={sequence.steps}
                gridJoin={sequenceGridJoin(sequence)}
                startPlacement={sequence.startPlacement ||
                  sequence.startingPlacement ||
                  null}
                {selectedStepNumber}
                isShiftMode={isShiftStartMode}
                mobileMode={isMobileLayout}
                onStepClick={isShiftStartMode
                  ? handleShiftStartPoseSelect
                  : handleStepSelect}
                onStartClick={() =>
                  isShiftStartMode
                    ? handleShiftStartPoseSelect(0)
                    : handleStepSelect(0)}
                onStepLongPress={handlePreview}
                onCancelShiftMode={cancelShiftStart}
              />
            </div>
          {/if}

          {#if isMobileLayout}
            <!-- Mobile: compact toolbar with category tabs -->
            <MobileActionToolbar
              {hasSequence}
              fillAvailableHeight={useWorkspaceContextLayout}
              bind:renderedHeight={rootToolbarHeight}
              {hasSelection}
              {isTransforming}
              {canExtend}
              {isExtending}
              {canShiftStart}
              shiftStartActive={isShiftStartMode}
              initialCategory={initialActionCategory}
              persistCategory={persistReviewState}
              swapDisabled={isSwapDisabled}
              showEditInConstructor={!isInConstructTab}
              onHelpRequest={handleHelpRequest}
              onTurns={handleOpenBeatEditor}
              onMirror={handleMirror}
              onFlip={handleFlip}
              onInvert={handleInvert}
              onRotateCW={handleRotateCW}
              onRotateCCW={handleRotateCCW}
              onSwap={handleSwap}
              onRewind={gatedRewind}
              onTurnPattern={gatedTurnPattern}
              onRotationDirection={gatedRotationDirection}
              onDuration={gatedDuration}
              onExtend={gatedExtend}
              onShiftStart={isShiftStartMode
                ? cancelShiftStart
                : gatedShiftStart}
              onEditInConstructor={handleEditInConstructor}
              onGridJoin={handleGridJoin}
              {patternsLocked}
            />
          {:else}
            <!-- Desktop: full grid of all actions -->
            <div
              class="controls-content"
              class:measuring={controlsHeight === 0}
              bind:clientWidth={controlsWidth}
              bind:clientHeight={controlsHeight}
            >
              <SequenceTransformActions
                fitBox={controlsFitBox}
                {hasSequence}
                {hasSelection}
                {isTransforming}
                {canExtend}
                {isExtending}
                {canShiftStart}
                swapDisabled={isSwapDisabled}
                showEditInConstructor={!isInConstructTab}
                isDesktopPanel={isSideBySideLayout}
                compactMode={useCompactMode}
                helpMode={helpMode === "selecting"}
                onHelpSelect={selectTransformHelp}
                onTurns={handleOpenBeatEditor}
                onMirror={handleMirror}
                onFlip={handleFlip}
                onInvert={handleInvert}
                onRotateCW={handleRotateCW}
                onRotateCCW={handleRotateCCW}
                onSwap={handleSwap}
                onRewind={gatedRewind}
                onTurnPattern={gatedTurnPattern}
                onRotationDirection={gatedRotationDirection}
                onDuration={gatedDuration}
                onExtend={gatedExtend}
                onShiftStart={gatedShiftStart}
                onEditInConstructor={handleEditInConstructor}
                onGridJoin={handleGridJoin}
                {patternsLocked}
              />
            </div>
          {/if}
        {/if}
      </div>
    {/key}
  </div>
</CreatePanelDrawer>

<!-- Help mode: overlay when selecting, modal when viewing -->
{#if helpMode === "selecting"}
  <TransformHelpOverlay onClose={exitHelpMode} />
{:else if helpMode === "viewing" && selectedTransform}
  <TransformDetailModal
    transformId={selectedTransform}
    onClose={closeDetailModal}
    presentation={helpEntry === "direct" && isMobileLayout ? "drawer" : "modal"}
  />
{/if}

<SequencePreviewDialog
  bind:isOpen={viewState.showConfirmDialog}
  currentSequence={ctx.constructTabState?.sequenceState?.currentSequence}
  incomingSequence={pendingSequenceTransfer}
  onConfirm={() => {
    if (pendingSequenceTransfer) {
      void performSequenceTransfer(pendingSequenceTransfer);
    }
    viewState.clearTransferConfirmation();
  }}
  onCancel={viewState.clearTransferConfirmation}
/>

<!-- Choose Start confirmation (non-loop sequences drop the steps before the pose) -->
<FirstStepConfirmDialog
  show={showShiftConfirmDialog && pendingShiftStepNumber !== null}
  stepsToRemove={(pendingShiftStepNumber ?? 1) - 1}
  onConfirm={() => executeShiftStart(pendingShiftStepNumber!)}
  onCancel={cancelShiftStart}
/>

<!-- Spotlight Modal - Replaced with /sequence/[id] route navigation -->

<style>
  :global(.drawer-content.sequence-actions-panel-container) {
    /* The controls need a matte reading surface over the live pictograph
       workspace. Keep the active theme color, then resolve it against the
       solid sheet base so petals and glyphs cannot show through. */
    --sheet-bg:
      linear-gradient(var(--theme-panel-bg), var(--theme-panel-bg)),
      var(--sheet-bg-solid, rgb(15, 15, 20));
    --sheet-filter: none;
    /* The drawer takes its height from the panel it covers, which fits the
       root actions, so the base sheet's half-screen floor must not hold it
       taller and leave empty space under the tiles. */
    --sheet-min-height: 0px;
  }

  .editor-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    position: relative;
    container: sequence-actions-panel / inline-size;
  }

  :global(body.sequence-actions-workspace-context .button-panel-wrapper),
  :global(body.sequence-actions-workspace-context .workspace-history-actions) {
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
  }

  /* The keyed navigation layer always fills the same box, so the arriving
     board can move without changing the panel's layout. */
  .view-layer {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    will-change: transform, opacity;
  }

  /* Compact header */
  .compact-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    box-sizing: border-box;
    padding: 4px 12px;
    /* The drawer already owns the surface. A second translucent fill made the
       header read as a separate blue-gray strip instead of its top edge. */
    background: transparent;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    border-bottom: 1px solid var(--theme-stroke);
    height: calc(var(--min-touch-target, 44px) + 8px);
    flex-shrink: 0;
    /* The header doubles as the drag region (swipe-to-dismiss attaches to the
       whole panel); the decorative edge handle is hidden on desktop below. */
    cursor: grab;
  }

  .compact-header:active {
    cursor: grabbing;
  }

  .panel-title {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: var(--theme-text);
    white-space: nowrap;
  }

  /* No room beside Back and the actions in this language (rootTitleNoRoom):
     out of the row but still its own width, so the next check can read it.
     The drawer's accessible name still says what this panel is. */
  .panel-title.no-room {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
  }

  /* Back chevron + title grouped at the left of the root header. */
  .header-lead {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  /* Drill-down sub-view header: back-left, title-centered, close-right */
  .compact-header.sub {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    height: calc(var(--min-touch-target, 44px) + 8px);
    min-height: calc(var(--min-touch-target, 44px) + 8px);
    padding-block: 4px;
  }

  .sub-title {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }

  .compact-header.sub .panel-title {
    text-align: center;
  }

  .sub-subtitle {
    margin: 0;
    font-size: 0.75rem;
    line-height: 1.2;
    color: var(--theme-text-dim);
    text-align: center;
  }

  .icon-btn.back {
    background: var(--theme-card-bg);
    color: var(--theme-text-dim);
  }

  .icon-btn.back:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.12));
    color: var(--theme-text);
  }

  /* Bare flex container — each inline view owns its own scroll + padding. */
  .sub-view-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    container: sequence-action-subview / size;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: auto;
    min-width: var(--min-touch-target);
    height: var(--min-touch-target);
    gap: 7px;
    padding-inline: 12px;
    border-radius: 999px;
    cursor: pointer;
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    transition:
      background var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
    border: 1px solid var(--theme-stroke-strong);
    background: var(--theme-card-bg);
  }

  .icon-btn i {
    width: 1rem;
    font-size: var(--font-size-min, 14px);
    text-align: center;
  }

  .button-label {
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    line-height: 1;
    white-space: nowrap;
  }

  .icon-btn.copy {
    background: color-mix(
      in srgb,
      var(--semantic-info, #3b82f6) 14%,
      transparent
    );
    color: var(--semantic-info-text, #93c5fd);
    border-color: color-mix(
      in srgb,
      var(--semantic-info, #3b82f6) 36%,
      transparent
    );
  }

  .icon-btn.copy:hover {
    background: rgba(59, 130, 246, 0.25);
    color: rgba(59, 130, 246, 1);
    border-color: rgba(59, 130, 246, 0.5);
  }

  .icon-btn.help {
    background: var(--theme-card-bg);
    color: var(--theme-text-dim);
  }

  .icon-btn.help:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.12));
    color: var(--theme-text);
  }

  .icon-btn.help.active {
    background: rgba(59, 130, 246, 0.2);
    color: rgba(59, 130, 246, 1);
    border-color: rgba(59, 130, 246, 0.5);
    animation: help-pulse 1.5s ease-in-out infinite;
  }

  @keyframes help-pulse {
    0%,
    100% {
      box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
    }
    50% {
      box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.4);
    }
  }

  .icon-btn.close {
    background: var(--theme-card-bg);
    color: var(--theme-text-dim);
  }

  .icon-btn.close:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.12));
    color: var(--theme-text);
    border-color: var(--theme-stroke-strong);
  }

  /* A short landscape workspace leaves roughly 25rem for the drawer. Keep all
     actions legible there and let the dialog's accessible name carry the title. */
  @container sequence-actions-panel (max-width: 34rem) {
    .compact-header:not(.sub) .panel-title {
      display: none;
    }

    .compact-header:not(.sub) .header-lead {
      gap: 0;
    }
  }

  /* At the phone floor, Back is the single exit from the root. The duplicate
     Close and admin-only copy action yield to the title and hand selector. */
  @container sequence-actions-panel (max-width: 25rem) {
    .compact-header {
      padding: 4px 10px;
    }

    .compact-header:not(.sub) .icon-btn.copy,
    .compact-header:not(.sub) .icon-btn.close {
      display: none;
    }

    .compact-header:not(.sub) .panel-title {
      display: block;
    }

    .icon-btn {
      width: auto;
      min-width: var(--min-touch-target);
      height: var(--min-touch-target);
      padding-inline: 10px;
    }

    .compact-header:not(.sub) .header-lead {
      gap: 8px;
    }

    /* Share takes the title's width. The drawer's accessible name still
       says what this panel is. */
    .compact-header.has-share:not(.sub) .panel-title {
      display: none;
    }
  }

  .header-share {
    display: flex;
    --share-trigger-label-display: none;
    --share-trigger-width: var(--min-touch-target, 44px);
    --share-trigger-gap: 0;
    --share-trigger-padding-inline: 0;
    --share-trigger-radius: 50%;
  }

  /* Note: Beat grid visibility is controlled by isSideBySideLayout in the template,
     not by CSS media queries. The JavaScript logic considers device type,
     orientation, and viewport dimensions for proper responsive behavior. */

  /* Wrapper lets step grid absorb all remaining vertical space */
  .step-grid-wrapper {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .controls-content {
    flex: 1;
    min-height: 180px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    /* Query container for the action grid. Its measured client box is also
       the grid's `fitBox`, which decides columns, tile height, and whether
       every section fits or one category shows behind tabs. The scroll is
       only a safety net for a box too short for even one category. */
    container-type: size;
  }

  /* No legacy-sized frame before the first measurement lands. */
  .controls-content.measuring {
    visibility: hidden;
  }

  @media (prefers-reduced-motion: reduce) {
    .icon-btn {
      transition: none;
    }
  }

  /* Help mode dimming for non-interactive sections */
  .dimmed {
    opacity: 0.3;
    pointer-events: none;
    transition: opacity var(--duration-normal) var(--ease-standard);
  }

  /* Boost drawer z-index when help mode is active (above backdrop at 200) */
  :global(body.help-mode-active .sequence-actions-panel-container) {
    z-index: 210 !important;
  }

  /* Accessibility: Respect user's motion preferences (WCAG AAA) */
  @media (prefers-reduced-motion: reduce) {
    .active {
      animation: none;
    }
  }
</style>
