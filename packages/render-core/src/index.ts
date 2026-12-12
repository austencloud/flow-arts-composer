/**
 * Unified Rendering Core
 *
 * Pure TypeScript calculation module for pictograph rendering.
 * Shared between the browser Canvas2D renderer and MCP Node.js renderer.
 *
 * This module contains NO browser APIs, NO Svelte, NO DI dependencies.
 * Just pure functions that can run in any JavaScript environment.
 */

export type {
  GridLocation,
  GridMode,
  MotionType,
  Orientation,
  RotationDirection,
  HandSide,
  Coordinates,
  PropPlacement,
  ArrowPlacement,
  HandPath,
  VectorDirection,
} from "./types.js";

export {
  CARDINAL_LOCATIONS,
  INTERCARDINAL_LOCATIONS,
  isCardinal,
} from "./types.js";

// SVG color transforms
export {
  ACCENT_COLORS_TO_PRESERVE,
  HAND_COLOR_MAP,
  SELECTIVE_COLOR_PROP_TYPES,
  getMotionColor,
  shouldPreserveColor,
  applyColorToSvg,
  applyMotionColorToSvg,
} from "./svg-color.js";
export type {
  ThemeMode,
  SvgColorOptions,
  MotionSvgColorOptions,
} from "./svg-color.js";

export {
  applyFanFrameColor,
  applyFanPaperContrast,
  FAN_PAPER_CONTRAST,
} from "./fan-appearance.js";

// Glyph turns column
export {
  parseTurnsTuple,
  shouldDisplayTurn,
  getTurnNumberImagePath,
  getTurnNumberWidth,
  HALF_MARK_IMAGE_PATH,
  getHalfMarkWidth,
  MARK_GAP,
  getSlotUnitWidth,
  getSlotOffsetX,
  PADDING_X as TURNS_COLUMN_PADDING_X,
  calculateTurnPositions,
  turnsColumnHands,
} from "./calculations/turns-column.js";
export type {
  TurnValue,
  DirectionValue,
  OpenCloseValue,
  ParsedTurnsTuple,
  Dimensions as TurnsColumnDimensions,
  Position as TurnPosition,
  TurnPositions,
  TurnsColumnHand,
  TurnsColumnMotion,
} from "./calculations/turns-column.js";

export {
  drawsHandPaths,
  deriveShiftHandPath,
  handPathMotionOverrides,
} from "./calculations/hand-path-motion.js";
export type {
  HandPathMotionInput,
  HandPathMotionOverrides,
} from "./calculations/hand-path-motion.js";

export { handSkew } from "./calculations/hand-skew.js";
export type { HandPathSkew } from "./calculations/hand-skew.js";
export {
  beatUsesSkewedGrid,
  beatTouchesCenter,
} from "./calculations/skewed-beat.js";
export type { BeatHand } from "./calculations/skewed-beat.js";

export {
  propArtworkStem,
  PICTOGRAPH_PROP_ARTWORK_DIR,
} from "./prop-artwork.js";
export type { PropSpriteSide } from "./prop-artwork.js";

// Viewbox constants
export {
  VIEWBOX_SIZE,
  CENTER,
  BLUE_COLOR_DARK,
  BLUE_COLOR_LIGHT,
  RED_COLOR_DARK,
  RED_COLOR_LIGHT,
  SVG_OVERFLOW_RATIO,
  GRID_POINT_COLOR_LIGHT,
  GRID_POINT_COLOR_DARK,
} from "./constants/viewbox.js";

// Glyph placement constants
export {
  TKA_GLYPH,
  STEP_NUMBER,
  DIRECTION_DOT,
  TURN_NUMBER,
  DASH_SUFFIX,
  VTG_GLYPH,
  ELEMENTAL_GLYPH,
  PLACEMENT_GLYPH,
  REVERSAL_INDICATOR,
} from "./constants/glyph-positions.js";

// Grid coordinates
export {
  DIAMOND_HAND_POINTS,
  DIAMOND_LAYER2_POINTS,
  BOX_HAND_POINTS,
  BOX_LAYER2_POINTS,
  DIAMOND_OUTER_POINTS,
  BOX_OUTER_POINTS,
  CENTER_POINT,
  FALLBACK_HAND_POINTS,
  FALLBACK_LAYER2_POINTS,
} from "./constants/grid-coordinates.js";

