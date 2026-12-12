/**
 * PlaybackSync
 *
 * Owns the per-update render orchestration that was previously the bulk of
 * AnimationEngine.update(), plus the related per-visibility-change logic and
 * change-detection state.
 *
 * Extracted from AnimationEngine as P1.5 of the strangler refactor.
 * Completes P1: AnimationEngine is now a thin façade.
 *
 * Owned methods (moved verbatim from engine):
 *   - update(props)              — per-prop orchestration called every frame
 *   - handleVisibilityChange()   — dark-mode / trails / props / path-shape branches
 *   - pullServiceState()         — pull precomputer/glyph/proptype/proptexture
 *   - initializeTrailCapturer()  — lazy one-shot trail capturer init
 *   - trailSettingsChanged()     — shallow comparison helper
 *
 * Owned state (moved from engine):
 *   change-detection fields and prev-* flags. The canvas size is not owned
 *   here: the resizer holds it and pushes each change to the render loop,
 *   trails and overlays itself (CanvasLifecycleManager.pushFrame).
 *
 * Does NOT import AnimationEngine — keeps the dependency graph acyclic.
 * CanvasLifecycleManager and sibling managers are imported as `import type` only.
 */

import type { AnimatorState } from "../../state/animator-state.svelte";
import type { CanvasLifecycleManager } from "../canvas-lifecycle-manager";
import type { PropSystem } from "./prop-system";
import type { FrameSystem } from "./frame-system";
import type { EffectSystem } from "./effect-system";
import type { AnimationVisibilityState } from "../animation-visibility-synchronizer";
import type { AnimationVisibilityStateManager } from "../../state/animation-visibility-state.svelte";
import type { GridJoin } from "@tka/tka-types";
import type {
  AnimationEngineProps,
  AnimationEngineCallbacks,
} from "../animation-engine.svelte";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StartPlacementData } from "#lib/shared/foundation/domain/models/start-placement-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import type { TrailSettings } from "../../domain/types/trail-types";
import { DEFAULT_CANVAS_SIZE } from "../canvas-defaults";
import {
  animationGridJoinKey,
  resolveAnimationGridJoin,
} from "../animation-grid-join";
import { BEAT_GRID_MODES, gridFollowsBeat } from "../animation-grid-mode";
import {
  GRID_JOIN_TWEEN_MS,
  gridJoinHandOffsets,
} from "#lib/shared/grid-join/grid-join-tween.js";
import { motionDuration } from "#lib/shared/transitions/motion.js";
import { POSE_GLIDE_MS } from "../pose-glide";

/** Default props sentinel used when lastPropsRef is null */
const DEFAULT_ENGINE_PROPS: AnimationEngineProps = {
  leftProp: null,
  rightProp: null,
};

export interface PlaybackSyncDeps {
  lifecycleManager: CanvasLifecycleManager;
  propSystem: PropSystem;
  frameSystem: FrameSystem;
  effectSystem: EffectSystem;
  getVM: () => AnimationVisibilityStateManager;
  getCallbacks: () => AnimationEngineCallbacks;
  getCanvasSize: () => number;
  buildFrameDeps: () => {
    effectsConfigState:
      | import("#lib/shared/effects/state/effects-config-state.svelte.js").EffectsConfigState
      | null;
    effectRendererManager: import("../effect-renderer-manager").EffectRendererManager;
    getVM: () => AnimationVisibilityStateManager;
  };
}

export class PlaybackSync {
  // ── Change-detection state (moved from engine) ───────────────────────────────
  private _lastPropsRef: AnimationEngineProps | null = null;
  private prevStepData: StartPlacementData | StepData | null = null;
  private prevSequenceData: SequenceData | null = null;
  private prevIsPlaying: boolean = false;
  private prevGridMode: GridMode | null = null;

