import type { TrailSettings } from "#lib/shared/animation-engine/domain/types/trail-types.js";
import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import type { FanAppearance } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
import type { ResolvedAutoLayout } from "#lib/shared/render/services/container-aware-layout.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { HandLabeling } from "#lib/shared/video-collaboration/domain/hand-labeling.js";
import type { CameraFailureKind } from "#lib/shared/train/services/camera-failure.js";
import type { ArtExportEventSink } from "../domain/art-export-analytics";
import type { MandalaViewerController } from "../state/mandala-viewer-controller.svelte";
import type { TunnelViewController } from "../tunnel/tunnel-view-controller.svelte";
import type {
  ImageCompositionProps,
  PropRenderingProps,
  ViewerLayoutState,
  ViewerPlaybackState,
} from "../domain/viewer-prop-groups";
import type {
  ViewerActionSink,
  ViewerControlSink,
} from "../domain/viewer-control-analytics";
import type { SplitConfig } from "../services/viewer-state-persistence";
import type {
  TunnelComposition,
  TunnelSaveTarget,
} from "../tunnel/tunnel-composition";
import type { TunnelSavedCallback } from "../tunnel/tunnel-snapshot";
import type { ViewerPaneBox } from "./viewer-panel-layout";
import type { ExportStartResult } from "../domain/export-attempt-guard";

export type ViewerPaneSide = "left" | "right";

export interface ViewerSplitPaneProps {
  sequence: SequenceData;
  /** Null unless performance footage is on screen. */
  activeHandLabeling?: HandLabeling | null;
  playback: ViewerPlaybackState;
  imageComposition: ImageCompositionProps;
  propRendering: PropRenderingProps;
  layout: ViewerLayoutState;
  renderMode?: "2d" | "3d";
  bpm?: number;
  onBpmChange?: (bpm: number) => void;
  onSaveToLibrary?: () => void | Promise<void>;
  onPropChange?: (propType: PropType) => void;
  onFanAppearanceChange?: (appearance: FanAppearance) => void;
  onRenderProgress?: (loaded: number, total: number) => void;
  onFocusPane: (pane: "animation" | "image") => void;
  onUnfocusPane: () => void;
  onStepClick: (stepIndex: number) => void;
  onQrPlayClick?: () => void;
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  onChoreoCardContextMenu?: (x: number, y: number) => void;
  cardAutoLayoutOverride?: ResolvedAutoLayout | null;
  cardContainSizeMotion?: "focus" | "return" | "restore" | null;
  onAutoLayoutResolved?: (
    layout: ResolvedAutoLayout | null,
    width: number,
    height: number
  ) => void;
  onPlaybackToggle?: () => void;
  onSystemPlaybackChange?: (
    playing: boolean,
    source: "system_3d_loading"
  ) => void;
  onProgressBarSeek?: (targetStep: number) => void;
  onProgressBarScrubStart?: () => void;
  onProgressBarScrubEnd?: () => void;
  playbackMode?: "continuous" | "step";
  onPlaybackModeChange?: (mode: "continuous" | "step") => void;
  onSceneReadyChange?: (ready: boolean) => void;
  rerenderTrigger?: number;
  /** Force a renderer-handle-capable 3D backend for recording/export. */
  rendererHandleRequired?: boolean;
  splitConfig?: SplitConfig;
  isLoggedIn?: boolean;
  onVideoUpload?: () => void;
  onArtExport?: (args: {
    artType: "mandala" | "tunnel";
    controller: TunnelViewController;
    mandalaController: MandalaViewerController;
  }) => ExportStartResult;
  /** Hands the active art view to the shell's post-share sheet. */
  onArtShare?: (
    args: {
      artType: "mandala" | "tunnel";
      controller: TunnelViewController;
      mandalaController: MandalaViewerController;
      capturePreview: () => string;
    } | null
  ) => void;
  /**
   * The share sheet currently owns a render of this art. The pane suppresses
   * its own result overlay while true — otherwise the tunnel's inline
   * "Save / Dismiss" preview is sitting behind the sheet when it closes,
   * offering a second delivery of a file the sheet already handled.
   */
  artShareActive?: boolean;
  /** Tunnel phone dock: Props opens the shell's one prop screen. */
  onArtPropPickerRequest?: () => void;
  /** True while that screen is open, so the Props tab shows pressed. */
  artPropPickerActive?: boolean;
  onArtExportEvent?: ArtExportEventSink;
  onArtSettingChange?: (
    group: string,
    setting: string,
    previousValue: string | number | boolean | null,
    value: string | number | boolean | null,
    coalesce?: boolean,
    source?: string
  ) => void;
  onArtAction?: ViewerActionSink;
  /** Records what a visitor does with the enlarged step on a focused Card. */
  onCardAction?: ViewerActionSink;
  onViewer3DSettingChange?: ViewerControlSink;
  onViewer3DAction?: ViewerActionSink;
  /** The 3D performer edit view opened or closed; see SceneControlWorkspace. */
  onPerformerEditChange?: (open: boolean) => void;
  suppressProgress?: boolean;
  /** Use the canonical canvas's compact showcase playback affordance. */
  showcasePlayback?: boolean;
  practiceActive?: boolean;
  practiceCellSize?: number;
  practiceCanvasFraction?: number;
  practiceRunning?: boolean;
  practiceCountdown?: number;
  practiceMirrorEnabled?: boolean;
  /** The Mirror camera went live. */
  onPracticeCameraReady?: () => void;
  /** The Mirror camera could not start, as a kind the practice line words. */
  onPracticeCameraFailure?: (kind: CameraFailureKind) => void;
  tunnelComposition?: TunnelComposition | null;
  tunnelSaveTarget?: TunnelSaveTarget | null;
  onTunnelSaved?: TunnelSavedCallback;
}

