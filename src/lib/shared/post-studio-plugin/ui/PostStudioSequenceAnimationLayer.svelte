<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import AnimatorCanvas from "#lib/shared/animation-engine/components/AnimatorCanvas.svelte";
  import SequenceProgressBar from "#lib/shared/animation-engine/components/layers/SequenceProgressBar.svelte";
  import {
    AnimationVisibilityStateManager,
    getAnimationVisibilityManager,
  } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { animationSettings } from "#lib/shared/animation-engine/state/animation-settings-state.svelte.js";
  import { createEffectsConfigState } from "#lib/shared/effects/state/effects-config-state.svelte.js";
  import { getEffectsConfigContext } from "#lib/shared/effects/state/effects-config-context.js";
  import { DEFAULT_EFFECTS_CONFIG } from "#lib/shared/effects/domain/defaults.js";
  import type {
    PostAnimationItem,
    PostMovesMode,
  } from "#lib/shared/post-studio-plugin/index.js";
  import { getViewerStudioSurfaces } from "#lib/shared/sequence-viewer/context/viewer-studio-surfaces-context.js";
  import { AnimationStateManager } from "#lib/shared/animation-engine/services/animation-state-manager.js";
  import { SequenceAnimationOrchestrator } from "#lib/shared/animation-engine/services/sequence-animation-orchestrator.js";
  import { getViewerAnimationPropConfig } from "#lib/shared/animation-engine/get-viewer-animation-prop-config.js";
  import PostStudioBreakdownMandala from "./PostStudioBreakdownMandala.svelte";
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { withSequenceJoinApplied } from "#lib/shared/grid-join/sequence-grid-join.js";
  import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    clampDisplayedBeatNumber,
    displayedBeatNumber,
  } from "#lib/shared/animation-engine/services/step-calculator.js";
  import { createStartPlacementFromBeatStart } from "#lib/shared/create/services/sequence-transforms.js";
  import {
    postAnimationEffectsConfig,
    postAnimationTrailSettings,
  } from "#lib/shared/media-composition/domain/post-animation-effects.svelte.js";
  import { sequenceArrowLayers } from "#lib/shared/media-composition/domain/sequence-frame.js";
  import {
    tunnelHookCopyOpacity,
    tunnelHookPanelOpacity,
    type TunnelHook,
    sampleEasing,
  } from "@austencloud/video-editor/core";
  import type { AdditionalLayerProps } from "#lib/shared/animation-engine/domain/types/trail-capture-types.js";
  import { DEFAULT_CONFIG } from "#lib/shared/sequence-viewer/tunnel/tunnel-config.js";
  import { buildTunnelLayers } from "#lib/shared/sequence-viewer/tunnel/tunnel-layer-builder.js";
  import { sampleTunnelPropsUnder } from "#lib/shared/sequence-viewer/tunnel/tunnel-prop-sampling.js";
  import type { SequenceFrame } from "@austencloud/video-editor/core";
  import { performerArrows } from "../performer-arrows";
  import {
    FRONT_PROP_COLORS,
    castPartDraw,
    followerPropColors,
    type CastPartDraw,
    type PostCastPart,
  } from "../tunnel-performers";
  import {
    SPLIT_ONE_CANVAS,
    splitFitScale,
    splitHandsGroups,
    splitMountSpan,
    splitMiddleRise,
    splitPose,
    splitSpreadOf,
    type PostAnimationSplit,
  } from "#lib/shared/media-composition/domain/post-animation-split.js";
  import {
    SPLIT_CAST_ONE_CANVAS,
    splitCastCanvases,
    splitCastGroups,
    splitCastLayout,
    splitCastPose,
    splitsByPerformer,
  } from "#lib/shared/media-composition/domain/post-animation-split-cast.js";
  import { splitClipSettings, type SplitHandCast } from "../split-hands-paint";
  import {
    panelLiftBar,
    panelLiftLayout,
    type PostPanelLift,
  } from "#lib/shared/media-composition/domain/post-panel-lift.js";
  import {
    barFillAt,
    type PostBarFill,
  } from "#lib/shared/media-composition/domain/post-bar-fill.js";
  import {
    canvasLookShare,
    postFrameLookScale,
    type LookSize,
  } from "../post-frame-look-scale";
  import PostStudioSplitHands, {
    type SplitCanvas,
  } from "./PostStudioSplitHands.svelte";

  let {
    sequence,
    sequencePosition,
    displayedBeatNumber: mappedBeatNumber,
    sequencePassIndex = 0,
    sequenceProgress,
    animationTimeSeconds,
    breakdownMotion = false,
    breakdownMode = "alternate",
    labelsPainted = false,
    playing,
    leftPropType,
    rightPropType,
    animationAppearance = null,
    tunnelHook = null,
    followerPositions = [],
    followerSequences = [],
    followerFrames = [],
    part = undefined,
    split = null,
    panelLift = null,
    barFill = null,
    clearGround = false,
    contentSeconds = undefined,
    chromeOpacity = 1,
    mandalaIn = 1,
    lookBlend,
    effectsIn = 1,
    ledFullBoxes = undefined,
  }: {
    sequence: SequenceData;
    sequencePosition: number;
    displayedBeatNumber?: number;
    sequencePassIndex?: number;
    sequenceProgress?: number;
    animationTimeSeconds?: number;
    breakdownMotion?: boolean;
    breakdownMode?: PostMovesMode;
    /**
     * The post paints the beat number, letter and element icon over this
     * layer, so the animator's own copies would show twice.
     */
    labelsPainted?: boolean;
    playing: boolean;
    leftPropType?: PropType;
    rightPropType?: PropType;
    animationAppearance?: PostAnimationItem["animationAppearance"] | null;
    /**
     * The clip's lifted panel: the canvas higher and smaller in its box, the
     * step number in the box's corner and the strip on its top edge, by the
     * clip's content time. Absent keeps the app's own layout.
     */
    panelLift?: PostPanelLift | null;
    /**
     * The bar fills once across these content times instead of once per
     * sequence pass. Absent keeps the pass.
     */
    barFill?: PostBarFill | null;
    /**
     * Nothing is drawn behind the animation, so whatever is under the clip
     * shows around its grid and props.
     */
    clearGround?: boolean;
    /** The opening hook: extra performers around the sequence, leaving as it settles. */
    tunnelHook?: { hook: TunnelHook; progress: number } | null;
    /**
     * A staggered tunnel's other performers: where each is in the sequence,
     * on the engine's count, drawn with the red/blue pair on one canvas.
     */
    followerPositions?: readonly number[];
    /**
     * Each of those performers' own sequence, when it is not the red/blue
     * one's (a partner facing the other way); null while they build.
     */
    followerSequences?: readonly SequenceData[] | null;
    /**
     * Those performers' frames, when this layer draws arrows: each one's
     * arrows in its own colors over the red/blue pair's.
     */
    followerFrames?: readonly SequenceFrame[];
    /**
     * Only part of the cast draws: one performer, one hand, or one hand of
     * one performer. Absent draws everyone.
     */
    part?: PostCastPart;
    /**
     * The clip's split: partway through, the canvas parts into a left hand's
     * canvas and a right hand's, or into its performers' and then their
     * hands'. Ignored while `part.hand` is set.
     */
    split?: PostAnimationSplit | null;
    /** The clip's content time, its keyframes' clock, which the split reads. */
    contentSeconds?: number;
    /** Grid, glyph, step number and progress strip: 0 during the hook, 1 once they have faded in. */
    chromeOpacity?: number;
    /**
     * The mandala coming in as the tunnel hands over, 0 to 1, when the
     * tunnel hides it and the animation shows it.
     */
    mandalaIn?: number;
    /**
     * Set while this animation is the surface its picture-in-picture square
     * will draw on: how far it has turned to the square's look, 0 to 1. Its
     * glow, trails and mandala fade out and the square's arrows fade in.
     */
    lookBlend?: number;
    /** A square's own glow and effects fading in after a hand-off, 0 to 1. */
    effectsIn?: number;
    /**
     * The boxes the post's animation clips rest in. The largest is full size;
     * a smaller canvas glows smaller, in step with its grid. Without them the
     * light keeps the post frame's size.
     */
    ledFullBoxes?: readonly LookSize[];
  } = $props();

  const inheritedVisibility = getAnimationVisibilityManager();
  let inheritedProgressBar = $state(
    inheritedVisibility.getVisibility("progressBar")
  );
  function syncProgressVisibility(): void {
    inheritedProgressBar = inheritedVisibility.getVisibility("progressBar");
  }
  inheritedVisibility.registerObserver(syncProgressVisibility);
  onDestroy(() =>
    inheritedVisibility.unregisterObserver(syncProgressVisibility)
  );
  const progressVisible = $derived(
    animationAppearance?.progressBar ?? inheritedProgressBar
  );

  const itemVisibility = new AnimationVisibilityStateManager({
    ephemeral: true,
  });
  if (animationAppearance) {
    itemVisibility.updateSettings({
      ...inheritedVisibility.getSettings(),
      wordHeader: false,
      darkMode: true,
      ...animationAppearance,
      effortCurve: animationAppearance.effortCurve ?? null,
    });
  }
  // Every performer in the tunnel moves like the front pair: on the clip's own
  // Effort and paths when it has an Appearance, else the app's. The managers
  // are plain objects, so their changes are counted here for the samples
  // below to follow, paused or playing.
  let motionRevision = $state(0);
  const countMotionChange = () => motionRevision++;
  itemVisibility.registerObserver(countMotionChange);
  inheritedVisibility.registerObserver(countMotionChange);
  onDestroy(() => {
    itemVisibility.unregisterObserver(countMotionChange);
    inheritedVisibility.unregisterObserver(countMotionChange);
  });
  function sampleFollower(
    copy: SequenceData,
    position: number
  ): { left: PropState; right: PropState } {
    void motionRevision;
    return sampleTunnelPropsUnder(
      copy,
      position,
      animationAppearance ? itemVisibility : inheritedVisibility
    );
  }
  const inheritedEffects = getEffectsConfigContext();
  const initialEffects = inheritedEffects?.snapshot() ?? DEFAULT_EFFECTS_CONFIG;
  const itemEffects = createEffectsConfigState(initialEffects, {
    persist: false,
  });
  let itemTrailSettings = $state(animationSettings.snapshot().trail);
  $effect(() => {
    const appearance = animationAppearance;
    if (!appearance) return;
    untrack(() => {
      itemVisibility.updateSettings({
        ...inheritedVisibility.getSettings(),
        wordHeader: false,
        darkMode: true,
        ...appearance,
        // A clip that drops its measured curve goes back to its preset.
        effortCurve: appearance.effortCurve ?? null,
      });
      const effectConfig = postAnimationEffectsConfig(
        appearance,
        initialEffects
      );
      itemTrailSettings = postAnimationTrailSettings(
        animationSettings.snapshot().trail,
        effectConfig,
        appearance.trail
      );
      itemEffects.replace(effectConfig);
    });
  });

  const propConfig = $derived.by(() => {
    const inherited = getViewerAnimationPropConfig();
    return {
      leftPropType:
        animationAppearance?.propType ?? leftPropType ?? inherited.leftPropType,
      rightPropType:
        animationAppearance?.propType ??
        rightPropType ??
        inherited.rightPropType,
    };
  });
  const stateManager = new AnimationStateManager();
  const orchestrator = new SequenceAnimationOrchestrator(
    stateManager,
    () => propConfig
  );
  $effect(() => {
    const scoped = !!animationAppearance;
    untrack(() =>
      orchestrator.setVisibilityManager(
        scoped ? itemVisibility : getAnimationVisibilityManager()
      )
    );
  });
  const shared = getViewerStudioSurfaces();
  const owner = {};
  // The LED glow is judged at one post size; the frame says how far this one
  // is from it, and this clip's box how much smaller than full it is drawn.
  let frameLook = $state<{ scale: number; frame: LookSize } | undefined>(
    undefined
  );
  let layerWidth = $state(0);
  let layerHeight = $state(0);
  const ledLookScale = $derived(
    frameLook === undefined
      ? undefined
      : frameLook.scale *
          (ledFullBoxes
            ? canvasLookShare(
                { width: layerWidth, height: layerHeight },
                frameLook.frame,
                ledFullBoxes
              )
            : 1)
  );

  function destination(
    node: HTMLElement,
    appearance: PostAnimationItem["animationAppearance"] | null
  ) {
    const connect = (
      current: PostAnimationItem["animationAppearance"] | null
    ) =>
      breakdownMotion || current
        ? undefined
        : shared?.requestCanvas(owner, node, () => ({
            sequence,
            position: sequencePosition,
            playing,
            left: leftProp,
            right: rightProp,
            step: stepData,
            leftPropType,
            rightPropType,
            labelsPainted,
            ledLookScale,
          }));
    let release = connect(appearance);
    return {
      update(current: PostAnimationItem["animationAppearance"] | null) {
        release?.();
        release = connect(current);
      },
      destroy() {
        release?.();
      },
    };
  }
  let initializedSequence = $state.raw<SequenceData | null>(null);
  let leftProp = $state<PropState | null>(null);
  let rightProp = $state<PropState | null>(null);

  const showMandala = $derived(
    breakdownMotion &&
      (breakdownMode === "mandala" ||
        (breakdownMode === "alternate" && sequencePassIndex % 2 === 1))
  );
  const beatNumber = $derived(
    clampDisplayedBeatNumber(
      mappedBeatNumber ?? displayedBeatNumber(sequencePosition, false),
      sequence.steps.length
    )
  );
  const openingPose = $derived(
    sequence.startPlacement ??
      sequence.startingPlacement ??
      (sequence.steps[0]
        ? createStartPlacementFromBeatStart(sequence.steps[0])
        : null)
  );
  const stepData = $derived(
    beatNumber < 1
      ? openingPose
      : (sequence.steps[Math.min(beatNumber - 1, sequence.steps.length - 1)] ??
          null)
  );
  const startData = $derived(
    beatNumber <= 1
      ? openingPose
      : (sequence.steps[beatNumber - 2] ?? openingPose)
  );
  const motionProgress = $derived(
    beatNumber < 1
      ? null
      : Math.max(0, Math.min(1, sequencePosition - beatNumber))
  );
  const arrowLayers = $derived(
    sequenceArrowLayers(
      {
        phase: beatNumber < 1 ? "opening" : "moving",
        move: beatNumber,
        moveProgress: motionProgress ?? 0,
        pass: sequencePassIndex,
      },
      sequence.steps.length
    )
  );
  // An animation handing off to its square keeps the arrows mounted, unseen,
  // so they are ready the moment they start to show.
  const arrowsMounted = $derived(breakdownMotion || lookBlend !== undefined);
  const arrowShare = $derived(breakdownMotion ? 1 : (lookBlend ?? 0));
  const previousArrowData = $derived(
    arrowLayers.previousMove === null
      ? null
      : (sequence.steps[arrowLayers.previousMove - 1] ?? null)
  );

  // The arrow overlays and breakdown pictures draw on the same joined grids as
  // the animation below them, so they take the sequence's join (display only).
  const joinedStepData = $derived(withSequenceJoinApplied(sequence, stepData));
  const joinedStartData = $derived(
    withSequenceJoinApplied(sequence, startData)
  );
  const joinedPreviousArrowData = $derived(
    withSequenceJoinApplied(sequence, previousArrowData)
  );

  $effect(() => {
    const target = sequence;
    initializedSequence = untrack(() =>
      orchestrator.initializeWithDomainData(target) ? target : null
    );
  });

  $effect(() => {
    const config = propConfig;
    if (initializedSequence !== sequence) return;
    untrack(() => {
      orchestrator.updatePropTypes(config.leftPropType, config.rightPropType);
      orchestrator.calculateState(sequencePosition);
      leftProp = stateManager.getLeftPropState();
      rightProp = stateManager.getRightPropState();
    });
  });

  $effect(() => {
    const position = sequencePosition;
    // Recalculate prop motion when this item's effort or path settings change
    // while the preview is paused at the same beat.
    void animationAppearance;
    if (initializedSequence !== sequence) return;
    untrack(() => {
      orchestrator.calculateState(position);
      leftProp = stateManager.getLeftPropState();
      rightProp = stateManager.getRightPropState();
    });
  });

  // The hook's extra performers: the sequence under each tunnel arm's
  // transform, built once per sequence and arm layout, then sampled at the
  // layer's own position so they run in lockstep with the red/blue pair.
  /** The hook's extra performers still loading their prop artwork. */
  let hookTexturesPending = $state(false);
  let hookCopies = $state.raw<SequenceData[]>([]);
  $effect(() => {
    const hook = tunnelHook?.hook;
    const target = sequence;
    if (!hook) {
      hookCopies = [];
      hookTexturesPending = false;
      return;
    }
    hookCopies = [];
    hookTexturesPending = true;
    let cancelled = false;
    void buildTunnelLayers(target, {
      ...DEFAULT_CONFIG,
      fold: hook.fold,
      mirror: hook.mirror,
    }).then((built) => {
      if (!cancelled) hookCopies = built;
    });
    return () => {
      cancelled = true;
    };
  });
  const hookLayers = $derived.by((): AdditionalLayerProps[] => {
    if (!tunnelHook || hookCopies.length === 0) return [];
    const progress = tunnelHook.progress;
    return hookCopies.map((copy, index) => {
      const props = sampleFollower(copy, sequencePosition);
      return {
        leftProp: props.left,
        rightProp: props.right,
        opacity: tunnelHookCopyOpacity(progress, index, hookCopies.length),
        leftPropType: propConfig.leftPropType,
        rightPropType: propConfig.rightPropType,
      };
    });
  });

  // Part of the cast: who draws. Without a part everyone does, and nothing
  // below changes. The engine only draws a layer's hand while the canvas's own
  // prop on that side is there, so one performer on their own, a follower
  // too, draws as the canvas's own pair, in their own tunnel colours.
  const draw = $derived(castPartDraw(part, followerPositions.length));
  /** The follower drawn as the canvas's own pair, by index; null for the front. */
  const promoted = $derived(
    draw.primary !== null && draw.primary > 0 ? draw.primary - 1 : null
  );
  const promotedProps = $derived(
    promoted === null
      ? null
      : sampleFollower(
          followerSequences?.[promoted] ?? sequence,
          followerPositions[promoted]!
        )
  );
  /** The front's own pair, nulled per hand; nobody when another performer draws. */
  const frontLeftProp = $derived(
    draw.primary === 0 && draw.primaryHands.left ? leftProp : null
  );
  const frontRightProp = $derived(
    draw.primary === 0 && draw.primaryHands.right ? rightProp : null
  );
  const canvasLeftProp = $derived(
    promotedProps
      ? draw.primaryHands.left
        ? promotedProps.left
        : null
      : frontLeftProp
  );
  const canvasRightProp = $derived(
    promotedProps
      ? draw.primaryHands.right
        ? promotedProps.right
        : null
      : frontRightProp
  );
  // A hand-only part still passes every follower's layer, so each keeps the
  // colour of its place out of the layer count.
  const followerLayers = $derived(
    followerPositions.length > 0 && draw.followers.length > 0
      ? followerPositions.map((position, index): AdditionalLayerProps => {
          const props = sampleFollower(
            followerSequences?.[index] ?? sequence,
            position
          );
          const hands = draw.followers[index]!;
          return {
            leftProp: hands.left ? props.left : null,
            rightProp: hands.right ? props.right : null,
            leftPropType: propConfig.leftPropType,
            rightPropType: propConfig.rightPropType,
          };
        })
      : []
  );
  const followerArrows = $derived(
    arrowsMounted && followerSequences
      ? followerFrames.map((frame, index) => ({
          ...performerArrows(followerSequences[index] ?? sequence, frame),
          ...followerPropColors(index, followerFrames.length),
        }))
      : []
  );
  // With performers behind, the front one is the tunnel's red and blue, not
  // the viewer's own prop colors.
  const tunnelFront = $derived(followerPositions.length > 0);
  /** The canvas's own pair's colours: the front's, or the promoted follower's. */
  const canvasPropColors = $derived(
    promoted !== null
      ? followerPropColors(promoted, followerPositions.length)
      : tunnelFront
        ? FRONT_PROP_COLORS
        : undefined
  );
  const frontArrowColors = $derived(
    tunnelFront ? FRONT_PROP_COLORS : { left: undefined, right: undefined }
  );
  const extraLayers = $derived(
    followerLayers.length === 0
      ? hookLayers
      : [...hookLayers, ...followerLayers]
  );
  /**
   * The engine counts every extra layer as requested but only loads one that
   * has a prop to draw, so a follower hidden whole never loads. The status has
   * settled once every layer that draws something has its artwork.
   */
  const drawnExtraLayers = $derived(
    extraLayers.filter((layer) => layer.leftProp || layer.rightProp).length
  );
  // Split hands. A clip already drawing one hand, the breakdown square and
  // the breakdown mandala keep their single picture.
  const activeSplit = $derived(
    split && !part?.hand && !breakdownMotion && !showMandala ? split : null
  );
  // The stage's size: a split without its own size fits each grid in its
  // half of this box.
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  const splitFallbackScale = $derived(
    splitFitScale(stageWidth, stageHeight, sequence.gridMode)
  );
  // The lifted panel. Its layout is a function of the clip's content time
  // alone, so scrubbing, playing backwards and the export all agree, and it
  // places by transform only: nothing is laid out again while it moves.
  let barHeight = $state(0);
  const lift = $derived(
    panelLift && !breakdownMotion && !showMandala ? panelLift : null
  );
  const liftLayout = $derived(
    panelLiftLayout(
      { width: stageWidth, height: stageHeight + barHeight, barHeight },
      lift,
      contentSeconds ?? Number.NaN
    )
  );
  const lifting = $derived(liftLayout.amount > 0);
  // The bar never rides the lift's moves: it fades where it sits and comes
  // back where the move lands (see `panelLiftBar`).
  const liftBar = $derived(panelLiftBar(lift, contentSeconds ?? Number.NaN));
  const barOpacity = $derived(chromeOpacity * liftBar.opacity);
  // The bar: once per pass, or once across the clip's fill times.
  const barProgress = $derived(
    barFill && contentSeconds !== undefined
      ? barFillAt(barFill, contentSeconds)
      : sequenceProgress
  );
  // A tunnel splitting by performer: where its people and their hands go, and
  // how far along each is. A clip drawing one performer splits its hands.
  const splitPerformers = $derived(
    part?.performer === undefined ? 1 + followerPositions.length : 1
  );
  const castLayout = $derived(
    activeSplit && splitsByPerformer(activeSplit, splitPerformers)
      ? splitCastLayout(activeSplit, splitPerformers, {
          width: stageWidth,
          height: stageHeight,
          canvasY: liftLayout.canvas.y,
          canvasSize: liftLayout.canvas.size,
          gridMode: sequence.gridMode,
        })
      : null
  );
  const castShown = $derived(
    activeSplit && castLayout && contentSeconds !== undefined
      ? splitCastPose(activeSplit, castLayout, contentSeconds)
      : SPLIT_CAST_ONE_CANVAS
  );
  const splitShown = $derived(
    castLayout
      ? castShown.people
      : activeSplit && contentSeconds !== undefined
        ? splitPose(activeSplit, contentSeconds, splitFallbackScale)
        : SPLIT_ONE_CANVAS
  );
  // Three across: the single canvas stays, whole, and shrinks to the middle's
  // size while the hands, or the people, peel out. With hands beside it, it
  // shrinks toward its top grid point; with people, only once their hands
  // come out under them.
  const splitThree = $derived(Boolean(activeSplit?.three));
  const middleRise = $derived(
    splitThree && splitShown.middle !== 1
      ? splitMiddleRise(
          splitShown.middle,
          liftLayout.canvas.size,
          sequence.gridMode
        ) * (castLayout ? castShown.rise : 1)
      : 0
  );
  /** Whether the canvas is moved from where the app puts it. */
  const canvasMoved = $derived(lifting || splitShown.middle !== 1);
  /**
   * Where the split parts from, as box shares: the lifted canvas, or the
   * middle canvas when three across. Its scale is the lift's alone: every
   * canvas's size is against the single canvas before the middle shrinks.
   */
  const splitLift = $derived(
    (lifting || splitThree) && stageWidth > 0 && stageHeight > 0
      ? {
          x: liftLayout.canvas.x / stageWidth,
          y: (liftLayout.canvas.y - middleRise) / stageHeight,
          scale: liftLayout.canvas.scale,
        }
      : null
  );
  let splitReady = $state(false);
  /** One of the split's canvases: the props a part of the cast draws. */
  function handCast(drawn: CastPartDraw): SplitHandCast {
    const index =
      drawn.primary !== null && drawn.primary > 0 ? drawn.primary - 1 : null;
    const pair =
      index !== null
        ? sampleFollower(
            followerSequences?.[index] ?? sequence,
            followerPositions[index]!
          )
        : drawn.primary === 0
          ? { left: leftProp, right: rightProp }
          : { left: null, right: null };
    return {
      left: drawn.primaryHands.left ? pair.left : null,
      right: drawn.primaryHands.right ? pair.right : null,
      colors:
        index !== null
          ? followerPropColors(index, followerPositions.length)
          : followerPositions.length > 0
            ? FRONT_PROP_COLORS
            : undefined,
      layers:
        drawn.followers.length > 0
          ? followerPositions.map((position, i): AdditionalLayerProps => {
              const props = sampleFollower(
                followerSequences?.[i] ?? sequence,
                position
              );
              const hands = drawn.followers[i]!;
              return {
                leftProp: hands.left ? props.left : null,
                rightProp: hands.right ? props.right : null,
                leftPropType: propConfig.leftPropType,
                rightPropType: propConfig.rightPropType,
              };
            })
          : [],
    };
  }
  // The extra animators are mounted only around the split, from a little
  // before it first moves, so the rest of the clip runs one animator and the
  // hit never waits on them starting.
  const splitCanvases = $derived.by((): SplitCanvas[] => {
    if (!activeSplit || contentSeconds === undefined) return [];
    const count = followerPositions.length;
    if (castLayout)
      return splitCastCanvases(
        activeSplit,
        splitPerformers,
        contentSeconds
      ).map(({ key, performer, hand }) => ({
        key,
        hand,
        cast: handCast(
          castPartDraw({ performer, ...(hand ? { hand } : {}) }, count)
        ),
        // A back performer's canvas plays that performer's own sequence, at
        // their own place in it: its trails, mandala and path lines read it.
        own:
          performer > 0
            ? {
                sequenceData: followerSequences?.[performer - 1] ?? sequence,
                currentStep: followerPositions[performer - 1]!,
                stepData: null,
              }
            : undefined,
      }));
    const span = splitMountSpan(activeSplit);
    if (contentSeconds < span.start || contentSeconds >= span.end) return [];
    return (["left", "right"] as const).map((hand) => ({
      key: hand,
      hand,
      cast: handCast(castPartDraw({ ...part, hand }, count)),
    }));
  });
  const splitMounted = $derived(splitCanvases.length > 0);
  /** Where every canvas of the split is now, in a box of a given size. */
  const splitGroups = $derived.by(() => {
    const lifted = splitLift;
    if (castLayout) {
      const layout = castLayout;
      const pose = castShown;
      return (width: number, height: number) =>
        splitCastGroups(pose, layout, width, height, lifted);
    }
    const pose = splitShown;
    const spread = activeSplit ? splitSpreadOf(activeSplit) : undefined;
    return (width: number, height: number) =>
      splitHandsGroups(pose, spread, width, height, lifted);
  });
  /** What the split's animators share with the single canvas. */
  const splitCanvasProps = $derived({
    ...splitClipSettings(animationAppearance, {
      visibility: itemVisibility,
      effects: itemEffects,
      trail: itemTrailSettings,
    }),
    chromeOpacity,
    gridMode: sequence.gridMode ?? null,
    letter: stepData?.letter ?? null,
    stepData,
    sequenceData: sequence,
    currentStep: sequencePosition,
    isPlaying: playing,
    leftPropType: animationAppearance?.propType ?? leftPropType,
    rightPropType: animationAppearance?.propType ?? rightPropType,
    word: null,
    ledLookScale,
    virtualTime:
      animationTimeSeconds === undefined
        ? undefined
        : animationTimeSeconds * 1000,
  });

  /** Extra performers still loading their prop artwork; an export waits for them. */
  const extrasPending = $derived(
    (splitMounted && splitShown.show > 0 && !splitReady) ||
      (Boolean(tunnelHook) && hookCopies.length === 0) ||
      ((followerLayers.length > 0 || promoted !== null) &&
        followerSequences === null) ||
      ((Boolean(tunnelHook) || followerLayers.length > 0) &&
        hookTexturesPending)
  );

  // The tunnel carries none of the canvas's notation. The overlay is hidden
  // under it anyway, but its labels kept following the tunnel's own beats,
  // so the last one (the 16) was still cross-fading out as the overlay faded
  // in at the hand-off. Unmounted until the tunnel ends, the letter and the
  // number come back on beat 1 at once, under the overlay's own fade.
  // They come back a frame after the tunnel ends: the canvas engine takes
  // the new beat in its own props effect, so a label mounted on the hand-off
  // flush itself still read the tunnel's 16 and cross-faded it into the 1.
  // The overlay is still fully faded out during that frame.
  let tunnelNotationReleased = $state(true);
  $effect(() => {
    if (tunnelHook) {
      tunnelNotationReleased = false;
      return;
    }
    if (untrack(() => tunnelNotationReleased)) return;
    const frame = requestAnimationFrame(() => (tunnelNotationReleased = true));
    return () => cancelAnimationFrame(frame);
  });
  const tunnelNotationHidden = $derived(
    Boolean(tunnelHook) || !tunnelNotationReleased
  );

  // With footage behind the tunnel, the panel stays clear while the canvas
  // moves and fills in once it has settled into its box. A clip with a
  // see-through ground never fills in.
  const panelAlpha = $derived(
    clearGround ? 0 : tunnelHookPanelOpacity(tunnelHook, sampleEasing)
  );
