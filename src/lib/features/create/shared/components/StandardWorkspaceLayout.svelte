<script lang="ts">
  import { isConstructWorkbench } from "#lib/features/create/shared/services/construct-workbench.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  /**
   * StandardWorkspaceLayout - Workspace and Tool Panel Layout Container
   *
   * Uses the shared PanelGroup for animated workspace and tool-panel transitions.
   * Both panels stay mounted while their tracks collapse when inactive.
   *
   * Domain: Create module - Layout
   */

  import { onMount, untrack } from "svelte";
  import ButtonPanel from "../workspace-panel/shared/components/ButtonPanel.svelte";
  import UndoButton from "../workspace-panel/shared/components/buttons/UndoButton.svelte";
  import SaveToLibraryButton from "../workspace-panel/shared/components/buttons/SaveToLibraryButton.svelte";
  import LazyMount from "#lib/shared/components/LazyMount.svelte";
  import PanelGroup from "#lib/shared/panels/PanelGroup.svelte";
  import {
    CONTROL_LANDING_MS,
    controlArrive,
    controlLeave,
    type ControlPresenceParams,
  } from "#lib/shared/transitions/control-presence.js";
  import {
    growFade,
    reducedMotion,
    standardEasing,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  // CreationWorkspaceArea (85-file subtree) only renders once a sequence exists,
  // so its chunk is deferred via LazyMount — empty/first-paint Create loads skip
  // it and warm it on idle instead.
  import CreationToolPanelSlot from "./CreationToolPanelSlot.svelte";
  import GenerateEmptyState from "../../generate/components/GenerateEmptyState.svelte";
  import { firstTapLineKey } from "#lib/features/assemble-lab/services/builder-phase-presentation.js";
  import type { createCreateModuleState as CreateModuleStateType } from "../state/create-module-state.svelte";
  import type { PanelCoordinationState } from "../state/panel-coordination-state.svelte";
  import type {
    IToolPanelMethods,
    OptionSelectedHandler,
  } from "../types/create-module-types";
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { getSequenceOverlayState } from "#lib/shared/sequence-viewer/state/sequence-viewer-overlay-state.svelte.js";
  import { isStepEditorViewShown } from "../services/step-editor-availability";
  import type { LetterSource } from "#lib/shared/create/domain/spell-models.js";
  import { logConstructImmediateUndo } from "../../construct/services/construct-analytics";
  import { isStartPlacementMorphCapturing } from "../../construct/start-placement-picker/services/start-placement-morph";
  import {
    CONSTRUCT_PHONE_MIN_SEQUENCE_ROWS,
    constructPhoneSequenceRows,
    constructPhoneSplit,
    constructPhoneWorkspaceFloor,
  } from "../../construct/services/construct-phone-split";
  import {
    GENERATE_PHONE_PANEL_NEED,
    sequenceRowCount,
    stackedWorkspaceSplit,
    USUAL_WORKSPACE_SHARE,
    workspaceFloorHeight,
  } from "../services/workspace-split";
  import { toolPanelFit } from "./sequence-actions/sequence-actions-fit.svelte";
  import { hasOpenModalLayer } from "#lib/shared/keyboard/domain/shortcut-target-resolution.js";
  import { pictographDrawState } from "#lib/shared/pictograph/shared/utils/pictograph-draw-state.js";
  import SavePreviewSwitch from "./SavePreviewSwitch.svelte";
  import { playsInWorkspace } from "../services/workspace-playback-tabs";
  import {
    ASSEMBLE_COMPLETE_ROW_ROOM,
    assembleCompletePlayback,
    type AssembleCompleteView,
  } from "../services/assemble-complete-playback";
  import AssembleCompleteActions from "#lib/features/assemble-lab/components/AssembleCompleteActions.svelte";
  import {
    isTheaterViewport,
    workspaceTheaterActive,
  } from "../services/workspace-theater";

  type CreateModuleState = ReturnType<typeof CreateModuleStateType>;

  let {
    shouldUseSideBySideLayout,
    CreateModuleState,
    panelState,
    currentDisplayWord,
    currentLetterSources = null,
    isInputMode = false,
    // Bindable props
    animatingStepNumber = $bindable(null),
    toolPanelRef = $bindable(null),
    buttonPanelElement = $bindable(),
    toolPanelElement = $bindable(),
    // Event handlers
    onClearSequence,
    onViewSequence = undefined,
    onOptionSelected,
    onOpenFilters,
    onCloseFilters,
  }: {
    shouldUseSideBySideLayout: boolean;
    CreateModuleState: CreateModuleState;
    panelState: PanelCoordinationState;
    currentDisplayWord: string;
    /** Letter sources for spell tab - enables original vs bridge letter styling */
    currentLetterSources?: LetterSource[] | null;
    /** Input mode active - collapse workspace to maximize space for word input */
    isInputMode?: boolean;
    animatingStepNumber?: number | null;
    toolPanelRef?: IToolPanelMethods | null;
    buttonPanelElement?: HTMLElement | null;
    toolPanelElement?: HTMLElement | null;
    onClearSequence: () => void;
    onViewSequence?: () => void;
    onOptionSelected: OptionSelectedHandler;
    onOpenFilters: () => void;
    onCloseFilters: () => void;
  } = $props();

  let workspaceContainerRef: HTMLElement | null = $state(null);
  let layoutWrapperRef: HTMLElement | null = $state(null);
  let layoutWidth = $state(0);
  let layoutHeight = $state(0);
  let buttonPanelHeight = $state(0);
  // The sequence header's height, reported once it mounts. It is kept while
  // the workspace is empty, so the next sequence opens on the same split.
  let workspaceHeaderHeight = $state(0);
  function noteWorkspaceHeaderHeight(height: number) {
    workspaceHeaderHeight = height;
  }
  let workspaceWidth = $state(0);
  let panelSizes = $state<number[]>([]);
  let appliedPanelLayout = $state<string | null>(null);

  // DERIVED STATE - Workspace Color Coding & Visibility

  // Check if workspace has any content to display
  // Use the exposed getActiveTabSequenceState() method which handles tab-specific sequence states
  const hasWorkspaceContent = $derived.by(() => {
    // Use the proper API method that handles tab switching
    const sequence = CreateModuleState.sequenceState.currentSequence;

    if (!sequence) {
      return false;
    }

    const hasStep = sequence.steps && sequence.steps.length > 0;
    const hasStartPlacement =
      sequence.startingPlacement || sequence.startPlacement;
    const result = hasStep || hasStartPlacement;

    return result;
  });

  const isGeneratorTab = $derived(navigationState.activeTab === "generate");

  // The Generate hint leaves as the workspace opens (and returns as it closes),
  // over the same span as the panel slide, so the settings cards travel once
  // instead of first jumping up into the hint's space. A tab switch swaps the
  // whole tool panel, so there the hint just appears or goes.
  let generateHintTab = navigationState.activeTab;
  let generateHintAnimates = false;
  $effect.pre(() => {
    const tab = navigationState.activeTab;
    void hasWorkspaceContent;
    generateHintAnimates = tab === generateHintTab;
    generateHintTab = tab;
  });
  function generateHintMotion() {
    return {
      duration: generateHintAnimates ? DURATION.emphasis : 0,
      // The panel's curve: on growFade's default the hint shrank faster than
      // the panel opened, and the cards nudged up before travelling down.
      easing: standardEasing,
    };
  }
  const isAssembleTab = $derived(navigationState.activeTab === "assemble");
  // A tall Assemble stage needs the sequence above the grid so both can use
  // the full width. Other Create tabs keep their existing desktop layout.
  const useSideBySidePanels = $derived(
    shouldUseSideBySideLayout &&
      (!isAssembleTab ||
        layoutWidth === 0 ||
        layoutHeight === 0 ||
        layoutWidth / layoutHeight >= 1.4)
  );
  const currentSequence = $derived(
    CreateModuleState.sequenceState.currentSequence
  );
  const canSaveToLibrary = $derived(CreateModuleState.canShowActionButtons());

  // Assemble tab: collapse tool panel when sequence is complete
  const isAssembleComplete = $derived(
    navigationState.activeTab === "assemble" &&
      CreateModuleState.assembleTabState?.assembleBuilderState?.phase ===
        "complete"
  );
  // Complete plays the finished sequence in place, both hands together, the
  // way Play does on Construct; stepping back out of Complete stops it. It
  // waits for a step letter still on its way, and starts nothing sideways on
  // a phone (see assemble-complete-playback.ts).
  let assembleCompleteSeen: AssembleCompleteView | null = null;
  // Before the DOM update, so the start lands in the same update as the phase
  // change: the fold then takes the compositor move and the player's poster
  // measures the full stage (see playFoldMoves below).
  $effect.pre(() => {
    const view: AssembleCompleteView = {
      tab: navigationState.activeTab,
      phase: CreateModuleState.assembleTabState?.assembleBuilderState?.phase,
      lettersPending: CreateModuleState.assembleTabState?.lettersPending,
      theater: isTheaterViewport(),
    };
    untrack(() => {
      const change = assembleCompletePlayback(assembleCompleteSeen, view);
      assembleCompleteSeen = view;
      if (change === "start" && currentSequence) {
        panelState.startWorkspacePlayback(
          currentSequence,
          CreateModuleState.getActiveTabSequenceState().currentSequenceRevision,
          "assemble"
        );
      } else if (
        change === "stop" &&
        (panelState.workspacePlayback ?? panelState.workspacePlaybackPreparation)
          ?.sourceTab === "assemble"
      ) {
        panelState.stopWorkspacePlayback();
      }
    });
  });
  const isWorkspacePlayback = $derived(!!panelState.workspacePlayback);
  // Assemble's Multiply tunnel over the workspace: what it covers is inert,
  // as it is under the player.
  let assembleTunnelCovers = $state(false);
  // Save mode: the tool panel becomes the save view and the step grid, or the
  // animation if that was playing, stays where it is as the preview, sliding
  // wider to be the subject. The workspace's own controls fade and stop taking
  // input until the save view is left again.
  const isSaveView = $derived(panelState.isSaveToLibraryPanelOpen);
  // Sideways on a phone, the preview takes the whole workspace: Undo/Redo,
  // Save and the bottom bar step aside (CreationWorkspaceArea folds the
  // header away too) and the player carries Viewer, Share and Stop itself.
  const isWorkspaceTheater = $derived(
    workspaceTheaterActive({
      theaterViewport: isTheaterViewport(),
      playing: isWorkspacePlayback,
      preparing: !!panelState.workspacePlaybackPreparation,
      preparationFailed: !!panelState.workspacePlaybackPreparationError,
      saveViewOpen: isSaveView,
    })
  );
  // The tunnel's own flag keeps its last value when Assemble's finished row
  // unmounts (another tab, Undo out of Complete, Build Another), so it
  // counts only while that row can be showing.
  const assembleTunnelShown = $derived(
    assembleTunnelCovers && isAssembleComplete && !isWorkspaceTheater
  );
  // The step editor takes the tool panel's place the same way (see
  // CreationToolPanelSlot), but the workspace stays fully live beside it:
  // picking another step is how you move through the sequence.
  const sequenceOverlay = getSequenceOverlayState();
  const isStepEditorView = $derived.by(() => {
    if (isSaveView) return false;
    const sequenceState = CreateModuleState.getActiveTabSequenceState();
    return isStepEditorViewShown({
      isPanelOpen: panelState.isStepEditorPanelOpen,
      activeTab: navigationState.activeTab,
      sequence: sequenceState.currentSequence,
      selectedStepNumber: sequenceState.selectedStepNumber,
      selectedStepNumbers: sequenceState.selectedStepNumbers,
      hasMandalaSelection: panelState.mandalaViewerSelection !== null,
      isSequenceViewerOpen: sequenceOverlay.isOpen,
    });
  });

  // A stacked phone-width Assemble workspace spends two control rows around
  // its step pictures. Folding Save into the bottom rail, Undo/Redo into the
  // grid panel's top-left corner, and the word into a thin strip between the
  // corner badges returns that height to the pictures. Share moves to the
  // Actions panel to make room. Below 340px the rail can't hold them, so the
  // two-row layout returns.
  const COMPACT_TOOLBAR_MIN_WIDTH = 340;
  const COMPACT_TOOLBAR_MAX_WIDTH = 600;
  const useCompactToolbar = $derived(
    isAssembleTab &&
      !useSideBySidePanels &&
      workspaceWidth >= COMPACT_TOOLBAR_MIN_WIDTH &&
      workspaceWidth < COMPACT_TOOLBAR_MAX_WIDTH
  );

  $effect(() => {
    panelState.setWorkspaceRailCompact(useCompactToolbar);
    return () => panelState.setWorkspaceRailCompact(false);
  });

  $effect(() => {
    const wrapper = layoutWrapperRef;
    if (!wrapper) return;
    const measure = () => {
      layoutWidth = wrapper.clientWidth;
      layoutHeight = wrapper.clientHeight;
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(wrapper);
    return () => resizeObserver.disconnect();
  });

  $effect(() => {
    const container = workspaceContainerRef;
    if (!container) return;
    const measure = () => {
      workspaceWidth = container.clientWidth;
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  });

  // The compact phone workspace spends a thin strip on the word, so it takes
  // a larger share to keep two rows of step pictures unclipped and readable.
  // Save mode splits: side by side the save view needs a form's width, not
  // half the screen, so the grid takes the rest once the layout is wide
  // enough for that (below it, 30% is too narrow for the toggles and the
  // two actions). Stacked on a short phone screen the choices need the taller
  // share; a tablet keeps the usual split. PanelGroup's flex transition
  // carries both panels between the splits.
  const SAVE_SPLIT_MIN_WIDTH = 1280;
  const SAVE_STACKED_SHORT_HEIGHT = 800;
  const wideSaveSplit = $derived(
    isSaveView && useSideBySidePanels && layoutWidth >= SAVE_SPLIT_MIN_WIDTH
  );
  const shortStackHeight = $derived(
    !useSideBySidePanels && layoutHeight < SAVE_STACKED_SHORT_HEIGHT
  );
  const shortSaveStack = $derived(isSaveView && shortStackHeight);
  // Phones, stacked or sideways. This reads the screen and not the save view,
  // so the switch keeps its size while it fades out as the view closes.
  const phoneSaveTier = $derived(shortStackHeight || isTheaterViewport());
  // On a phone (and the Fold) saving is a screen of its own: the tool panel
  // takes the whole workspace, the save view draws the sequence it saves in
  // its middle and puts its X in the top corner. Tablets and desktop keep the
  // split, with the live grid beside the save panel. A stacked layout narrower
  // than a portrait tablet is a phone however tall it is.
  const PHONE_SAVE_SCREEN_MAX_WIDTH = 720;
  const phoneSaveScreen = $derived(
    isSaveView &&
      (phoneSaveTier ||
        (!useSideBySidePanels &&
          layoutWidth > 0 &&
          layoutWidth < PHONE_SAVE_SCREEN_MAX_WIDTH))
  );
  // Those tiers leave the player so little height that its scrubber would take
  // a third of it. The word's row folds away while the animation shows there,
  // about doubling the canvas; the save view names the word.
  const foldHeaderForPreview = $derived(
    isSaveView && phoneSaveTier && panelState.isWorkspacePreviewChosen
  );
  // The room under the workspace while the switch sits in it. A phone keeps
  // only what the small switch needs. A larger screen keeps the bar's room,
  // grown when the bar is shorter than the switch and the gap above it. The
  // gap is the slot's top padding, so nothing above can come closer than that.
  const SAVE_SWITCH_HEIGHT = { sm: 36, md: 52 };
  const SAVE_SWITCH_GAP_ABOVE = 6;
  const SAVE_SWITCH_GAP_BELOW = 4;
  const saveSwitchSize = $derived<"sm" | "md">(phoneSaveTier ? "sm" : "md");
  const saveSwitchRoom = $derived(
    phoneSaveTier
      ? SAVE_SWITCH_GAP_ABOVE + SAVE_SWITCH_HEIGHT.sm + SAVE_SWITCH_GAP_BELOW
      : Math.max(
          buttonPanelHeight,
          SAVE_SWITCH_GAP_ABOVE + SAVE_SWITCH_HEIGHT.md
        )
  );
  // Stacked, the step editor's preview, duration and turn controls prefer
  // most of the height. The grid keeps a smaller share, still showing the
  // steps to pick from. Side by side the usual split already gives it a full
  // column.
  const stepEditorStack = $derived(isStepEditorView && !useSideBySidePanels);
  // Stacked, the workspace first gets its chrome plus two whole rows of
  // legible step pictures; each view's preferred share applies above that,
  // and the tool panel takes the rest and scrolls inside itself. Until the
  // header first reports, a title row and its badges' row (72px) stand in;
  // a stacked workspace up to 500px wide holds the badges in the title row
  // (WorkspaceSequenceHeader), so there one 48px row stands in. An empty
  // workspace has no pictures to keep legible, so Assemble's grid keeps its
  // usual height until the first step lands.
  const WORKSPACE_HEADER_ESTIMATE = { wide: 72, phone: 48 };
  const PHONE_HEADER_MAX_WIDTH = 500;
  const workspaceChromeHeight = $derived(
    (workspaceHeaderHeight ||
      (!useSideBySidePanels && layoutWidth <= PHONE_HEADER_MAX_WIDTH
        ? WORKSPACE_HEADER_ESTIMATE.phone
        : WORKSPACE_HEADER_ESTIMATE.wide)) + buttonPanelHeight
  );
  const workspaceFloor = $derived(
    hasWorkspaceContent
      ? workspaceFloorHeight({
          width: layoutWidth,
          chromeHeight: workspaceChromeHeight,
        })
      : 0
  );
  // Generate's settings cards compact to one line in a panel at least 630px
  // wide (CardBasedSettingsContainer), so there the workspace also gets every
  // row the sequence fills and a 16-step sequence shows whole on the
  // unfolded Fold. A narrower phone panel has no such tier and keeps the
  // usual split.
  const GENERATE_COMPACT_MIN_WIDTH = 630;
  const sequenceFloor = $derived(
    hasWorkspaceContent &&
      isGeneratorTab &&
      layoutWidth >= GENERATE_COMPACT_MIN_WIDTH
      ? workspaceFloorHeight({
          width: layoutWidth,
          chromeHeight: workspaceChromeHeight,
          rows: sequenceRowCount(
            CreateModuleState.sequenceState.currentSequence?.steps?.length ?? 0
          ),
        })
      : 0
  );
  // On a phone, Construct's job is picking the next option, so the picker
  // takes the height its grid can use above that floor. At phone widths the
  // floor keeps a quarter of a third row (constructPhoneSequenceRows), which
  // is how the height the slim bars give back reaches the sequence as well
  // as the picker.
  const constructPhoneRows = $derived(constructPhoneSequenceRows(layoutWidth));
  // The sequence yields part of that floor, down to 1.25 rows, until the
  // picker's tiles reach their 68px floor (constructPhoneWorkspaceFloor),
  // from the first step on. It used to yield only once the sequence passed
  // two rows, so on a small phone the 9th step rearranged the screen: the
  // choices jumped from six across to four across under the finger and the
  // sequence window shrank. Austen's pick (12-05): the bigger arrangement
  // from the start, so nothing jumps and a beginner picks first steps from
  // the bigger tiles.
  const constructWorkspaceFloor = $derived.by(() => {
    if (!hasWorkspaceContent || constructPhoneRows === undefined) {
      return workspaceFloor;
    }
    const fullFloor = workspaceFloorHeight({
      width: layoutWidth,
      chromeHeight: workspaceChromeHeight,
      rows: constructPhoneRows,
    });
    return constructPhoneWorkspaceFloor({
      height: layoutHeight,
      fullFloor,
      minFloor: workspaceFloorHeight({
        width: layoutWidth,
        chromeHeight: workspaceChromeHeight,
        rows: CONSTRUCT_PHONE_MIN_SEQUENCE_ROWS,
      }),
    });
  });
  const constructPhoneSizes = $derived(
    isConstructWorkbench(navigationState.activeTab) && !stepEditorStack
      ? constructPhoneSplit({
          width: layoutWidth,
          height: layoutHeight,
          stacked: !useSideBySidePanels,
          workspaceFloor: constructWorkspaceFloor,
        })
      : null
  );
  // The corner controls (Undo, Redo, Save) keep the phone tier's 40px while a
  // step is open. The editor stacks its own way, so the split above, and with
  // it the tier's sizes, drop out; the corner grew to 44px and Redo stepped
  // 4px right each time a step opened.
  const constructPhoneCorner = $derived(
    constructPhoneSizes !== null ||
      (stepEditorStack &&
        isConstructWorkbench(navigationState.activeTab) &&
        constructPhoneSplit({
          width: layoutWidth,
          height: layoutHeight,
          stacked: !useSideBySidePanels,
          workspaceFloor: constructWorkspaceFloor,
        }) !== null)
  );
  const usualStackedSizes = $derived.by((): [number, number] | null => {
    if (useSideBySidePanels || shortSaveStack || layoutHeight <= 0) {
      return null;
    }
    if (constructPhoneSizes) return constructPhoneSizes;
    const preferredShare = stepEditorStack
      ? 1 / 3
      : useCompactToolbar
        ? 2 / 5
        : isAssembleTab
          ? 3 / 10
          : USUAL_WORKSPACE_SHARE;
    return stackedWorkspaceSplit({
      height: layoutHeight,
      preferredWorkspace: layoutHeight * preferredShare,
      workspaceFloor,
      sequenceFloor: stepEditorStack ? 0 : sequenceFloor,
      // On a narrow phone Generate's cards keep the rows they need; the
      // workspace gives the difference from its usual share.
      toolPanelNeed:
        isGeneratorTab &&
        !stepEditorStack &&
        layoutWidth < GENERATE_COMPACT_MIN_WIDTH
          ? GENERATE_PHONE_PANEL_NEED
          : 0,
    });
  });
  // While Sequence Actions shows its root actions over the tool panel, or a
  // made LOOP's panel shows on a phone, the panel shrinks to the height that
  // content fills and the step grid takes the rest (sequence-actions-fit).
  // It never grows the panel.
  const stackedSizes = $derived.by((): [number, number] | null => {
    const usual = usualStackedSizes;
    const fit = toolPanelFit.toolPanelHeight;
    if (!usual || fit <= 0 || fit >= usual[1]) return usual;
    return [layoutHeight - fit, fit];
  });
  const defaultPanelSizes = $derived(
    useSideBySidePanels
      ? wideSaveSplit
        ? [7, 3]
        : [1, 1]
      : shortSaveStack
        ? [2, 3]
        : (stackedSizes ?? [5, 4])
  );

  $effect(() => {
    const layoutKey = `${useSideBySidePanels}:${isAssembleTab}:${useCompactToolbar}:${wideSaveSplit}:${shortSaveStack}:${stepEditorStack}:${stackedSizes?.join("/") ?? ""}`;
    if (layoutKey === appliedPanelLayout) return;

    appliedPanelLayout = layoutKey;
    panelSizes = [...defaultPanelSizes];
  });

  // Fuse, Tunnel and Shape own complete workspaces inside their tool-panel
  // surface.
  const ownsFullWorkspace = $derived(
    navigationState.activeTab === "fuse" ||
      navigationState.activeTab === "tunnel" ||
      navigationState.activeTab === "shape-engine"
  );

  // Workspace visible only when there's actual content to show
  const shouldShowWorkspace = $derived(
    !isInputMode &&
      (!ownsFullWorkspace || isSaveView) &&
      (hasWorkspaceContent || isAssembleTab)
  );
  const showCompactHistory = $derived(shouldShowWorkspace && useCompactToolbar);
  // Sideways-phone theater and the save view both take the workspace for the
  // work itself, so the controls step aside the same way for each, and for a
  // workspace closing altogether.
  const controlsStepAside = $derived(isWorkspaceTheater || isSaveView);
  // The preview's effect list, docked over the bottom bar on an upright phone,
  // takes only the bar's room: the controls up top stay. The bar leaves as the
  // sheet is in the page and comes back as its edge clears the row: the sheet
  // reports closed only once it has sunk, so this arrival has no landing to
  // wait for (see panelsLandAt).
  const bottomBarStepsAside = $derived(
    controlsStepAside ||
      (isWorkspacePlayback && panelState.isWorkspaceEffectSheetOpen)
  );
  // A surface painting for the first time isn't a mode change: its controls are
  // simply there.
  let controlsMayAnimate = false;
  onMount(() => {
    const frame = requestAnimationFrame(() => (controlsMayAnimate = true));
    return () => cancelAnimationFrame(frame);
  });
  // Controls wait for the panels to land only when the mode itself just changed.
  // One appearing while everything is already still, like Construct's first
  // step, comes straight away. Top row and bottom bar read the same clock, so
  // they arrive together however the panels got here.
  let panelsLandAt = 0;
  // A plain yes or no: shouldShowWorkspace carries the sequence itself, which
  // changes with every step.
  const workspaceIsShown = $derived(Boolean(shouldShowWorkspace));
  // Only the effect sheet opening or closing changes nothing else here, and the
  // sheet has already landed (or gone) when it reports, so that change waits
  // for no panel. Anything else waits as before.
  let landingKey = "";
  $effect.pre(() => {
    const key = `${navigationState.activeTab}|${workspaceIsShown}|${controlsStepAside}`;
    void bottomBarStepsAside;
    const onlyTheSheet = key === landingKey;
    landingKey = key;
    panelsLandAt =
      performance.now() + (onlyTheSheet ? 0 : CONTROL_LANDING_MS);
  });
  const landingLeft = () => Math.max(0, panelsLandAt - performance.now());
  const topControlPresence = {
    edge: "top",
    ring: 2,
    lead: landingLeft,
    animate: () => controlsMayAnimate,
  } satisfies ControlPresenceParams;
  const bottomControlPresence = {
    edge: "bottom",
    ring: 2,
    lead: landingLeft,
    animate: () => controlsMayAnimate,
  } satisfies ControlPresenceParams;
  // Only a tab whose Play runs in place, and only with steps to animate.
  const showSavePreviewSwitch = $derived(
    shouldShowWorkspace &&
      isSaveView &&
      !phoneSaveScreen &&
      playsInWorkspace(navigationState.activeTab) &&
      (currentSequence?.steps?.length ?? 0) > 0
  );
  // The room eases to its new height along with the panels, but only once the
  // save view has been open. Before that the room is just following the bar's
  // first measurement, and that shouldn't slide the workspace on the way in.
  // Set before the DOM updates, so the very first open already eases.
  let saveRoomEases = $state(false);
  $effect.pre(() => {
    if (showSavePreviewSwitch) saveRoomEases = true;
  });

  // A generated sequence draws its pictographs a tenth of a second or so after
  // the tap. Sliding the workspace open at once shared those frames and
  // stalled the slide partway, so the panel lays its content out at full size
  // but holds still until the pictures report ready (capped, so a slow draw
  // can't hold the open), and the hint waits to leave with it.
  const WORKSPACE_HOLD_CAP = DURATION.emphasis;
  let holdWorkspaceSlide = $state(false);
  let workspaceShownBefore: boolean | null = null;
  let workspaceShownTab = navigationState.activeTab;
  $effect.pre(() => {
    const shown = Boolean(shouldShowWorkspace);
    const tab = navigationState.activeTab;
    untrack(() => {
      const opening =
        workspaceShownBefore === false && shown && tab === workspaceShownTab;
      workspaceShownBefore = shown;
      workspaceShownTab = tab;
      if (opening && tab === "generate" && !reducedMotion()) {
        holdWorkspaceSlide = true;
      } else if (!shown || tab !== "generate") {
        holdWorkspaceSlide = false;
      }
    });
  });

  $effect(() => {
    const content = workspaceContainerRef;
    if (!holdWorkspaceSlide) return;
    if (!content) {
      holdWorkspaceSlide = false;
      return;
    }
    const heldAt = performance.now();
    // Pictures that report ready still paint in the frame that found them
    // ready, so the slide starts on the frame after.
    let drawnBefore = false;
    let frame = requestAnimationFrame(function check(now) {
      const drawn = pictographDrawState(content) === "drawn";
      if (drawnBefore || now - heldAt >= WORKSPACE_HOLD_CAP) {
        holdWorkspaceSlide = false;
        return;
      }
      drawnBefore = drawn;
      frame = requestAnimationFrame(check);
    });
    return () => cancelAnimationFrame(frame);
  });
  // Play folds the tools away the moment it is asked for, while the player
  // is still loading, and a failed load brings them back the same way. That
  // change, and Stop's, moves on the compositor: the panels take their end
  // layout at once and the tools and the button row travel by transform, so
  // the motion keeps going while the player mounts. Assemble's Complete takes
  // the same move when it starts the player; when it does not (a letter still
  // on its way, a sideways phone), and for the save view, the fold keeps the
  // layout slide.
  const isPreviewFold = $derived(panelState.isWorkspacePreviewChosen);
  let appliedPreviewFold = false;
  const playFoldMoves = () =>
    isPreviewFold !== appliedPreviewFold && !isSaveView;
  $effect(() => {
    appliedPreviewFold = isPreviewFold;
  });
  const showHistoryRecovery = $derived(
    !hasWorkspaceContent &&
      !isInputMode &&
      !ownsFullWorkspace &&
      CreateModuleState.sequenceState.currentSequence === null &&
      (CreateModuleState.canUndo || CreateModuleState.canRedo)
  );

  // While the preview is showing, a click on anything that isn't a control or
  // the player itself returns to the card, like a lightbox backdrop. The press
  // has to start on background too, so a scrub released off the player (whose
  // click lands on the shared ancestor) doesn't close it.
  const PLAYBACK_FOREGROUND =
    '[data-playback-foreground], button, a, input, select, textarea, label, [contenteditable], [role="button"], [role="slider"], [role="menu"], [role="listbox"], [role="dialog"], [aria-haspopup]';
  let playbackPressOnBackground = false;

  function isPlaybackBackground(target: EventTarget | null) {
    return target instanceof Element && !target.closest(PLAYBACK_FOREGROUND);
  }

  function notePlaybackPress(event: PointerEvent) {
    playbackPressOnBackground =
      isWorkspacePlayback && isPlaybackBackground(event.target);
  }

  function dismissPlaybackOnBackground(event: MouseEvent) {
    const pressedBackground = playbackPressOnBackground;
    playbackPressOnBackground = false;
    if (!isWorkspacePlayback || event.defaultPrevented) return;
    // Keyboard-synthesized clicks have no press; only pointer clicks count.
    if (!pressedBackground || !isPlaybackBackground(event.target)) return;
    // A modal on top owns its own backdrop; the preview keeps running.
    if (hasOpenModalLayer()) return;
    panelState.stopWorkspacePlayback();
  }

  function handleWorkspaceUndo() {
    if (isConstructWorkbench(navigationState.activeTab)) {
      logConstructImmediateUndo();
    }
  }

  // Color border based on active CREATE tab (for visual workspace distinction)
  const workspaceBorderColor = $derived.by(() => {
    const activeTab = navigationState.activeTab;

    // Map each creation mode to its color (20% opacity for subtle border)
    switch (activeTab) {
      case "construct":
      case "loop":
        return "rgba(59, 130, 246, 0.2)"; // Blue
      case "assemble":
        return "rgba(6, 182, 212, 0.2)"; // Cyan
      case "generate":
        return "rgba(245, 158, 11, 0.2)"; // Gold
      default:
        return "rgba(255, 255, 255, 0.1)"; // Default
    }
  });

  // Measure button panel height dynamically
  $effect(() => {
    if (!buttonPanelElement) {
      buttonPanelHeight = 0;
      return;
    }

    // Take the height from the observer entry. Reading offsetHeight here
    // forced a layout whenever an earlier observer callback had dirtied the
    // page, as a remounting Generate panel does. The first entry arrives
    // before the first paint, so no synchronous read is needed on mount —
    // except under the start placement morph, which captures its landing
    // frame before any observer runs: without the bar's padding the start
    // cell would be captured lower than where it settles.
    if (isStartPlacementMorphCapturing()) {
      buttonPanelHeight = Math.round(
        buttonPanelElement.getBoundingClientRect().height
      );
    }
    // Stepping aside lifts the bar out of its wrapper. Its height is kept
    // meanwhile, so the room under the workspace grows back to the same size
    // when the bar returns instead of growing from nothing.
    const resizeObserver = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.borderBoxSize?.[0];
      if (box && !bottomBarStepsAside)
        buttonPanelHeight = Math.round(box.blockSize);
    });
    resizeObserver.observe(buttonPanelElement, { box: "border-box" });

    return () => resizeObserver.disconnect();
  });
</script>

{#snippet compactSaveAction()}
  {#if canSaveToLibrary}
    <div
      class="compact-save-action"
      in:controlArrive|global={bottomControlPresence}
      out:controlLeave|global={bottomControlPresence}
    >
      <SaveToLibraryButton
        sequence={currentSequence}
        onclick={() => panelState.openSaveToLibraryPanel()}
      />
    </div>
  {/if}
{/snippet}

{#snippet workspacePanel()}
  <!-- Workspace Panel - Visible based on tab and content -->
  <!-- Background click is a pointer shortcut; Escape, the corner X and Stop
       are the keyboard-reachable exits. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    bind:this={workspaceContainerRef}
    class="workspace-container"
    class:workspace-collapsed={!shouldShowWorkspace || phoneSaveScreen}
    inert={phoneSaveScreen}
    class:assemble-workspace={isAssembleTab}
    class:playback-dismissible={isWorkspacePlayback}
    style:--workspace-border-color={workspaceBorderColor}
    onpointerdown={notePlaybackPress}
    onclick={dismissPlaybackOnBackground}
  >
    <!-- Workspace Content Area -->
    <div class="workspace-content">
      <!-- Its code is fetched on idle, so the first sequence mounts in the
           same task that opens the workspace instead of arriving mid-slide.
           It still unmounts whenever the workspace empties. -->
      <LazyMount
        loader={() => import("./CreationWorkspaceArea.svelte")}
        active={Boolean(hasWorkspaceContent)}
        keepAlive={false}
        prefetch
        debugName="CreationWorkspaceArea"
        props={{
          animatingStepNumber,
          currentDisplayWord,
          roomHeight: showSavePreviewSwitch
            ? saveSwitchRoom
            : buttonPanelHeight +
              (isAssembleComplete && !isWorkspaceTheater
                ? ASSEMBLE_COMPLETE_ROW_ROOM
                : 0),
          roomEases: saveRoomEases,
          theater: isWorkspaceTheater,
          stageInert: assembleTunnelShown,
          headerFolded: foldHeaderForPreview,
          compactToolbar: useCompactToolbar,
          onHeaderHeightChange: noteWorkspaceHeaderHeight,
          isSideBySideLayout: useSideBySidePanels,
          letterSources: currentLetterSources,
          ...(toolPanelRef?.getAnimationStateRef?.()
            ? { animationStateRef: toolPanelRef.getAnimationStateRef() }
            : {}),
        }}
      >
        <!-- Marks the beat grid as still coming, so a Create entry waits
             for it instead of revealing an empty workspace. -->
        {#snippet placeholder()}
          {#if hasWorkspaceContent}
            <div class="workspace-area-pending" aria-hidden="true"></div>
          {/if}
        {/snippet}
      </LazyMount>
      {#if !hasWorkspaceContent && isAssembleTab}
        <div class="assemble-workspace-placeholder">
          <i class="fas fa-layer-group" aria-hidden="true"></i>
          <p>
            {t(
              firstTapLineKey(
                CreateModuleState.assembleTabState?.assembleBuilderState
                  ?.activeHand
              )
            )}
          </p>
        </div>
      {/if}
    </div>

    {#if shouldShowWorkspace && !useCompactToolbar && !controlsStepAside}
      <div
        class="workspace-history-actions"
        inert={!!panelState.workspacePlayback || assembleTunnelShown}
        in:controlArrive={topControlPresence}
        out:controlLeave={topControlPresence}
      >
        <UndoButton {CreateModuleState} onAction={handleWorkspaceUndo} />
        <UndoButton {CreateModuleState} direction="redo" />
      </div>
    {/if}

    {#if shouldShowWorkspace && !useCompactToolbar && canSaveToLibrary && !controlsStepAside}
      <!-- Rides a PanelGroup compositor edge (data-panel-flip), like the
           button row: the workspace takes its end width at once. -->
      <div
        class="workspace-save-action"
        data-panel-flip="workspace-save"
        in:controlArrive={topControlPresence}
        out:controlLeave={topControlPresence}
      >
        <SaveToLibraryButton
          sequence={currentSequence}
          onclick={() => panelState.openSaveToLibraryPanel()}
        />
      </div>
    {/if}

    <!-- Button Panel - Shows when workspace is visible. The wrapper stays while
         the controls step aside, so its height is still there to come back to.
         Each control carries its own presence, in ButtonPanel. -->
    {#if shouldShowWorkspace}
      <div class="button-panel-wrapper" bind:this={buttonPanelElement}>
        {#if !bottomBarStepsAside}
          <ButtonPanel
            {onClearSequence}
            {onViewSequence}
            compact={useCompactToolbar}
            trailingActions={compactSaveAction}
            arrivalLead={landingLeft}
            animateControls={() => controlsMayAnimate}
            stepSelected={isStepEditorView}
          />
        {/if}
      </div>
    {/if}

    <!-- Comes up in the room under the workspace as the bar leaves it. -->
    {#if showSavePreviewSwitch}
      <div
        class="save-preview-slot"
        style:height="{saveSwitchRoom}px"
        style:padding-top="{SAVE_SWITCH_GAP_ABOVE}px"
        in:controlArrive={bottomControlPresence}
        out:controlLeave={bottomControlPresence}
      >
        <SavePreviewSwitch size={saveSwitchSize} />
      </div>
    {/if}

    <!-- Assemble's Complete row (Multiply, Build Another) and its tunnel,
         above the ButtonPanel by its measured height. -->
    {#if isAssembleComplete && !isWorkspaceTheater}
      <AssembleCompleteActions
        {panelState}
        sequence={currentSequence}
        revision={CreateModuleState.getActiveTabSequenceState()
          .currentSequenceRevision}
        top={workspaceHeaderHeight}
        barHeight={buttonPanelHeight}
        saveView={isSaveView}
        onbuildanother={onClearSequence}
        bind:covering={assembleTunnelCovers}
      />
    {/if}
  </div>
{/snippet}

{#snippet toolPanel()}
  <!-- Tool Panel -->
  <div
    class="tool-panel-container"
    class:has-clear-recovery={showHistoryRecovery && !showCompactHistory}
    style:--history-recovery-count={Number(CreateModuleState.canUndo) +
      Number(CreateModuleState.canRedo)}
    bind:this={toolPanelElement}
  >
    <!-- On phones Undo/Redo sit in the grid panel's empty top-left corner,
         clear of every grid point; that pair also undoes a Clear. -->
    {#if showCompactHistory && !isSaveView}
      <div
        class="compact-history-actions"
        inert={isWorkspacePlayback || assembleTunnelShown}
        in:controlArrive={topControlPresence}
        out:controlLeave={topControlPresence}
      >
        <UndoButton {CreateModuleState} onAction={handleWorkspaceUndo} quiet />
        <UndoButton {CreateModuleState} direction="redo" quiet />
      </div>
    {:else if showHistoryRecovery}
      <div
        class="clear-recovery-action"
        in:controlArrive={topControlPresence}
        out:controlLeave={topControlPresence}
      >
        {#if CreateModuleState.canUndo}
          <UndoButton {CreateModuleState} />
        {/if}
        {#if CreateModuleState.canRedo}
          <UndoButton {CreateModuleState} direction="redo" />
        {/if}
      </div>
    {/if}

    <div class="tool-panel-content">
      {#if (!hasWorkspaceContent || holdWorkspaceSlide) && isGeneratorTab}
        <div
          class="generate-empty-slot"
          in:growFade={generateHintMotion()}
          out:growFade={generateHintMotion()}
        >
          <GenerateEmptyState />
        </div>
      {/if}
      <CreationToolPanelSlot
        bind:toolPanelRef
        {currentDisplayWord}
        {onOptionSelected}
        onPracticeStepIndexChange={(index) => {
          panelState.setPracticeStepIndex(index);
        }}
        {onOpenFilters}
        {onCloseFilters}
        saveScreen={phoneSaveScreen}
      />
    </div>
  </div>
{/snippet}

<div
  bind:this={layoutWrapperRef}
  class="layout-wrapper"
  class:construct-phone-tier={constructPhoneSizes !== null}
  class:construct-phone-corner={constructPhoneCorner}
>
  <PanelGroup
    direction={useSideBySidePanels ? "horizontal" : "vertical"}
    bind:sizes={panelSizes}
    gap={0}
    holdMotion={holdWorkspaceSlide}
    compositorEdge={playFoldMoves}
    panels={[
      {
        id: "create-workspace",
        content: workspacePanel,
        defaultSize: defaultPanelSizes[0],
        fixedSize: !shouldShowWorkspace || phoneSaveScreen ? "0px" : undefined,
        resizable: false,
        // The step grid lays out once at its final size and the opening
        // edge uncovers it, rather than resizing every pictograph per frame.
        revealContent: true,
      },
      {
        id: "create-tool-panel",
        content: toolPanel,
        defaultSize: defaultPanelSizes[1],
        fixedSize:
          !isSaveView && (isPreviewFold || isAssembleComplete)
            ? "0px"
            : undefined,
        resizable: false,
        // Play folds the tools away, unless the save view is in them. Their
        // cards keep the size they had and the closing edge covers them,
        // instead of re-laying out every card (and their container-query
        // padding) on each frame of the slide.
        revealContent: true,
      },
    ]}
  />
</div>

<!-- Spotlight Modal - Replaced with /sequence/[id] route navigation -->

<style>
  .layout-wrapper {
    display: flex;
    height: 100%;
    width: 100%;
    overflow: hidden;

    /* View Transitions API - use unique name to avoid duplicates */
    view-transition-name: create-workspace-layout;
  }

  /* On Construct's phone tier every control around the work (Undo, Redo,
     Save, the letter-type tabs and the picker's icon buttons) reads this
     token, so one value here drops them from 44px to 40px. Austen chose 40 on
     2026-10-22 so the rows give their height to the pictographs; it stays
     above the 24px WCAG 2.2 floor and Material's 40dp dense minimum. The
     app's mobile nav sits outside this wrapper and keeps 44px.
     The bar under the steps goes further: on a phone (ButtonPanel's narrow
     container query reads these) every control in it, Play and Viewer
     included, is 36px, the law's phone size, on one centre line with 4px
     around it, so the bar is 44px where it was 62px (Austen liked the
     tighter bars, 2026-11-13). */
  .layout-wrapper.construct-phone-tier {
    --min-touch-target: 40px;
    --workspace-rail-touch-target: 36px;
    --workspace-rail-play-size: 36px;
    --workspace-rail-padding: 4px;
  }

  /* While a step is open on the phone tier, the top row keeps the tier's
     40px: Undo, Redo and Save in whichever of their two homes they sit (a
     step open swaps them to the workspace ones), and the word between them,
     whose room the workspace reads from the same size. The bar under the
     steps keeps its editing size: shrinking it would hand the step editor
     18px and change which arrangement the editor picks. */
  .layout-wrapper.construct-phone-corner
    :is(
      .workspace-container,
      .compact-history-actions,
      .compact-save-action,
      .workspace-history-actions,
      .workspace-save-action
    ) {
    --min-touch-target: 40px;
  }

  /* The start placement morph flies one card over a live workspace slide.
     Captured, this layout would freeze into a crossfading picture instead. */
  :global(html.construct-start-morph-active) .layout-wrapper {
    view-transition-name: none;
  }

  /* Shared container styles */
  .workspace-container,
  .tool-panel-container {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-width: 0;
    min-height: 0;
  }

  /* While Play or Stop moves the edge on the compositor, the workspace has
     already taken its end size. On Stop the outgoing player keeps its larger
     box, and these clips would cut it off at the new edge before the rising
     tools reach it. The panel group still clips at its own edge. */
  :global(.panel-group[data-panel-motion="compositor"])
    .workspace-container:not(.workspace-collapsed),
  :global(.panel-group[data-panel-motion="compositor"])
    .workspace-container
    > .workspace-content {
    overflow: visible;
  }

  .workspace-container {
    container-type: inline-size;
    container-name: create-workspace;
    position: relative;

    /* Colored border for visual workspace distinction */
    border: 1px solid var(--workspace-border-color, var(--theme-stroke));
    border-radius: 8px;

    /* Smooth opacity and border transitions */
    opacity: 1;
    transition:
      opacity var(--duration-dramatic) var(--ease-standard),
      border-color var(--duration-emphasis) var(--ease-standard);
  }

  .workspace-container {
    --workspace-leading-actions-width: calc(
      var(--min-touch-target, 44px) * 2 + var(--settings-spacing-sm, 8px)
    );
    /* Save alone, as the icon it folds to at 500px and under; the header's
       phone tier gives the word everything left of it. */
    --workspace-trailing-actions-width: var(--min-touch-target, 44px);
  }

  .workspace-history-actions {
    position: absolute;
    top: 8px;
    left: 12px;
    z-index: 161;
    display: flex;
    gap: var(--settings-spacing-sm, 8px);
    pointer-events: auto;
    interpolate-size: allow-keywords;
  }

  .workspace-save-action {
    interpolate-size: allow-keywords;
    --workspace-action-label-display: inline;
    --workspace-action-width: auto;
    --workspace-action-gap: 8px;
    --workspace-action-padding-inline: 16px;
    --workspace-action-radius: 999px;
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 161;
    display: flex;
    gap: var(--settings-spacing-sm, 8px);
    pointer-events: auto;
  }

  @container create-workspace (max-width: 500px) {
    .workspace-save-action {
      --workspace-action-label-display: none;
      --workspace-action-label-opacity: 0;
      --workspace-action-width: var(--min-touch-target, 44px);
      --workspace-action-padding-inline: 0;
    }
  }

  /* While a preview plays the history pair is inert, and UndoButton shows
     its pressed-flat off look; no extra fade here. */

  /* Back is the left button and forward the right one in every language, as
     the steps they walk through run. */
  .workspace-history-actions,
  .compact-history-actions,
  .clear-recovery-action {
    direction: ltr;
  }

  /* The rail's zones let taps through to the grid; this wrapper is authored
     here, so ButtonPanel's own wrapper rule doesn't reach it. */
  .compact-save-action {
    pointer-events: auto;
  }

  /* Same corner as the clear-recovery Undo, which this pair replaces. */
  .compact-history-actions {
    position: absolute;
    top: clamp(6px, 1.5cqh, 14px);
    left: clamp(6px, 1.5cqw, 18px);
    z-index: 160;
    display: flex;
    gap: var(--settings-spacing-sm, 8px);
    pointer-events: auto;
  }

  .compact-save-action {
    display: grid;
    place-items: center;
  }

  /* Signals that the empty space around the preview closes it. */
  .workspace-container.playback-dismissible {
    cursor: pointer;
  }

  /* Collapsed state - invisible but still in layout flow */
  .workspace-container.workspace-collapsed {
    opacity: 0;
    pointer-events: none;
    border-color: transparent;
  }

  .workspace-content {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
  }

  .assemble-workspace-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--settings-spacing-sm, 8px);
    padding: var(--settings-spacing-lg, 20px);
    color: var(--theme-text-dim);
    text-align: center;
  }

  .assemble-workspace-placeholder i {
    font-size: var(--font-size-lg, 18px);
    color: var(--theme-accent);
  }

  .assemble-workspace-placeholder p {
    margin: 0;
    font-size: var(--font-size-min, 14px);
  }

  .button-panel-wrapper {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    /* Must be above drawer content (z-index: 150) so buttons remain clickable
       when slide-in panels are open */
    z-index: 160;
    /* Allow taps to pass through empty areas to the step grid below */
    pointer-events: none;
  }

  /* The same box as the room under the workspace, so the switch stays clear of
     whatever the workspace is showing. */
  .save-preview-slot {
    box-sizing: border-box;
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 161;
    display: flex;
    align-items: center;
    justify-content: center;
    padding-inline: var(--settings-spacing-sm, 8px);
    pointer-events: none;
  }

  .tool-panel-container {
    position: relative;
    container-type: size;
    container-name: tool-panel;
    /* The lower pane is the main panel of every Create method, so it paints
       the theme's panel surface. Its pickers and editors put white text and
       labels straight on this box; left transparent, they sat on the raw
       scene, and Celestial's daylight sky turned them white on white. The
       workspace above keeps the scene. */
    background: var(--theme-panel-bg);
    --settings-generate-panel-max-height: min(65cqh, 750px);
    --settings-generate-panel-half-max-height: min(32.5cqh, 375px);
    /* The Level selector is pinned to the top of the settings panel and owns
       that band outright. Both the toolbar (as its min-height) and the Generate
       empty state (as its top floor) read this one number, so the empty state
       cannot drift up over the selector when its content grows. */
    --generate-level-toolbar-height: 4.75rem;
  }

  @media (min-width: 1680px) {
    .tool-panel-container {
      --settings-generate-panel-max-height: min(70cqh, 56rem);
      --settings-generate-panel-half-max-height: min(35cqh, 28rem);
      --generate-level-toolbar-height: 5.25rem;
    }
  }

  @media (min-width: 2600px) {
    .tool-panel-container {
      --settings-generate-panel-max-height: min(72cqh, 70rem);
      --settings-generate-panel-half-max-height: min(36cqh, 35rem);
      --generate-level-toolbar-height: 6.25rem;
    }
  }

  .tool-panel-container.has-clear-recovery {
    --picker-leading-action-offset: calc(
      var(--history-recovery-count, 1) *
        (var(--min-touch-target, 48px) + var(--settings-spacing-sm, 8px))
    );
  }

  /* On stacked empty Generate screens the hint owns real space above the
     settings. The routed panel used to keep height: 100%, which added the
     hint's height on top and pushed Generate underneath the mobile nav. The
     column holds whether or not the hint is there: switched on only with the
     hint, it switched off the moment Generate was tapped, while the hint was
     still collapsing, and the settings jumped 116px taller under it. */
  .tool-panel-content {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .tool-panel-content > :global(.tool-panel-wrapper) {
    flex: 1 1 0;
    height: auto;
    min-height: 0;
  }

  /* The hint's own box, so it can collapse in step with the workspace slide. */
  .generate-empty-slot {
    flex-shrink: 0;
  }

  .clear-recovery-action {
    display: flex;
    gap: var(--settings-spacing-sm, 8px);
    position: absolute;
    top: clamp(6px, 1.5cqh, 14px);
    left: clamp(6px, 1.5cqw, 18px);
    z-index: 160;
    pointer-events: auto;
  }

  @media (min-width: 1100px) and (min-height: 700px) {
    /* Match the picker's shared 56px heading row so recovery shares the title's baseline. */
    .tool-panel-container:has(:global(.start-pos-picker))
      .clear-recovery-action {
      top: calc(14px + (56px - var(--min-touch-target, 44px)) / 2);
      left: clamp(24px, 2.5vw, 64px);
    }
  }

  /* The Generate-tab empty state (hint + first-run tour offer) now lives in
     GenerateEmptyState.svelte, rendered inside .tool-panel-container above. */
</style>