  // Boundary facts of the sequence the trail overlay last drew for, retained
  // for the seamless-handoff check in the content-hash block below.
  // prevSequenceData can't serve this — it's overwritten with the incoming
  // sequence at the top of update(), before that block compares anything.
  private lastTrailSeqStartPlacement: string | null = null;
  private lastTrailSeqWasCircular = false;
  // The player drops its sequence before every load, so whatever comes next
  // is a new run even when it is the same sequence again.
  private sequenceUnloaded = false;
  /** The host's `transitionKey` when the current sequence loaded. */
  private loadedTransitionKey: string | null = null;

  private previewDarkModeActive: boolean = false;
  private _prevTrailsActive: boolean = true;
  private _prevPropsVisible: boolean = true;
  private _prevMandalaVisible: boolean = false;
  private _prevMandalaStrokeWidth: number | undefined = undefined;
  private _prevTrailResetKey: number | undefined = undefined;
  private prevPathShape: "arc" | "linear" | "concave" = "arc";
  private prevMotionAwarePaths: boolean = false;

  private previousGridMode: string | null = null;
  private previousShowNonRadialPoints: boolean = true;
  private preloadedGridSequence: AnimationEngineProps["sequenceData"] = null;
  private previousGridJoin: GridJoin | null = null;
  /** The sequence the previous join belonged to: a new one snaps, never slides. */
  private previousGridJoinSequenceId: string | null = null;
  private cacheSequenceId: string | null = null;
  private lastClearSignal: number = 0;
  private lastPreRenderClearSignal: number = 0;

  private settingsLoaded = false;
  private trailCapturerInitialized = false;

  constructor(
    private readonly state: AnimatorState,
    private readonly deps: PlaybackSyncDeps
  ) {
    deps.frameSystem.onGridJoinTweenEnd(() => this.settleGridJoinSlide());
  }

  get lastPropsRef(): AnimationEngineProps | null {
    return this._lastPropsRef;
  }

  /**
   * Frame params from the newest props. Hand this to every redraw request
   * instead of a closure over one update's props: the render loop keeps the
   * last callback it was given, so a request that resolves after a wait (a
   * grid or prop texture load) would otherwise draw a frame from a pose that
   * is already gone. On a player that loads another sequence, that frame is a
   * jump back to the previous sequence, and the trail records the jump.
   */
  private readonly latestFrameParams = () =>
    this.deps.frameSystem.buildFrameParams(
      this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
      this.deps.buildFrameDeps()
    );

  get prevSequenceDataForDiag(): SequenceData | null {
    return this.prevSequenceData;
  }

  // ── Prev-state setters (called from engine.initialize()) ────────────────────

  setPrevTrailsActive(value: boolean): void {
    this._prevTrailsActive = value;
  }

  setPrevPropsVisible(value: boolean): void {
    this._prevPropsVisible = value;
  }

  setPreviousGridMode(value: string | null): void {
    this.previousGridMode = value;
  }

  setPreviousShowNonRadialPoints(value: boolean): void {
    this.previousShowNonRadialPoints = value;
  }

  setPreviousGridJoin(value: GridJoin | null): void {
    this.previousGridJoin = value;
    this.previousGridJoinSequenceId =
      this._lastPropsRef?.sequenceData?.id ?? null;
  }

  // ── Reset (called from engine.dispose()) ────────────────────────────────────

  reset(): void {
    this._lastPropsRef = null;
    this.prevStepData = null;
    this.prevSequenceData = null;
    this._prevMandalaVisible = false;
    this._prevMandalaStrokeWidth = undefined;
    this._prevTrailResetKey = undefined;
  }