</script>

<div
  class="animation-layer"
  bind:clientWidth={layerWidth}
  bind:clientHeight={layerHeight}
  class:light={animationAppearance?.darkMode === false}
  class:see-through={panelAlpha < 1}
  style:--panel-alpha={panelAlpha < 1 ? panelAlpha : undefined}
  class:turning={!breakdownMotion && (lookBlend ?? 0) > 0}
  style:--look-out={!breakdownMotion && (lookBlend ?? 0) > 0
    ? 1 - lookBlend!
    : undefined}
  class:effects-in={effectsIn < 1}
  style:--effects-in={effectsIn < 1 ? effectsIn : undefined}
  class:mandala-in={mandalaIn < 1}
  style:--mandala-in={mandalaIn < 1 ? mandalaIn : undefined}
  data-studio-animation-destination
  data-studio-animation-mode={showMandala ? "mandala" : "pictograph"}
  data-sequence-position={sequencePosition}
  data-sequence-pass-index={sequencePassIndex}
  data-sequence-progress-visible={progressVisible}
  data-ground={clearGround ? "clear" : undefined}
  data-sequence-progress-dark={animationAppearance?.darkMode ?? true}
  data-tunnel-hook-pending={extrasPending}
  data-performers={1 + followerLayers.length}
  class:lifted={lift !== null}
  class:three={splitThree}
  data-panel-lift={lift ? liftLayout.amount : undefined}
