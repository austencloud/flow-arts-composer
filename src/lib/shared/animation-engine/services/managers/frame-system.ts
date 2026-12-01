/**
 * FrameSystem
 *
 * Owns per-frame parameter building, beat/musical-position label calculation,
 * and glyph-state synchronisation for a single animator instance.
 *
 * Extracted from AnimationEngine to reduce its surface area.  All logic is
 * moved verbatim — no behavior changes on the per-frame hot path.
 *
 * Depends on:
 *  - AnimatorState (type only — written to via setGlyphState)
 *  - CanvasLifecycleManager (type only — reads glyphTransition, orchestrator)
 *  - PropSystem (type only — reads prevDarkMode)
 *  - EffectRendererManager (passed into FrameParameterBuilder.getFrameParams)
 *
 * Does NOT import AnimationEngine — keeps the dependency graph acyclic.
 */

import { FrameParameterBuilder } from "../frame-parameter-builder";
import { FrameBuilder } from "../frame-builder";
import type { AnimatorState } from "../../state/animator-state.svelte";
import type { CanvasLifecycleManager } from "../canvas-lifecycle-manager";
import type { PropSystem } from "./prop-system";
import type { AnimationEngineProps } from "../animation-engine.svelte";
import type { RenderFrameParams } from "../IAnimationRenderLoop";
import type { TrailSettings } from "../../domain/types/trail-types";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { EffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
import type { EffectRendererManager } from "../effect-renderer-manager";
import type { MandalaPathOptions } from "#lib/shared/mandala/services/types.js";
import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
import type { GridJoin } from "@tka/tka-types";
import {
  createLayerShiftPool,
  resolveAnimationGridJoin,
  shiftLayerProps,
  shiftPropState,
} from "../animation-grid-join";
import {
  GridJoinTween,
  gridJoinHandOffsets,
} from "#lib/shared/grid-join/grid-join-tween.js";
import { OrchestratorMotionSampleSource } from "../motion-sub-sampler";
import { PoseGlide } from "../pose-glide";

export class FrameSystem {
  readonly frameParameterBuilder = new FrameParameterBuilder();
  private readonly frameBuilder = new FrameBuilder();
  private readonly mandalaPathOptions: MandalaPathOptions = {
    pathShape: "arc",
    motionAware: false,
  };
  private readonly joinedLeftProp: PropState = {
    centerPathAngle: 0,
    staffRotationAngle: 0,
  };
  private readonly joinedRightProp: PropState = {
    centerPathAngle: 0,
    staffRotationAngle: 0,
  };
  private readonly layerShiftPool = createLayerShiftPool();
  /**
   * The slide between grid layouts. PlaybackSync starts it when the join
   * changes; every frame built while it runs places the hands part way.
   */
  readonly gridJoinTween = new GridJoinTween();
  private gridJoinTweenEnded: (() => void) | null = null;
  /**
   * The glide between a sequence and its transform. PlaybackSync starts it
   * when the host keeps the same `transitionKey` across the change, or per
   * hand when the host names `transitionHands`; frames built while it runs
   * blend the props from where they were drawn.
   */
  readonly poseGlide = new PoseGlide();
  /** Pure pose source for slow-frame trail sampling; reads the lifecycle
   *  orchestrator lazily so a sequence switch needs no re-wiring. */
  private readonly motionSampleSource = new OrchestratorMotionSampleSource(
    () => this.deps.lifecycleManager.orchestrator
  );

  constructor(
    private readonly state: AnimatorState,
    private readonly deps: {
      lifecycleManager: CanvasLifecycleManager;
      propSystem: PropSystem;
    }
  ) {}

  /**
   * Build the RenderFrameParams for the current frame.
   * Delegates to FrameParameterBuilder.getFrameParams() with engine-side deps
   * resolved through the constructor arguments.
   *
   * Callers pass effectsConfigState + effectRendererManager + settingsService
   * because these live on the engine (not on a lifecycle-manager getter).
   */
  buildFrameParams(
    props: AnimationEngineProps,
    buildDeps: {
      effectsConfigState: EffectsConfigState | null;
      effectRendererManager: EffectRendererManager;
      getVM: () => import("#lib/shared/animation-engine/state/animation-visibility-state.svelte.js").AnimationVisibilityStateManager;
    }
  ): RenderFrameParams {
    const params = this.frameParameterBuilder.getFrameParams(
      props,
      this.state,
      {
        prevDarkMode: this.deps.propSystem.prevDarkMode,
        prevHasFireTips: buildDeps.effectRendererManager.wasEnabled("fire"),
        prevHasCharcoalTips:
          buildDeps.effectRendererManager.wasEnabled("charcoal"),
        trailsSuppressedUntilTextureLoad:
          this.deps.propSystem.propTypeManager.trailsSuppressedUntilTextureLoad,
        effectsConfigState: buildDeps.effectsConfigState,
        settingsService: this.deps.lifecycleManager.settingsService,
        effectRendererManager: buildDeps.effectRendererManager,
        getVM: buildDeps.getVM,
      }
    );

    const vm = buildDeps.getVM();
    const pathPolicy = vm.getPathPolicy();
    this.mandalaPathOptions.pathShape = pathPolicy.pathShape;
    this.mandalaPathOptions.motionAware = pathPolicy.motionAwarePaths;
    params.mandalaVisible =
      props.mandalaVisibleOverride ?? this.state.visibilityState.mandala;
    params.mandalaStrokeWidth = props.mandalaStrokeWidthOverride;
    params.mandalaSteps = props.sequenceData?.steps ?? null;
    params.mandalaPathOptions = this.mandalaPathOptions;
    params.poseGlide = this.poseGlide.apply(
      params.props,
      performance.now(),
      !!props.sequenceData
    );
    params.poseGlideHands =
      params.poseGlide && this.poseGlide.perHand
        ? this.poseGlide.glidingHands
        : undefined;
    params.mandalaHandReveal = props.mandalaHandReveal ?? null;
    this.applyGridJoin(
      params,
      resolveAnimationGridJoin(props.sequenceData, props.gridMode)
    );
    if (this.motionSampleSource.isReady()) {
      this.motionSampleSource.setGridJoinOffsets(
        params.gridJoin || params.gridJoinSlide
          ? (params.gridJoinOffsets ?? null)
          : null
      );
      params.motionSampleSource = this.motionSampleSource;
    } else {
      params.motionSampleSource = undefined;
    }
    return params;
  }

  /** Called once, from a frame, when a grid layout slide finishes. */
  onGridJoinTweenEnd(handler: (() => void) | null): void {
    this.gridJoinTweenEnded = handler;
  }

  /**
   * Joined grids: each hand moves onto its own grid, set by the sequence's
   * join. Overlaid layers (tunnel copies, arrangement performers) move with
   * the hand they copy, so every performer's blue hand sits on blue's grid.
   * While a layout change slides, the hands sit where the slide has them,
   * even on the way back to one grid.
   */
  private applyGridJoin(
    params: RenderFrameParams,
    join: GridJoin | null
  ): void {
    params.gridJoin = join;
    let slide = this.gridJoinTween.sample(performance.now());
    if (slide && slide.t >= 1) {
      this.gridJoinTween.stop();
      slide = null;
      this.gridJoinTweenEnded?.();
    }
    const offsets = slide?.offsets ?? gridJoinHandOffsets(join);
    params.gridJoinOffsets = offsets;
    params.gridJoinSlide = slide;
    if (!join && !slide) return;

    const { leftProp, rightProp } = params.props;
    if (leftProp) {
      params.props.leftProp = shiftPropState(
        leftProp,
        offsets.left,
        this.joinedLeftProp
      );
    }
    if (rightProp) {
      params.props.rightProp = shiftPropState(
        rightProp,
        offsets.right,
        this.joinedRightProp
      );
    }
    // Trails, fire, LED and the other effects read the layers' tips off
    // `params.props.additionalLayers` after this, so they follow the copies.
    // The builder resets the array from the host's at the top of each frame.
    params.props.additionalLayers = shiftLayerProps(
      params.props.additionalLayers,
      offsets,
      this.layerShiftPool
    );
    // The mandala guide reads `gridJoinOffsets` and draws each hand's figure
    // on its own grid, sliding with the props, so it stays visible.
  }

  calculateBeatNumber(props: AnimationEngineProps): number {
    return this.frameBuilder.calculateBeatNumber(
      props.sequenceData ?? null,
      props.stepData ?? null
    );
  }

  calculateMusicalPosition(props: AnimationEngineProps): string | null {
    return this.frameBuilder.calculateMusicalPosition(
      props.sequenceData ?? null,
      props.stepData ?? null,
      this.deps.lifecycleManager.orchestrator ?? null
    );
  }

  /**
   * Sync the glyph transition service state into AnimatorState.
   *
   * Two call sites in the engine:
   *   1. update() — after glyphTransition.updateTarget() (immediately after the
   *      labels are recalculated so the component sees new values without waiting
   *      for the next animation tick).
   *   2. syncServiceState() — pull glyph state at the top of every update().
   *
   * Both sites call this method with no arguments; the method reads from the
   * lifecycle manager's glyphTransition getter each time it is invoked so it
   * always reflects the latest service state.
   */
  syncGlyphState(): void {
    const glyphTransition = this.deps.lifecycleManager.glyphTransition;
    if (!glyphTransition) return;
    const gs = glyphTransition.state;
    this.state.setGlyphState({
      displayedLetter: gs.displayedLetter,
      displayedStepNumber: gs.displayedStepNumber,
      displayedMusicalPosition: gs.displayedMusicalPosition,
      fadingOutLetter: gs.fadingOutLetter,
      fadingOutStepNumber: gs.fadingOutStepNumber,
      isNewLetter: gs.isNewLetter,
    });
  }

  enforceUnilateralConstraint(
    settings: TrailSettings,
    currentLeftPropType: string,
    currentRightPropType: string
  ): TrailSettings {
    return this.frameParameterBuilder.enforceUnilateralConstraint(
      settings,
      currentLeftPropType,
      currentRightPropType
    );
  }

  getSequenceContentHash(seq: SequenceData): string {
    return this.frameParameterBuilder.getSequenceContentHash(seq);
  }

  get lastSequenceContentHash(): string | null {
    return this.frameParameterBuilder.lastSequenceContentHash;
  }

  set lastSequenceContentHash(v: string | null) {
    this.frameParameterBuilder.lastSequenceContentHash = v;
  }

  resetHandPresenceCache(): void {
    this.frameParameterBuilder.resetHandPresenceCache();
  }
}