  /**
   * Per-prop orchestration — the entire update() body moved verbatim from engine.
   * Engine's public update() delegates here.
   */
  update(props: AnimationEngineProps): void {
    const {
      lifecycleManager,
      propSystem,
      frameSystem,
      effectSystem,
      getCallbacks,
    } = this.deps;

    // Keep simple reference for initial render (no copy, just reference)
    this._lastPropsRef = props;

    // A canvas-scoped override must own the lazy backing layer as well as the
    // frame's visibility bit. Calling the idempotent lifecycle seam here also
    // handles an override that changes after initialization.
    const effectiveMandalaVisible =
      props.mandalaVisibleOverride ?? this.state.visibilityState.mandala;
    if (effectiveMandalaVisible !== this._prevMandalaVisible) {
      this._prevMandalaVisible = effectiveMandalaVisible;
      lifecycleManager.syncMandalaOverlay(effectiveMandalaVisible);
    }

    // A new guide line width only changes the next frame's config; a paused
    // canvas has to be told to draw it.
    if (props.mandalaStrokeWidthOverride !== this._prevMandalaStrokeWidth) {
      this._prevMandalaStrokeWidth = props.mandalaStrokeWidthOverride;
      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams);
      }
    }

    // A caller that drives its own clock asks for a clean trail when it seeks
    // backwards; otherwise the trail would draw a chord from the old place.
    if (props.trailResetKey !== this._prevTrailResetKey) {
      const hadKey = this._prevTrailResetKey !== undefined;
      this._prevTrailResetKey = props.trailResetKey;
      if (hadKey) this.clearGridJoinStreaks();
    }

    // Track only what we actually compare (avoid object spread GC pressure)
    this.prevStepData = props.stepData ?? null;
    this.prevSequenceData = props.sequenceData ?? null;
    this.prevIsPlaying = props.isPlaying ?? false;
    this.prevGridMode = props.gridMode ?? null;

    // Sync state from services that own reactive state
    this.pullServiceState();

    // Handle settings/trail capturer initialization
    const shouldInitTrailCapturer =
      this.state.currentLeftPropType !== "staff" ||
      this.state.currentRightPropType !== "staff" ||
      lifecycleManager.settingsService?.currentSettings ||
      props.externalTrailSettings !== undefined;

    if (
      shouldInitTrailCapturer &&
      lifecycleManager.trailCapturer &&
      !this.trailCapturerInitialized
    ) {
      if (!this.settingsLoaded) {
        this.settingsLoaded = true;
      }
      this.initializeTrailCapturer(props);
      this.trailCapturerInitialized = true;
    }

    // Handle prop type changes (delegated to PropSystem)
    propSystem.handlePropTypeChanges(props, this.latestFrameParams);

    // Handle trail settings changes - enforce unilateral constraint before syncing
    if (props.externalTrailSettings !== undefined) {
      lifecycleManager.trailSettingsSync?.handleExternalSettingsSync(
        frameSystem.enforceUnilateralConstraint(
          props.externalTrailSettings,
          this.state.currentLeftPropType,
          this.state.currentRightPropType
        )
      );
    }

    // Handle synced trail settings from service
    const syncedSettings =
      lifecycleManager.trailSettingsSync?.state.syncedSettings;
    if (syncedSettings) {
      // Only update and notify if settings actually changed (shallow comparison)
      const settingsChanged = this.trailSettingsChanged(
        this.state.trailSettings,
        syncedSettings
      );

      // CRITICAL: Only write to $state if settings actually changed to prevent infinite loops
      if (settingsChanged) {
        this.state.setTrailSettings(syncedSettings);

        // Only call handleSettingsChange if we're NOT using external settings
        if (props.externalTrailSettings === undefined) {
          lifecycleManager.trailSettingsSync?.handleSettingsChange(
            this.state.trailSettings,
            false
          );
        }

        // Notify parent of the change
        getCallbacks().onTrailSettingsChange?.(syncedSettings);
      }
    }

    // Handle sequence changes
    lifecycleManager.sequenceCache?.handleSequenceChange(
      props.sequenceData ?? null
    );

    if (!props.sequenceData) this.sequenceUnloaded = true;

    // Detect sequence content changes and re-initialize orchestrator if needed
    if (props.sequenceData && lifecycleManager.orchestrator) {
      const newHash = frameSystem.getSequenceContentHash(props.sequenceData);
      const newRun = this.sequenceUnloaded;
      this.sequenceUnloaded = false;
      if (newHash !== frameSystem.lastSequenceContentHash) {
        // Seamless handoff: the outgoing sequence was a CIRCULAR loop (end
        // pose = start pose) and the incoming one starts at that same grid
        // position — the hero attract act constructs exactly this by
        // generating each next sequence with the current one's startPlacement.
        // The prop never teleports across such a boundary, so the ring-buffer
        // points stay geometrically valid and the trail must NOT be wiped:
        // clearBuffers() also wipes the overlay's accumulated pixels, which
        // reads as the glow mandala vanishing in one frame at every handoff
        // ("let the earlier trail fade away naturally" — 2026-07-19). Any
        // discontinuous change (gallery switching sequences, first load)
        // still clears exactly as before.
        const newStart =
          props.sequenceData.startPlacement?.startPlacement ?? null;
        const seamlessHandoff =
          this.lastTrailSeqWasCircular &&
          this.lastTrailSeqStartPlacement != null &&
          this.lastTrailSeqStartPlacement === newStart;
        this.lastTrailSeqStartPlacement = newStart;
        this.lastTrailSeqWasCircular = props.sequenceData.isCircular === true;

        // The host kept its key, so this is an edit of what it showed (a
        // transform or a turn change): glide the props to their new pose.
        // A first load or a new key snaps.
        //
        // A host that names `transitionHands` (Fuse's redraw) glides only those
        // hands. The glide keeps every prop continuous, so the trails, fire
        // and sparks carry through: the moving hand's trail pauses while it
        // glides (render loop), the other hand's never stops. A hand that
        // cannot glide (reduced motion) jumps, so everything clears as before.
        const transitionKey = props.transitionKey ?? null;
        const transitionHands = props.transitionHands ?? null;
        let handRedraw = false;
        if (
          transitionHands !== null &&
          frameSystem.lastSequenceContentHash !== null
        ) {
          handRedraw = frameSystem.poseGlide.startHands(
            performance.now(),
            transitionHands
          );
        } else if (
          transitionKey !== null &&
          transitionKey === this.loadedTransitionKey &&
          frameSystem.lastSequenceContentHash !== null
        ) {
          frameSystem.poseGlide.start(
            performance.now(),
            motionDuration(POSE_GLIDE_MS)
          );
        } else {
          frameSystem.poseGlide.stop();
        }
        this.loadedTransitionKey = transitionKey;

        lifecycleManager.orchestrator.initializeWithDomainData(
          props.sequenceData
        );
        frameSystem.lastSequenceContentHash = newHash;

        // Flush stale trail data so old ring buffer points don't draw
        // artifact lines to the new prop positions — unless the handoff is
        // seamless (see above), where those points are still valid and the
        // trail flows across the boundary.
        if (!seamlessHandoff && !handRedraw) {
          effectSystem.trailOverlay?.clearBuffers();
          if (newRun) lifecycleManager.renderLoop?.resetRunHistory();
        }
        if (!handRedraw) {
          effectSystem.fireTipTracker?.reset();
          effectSystem.fireRenderer?.clearSimulation();
          effectSystem.charcoalRenderer?.clearSimulation();
        }

        // Trigger path cache precomputation for smooth trails during stutters
        if (
          this.state.trailSettings.usePathCache &&
          lifecycleManager.precomputer
        ) {
          const totalSteps = props.sequenceData.steps.length;
          const stepDurationMs = 1000;

          lifecycleManager.precomputer
            .precomputeAnimationPaths(
              props.sequenceData,
              totalSteps,
              stepDurationMs,
              this.state.trailSettings
            )
            .then(() => {
              const pathCache = lifecycleManager.precomputer?.getPathCache();
              if (pathCache && lifecycleManager.renderLoop) {
                lifecycleManager.renderLoop.updateConfig({ pathCache });
              }
            })
            .catch((err) => {
              console.error(`[TRANSFORM-DIAG] Precomputation FAILED:`, err);
            });
        }
      } else if (newRun) {
        this.clearRunHistory();
      }
    }

    // Handle cache clear signals (only process once per signal)
    const clearSignal = lifecycleManager.sequenceCache?.state.clearSignal ?? 0;
    if (clearSignal > this.lastClearSignal) {
      lifecycleManager.precomputer?.clearCaches();
      if (!effectSystem.trailOverlay) {
        lifecycleManager.trailCapturer?.clearTrails();
      }
      this.cacheSequenceId = null;
      this.lastClearSignal = clearSignal;
    }

    // Handle pre-render clear signals (only process once per signal)
    const preRenderClearSignal =
      lifecycleManager.sequenceCache?.state.preRenderClearSignal ?? 0;
    if (preRenderClearSignal > this.lastPreRenderClearSignal) {
      lifecycleManager.precomputer?.clearPreRenderedFrames();
      this.lastPreRenderClearSignal = preRenderClearSignal;
    }

    // Sync pre-rendered frames flag
    lifecycleManager.sequenceCache?.setHasPreRenderedFrames(
      lifecycleManager.precomputer?.state.preRenderedFramesReady ?? false
    );

    // Handle playback changes
    lifecycleManager.sequenceCache?.handlePlaybackChange(
      props.isPlaying ?? false
    );

    // Handle grid mode changes (also reload when nonradial visibility changes)
    const currentGridMode = props.gridMode?.toString() ?? null;
    const currentShowNonRadial = props.showNonRadialPoints ?? true;
    const gridSequence = props.sequenceData ?? null;
    if (
      this.state.isInitialized &&
      lifecycleManager.animationRenderer &&
      gridSequence !== this.preloadedGridSequence
    ) {
      this.preloadedGridSequence = gridSequence;
      if (gridFollowsBeat(gridSequence)) {
        void lifecycleManager.animationRenderer
          .preloadGridTextures?.(BEAT_GRID_MODES, currentShowNonRadial)
          .catch((error) => {
            console.error("[PlaybackSync] Failed to preload grids:", error);
          });
      }
    }
    if (
      this.state.isInitialized &&
      lifecycleManager.animationRenderer &&
      (currentGridMode !== this.previousGridMode ||
        currentShowNonRadial !== this.previousShowNonRadialPoints)
    ) {
      this.previousGridMode = currentGridMode;
      this.previousShowNonRadialPoints = currentShowNonRadial;
      lifecycleManager.animationRenderer
        .loadGridTexture(currentGridMode ?? "diamond", currentShowNonRadial)
        .then(() => {
          lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams);
        });
    }
    this.syncGridJoin();

    // Handle preview dark mode override
    if (props.previewDarkMode !== undefined && props.previewDarkMode !== null) {
      this.previewDarkModeActive = true;
      const previewDarkMode = props.previewDarkMode;
      if (previewDarkMode !== propSystem.prevDarkMode) {
        propSystem.setPrevDarkMode(previewDarkMode);
        lifecycleManager.animationRenderer?.setDarkMode(previewDarkMode);

        if (this.state.isInitialized) {
          lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams);

          propSystem.reloadTexturesForDarkMode(() => {
            lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams);
          });
        }
      }
    } else {
      this.previewDarkModeActive = false;
    }

    // Update trail capturer with prop type and loopability changes
    if (lifecycleManager.trailCapturer && this.settingsLoaded) {
      lifecycleManager.trailCapturer.updateConfig({
        leftPropType: this.state.currentLeftPropType,
        rightPropType: this.state.currentRightPropType,
        isSeamlesslyLoopable: props.isSeamlesslyLoopable,
      });
    }

    // Update glyph transition
    const stepNumber = frameSystem.calculateBeatNumber(props);
    const musicalPosition = frameSystem.calculateMusicalPosition(props);
    lifecycleManager.glyphTransition?.updateTarget(
      props.letter ?? null,
      stepNumber,
      musicalPosition
    );

    // Sync glyph state immediately after update so component sees new values
    frameSystem.syncGlyphState();

    // Trigger render if initialized
    if (this.state.isInitialized) {
      lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams);
    }
  }

  /**
   * Handle visibility state changes from the subscription.
   * Moved verbatim from engine.handleVisibilityChange().
   */
  handleVisibilityChange(state: AnimationVisibilityState): void {
    const {
      lifecycleManager,
      propSystem,
      frameSystem,
      effectSystem,
      getVM,
      buildFrameDeps,
    } = this.deps;

    this.state.setVisibilityState(state);

    const vm = getVM();

    // The mandala is a fundamental canvas layer, not an effect assignment.
    // Its effective visibility can come from the persisted setting or a
    // canvas-scoped override. Always run the idempotent lifecycle sync here:
    // this subscription fires during initialization and creates an overlay
    // even if an earlier pre-init update already recorded the override.
    const effectiveMandalaVisible =
      this._lastPropsRef?.mandalaVisibleOverride ?? state.mandala;
    const mandalaVisibilityChanged =
      effectiveMandalaVisible !== this._prevMandalaVisible;
    this._prevMandalaVisible = effectiveMandalaVisible;
    lifecycleManager.syncMandalaOverlay(effectiveMandalaVisible);
    if (mandalaVisibilityChanged) {
      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(() =>
          frameSystem.buildFrameParams(
            this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
            buildFrameDeps()
          )
        );
      }
    }

    // Sync Dark Mode to renderer when it changes
    if (
      state.darkMode !== propSystem.prevDarkMode &&
      !this.previewDarkModeActive
    ) {
      propSystem.setPrevDarkMode(state.darkMode);
      lifecycleManager.animationRenderer?.setDarkMode(state.darkMode);

      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(() =>
          frameSystem.buildFrameParams(
            this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
            buildFrameDeps()
          )
        );

        propSystem.reloadTexturesForDarkMode(() => {
          lifecycleManager.renderLoop?.triggerRender(() =>
            frameSystem.buildFrameParams(
              this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
              buildFrameDeps()
            )
          );
        });
      }
    }

    // Trigger render when trails visibility changes
    const trailsInMap = this.hasEffectInMap(
      effectSystem.effectsConfigState?.tipEffectMap,
      "trails"
    );
    if (trailsInMap !== this._prevTrailsActive) {
      const trailsTurnedOff = this._prevTrailsActive && !trailsInMap;
      this._prevTrailsActive = trailsInMap;

      if (trailsTurnedOff && effectSystem.trailOverlay) {
        effectSystem.trailOverlay.clear();
        effectSystem.trailOverlay.setVisible(false);
      } else if (trailsInMap && effectSystem.trailOverlay) {
        effectSystem.trailOverlay.setVisible(true);
      }

      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(() =>
          frameSystem.buildFrameParams(
            this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
            buildFrameDeps()
          )
        );
      }
    }

    // Trigger render when props visibility changes
    if (state.props !== this._prevPropsVisible) {
      const becameVisible = state.props && !this._prevPropsVisible;
      this._prevPropsVisible = state.props;

      if (becameVisible) {
        lifecycleManager.trailCapturer?.clearTrails();
      }

      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(() =>
          frameSystem.buildFrameParams(
            this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
            buildFrameDeps()
          )
        );
      }
    }

    // Delegate all effect-specific sync to EffectSystem
    effectSystem.syncEffects(state, vm);

    this.syncGridJoin();

    // Path shape or hybrid mode changed.
    const pathShape = vm.getPathShape();
    const motionAwarePaths = vm.getMotionAwarePaths();
    if (
      pathShape !== this.prevPathShape ||
      motionAwarePaths !== this.prevMotionAwarePaths
    ) {
      this.prevPathShape = pathShape;
      this.prevMotionAwarePaths = motionAwarePaths;

      effectSystem.fireTipTracker?.reset();

      if (effectSystem.fireRenderer?.isInitialized()) {
        effectSystem.fireRenderer.clearSimulation();
      }
      if (effectSystem.charcoalRenderer?.isInitialized()) {
        effectSystem.charcoalRenderer.clearSimulation();
      }

      lifecycleManager.trailCapturer?.clearTrails();

      lifecycleManager.precomputer?.clearCaches();
      lifecycleManager.renderLoop?.updateConfig({ pathCache: null });

      if (
        lifecycleManager.precomputer &&
        this.state.trailSettings.usePathCache &&
        this.prevSequenceData
      ) {
        const totalSteps = this.prevSequenceData.steps.length;
        const stepDurationMs = 1000;
        lifecycleManager.precomputer
          .precomputeAnimationPaths(
            this.prevSequenceData,
            totalSteps,
            stepDurationMs,
            this.state.trailSettings
          )
          .then(() => {
            const pathCache = lifecycleManager.precomputer?.getPathCache();
            if (pathCache && lifecycleManager.renderLoop) {
              lifecycleManager.renderLoop.updateConfig({ pathCache });
              lifecycleManager.trailCapturer?.clearTrails();
            }
          })
          .catch(() => {
            // Precomputation failed - real-time capture continues
          });
      }

      if (this.state.isInitialized) {
        lifecycleManager.renderLoop?.triggerRender(() =>
          frameSystem.buildFrameParams(
            this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
            buildFrameDeps()
          )
        );
      }
    }
  }

  /**
   * The sequence's join changed (a join was picked, changed or removed, or a
   * sequence with a different join loaded): load the matching grid picture
   * and drop trails and flames drawn for the old layout, which would otherwise
   * streak across to the props' new places. A pick on the same sequence
   * slides the grids, props and trails into place (FrameSystem's tween); a
   * different sequence, or reduced motion, snaps as it always has.
   */
  private syncGridJoin(): void {
    const { lifecycleManager, frameSystem, effectSystem, buildFrameDeps } =
      this.deps;
    const renderer = lifecycleManager.animationRenderer;
    if (!this.state.isInitialized || !renderer) return;
    const join = resolveAnimationGridJoin(
      this._lastPropsRef?.sequenceData,
      this._lastPropsRef?.gridMode
    );
    if (
      animationGridJoinKey(join) === animationGridJoinKey(this.previousGridJoin)
    ) {
      return;
    }
    const sequenceId = this._lastPropsRef?.sequenceData?.id ?? null;
    const sameSequence =
      sequenceId !== null && sequenceId === this.previousGridJoinSequenceId;
    const from = gridJoinHandOffsets(this.previousGridJoin);
    this.previousGridJoin = join;
    this.previousGridJoinSequenceId = sequenceId;

    if (sameSequence) {
      frameSystem.gridJoinTween.start(
        from,
        gridJoinHandOffsets(join),
        performance.now(),
        motionDuration(GRID_JOIN_TWEEN_MS)
      );
    } else {
      frameSystem.gridJoinTween.stop();
    }

    this.clearGridJoinStreaks();
    effectSystem.fireRenderer?.clearSimulation();
    effectSystem.charcoalRenderer?.clearSimulation();

    const rerender = () =>
      lifecycleManager.renderLoop?.triggerRender(() =>
        frameSystem.buildFrameParams(
          this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
          buildFrameDeps()
        )
      );
    rerender();
    void renderer
      .loadGridTexture(
        this.previousGridMode ?? "diamond",
        this.previousShowNonRadialPoints,
        join
      )
      .then(rerender);
  }

  /**
   * The same sequence loaded again, as when Play starts it over. Its content
   * hash is unchanged, so the block in update() keeps the effects' memory of
   * the last run. That memory froze while the player was hidden, and the new
   * run would open on the old run's trail, Ghost and flames.
   */
  private clearRunHistory(): void {
    const { lifecycleManager, effectSystem } = this.deps;
    this.clearGridJoinStreaks();
    effectSystem.fireRenderer?.clearSimulation();
    effectSystem.charcoalRenderer?.clearSimulation();
    lifecycleManager.renderLoop?.resetRunHistory();
  }

  /** Trails and the flame tip tracker, which would join old places to new. */
  private clearGridJoinStreaks(): void {
    const { lifecycleManager, effectSystem } = this.deps;
    effectSystem.trailOverlay?.clearBuffers();
    lifecycleManager.trailCapturer?.clearTrails();
    effectSystem.fireTipTracker?.reset();
  }

  /**
   * A layout slide just finished. Trail capture paused through it, so this
   * clear only drops any point that straddles the slide; flames trail the
   * moving props naturally and fade on their own, so they are left alone.
   */
  private settleGridJoinSlide(): void {
    this.clearGridJoinStreaks();
    if (this.state.isInitialized) {
      this.deps.lifecycleManager.renderLoop?.triggerRender(() =>
        this.deps.frameSystem.buildFrameParams(
          this._lastPropsRef ?? DEFAULT_ENGINE_PROPS,
          this.deps.buildFrameDeps()
        )
      );
    }
  }

  // ── Service-state pull (was engine.syncServiceState) ────────────────────────

  /**
   * Pull precomputer/glyph/proptype/proptexture state into AnimatorState.
   * Moved from engine.syncServiceState(). Called at the top of update().
   * Internal-only — not exposed on the public surface.
   */
  private pullServiceState(): void {
    const { lifecycleManager, propSystem, frameSystem } = this.deps;

    const precomputer = lifecycleManager.precomputer;
    if (precomputer) {
      const ps = precomputer.state;
      this.state.setPreRendering(ps.isPreRendering);
      this.state.setPreRenderProgress(ps.preRenderProgress);
      this.state.setPreRenderedFramesReady(ps.preRenderedFramesReady);
    }

    // Sync from glyph transition service
    frameSystem.syncGlyphState();

    // Sync from prop type service - delegated to PropSystem.
    propSystem.syncPropTypeFromChanger();

    // Sync from prop texture service
    const propTextureLoader = lifecycleManager.propTextureLoader;
    if (propTextureLoader) {
      const pts = propTextureLoader.state;
      this.state.setLeftPropDimensions(pts.leftDimensions);
      this.state.setRightPropDimensions(pts.rightDimensions);
    }
  }

  private initializeTrailCapturer(props: AnimationEngineProps): void {
    const { lifecycleManager, frameSystem, getCanvasSize } = this.deps;
    const trailCapturer = lifecycleManager.trailCapturer;
    if (!trailCapturer || !this.settingsLoaded) return;

    // Use external trail settings if provided, otherwise use internal state
    const effectiveTrailSettings =
      props.externalTrailSettings ?? this.state.trailSettings;

    // Also update internal state if external settings provided
    if (props.externalTrailSettings) {
      this.state.setTrailSettings(props.externalTrailSettings);
    }

    trailCapturer.initialize({
      canvasSize: getCanvasSize(),
      leftPropDimensions: this.state.leftPropDimensions,
      rightPropDimensions: this.state.rightPropDimensions,
      trailSettings: frameSystem.enforceUnilateralConstraint(
        effectiveTrailSettings,
        this.state.currentLeftPropType,
        this.state.currentRightPropType
      ),
      leftPropType: this.state.currentLeftPropType,
      rightPropType: this.state.currentRightPropType,
    });

    lifecycleManager.trailSettingsSync?.initialize(trailCapturer, () =>
      lifecycleManager.renderLoop?.triggerRender(this.latestFrameParams)
    );

    // CRITICAL: Immediately sync external settings after initializing the sync service
    if (props.externalTrailSettings) {
      lifecycleManager.trailSettingsSync?.handleExternalSettingsSync(
        props.externalTrailSettings
      );
    }
  }

  /**
   * Shallow comparison of trail settings (faster than JSON.stringify)
   */
  private trailSettingsChanged(a: TrailSettings, b: TrailSettings): boolean {
    return (
      a.mode !== b.mode ||
      a.effect !== b.effect ||
      a.fadeDurationMs !== b.fadeDurationMs ||
      a.maxPoints !== b.maxPoints ||
      a.lineWidth !== b.lineWidth ||
      a.glowBlur !== b.glowBlur ||
      a.leftColor !== b.leftColor ||
      a.rightColor !== b.rightColor ||
      a.minOpacity !== b.minOpacity ||
      a.maxOpacity !== b.maxOpacity ||
      a.trackingMode !== b.trackingMode ||
      a.hideProps !== b.hideProps ||
      a.usePathCache !== b.usePathCache ||
      a.previewMode !== b.previewMode ||
      a.tailLength !== b.tailLength
    );
  }

  /** Returns true if any entry in the map has the given effect type. */
  private hasEffectInMap(
    map: import("../../domain/types/tip-effect-types").TipEffectMap | undefined,
    effect: string
  ): boolean {
    if (!map) return false;
    return Object.values(map).some((a) => a.effect === effect);
  }
}
