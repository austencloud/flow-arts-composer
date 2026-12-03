<!--
PictographRenderer.svelte - Dumb pictograph renderer

SINGLE SOURCE OF TRUTH for pictograph SVG rendering.
This is a PRIMITIVE - it renders prepared data as an SVG.
No visibility subscriptions, no effects, no async work.

Dark mode is handled via CSS-first approach (:root.dark class).
Child components (GridSvg, ArrowSvg) detect dark mode via MutationObserver.

Props:
- pictograph: Pre-calculated pictograph data with positions
- leftReversal/rightReversal: Reversal indicator states
- All visibility controls (explicit, not from global state)

Usage:
- For batch rendering (option picker): Pass pre-prepared data
- For single pictographs: Use PictographContainer which prepares + renders
-->

<script lang="ts">
  import {
    motionDuration,
    opaqueFade,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import type { PreparedPictographData } from "../domain/models/prepared-pictograph-data";
  import {
    isVisibleMotion,
    type MotionData,
  } from "../domain/models/motion-data";
  import GridSvg from "../../grid/components/GridSvg.svelte";
  import PropSvg from "../../prop/components/PropSvg.svelte";
  import type { PropPosition } from "../../prop/domain/models/prop-position";
  import { TORCH_CONTRAST_PALETTE } from "../../prop/domain/torch-contrast";
  import ArrowSvg from "../../arrow/rendering/components/ArrowSvg.svelte";
  import TKAGlyph, {
    getLetterDimensions,
    preloadLetterDimensions,
  } from "../../tka-glyph/components/TKAGlyph.svelte";
  import TurnsColumn from "../../tka-glyph/components/TurnsColumn.svelte";
  import DirectionDot from "../../tka-glyph/components/DirectionDot.svelte";
  import SkewBraces from "../../tka-glyph/components/SkewBraces.svelte";
  import { isSkewedFrameBeat } from "#lib/shared/foundation/services/skewed-frame.js";
  import { parseTurnsTuple } from "../../tka-glyph/utils/turn-tuple-parser";
  import { getTurnsColumnRightExtent } from "../../tka-glyph/utils/turn-position-calculator";
  import ReversalIndicators from "./ReversalIndicators.svelte";
  import ElementalGlyph from "./ElementalGlyph.svelte";
  import PlacementGlyph from "./PlacementGlyph.svelte";
  import StepNumber from "./StepNumber.svelte";
  import DurationGlyph from "./DurationGlyph.svelte";
  import PathShapeGlyph from "./PathShapeGlyph.svelte";
  import { describePictograph } from "../domain/utils/pictograph-description";
  import { deriveGridMode } from "#lib/shared/pictograph/grid/services/grid-mode-deriver.js";
  import { turnsTupleGenerator } from "../../arrow/positioning/placement/services/turns-tuple-generator";
  import type { TurnsTupleGenerator } from "#lib/shared/pictograph/arrow/positioning/placement/services/turns-tuple-generator.js";
  import { GridMode, GridLocation } from "../../grid/domain/enums/grid-enums";
  import {
    calculateHandColorKeyLayout,
    getGridJoinLayout,
    getHandKeyGlyphPath,
    getMotionColor,
    joinedGridModes,
  } from "@tka/render-core";
  import {
    joinedGridFitTransform,
    joinedGridMarkup,
    slidingGridsMarkup,
    turningGridMarkup,
  } from "../../grid/services/joined-grid-markup";
  import {
    followJoinSlide,
    joinSlideDrawingKey,
  } from "#lib/shared/grid-join/join-slide.svelte.js";
  import { gridJoinLayerAlphas } from "#lib/shared/grid-join/grid-join-tween.js";
  import { getJoinedActiveHandPoints } from "#lib/shared/render/services/layer-key-deriver.js";
  import {
    type ElementalType,
    HandSide,
    type HandSide as HandSideValue,
  } from "../domain/enums/pictograph-enums";
  import { deriveTnDFromPictograph } from "../domain/utils/tnd-deriver";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { elementalDisplayLabel } from "./elemental-display-label";

  // Props - all explicit, no global state dependencies
  let {
    pictograph,
    leftReversal = false,
    rightReversal = false,
    // Motion visibility (hides arrows + props for that hand)
    leftMotionVisible = true,
    rightMotionVisible = true,
    // How much of a hidden hand still shows (default: dimmed, not gone).
    hiddenMotionOpacity = undefined,
    // A hand shown or hidden fades, and the props and arrows that stay ease
    // to their new places (a lone prop drops its beta offset, for one).
    animateHandPresence = false,
    // The same pictograph redrawn with new turns (an option card as the turn
    // controls change): its props and arrows ease to their new places.
    glideInPlace = false,
    leftColorOverride = undefined,
    rightColorOverride = undefined,
    leftBuugengFlippedOverride = undefined,
    rightBuugengFlippedOverride = undefined,
    // Core visibility controls
    showGrid = true,
    showTKA = true,
    showReversals = true,
    showNonRadialPoints = false,
    // Extended glyph visibility controls
    showTnD = false,
    showElemental = false,
    propElementalType = null,
    showPropTnD = false,
    showPlacements = false,
    // Hand point visibility (all = show all 8, active = only where props are)
    handPointVisibility = "all",
    // Active locations for hand point filtering
    activeLocations = [],
    // Beat number display
    stepNumber = null,
    showStepNumber = false,
    showHandColorKey = undefined,
    previewMode = false,
    // Keep overlays mounted while hidden so opacity fades can play (live DOM only).
    // Export omits this so hidden overlays still hard-unmount for raw SVG capture.
    animateVisibility = false,
    animateContent = false,
    // Grid mode override (if provided, takes precedence over calculated mode)
    gridModeOverride = null,
    gridRotation = null,
    // Show only one hand's prop/arrow (null = show both)
    visibleHand = null,
    // Enable arrow selection for adjustment (admin feature)
    arrowsClickable = false,
    // Renderable option: hide arrows entirely (props + grid still render).
    // Threaded from PictographContainer; default true = zero behavior change.
    showArrow = true,
    showProps = true,
    // Enable prop selection for beat editing
    propsClickable = false,
    selectedPropHand = null,
    onPropClick = undefined,
    // Dark Mode override for export (when set, overrides CSS-based detection)
    darkMode = undefined,
    // Editor-only prop legibility treatment. Standard rendering is untouched.
    // Print Mode: uses pure white background for professional print output (Choreo Cards)
    printMode = false,
    // Transparent background: grid and props float on parent's background
    transparentBackground = false,
    // Toggle callbacks (for interactive visibility controls)
    onToggleTKA = undefined,
    onToggleTnD = undefined,
    onToggleElemental = undefined,
    onTogglePositions = undefined,
    onToggleReversals = undefined,
    onToggleNonRadial = undefined,
    onToggleStepPosition = undefined,
    // Width multiplier for expanded timeline cells (1 = normal square, >1 = wider viewBox)
    widthMultiplier = 1,
    glyphLayout = "edges",
    // Live motion geometry. When present, the same prop SVGs used by
    // the finished pictograph render at these interpolated coordinates.
    propPositionOverrides = null,
    directPropPositioning = false,
    // The arrow layer stays mounted so a completed motion can reveal it without
    // swapping renderers or rebuilding arrow assets.
    arrowOpacity = 1,
    disableTransitions = false,
    // Duration multiplier for the step (1 = default, shown when != 1)
    duration = 1,
    showDuration = true,
    showPathShape = true,
    // Pose only: keep the grid and props (drawn at their end locations) and
    // fade the arrows and every beat glyph out. Used by the Choose Start
    // picker so a tile reads as the pose after its beat rather than the beat.
    poseOnly = false,
    // Fires when the grid SVG has loaded (or errored). The grid loads asynchronously
    // and independently of the prepared arrow/prop data, so an offscreen/export
    // parent uses this to gate its readiness signal (otherwise a cold grid cache
    // can serialize before the grid lines are in the DOM).
    onGridReady = undefined,
  } = $props<{
    pictograph: PreparedPictographData;
    leftReversal?: boolean;
    rightReversal?: boolean;
    /** Hide blue hand arrows + props when false */
    leftMotionVisible?: boolean;
    /** Hide red hand arrows + props when false */
    rightMotionVisible?: boolean;
    /** Opacity of a hidden hand's arrows + props. Defaults to a dim 0.2; 0 removes them. */
    hiddenMotionOpacity?: number;
    /** Fade hands in and out and ease the remaining props and arrows to their new places. */
    animateHandPresence?: boolean;
    /** Ease props and arrows to their new places when this pictograph's turns change. */
    glideInPlace?: boolean;
    /** Display-only hand colors for Tunnel performer cards. */
    leftColorOverride?: string;
    rightColorOverride?: string;
    leftBuugengFlippedOverride?: boolean;
    rightBuugengFlippedOverride?: boolean;
    /** Master toggle for grid visibility */
    showGrid?: boolean;
    showTKA?: boolean;
    showReversals?: boolean;
    showNonRadialPoints?: boolean;
    showTnD?: boolean;
    showElemental?: boolean;
    /** Optional prop-path TnD element, rendered opposite the hand-path glyph. */
    propElementalType?: ElementalType | null;
    /** Shows the prop-path glyph (its own Card-panel chip; independent of TnD). */
    showPropTnD?: boolean;
    showPlacements?: boolean;
    /** Hand point visibility mode: "all" shows all 8 points, "active" shows only where props are, "none" hides all */
    handPointVisibility?: "all" | "active" | "none";
    /** Active locations for filtering hand points when in "active" mode */
    activeLocations?: GridLocation[];
    stepNumber?: number | null;
    showStepNumber?: boolean;
    /** Start-cell key shares the pictograph viewBox and scales with its glyphs. */
    showHandColorKey?: boolean;
    previewMode?: boolean;
    /** Keep overlays mounted while hidden so opacity fades play (live DOM, not export) */
    animateVisibility?: boolean;
    /** Animate live prop/glyph presence without replacing the grid. */
    animateContent?: boolean;
    gridModeOverride?: GridMode | null;
    gridRotation?: number | null;
    visibleHand?: HandSideValue | null;
    arrowsClickable?: boolean;
    /** Renderable option: hide arrows entirely (props + grid still render). Default true. */
    showArrow?: boolean;
    showProps?: boolean;
    propsClickable?: boolean;
    selectedPropHand?: HandSideValue | null;
    onPropClick?: (hand: HandSideValue) => void;
    /** Dark Mode override for export. When set, overrides CSS-based detection. */
    darkMode?: boolean;
    /** Print Mode: pure white background for professional print (Choreo Cards). */
    printMode?: boolean;
    /** Transparent background - grid and props float on parent's background */
    transparentBackground?: boolean;
    onToggleTKA?: () => void;
    onToggleTnD?: () => void;
    onToggleElemental?: () => void;
    onTogglePositions?: () => void;
    onToggleReversals?: () => void;
    onToggleNonRadial?: () => void;
    /** Width multiplier for expanded timeline cells (1 = normal square, >1 = wider viewBox) */
    widthMultiplier?: number;
    /** Match the card compositor's square core and separate TKA overlay. */
    glyphLayout?: "edges" | "card" | "card-custom";
    /** Per-hand live positions for an in-place pictograph motion. */
    propPositionOverrides?: Partial<Record<HandSideValue, PropPosition>> | null;
    directPropPositioning?: boolean;
    /** Opacity applied to the complete arrow layer. */
    arrowOpacity?: number;
    /** Apply arrowOpacity on the frame it is set (playback, edit travel). */
    disableTransitions?: boolean;
    /** Duration multiplier for the step (1 = default one beat, shown when != 1) */
    duration?: number;
    /** Card annotations are composed by the card's existing overlay layer. */
    showDuration?: boolean;
    showPathShape?: boolean;
    /** Show only grid and props; arrows and beat glyphs fade out (Choose Start). */
    poseOnly?: boolean;
    /** Fires when the grid finishes loading (or errors). Used by export readiness gating. */
    onGridReady?: () => void;
  }>();

  // Expanded viewBox calculations
  const BASE_SIZE = 950;
  const expandedWidth = $derived(BASE_SIZE * widthMultiplier);
  const isExpanded = $derived(widthMultiplier > 1);
  // Offset to center the core 950x950 content in the expanded viewBox
  const coreContentOffset = $derived((expandedWidth - BASE_SIZE) / 2);
  // X offset for right-aligned glyphs (VTG, Elemental) to stay at right edge
  const rightGlyphOffset = $derived(
    glyphLayout === "edges" ? expandedWidth - BASE_SIZE : coreContentOffset
  );
  const tkaOffset = $derived(
    glyphLayout === "card-custom" ? coreContentOffset : 0
  );

  // Derived beat context
  const isStartPlacement = $derived(stepNumber === 0);
  const handColorKeyShown = $derived(showHandColorKey ?? isStartPlacement);
  // Keep the key mounted while hidden only where a caller drives the toggle
  // and the pictograph is (or may be) a start position, so its fade can play.
  const handColorKeyMounted = $derived(
    handColorKeyShown ||
      (animateVisibility &&
        showHandColorKey !== undefined &&
        (stepNumber === null || isStartPlacement))
  );
  const shouldShowBeatNumber = $derived(
    showStepNumber && stepNumber !== null && !isStartPlacement && !poseOnly
  );

  // Derive grid mode from override, pre-calculated, or motions
  const gridMode = $derived(
    (() => {
      // Use override if provided
      if (gridModeOverride !== null) {
        return gridModeOverride;
      }
      if (pictograph._prepared?.gridMode) {
        return pictograph._prepared.gridMode;
      }
      if (
        !isVisibleMotion(pictograph.motions?.left) ||
        !isVisibleMotion(pictograph.motions?.right)
      ) {
        return GridMode.DIAMOND;
      }
      try {
        return deriveGridMode(
          pictograph.motions.left,
          pictograph.motions.right
        );
      } catch {
        return GridMode.DIAMOND;
      }
    })()
  );

  // Pre-calculated positions (from _prepared data)
  const arrowPositions = $derived(pictograph._prepared?.arrowPositions || {});
  const arrowAssets = $derived(pictograph._prepared?.arrowAssets || {});
  const arrowMirroring = $derived(pictograph._prepared?.arrowMirroring || {});
  const propPositions = $derived(pictograph._prepared?.propPositions || {});
  const propAssets = $derived(pictograph._prepared?.propAssets || {});
  // Opacity for dimmed (not hidden) motions - visible enough to see, clearly de-emphasized
  const DIMMED_OPACITY = 0.2;
  const hiddenOpacity = $derived(hiddenMotionOpacity ?? DIMMED_OPACITY);

  // Pose-only hides the motion entirely so only the pose reads.
  const effectiveArrowOpacity = $derived(
    poseOnly ? 0 : Math.min(1, Math.max(0, arrowOpacity))
  );

  // Motions to render (filtered by visibleHand only; visibility controls opacity, not presence)
  const motions = $derived.by(() => {
    if (!pictograph.motions) return [];
    return (
      [HandSide.LEFT, HandSide.RIGHT]
        .map((hand) => [hand, pictograph.motions[hand]] as const)
        // invisible placeholder = hand not really there (both-required Step shape)
        .filter((entry): entry is readonly [HandSideValue, MotionData] =>
          isVisibleMotion(entry[1])
        )
        .filter(([hand]) => visibleHand === null || hand === visibleHand)
        .map(([hand, data]) => ({
          hand,
          data,
          opacity: (
            hand === HandSide.LEFT ? leftMotionVisible : rightMotionVisible
          )
            ? 1
            : hiddenOpacity,
        }))
    );
  });

  // Keep departing content's geometry/assets alive for its outro after Clear.
  const renderedProps = $derived(
    motions.flatMap((motion) => {
      const asset = propAssets[motion.hand];
      const position =
        propPositionOverrides?.[motion.hand] ?? propPositions[motion.hand];
      return asset && position ? [{ ...motion, asset, position }] : [];
    })
  );
  const renderedGlyphs = $derived(
    pictograph.letter ? [{ letter: pictograph.letter, data: pictograph }] : []
  );
  // A beat that starts or ends in a zeta/eta position wears braces around its
  // letter, matching the "{...}" span in the word.
  const skewedFrame = $derived(
    isVisibleMotion(pictograph.motions?.left) &&
      isVisibleMotion(pictograph.motions?.right) &&
      isSkewedFrameBeat(pictograph.motions.left, pictograph.motions.right)
  );
  const contentDuration = () =>
    animateContent && !printMode ? motionDuration(DURATION.normal) : 0;

  // Arrow tip z-promotion: detect when behind-arrow's tip is buried under front-arrow's shaft
  const tipPromotionNeeded = $derived.by(() => {
    // Need exactly 2 arrows with split data to detect overlap
    if (motions.length < 2) return false;

    const left = motions.find((m) => m.hand === HandSide.LEFT);
    const right = motions.find((m) => m.hand === HandSide.RIGHT);
    if (!left || !right) return false;

    const leftAssets = arrowAssets[HandSide.LEFT];
    const rightAssets = arrowAssets[HandSide.RIGHT];
    const leftPos = arrowPositions[HandSide.LEFT];
    const rightPos = arrowPositions[HandSide.RIGHT];

    // Both arrows need split data and positions
    if (!leftAssets?.tipBBox || !leftPos || !rightAssets || !rightPos)
      return false;

    // Transform left tip bbox to pictograph space
    // (simplified: offset by arrow position, ignore rotation for AABB approximation)
    const leftTip = {
      x: leftPos.x + leftAssets.tipBBox.x - (leftAssets.center?.x ?? 0),
      y: leftPos.y + leftAssets.tipBBox.y - (leftAssets.center?.y ?? 0),
      width: leftAssets.tipBBox.width,
      height: leftAssets.tipBBox.height,
    };

    // Right arrow overall bbox in pictograph space
    const rightBox = {
      x: rightPos.x - (rightAssets.center?.x ?? 0),
      y: rightPos.y - (rightAssets.center?.y ?? 0),
      width: rightAssets.viewBox.width,
      height: rightAssets.viewBox.height,
    };

    // AABB intersection test
    return (
      leftTip.x < rightBox.x + rightBox.width &&
      leftTip.x + leftTip.width > rightBox.x &&
      leftTip.y < rightBox.y + rightBox.height &&
      leftTip.y + leftTip.height > rightBox.y
    );
  });

  // Both motions fully visible - glyphs that depend on both hands use this
  const bothMotionsFullyVisible = $derived(
    leftMotionVisible && rightMotionVisible
  );

  // Glyph opacity: full when both motions visible, dimmed when one is off.
  // A hand removed outright (hiddenMotionOpacity 0) leaves the glyphs to their
  // own show flags instead.
  const glyphOpacity = $derived(
    bothMotionsFullyVisible || hiddenMotionOpacity === 0 ? 1 : DIMMED_OPACITY
  );

  // VTG and Elemental calculation
  const tndInfo = $derived.by(() => {
    if (!pictograph) {
      return { tndMode: null, elementalType: null };
    }
    return deriveTnDFromPictograph(pictograph);
  });

  // Accessible description (screen readers / search / AI / raw HTML). Built from
  // the data the renderer already has, reusing the derived TnD mode. Replaces the
  // static "Pictograph" label so the SVG image is machine-readable everywhere.
  const a11yLabel = $derived(
    describePictograph(pictograph, { tndMode: tndInfo.tndMode })
  );

  // Turns tuple generation
  // NOTE: Fallback must be "(0, 0)" not "(s, 0, 0)" - the "s" prefix would cause
  // DirectionDot to show incorrectly on all pictographs
  const turnsTuple = $derived.by(() => {
    if (
      !isVisibleMotion(pictograph?.motions?.left) ||
      !isVisibleMotion(pictograph?.motions?.right)
    ) {
      return "(0, 0)";
    }
    try {
      return turnsTupleGenerator.generateTurnsTuple(pictograph);
    } catch {
      return "(0, 0)";
    }
  });

  // Check if we have valid data for glyphs
  const hasValidData = $derived(
    isVisibleMotion(pictograph?.motions?.left) ||
      isVisibleMotion(pictograph?.motions?.right)
  );

  // Track loaded letter dimensions with $state for reactivity
  // This allows async loading to trigger re-renders when dimensions become available
  let loadedLetterDimensions = $state<{ width: number; height: number }>({
    width: 100,
    height: 100,
  });

  // Load letter dimensions when letter changes
  // Uses the same cache as TKAGlyph to ensure consistency
  $effect(() => {
    const currentLetter = pictograph?.letter;
    if (!currentLetter) {
      loadedLetterDimensions = { width: 100, height: 100 };
      return;
    }

    // Check cache first (synchronous)
    const cachedDims = getLetterDimensions(currentLetter);
    if (cachedDims.width !== 100 || cachedDims.height !== 100) {
      // Already cached - use immediately
      loadedLetterDimensions = cachedDims;
      return;
    } else {
      // Not cached yet - drop the previous (now-stale) letter's resolved
      // size before the load starts, so it can't leak into this cold
      // letter's dimensions while the fetch is in flight (see
      // GlyphRenderer.svelte's identical guard for the full failure mode -
      // here it only mispositions one frame of the live pictograph instead
      // of poisoning a permanent cache, but keep both components consistent).
      loadedLetterDimensions = { width: 100, height: 100 };
      // Trigger async load and wait for it
      // Ignore a superseded load: the effect's cleanup runs when the letter
      // moves on or the renderer unmounts. Reading the pictograph prop here
      // instead would chase a parent getter that may already be torn down.
      let superseded = false;
      preloadLetterDimensions([currentLetter]).then(() => {
        if (!superseded) {
          loadedLetterDimensions = getLetterDimensions(currentLetter);
        }
      });
      return () => {
        superseded = true;
      };
    }
  });

  // Effective letter dimensions: synchronous cache lookup + async fallback.
  // Uses $derived.by (not $derived(loadedLetterDimensions)) so a letter
  // that's already in the cache is available on the SAME frame it renders,
  // matching TurnsColumn's effectiveLetterDimensions and TKAGlyph's
  // effectiveDimensions (both read the getLetterDimensions cache the same
  // way) - otherwise SkewBraces sees the 100x100 placeholder for one frame
  // even on a cached letter, then jumps to the real width.
  const letterDimensions = $derived.by(() => {
    const currentLetter = pictograph?.letter;
    if (currentLetter) {
      const cached = getLetterDimensions(currentLetter);
      if (cached.width !== 100 || cached.height !== 100) {
        return cached;
      }
    }
    return loadedLetterDimensions;
  });

  // True once letterDimensions holds a real measurement rather than the
  // 100x100 placeholder it starts at (same sentinel the effect above and
  // TKAGlyph's/TurnsColumn's own dimension caches already use - no letter SVG
  // in static/images/letters_trimmed ships a 100x100 viewBox, so this never
  // false-negatives on real data). Gates SkewBraces so it cannot flash at the
  // wrong width before the letter's true dimensions load, then jump.
  const letterDimensionsReady = $derived(
    letterDimensions.width !== 100 || letterDimensions.height !== 100
  );

  // Parse direction from turns tuple for direction dot
  const parsedTurns = $derived(parseTurnsTuple(turnsTuple));
  const parsedDirection = $derived(parsedTurns.direction);

  // Extra width the turns column reserves to the right of the letter+dash
  // edge, so the skew braces' closing brace clears the turn numbers (and any
  // halved-motion mark) instead of painting under them.
  const braceRightExtent = $derived(
    skewedFrame ? getTurnsColumnRightExtent(parsedTurns) : 0
  );
  const effectiveLeftColor = $derived(
    leftColorOverride ?? getSettings().primaryPropColors?.left
  );
  const effectiveRightColor = $derived(
    rightColorOverride ?? getSettings().primaryPropColors?.right
  );

  // Two joined grids, when the pictograph was prepared with the sequence's
  // join (`_prepared.join`, which already moved the props and arrows onto
  // each hand's grid, and `_prepared.joinedGrids`, the grid each hand draws:
  // a skewed pictograph puts one hand on a diamond grid and the other on a
  // box grid). Drawn as the cards draw them: tinted dots from the render-core
  // layout, and grids, props and arrows shrunk together about the center so
  // they clear the edge glyphs. One-grid pictographs keep GridSvg.
  const joinGrids = $derived(pictograph._prepared?.joinedGrids ?? gridMode);
  const joinLayout = $derived(
    pictograph._prepared?.join
      ? getGridJoinLayout(pictograph._prepared.join, joinGrids)
      : null
  );
  const joinedGridOptions = $derived.by(() => {
    const dark = darkMode ?? true;
    const mode = dark ? "dark" : "light";
    return {
      darkMode: dark,
      grids: joinedGridModes(joinGrids),
      handColors: {
        left: effectiveLeftColor ?? getMotionColor(HandSide.LEFT, mode),
        right: effectiveRightColor ?? getMotionColor(HandSide.RIGHT, mode),
      },
      handPointVisibility,
      activeHandPoints:
        handPointVisibility === "active"
          ? getJoinedActiveHandPoints(pictograph)
          : undefined,
    };
  });
  const joinedGrid = $derived(
    joinLayout ? joinedGridMarkup(joinLayout, joinedGridOptions) : ""
  );
  const joinedGridOpacity = $derived((darkMode ?? true) ? 0.85 : 1);

  // A re-join of the same drawing slides: each hand's grid, props and arrows
  // glide from the old layout to the new one (the shared join slide), while
  // the old grid picture fades out and the new one in. A different drawing
  // snaps.
  const joinSlide = followJoinSlide(() => ({
    join: pictograph._prepared?.join ?? null,
    gridMode: joinGrids,
    drawingKey: joinSlideDrawingKey(pictograph),
  }));
  const slide = $derived(joinSlide.current);
  const slideLayers = $derived(
    slide ? gridJoinLayerAlphas(slide.t, true, 1, slide.from ? 0 : 1) : null
  );
  const slideOutgoingGrid = $derived(
    slide?.from
      ? joinedGridMarkup(
          getGridJoinLayout(slide.from, joinGrids),
          joinedGridOptions
        )
      : ""
  );
  const slideMovingGrids = $derived(
    slide
      ? slidingGridsMarkup(
          slide.frame,
          slide.secondGridAlpha,
          joinedGridOptions
        )
      : ""
  );
  /** Moves a hand's props and arrows from where its grid is drawn to where it shows. */
  function slideHandTransform(hand: string): string | undefined {
    if (!slide) return undefined;
    const side = hand === HandSide.RIGHT ? "right" : "left";
    const shown = slide.frame[side];
    const drawn = joinLayout?.offsets[side] ?? { x: 0, y: 0 };
    return `translate(${shown.x - drawn.x} ${shown.y - drawn.y})`;
  }
  // A rotate of a joined sequence turns the joined grids 45° about the cell
  // center (the join turned with the hands, so the new layout is the old one
  // turned) while the outer dots morph between filled and ring, as GridSvg
  // turns one grid. The props and arrows keep their own transitions, as on
  // one grid; only the fit scale eases here with the grids.
  const turn = $derived(joinSlide.turn);
  const turningGrid = $derived(
    turn && joinLayout
      ? turningGridMarkup(joinLayout, turn.ring, joinedGridOptions)
      : ""
  );
  const turnTransform = $derived(
    turn ? `rotate(${turn.angle} ${BASE_SIZE / 2} ${BASE_SIZE / 2})` : undefined
  );
  const slideScale = $derived(
    slide?.frame.scale ?? turn?.scale ?? joinLayout?.scale ?? 1
  );
  // The joined dots are drawn in the same pass, with no grid file to load, so
  // they are ready as soon as they are in the DOM.
  $effect(() => {
    if (joinLayout && joinedGrid) onGridReady?.();
  });
  const coreContentTransform = $derived(
    slide || turn
      ? `translate(${coreContentOffset} 0) translate(${BASE_SIZE / 2} ${BASE_SIZE / 2}) scale(${slideScale}) translate(${-BASE_SIZE / 2} ${-BASE_SIZE / 2})`
      : joinLayout
        ? `translate(${coreContentOffset} 0) ${joinedGridFitTransform(joinLayout, BASE_SIZE)}`
        : `translate(${coreContentOffset}, 0)`
  );

  // Start-position hand colour key: shared geometry with the MCP renderer so the
  // viewer, card back and MCP images bake in the same legend. Hidden or absent
  // hands drop out of the key rather than advertising a colour that is not there.
  const handColorKey = $derived(
    calculateHandColorKeyLayout(
      leftMotionVisible && isVisibleMotion(pictograph.motions?.left),
      rightMotionVisible && isVisibleMotion(pictograph.motions?.right)
    )
  );
</script>

<div class="pictograph-renderer">
  <svg
    width="100%"
    height="100%"
    viewBox="0 0 {expandedWidth} {BASE_SIZE}"
    preserveAspectRatio="xMidYMid meet"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label={a11yLabel}
    style="pointer-events: none;"
  >
    <desc>{a11yLabel}</desc>
    <!-- Background - fills entire expanded viewBox -->
    <rect
      width={expandedWidth}
      height={BASE_SIZE}
      fill={transparentBackground
        ? "none"
        : printMode
          ? "#ffffff"
          : darkMode === true
            ? TORCH_CONTRAST_PALETTE.dark.background
            : darkMode === false
              ? TORCH_CONTRAST_PALETTE.light.background
              : "var(--dm-pictograph-bg)"}
      pointer-events="none"
    />

    <!-- Core content (grid, props, arrows) - centered in expanded viewBox -->
    <g transform={coreContentTransform}>
      <!-- Grid -->
      {#if slide && slideLayers && showGrid}
        {#if slideOutgoingGrid && slideLayers.outgoing > 0}
          <g
            class="joined-grid"
            opacity={joinedGridOpacity * slideLayers.outgoing}
            pointer-events="none"
          >
            {@html slideOutgoingGrid}
          </g>
        {/if}
        <g
          class="joined-grid sliding"
          opacity={joinedGridOpacity * slideLayers.moving}
          pointer-events="none"
        >
          {@html slideMovingGrids}
        </g>
      {/if}
      {#if joinLayout}
        {#if showGrid && turn}
          <g
            class="joined-grid turning"
            opacity={joinedGridOpacity}
            transform={turnTransform}
            pointer-events="none"
          >
            {@html turningGrid}
          </g>
        {:else if showGrid}
          <g
            class="joined-grid"
            opacity={joinedGridOpacity * (slideLayers?.composite ?? 1)}
            pointer-events="none"
          >
            {@html joinedGrid}
          </g>
        {/if}
      {:else if showGrid || previewMode || animateVisibility}
        <g opacity={slideLayers?.composite ?? 1}>
          <GridSvg
            rotationOverride={gridRotation}
            {gridMode}
            {showNonRadialPoints}
            {handPointVisibility}
            {activeLocations}
            {previewMode}
            {darkMode}
            {animateVisibility}
            visible={showGrid}
            onLoaded={() => onGridReady?.()}
            onError={() => onGridReady?.()}
            {onToggleNonRadial}
          />
        </g>
      {/if}

      <!-- Props -->
      {#each showProps ? renderedProps : [] as { hand, data, opacity, asset, position } (hand)}
        <g
          {opacity}
          class:hand-presence={animateHandPresence}
          transform={slideHandTransform(hand)}
          transition:opaqueFade={{ duration: contentDuration(), opacity }}
        >
          <PropSvg
            motionData={data}
            propAssets={asset}
            propPosition={position}
            showProp={true}
            isClickable={propsClickable}
            isSelected={selectedPropHand === hand}
            onPropClick={propsClickable && onPropClick
              ? () => onPropClick(hand)
              : undefined}
            directPositioning={directPropPositioning ||
              !!slide ||
              propPositionOverrides?.[hand] !== undefined}
            glide={animateHandPresence || glideInPlace}
            colorOverride={hand === HandSide.LEFT
              ? effectiveLeftColor
              : effectiveRightColor}
            buugengFlippedOverride={hand === HandSide.LEFT
              ? leftBuugengFlippedOverride
              : rightBuugengFlippedOverride}
          />
        </g>
      {/each}

      <!-- Arrows -->
      <g
        class="pictograph-arrows"
        class:no-transition={disableTransitions}
        opacity={effectiveArrowOpacity}
      >
        {#if tipPromotionNeeded}
          <!-- Split rendering: shafts first, then tips on top -->
          {#each motions as { hand, data, opacity } (hand + "-shaft")}
            {#if arrowAssets[hand] && arrowPositions[hand]}
              <g
                {opacity}
                class:hand-presence={animateHandPresence}
                transform={slideHandTransform(hand)}
              >
                <ArrowSvg
                  motionData={data}
                  color={hand}
                  pictographData={pictograph}
                  arrowAssets={arrowAssets[hand]}
                  arrowPosition={arrowPositions[hand]}
                  shouldMirror={arrowMirroring[hand] || false}
                  glide={(animateHandPresence || glideInPlace) && !slide}
                  {showArrow}
                  isClickable={arrowsClickable}
                  {darkMode}
                  renderPart="shaft"
                  colorOverride={hand === HandSide.LEFT
                    ? effectiveLeftColor
                    : effectiveRightColor}
                />
              </g>
            {/if}
          {/each}
          {#each motions as { hand, data, opacity } (hand + "-tip")}
            {#if arrowAssets[hand] && arrowPositions[hand]}
              <g
                {opacity}
                class:hand-presence={animateHandPresence}
                transform={slideHandTransform(hand)}
              >
                <ArrowSvg
                  motionData={data}
                  color={hand}
                  pictographData={pictograph}
                  arrowAssets={arrowAssets[hand]}
                  arrowPosition={arrowPositions[hand]}
                  shouldMirror={arrowMirroring[hand] || false}
                  glide={(animateHandPresence || glideInPlace) && !slide}
                  {showArrow}
                  isClickable={arrowsClickable}
                  {darkMode}
                  renderPart="tip"
                  colorOverride={hand === HandSide.LEFT
                    ? effectiveLeftColor
                    : effectiveRightColor}
                />
              </g>
            {/if}
          {/each}
        {:else}
          <!-- Normal rendering: single combined path per arrow (identical to current behavior) -->
          {#each motions as { hand, data, opacity } (hand)}
            {#if arrowAssets[hand] && arrowPositions[hand]}
              <g
                {opacity}
                class:hand-presence={animateHandPresence}
                transform={slideHandTransform(hand)}
              >
                <ArrowSvg
                  motionData={data}
                  color={hand}
                  pictographData={pictograph}
                  arrowAssets={arrowAssets[hand]}
                  arrowPosition={arrowPositions[hand]}
                  shouldMirror={arrowMirroring[hand] || false}
                  glide={(animateHandPresence || glideInPlace) && !slide}
                  {showArrow}
                  isClickable={arrowsClickable}
                  {darkMode}
                  colorOverride={hand === HandSide.LEFT
                    ? effectiveLeftColor
                    : effectiveRightColor}
                />
              </g>
            {/if}
          {/each}
        {/if}
      </g>
    </g>

    <!-- Corner glyphs - positioned at edges of expanded viewBox -->
    <!-- TKA Glyph (fades when one motion is dimmed since it represents both hands) -->
    {#each renderedGlyphs as glyph (glyph.letter)}
      <g
        opacity={glyphOpacity}
        transform="translate({tkaOffset}, 0)"
        transition:opaqueFade={{
          duration: contentDuration(),
          opacity: glyphOpacity,
        }}
      >
        <TKAGlyph
          letter={glyph.letter}
          pictographData={glyph.data}
          visible={showTKA && !poseOnly}
          {previewMode}
          {animateVisibility}
          {darkMode}
          onToggle={onToggleTKA}
        />
      </g>
    {/each}

    <!-- Skew braces (skewed-frame beats only) - fades in lockstep with the TKA glyph above -->
    {#if pictograph.letter && skewedFrame}
      <g
        opacity={glyphOpacity}
        transform="translate({tkaOffset}, 0)"
        transition:opaqueFade={{
          duration: contentDuration(),
          opacity: glyphOpacity,
        }}
      >
        <SkewBraces
          letter={pictograph.letter}
          {letterDimensions}
          rightExtent={braceRightExtent}
          visible={showTKA && !poseOnly && letterDimensionsReady}
          {previewMode}
          {animateVisibility}
          {darkMode}
        />
      </g>
    {/if}

    <!-- Turns Column (part of TKA) -->
    <g opacity={glyphOpacity} transform="translate({tkaOffset}, 0)">
      <TurnsColumn
        leftColorOverride={effectiveLeftColor}
        rightColorOverride={effectiveRightColor}
        {darkMode}
        {turnsTuple}
        letter={pictograph.letter}
        pictographData={pictograph}
        visible={showTKA && !poseOnly}
        {previewMode}
        {animateVisibility}
        standalone={false}
        onToggle={onToggleTKA}
      />
    </g>

    <!-- Direction Dot (same/opp indicator) - positioned relative to letter -->
    {#if pictograph.letter}
      <g opacity={glyphOpacity} transform="translate({tkaOffset}, 0)">
        <DirectionDot
          direction={parsedDirection}
          letter={pictograph.letter}
          {letterDimensions}
          visible={showTKA && !poseOnly}
          {previewMode}
          {animateVisibility}
          {darkMode}
        />
      </g>
    {/if}

    <!-- Beat number overlay -->
    <StepNumber
      {stepNumber}
      showStepNumber={shouldShowBeatNumber}
      {animateVisibility}
      {isStartPlacement}
      {hasValidData}
      {darkMode}
    />

    <!-- Start-position hand colour key -->
    {#if handColorKeyMounted && hasValidData && handColorKey.entries.length > 0}
      <g
        class="hand-color-key"
        class:visible={handColorKeyShown}
        transform="translate({expandedWidth / 2}, 0)"
        role="img"
        aria-label={t("viewer_final_prop_colors")}
        fill={darkMode === undefined
          ? "var(--dm-text-color)"
          : darkMode
            ? "#ffffff"
            : "#231f20"}
      >
        {#each handColorKey.entries as entry (entry.hand)}
          <circle
            cx={entry.swatchX}
            cy={handColorKey.centerY}
            r={handColorKey.swatchRadius}
            fill={entry.hand === HandSide.LEFT
              ? (effectiveLeftColor ?? "var(--dm-motion-blue)")
              : (effectiveRightColor ?? "var(--dm-motion-red)")}
          />
          <path
            d={getHandKeyGlyphPath(entry.label)}
            transform="translate({entry.labelX} {handColorKey.baselineY})"
          />
        {/each}
      </g>
    {/if}

    <g
      transform="translate({glyphLayout === 'edges'
        ? 0
        : coreContentOffset}, 0)"
    >
      <ReversalIndicators
        leftColorOverride={effectiveLeftColor}
        rightColorOverride={effectiveRightColor}
        {leftReversal}
        {rightReversal}
        {hasValidData}
        visible={showReversals && !poseOnly}
        {previewMode}
        onToggle={onToggleReversals}
        {leftMotionVisible}
        {rightMotionVisible}
      />
    </g>

    <!-- Fused Elemental + TnD glyph (bottom-right) -->
    <g opacity={glyphOpacity}>
      <ElementalGlyph
        elementalType={tndInfo.elementalType}
        letter={pictograph.letter}
        {hasValidData}
        visible={(showElemental || showTnD) && !poseOnly}
        {previewMode}
        {animateVisibility}
        onToggle={onToggleElemental ?? onToggleTnD}
        xOffset={rightGlyphOffset}
      />
    </g>

    <!-- Prop-path relationship (top-right). The bottom-right glyph remains
         the hand-path relationship; the corner alone carries the distinction
         without adding labels to every pictograph. Mounted whenever
         the step has a prop element so the Card-panel chip can fade it. -->
    {#if propElementalType}
      <g opacity={glyphOpacity}>
        <ElementalGlyph
          elementalType={propElementalType}
          {hasValidData}
          visible={showPropTnD && !poseOnly}
          {previewMode}
          {animateVisibility}
          xOffset={rightGlyphOffset}
          corner="top-right"
          ariaLabel={t("viewer_final_prop_timing_element", {
            element: elementalDisplayLabel(propElementalType),
          })}
        />
      </g>
    {/if}

    <!-- Position glyph -->
    <g opacity={glyphOpacity}>
      <PlacementGlyph
        startPlacement={pictograph.startPlacement}
        endPlacement={pictograph.endPlacement}
        letter={pictograph.letter}
        {hasValidData}
        visible={showPlacements && !poseOnly}
        {previewMode}
        {animateVisibility}
        onToggle={onTogglePositions}
        centerX={expandedWidth / 2}
      />
    </g>

    <!-- Duration glyph (shows "2×", "0.5×", etc. when duration != 1) -->
    <!-- In timeline mode, use widthMultiplier as the live duration (reflects drag preview) -->
    {#if showDuration}
      <g class="beat-layer" class:pose-only={poseOnly}>
        <DurationGlyph
          duration={isExpanded ? widthMultiplier : duration}
          {hasValidData}
          {darkMode}
          centerX={expandedWidth / 2}
        />
      </g>
    {/if}

    <!-- Path shape accidental glyph (top center, only when per-step override set) -->
    {#if showPathShape}
      <g class="beat-layer" class:pose-only={poseOnly}>
        <PathShapeGlyph
          leftColorOverride={effectiveLeftColor}
          rightColorOverride={effectiveRightColor}
          leftMotion={pictograph.motions?.left}
          rightMotion={pictograph.motions?.right}
          {darkMode}
        />
      </g>
    {/if}
  </svg>
</div>

<style>
  .pictograph-renderer {
    width: 100%;
    height: 100%;
    display: block;
    box-sizing: border-box;
    transition: border-color var(--duration-fast) var(--ease-standard-out);
    /* Allow pointer events to pass through to interactive SVG elements */
    pointer-events: none;
  }

  /* Pose-only transitions for the layers that have no visibility transition
     of their own. The glyph components fade themselves via their `visible`
     prop; the arrows group fades through its opacity attribute, and the
     duration/path-shape layers fade here. */
  .pictograph-arrows,
  .beat-layer {
    transition: opacity var(--duration-fast) var(--ease-standard-out);
  }

  .beat-layer.pose-only {
    opacity: 0;
  }

  .pictograph-arrows.no-transition {
    transition: none;
  }

  /* A hand shown or hidden (animateHandPresence) fades its prop and arrow. */
  .hand-presence {
    transition: opacity var(--duration-normal) var(--ease-standard);
  }

  /* Hand colour key: same fade as the other glyph overlays. Hidden by
     default; .visible drives the opacity transition. */
  .hand-color-key {
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-standard);
  }

  .hand-color-key.visible {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .pictograph-arrows,
    .beat-layer,
    .hand-color-key,
    .hand-presence {
      transition: none;
    }
  }

  /* Subtle white outline in dark mode to distinguish boundaries.
     Parent can set --pictograph-border: none to suppress (e.g. flush grids). */
  :global(:root.dark) .pictograph-renderer {
    border: var(--pictograph-border, 1px solid rgba(255, 255, 255, 0.12));
  }

  svg {
    display: block;
    /* A picture is drawn the same in every language. A right-to-left page
       would flip each text-anchor and push the step number off its edge. */
    direction: ltr;
  }

  /* Animate SVG background fill changes */
  svg rect:first-child {
    transition: fill var(--duration-fast) var(--ease-standard-out);
  }
</style>
