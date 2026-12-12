/**
 * Canvas Renderer for animation visualization
 * Based on the exact implementation from standalone_animator.html
 */

import {
  simplifyRepeatedWord,
  compressWord,
} from "#lib/shared/foundation/utils/word-simplifier.js";
import {
  renderHeader,
  type LOOPComponentId,
  type LoopReflectionAxis,
  type TurnGlyphEntry,
  type ReversalGlyphData,
} from "@tka/render-composition";
import { Period } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
export {
  getProgressBarHeight,
  renderProgressBarToCanvas,
} from "#lib/shared/animation-engine/services/sequence-progress-renderer.js";

import { textRenderer } from "#lib/shared/render/services/text-renderer.js";
import { localStepLabels } from "#lib/shared/render/services/local-step-labels.js";

/**
 * Render a beat number onto the canvas at the standard position (top-left)
 * Matches StepNumber.svelte positioning: x=50, y=50 in 950px viewBox
 */
export function renderStepNumberToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  stepNumber: number | null,
  opacity: number = 1,
  darkMode: boolean = false
): void {
  drawStepNumber(ctx, canvasSize, stepNumber, opacity, darkMode);
}

/**
 * Render a word/sequence header onto the canvas at the top center
 * Matches WordHeader.svelte styling: semi-transparent background, centered Georgia Bold text
 * Supports letter highlighting during animation playback
 */
export function renderWordHeaderToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  word: string | null,
  darkMode: boolean = false,
  activeStepNumber: number | null = null,
  difficultyLevel: number | null = null,
  loopComponents: Set<string> | null = null,
  rotationPeriod?: Period,
  inversionPeriod?: Period,
  overlayComponents: Set<string> | null = null,
  reflectionAxis?: LoopReflectionAxis,
  turnGlyphEntries?: readonly TurnGlyphEntry[] | null,
  reversalGlyph?: ReversalGlyphData | null,
  showWord: boolean = true
): void {
  drawWordHeader(
    ctx,
    canvasSize,
    word,
    darkMode,
    activeStepNumber,
    difficultyLevel,
    loopComponents,
    rotationPeriod,
    inversionPeriod,
    overlayComponents,
    reflectionAxis,
    turnGlyphEntries,
    reversalGlyph,
    showWord
  );
}

/**
 * Get the header height for a given canvas size
 * Used by VideoExportOrchestrator to calculate total canvas dimensions
 */
export function getHeaderHeight(canvasSize: number): number {
  return canvasSize * 0.07;
}

/**
 * Draw beat number in the top-left area of the canvas
 * Position matches StepNumber.svelte: x=50, y=50 in 950px viewBox
 * Style matches: Georgia serif, bold, fill only (no stroke) with dark mode support
 */
function drawStepNumber(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  stepNumber: number | null,
  opacity: number = 1,
  darkMode: boolean = false
): void {
  if (stepNumber === null) return;

  const gridScaleFactor = canvasSize / 950;

  // Position matches StepNumber.svelte: x=50, y=50 in 950px viewBox
  const x = 50 * gridScaleFactor;
  const y = 50 * gridScaleFactor;

  // Font size matches StepNumber.svelte: 100 for numbers, 80 for "Start"
  const isStart = stepNumber === 0;
  const fontSize = (isStart ? 80 : 100) * gridScaleFactor;
  const displayText = isStart
    ? localStepLabels().start
    : stepNumber.toString();

  ctx.save();

  // Apply opacity for crossfade effects
  ctx.globalAlpha = opacity;

  // Set font style to match StepNumber.svelte
  ctx.font = `bold ${fontSize}px Georgia, serif`;
  ctx.textBaseline = "hanging";
  ctx.textAlign = "start";

  // Fill color based on dark mode (matches StepNumber.svelte)
  // Dark mode: white (#ffffff), Light mode: dark gray (#231f20)
  ctx.fillStyle = darkMode ? "#ffffff" : "#231f20";
  ctx.fillText(displayText, x, y);

  ctx.restore();
}

