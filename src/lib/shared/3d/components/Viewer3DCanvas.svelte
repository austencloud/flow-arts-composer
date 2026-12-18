<script module lang="ts">
  import { guardEveryWebGLRenderer } from "../scene-boot/guarded-compile-async";

  // Before any canvas builds a renderer, so the character and its warm-ups
  // compile through the guarded poll too.
  guardEveryWebGLRenderer();

  // Two canvases can be alive at once (split pane plus a fullscreen handoff),
  // and the background hold is refcounted per key — so each instance needs one
  // of its own or the first release would unfreeze the backdrop under the other.
  let viewer3DInstanceCount = 0;
  let activeCopyPasteViewerId: number | null = null;
  function nextViewer3DInstanceId(): number {
    viewer3DInstanceCount += 1;
    return viewer3DInstanceCount;
  }
</script>

<script lang="ts">
  /**
   * Viewer3DCanvas
   *
   * Drop-in replacement for AnimatorCanvas in 3D render mode.
   * Wraps a Threlte <Canvas> with Viewer3DScene (scene geometry + puppet loop)
   * and Viewer3DCamera (orbit controls). Reads character state from the shared
   * viewer-3d context - the parent must have called setViewer3DContext() before
   * mounting this component.
   *
   * Ordinary viewers wait for choreography and its first performer before
   * opening WebGL. Scene-authoring surfaces can opt into the empty environment
   * so the workspace exists before choreography is chosen.
   */

  import { onDestroy, onMount, untrack, type Snippet } from "svelte";
  import { Canvas } from "@threlte/core";
  import { WebGLRenderer } from "three";

  import Viewer3DScene from "./Viewer3DScene.svelte";
  import type { PerformerPropColors } from "../rendering/performer-prop-tint";
  import WebComposerMotionPreparation from "./WebComposerMotionPreparation.svelte";
  import {
    MOTION_BAKE_AFTER_REVEAL_CAP_MS,
    mayStartMotionBake,
    shouldPrepareWebMotion,
  } from "./web-motion-preparation-plan";
  import { blockSheetSwipe } from "#lib/shared/foundation/ui/drawer/block-sheet-swipe.js";
  import { whenPageStill } from "#lib/shared/foundation/utils/background-scheduling.js";
  import type { composerCaptureRequest } from "../unreal/domain/composer-capture-request";
  import Viewer3DCamera from "./Viewer3DCamera.svelte";
  import Viewer3DCanvasRef from "./Viewer3DCanvasRef.svelte";
  import PerfMonitor from "./PerfMonitor.svelte";
  import type { RendererPerformanceSample } from "./renderer-performance-window";
  import InteractiveCanvasFrameBridge from "./InteractiveCanvasFrameBridge.svelte";
  import WorkerViewer3DScene from "./WorkerViewer3DScene.svelte";
  import UnrealComposerScene from "../unreal/components/UnrealComposerScene.svelte";
  import GaitProbe from "../diagnostics/gait/GaitProbe.svelte";
  import GaitOverlay from "../diagnostics/gait/GaitOverlay.svelte";
  import { gaitProbeState } from "../diagnostics/gait/gait-probe-state.svelte";
  import { getViewer3DContext } from "../context/viewer-3d-context";
  import { noticeShownInDualWheel } from "../state/wall-plane-notice";
  import { handlePerformerCopyShortcut } from "../domain/performer-copy-shortcuts";
  import { createSceneFeatureState } from "../scene-features/state/scene-feature-state.svelte";
  import {
    setSceneFeatureContext,
    tryGetSceneFeatureContext,
  } from "../scene-features/context/scene-feature-context";
  import SceneLoadingCurtain from "../scene-features/components/SceneLoadingCurtain.svelte";
  import ScenePreparationSurface from "../scene-features/components/ScenePreparationSurface.svelte";
  import { createViewerCameraPlayerState } from "@austencloud/camera-3d";
  import { getInputCapabilities } from "#lib/shared/input/InputCapabilities.svelte.js";
  import {
    holdBackground,
    releaseBackground,
  } from "#lib/shared/background/shared/state/background-hold.svelte.js";
  import SceneShaderWarmup from "./SceneShaderWarmup.svelte";
  import SceneBuildIn from "./SceneBuildIn.svelte";
  import InteractivePropAssetWarmup from "./InteractivePropAssetWarmup.svelte";
  import { createCharacterPlaybackAdapter } from "#lib/shared/timeline/adapters/character-playback-adapter.svelte.js";
  import type { PlaybackMode } from "#lib/shared/timeline/unified-playback-context.js";
  import { sceneLoadingPlaybackTransition } from "../domain/scene-loading-playback";
  import { prefersReducedMotion } from "../environments/primitives/motion-preference";
  import PanelSpinner from "#lib/shared/components/panel/PanelSpinner.svelte";
  import { refreshInteractiveCanvasFrame } from "../rendering/interactive-canvas-frame";
  import { selectBeatPlaneStep } from "../domain/beat-plane-step-selection";
  import { getQualityTierDetector } from "../effects/quality/get-quality-tier-detector";
  import { createAdaptiveQualityState } from "../state/adaptive-quality-state.svelte";
  import { setAdaptiveQualityContext } from "../context/adaptive-quality-context";
  import { setEnvironmentTransitionVisualContext } from "../environments/context/environment-transition-visual-context";
  import { createEnvironmentTransitionVisualState } from "../environments/state/environment-transition-visual-state.svelte";
  import type { QualityTier } from "../effects/types";
  import type { ViewerControlSink } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import { tryGetViewerUrlSessionContext } from "#lib/shared/sequence-viewer/services/viewer-url-session.js";
  import { captureT3Slice } from "#lib/shared/sequence-viewer/services/viewer-url-slices/t3-slice.js";

  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type { CameraStateSnapshot, ContactMode } from "@austencloud/scene-3d";
  import { BackgroundType } from "@austencloud/backgrounds";
  import type { EnvironmentTransitionObservation } from "../environments/domain/environment-transition";
  import { getSceneEnvironmentRendererKey } from "../environments/domain/scene-environment";
  import { sceneEnvironmentIdForRendererKey } from "../environments/domain/environment-load";
  import { hasExactWorkerSceneFeatures } from "../worker-renderer/domain/worker-scene-feature-capability";
  import {
    getBackgroundTypeForWorkerEnvironment,
    getWorkerEnvironmentKey,
    type WorkerViewerActualConditions,
  } from "../worker-renderer/domain/worker-viewer-backend";
  import type { WorkerViewerFallbackReason } from "../worker-renderer/domain/worker-viewer-capability";
  import type { WorkerSceneSwitchSnapshot } from "../worker-renderer/services/worker-environment-renderer";
  import { supportsWorkerEnvironmentRenderer } from "../worker-renderer/services/worker-environment-renderer";
  import { resolveWorkerScenePreparationProgress } from "../worker-renderer/domain/worker-scene-preparation-progress";
  import {
    CAST_REVEAL_WAIT_CAP_MS,
    castReadyForInitialReveal,
  } from "../scene-boot/initial-reveal-cast";
  import { releaseReplayHold } from "#lib/shared/analytics/services/replay-hold.js";
  import type { Viewer3DSpeedRecord } from "#lib/shared/analytics/viewer-3d-load-events.js";

  interface Props {
    sequenceData: SequenceData | null;
    currentStep: number;
    isPlaying: boolean;
    bpm?: number;
    onBpmChange?: (bpm: number) => void;
    leftPropType?: string | null;
    rightPropType?: string | null;
    hideOverlays?: boolean;
    /** Hide in-world review markers while keeping the character and effects. */
    hideSceneMarkers?: boolean;
    /** Hide performer numbers without suppressing plane grids. */
    hidePerformerBadges?: boolean;
    /** Show dictated plane grids without the center sphere and axis arrows. */
    hideOrientationHelpers?: boolean;
    /**
     * Draw nothing but the film: no selection or hover rings under performers,
     * no move hint or placement prompt, no performer numbers, no stage
     * direction cues. For recording a film to video, where cropping cannot
     * remove what is drawn in the scene.
     */
    cleanFrame?: boolean;
    /**
     * Frames are being stepped by an outside clock (a recorder), so their
     * timing says nothing about load. Holds the adaptive quality governor
     * still instead of letting it lower resolution or shadows mid-recording.
     */
    framePacedCapture?: boolean;
    /** How many performers on stage have their character in, of how many. */
    onPerformerReadinessChange?: (
      readyCount: number,
      totalCount: number
    ) => void;
    fullScreen?: boolean;
    onExitFullScreen?: () => void;
    onRendererReady?: (renderer: WebGLRenderer | null) => void;
    /**
     * Force the legacy Threlte backend while a caller needs direct renderer,
     * scene, and camera handles (live 3D recording/export).
     */
    rendererHandleRequired?: boolean;
    onEnvironmentTransitionChange?: (
      observation: EnvironmentTransitionObservation<BackgroundType>
    ) => void;
    onCameraStateChange?: (state: CameraStateSnapshot) => void;
    onPlaybackToggle?: () => void;
    isLooping?: boolean;
    onLoopToggle?: () => void;
    onSystemPlaybackChange?: (
      playing: boolean,
      source: "system_3d_loading"
    ) => void;
    onProgressBarSeek?: (targetStep: number) => void;
    playbackMode?: PlaybackMode;
    onPlaybackModeChange?: (mode: PlaybackMode) => void;
    /** Fires when the scene load gate opens/closes (first-load latched). The
        parent withholds the 3D rail chrome until the stage is ready. */
    onSceneReadyChange?: (ready: boolean) => void;
    /** Fires when the scene is showing: under the gated curtain, partway
        through its reveal; otherwise with `onSceneReadyChange`. The parent
        brings the 3D rail in on this, so it arrives onto the scene. */
    onSceneRevealedChange?: (revealed: boolean) => void;
    /** Decorative async features that may finish after the studio is usable. */
    initialRevealDeferredFeatures?: readonly string[];
    /**
     * `gated` preserves the production scene-change curtain. `streaming` puts
     * the canvas on screen immediately and lets environment assets arrive in
     * place, which is what focused scene-authoring surfaces need. `build` opens
     * onto a plain stage in soft haze that you can orbit at once; the world
     * arrives around it as the haze lifts (SceneBuildIn). A viewer the worker
     * renderer can take keeps the gated curtain until the worker learns it.
     */
    initialRevealMode?: "gated" | "streaming" | "build";
    /** Model inspection can omit the full visual-effects runtime. */
    enableEffects?: boolean;
    /** Stationary review casts do not need the game locomotion pack. */
    enablePerformerLocomotion?: boolean;
    /** Attach props to the achieved palm and knuckle line. Requires the main-thread rig. */
    weldPerformerGrip?: boolean;
    /**
     * How fingers meet the prop. "legacy" snaps the prop to the palm and is
     * cheap. Strict contact closes every finger onto the prop and first
     * bakes the motion in a hidden scene, which costs seconds of CPU on a
     * first visit, so only a host that needs Unreal parity opts into it.
     */
    performerContactMode?: ContactMode;
    /** Cap expensive prop effects when one shot contains a large ensemble. */
    effectQualityTier?: QualityTier;
    /** Keep the first-load curtain up until every active character is visible. */
    waitForPerformersOnInitialReveal?: boolean;
    /** Per-performer count offsets for directed canon/ripple performances. */
    performerStepOffsets?: readonly number[];
    /** Resolved per-performer step for hosts whose lanes run independent clocks. */
    performerSteps?: readonly (number | null | undefined)[] | null;
    /** Per-performer prop colors — see Viewer3DScene. Main-thread renderer only. */
    performerPropColors?:
      | readonly (PerformerPropColors | null | undefined)[]
      | null;
    /** Host world geometry rendered in the performer coordinate frame. */
    worldChildren?: Snippet;
    /** Keep reserved rigs mounted while rendering only the active shot's cast. */
    visiblePerformerCount?: number;
    /** Fixed stage extent for hosts whose cast walks — see Viewer3DScene. */
    stageBoundsPositions?: readonly { x: number; z: number }[] | null;
    /** A stage the host authored — see Viewer3DScene. */
    stageExtent?: { width: number; depth: number } | null;
    /** Keep these already-prepared environments mounted between cinematic cuts. */
    retainedEnvironmentTypes?: readonly BackgroundType[];
    /** Lets a film-level compositor own the visible edit between retained worlds. */
    environmentTransitionVisualMode?: "internal" | "host-controlled";
    /** Host-specific rescue window for an intentionally heavy first scene. */
    sceneLoadTimeoutMs?: number;
    onSettingChange?: ViewerControlSink;
    /** Mount the environment and camera before choreography adds a performer. */
    renderEmptyScene?: boolean;
    /** Production-graph instrumentation hook used by focused benchmark hosts. */
    onPerformanceSample?: (sample: RendererPerformanceSample) => void;
    performanceWarmupMs?: number;
    /**
     * The visitor record of how fast this 3D viewing runs. The host owns when
     * it starts and sends; the canvas only feeds it frames and scene state.
     */
    speedRecord?: Viewer3DSpeedRecord | null;
    /** Review-only escape hatch for reproducing world-scale camera poses. */
    cameraMaxOrbitDistance?: number;
    /** Review-only field-of-view override; ordinary viewers retain 50 degrees. */
    cameraFov?: number;
  }

  let {
    sequenceData,
    currentStep,
    isPlaying,
    bpm = 60,
    onBpmChange = () => {},
    leftPropType = null,
    rightPropType = null,
    hideOverlays = false,
    hideSceneMarkers = false,
    hidePerformerBadges = false,
    hideOrientationHelpers = false,
    cleanFrame = false,
    framePacedCapture = false,
    onPerformerReadinessChange,
    fullScreen = false,
    onExitFullScreen,
    onRendererReady,
    rendererHandleRequired = false,
    onEnvironmentTransitionChange,
    onCameraStateChange,
    onPlaybackToggle,
    isLooping,
    onLoopToggle,
    onSystemPlaybackChange,
    onProgressBarSeek,
    playbackMode,
    onPlaybackModeChange,
    onSceneReadyChange,
    onSceneRevealedChange,
    initialRevealDeferredFeatures = [],
    initialRevealMode = "gated",
    enableEffects = true,
    enablePerformerLocomotion = true,
    weldPerformerGrip = false,
    performerContactMode = "legacy",
    effectQualityTier,
    waitForPerformersOnInitialReveal = false,
    performerStepOffsets = [],
    performerSteps = null,
    performerPropColors = null,
    worldChildren,
    visiblePerformerCount,
    stageBoundsPositions = null,
    stageExtent = null,
    retainedEnvironmentTypes = [],
    environmentTransitionVisualMode = "internal",
    sceneLoadTimeoutMs = 15_000,
    onSettingChange,
    renderEmptyScene = false,
    onPerformanceSample,
    performanceWarmupMs = 0,
    speedRecord = null,
    cameraMaxOrbitDistance,
    cameraFov,
  }: Props = $props();

  type ScenePostProcessingModule =
    typeof import("../effects/post-processing/ScenePostProcessing.svelte");
  type SceneAudioPlayerModule = typeof import("./SceneAudioPlayer.svelte");
  type StepPlaneStripModule = typeof import("./controls/StepPlaneStrip.svelte");
  type UnifiedTimelineModule =
    typeof import("#lib/shared/timeline/UnifiedTimeline.svelte");

  let scenePostProcessingPromise: Promise<ScenePostProcessingModule> | null =
    null;
  let sceneAudioPlayerPromise: Promise<SceneAudioPlayerModule> | null = null;
  let stepPlaneStripPromise: Promise<StepPlaneStripModule> | null = null;
  let unifiedTimelinePromise: Promise<UnifiedTimelineModule> | null = null;

  const loadScenePostProcessing = () =>
    (scenePostProcessingPromise ??=
      import("../effects/post-processing/ScenePostProcessing.svelte"));
  const loadSceneAudioPlayer = () =>
    (sceneAudioPlayerPromise ??= import("./SceneAudioPlayer.svelte"));
  const loadStepPlaneStrip = () =>
    (stepPlaneStripPromise ??= import("./controls/StepPlaneStrip.svelte"));
  const loadUnifiedTimeline = () =>
    (unifiedTimelinePromise ??=
      import("#lib/shared/timeline/UnifiedTimeline.svelte"));

  const viewer3DState = getViewer3DContext();

  // Say once per sequence when wall plane is swapped for dual wheel because
  // the arms would pass through each other. This lives here rather than in a
  // scene because the canvas mounts both renderers (worker and main thread),
  // and a toast raised inside the worker never reaches the page. Films stay
  // clean.
  const wallNoticeShownFor = new Set<string>();
  $effect(() => {
    if (cleanFrame) return;
    for (const performer of viewer3DState.performerManager.performers) {
      if (!performer.wallPlaneForced) continue;
      const sequence = performer.loadedSequence;
      const key = sequence?.id || sequence?.word || "";
      if (wallNoticeShownFor.has(key)) continue;
      wallNoticeShownFor.add(key);
      noticeShownInDualWheel(sequence?.word);
    }
  });
  type CaptureRequest = ReturnType<typeof composerCaptureRequest>;
  let webCaptureRequests = $state<CaptureRequest[] | null>(null);
  let motionCacheRevision = $state(0);
  const prepareWebMotion = $derived(
    shouldPrepareWebMotion({
      contactMode: performerContactMode,
      rendererHandleRequired,
      weldGrip: weldPerformerGrip,
      exporting: viewer3DState.isExporting,
    })
  );
  // Baking motion runs a second hidden scene on this thread to sample the
  // sequence. The live scene's frame collapse during those seconds is CPU
  // contention, not render cost, so the quality governor stays quiet exactly
  // while that capture scene runs, and resumes as soon as it finishes, fails,
  // or is skipped (a clip restored from the device, or a cast too large to
  // bake). The worker-renderer path never mounts a capture, so its governor
  // never pauses.
  let webCaptureRunning = $state(false);
  const motionPreparing = $derived(prepareWebMotion && webCaptureRunning);
  function handleCaptureRequestsChange(requests: CaptureRequest[]): void {
    const previous = webCaptureRequests;
    if (
      previous?.length === requests.length &&
      previous.every(
        (request, index) => request.signature === requests[index]?.signature
      )
    )
      return;
    webCaptureRequests = requests;
  }
  const useUnreal = $derived(
    viewer3DState.sceneRenderer === "unreal" && !rendererHandleRequired
  );
  $effect(() => {
    // Recording uses the Web canvas. Keep the selected renderer truthful when
    // opening a recording or export workflow while Unreal is active.
    if (rendererHandleRequired && viewer3DState.sceneRenderer === "unreal") {
      viewer3DState.setSceneRenderer("web");
    }
  });
  // Provide one stable, hardware-detected visual tier plus adaptive DPR to the
  // scene subtree. Frame pressure may reduce resolution, but it must not swap
  // effects, lighting, or environment detail for a cheaper look mid-session.
  const qualityTierDetector = getQualityTierDetector();
  qualityTierDetector.detectFromBrowserCapabilities();
  // The speed record reads the frames the governor is handed, with the same
  // active flag, on both the worker and the main-thread renderer.
  const adaptiveQuality = createAdaptiveQualityState(qualityTierDetector, {
    frameObserver: (deltaSeconds, active) =>
      speedRecord?.observeFrame(deltaSeconds, active),
  });
  setAdaptiveQualityContext(adaptiveQuality);
  const environmentTransitionVisual = createEnvironmentTransitionVisualState();
  setEnvironmentTransitionVisualContext(environmentTransitionVisual);
  const playbackAdapter = $derived.by(() =>
    createCharacterPlaybackAdapter(
      () => viewer3DState.performerManager.performers[0] ?? null,
      onPlaybackToggle && onProgressBarSeek
        ? {
            onPlaybackToggle,
            onProgressBarSeek,
            getIsPlaying: () => isPlaying,
            getCurrentStep: () => currentStep,
            getTotalSteps: () => sequenceData?.steps.length ?? 0,
            getIsLooping:
              isLooping === undefined ? undefined : () => isLooping ?? false,
            onLoopToggle,
          }
        : undefined,
      onPlaybackModeChange
        ? {
            getBpm: () => bpm,
            onBpmChange,
            getPlaybackMode: () => playbackMode ?? "continuous",
            onPlaybackModeChange,
          }
        : undefined
    )
  );
  // A seeded viewer (a saved-scene preview) carries its own feature set and is
  // isolated from the shared `tka-scene-features` key; an ordinary viewer reads
  // and writes that key as before. A shared-link override (`t3` URL slice)
  // takes the same isolated path for the same reason: the sender's toggles must
  // render without the recipient's key being read or written.
  const seededFeatures =
    viewer3DState.seededSceneFeatures ?? viewer3DState.viewOnlySceneFeatures;
  const inheritedSceneFeatureState = tryGetSceneFeatureContext();
  const sceneFeatureState =
    seededFeatures !== null
      ? createSceneFeatureState(seededFeatures, {
          isolated: true,
          initialRevealDeferredFeatures,
        })
      : (inheritedSceneFeatureState ?? createSceneFeatureState());
  setSceneFeatureContext(sceneFeatureState);

  // ── t3 URL slice ─────────────────────────────────────────────────────────
  // The 3D pane, not the orchestrator, owns the scene-feature state, so the
  // capture registers here. `undefined` outside a sequence viewer (saved-scene
  // tiles, the composer demo, test routes all mount this canvas) — registration
  // is then a no-op. The seed half of the slice was already applied upstream,
  // through `viewOnlyEnvironmentId` / `viewOnlySceneFeatures`.
  const viewerUrlSession = tryGetViewerUrlSessionContext();
  const captureT3 = (options: { full?: boolean } = {}) =>
    captureT3Slice(
      {
        environmentId: viewer3DState.environmentId,
        features: sceneFeatureState,
      },
      options
    );
  if (viewerUrlSession) {
    const unregisterT3Slice = viewerUrlSession.registerSlice("t3", captureT3);
    onDestroy(unregisterT3Slice);
  }
  // The orchestrator's live-sync effect settled before this pane's chunk
  // finished loading, so it never tracked the state above and cannot re-run on
  // it. This effect does that tracking pane-side and asks the session for a
  // write — the same gap `an`'s visibility observer closes on the 2D side.
  $effect(() => {
    if (!viewerUrlSession) return;
    void captureT3();
    viewerUrlSession.scheduleUrlWrite();
  });
  // Primary performer - gates the Canvas on performer[0] existing. Multi-
  // performer rendering iterates inside Viewer3DScene itself, but the Canvas
  // still waits on this to avoid mounting WebGL before any performer exists.
  const characterState = $derived(
    viewer3DState.performerManager.performers[0] ?? null
  );
  const copyPasteViewerId = nextViewer3DInstanceId();
  onMount(() => {
    activeCopyPasteViewerId ??= copyPasteViewerId;
    function onKeydown(event: KeyboardEvent): void {
      if (activeCopyPasteViewerId !== copyPasteViewerId) return;
      handlePerformerCopyShortcut(
        event,
        () => viewer3DState.copySelectedPerformer(),
        () => viewer3DState.pasteSelectedPerformer()
      );
    }
    window.addEventListener("keydown", onKeydown);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      if (activeCopyPasteViewerId === copyPasteViewerId)
        activeCopyPasteViewerId = null;
    };
  });
  const canRenderScene = $derived(
    renderEmptyScene || Boolean(characterState && sequenceData)
  );
  const shaderWarmupCacheKey = $derived(
    retainedEnvironmentTypes.length > 0
      ? getSceneEnvironmentRendererKey(viewer3DState.environmentId)
      : null
  );
  const workerEnvironment = $derived(
    getWorkerEnvironmentKey(viewer3DState.environmentId)
  );
  let workerRuntimeFailedFor = $state<BackgroundType | null>(null);
  const workerConditions = $derived.by(
    (): WorkerViewerActualConditions => ({
      offscreenCanvasAvailable: supportsWorkerEnvironmentRenderer(),
      // Selection, badges, hover, and direct manipulation are exact in the
      // worker path. Dictated grid planes are not yet clone-safe, so a visible
      // grid deliberately keeps the full legacy scene.
      visibleSceneMarkerCount:
        hideSceneMarkers || viewer3DState.visiblePlanes.size === 0
          ? 0
          : viewer3DState.visiblePlanes.size,
      visibleAudienceMemberCount: sceneFeatureState.isEnabled("audience")
        ? 1
        : 0,
      worldChildCount: worldChildren ? 1 : 0,
      retainedEnvironmentCount: retainedEnvironmentTypes.length,
      cameraMode: viewer3DState.navMode,
      captureInProgress: viewer3DState.isExporting,
      rendererHandleConsumerCount:
        (onRendererReady ? 1 : 0) +
        (rendererHandleRequired || weldPerformerGrip ? 1 : 0),
    })
  );
  // Whether the worker renderer could take this viewer, apart from how it opens.
  const workerEligible = $derived(
    workerEnvironment !== null &&
      workerRuntimeFailedFor !==
        getSceneEnvironmentRendererKey(viewer3DState.environmentId) &&
      workerConditions.offscreenCanvasAvailable &&
      workerConditions.visibleSceneMarkerCount === 0 &&
      workerConditions.visibleAudienceMemberCount === 0 &&
      workerConditions.worldChildCount === 0 &&
      workerConditions.retainedEnvironmentCount === 0 &&
      workerConditions.cameraMode === "orbit" &&
      !workerConditions.captureInProgress &&
      workerConditions.rendererHandleConsumerCount === 0 &&
      hasExactWorkerSceneFeatures(sceneFeatureState, performerContactMode) &&
      environmentTransitionVisualMode === "internal" &&
      !renderEmptyScene &&
      !stageBoundsPositions &&
      !stageExtent &&
      !performerPropColors &&
      !onPerformanceSample &&
      !gaitProbeState.enabled
  );

  // A `build` opening is decided once, when the scene can first render: the
  // main-thread renderer builds the scene in around the viewer, while a viewer
  // the worker renderer can take keeps the gated curtain for now. Latched so a
  // later marker or camera toggle cannot swap openings halfway through one.
  let buildOpening = $state<boolean | null>(null);
  const revealMode = $derived(
    initialRevealMode !== "build"
      ? initialRevealMode
      : buildOpening === false
        ? "gated"
        : "build"
  );
  let buildInDone = $state(false);
  // The host's painted stand-in stays over the canvas until the 3D stage it
  // imitates has drawn, then crossfades into it.
  let buildStageShown = $state(false);
  let buildCoverGone = $state(false);
  const buildingIn = $derived(buildOpening === true && !buildInDone);
  const workerHostExact = $derived(workerEligible && revealMode === "gated");

  $effect(() => {
    if (initialRevealMode !== "build" || buildOpening !== null) return;
    if (!characterState || !sequenceData) return;
    buildOpening = !workerEligible;
  });

  // The main-thread <Canvas> below is about to create its WebGL context. A
  // direct 3D open holds session recording back for the worker path; this
  // canvas instead needs recording running first, because rrweb only forces
  // preserveDrawingBuffer on contexts created while it records, and without
  // it the canvas replays black (analytics/services/replay-hold.ts).
  const mountsMainThreadCanvas = $derived(
    canRenderScene &&
      !useUnreal &&
      (buildOpening === true ||
        ((renderEmptyScene ||
          canvasMountReady ||
          revealMode === "streaming") &&
          !(workerHostExact && workerEnvironment && sequenceData)))
  );
  // Production viewers give their curtain one frame to paint before WebGL
  // starts. A focused scene workbench has no curtain, so delaying the canvas
  // only creates a fake blank loading step.
  let canvasMountReady = $state(false);

  // Declared after canvasMountReady on purpose: $effect.pre runs at once, so
  // everything mountsMainThreadCanvas reads must already exist.
  $effect.pre(() => {
    if (mountsMainThreadCanvas) releaseReplayHold("main-thread-renderer");
  });

  // Read `?gait=1` once, on the client, where a URL exists. Doing it here
  // rather than at module scope keeps SSR from deciding the answer for a
  // session it cannot see the address bar of.
  $effect(() => {
    gaitProbeState.syncFromEnvironment();
  });

  $effect(() => {
    if (
      revealMode === "gated" &&
      characterState &&
      sequenceData &&
      !canvasMountReady
    ) {
      requestAnimationFrame(() => {
        canvasMountReady = true;
      });
    }
    if (!characterState || !sequenceData) {
      canvasMountReady = false;
    }
  });

  // Camera-player state for fly mode. This is the VIEWER's avatar (what WASD
  // moves), not the performer. Created once per canvas mount so fly-mode
  // position survives mode toggles within the same session.
  const cameraPlayer = createViewerCameraPlayerState({ spawnY: -1.5 });

  // Fly mode only makes sense when the canvas owns the full viewport AND the
  // user has a mouse + keyboard. Side-by-side with the choreo card: pointer
  // lock on half a screen is disorienting and there's no WASD on touch.
  const inputCaps = getInputCapabilities();
  const navToggleVisible = $derived(
    fullScreen && inputCaps.canUsePointerLock()
  );

  // If the nav toggle hides while the user is in fly/walk mode (e.g. they
  // collapsed to side-by-side, or resized to mobile), snap back to orbit so
  // they're not stranded in a mode whose toggle isn't reachable.
  $effect(() => {
    if (!navToggleVisible && viewer3DState.navMode !== "orbit") {
      viewer3DState.setNavMode("orbit");
    }
  });

  // Start the safety timeout after the canvas mounts. Streaming workbenches do
  // not use canvasMountReady, but their scene components still need the same
  // protection against an async feature that never reports completion.
  $effect(() => {
    if (!renderEmptyScene && !canvasMountReady && revealMode === "gated")
      return;
    const features = sceneFeatureState.features.filter(
      (f) => f.requiresAsyncLoad && sceneFeatureState.isEnabled(f.key)
    );
    console.debug(
      `[Viewer3DCanvas] async features enabled: [${features.map((f) => f.key)}]`
    );

    const timer = setTimeout(() => {
      if (sceneFeatureState.allEnabledReady) return;
      const pending = features.filter((f) => !sceneFeatureState.isReady(f.key));
      console.warn(
        `[Viewer3DCanvas] 15s timeout - force-readying stuck features: [${pending.map((f) => f.key)}]`
      );
      for (const f of pending) {
        sceneFeatureState.reportReady(f.key);
      }
    }, sceneLoadTimeoutMs);

    return () => clearTimeout(timer);
  });

  // ── Scene load gate ──
  // First-load latch: true once every enabled async scene feature has reported
  // ready. Never flips back if the user toggles a feature on later (matches the
  // curtain's own latch), so the rail/playback gate only fires on first load.
  let rendererReady = $state(false);
  let interactivePropsReady = $state(false);
  let effectsRuntimeReady = $state(!enableEffects);
  let sceneReady = $state(false);
  let environmentSettled = $state(true);
  let workerHasLiveScene = $state(false);
  // The main-thread renderer keeps the shown world up while the next one
  // loads, so a switch need not stop the performers either.
  let legacyHasLiveScene = $state(true);
  let readyPerformerCount = $state(0);
  let totalPerformerCount = $state(0);
  // Counted from the moment the rest of the scene is ready, so a slow world
  // does not use up the cast's share of the wait.
  let castWaitExpired = $state(false);
  $effect(() => {
    if (
      !waitForPerformersOnInitialReveal ||
      sceneReady ||
      castWaitExpired ||
      !sceneFeatureState.allInitialRevealFeaturesReady
    )
      return;
    const timer = setTimeout(() => {
      castWaitExpired = true;
    }, CAST_REVEAL_WAIT_CAP_MS);
    return () => clearTimeout(timer);
  });
  const performersReady = $derived(
    castReadyForInitialReveal({
      waitForCast: waitForPerformersOnInitialReveal,
      readyCount: readyPerformerCount,
      totalCount: totalPerformerCount,
      waitExpired: castWaitExpired,
    })
  );
  const performerRevealProgress = $derived(
    totalPerformerCount === 0
      ? 1
      : Math.min(readyPerformerCount / totalPerformerCount, 1)
  );

  function handlePerformerReadinessChange(
    readyCount: number,
    totalCount: number
  ): void {
    readyPerformerCount = readyCount;
    totalPerformerCount = totalCount;
    onPerformerReadinessChange?.(readyCount, totalCount);
  }

  $effect(() => {
    if (
      !sceneReady &&
      sceneFeatureState.allInitialRevealFeaturesReady &&
      rendererReady &&
      performersReady
    ) {
      sceneReady = true;
    }
  });

  // What the speed record says at its end: scene, tier, resolution, cast.
  $effect(() => {
    const record = speedRecord;
    if (!record) return;
    const performers = viewer3DState.performerManager.performers.length;
    record.noteState({
      scene: viewer3DState.environmentId,
      tier: adaptiveQuality.tier,
      pixelRatio: adaptiveQuality.pixelRatio,
      performerCount: Math.min(visiblePerformerCount ?? performers, performers),
      sceneReady,
    });
  });

  function handleRendererReadyChange(ready: boolean): void {
    if (ready) readyEpoch += 1;
    rendererReady = ready;
    environmentTransitionVisual.setRendererReady(ready);
    if (ready) adaptiveQuality.armSettleWindow();
  }

  function handleEnvironmentTransitionChange(
    observation: EnvironmentTransitionObservation<BackgroundType>
  ): void {
    environmentSettled = observation.settled;
    legacyHasLiveScene =
      environmentTransitionVisualMode === "internal" &&
      observation.mountedKey !== null;
    if (!observation.settled) adaptiveQuality.armSettleWindow();
    publishEnvironmentTransition(observation);
  }

  // Both renderer paths report scene switches through here, so the scene
  // picker learns when the scene it asked for is actually on screen.
  function publishEnvironmentTransition(
    observation: EnvironmentTransitionObservation<BackgroundType>
  ): void {
    const requested = sceneEnvironmentIdForRendererKey(
      observation.requestedKey
    );
    if (requested !== null) {
      viewer3DState.reportEnvironmentLoad({
        requested,
        mounted: sceneEnvironmentIdForRendererKey(observation.mountedKey),
        settled: observation.settled,
      });
    }
    onEnvironmentTransitionChange?.(observation);
  }

  // Unreal draws its own scene and never reports; an unmounted canvas reports
  // nothing either. Neither may leave a tile stuck loading.
  $effect(() => {
    if (useUnreal) viewer3DState.stopEnvironmentLoadTracking();
  });
  onDestroy(() => viewer3DState.stopEnvironmentLoadTracking());

  let lastWorkerPhase: WorkerSceneSwitchSnapshot["phase"] | null = null;

  // ── Held picture across a renderer swap ──
  // Picking an effect the worker cannot draw, or showing a plane guide, hands
  // a live scene from the worker renderer to the main one, which takes
  // seconds to build. The outgoing canvas's last picture stays over the stage
  // until the new renderer's first ready frame, then crossfades away. The
  // worker's canvas is a placeholder for an OffscreenCanvas, and drawImage
  // reads its last committed frame; the main renderer's canvas is drawn again
  // just before it is read.
  let stageAreaEl = $state<HTMLDivElement | null>(null);
  let heldPicture = $state<string | null>(null);
  let heldLeaving = $state(false);
  let heldSince = 0;
  let heldTimer: ReturnType<typeof setTimeout> | undefined;
  const HELD_PICTURE_LIMIT_MS = 20_000;

  // Counts each "ready" a renderer reports, so the picture waits for the new
  // renderer's own, not a flag left over from the one going away.
  let readyEpoch = $state(0);
  let heldEpoch = 0;

  /** Whether a copied picture has anything in it (a cleared canvas has not). */
  function pictureHasContent(copy: HTMLCanvasElement): boolean {
    const probe = document.createElement("canvas");
    probe.width = 24;
    probe.height = 14;
    const context = probe.getContext("2d", { willReadFrequently: true });
    if (!context) return false;
    context.drawImage(copy, 0, 0, probe.width, probe.height);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! + data[i + 1]! + data[i + 2]! > 24) return true;
    }
    return false;
  }

  function holdLastPicture(): void {
    if (heldPicture || !stageAreaEl) return;
    const source = stageAreaEl.querySelector("canvas");
    if (!source || source.width === 0 || source.height === 0) return;
    try {
      const copy = document.createElement("canvas");
      copy.width = source.width;
      copy.height = source.height;
      const context = copy.getContext("2d");
      if (!context) return;
      // The main renderer's canvas keeps no picture between frames: draw one
      // now and read it in the same task. The worker's placeholder keeps its
      // last frame and has no provider.
      refreshInteractiveCanvasFrame(source);
      context.drawImage(source, 0, 0);
      if (!pictureHasContent(copy)) return;
      heldPicture = copy.toDataURL("image/jpeg", 0.86);
      heldEpoch = readyEpoch;
    } catch {
      // An unreadable canvas keeps today's behaviour: the new renderer's
      // own loading stage.
      return;
    }
    heldLeaving = false;
    heldSince = performance.now();
    clearTimeout(heldTimer);
    heldTimer = setTimeout(releaseHeldPicture, HELD_PICTURE_LIMIT_MS);
  }

  function releaseHeldPicture(): void {
    clearTimeout(heldTimer);
    if (!heldPicture || heldLeaving) return;
    if (prefersReducedMotion()) {
      heldPicture = null;
      return;
    }
    heldLeaving = true;
  }

  // The renderer on screen is about to change, either way: copy its picture
  // before the DOM changes, while its canvas is still there.
  let workerHostWas = untrack(() => workerHostExact);
  $effect.pre(() => {
    const worker = workerHostExact;
    if (worker === workerHostWas) return;
    workerHostWas = worker;
    untrack(() => {
      const outgoingLive = worker ? legacyHasLiveScene : workerHasLiveScene;
      if (outgoingLive && rendererReady) holdLastPicture();
    });
  });

  // The incoming renderer has drawn its first ready frame: let the picture go.
  $effect(() => {
    if (!heldPicture || heldLeaving || readyEpoch <= heldEpoch) return;
    if (workerHostExact && workerHasLiveScene && rendererReady) {
      requestAnimationFrame(releaseHeldPicture);
      return;
    }
    if (
      !workerHostExact &&
      rendererReady &&
      legacyHasLiveScene &&
      environmentSettled
    ) {
      // Two frames, so the scene under it has painted.
      requestAnimationFrame(() => requestAnimationFrame(releaseHeldPicture));
    }
  });
  onDestroy(() => clearTimeout(heldTimer));

  function failWorkerRenderer(
    reasons: readonly WorkerViewerFallbackReason[] | readonly string[]
  ): void {
    if (workerHasLiveScene) holdLastPicture();
    const background = getSceneEnvironmentRendererKey(
      viewer3DState.environmentId
    );
    console.warn(
      `[Viewer3DCanvas] worker renderer fell back for ${background}: ${reasons.join(", ")}`
    );
    workerRuntimeFailedFor = background;
    workerHasLiveScene = false;
    rendererReady = false;
    effectsRuntimeReady = !enableEffects;
    environmentSettled = true;
    lastWorkerPhase = null;
    if (sceneFeatureState.isEnabled("environment")) {
      sceneFeatureState.resetReady("environment");
    }
  }

  function handleWorkerSnapshot(snapshot: WorkerSceneSwitchSnapshot): void {
    (
      window as typeof window & {
        __workerSceneSwitch?: WorkerSceneSwitchSnapshot;
      }
    ).__workerSceneSwitch = snapshot;
    workerHasLiveScene = snapshot.active !== null;

    if (
      snapshot.phase === "unsupported" ||
      (snapshot.phase === "error" && !workerHasLiveScene)
    ) {
      failWorkerRenderer([snapshot.lastError ?? snapshot.phase]);
      return;
    }

    const requested = getSceneEnvironmentRendererKey(
      viewer3DState.environmentId
    );
    const mounted = snapshot.active
      ? getBackgroundTypeForWorkerEnvironment(snapshot.active)
      : null;
    if (snapshot.phase === "error" && mounted) {
      // A failed replacement leaves the outgoing worker usable. Preserve its
      // canvas and clock instead of unmounting it for the legacy renderer.
      lastWorkerPhase = "error";
      handleRendererReadyChange(true);
      environmentSettled = true;
      publishEnvironmentTransition({
        requestedKey: requested,
        mountedKey: mounted,
        phase: "idle",
        settled: true,
      });
      return;
    }
    if (snapshot.phase === "booting" || snapshot.phase === "swapping") {
      if (lastWorkerPhase !== "booting" && snapshot.phase === "booting") {
        sceneFeatureState.resetReady("environment");
      }
      lastWorkerPhase = snapshot.phase;
      environmentSettled = false;
      handleRendererReadyChange(false);
      const preparation = resolveWorkerScenePreparationProgress(
        snapshot.progressPhase,
        snapshot.progress
      );
      sceneFeatureState.reportProgress(
        "environment",
        preparation.assetProgress
      );
      sceneFeatureState.reportWarmupProgress(preparation.warmupProgress);
      publishEnvironmentTransition({
        requestedKey: requested,
        mountedKey: mounted,
        phase: "waiting",
        settled: false,
      });
      return;
    }

    if (snapshot.phase === "idle" && snapshot.active === workerEnvironment) {
      lastWorkerPhase = "idle";
      sceneFeatureState.reportProgress("environment", 1);
      // Idle is published only after the worker produced a complete frame and
      // the service atomically exposed its canvas. This is the worker backend's
      // equivalent of SceneShaderWarmup opening the legacy renderer's gate.
      sceneFeatureState.reportWarmupProgress(1);
      sceneFeatureState.reportReady("environment");
      handlePerformerReadinessChange(
        viewer3DState.performerManager.performers.length,
        viewer3DState.performerManager.performers.length
      );
      effectsRuntimeReady = true;
      handleRendererReadyChange(true);
      environmentSettled = true;
      publishEnvironmentTransition({
        requestedKey: requested,
        mountedKey: requested,
        phase: "idle",
        settled: true,
      });
    }
  }

  // Tell the parent so it can withhold the 3D rail chrome until the stage is set.
  $effect(() => {
    onSceneReadyChange?.(useUnreal || sceneReady);
  });

  let curtainRevealed = $state(false);
  const sceneRevealed = $derived(
    sceneReady && (revealMode !== "gated" || curtainRevealed)
  );
  $effect(() => {
    onSceneRevealedChange?.(sceneRevealed);
  });

  // Baking motion mounts a second hidden scene on this thread. During boot it
  // took the curtain from a few seconds to tens of seconds, so it waits until
  // the scene is showing and the page is still, or the cap after reveal has
  // passed. Saved clips are still read back from the device meanwhile. Latched:
  // once baking may start it is never held back again.
  let motionBakeAllowed = $state(false);
  $effect(() => {
    if (motionBakeAllowed || !sceneRevealed) return;
    const revealedAt = performance.now();
    let pageStill = false;
    let cancelled = false;
    const decide = (): void => {
      if (cancelled) return;
      if (mayStartMotionBake(revealedAt, pageStill, performance.now()))
        motionBakeAllowed = true;
    };
    void whenPageStill(300).then(() => {
      pageStill = true;
      decide();
    });
    // A frame past the cap, so timer and clock rounding cannot land just short.
    const cap = setTimeout(decide, MOTION_BAKE_AFTER_REVEAL_CAP_MS + 16);
    return () => {
      cancelled = true;
      clearTimeout(cap);
    };
  });

  // The 2D animated backdrop keeps repainting a viewport-sized canvas behind
  // the opaque loading curtain, where nobody can see it, while GLB parsing,
  // geometry upload and shader compile need every millisecond of the main
  // thread. Fullscreen occludes it outright. Freeze rather than unmount: the
  // window is short and re-initializing costs more than it saves.
  //
  // The scene-ready flag is a first-load latch, so it covered only that boot.
  // Switching scenes runs the same pipeline again behind the same veil, and the
  // backdrop was painting through every frame of it — so the transition holds
  // too, from the moment it starts until it settles.
  const backgroundHoldKey = `viewer3d-boot:${copyPasteViewerId}`;
  $effect(() => {
    const shouldHold = !sceneReady || !environmentSettled || fullScreen;
    if (shouldHold) holdBackground(backgroundHoldKey);
    else releaseBackground(backgroundHoldKey);

    return () => {
      if (shouldHold) releaseBackground(backgroundHoldKey);
    };
  });

  // A host that exposes a shareable camera URL needs the settled orbit pose,
  // not a second set of camera controls. Viewer3DCamera records that pose after
  // the gesture ends; this forwards the existing snapshot through the public
  // callback that Viewer3DCanvas already advertises.
  $effect(() => {
    const snapshot = viewer3DState.cameraSnapshot;
    if (snapshot) onCameraStateChange?.(snapshot);
  });

  // Hold only when there is no playable scene. Worker replacements prepare
  // alongside the live outgoing scene, which must keep receiving moving poses.
  let heldForSceneLoad = false;
  function synchronizeSceneLoadingPlayback(playing: boolean): void {
    if (onSystemPlaybackChange) {
      onSystemPlaybackChange(playing, "system_3d_loading");
    } else if (isPlaying !== playing) {
      // Backward-compatible fallback for hosts that only implement the legacy
      // toggle callback. Scan hosts provide the explicit non-counting sink.
      onPlaybackToggle?.();
    }
  }

  $effect(() => {
    // The baked motion clip never holds playback: the live solver plays while
    // it bakes, and the captured clip takes over in step when it lands.
    if (useUnreal || revealMode !== "gated") {
      if (heldForSceneLoad) synchronizeSceneLoadingPlayback(true);
      heldForSceneLoad = false;
      return;
    }
    const transition = sceneLoadingPlaybackTransition({
      sceneReady: sceneReady && environmentSettled,
      hasLiveScene:
        sceneReady &&
        (workerHostExact ? workerHasLiveScene : legacyHasLiveScene),
      isPlaying,
      held: heldForSceneLoad,
    });
    heldForSceneLoad = transition.held;
    if (transition.syncTo !== null) {
      synchronizeSceneLoadingPlayback(transition.syncTo);
    }
  });

  function handleBeatPlaneStepClick(targetStep: number): void {
    const performer = characterState;
    if (!performer) return;
    selectBeatPlaneStep({
      currentStep: performer.currentStepIndex,
      targetStep,
      goToStep: (step) => performer.goToStep(step),
      onSettingChange,
    });
  }

  /**
   * The wheel over the 3D view belongs to the camera alone. camera-controls
   * handles it on the canvas but lets it bubble, and while it is disabled
   * (or before it mounts) it does not even cancel it, so the page, the
   * viewer drawer and the browser's own scroll and overscroll gestures all
   * saw it: a scroll meant to zoom out could take the whole viewer away.
   * Only the canvas itself is contained; panels over it keep their scroll.
   */
  function containCanvasWheel(node: HTMLElement) {
    const onWheel = (event: WheelEvent) => {
      if (!(event.target instanceof HTMLCanvasElement)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return { destroy: () => node.removeEventListener("wheel", onWheel) };
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="viewer-3d-canvas"
  data-swipe-block
  data-renderer-backend={useUnreal
    ? "unreal"
    : workerHostExact
      ? "worker"
      : "legacy"}
  onpointerdown={() => (activeCopyPasteViewerId = copyPasteViewerId)}
  use:containCanvasWheel
  use:blockSheetSwipe
>
  {#if canRenderScene}
    <!-- The transport is a layout sibling of the stage, not an overlay: it
         takes real space at the bottom and the stage shrinks to fit, so the
         bar never covers the scene. The loading curtain stays parented to the
         root so it still covers the transport during the scene-load hold. -->
    <div class="stage-area" bind:this={stageAreaEl}>
      {#if useUnreal || renderEmptyScene || canvasMountReady || revealMode === "streaming" || buildOpening === true}
        {#if useUnreal}
          <UnrealComposerScene
            {sequenceData}
            {currentStep}
            {isPlaying}
            {bpm}
            {performerSteps}
            {performerStepOffsets}
            {visiblePerformerCount}
            {leftPropType}
            {rightPropType}
          />
        {:else if workerHostExact && workerEnvironment && sequenceData}
          <WorkerViewer3DScene
            environment={workerEnvironment}
            {sequenceData}
            {currentStep}
            {isPlaying}
            {leftPropType}
            {rightPropType}
            {hideSceneMarkers}
            {hidePerformerBadges}
            {enableEffects}
            {enablePerformerLocomotion}
            effectQualityTier={effectQualityTier ?? adaptiveQuality.tier}
            renderQualityTier={adaptiveQuality.tier}
            {performerStepOffsets}
            {performerSteps}
            {visiblePerformerCount}
            pixelRatio={adaptiveQuality.pixelRatio}
            maxOrbitDistance={cameraMaxOrbitDistance}
            {cameraFov}
            conditions={workerConditions}
            onSnapshot={handleWorkerSnapshot}
            onFallback={failWorkerRenderer}
            onWorkerFrame={(deltaSeconds) =>
              adaptiveQuality.observeFrame(
                deltaSeconds,
                sceneReady &&
                  isPlaying &&
                  !viewer3DState.isExporting &&
                  !framePacedCapture &&
                  !motionPreparing &&
                  (typeof document === "undefined" ||
                    document.visibilityState === "visible")
              )}
          />
        {:else}
          <Canvas
            dpr={adaptiveQuality.pixelRatio}
            shadows={adaptiveQuality.config.enableShadows}
            createRenderer={(canvas) =>
              new WebGLRenderer({ canvas, preserveDrawingBuffer: false })}
          >
            <InteractiveCanvasFrameBridge />
            <PerfMonitor
              visible={viewer3DState.showPerf}
              adaptive={sceneReady &&
                isPlaying &&
                !viewer3DState.isExporting &&
                !framePacedCapture &&
                !motionPreparing}
              active={Boolean(onPerformanceSample) && sceneReady}
              warmupMs={performanceWarmupMs}
              onSample={onPerformanceSample}
            />
            <Viewer3DCanvasRef {onRendererReady} />
            {#if buildingIn}
              <SceneBuildIn
                environmentId={viewer3DState.environmentId}
                onStageShown={() => (buildStageShown = true)}
                onPhaseChange={(phase) => {
                  if (phase === "done") buildInDone = true;
                }}
              />
            {/if}
            <!-- Reads the legs every host in the app puts on screen. Renders
               nothing, and does not run at all unless the instrument was
               asked for with `?gait=1` or window.__gaitProbeEnabled. -->
            {#if gaitProbeState.enabled}
              <GaitProbe />
            {/if}
            {#if adaptiveQuality.initialized}
              <InteractivePropAssetWarmup
                onReadyChange={(ready) => (interactivePropsReady = ready)}
              />
              <SceneShaderWarmup
                onReadyChange={handleRendererReadyChange}
                waitForAllFeatures={revealMode !== "gated"}
                holdFramesUntilWarm={revealMode === "gated"}
                cacheKey={shaderWarmupCacheKey}
                additionalReady={performersReady &&
                  interactivePropsReady &&
                  effectsRuntimeReady}
              />
              {#snippet sceneContent()}
                <Viewer3DCamera
                  cameraPlayerAvatar={cameraPlayer.avatarState}
                  cameraPlayerPhysics={cameraPlayer.physicsProvider}
                  {onSettingChange}
                  maxOrbitDistance={cameraMaxOrbitDistance}
                  fov={cameraFov}
                />
                <Viewer3DScene
                  {performerContactMode}
                  {prepareWebMotion}
                  {motionCacheRevision}
                  onCaptureRequestsChange={handleCaptureRequestsChange}
                  {sequenceData}
                  {currentStep}
                  {isPlaying}
                  {characterState}
                  leftPropTypeOverride={leftPropType}
                  rightPropTypeOverride={rightPropType}
                  {hideSceneMarkers}
                  {hidePerformerBadges}
                  {hideOrientationHelpers}
                  {cleanFrame}
                  {weldPerformerGrip}
                  {enableEffects}
                  {enablePerformerLocomotion}
                  {effectQualityTier}
                  {performerStepOffsets}
                  {performerSteps}
                  {performerPropColors}
                  {worldChildren}
                  {visiblePerformerCount}
                  {stageBoundsPositions}
                  {stageExtent}
                  {retainedEnvironmentTypes}
                  {environmentTransitionVisualMode}
                  onPerformerReadinessChange={handlePerformerReadinessChange}
                  onEnvironmentTransitionChange={handleEnvironmentTransitionChange}
                  onEffectsRuntimeReadyChange={(ready) =>
                    (effectsRuntimeReady = ready)}
                  arrivePerformers={buildingIn}
                  holdHints={!sceneRevealed}
                />
              {/snippet}
              {@render sceneContent()}
              {#if enableEffects}
                {#await loadScenePostProcessing() then { default: ScenePostProcessing }}
                  <ScenePostProcessing />
                {/await}
              {/if}
            {/if}
          </Canvas>
          {#if prepareWebMotion && webCaptureRequests}
            <WebComposerMotionPreparation
              requests={webCaptureRequests}
              cacheRevision={motionCacheRevision}
              mayBake={motionBakeAllowed}
              onCacheChange={() => {
                motionCacheRevision += 1;
              }}
              onCapturingChange={(running) => (webCaptureRunning = running)}
            />
          {/if}
        {/if}
      {/if}
      {#if heldPicture}
        <div
          class="held-picture"
          class:leaving={heldLeaving}
          data-held-picture
          aria-hidden="true"
          ontransitionend={() => {
            if (heldLeaving) heldPicture = null;
          }}
        >
          <img src={heldPicture} alt="" draggable="false" />
          <div class="held-busy"><PanelSpinner size={7} /></div>
        </div>
      {/if}
      <!-- The Unreal stream brings its own picture; the stand-in only bridges
           to the web scene's first frame. -->
      {#if buildOpening === true && !buildCoverGone && !useUnreal}
        <ScenePreparationSurface
          --leave-scale="1"
          --leave-stage="var(--duration-normal)"
          statusText="Opening 3D"
          session={null}
          environmentId={viewer3DState.environmentId}
          bare
          leaving={buildStageShown || buildInDone}
          onLeft={() => (buildCoverGone = true)}
        />
      {/if}
      {#if sequenceData && !hideOverlays}
        {#await loadSceneAudioPlayer() then { default: SceneAudioPlayer }}
          <SceneAudioPlayer />
        {/await}
        {#if characterState && characterState.totalSteps > 1 && characterState.beatEditMode}
          <div class="beat-strip-container">
            {#await loadStepPlaneStrip() then { default: StepPlaneStrip }}
              <StepPlaneStrip
                totalSteps={characterState.totalSteps}
                currentStepIndex={characterState.currentStepIndex}
                beatPlaneOverrides={characterState.beatPlaneOverrides}
                onStepClick={handleBeatPlaneStepClick}
              />
            {/await}
          </div>
        {/if}
      {/if}
    </div>
    {#if !useUnreal && sequenceData && revealMode === "gated"}
      <SceneLoadingCurtain
        environmentId={viewer3DState.environmentId}
        additionalRevealReady={performersReady}
        additionalRevealProgress={waitForPerformersOnInitialReveal
          ? performerRevealProgress
          : null}
        additionalRevealLabel="Dressing the cast"
        onRevealed={() => (curtainRevealed = true)}
      />
    {/if}
    {#if sequenceData && !hideOverlays}
      <div class="timeline-anchor">
        {#await loadUnifiedTimeline() then { default: UnifiedTimeline }}
          <!-- The tempo panel takes the viewer's one popover slot, so opening
               it closes the scene rail's panel and the rail closes it. -->
          <UnifiedTimeline
            playback={playbackAdapter}
            bind:popoverOpen={
              () => viewer3DState.activePopover === "tempo",
              (open) => {
                if (open) viewer3DState.openPopover("tempo");
                else if (viewer3DState.activePopover === "tempo")
                  viewer3DState.closePopover();
              }
            }
          />
        {/await}
      </div>
    {/if}
  {:else if revealMode === "gated"}
    <div class="viewer-3d-loading">Loading 3D viewer...</div>
  {/if}

  <!-- The readout half. Lives out here rather than in the Canvas because it
       is DOM, and it renders nothing when the probe is off. -->
  <GaitOverlay />
</div>

<style>
  .viewer-3d-canvas {
    width: 100%;
    height: 100%;
    position: relative;
    background: #1a1a2e;
    display: flex;
    flex-direction: column;
  }

  .stage-area {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
  }

  .held-picture {
    position: absolute;
    inset: 0;
    z-index: 6;
    pointer-events: none;
    opacity: 1;
    transition: opacity var(--duration-emphasis) var(--ease-out);
  }

  .held-picture.leaving {
    opacity: 0;
  }

  .held-picture img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: fill;
    user-select: none;
  }

  /* Bottom-right: the top corners hold the cast row and Done in the edit
     view, and the bottom-left can hold the name. */
  .held-busy {
    position: absolute;
    right: 12px;
    bottom: 12px;
  }

  .timeline-anchor {
    position: relative;
    flex: 0 0 auto;
    z-index: 20;
    pointer-events: auto;
  }

  .beat-strip-container {
    position: absolute;
    bottom: 12px;
    left: 12px;
    right: 12px;
    z-index: 10;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }

  .beat-strip-container :global(.beat-plane-strip) {
    pointer-events: auto;
  }

  .viewer-3d-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: rgba(255, 255, 255, 0.4);
    font-size: var(--font-size-min, 14px);
  }
</style>