export interface ViewerMotionSurfaceProps {
  side: ViewerPaneSide;
  sequence: SequenceData;
  playback: ViewerPlaybackState;
  propRendering: PropRenderingProps;
  layout: ViewerLayoutState;
  splitConfig: SplitConfig;
  trailSettings: TrailSettings;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  onSaveToLibrary?: () => void | Promise<void>;
  onUnfocusPane: () => void;
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  /** Force a renderer-handle-capable 3D backend for recording/export. */
  rendererHandleRequired: boolean;
  onPlaybackToggle?: () => void;
  onSystemPlaybackChange?: ViewerSplitPaneProps["onSystemPlaybackChange"];
  onProgressBarSeek?: (targetStep: number) => void;
  onProgressBarScrubStart?: () => void;
  onProgressBarScrubEnd?: () => void;
  playbackMode?: "continuous" | "step";
  onPlaybackModeChange?: (mode: "continuous" | "step") => void;
  onSceneReadyChange?: (ready: boolean) => void;
  onViewer3DSettingChange?: ViewerControlSink;
  onViewer3DAction?: ViewerActionSink;
  /** The 3D performer edit view opened or closed; see SceneControlWorkspace. */
  onPerformerEditChange?: (open: boolean) => void;
  suppressProgress: boolean;
  showcasePlayback?: boolean;
  practiceActive: boolean;
  practiceMirrorEnabled: boolean;
  onPracticeCameraReady?: () => void;
  onPracticeCameraFailure?: (kind: CameraFailureKind) => void;
  practiceResizePaused: boolean;
}

export interface ViewerCompanionSurfaceProps {
  side: ViewerPaneSide;
  sequence: SequenceData;
  /** Null unless performance footage is on screen. */
  activeHandLabeling?: HandLabeling | null;
  playback: ViewerPlaybackState;
  imageComposition: ImageCompositionProps;
  propRendering: PropRenderingProps;
  layout: ViewerLayoutState;
  splitConfig: SplitConfig;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  onSaveToLibrary?: () => void | Promise<void>;
  onPropChange?: (propType: PropType) => void;
  onFanAppearanceChange?: (appearance: FanAppearance) => void;
  onRenderProgress?: (loaded: number, total: number) => void;
  onUnfocusPane: () => void;
  onStepClick: (stepIndex: number) => void;
  onQrPlayClick?: () => void;
  onChoreoCardContextMenu?: (x: number, y: number) => void;
  cardAutoLayoutOverride?: ResolvedAutoLayout | null;
  cardContainSizeMotion?: "focus" | "return" | "restore" | null;
  /**
   * The box the Card's pane is heading toward during a structural change.
   *
   * Solving the Card against its live container while the pane is still
   * opening paints it at every intermediate size, so it appears to inflate
   * from nothing. The destination is already decided before the motion
   * starts; handing it down lets the Card render at final size throughout.
   */
  cardContainMotionBox?: ViewerPaneBox | null;
  onAutoLayoutResolved?: ViewerSplitPaneProps["onAutoLayoutResolved"];
  onPlaybackToggle?: () => void;
  playbackMode?: "continuous" | "step";
  onPlaybackModeChange?: (mode: "continuous" | "step") => void;
  rerenderTrigger: number;
  isLoggedIn: boolean;
  onVideoUpload?: () => void;
  onArtExport?: ViewerSplitPaneProps["onArtExport"];
  onArtShare?: ViewerSplitPaneProps["onArtShare"];
  artShareActive?: boolean;
  onArtPropPickerRequest?: ViewerSplitPaneProps["onArtPropPickerRequest"];
  artPropPickerActive?: boolean;
  onArtExportEvent?: ArtExportEventSink;
  onArtSettingChange?: ViewerSplitPaneProps["onArtSettingChange"];
  onArtAction?: ViewerActionSink;
  /** Records what a visitor does with the enlarged step on a focused Card. */
  onCardAction?: ViewerActionSink;
  tunnelComposition?: TunnelComposition | null;
  tunnelSaveTarget?: TunnelSaveTarget | null;
  onTunnelSaved?: TunnelSavedCallback;
}