>
  <div
    class="animation-stage"
    class:splitting={splitShown.show > 0 && !splitThree}
    style:--split-single={splitShown.show > 0 && !splitThree
      ? 1 - splitShown.show
      : undefined}
    bind:clientWidth={stageWidth}
    bind:clientHeight={stageHeight}
    use:postFrameLookScale={(scale, frame) => (frameLook = { scale, frame })}
  >
    <!-- The canvas and everything drawn over it: the lifted panel moves and
         scales this one box, and shifts the step number inside it. -->
    <div
      class="stage-canvas"
      class:lifting
      style:transform={canvasMoved
        ? `translate(0px, ${liftLayout.canvas.offsetY - middleRise}px) scale(${liftLayout.canvas.scale * splitShown.middle})`
        : undefined}
      style:--lift-step-x={lifting
        ? `${liftLayout.step.sceneShiftX}px`
        : undefined}
      style:--lift-step-y={lifting
        ? `${liftLayout.step.sceneShiftY}px`
        : undefined}
      use:destination={animationAppearance}
    >
      {#if showMandala}
        <PostStudioBreakdownMandala
          {sequence}
          {sequencePosition}
          leftPropType={animationAppearance?.propType ?? leftPropType}
          rightPropType={animationAppearance?.propType ?? rightPropType}
          darkMode={animationAppearance?.darkMode ?? true}
        />
      {:else if animationAppearance}
        <!-- One surface for the animation and the square it hands off to: the
         square changes the look of this canvas instead of starting its own. -->
        <div
          class="pictograph-motion"
          data-pictograph-motion={arrowsMounted && arrowShare > 0 && stepData
            ? ""
            : undefined}
        >
          {#key animationAppearance.propType}
            <AnimatorCanvas
              leftProp={canvasLeftProp}
              rightProp={canvasRightProp}
              additionalLayers={extraLayers}
              primaryPropColors={canvasPropColors}
              onAdditionalLayerTextureStatusChange={(status) =>
                (hookTexturesPending =
                  (Boolean(tunnelHook) || followerLayers.length > 0) &&
                  (status.requested === 0 ||
                    status.loaded <
                      Math.min(status.requested, drawnExtraLayers)))}
              gridVisible={animationAppearance.gridMode !== "none"}
              {chromeOpacity}
              gridMode={sequence.gridMode ?? null}
              letter={stepData?.letter ?? null}
              {stepData}
              sequenceData={sequence}
              currentStep={sequencePosition}
              isPlaying={playing}
              leftPropType={animationAppearance.propType ?? leftPropType}
              rightPropType={animationAppearance.propType ?? rightPropType}
              word={sequence.word}
              previewDarkMode={animationAppearance.darkMode ?? true}
              mandalaStrokeWidthOverride={animationAppearance.mandalaThickness}
              hideProgressBar
              hideTkaGlyph={tunnelNotationHidden}
              hideStepNumbers={tunnelNotationHidden}
              hideHeader={animationAppearance.wordHeader !== true}
              {ledLookScale}
              visibilityManagerOverride={itemVisibility}
              effectsConfigState={itemEffects}
              trailSettings={itemTrailSettings}
              fillContainer
              virtualTime={animationTimeSeconds === undefined
                ? undefined
                : animationTimeSeconds * 1000}
            />
          {/key}
          {#if arrowsMounted && stepData}
            <div
              class="arrow-overlay"
              class:unseen={arrowShare <= 0}
              style:opacity={arrowShare < 1 ? arrowShare : undefined}
            >
              <PictographContainer
                pictographData={joinedStepData}
                motionStartData={joinedStartData}
                {motionProgress}
                arrowOpacity={arrowLayers.currentOpacity}
                leftPropTypeOverride={animationAppearance.propType ??
                  leftPropType}
                rightPropTypeOverride={animationAppearance.propType ??
                  rightPropType}
                leftColorOverride={frontArrowColors.left}
                rightColorOverride={frontArrowColors.right}
                disableTransitions
                darkMode={animationAppearance.darkMode ?? true}
                transparentBackground
                showProps={false}
                showGrid={false}
                showTKA={false}
                showTnD={false}
                showElemental={false}
                showPropTnD={false}
                showPlacements={false}
                showHandColorKey={false}
                showReversals={false}
                showNonRadialPoints={false}
                showHandPoints={false}
                stepNumberOverride={false}
              />
            </div>
            <div
              class="outgoing-arrows"
              class:unseen={arrowShare <= 0}
              style:opacity={arrowLayers.previousOpacity * arrowShare}
              data-pictograph-capture-required={arrowShare > 0 &&
                arrowLayers.previousOpacity > 0}
              aria-hidden="true"
            >
              <PictographContainer
                pictographData={joinedPreviousArrowData}
                leftPropTypeOverride={animationAppearance.propType ??
                  leftPropType}
                rightPropTypeOverride={animationAppearance.propType ??
                  rightPropType}
                leftColorOverride={frontArrowColors.left}
                rightColorOverride={frontArrowColors.right}
                disableTransitions
                darkMode={animationAppearance.darkMode ?? true}
                transparentBackground
                showProps={false}
                showGrid={false}
                showTKA={false}
                showTnD={false}
                showElemental={false}
                showPropTnD={false}
                showPlacements={false}
                showHandColorKey={false}
                showReversals={false}
                showNonRadialPoints={false}
                showHandPoints={false}
                stepNumberOverride={false}
              />
            </div>
            {#each followerArrows as arrows, index (index)}
              {@const propType = animationAppearance.propType}
              <div
                class="arrow-overlay"
                class:unseen={arrowShare <= 0}
                style:opacity={arrowShare < 1 ? arrowShare : undefined}
                aria-hidden="true"
              >
                <PictographContainer
                  pictographData={arrows.step}
                  motionStartData={arrows.start}
                  motionProgress={arrows.progress}
                  arrowOpacity={arrows.opacity}
                  leftPropTypeOverride={propType ?? leftPropType}
                  rightPropTypeOverride={propType ?? rightPropType}
                  leftColorOverride={arrows.left}
                  rightColorOverride={arrows.right}
                  disableTransitions
                  darkMode={animationAppearance.darkMode ?? true}
                  transparentBackground
                  showProps={false}
                  showGrid={false}
                  showTKA={false}
                  showTnD={false}
                  showElemental={false}
                  showPropTnD={false}
                  showPlacements={false}
                  showHandColorKey={false}
                  showReversals={false}
                  showNonRadialPoints={false}
                  showHandPoints={false}
                  stepNumberOverride={false}
                />
              </div>
              <div
                class="outgoing-arrows"
                class:unseen={arrowShare <= 0}
                style:opacity={arrows.previousOpacity * arrowShare}
                aria-hidden="true"
              >
                <PictographContainer
                  pictographData={arrows.previous}
                  leftPropTypeOverride={propType ?? leftPropType}
                  rightPropTypeOverride={propType ?? rightPropType}
                  leftColorOverride={arrows.left}
                  rightColorOverride={arrows.right}
                  disableTransitions
                  darkMode={animationAppearance.darkMode ?? true}
                  transparentBackground
                  showProps={false}
                  showGrid={false}
                  showTKA={false}
                  showTnD={false}
                  showElemental={false}
                  showPropTnD={false}
                  showPlacements={false}
                  showHandColorKey={false}
                  showReversals={false}
                  showNonRadialPoints={false}
                  showHandPoints={false}
                  stepNumberOverride={false}
                />
              </div>
            {/each}
          {/if}
        </div>
      {:else if breakdownMotion && stepData}
        <div class="pictograph-motion" data-pictograph-motion>
          <div>
            <PictographContainer
              pictographData={joinedStepData}
              motionStartData={joinedStartData}
              {motionProgress}
              arrowOpacity={arrowLayers.currentOpacity}
              leftPropTypeOverride={leftPropType}
              rightPropTypeOverride={rightPropType}
              disableTransitions
              darkMode
              transparentBackground={false}
              showProps
              showGrid
              showTKA={false}
              showTnD={false}
              showElemental={false}
              showPropTnD={false}
              showPlacements={false}
              showHandColorKey={false}
              showReversals={false}
              showNonRadialPoints={false}
              showHandPoints={false}
              stepNumberOverride={false}
            />
          </div>
          <div
            class="outgoing-arrows"
            style:opacity={arrowLayers.previousOpacity}
            data-pictograph-capture-required={arrowLayers.previousOpacity > 0}
            aria-hidden="true"
          >
            <PictographContainer
              pictographData={joinedPreviousArrowData}
              leftPropTypeOverride={leftPropType}
              rightPropTypeOverride={rightPropType}
              disableTransitions
              darkMode
              transparentBackground
              showProps={false}
              showGrid={false}
              showTKA={false}
              showTnD={false}
              showElemental={false}
              showPropTnD={false}
              showPlacements={false}
              showHandColorKey={false}
              showReversals={false}
              showNonRadialPoints={false}
              showHandPoints={false}
              stepNumberOverride={false}
            />
          </div>
        </div>
      {:else if !breakdownMotion && !shared?.ownsCanvas(owner)}
        <AnimatorCanvas
          leftProp={frontLeftProp}
          rightProp={frontRightProp}
          additionalLayers={hookLayers}
          onAdditionalLayerTextureStatusChange={(status) =>
            (hookTexturesPending =
              Boolean(tunnelHook) &&
              (status.requested === 0 || status.loaded < status.requested))}
          gridVisible
          {chromeOpacity}
          gridMode={sequence.gridMode ?? null}
          letter={stepData?.letter ?? null}
          {stepData}
          sequenceData={sequence}
          currentStep={sequencePosition}
          isPlaying={playing}
          {leftPropType}
          {rightPropType}
          word={null}
          previewDarkMode
          hideProgressBar
          hideHeader
          hideTkaGlyph={labelsPainted || tunnelNotationHidden}
          hideStepNumbers={labelsPainted || tunnelNotationHidden}
          hideElementalGlyph={labelsPainted}
          {ledLookScale}
          fillContainer
          virtualTime={animationTimeSeconds === undefined
            ? undefined
            : animationTimeSeconds * 1000}
        />
      {/if}
    </div>
    {#if splitMounted}
      <PostStudioSplitHands
        canvases={splitCanvases}
        groupsIn={splitGroups}
        canvas={splitCanvasProps}
        onReadyChange={(ready) => (splitReady = ready)}
      />
    {/if}
  </div>
  <div
    class="sequence-progress"
    style:opacity={barOpacity < 1 ? barOpacity : undefined}
    style:transform={liftBar.rise > 0 && stageHeight > 0
      ? `translateY(${-stageHeight}px)`
      : undefined}
    bind:clientHeight={barHeight}
  >
    <SequenceProgressBar
      currentStep={sequencePosition}
      totalSteps={sequence.steps.length}
      stepDurations={sequence.steps.map((step) => step.duration ?? 1)}
      normalizedProgress={barProgress}
      visible={progressVisible}
      darkMode={animationAppearance?.darkMode ?? true}
      strip
    />
  </div>
</div>

<style>
  .animation-layer {
    position: relative;
    container-type: size;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #08080c;
  }
  .animation-stage {
    position: relative;
    flex: 1;
    min-height: 0;
    width: 100%;
  }
  /* The strip owns a full-width row beneath the animation. The stage above
     contracts by exactly its height, keeping notation clear at every size. */
  .sequence-progress {
    flex: none;
    width: 100%;
    z-index: 2;
    pointer-events: none;
  }

  .animation-layer.light {
    background: #fff;
  }
  /* The box the canvas, its glyphs and its overlays share. The lifted panel
     moves it by transform about its centre, where the canvas sits. */
  .stage-canvas {
    position: absolute;
    inset: 0;
    transform-origin: 50% 50%;
  }
  /* Inside the moved canvas, the step number takes its own shift to the box's
     corner, in the glyph scene's units. It moves the label's steady slot: on
     the cross-fading number itself, Chrome dropped the shift while the
     number's pop-in transform ran, so each new number faded in out of sight. */
  .stage-canvas.lifting :global(.step-label-slot) {
    translate: var(--lift-step-x) var(--lift-step-y);
  }
  /* A clip with a lifted panel: the panel colour moves from the canvas to the
     whole box, so the moved canvas leaves no edge, and the strip is drawn
     under the canvas so the lifted drawing stays on top of it. */
  .animation-layer.lifted {
    background: #0a0a0f;
  }
  .animation-layer.light.lifted {
    background: #f5f5f5;
  }
  .animation-layer.lifted :global(.canvas-wrapper) {
    background: transparent;
  }
  /* Three across moves the canvas the same way, so it clears its panel too. */
  .animation-layer.three {
    background: #0a0a0f;
  }
  .animation-layer.light.three {
    background: #f5f5f5;
  }
  .animation-layer.three :global(.canvas-wrapper) {
    background: transparent;
  }
  .animation-layer.lifted .animation-stage {
    z-index: 1;
  }
  .animation-layer.lifted .sequence-progress {
    z-index: 0;
  }
  /* The same panel colours, faded by --panel-alpha while footage plays
     behind the tunnel. */
  .animation-layer.see-through {
    background: rgb(8 8 12 / var(--panel-alpha));
  }
  .animation-layer.light.see-through {
    background: rgb(255 255 255 / var(--panel-alpha));
  }
  .animation-layer.see-through :global(.canvas-wrapper) {
    background: rgb(10 10 15 / var(--panel-alpha));
    transition: none;
  }
  .animation-layer.see-through
    :global(.canvas-wrapper[data-dark-mode="false"]) {
    background: rgb(245 245 245 / var(--panel-alpha));
  }
  /* While the hands are split the single canvas's drawing, its path lines
     included, fades under the two canvases; its panel and its beat count stay.
     A filter, not opacity, so it composes with the look fades above. */
  .animation-stage.splitting :global(canvas:not(.split-composite)),
  .animation-stage.splitting :global(svg.path-lines-overlay) {
    filter: opacity(var(--split-single));
  }
  .pictograph-motion {
    width: 100%;
    height: 100%;
    position: relative;
  }
  .arrow-overlay,
  .outgoing-arrows {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .unseen {
    visibility: hidden;
  }
  /* Turning into its square: the animation's own glow, trails, effects and
     mandala fade out on the same canvas; the square shows its own after. */
  .animation-layer.turning :global(canvas[data-animation-layer="led"]),
  .animation-layer.turning :global(canvas[data-animation-layer="effect"]),
  .animation-layer.turning :global(canvas[data-animation-layer="trails"]),
  .animation-layer.turning :global(canvas[data-animation-layer="mandala"]) {
    opacity: var(--look-out);
  }
  .animation-layer.effects-in :global(canvas[data-animation-layer="led"]),
  .animation-layer.effects-in :global(canvas[data-animation-layer="effect"]),
  .animation-layer.effects-in :global(canvas[data-animation-layer="trails"]),
  .animation-layer.effects-in :global(canvas[data-animation-layer="mandala"]) {
    opacity: var(--effects-in);
  }
  .animation-layer.mandala-in :global(canvas[data-animation-layer="mandala"]) {
    opacity: var(--mandala-in);
  }
  .pictograph-motion > div:not(.arrow-overlay):not(.outgoing-arrows) {
    width: 100%;
    height: 100%;
  }
  .pictograph-motion :global(.pictograph-container) {
    width: 100%;
    height: 100%;
  }

  :global(html[data-motion-preference="reduce"]) .outgoing-arrows {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .outgoing-arrows {
      display: none;
    }
  }
</style>