// Rotation maps
export {
  DIAMOND_PROP_ANGLES,
  BOX_PROP_ANGLES,
  PRO_CLOCKWISE_MAP,
  PRO_COUNTER_CLOCKWISE_MAP,
  ANTI_CLOCKWISE_MAP,
  ANTI_COUNTER_CLOCKWISE_MAP,
  STATIC_RADIAL_CLOCKWISE_MAP,
  STATIC_RADIAL_COUNTER_CLOCKWISE_MAP,
  STATIC_NON_RADIAL_CLOCKWISE_MAP,
  STATIC_NON_RADIAL_COUNTER_CLOCKWISE_MAP,
  DASH_CLOCKWISE_MAP,
  DASH_COUNTER_CLOCKWISE_MAP,
  DASH_NO_ROTATION_MAP,
  FLOAT_CLOCKWISE_MAP,
  FLOAT_COUNTER_CLOCKWISE_MAP,
} from "./constants/rotation-maps.js";

// Direction maps (for beta offset)
export {
  DIAMOND_RADIAL_MAP,
  DIAMOND_NON_RADIAL_MAP,
  BOX_RADIAL_MAP,
  BOX_NON_RADIAL_MAP,
  SHIFT_RADIAL_MAP,
  SHIFT_NON_RADIAL_MAP,
  LETTER_I_RADIAL_MAP,
  LETTER_I_NON_RADIAL_MAP,
  OPPOSITE_DIRECTIONS,
} from "./constants/direction-maps.js";

// Prop classification
export {
  getBetaOffsetSize,
  isUnilateralProp,
  isBuugengFamilyProp,
  isStrictPlacedProp,
  pictographRequiresStrictHandpoints,
} from "./constants/prop-classification.js";

// Dash location maps
export {
  PHI_DASH_PSI_DASH_LOCATION_MAP,
  LAMBDA_ZERO_TURNS_LOCATION_MAP,
  DEFAULT_ZERO_TURNS_DASH_LOCATION_MAP,
  NON_ZERO_TURNS_DASH_LOCATION_MAP,
  DIAMOND_DASH_LOCATION_MAP,
  BOX_DASH_LOCATION_MAP,
  PHI_DASH_LETTERS,
  PSI_DASH_LETTERS,
  LAMBDA_LETTERS,
  LAMBDA_DASH_LETTERS,
  TYPE3_LETTERS,
  OPPOSITE_LOCATION_MAP,
} from "./constants/dash-location-maps.js";

// Grid position
export {
  getHandPointCoordinates,
  getNormalHandPointCoordinates,
  getLayer2PointCoordinates,
} from "./calculations/grid-placement.js";

// One grid's points (center, outer, hand and non-radial points)
export {
  GRID_POINT_RADIUS,
  getGridPoints,
  gridPointsSvg,
  isBoxGrid,
} from "./calculations/grid-points.js";
export type { GridPoint, GridPointKind } from "./calculations/grid-points.js";

// Joined grids (one grid per hand)
export {
  BOX_OUTER_RING_WIDTH,
  GRID_JOIN_DIRECTIONS,
  JOIN_HAND_RADIUS,
  JOINED_POINT_RADIUS,
  JOIN_GRID_LOCATIONS,
  alignGridJoin,
  fromJoinedHandPoint,
  getGridJoinLayout,
  gridJoinCellResolver,
  gridJoinKey,
  gridJoinOffsets,
  gridJoinPropNudges,
  isGridJoin,
  isJoinedGridModes,
  joinedFitScale,
  joinedGridModes,
  joinedGridModesKey,
  joinedHandTransform,
  joinedPointKey,
  joinedPointsDrawnBy,
  planJoinedGridPoints,
  sequenceGridJoinKey,
  toJoinedHandPoint,
} from "./calculations/grid-join-layout.js";
export {
  JOINED_GRID_TINT,
  joinedPointColors,
  joinedPointsHands,
  mixHexColors,
} from "./calculations/grid-join-tint.js";
export type {
  GridJoinLayout,
  GridJoinSpec,
  JoinGridGeometry,
  JoinPropBody,
  JoinedHandFrame,
  JoinVec,
  JoinedGridPlan,
  JoinedGridMode,
  JoinedGridModes,
  JoinedGridPoint,
  JoinedGridPointKind,
} from "./calculations/grid-join-layout.js";

