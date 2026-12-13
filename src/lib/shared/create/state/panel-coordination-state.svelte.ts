/**
 * Create Module Panel Coordination State Factory
 *
 * Manages panel state for CreateModule's construction interface using Svelte 5 runes pattern.
 * Coordinates Edit Panel, Animation Panel, and Tool Panel interactions.
 *
 * **PANEL MUTUAL EXCLUSIVITY RULES:**
 * - Only ONE modal/slide panel can be open at a time
 * - Opening any panel automatically closes all other panels
 * - Panels: Edit, Animation, Share, Filter, LOOP, CreationMethod
 *
 * **PERSISTED PANEL STATES:**
 * - Sequence Actions Panel: open/closed state and mode (turns/transforms)
 * - Video Record Panel: open/closed state
 * - Export Panel Panel: open/closed state
 * - Step Editor Panel: open/closed state
 * - Save to Library Panel: open/closed state
 * Other panels reset on page refresh for predictable UX.
 *
 * Domain: Create module - Panel State Management for Sequence Construction
 * Extracted from CreateModule.svelte monolith to follow runes state management pattern.
 */

import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import type { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import type { Letter } from "#lib/shared/foundation/domain/models/letter.js";
import type { Orientation } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type {
  MandalaPathShape,
  MandalaRenderOptions,
} from "#lib/shared/mandala/domain/mandala-types.js";
import type {
  GridMode,
  GridPlacement,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { createPersistenceHelper } from "#lib/shared/state/utils/persistent-state.js";
import {
  forgetCustomizeOverlay,
  recallCustomizeScreen,
  rememberCustomizeOverlayOpen,
} from "#lib/shared/create/state/customize-overlay-hmr.js";
import type { ConstructOptionAudition } from "#lib/shared/create/domain/construct-option-audition.js";
import type { LoopGoalDisplay } from "#lib/shared/create/domain/loop-goal-display.js";
import { logSequenceActionsOpened } from "#lib/shared/create/analytics/sequence-action-events.js";
import type { SequenceActionsOpenSource } from "#lib/shared/create/domain/sequence-action-types.js";
import type { ResolvedPropConfig } from "#lib/shared/foundation/services/recorded-prop-intent.js";

// A plain import is safe: create-module-state-ref only imports types, so there
// is no runtime cycle back to this file. It used to be a lazy require(), which
// isn't defined in the browser's ES modules and which Vitest can't resolve, so
// a call that needed the selection never reached it.
import { getCreateModuleStateRef } from "#lib/shared/create/state/create-module-state-ref.svelte.js";

// Re-export TargetHand from standalone types file for backwards compatibility
// The type is defined in domain/types/panel-types.ts to break circular dependency
// with SequenceTransformer which also needs this type
export type { TargetHand } from "#lib/shared/create/domain/panel-types.js";

// Import for local use
import type { TargetHand } from "#lib/shared/create/domain/panel-types.js";

export interface MandalaViewerSelection {
  variant: MandalaRenderOptions["show"];
  pathShape: MandalaPathShape;
}

export type PendingGenerateCardEditorHandoff =
  | { kind: "step-editor" }
  | { kind: "mandala"; selection: MandalaViewerSelection };

const sequenceActionsPanelPersistence = createPersistenceHelper({
  key: "tka_sequence_actions_panel_open",
  defaultValue: false,
});

const videoRecordPanelPersistence = createPersistenceHelper({
  key: "tka_video_record_panel_open",
  defaultValue: false,
});

const exportPanelPersistence = createPersistenceHelper({
  key: "tka_export_panel_open",
  defaultValue: false,
});

const stepEditorPanelPersistence = createPersistenceHelper({
  key: "tka_step_editor_panel_open",
  defaultValue: false,
});

const saveToLibraryPanelPersistence = createPersistenceHelper({
  key: "tka_save_to_library_panel_open",
  defaultValue: false,
});

/**
 * Start/End placement options - passed to the start/end options sheet
 *
 * Uses a blocklist approach for start placements:
 * - Empty blockedStartPlacements = any placement allowed
 * - Placements in the array are excluded from random selection
 */
export interface StartEndOptions {
  /**
   * Blocked start placements - these placements will NOT be used.
   * Empty array means all placements are allowed ("Any").
   */
  blockedStartPlacements: GridPlacement[];
  /**
   * @deprecated Use blockedStartPlacements instead.
   * Single start placement constraint (legacy - for exact placement match).
   */
  startPlacement: PictographData | null;
  /**
   * @deprecated Use endPlacements. Kept so older persisted sessions and the
   * legacy single-select callers still resolve to a goal.
   */
  endPlacement: PictographData | null;
  /**
   * Allowed end placements — the sequence must end at one of them. Empty means
   * unconstrained ("Any"), the same way an empty blockedStartPlacements means
   * every start is allowed.
   *
   * Multi-select because the engine's goal has always been a `Set<string>`
   * (see SequenceBuilder.requiredEndPlacements); a single target was an
   * artifact of the option surface, and a wider set is strictly more feasible
   * than one hard target.
   */
  endPlacements: GridPlacement[];
  mustContainLetters: Letter[];
  mustNotContainLetters: Letter[];
  /**
   * Starting orientation for the left prop. Defaults to IN ("in/in").
   * Feeds the engine's leftStartOrientation override (seeds beat 0 +
   * propagates forward). Undefined = engine default (IN).
   */
  leftStartOrientation?: Orientation;
  /**
   * Starting orientation for the right prop. Defaults to IN ("in/in").
   * Feeds the engine's rightStartOrientation override.
   */
  rightStartOrientation?: Orientation;
}

/** @deprecated Use StartEndOptions instead */
export type CustomizeOptions = StartEndOptions;

/**
 * Props for the Customize expanded overlay (Style + Start/End).
 * Rhythm was removed pending a finished rhythm-preset design; the generator
 * still honors config.durationTemplateId, there's just no customize UI for it.
 */
export interface CustomizeOverlayProps {
  constraintPreset: "smooth" | "mixed" | "choppy";
  handPathMode: "smooth" | "mixed" | "choppy";
  motionTypeFilter: "no-dash" | "prefer-dash" | null;
  startEndOptions: StartEndOptions | null;
  /** Generate vocabulary level active when the overlay opens. */
  level: number;
  gridMode: GridMode;
  isFreeformMode: boolean;
  /**
   * What "untouched" means on the host surface. Structurally identical to the
   * Customize card's CustomizeStyleBaseline; declared inline so shared state
   * doesn't have to import a feature type. Absent falls back to the production
   * defaults.
   */
  styleBaseline?: {
    constraintPreset: "smooth" | "mixed" | "choppy";
    handPathMode: "smooth" | "mixed" | "choppy";
    motionTypeFilter: "no-dash" | "prefer-dash" | null;
  };
  onConstraintPresetChange: (v: "smooth" | "mixed" | "choppy") => void;
  onHandPathModeChange: (v: "smooth" | "mixed" | "choppy") => void;
  onMotionTypeFilterChange: (v: "no-dash" | "mixed" | "prefer-dash") => void;
  onStartEndChange: ((options: StartEndOptions) => void) | null;
  /** "Reset all" — every persisted generation setting back to first-run. */
  onResetAll: (() => void) | null;
}

/** The generate bento cards that grow into their workspace. */
export type GenerateCardPanelId = "customize" | "loop" | "preset" | "tnd";

export interface PanelCoordinationState {
  // Choose Start picker state. The handler receives the tapped tile index:
  // 0 for the start tile, 1..n for step tiles (the pose after that step).
  get isShiftStartMode(): boolean;
  get shiftStartHandler(): ((tileIndex: number) => void) | null;

  enterShiftStartMode(handler: (tileIndex: number) => void): void;
  exitShiftStartMode(): void;

  // Edit Panel State
  get isEditPanelOpen(): boolean;
  get editPanelStepIndex(): number | null;
  get editPanelStepData(): StepData | null;
  get editPanelStepsData(): StepData[];

  openEditPanel(stepIndex: number, stepData: StepData): void;
  openBatchEditPanel(stepsData: StepData[]): void;
  closeEditPanel(): void;

  // Animation Panel State
  get isAnimationPanelOpen(): boolean;
  set isAnimationPanelOpen(value: boolean);
  get isAnimating(): boolean;

  openAnimationPanel(): void;
  closeAnimationPanel(): void;
  setAnimating(animating: boolean): void;

  // Sequence Transform Animation State
  get shouldOrbitAroundCenter(): boolean;

  triggerOrbitAnimation(): void;

  // Export Panel State (Multi-format sharing)
  get isExportPanelOpen(): boolean;
  get requestedExportFormat(): "animation" | "static" | null;
  /** View ID that increments on each open - use with {#key} to force component remount */
  get exportPanelViewId(): number;
  /** Guard flag to prevent transient close effects when reopening */
  get isExportPanelReopening(): boolean;

  openExportPanel(format?: "animation" | "static"): void;
  closeExportPanel(): void;
  clearRequestedExportFormat(): void;

  // Save to Library Panel State
  get isSaveToLibraryPanelOpen(): boolean;

  openSaveToLibraryPanel(): void;
  closeSaveToLibraryPanel(): void;

  /** The props the save view is about to save, which the card and the
   *  animation beside it draw. Null while the save view is closed, so the
   *  workspace goes back to the account's own props. */
  get savePreviewProps(): ResolvedPropConfig | null;
  setSavePreviewProps(config: ResolvedPropConfig | null): void;

  // Video Record Panel State
  get isVideoRecordPanelOpen(): boolean;
  set isVideoRecordPanelOpen(value: boolean);

  openVideoRecordPanel(): void;
  closeVideoRecordPanel(): void;

  // Filter Panel State
  get isFilterPanelOpen(): boolean;

  openFilterPanel(): void;
  closeFilterPanel(): void;

  // Sequence Actions Panel State
  get isSequenceActionsPanelOpen(): boolean;

  openSequenceActionsPanel(source?: SequenceActionsOpenSource): void;
  closeSequenceActionsPanel(): void;

  // Target Hand Selection (for single-hand transforms)
  get targetHand(): TargetHand;
  setTargetHand(hand: TargetHand): void;

  // A phone-width Assemble toolbar keeps one quiet row, so the Actions panel
  // carries Share and Clear instead. The toolbar sets this; the panel reads it.
  get isWorkspaceRailCompact(): boolean;
  setWorkspaceRailCompact(value: boolean): void;

  // Beat Editor Panel State (non-modal - allows click-through to pictographs)
  get isStepEditorPanelOpen(): boolean;
  /** The open editor replaced Sequence Actions; cleared when it closes. */
  get stepEditorReplacedActions(): boolean;
  get mandalaViewerSelection(): MandalaViewerSelection | null;
  get pendingGenerateCardEditorHandoff(): PendingGenerateCardEditorHandoff | null;

  openStepEditorPanel(): void;
  closeStepEditorPanel(): void;
  openMandalaViewer(selection: MandalaViewerSelection): void;
  closeMandalaViewer(): void;
  completeGenerateCardEditorHandoff(): void;

  // Tool Panel Dimensions (for sizing other panels)
  get toolPanelHeight(): number;
  setToolPanelHeight(height: number): void;

  get toolPanelWidth(): number;
  setToolPanelWidth(width: number): void;

  // Button Panel Height (for accurate slide panel positioning)
  get buttonPanelHeight(): number;
  setButtonPanelHeight(height: number): void;

  // Navigation bar height (responsive to bottom nav safe areas)
  get navigationBarHeight(): number;
  setNavigationBarHeight(height: number): void;

  // Combined height for slide panels (tool + button)
  get combinedPanelHeight(): number;

  // Practice Mode
  get practiceStepIndex(): number | null;
  setPracticeStepIndex(index: number | null): void;

  // LOOP Panel State
  get isLOOPPanelOpen(): boolean;
  get loopSelectedComponents(): Set<LOOPComponent> | null;
  get loopCurrentType(): LOOPType | null;
  get loopOnChange(): ((loopType: LOOPType) => void) | null;

  openLOOPPanel(
    currentType: LOOPType,
    selectedComponents: Set<LOOPComponent>,
    onChange: (loopType: LOOPType) => void
  ): void;
  setLoopSelectedComponents(components: Set<LOOPComponent>): void;
  closeLOOPPanel(): void;

  // Sequence Viewer State (triggers SequenceViewerDrawerHost on mobile, /sequence/[id] on desktop)
  get isSequenceViewerOpen(): boolean;

  openSequenceViewer(): void;
  closeSequenceViewer(): void;

  // Close all panels at once (for clear sequence, etc.)
  closeAllPanels(): void;

  // Derived: Any Panel Open (for UI hiding coordination)
  get isAnyPanelOpen(): boolean;

  /**
   * Which generate bento card is grown into its workspace, or null. At most
   * one of the four is open because every open call runs
   * closeAllPanels first. ExpandedCardStage renders from this.
   */
  get openGenerateCard(): GenerateCardPanelId | null;
  /** Close whichever generate card is open. No-op when none is. */
  closeGenerateCard(): void;

  // Preset Drawer State
  get isPresetDrawerOpen(): boolean;
  openPresetDrawer(): void;
  closePresetDrawer(): void;

  // Customize Overlay State (Style + Rhythm + Start/End in one overlay)
  get isCustomizeOverlayOpen(): boolean;
  get customizeOverlayProps(): CustomizeOverlayProps | null;

  openCustomizeOverlay(props: CustomizeOverlayProps): void;
  closeCustomizeOverlay(): void;
  /**
   * The latest Customize props, kept while the panel is closed: the card
   * hands them over when the page is idle and every open refreshes them.
   * ExpandedCardStage keeps the panel built from them between opens; each
   * open still delivers its own snapshot through customizeOverlayProps.
   */
  get customizeOverlayPrimer(): CustomizeOverlayProps | null;
  primeCustomizeOverlay(props: CustomizeOverlayProps): void;
  /**
   * Replace the open panel's snapshot, for a change made outside the panel
   * that it has to follow while open (the Level strip). Does nothing while
   * the panel is closed.
   */
  refreshCustomizeOverlay(props: CustomizeOverlayProps): void;

  // TnD panel state (Hands, Props, Match turns)
  get isTnDPanelOpen(): boolean;
  /** The one side a tap on half of the TnD card opens; null shows both. */
  get tndPanelSection(): "hands" | "props" | null;
  openTnDPanel(section?: "hands" | "props"): void;
  closeTnDPanel(): void;

  // Duration Preview Mode State (for live preview in duration pattern drawer)
  get isDurationPreviewMode(): boolean;
  get previewSequence(): SequenceData | null;
  get originalSequence(): SequenceData | null;

  enterDurationPreviewMode(sequence: SequenceData): void;
  exitDurationPreviewMode(apply: boolean): { sequence: SequenceData | null };
  setPreviewSequence(sequence: SequenceData): void;

  // Temporary contextual audition while a Construct option is held
  get optionAudition(): ConstructOptionAudition | null;
  enterOptionAudition(
    audition: Omit<ConstructOptionAudition, "requestId">
  ): void;
  exitOptionAudition(): void;

  /** The LOOP tab's waiting repeat, drawn by the workspace's step grid. */
  get loopGoal(): LoopGoalDisplay | null;
  setLoopGoal(goal: LoopGoalDisplay | null): void;

  get workspacePlayback(): {
    sequence: SequenceData;
    sourceTab: string;
  } | null;
  /** A fixed session whose player is loading while the editor stays visible. */
  get workspacePlaybackPreparation(): {
    sequence: SequenceData;
    sourceTab: string;
  } | null;
  /**
   * Revision of the source sequence the running playback session was started
   * from, or null when nothing is playing. Kept outside the session object so
   * re-basing it cannot change that object's identity — the workspace keys the
   * mounted player on it, so a new object restarts the animation from beat 0.
   */
  get workspacePlaybackSourceRevision(): number | null;
  /** The live playback intent used when the workspace opens the full viewer. */
  get workspacePlaybackHandoff(): {
    sequence: SequenceData;
    initialStep: number;
    playing: boolean;
  } | null;
  get workspacePlaybackPreparationError(): string | null;
  /** The preview is playing or loading, rather than the card showing or a
   *  failed load waiting on Retry. */
  get isWorkspacePreviewChosen(): boolean;
  /** The open preview is running rather than paused, as its player last
   *  reported. Not reactive: read it when asked, not in an effect. */
  get isWorkspacePlaybackPlaying(): boolean;
  /** The preview's effect list is open as a sheet docked over the workspace's
   *  button row (a phone held upright), so the row steps aside for it. */
  get isWorkspaceEffectSheetOpen(): boolean;
  setWorkspaceEffectSheetOpen(open: boolean): void;
  startWorkspacePlayback(
    sequence: SequenceData,
    sourceSequenceRevision: number,
    sourceTab?: string
  ): void;
  confirmWorkspacePlaybackReady(session: {
    sequence: SequenceData;
    sourceTab: string;
  }): void;
  failWorkspacePlaybackPreparation(
    session: { sequence: SequenceData; sourceTab: string },
    message?: string
  ): void;
  retryWorkspacePlayback(): void;
  updateWorkspacePlaybackProgress(
    session: { sequence: SequenceData; sourceTab: string },
    step: number,
    playing: boolean
  ): void;
  handoffWorkspacePlaybackToViewer(): void;
  stopWorkspacePlayback(): void;
  syncWorkspacePlaybackSource(
    sourceTab: string,
    sourceSequenceRevision: number
  ): void;
  /**
   * Move the running session's baseline from one revision to another without
   * interrupting it. For a sequence rewrite that playback does not care about:
   * a global prop-type swap stamps the new prop onto every motion, but the
   * animator and the notation rail both resolve prop type from settings, so the
   * motion the user is watching is unchanged. Only the exact delta the caller
   * observed is forgiven, so a real edit landing at the same time still stops
   * playback.
   */
  rebaseWorkspacePlayback(fromRevision: number, toRevision: number): void;

  // LOOP Completion Flow (triggers confirmation dialog in CreateModule)
  requestLoopCompletion(loopType: LOOPType): void;
  setLoopCompletionCallback(cb: (loopType: LOOPType) => void): void;
}

export function createPanelCoordinationState(): PanelCoordinationState {
  // Shift start mode state
  let isShiftStartMode = $state(false);
  let shiftStartHandler = $state<((tileIndex: number) => void) | null>(null);

  // Edit panel state
  let isEditPanelOpen = $state(false);
  let editPanelStepIndex = $state<number | null>(null);
  let editPanelStepData = $state<StepData | null>(null);
  let editPanelStepsData = $state<StepData[]>([]);

  // Animation panel state
  let isAnimationPanelOpen = $state(false);
  let isAnimating = $state(false);

  // Sequence transform animation state
  let shouldOrbitAroundCenter = $state(false);
  let orbitAnimationTimeout: ReturnType<typeof setTimeout> | null = null;

  // Export panel state (Multi-format sharing - persisted)
  let isExportPanelOpen = $state(exportPanelPersistence.load());
  let requestedExportFormat = $state<"animation" | "static" | null>(null);
  // View ID increments on each open - forces component remount to reinitialize animation
  let exportPanelViewId = $state(0);
  // Guard flag to prevent effects from seeing transient close during openExportPanel()
  let isExportPanelReopening = $state(false);

  // Save to Library panel state (persisted — survives dev HMR / refresh so the
  // panel isn't closed out from under the user mid-edit, matching export/editor)
  let isSaveToLibraryPanelOpen = $state(saveToLibraryPanelPersistence.load());
  // Set by the save view while it is open. Not persisted: the view sets it
  // again from its own Props row when it comes back after a refresh.
  let savePreviewProps = $state.raw<ResolvedPropConfig | null>(null);

  // Video record panel state (persisted)
  let isVideoRecordPanelOpen = $state(videoRecordPanelPersistence.load());

  let isFilterPanelOpen = $state(false);

  // Sequence Actions panel state (persisted)
  let isSequenceActionsPanelOpen = $state(
    sequenceActionsPanelPersistence.load()
  );

  // Target hand selection for single-hand transforms (default: both)
  let targetHand = $state<TargetHand>("both");

  // Set by the compact Assemble toolbar when it hands Share and Clear to the
  // Actions panel
  let isWorkspaceRailCompact = $state(false);

  // Beat Editor panel state (non-modal - doesn't participate in closeAllPanels)
  // Persisted so a dev HMR / page refresh restores the open editor instead of
  // closing it out from under the user.
  let isStepEditorPanelOpen = $state(stepEditorPanelPersistence.load());
  // True while the open editor is the one that took over from Sequence
  // Actions. The tool slot reads it to put the editor in place at once, so
  // the drawer slides away to reveal the editor instead of the tools.
  let stepEditorReplacedActions = $state(false);
  let mandalaViewerSelection = $state<MandalaViewerSelection | null>(null);
  let pendingGenerateCardEditorHandoff =
    $state.raw<PendingGenerateCardEditorHandoff | null>(null);

  // Auto-save panel open states
  $effect.root(() => {
    $effect(() => {
      void isVideoRecordPanelOpen;
      videoRecordPanelPersistence.setupAutoSave(isVideoRecordPanelOpen);
    });

    $effect(() => {
      void isSequenceActionsPanelOpen;
      sequenceActionsPanelPersistence.setupAutoSave(isSequenceActionsPanelOpen);
    });

    $effect(() => {
      void isExportPanelOpen;
      exportPanelPersistence.setupAutoSave(isExportPanelOpen);
    });

    $effect(() => {
      void isStepEditorPanelOpen;
      stepEditorPanelPersistence.setupAutoSave(isStepEditorPanelOpen);
    });

    $effect(() => {
      void isSaveToLibraryPanelOpen;
      saveToLibraryPanelPersistence.setupAutoSave(isSaveToLibraryPanelOpen);
    });
  });

  // Tool panel dimensions tracking
  let toolPanelHeight = $state(0);
  let toolPanelWidth = $state(0);

  // Button panel height tracking
  let buttonPanelHeight = $state(0);

  // Navigation bar height tracking (default to 64px)
  let navigationBarHeight = $state(64);

  // Practice mode
  let practiceStepIndex = $state<number | null>(null);

  // LOOP panel state
  let isLOOPPanelOpen = $state(false);
  let loopSelectedComponents = $state<Set<LOOPComponent> | null>(null);
  let loopCurrentType = $state<LOOPType | null>(null);
  let loopOnChange = $state<((loopType: LOOPType) => void) | null>(null);

  // Duration preview mode state (for live preview in duration pattern drawer)
  let isDurationPreviewMode = $state(false);
  let previewSequence = $state<SequenceData | null>(null);
  let originalSequence = $state<SequenceData | null>(null);
  let optionAudition = $state<ConstructOptionAudition | null>(null);
  let optionAuditionRequestId = 0;
  let loopGoal = $state.raw<LoopGoalDisplay | null>(null);
  let workspacePlayback = $state.raw<{
    sequence: SequenceData;
    sourceTab: string;
  } | null>(null);
  let workspacePlaybackPreparation = $state.raw<{
    sequence: SequenceData;
    sourceTab: string;
  } | null>(null);
  let workspacePlaybackPreparationError = $state<string | null>(null);
  let workspaceEffectSheetOpen = $state(false);
  let workspacePlaybackStep = 0;
  let workspacePlaybackPlaying = true;
  let workspacePlaybackHandoff = $state.raw<{
    sequence: SequenceData;
    initialStep: number;
    playing: boolean;
  } | null>(null);
  // Plain variable, not $state: the baseline is read imperatively by
  // syncWorkspacePlaybackSource, and nothing should re-render when it moves.
  let workspacePlaybackSourceRevision: number | null = null;
  let restoreStepEditorAfterPlayback = false;

  // Preset drawer state
  let isPresetDrawerOpen = $state(false);

  // TnD panel state
  let isTnDPanelOpen = $state(false);
  let tndPanelSection = $state<"hands" | "props" | null>(null);

  // Customize overlay state (Style + Rhythm + Start/End in one overlay)
  let isCustomizeOverlayOpen = $state(false);
  let customizeOverlayProps = $state<CustomizeOverlayProps | null>(null);
  let customizeOverlayPrimer = $state<CustomizeOverlayProps | null>(null);

  // Sequence Viewer state (triggers SequenceViewerDrawerHost on mobile, /sequence/[id] on desktop)
  let isSequenceViewerOpen = $state(false);

  // LOOP completion callback (set by CreateModule to handle the confirmation dialog flow)
  let loopCompletionCallback: ((loopType: LOOPType) => void) | null = null;

  /**
   * CRITICAL: Close all panels to enforce mutual exclusivity
   * This ensures only ONE panel is open at a time, preventing state conflicts
   */
  /**
   * Ends the quick preview without restoring the step editor. Used by
   * surfaces that need the editable card (step editor, duration preview,
   * shift-start) or run their own animation engine (viewer, export,
   * animation and video panels). The Stop button goes through
   * stopWorkspacePlayback, which does restore the editor.
   */
  function dropWorkspacePlayback() {
    workspacePlayback = null;
    workspacePlaybackPreparation = null;
    workspacePlaybackPreparationError = null;
    workspacePlaybackSourceRevision = null;
    restoreStepEditorAfterPlayback = false;
  }

  /**
   * CRITICAL: Close all panels to enforce mutual exclusivity
   * This ensures only ONE panel is open at a time, preventing state conflicts
   *
   * The quick preview is not a panel. Sheets and drawers that sit beside the
   * workspace (sequence actions, share, filter, generate settings) open over
   * a running preview and leave it running, and so does the save view; see
   * dropWorkspacePlayback for the surfaces that must end it.
   */
  function closeAllPanels() {
    workspacePlaybackHandoff = null;
    // Exit shift start mode
    isShiftStartMode = false;
    shiftStartHandler = null;

    // Close all modal/slide panels
    isEditPanelOpen = false;
    editPanelStepIndex = null;
    editPanelStepData = null;
    editPanelStepsData = [];

    isAnimationPanelOpen = false;
    isAnimating = false;

    isExportPanelOpen = false;
    requestedExportFormat = null;
    isSaveToLibraryPanelOpen = false;
    isVideoRecordPanelOpen = false;
    isFilterPanelOpen = false;
    isSequenceActionsPanelOpen = false;
    isStepEditorPanelOpen = false;
    stepEditorReplacedActions = false;
    mandalaViewerSelection = null;
    pendingGenerateCardEditorHandoff = null;

    isLOOPPanelOpen = false;
    loopSelectedComponents = null;
    loopCurrentType = null;
    loopOnChange = null;

    isCustomizeOverlayOpen = false;
    customizeOverlayProps = null;
    // Every way the overlay can close runs through here or closeCustomizeOverlay,
    // so this is where the dev-only "put it back after a hot reload" note is torn
    // up. Without it, opening some other panel would leave the note in place and
    // the next reload would reopen Customize on top of whatever you switched to.
    forgetCustomizeOverlay();

    isPresetDrawerOpen = false;
    isTnDPanelOpen = false;

    isSequenceViewerOpen = false;
    optionAudition = null;

    cancelDurationPreview();
  }

  // Duration preview is global state, but it is driven from the Sequence
  // Actions duration subview. Every close/replace path must end it, or
  // CreationWorkspaceArea keeps rendering the preview with no editor attached.
  function cancelDurationPreview() {
    isDurationPreviewMode = false;
    previewSequence = null;
    originalSequence = null;
  }

  function stopWorkspacePlayback() {
    if (!workspacePlayback && !workspacePlaybackPreparation) return;
    workspacePlayback = null;
    workspacePlaybackPreparation = null;
    workspacePlaybackPreparationError = null;
    workspacePlaybackSourceRevision = null;
    if (restoreStepEditorAfterPlayback) isStepEditorPanelOpen = true;
    restoreStepEditorAfterPlayback = false;
  }

  function closeCustomizeOverlay() {
    isCustomizeOverlayOpen = false;
    customizeOverlayProps = null;
    forgetCustomizeOverlay();
  }

  function closeLOOPPanel() {
    isLOOPPanelOpen = false;
    loopCurrentType = null;
    loopSelectedComponents = null;
    loopOnChange = null;
  }

  function closePresetDrawer() {
    isPresetDrawerOpen = false;
  }

  function closeTnDPanel() {
    isTnDPanelOpen = false;
  }

  return {
    // Shift Start Mode Getters
    get isShiftStartMode() {
      return isShiftStartMode;
    },
    get shiftStartHandler() {
      return shiftStartHandler;
    },

    enterShiftStartMode(handler: (tileIndex: number) => void) {
      dropWorkspacePlayback();
      isShiftStartMode = true;
      shiftStartHandler = handler;
    },

    exitShiftStartMode() {
      isShiftStartMode = false;
      shiftStartHandler = null;
    },

    // Edit Panel Getters
    get isEditPanelOpen() {
      return isEditPanelOpen;
    },
    get editPanelStepIndex() {
      return editPanelStepIndex;
    },
    get editPanelStepData() {
      return editPanelStepData;
    },
    get editPanelStepsData() {
      return editPanelStepsData;
    },

    openEditPanel(stepIndex: number, stepData: StepData) {
      dropWorkspacePlayback();
      closeAllPanels();
      editPanelStepIndex = stepIndex;
      editPanelStepData = stepData;
      editPanelStepsData = [];
      isEditPanelOpen = true;
    },

    openBatchEditPanel(stepsData: StepData[]) {
      dropWorkspacePlayback();
      closeAllPanels();
      editPanelStepsData = stepsData;
      editPanelStepIndex = null;
      editPanelStepData = null;
      isEditPanelOpen = true;
    },

    closeEditPanel() {
      isEditPanelOpen = false;
      editPanelStepIndex = null;
      editPanelStepData = null;
      editPanelStepsData = [];
    },

    // Animation Panel Getters
    get isAnimationPanelOpen() {
      return isAnimationPanelOpen;
    },
    set isAnimationPanelOpen(value: boolean) {
      isAnimationPanelOpen = value;
    },
    get isAnimating() {
      return isAnimating;
    },

    openAnimationPanel() {
      dropWorkspacePlayback();
      closeAllPanels();
      // Clear beat editor selection when opening animation panel
      const moduleState = getCreateModuleStateRef();
      if (moduleState?.sequenceState) {
        moduleState.sequenceState.clearSelection();
      }
      isAnimationPanelOpen = true;
    },

    closeAnimationPanel() {
      isAnimationPanelOpen = false;
    },

    setAnimating(animating: boolean) {
      isAnimating = animating;
    },

    // Sequence Transform Animation Getters
    get shouldOrbitAroundCenter() {
      return shouldOrbitAroundCenter;
    },

    triggerOrbitAnimation() {
      // Clear any existing timeout
      if (orbitAnimationTimeout) {
        clearTimeout(orbitAnimationTimeout);
      }

      // Set flag to true to enable arc-based prop animation
      shouldOrbitAroundCenter = true;

      // Auto-reset after animation completes (200ms to match grid rotation)
      orbitAnimationTimeout = setTimeout(() => {
        shouldOrbitAroundCenter = false;
      }, 200);
    },

    // Export Panel Panel Getters
    get isExportPanelOpen() {
      return isExportPanelOpen;
    },
    get requestedExportFormat() {
      return requestedExportFormat;
    },
    get exportPanelViewId() {
      return exportPanelViewId;
    },
    get isExportPanelReopening() {
      return isExportPanelReopening;
    },

    openExportPanel(format?: "animation" | "static") {
      const wasOpen = isExportPanelOpen;
      // Set guard flag BEFORE closeAllPanels to prevent effects from seeing transient close
      isExportPanelReopening = true;
      dropWorkspacePlayback();
      closeAllPanels();
      // Increment viewId when transitioning from closed to open
      // This forces remount after close, ensuring clean state
      if (!wasOpen) {
        exportPanelViewId++;
      }
      requestedExportFormat = format ?? null;
      isExportPanelOpen = true;
      // Clear guard flag after open completes
      isExportPanelReopening = false;
    },

    closeExportPanel() {
      isExportPanelOpen = false;
      requestedExportFormat = null;
    },

    clearRequestedExportFormat() {
      requestedExportFormat = null;
    },

    // Save to Library Panel Getters
    get isSaveToLibraryPanelOpen() {
      return isSaveToLibraryPanelOpen;
    },

    openSaveToLibraryPanel() {
      // Saving keeps whatever was showing: a running or loading preview
      // carries on beside the form. A failed one has only the bottom bar's
      // Retry, which save mode makes inert, so it goes back to the card. Save
      // also takes over from the step editor, as it does without a preview.
      if (workspacePlaybackPreparationError) dropWorkspacePlayback();
      restoreStepEditorAfterPlayback = false;
      closeAllPanels();
      // A pick from the last save must not flash on the card before the view
      // sets this save's props.
      savePreviewProps = null;
      isSaveToLibraryPanelOpen = true;
    },

    closeSaveToLibraryPanel() {
      isSaveToLibraryPanelOpen = false;
    },

    // Read through the open flag, so every way out of the save view (Cancel,
    // Escape, a save, another panel taking over) puts the card back on the
    // account's props without each of them having to clear it.
    get savePreviewProps() {
      return isSaveToLibraryPanelOpen ? savePreviewProps : null;
    },

    setSavePreviewProps(config: ResolvedPropConfig | null) {
      savePreviewProps = config;
    },

    // Video Record Panel Getters
    get isVideoRecordPanelOpen() {
      return isVideoRecordPanelOpen;
    },
    set isVideoRecordPanelOpen(value: boolean) {
      if (value) {
        // Opening should respect mutual exclusivity rules
        dropWorkspacePlayback();
        closeAllPanels();
      }

      isVideoRecordPanelOpen = value;
    },

    openVideoRecordPanel() {
      dropWorkspacePlayback();
      closeAllPanels();
      isVideoRecordPanelOpen = true;
    },

    closeVideoRecordPanel() {
      isVideoRecordPanelOpen = false;
    },

    // Filter Panel Getters
    get isFilterPanelOpen() {
      return isFilterPanelOpen;
    },

    openFilterPanel() {
      closeAllPanels();
      isFilterPanelOpen = true;
    },

    closeFilterPanel() {
      isFilterPanelOpen = false;
    },

    // Sequence Actions Panel Getters
    get isSequenceActionsPanelOpen() {
      return isSequenceActionsPanelOpen;
    },

    openSequenceActionsPanel(source: SequenceActionsOpenSource = "unknown") {
      // Only close other panels if this panel isn't already open
      // This prevents the panel from closing when beat operations update state
      if (!isSequenceActionsPanelOpen) {
        closeAllPanels();
        // Actions and the step editor are one mode at a time. Closing the
        // editor alone isn't enough: the selection survives, and the auto-open
        // effects put the editor right back. Dropping the selection here
        // covers every entry point (toolbar button, workflow, tab restore).
        //
        // A tab restore is treated like a tap. Under this rule the saved panel
        // can only be Actions if nothing was selected when the tab was left,
        // so clearing changes nothing there. It only matters for storage saved
        // before the rule, and one clean mode beats two half-open ones.
        getCreateModuleStateRef()?.sequenceState.exitMultiSelectMode();
        // Nothing is selected any more, so Stop has no editor to bring back.
        restoreStepEditorAfterPlayback = false;
        logSequenceActionsOpened(source);
      }
      isSequenceActionsPanelOpen = true;
    },

    closeSequenceActionsPanel() {
      isSequenceActionsPanelOpen = false;
      cancelDurationPreview();
    },

    // Target Hand Selection
    get targetHand() {
      return targetHand;
    },

    setTargetHand(hand: TargetHand) {
      targetHand = hand;
    },

    get isWorkspaceRailCompact() {
      return isWorkspaceRailCompact;
    },

    setWorkspaceRailCompact(value: boolean) {
      isWorkspaceRailCompact = value;
    },

    // Beat Editor Panel Getters (non-modal)
    get isStepEditorPanelOpen() {
      return isStepEditorPanelOpen;
    },

    get stepEditorReplacedActions() {
      return stepEditorReplacedActions;
    },

    get mandalaViewerSelection() {
      return mandalaViewerSelection;
    },

    get pendingGenerateCardEditorHandoff() {
      return pendingGenerateCardEditorHandoff;
    },

    openStepEditorPanel() {
      // Beat Editor is non-modal - it does NOT close other panels
      // This allows the user to click on pictographs while the panel is open
      // It does need the editable card, so a running preview ends here.
      dropWorkspacePlayback();
      // The one exception is Sequence Actions: selecting steps and acting on
      // the whole sequence are one mode at a time, and selection wins. Every
      // auto-open path (single step, multi-select, Actions' own Edit turns
      // tile) comes through here, so this is the one place that enforces it.
      const replacesActions = isSequenceActionsPanelOpen;
      if (replacesActions) {
        isSequenceActionsPanelOpen = false;
        cancelDurationPreview();
      }
      mandalaViewerSelection = null;
      if (
        isCustomizeOverlayOpen ||
        isLOOPPanelOpen ||
        isPresetDrawerOpen ||
        isTnDPanelOpen
      ) {
        pendingGenerateCardEditorHandoff = { kind: "step-editor" };
        return;
      }
      pendingGenerateCardEditorHandoff = null;
      // Keep the hand-off noted only while the editor stays open: a later
      // step click while it is open leaves it as it was.
      if (replacesActions || !isStepEditorPanelOpen) {
        stepEditorReplacedActions = replacesActions;
      }
      isStepEditorPanelOpen = true;
    },

    closeStepEditorPanel() {
      isStepEditorPanelOpen = false;
      stepEditorReplacedActions = false;
      mandalaViewerSelection = null;
      pendingGenerateCardEditorHandoff = null;
    },

    openMandalaViewer(selection: MandalaViewerSelection) {
      // The mandala uses the same non-modal drawer as the beat editor. Keeping
      // the drawer mounted lets a later pictograph click swap the editor back
      // in without closing and reopening the panel.
      if (
        isCustomizeOverlayOpen ||
        isLOOPPanelOpen ||
        isPresetDrawerOpen ||
        isTnDPanelOpen
      ) {
        pendingGenerateCardEditorHandoff = {
          kind: "mandala",
          selection,
        };
        return;
      }
      pendingGenerateCardEditorHandoff = null;
      mandalaViewerSelection = selection;
      isStepEditorPanelOpen = true;
    },

    closeMandalaViewer() {
      mandalaViewerSelection = null;
      isStepEditorPanelOpen = false;
      pendingGenerateCardEditorHandoff = null;
    },

    completeGenerateCardEditorHandoff() {
      const request = pendingGenerateCardEditorHandoff;
      pendingGenerateCardEditorHandoff = null;
      if (!request) return;

      mandalaViewerSelection =
        request.kind === "mandala" ? request.selection : null;
      isStepEditorPanelOpen = true;
    },

    // Tool Panel Dimensions
    get toolPanelHeight() {
      return toolPanelHeight;
    },

    setToolPanelHeight(height: number) {
      toolPanelHeight = height;
    },

    get toolPanelWidth() {
      return toolPanelWidth;
    },

    setToolPanelWidth(width: number) {
      toolPanelWidth = width;
    },

    // Button Panel Height
    get buttonPanelHeight() {
      return buttonPanelHeight;
    },

    setButtonPanelHeight(height: number) {
      buttonPanelHeight = height;
    },

    // Navigation Bar Height
    get navigationBarHeight() {
      return navigationBarHeight;
    },

    setNavigationBarHeight(height: number) {
      navigationBarHeight = height > 0 ? height : 64;
    },

    // Combined Height (navigation bar + tool + button panels)
    // Navigation bar is 64px (min-height from MobileNavigation.svelte)
    get combinedPanelHeight() {
      return navigationBarHeight + toolPanelHeight + buttonPanelHeight;
    },

    // Practice Mode
    get practiceStepIndex() {
      return practiceStepIndex;
    },

    setPracticeStepIndex(index: number | null) {
      practiceStepIndex = index;
    },

    // LOOP Panel Getters
    get isLOOPPanelOpen() {
      return isLOOPPanelOpen;
    },
    get loopSelectedComponents() {
      return loopSelectedComponents;
    },
    get loopCurrentType() {
      return loopCurrentType;
    },
    get loopOnChange() {
      return loopOnChange;
    },

    openLOOPPanel(
      currentType: LOOPType,
      selectedComponents: Set<LOOPComponent>,
      onChange: (loopType: LOOPType) => void
    ) {
      closeAllPanels();
      loopCurrentType = currentType;
      loopSelectedComponents = selectedComponents;
      loopOnChange = onChange;
      isLOOPPanelOpen = true;
    },

    setLoopSelectedComponents(components: Set<LOOPComponent>) {
      loopSelectedComponents = components;
    },

    closeLOOPPanel,

    // Customize Overlay Getters
    get isCustomizeOverlayOpen() {
      return isCustomizeOverlayOpen;
    },
    get customizeOverlayProps() {
      return customizeOverlayProps;
    },

    openCustomizeOverlay(props: CustomizeOverlayProps) {
      // Held across closeAllPanels, which tears the note up — otherwise a hot
      // reload reopens the overlay on the root list instead of the screen you
      // were reading when the file was saved.
      const screen = recallCustomizeScreen();
      closeAllPanels();
      customizeOverlayProps = props;
      customizeOverlayPrimer = props;
      isCustomizeOverlayOpen = true;
      rememberCustomizeOverlayOpen(screen);
    },

    closeCustomizeOverlay,

    get customizeOverlayPrimer() {
      return customizeOverlayPrimer;
    },

    primeCustomizeOverlay(props: CustomizeOverlayProps) {
      customizeOverlayPrimer = props;
    },

    refreshCustomizeOverlay(props: CustomizeOverlayProps) {
      if (!customizeOverlayProps) return;
      customizeOverlayProps = props;
      customizeOverlayPrimer = props;
    },

    // Preset Drawer Getters
    get isPresetDrawerOpen() {
      return isPresetDrawerOpen;
    },

    openPresetDrawer() {
      closeAllPanels();
      isPresetDrawerOpen = true;
    },

    closePresetDrawer,

    // TnD Panel Getters
    get isTnDPanelOpen() {
      return isTnDPanelOpen;
    },

    get tndPanelSection() {
      return tndPanelSection;
    },

    openTnDPanel(section?: "hands" | "props") {
      closeAllPanels();
      tndPanelSection = section ?? null;
      isTnDPanelOpen = true;
    },

    closeTnDPanel,

    // Sequence Viewer Getters
    get isSequenceViewerOpen() {
      return isSequenceViewerOpen;
    },

    openSequenceViewer() {
      dropWorkspacePlayback();
      closeAllPanels();
      isSequenceViewerOpen = true;
    },

    closeSequenceViewer() {
      isSequenceViewerOpen = false;
      workspacePlaybackHandoff = null;
    },

    // Close all panels at once
    closeAllPanels,

    // Derived: Check if any modal/slide panel is open
    get isAnyPanelOpen() {
      return (
        isEditPanelOpen ||
        isAnimationPanelOpen ||
        isExportPanelOpen ||
        isSaveToLibraryPanelOpen ||
        isVideoRecordPanelOpen ||
        isFilterPanelOpen ||
        isSequenceActionsPanelOpen ||
        isLOOPPanelOpen ||
        isCustomizeOverlayOpen ||
        isPresetDrawerOpen ||
        isTnDPanelOpen ||
        isSequenceViewerOpen
      );
    },

    get openGenerateCard(): GenerateCardPanelId | null {
      if (isCustomizeOverlayOpen) return "customize";
      if (isLOOPPanelOpen) return "loop";
      if (isPresetDrawerOpen) return "preset";
      if (isTnDPanelOpen) return "tnd";
      return null;
    },

    closeGenerateCard() {
      if (isCustomizeOverlayOpen) {
        closeCustomizeOverlay();
      } else if (isLOOPPanelOpen) {
        closeLOOPPanel();
      } else if (isPresetDrawerOpen) {
        closePresetDrawer();
      } else if (isTnDPanelOpen) {
        closeTnDPanel();
      }
    },

    // Duration Preview Mode
    get isDurationPreviewMode() {
      return isDurationPreviewMode;
    },
    get previewSequence() {
      return previewSequence;
    },
    get originalSequence() {
      return originalSequence;
    },

    enterDurationPreviewMode(sequence: SequenceData) {
      dropWorkspacePlayback();
      optionAudition = null;
      isDurationPreviewMode = true;
      originalSequence = sequence;
      previewSequence = sequence;
    },

    exitDurationPreviewMode(apply: boolean) {
      const result = apply ? previewSequence : originalSequence;
      isDurationPreviewMode = false;
      previewSequence = null;
      originalSequence = null;
      return { sequence: result };
    },

    setPreviewSequence(sequence: SequenceData) {
      previewSequence = sequence;
    },

    get optionAudition() {
      return optionAudition;
    },
    get loopGoal() {
      return loopGoal;
    },

    get workspacePlayback() {
      return workspacePlayback;
    },

    get workspacePlaybackPreparation() {
      return workspacePlaybackPreparation;
    },

    get workspacePlaybackSourceRevision() {
      return workspacePlaybackSourceRevision;
    },

    get workspacePlaybackHandoff() {
      return workspacePlaybackHandoff;
    },

    get workspacePlaybackPreparationError() {
      return workspacePlaybackPreparationError;
    },

    get isWorkspacePreviewChosen() {
      return (
        (!!workspacePlayback || !!workspacePlaybackPreparation) &&
        !workspacePlaybackPreparationError
      );
    },

    get isWorkspacePlaybackPlaying() {
      return !!workspacePlayback && workspacePlaybackPlaying;
    },

    get isWorkspaceEffectSheetOpen() {
      return workspaceEffectSheetOpen;
    },

    setWorkspaceEffectSheetOpen(open) {
      workspaceEffectSheetOpen = open;
    },

    startWorkspacePlayback(
      sequence,
      sourceSequenceRevision,
      sourceTab = "construct"
    ) {
      if (
        !sequence.steps.length ||
        workspacePlayback ||
        workspacePlaybackPreparation
      )
        return;
      const restoreEditor = isStepEditorPanelOpen;
      // The save view's switch starts the preview beside the form.
      const keepSaveView = isSaveToLibraryPanelOpen;
      closeAllPanels();
      isSaveToLibraryPanelOpen = keepSaveView;
      restoreStepEditorAfterPlayback = restoreEditor && !keepSaveView;
      // The fixed document can load while editing remains in place. It only
      // becomes active after its player reports a ready canvas.
      workspacePlaybackPreparation = {
        sequence: structuredClone($state.snapshot(sequence)),
        sourceTab,
      };
      workspacePlaybackPreparationError = null;
      workspacePlaybackStep = 0;
      workspacePlaybackPlaying = true;
      workspacePlaybackSourceRevision = sourceSequenceRevision;
    },

    confirmWorkspacePlaybackReady(session) {
      if (
        workspacePlaybackPreparation !== session ||
        workspacePlaybackPreparationError !== null
      )
        return;
      workspacePlayback = session;
      workspacePlaybackPreparation = null;
      workspacePlaybackPreparationError = null;
    },

    failWorkspacePlaybackPreparation(
      session,
      message = "Playback could not load."
    ) {
      if (workspacePlaybackPreparation !== session) return;
      // Retry lives in the bottom bar, which is inert in save mode. The switch
      // is the way back in there, so the failed attempt just ends.
      if (isSaveToLibraryPanelOpen) {
        dropWorkspacePlayback();
        return;
      }
      workspacePlaybackPreparationError = message;
    },

    retryWorkspacePlayback() {
      const session = workspacePlaybackPreparation;
      if (!session || !workspacePlaybackPreparationError) return;
      const retriedSession = {
        sequence: session.sequence,
        sourceTab: session.sourceTab,
      };
      workspacePlaybackPreparation = retriedSession;
      workspacePlaybackPreparationError = null;
      workspacePlaybackStep = 0;
      workspacePlaybackPlaying = true;
    },

    updateWorkspacePlaybackProgress(session, step, playing) {
      if (
        session !== workspacePlayback &&
        session !== workspacePlaybackPreparation
      )
        return;
      workspacePlaybackStep = step;
      workspacePlaybackPlaying = playing;
    },

    handoffWorkspacePlaybackToViewer() {
      const session = workspacePlayback ?? workspacePlaybackPreparation;
      if (!session) {
        closeAllPanels();
        isSequenceViewerOpen = true;
        return;
      }
      const handoff = {
        sequence: session.sequence,
        initialStep: workspacePlaybackStep,
        playing: workspacePlaybackPlaying,
      };
      dropWorkspacePlayback();
      closeAllPanels();
      workspacePlaybackHandoff = handoff;
      isSequenceViewerOpen = true;
    },

    stopWorkspacePlayback,

    syncWorkspacePlaybackSource(sourceTab, sourceSequenceRevision) {
      // Separate creation tabs can have the same revision counter.
      const session = workspacePlayback ?? workspacePlaybackPreparation;
      if (
        session &&
        (session.sourceTab !== sourceTab ||
          workspacePlaybackSourceRevision !== sourceSequenceRevision)
      )
        stopWorkspacePlayback();
    },

    rebaseWorkspacePlayback(fromRevision, toRevision) {
      if (!workspacePlayback && !workspacePlaybackPreparation) return;
      if (workspacePlaybackSourceRevision !== fromRevision) return;
      workspacePlaybackSourceRevision = toRevision;
    },

    enterOptionAudition(audition) {
      if (workspacePlayback) return;
      isDurationPreviewMode = false;
      previewSequence = null;
      originalSequence = null;
      optionAuditionRequestId += 1;
      optionAudition = {
        ...audition,
        requestId: optionAuditionRequestId,
      };
    },

    setLoopGoal(goal) {
      loopGoal = goal;
    },
    exitOptionAudition() {
      optionAudition = null;
    },

    // LOOP Completion Flow
    requestLoopCompletion(loopType: LOOPType) {
      loopCompletionCallback?.(loopType);
    },

    setLoopCompletionCallback(cb: (loopType: LOOPType) => void) {
      loopCompletionCallback = cb;
    },
  };
}
