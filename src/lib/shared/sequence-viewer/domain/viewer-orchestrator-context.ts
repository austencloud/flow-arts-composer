import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";
import type { VideoOpener } from "#lib/shared/share/domain/video-opener.js";
import type { getExportOptionsState } from "#lib/shared/animation-panel/state/export-options-state.svelte.js";
import type {
  AnimationPanelState,
  PlaybackMode,
} from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
import type { VideoExportProgress } from "#lib/shared/compose/domain/video-export-types.js";
import type {
  ExportDeliveryReport,
  ExportRequestOptions,
} from "#lib/shared/sequence-viewer/components/export-coordinator.svelte.js";
import type { Letter } from "#lib/shared/foundation/domain/models/letter.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StartPlacementData } from "#lib/shared/foundation/domain/models/start-placement-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { ResolvedAutoLayout } from "#lib/shared/render/services/container-aware-layout.js";
import type { TempoPracticeConfig } from "#lib/shared/sequence-viewer/services/tempo-practice-orchestrator.js";
import type { PracticeViewPrefs } from "#lib/shared/sequence-viewer/state/practice-view-prefs.svelte.js";
import type { PracticeGuide } from "#lib/shared/sequence-viewer/state/practice-guide-state.svelte.js";
import type { createTempoPracticeState } from "#lib/shared/sequence-viewer/state/tempo-practice-state.svelte.js";
import type { createViewerState } from "#lib/shared/sequence-viewer/state/viewer-state.svelte.js";
import type { SequenceViewerVisibilityState } from "#lib/shared/sequence-viewer/state/viewer-visibility-state.svelte.js";
import type { TunnelViewController } from "#lib/shared/sequence-viewer/tunnel/tunnel-view-controller.svelte.js";
import type { MandalaViewerController } from "#lib/shared/sequence-viewer/state/mandala-viewer-controller.svelte.js";
import type { PendingActionType } from "#lib/shared/sequence-viewer/services/pending-action-queue.js";
import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import type { ViewerPropHand } from "#lib/shared/sequence-viewer/state/viewer-prop-visibility-state.svelte.js";
import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
import type { CardPresentation } from "#lib/shared/share/domain/models/card-presentation.js";
import type { StepMap } from "#lib/shared/video-collaboration/domain/collaborative-video.js";
import type { HandLabeling } from "#lib/shared/video-collaboration/domain/hand-labeling.js";
import type {
  ImageCompositionProps,
  PropRenderingProps,
  ViewerPlaybackState,
} from "./viewer-prop-groups";
import type { createViewer3DState } from "#lib/shared/3d/state/viewer-3d-state.svelte.js";

export type ViewMode = "animation" | "image" | "split";
export type ExportType = "animation" | "image" | "both";
export type PlaybackSource = "animation" | "video";

export interface OrchestratorContext {
  sequence: SequenceData | null;
  effectiveSequence: SequenceData | null;
  hasSequence: boolean;

  isPlayingLocal: boolean;
  currentStepLocal: number;
  bpmLocal: number;
  currentLetter: Letter | null;
  currentStepData: StartPlacementData | StepData | null;
  highlightedStepIndex: number | null;
  animationLoading: boolean;
  cardReady: boolean;
  /** Built hidden ahead of an open; see the orchestrator's `dormant` prop. */
  dormant: boolean;
  ensureInteractiveServices: () => void;

  playbackSource: PlaybackSource;
  videoPlaybackBeatIndex: number | null;
  activeStepMap: StepMap | null;
  /** Null when no performance footage is on screen. */
  activeHandLabeling: HandLabeling | null;
  setPlaybackSource: (source: PlaybackSource) => void;
  setActiveStepMap: (beatMap: StepMap | null) => void;
  setActiveHandLabeling: (labeling: HandLabeling | null) => void;
  onVideoTimeUpdate: (currentTime: number) => void;
  modalAnimationState: AnimationPanelState;

  viewMode: ViewMode;
  isMobile: boolean;
  isFullscreen: boolean;
  fullscreenControlsVisible: boolean;
  fullscreenStackVertical: boolean;
  editingPane: "animation" | "image" | "video-upload" | null;

  isExportMode: boolean;
  exportType: ExportType | null;
  exportOptions: ReturnType<typeof getExportOptionsState>;
  isExporting: boolean;
  exportProgress: VideoExportProgress | null;
  exportError: string | null;
  previewBlobUrl: string | null;
  singlePlayDuration: number;

  practiceActive: boolean;
  practiceRunning: boolean;
  practiceCountdown: number;
  practiceState: ReturnType<typeof createTempoPracticeState>;
  practiceViewPrefs: PracticeViewPrefs;
  metronomeEnabled: boolean;
  handleToggleMetronome: () => void;
  mirrorEnabled: boolean;
  handleToggleMirror: () => void;
  /** Mirror camera state and the cockpit line's camera / coach sentence. */
  practiceGuide: PracticeGuide;
  /** Lets the shell leave practice its own way when a run ends by itself. */
  setOnPracticeRunEnded: (cb: (() => void) | null) => void;

  collectionPropType?: PropType | null;
  leftPropType: PropType | undefined;
  rightPropType: PropType | undefined;
  catDogModeEnabled: boolean | undefined;
  /** What the Props picker addresses: both hands, or one. Opens on both. */
  propHand: ViewerPropHand;
  setPropHand: (hand: ViewerPropHand) => void;
  handlePropTypeChange: (
    propType: PropType,
    hand?: ViewerPropHand
  ) => void;
  fanAppearance: FanAppearance;
  handleFanAppearanceChange: (appearance: FanAppearance) => void;

