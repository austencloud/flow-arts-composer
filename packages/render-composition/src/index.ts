// @tka/render-composition — shared choreo card composition
export * from "./types.js";
export { tokenizeGlyphWord } from "./glyph-word.js";
export {
  layoutTurnGlyph,
  paintTurnGlyph,
  paintReversalGlyph,
  turnBarHeightCqi,
  TURN_GLYPH_BOX_W_CQI,
  TURN_GLYPH_BOX_H_CQI,
  type TurnGlyphEntry,
  type ReversalGlyphData,
  type TurnGlyphLayout,
  type GlyphBox,
  type GlyphColors,
} from "./pattern-glyphs.js";
export {
  compressWord,
  simplifyRepeatedWord,
  splitWordLetterUnits,
} from "./word-display.js";
export { sanitizeSvgForBitmap } from "./svg-bitmap-sanitize.js";
export {
  DARK_MONOCHROME_IMAGE_COLOR,
  drawMonochromeImage,
  drawTintedImage,
} from "./tinted-image.js";
export * from "./difficulty-config.js";
export {
  analyzeDifficultyMotions,
  calculateDifficultyLevelFromMotions,
  isInterradial,
  isQuarterTurn,
  type DifficultyAnalysis,
  type DifficultyMotion,
  type DifficultyPlaces,
  type DifficultyTrigger,
  type SequenceLevel,
} from "./difficulty-analysis.js";
export {
  drawSvgPath,
  drawPathCommands,
  parsePathData,
  type PathCommand,
} from "./svg-path-painter.js";
export {
  renderLoopIconStrip,
  computeLoopIconStripWidth,
  getReflectionIconTransform,
  LOOP_ICON_COLORS,
  LOOP_ICON_PATHS,
  type LoopRotationPeriod,
  type LoopInversionPeriod,
  type LoopReflectionAxis,
  type ReflectionIconTransform,
} from "./loop-icons.js";
export {
  getLayout,
  calculateImageDimensions,
  BASE_STEP_SIZE,
} from "./layout-tables.js";
export {
  calculateHeaderHeight,
  calculateFooterHeight,
  narrowGridScale,
  HEADER_HEIGHT_DIVISOR,
  FOOTER_HEIGHT_DIVISOR,
  NARROW_GRID_THRESHOLD,
  BADGE_SIZE_SCALE,
  CARD_FRONT_INDICATOR_SIZE_SCALE,
  BADGE_PADDING_SCALE,
  BADGE_NUMBER_FONT_SCALE,
  BADGE_BORDER_WIDTH_DIVISOR,
  HEADER_WORD_FONT_SCALE,
  HEADER_WORD_FONT_MIN_SCALE,
  HEADER_WORD_BREATHING_GAP_SCALE,
  LOOP_ICON_SIZE_SCALE,
  LOOP_ICON_GAP_SCALE,
  LOOP_ICON_STRIP_OFFSET_SCALE,
  LOOP_ICON_DOT_SIZE_SCALE,
  LOOP_ICON_DOT_OPACITY,
  FOOTER_FONT_SCALE,
  FOOTER_MARGIN_SCALE,
  FOOTER_TEXT_Y_SCALE,
  FOOTER_GAP_SCALE,
  STEP_NUMBER_FONT_RATIO,
  STEP_LABEL_FONT_RATIO,
  STEP_NUMBER_OFFSET_RATIO,
  STEP_NUMBER_FONT_MAX,
} from "./dimensions.js";
export {
  renderStepNumber,
  stepLabelFor,
  ENGLISH_STEP_LABELS,
  type StepLabels,
} from "./step-number-renderer.js";
export { renderSmartBorders } from "./border-renderer.js";
export {
  DARK_HAND_COLORS,
  LIGHT_HAND_COLORS,
  normalizeHandHexColor,
  resolveHandColorPair,
  type HandColorPair,
} from "./hand-colors.js";
export {
  CARD_MANDALA_HAND_RADIUS,
  calculateCardMandalaPaths,
  renderCardMandala,
  type CardMandalaHandOffsets,
  type CardMandalaMotion,
  type CardMandalaPaths,
  type CardMandalaPlacement,
  type CardMandalaStep,
  type CardMandalaTurnAllocation,
} from "./card-mandala.js";
export {
  COMPOSER_CARD_EXPORT_PROFILE_V1,
  MANDALA_MIN_STEP_COUNT,
  accentAlphaHex,
  calculateSequenceCardCell,
  calculateSequenceCardLayout,
  calculateSequenceCardMandalaPlacements,
  calculateSequenceCardQRCell,
  composeSequenceCard,
  type SequenceCardCell,
  type SequenceCardCompositionOptions,
  type SequenceCardExportProfile,
  type SequenceCardHeader,
  type SequenceCardLayout,
  type SequenceCardPipeline,
} from "./sequence-card-pipeline.js";
export {
  calculateHeaderWordSideInset,
  HEADER_GLYPH_HEIGHT_RATIO,
  renderHeader,
  type HeaderBracePainter,
  type HeaderOptions,
  type HeaderWordSideInsetOptions,
} from "./header-renderer.js";
export {
  paintCardFrame,
  getCardFrameContentInset,
  type CardFrameOptions,
} from "./card-frame.js";
export {
  calculateCardSurface,
  type CardSurfaceOptions,
} from "./card-surface-layout.js";
export {
  renderFooter,
  loadFooterIcon,
  seedFooterIcon,
  type FooterOptions,
} from "./footer-renderer.js";
export {
  DURATION_BADGE_FONT_FAMILY,
  formatDurationBadge,
  renderDurationBadge,
  stepHasDurationBadge,
} from "./duration-badge.js";
export {
  MODERN_QR_STYLE,
  DARK_POST_QR_STYLE,
  PLAY_GREEN,
  PRINT_QR_RENDER_SIZE,
  applyDarkQrStyle,
  calculateQrCellGeometry,
  createStyledQrOptions,
  paintQrCell,
  playIconDataUrl,
  type QrCenterIcon,
  type StyledQrOptions,
  type StyledQrStyle,
} from "./qr-code-style.js";