/**
 * Draw word header as a full-width bar at the top of the canvas
 * Style matches WordHeader.svelte: full-width gradient background, centered Georgia Bold text
 * Supports letter highlighting during animation playback.
 *
 * Uses simplifyAndTruncate(word, 12) to match WordHeader.svelte display.
 */
function drawWordHeader(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  word: string | null,
  darkMode: boolean,
  activeStepNumber: number | null,
  difficultyLevel: number | null,
  loopComponents: Set<string> | null,
  rotationPeriod: Period | undefined,
  inversionPeriod: Period | undefined,
  overlayComponents: Set<string> | null = null,
  reflectionAxis?: LoopReflectionAxis,
  turnGlyphEntries?: readonly TurnGlyphEntry[] | null,
  reversalGlyph?: ReversalGlyphData | null,
  showWord: boolean = true
): void {
  if (!word || word.trim() === "") return;

  // A hidden word keeps the strip for the level, turns and LOOP beside it.
  const displayText = showWord ? simplifyRepeatedWord(word) : "";

  const headerHeight = canvasSize * 0.07;

  // Build per-character letterStyles only when highlighting is active.
  // The canvas-native renderer indexes letterStyles by character (not letter-unit);
  // parseLetterUnits gives us the unit count and which unit index is active,
  // and we expand that into a per-character style array matching displayText.
  let letterStyles: Array<{ letter: string; dimmed: boolean }> | undefined;
  const letterUnits = parseLetterUnits(displayText);
  const hasHighlighting =
    activeStepNumber !== null &&
    activeStepNumber >= 1 &&
    letterUnits.length > 0;
  if (hasHighlighting) {
    const activeIndex = (activeStepNumber! - 1) % letterUnits.length;
    letterStyles = [];
    let charIndex = 0;
    for (let unitIdx = 0; unitIdx < letterUnits.length; unitIdx++) {
      const unit = letterUnits[unitIdx]!;
      const dimmed = unitIdx !== activeIndex;
      for (const ch of unit) {
        letterStyles.push({ letter: displayText[charIndex] ?? ch, dimmed });
        charIndex++;
      }
    }
  }

  // Map the app's Period enum values to the package's string literal.
  // The enum values line up ("halved" / "quartered"), but typing the
  // handoff explicitly keeps the package independent of the app enum.
  const periodForRender =
    rotationPeriod === Period.QUARTERED
      ? "quartered"
      : rotationPeriod === Period.HALVED
        ? "halved"
        : undefined;

  const inversionForRender =
    inversionPeriod === Period.QUARTERED
      ? "quartered"
      : inversionPeriod === Period.HALVED
        ? "halved"
        : undefined;

  const glyphImages = textRenderer.buildGlyphMap(displayText);
  const segments = compressWord(displayText);

  renderHeader(ctx, {
    canvasWidth: canvasSize,
    headerHeight,
    word: displayText,
    difficultyLevel: difficultyLevel ?? undefined,
    showDifficultyBadge: difficultyLevel != null,
    loopComponents: (loopComponents ?? undefined) as
      | Set<LOOPComponentId>
      | undefined,
    rotationPeriod: periodForRender,
    inversionPeriod: inversionForRender,
    reflectionAxis,
    overlayComponents: (overlayComponents ?? undefined) as
      | Set<LOOPComponentId>
      | undefined,
    turnGlyphEntries,
    reversalGlyph,
    darkMode,
    letterStyles,
    glyphImages: glyphImages.size > 0 ? glyphImages : undefined,
    compressedSegments: segments.length > 1 || segments.some((s) => s.repeat > 1) ? segments : undefined,
  });
}

/**
 * Parse a display string into TKA letter units.
 * Dash-letters (e.g., "W-", "Φ-") count as one unit.
 * Matches WordHeader.svelte parsedLetters logic.
 */
function parseLetterUnits(text: string): string[] {
  const units: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    const next = text[i + 1];
    if (next === "-") {
      units.push(char + "-");
      i++;
    } else {
      units.push(char);
    }
  }
  return units;
}