  imgShowWord: boolean;
  imgShowStartPos: boolean;
  imgShowDifficulty: boolean;
  imgShowStepNumbers: boolean;
  imgShowNotes: boolean;
  imgCustomNotesText: string;
  imgDarkMode: boolean;

  isSyncToggling: boolean;
  isSyncActive: boolean;
  isSyncConnected: boolean;
  canvasReady: boolean;
  onRenderProgress: (loaded: number, total: number) => void;

  isLoggedIn: boolean;
  /** Signed in to a real account, not a guest. Video uploads need one: the
   *  database takes a video record only from a full account, so a guest's
   *  upload is always refused. */
  isFullAccount: boolean;
  isOwned: boolean;
  isOwnedLibraryRecord: boolean;
  isSaved: boolean;
  isSaving: boolean;
  isPublished: boolean;
  isFavorite: boolean;
  handleFavoriteToggle: () => void;
  handlePublishAction: () => Promise<void>;
  handleUnpublishAction: () => Promise<void>;
  saveCardPresentation: (presentation: CardPresentation) => Promise<boolean>;

  playbackMode: PlaybackMode;
  handlePlaybackModeChange: (mode: PlaybackMode) => void;
  handlePlaybackToggle: () => void;
  handleBpmChange: (bpm: number) => void;
  handleStepClick: (stepIndex: number) => void;
  handleProgressBarSeek: (targetStep: number) => void;
  handleProgressBarScrubStart: () => void;
  handleProgressBarScrubEnd: () => void;
  enterEditMode: (pane: "animation" | "image" | "video-upload") => void;
  exitEditMode: () => void;
  enterFullscreen: () => void;
  immersive: boolean;
  toggleImmersive: (host: HTMLElement | null) => Promise<void> | void;
  exitFullscreen: () => void;
  handleFullscreenTap: () => void;
  /** Resolves `false` when the export was refused before any render started. */
  handleExport: (options?: ExportRequestOptions) => Promise<boolean>;
  resolvedCardAutoLayout: ResolvedAutoLayout | null;
  setResolvedCardAutoLayout: (layout: ResolvedAutoLayout | null) => void;
  handleCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  /** Captures the already-mounted 2D animation surface for share presentation. */
  captureAnimationPreview: () => string;
  /**
   * The image a shared 2D clip opens with, for the sheet's stage and as the
   * hold baked into the render. Empty in 3D, where no opener is offered.
   */
  captureVideoOpener: (kind: VideoOpener) => Promise<string>;
  handleSyncToggle: () => Promise<void>;
  handleOpenInCompose: (
    preset?: "stagger" | "mirror" | "combo-export"
  ) => Promise<void>;
  handleEdit: () => void;
  handleSave: () => Promise<void>;
  handleVideoUpload: () => Promise<void>;
  handleShare: () => void;
  handleCopyLink: () => Promise<boolean>;
  /** Canonical share link for the current sequence. Seeds share-sheet captions. */
  getShareUrl: () => string;
  handleDelete: () => Promise<void>;
  handleOpenInBrowser: (pendingType?: PendingActionType | null) => void;
  invokeGatedAction: (
    type: PendingActionType,
    realHandler: (() => void) | (() => Promise<void>) | undefined
  ) => void;
  openSignInPrompt: () => void;
  handleUnifiedDarkModeToggle: () => void;
  /** Enter practice and start the run; false when the animation isn't ready. */
  enterPracticeMode: () => boolean;
  exitPracticeMode: () => void;
  handlePracticeStepLevel: (dir: 1 | -1) => void;
  handlePracticeToggleHold: () => void;
  handlePracticeSetConfig: (patch: Partial<TempoPracticeConfig>) => void;
  handlePracticeStop: () => void;
  onClose: () => void;
  stepHalfBeatBackward: () => void;
  stepHalfBeatForward: () => void;
  stepFullBeatBackward: () => void;
  stepFullBeatForward: () => void;
  restartToStart: () => void;
  handleCancelExport: () => void;
  handleRetryExport: () => void;
  dismissPreview: () => void;
  saveExportedVideo: () => Promise<void>;
  /** Reports how a finished video or card reached the person. Returns its undo. */
  setExportDeliveryListener: (
    listener: ((report: ExportDeliveryReport) => void) | null
  ) => () => void;
  /** Saves a film kept on the device; false when it is no longer there. */
  saveRetainedFilm: (filmId: string) => Promise<boolean>;

  playbackController: AnimationPlaybackController | null;
  /** Resolves `false` when the render was refused before it began. */
  handleArtExport: (args: {
    artType: "mandala" | "tunnel";
    controller: TunnelViewController;
    mandalaController: MandalaViewerController;
  }) => Promise<boolean>;

  splitPanePlayback: ViewerPlaybackState;
  splitPaneImageComposition: ImageCompositionProps;
  splitPanePropRendering: PropRenderingProps;

  renderMode: "2d" | "3d";
  /** Null until someone opens 3D; the state loads on first use. */
  viewer3DState: ReturnType<typeof createViewer3DState> | null;
  webgl2Available: boolean;
  countdownValue: number;
  isRecording3D: boolean;
  /** A 3D take remains active while its recipe is saved and render choice is pending. */
  sceneTakeActive: boolean;
  recordingElapsed: number;
  handleStopRecording: () => void;
  /** Non-null while the render card is up: recording has stopped and the
   *  offline render is waiting on a quality choice. */
  pendingFilmRender: { durationSeconds: number } | null;
  handleConfirmFilmRender: () => void;
  handleDiscardFilmRender: () => void;

  viewerState: ReturnType<typeof createViewerState>;
  viewerVisibility: SequenceViewerVisibilityState;
}