// Prop placement
export {
  calculatePropPlacement,
  calculatePropPosition,
  calculatePropRotation,
} from "./calculations/prop-placement.js";

// Arrow placement
export {
  calculateArrowPlacement,
  calculateArrowPosition,
  calculateArrowLocation,
  getArrowAnchorCoordinates,
} from "./calculations/arrow-placement.js";
export {
  defaultPlacementCandidateKeys,
  letterPlacementGroup,
} from "./calculations/default-placement-key.js";
export type {
  DefaultPlacementKeyInput,
  PlacementGroup,
} from "./calculations/default-placement-key.js";
export {
  generateTurnsTuple,
  leftPropRotationState,
  rightPropRotationState,
  turnsTupleDirection,
} from "./calculations/turns-tuple.js";
export type { TurnsTupleMotion } from "./calculations/turns-tuple.js";

// Arrow rotation
export { calculateArrowRotation } from "./calculations/arrow-rotation.js";

// Arrow adjustment from the static placement JSON
export {
  arrowDirectionalTuples,
  arrowQuadrantIndex,
  calculateArrowAdjustment,
  defaultArrowAdjustment,
  hasRotationOverride,
  legacyOrientationBucket,
  lookupSpecialPlacementAdjustment,
  resolveArrowRotation,
  rotationOverrideAngle,
  rotationOverrideKey,
  shouldMirrorArrow,
  specialPlacementAttributeKey,
  specialPlacementOrientationKeys,
} from "./calculations/arrow-adjustment.js";
export type {
  ArrowAdjustmentMotion,
  ArrowAdjustmentPictograph,
  ArrowHand,
  ArrowPlacementJsonLoader,
} from "./calculations/arrow-adjustment.js";

// Arrow asset paths
export { resolveFullArrowAssetPath } from "./calculations/arrow-asset-path.js";
export { placeGuideArrow, skewArrowArc } from "./calculations/skewed-arrow.js";
export type {
  GuideArrowMotion,
  GuideArrowPlacement,
  SkewArc,
} from "./calculations/skewed-arrow.js";
export type { FullArrowAssetPathInput } from "./calculations/arrow-asset-path.js";

// Canonical arrow placement frame (box is the diamond frame turned 45°)
export {
  BOX_FRAME_ROTATION_DEGREES,
  placementFrameRotation,
  rotateGridLocation,
  rotatePlacementAngleToDisplayed,
  rotatePlacementVectorToDisplayed,
  toCanonicalLocation,
  toDisplayedLocation,
} from "./calculations/placement-frame.js";

// Dash location
export { calculateDashLocation } from "./calculations/dash-location.js";
export type { DashLocationInput } from "./calculations/dash-location.js";

// Beta offset
export { calculateBetaOffset } from "./calculations/beta-offset.js";
export type {
  BetaMotionInput,
  BetaOffsetInput,
} from "./calculations/beta-offset.js";

// Orientation
export {
  calculateEndOrientation,
  calculateOrientations,
} from "./calculations/orientation.js";
export type { OrientationInput } from "./calculations/orientation.js";

// Reversal positions
export {
  calculateReversalPositions,
  getReversalColors,
} from "./calculations/reversal-positions.js";
export type {
  ReversalDotPosition,
  ReversalPositions,
} from "./calculations/reversal-positions.js";

// Start-position hand colour key
export {
  HAND_COLOR_KEY,
  calculateHandColorKeyLayout,
  drawHandColorKey,
  getHandKeyGlyphPath,
  HAND_KEY_GLYPH_FONT_SIZE,
  renderHandColorKeySvg,
} from "./calculations/hand-color-key.js";
export type {
  DrawHandColorKeyOptions,
  HandColorKeyEntry,
  HandColorKeyCanvasContext,
  HandColorKeyLayout,
  RenderHandColorKeySvgOptions,
} from "./calculations/hand-color-key.js";
