/**
 * Standalone Pictograph Renderer - Node.js Implementation
 *
 * A properly-implemented renderer that uses the same calculation logic
 * as the Canvas2D browser renderer to achieve pixel-perfect parity.
 *
 * This replaces the half-assed StandalonePictographRenderer.ts that had
 * completely wrong position/rotation calculations.
 */

import { Resvg } from "@resvg/resvg-js";
import { createCanvas, loadImage } from "@napi-rs/canvas/node-canvas.js";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import type { HandSide } from "@tka/tka-types";
import type { HandColorPair } from "@tka/render-composition";

import {
  GridMode,
  Orientation,
  type GridLocation,
  type MotionType,
} from "./enums.js";
import {
  getArrowAnchorCoordinates,
  generateTurnsTuple,
  turnsTupleDirection,
  parseTurnsTuple,
  shouldDisplayTurn,
  getTurnNumberWidth,
  getSlotUnitWidth,
  getSlotOffsetX,
  MARK_GAP,
  calculateTurnPositions,
  turnsColumnHands,
  DIRECTION_DOT,
  getNormalHandPointCoordinates,
  calculatePropPlacement,
  pictographRequiresStrictHandpoints,
  calculateBetaOffset,
  type BetaOffsetInput,
  type BetaMotionInput,
  calculateOrientations,
  type OrientationInput,
  calculateDashLocation,
  type DashLocationInput,
  calculateReversalPositions,
  drawHandColorKey,
  renderHandColorKeySvg,
  applyColorToSvg,
  applyFanFrameColor,
  applyFanPaperContrast,
  SELECTIVE_COLOR_PROP_TYPES,
  BLUE_COLOR_DARK,
  BLUE_COLOR_LIGHT,
  RED_COLOR_DARK,
  RED_COLOR_LIGHT,
  placeGuideArrow,
  resolveFullArrowAssetPath,
  skewArrowArc,
  type SkewArc,
  getGridPoints,
  gridPointsSvg,
  isBoxGrid,
  type GridPointKind,
  getBetaOffsetSize,
  getGridJoinLayout,
  JOINED_GRID_TINT,
  joinedPointColors,
  joinedPointsHands,
  gridJoinPropNudges,
  isGridJoin,
  type GridJoinLayout,
  type GridJoinSpec,
  type JoinVec,
  type MotionType as RenderMotionType,
  type Orientation as RenderOrientation,
  placementFrameRotation,
  rotatePlacementAngleToDisplayed,
  rotatePlacementVectorToDisplayed,
  toCanonicalLocation,
  propArtworkStem,
  PICTOGRAPH_PROP_ARTWORK_DIR,
  drawsHandPaths,
  handPathMotionOverrides,
  shouldMirrorArrow,
} from "@tka/render-core";
// Arrow calculations still use local files (they have MCP-specific logic)
import { calculateArrowLocation } from "./arrow-placement.js";
import { derivePropElementalType } from "./prop-tnd.js";
import {
  calculateArrowAdjustment,
  resolveArrowRotation,
  type ArrowAdjustmentMotion,
  type ArrowAdjustmentPictograph,
} from "./arrow-adjustment.js";
import { ensureGelasioRegistered } from "./gelasio-fonts.js";
import {
  APPROVED_FAN_BUILDS,
  resolveFanBuild,
  type FanBuild,
} from "./fan-builds.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// CONSTANTS (matching Canvas2DDirectRenderer.ts exactly)

const VIEWBOX_SIZE = 950;
const CENTER = VIEWBOX_SIZE / 2; // 475

// Colors imported from shared core
// Use the shared constants for consistency
const BLUE_COLOR = BLUE_COLOR_DARK; // Dark mode blue - bright on dark backgrounds
const RED_COLOR = RED_COLOR_DARK; // Dark mode red - standard red works well

// Glyph positioning (matching real renderer)
const TKA_GLYPH_X = 50;
const TKA_GLYPH_Y = 800;

const VTG_GLYPH_WIDTH = 201.24;
const VTG_GLYPH_HEIGHT = 133.6;
const VTG_OFFSET_PERCENTAGE = 0.04;

const PLACEMENT_GLYPH_Y = 50;
const PLACEMENT_SCALE_FACTOR = 0.75;
const PLACEMENT_SPACING = 25;
const PLACEMENT_ARROW_WIDTH = 88.9;
const PLACEMENT_ARROW_HEIGHT = 34.8;

// Placement letter dimensions (from actual SVG viewBoxes)
const PLACEMENT_LETTER_DIMENSIONS: Record<
  string,
  { width: number; height: number; yOffset: number }
> = {
  alpha: { width: 92.22, height: 100, yOffset: 10.0 },
  beta: { width: 66.05, height: 100, yOffset: 0.0 },
  gamma: { width: 79, height: 100.11, yOffset: 0.0 },
};

// Turn number constants
const TURN_NUMBER_HEIGHT = 45; // All turn numbers have height 45
const TURN_PADDING_X = 15; // Gap between letter and turn numbers
const TURN_TOP_Y = -5; // Y offset for top (blue) turn number
const TURN_NUMBER_WIDTHS: Record<string, number> = {
  "0.5": 80,
  "1": 30,
  "1.5": 80,
  "2": 30,
  "2.5": 83.67,
  "3": 30,
  fl: 42.4,
};

// VTG mode lookup tables
type VTGMode = "SS" | "SO" | "TS" | "TO" | "QS" | "QO";
const DIAMOND_VTG_MAP: Record<
  string,
  VTGMode | ((startPos: string) => VTGMode)
> = {
  A: "SS",
  B: "SS",
  C: "SS",
  D: (startPos) =>
    ["beta3", "beta7"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  E: (startPos) =>
    ["beta3", "beta7"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  F: (startPos) =>
    ["beta3", "beta7"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  G: "TS",
  H: "TS",
  I: "TS",
  J: (startPos) =>
    ["alpha1", "alpha5"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  K: (startPos) =>
    ["alpha1", "alpha5"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  L: (startPos) =>
    ["alpha1", "alpha5"].includes(startPos.toLowerCase()) ? "SO" : "TO",
  M: "QO",
  N: "QO",
  O: "QO",
  P: "QO",
  Q: "QO",
  R: "QO",
  S: "QS",
  T: "QS",
  U: "QS",
  V: "QS",
};

// Elemental glyph constants
const ELEMENTAL_GLYPH_WIDTH = 95;
const ELEMENTAL_GLYPH_HEIGHT = 125;
const ELEMENTAL_OFFSET_PERCENTAGE = 0.04;
// Gap between the hand and prop element icons when both share the top edge.
const PROP_TND_GAP = 20;

// Type1 letters (A-V) - only these show elemental glyphs
const TYPE1_LETTERS = new Set([
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
]);

// Letter to type folder mapping for loading correct SVG glyphs
const LETTER_TYPE_FOLDER: Record<string, string> = {
  // Type 1: Dual-Shift (A-V)
  A: "Type1",
  B: "Type1",
  C: "Type1",
  D: "Type1",
  E: "Type1",
  F: "Type1",
  G: "Type1",
  H: "Type1",
  I: "Type1",
  J: "Type1",
  K: "Type1",
  L: "Type1",
  M: "Type1",
  N: "Type1",
  O: "Type1",
  P: "Type1",
  Q: "Type1",
  R: "Type1",
  S: "Type1",
  T: "Type1",
  U: "Type1",
  V: "Type1",
  // Type 2: Shift (one hand shifts, one static)
  W: "Type2",
  X: "Type2",
  Y: "Type2",
  Z: "Type2",
  Σ: "Type2",
  Δ: "Type2",
  Θ: "Type2",
  Ω: "Type2",
  μ: "Type2",
  ν: "Type2",
  // Type 3: Cross-Shift (Shift + Dash combination)
  "W-": "Type3",
  "X-": "Type3",
  "Y-": "Type3",
  "Z-": "Type3",
  "Σ-": "Type3",
  "Δ-": "Type3",
  "Θ-": "Type3",
  "Ω-": "Type3",
  // Type 4: Dash (one hand dashes, one static)
  Φ: "Type4",
  Ψ: "Type4",
  Λ: "Type4",
  // Type 5: Dual-Dash (both hands dash)
  "Φ-": "Type5",
  "Ψ-": "Type5",
  "Λ-": "Type5",
  // Type 6: Static (no motion)
  α: "Type6",
  β: "Type6",
  γ: "Type6",
  ζ: "Type6",
  η: "Type6",
  τ: "Type6",
  "⊕": "Type6",
};

// VTG mode to elemental type mapping
type ElementalType = "water" | "fire" | "earth" | "air" | "sun" | "moon";
const VTG_TO_ELEMENTAL: Record<VTGMode, ElementalType> = {
  SS: "water", // Split Same
  SO: "fire", // Split Opp
  TS: "earth", // Tog Same
  TO: "air", // Tog Opp
  QS: "sun", // Quarter Same
  QO: "moon", // Quarter Opp
};

export interface MotionInput {
  motionType: string;
  rotationDirection: string;
  startLocation: string;
  endLocation: string;
  startOrientation?: string;
  endOrientation?: string;
  hand: HandSide;
  turns?: number | "fl"; // Includes Level 4 quarter turns such as 0.25, plus "fl" (float)
}

export interface PictographInput {
  letter: string;
  startPlacement?: string;
  endPlacement?: string;
  leftMotion: MotionInput;
  rightMotion: MotionInput;
  gridMode?: string;
  /** Whether the left motion has a reversal (direction change from previous step) */
  leftReversal?: boolean;
  /** Whether the right motion has a reversal (direction change from previous step) */
  rightReversal?: boolean;
  /**
   * Draws each hand on its own grid, the blue grid the anchor. Absent or null
   * draws the one shared grid.
   */
  conjoined?: GridJoinSpec | null;
}

export interface RenderVisibilityOptions {
  darkMode?: boolean;
  size?: number;
  showTKA?: boolean;
  showTND?: boolean;
  showElemental?: boolean;
  /** Prop timing-and-direction element: top-right slot. */
  showPropTnD?: boolean;
  showPlacements?: boolean;
  showReversals?: boolean;
  /** Start-placement legend: L/R swatches in the bottom-centre band. */
  showHandColorKey?: boolean;
  showGrid?: boolean;
  showNonRadialPoints?: boolean;
  showLeftMotion?: boolean;
  showRightMotion?: boolean;
  // Prop type options (null = use default staff)
  leftPropType?: string | null;
  rightPropType?: string | null;
  /** Physical fan build used when either hand holds fan or bigfan. */
  fanAppearance?: FanAppearanceInput | null;
  primaryPropColors?: HandColorPair | null;
  /** When true, use CSS custom properties for colors */
  themeable?: boolean;
  /** When true, omit XML declaration for inline HTML embedding */
  inline?: boolean;
}

export interface FanAppearanceInput {
  build?: FanBuild;
  frameColor?: "black" | "white";
  cover?: "bare" | "covered";
}

interface ResolvedFanAppearance {
  build: FanBuild;
  frameColor: "black" | "white";
  cover: "bare" | "covered";
}

/**
 * A look that is not approved yet resolves to the default build here, so
 * every entry point (cards, single pictographs, stored preferences) agrees.
 */
export function resolveFanAppearance(
  value: FanAppearanceInput | null | undefined,
  approved: readonly FanBuild[] = APPROVED_FAN_BUILDS
): ResolvedFanAppearance {
  return {
    build: resolveFanBuild(value?.build, approved),
    frameColor: value?.frameColor === "white" ? "white" : "black",
    cover: value?.cover === "covered" ? "covered" : "bare",
  };
}

function isFanPropType(propType: string | null): boolean {
  const normalized = propType?.toLowerCase();
  return normalized === "fan" || normalized === "bigfan";
}

function fanAppearanceFile(appearance: ResolvedFanAppearance): string | null {
  if (appearance.build === "pictograph") return null;
  if (appearance.build === "fire") {
    return appearance.cover === "covered"
      ? "fan-fire-covered.svg"
      : "fan-fire.svg";
  }
  if (appearance.build === "day") {
    return appearance.cover === "covered"
      ? "fan-day-covered.svg"
      : "fan-day.svg";
  }
  return `fan-${appearance.build}.svg`;
}

/** A prop ready to draw: its grip position, rotation and colored artwork. */
interface PlacedProp {
  x: number;
  y: number;
  rotation: number;
  /** Artwork viewBox size; the artwork's center sits on the grip. */
  width: number;
  height: number;
  /** Right hands are mirrored to show their anatomy. */
  mirror: boolean;
  content: string;
}

export class StandaloneRenderer {
  private projectRoot: string;

  constructor() {
    // When compiled, code runs from mcp-server/dist/src/core
    // Go up 4 levels to reach project root (dist -> mcp-server -> project root)
    // Check if we're in dist (compiled) or src (dev with tsx)
    const inDist = __dirname.includes("dist");
    this.projectRoot = inDist
      ? join(__dirname, "../../../..") // dist/src/core -> project root
      : join(__dirname, "../../.."); // src/core -> project root
  }

  /**
   * Ensure orientations are calculated for a motion.
   * If startOrientation is not provided, defaults to IN.
   * If endOrientation is not provided, calculates it from motion parameters.
   */
  private ensureOrientations(motion: MotionInput): MotionInput {
    const { startOrientation, endOrientation } = calculateOrientations({
      motionType: motion.motionType,
      turns: motion.turns,
      rotationDirection: motion.rotationDirection,
      startLocation: motion.startLocation,
      endLocation: motion.endLocation,
      startOrientation: motion.startOrientation,
    });

    return {
      ...motion,
      startOrientation: motion.startOrientation || startOrientation,
      endOrientation: motion.endOrientation || endOrientation,
    };
  }

  /**
   * Preprocess pictograph input to ensure all orientations are calculated.
   */
  private preprocessInput(input: PictographInput): PictographInput {
    return {
      ...input,
      leftMotion: this.ensureOrientations(input.leftMotion),
      rightMotion: this.ensureOrientations(input.rightMotion),
    };
  }

  /**
   * Render a pictograph to PNG buffer
   */
  async renderToPng(
    input: PictographInput,
    options: RenderVisibilityOptions = {}
  ): Promise<Buffer> {
    const svg = await this.renderToSvg(input, {
      ...options,
      // Canvas supplies the key below because Resvg cannot rasterize bundled WOFF2 text.
      showHandColorKey: false,
      themeable: false,
      inline: false,
    });
    const size = options.size || 400;
    const png = this.svgToPng(svg, size);
    return options.showHandColorKey
      ? this.drawHandColorKeyOnPng(png, size, input, options)
      : png;
  }

  /**
   * Render to base64-encoded PNG
   */
  async renderToBase64(
    input: PictographInput,
    options: RenderVisibilityOptions = {}
  ): Promise<string> {
    const png = await this.renderToPng(input, options);
    return png.toString("base64");
  }

  /**
   * Render a pictograph to SVG string
   */
  async renderToSvg(
    rawInput: PictographInput,
    options: RenderVisibilityOptions = {}
  ): Promise<string> {
    // Preprocess input to ensure orientations are calculated
    const prepared = this.preprocessInput(rawInput);
    // Two hands draw their hand paths, the way the app prepares them.
    const input = drawsHandPaths(options.leftPropType, options.rightPropType)
      ? {
          ...prepared,
          leftMotion: {
            ...prepared.leftMotion,
            ...handPathMotionOverrides(prepared.leftMotion),
          },
          rightMotion: {
            ...prepared.rightMotion,
            ...handPathMotionOverrides(prepared.rightMotion),
          },
        }
      : prepared;

    const {
      darkMode = true,
      showTKA = true,
      showTND: showTND = false,
      showElemental = false,
      showPropTnD = false,
      showPlacements = false,
      showReversals = false,
      showHandColorKey = false,
      showGrid = true,
      showNonRadialPoints = false,
      showLeftMotion = true,
      showRightMotion = true,
      leftPropType = null,
      rightPropType = null,
      fanAppearance = null,
      primaryPropColors = null,
      themeable = false,
      inline = false,
    } = options;

    const gridMode = this.parseGridMode(input.gridMode);
    const joinLayout = isGridJoin(input.conjoined)
      ? getGridJoinLayout(input.conjoined, gridMode)
      : null;
    const svgParts: string[] = [];
    // Joined grids, props and arrows are drawn into their own group, scaled
    // about the center so they clear the edge glyphs.
    const sceneParts = joinLayout ? [] : svgParts;

    // 1. Background
    const bgColor = this.resolveColor(
      "--dm-bg",
      "#0a0a0f",
      "#ffffff",
      darkMode,
      themeable
    );
    svgParts.push(
      `<g class="svg-bg"><rect width="${VIEWBOX_SIZE}" height="${VIEWBOX_SIZE}" fill="${bgColor}"/></g>`
    );

    // 2. Grid
    if (showGrid) {
      const gridSvg = joinLayout
        ? this.renderJoinedGrid(joinLayout, gridMode, darkMode, themeable, {
            left: this.resolveMotionColor(
              "left",
              darkMode,
              themeable,
              primaryPropColors
            ),
            right: this.resolveMotionColor(
              "right",
              darkMode,
              themeable,
              primaryPropColors
            ),
          })
        : this.renderGrid(
            gridMode,
            darkMode,
            themeable,
            showNonRadialPoints
          );
      if (gridSvg) sceneParts.push(`<g class="svg-grid">${gridSvg}</g>`);
    }

    // 3. Props (using CORRECT placement logic with beta offset)
    // Pass BOTH propTypes to each placeProp call so beta offset can detect when both are hands
    const leftProp = showLeftMotion
      ? this.placeProp(
          input,
          input.leftMotion,
          gridMode,
          darkMode,
          leftPropType,
          rightPropType,
          fanAppearance,
          themeable,
          primaryPropColors,
          joinLayout?.offsets.left
        )
      : null;
    const rightProp = showRightMotion
      ? this.placeProp(
          input,
          input.rightMotion,
          gridMode,
          darkMode,
          leftPropType,
          rightPropType,
          fanAppearance,
          themeable,
          primaryPropColors,
          joinLayout?.offsets.right
        )
      : null;
    if (joinLayout && leftProp && rightProp) {
      this.nudgeJoinedProps(
        joinLayout,
        leftProp,
        rightProp,
        leftPropType,
        rightPropType
      );
    }
    if (leftProp)
      sceneParts.push(
        `<g class="svg-prop svg-prop-blue">${this.propMarkup(leftProp)}</g>`
      );
    if (rightProp)
      sceneParts.push(
        `<g class="svg-prop svg-prop-red">${this.propMarkup(rightProp)}</g>`
      );

    // 4. Arrows (using CORRECT placement logic WITH adjustments)
    if (showLeftMotion) {
      const leftArrow = this.renderArrow(
        input,
        input.leftMotion,
        gridMode,
        darkMode,
        themeable,
        primaryPropColors,
        joinLayout?.offsets.left,
        { left: leftPropType, right: rightPropType }
      );
      if (leftArrow)
        sceneParts.push(`<g class="svg-arrow svg-arrow-blue">${leftArrow}</g>`);
    }
    if (showRightMotion) {
      const rightArrow = this.renderArrow(
        input,
        input.rightMotion,
        gridMode,
        darkMode,
        themeable,
        primaryPropColors,
        joinLayout?.offsets.right,
        { left: leftPropType, right: rightPropType }
      );
      if (rightArrow)
        sceneParts.push(`<g class="svg-arrow svg-arrow-red">${rightArrow}</g>`);
    }

    if (joinLayout && sceneParts.length > 0) {
      svgParts.push(
        `<g class="svg-joined" transform="translate(${CENTER} ${CENTER}) scale(${joinLayout.scale}) translate(${-CENTER} ${-CENTER})">
${sceneParts.join("\n")}
</g>`
      );
    }

    // 5. Placement glyph (top center)
    if (showPlacements && input.startPlacement && input.endPlacement) {
      const placementSvg = this.renderPlacementGlyph(
        input.startPlacement,
        input.endPlacement,
        darkMode,
        themeable
      );
      if (placementSvg)
        svgParts.push(
          `<g class="svg-glyph svg-glyph-placement">${placementSvg}</g>`
        );
    }

    // 6. Elemental glyph (top right) - only for Type1 letters. When the prop
    //    glyph owns the corner, the hand element steps one slot to the left.
    if (showElemental && input.letter && input.startPlacement) {
      const elementalSvg = this.renderElementalGlyph(
        input.letter,
        input.startPlacement,
        darkMode,
        themeable,
        showPropTnD ? ELEMENTAL_GLYPH_WIDTH + PROP_TND_GAP : 0
      );
      if (elementalSvg)
        svgParts.push(
          `<g class="svg-glyph svg-glyph-elemental">${elementalSvg}</g>`
        );
    }

    // 6b. Prop timing-and-direction glyph (top right)
    if (showPropTnD && input.leftMotion && input.rightMotion) {
      const propSvg = this.renderPropTnDGlyph(
        input.leftMotion,
        input.rightMotion
      );
      if (propSvg)
        svgParts.push(`<g class="svg-glyph svg-glyph-prop-tnd">${propSvg}</g>`);
    }

    // 7. TKA Letter glyph with turn numbers (bottom left)
    if (showTKA && input.letter) {
      const letterSvg = this.renderLetterWithTurns(
        input.letter,
        input.leftMotion,
        input.rightMotion,
        darkMode,
        themeable,
        primaryPropColors,
        input.leftMotion && input.rightMotion
          ? turnsTupleDirection(
              generateTurnsTuple(
                input.letter,
                input.leftMotion,
                input.rightMotion
              )
            )
          : null
      );
      if (letterSvg)
        svgParts.push(`<g class="svg-glyph svg-glyph-letter">${letterSvg}</g>`);
    }

    // 8. TnD glyph (bottom right)
    if (showTND && input.letter && input.startPlacement) {
      const vtgSvg = this.renderVTGGlyph(
        input.letter,
        input.startPlacement,
        darkMode,
        themeable
      );
      if (vtgSvg)
        svgParts.push(`<g class="svg-glyph svg-glyph-vtg">${vtgSvg}</g>`);
    }

    // 9. Reversal indicators (left edge)
    if (showReversals && (input.leftReversal || input.rightReversal)) {
      const reversalSvg = this.renderReversalIndicators(
        input.leftReversal ?? false,
        input.rightReversal ?? false,
        darkMode,
        themeable,
        primaryPropColors
      );
      if (reversalSvg)
        svgParts.push(
          `<g class="svg-glyph svg-glyph-reversal">${reversalSvg}</g>`
        );
    }

    // 10. Start-placement hand colour key (bottom centre)
    if (showHandColorKey) {
      const keySvg = this.renderHandColorKey(
        showLeftMotion && !!input.leftMotion,
        showRightMotion && !!input.rightMotion,
        darkMode,
        themeable,
        primaryPropColors
      );
      if (keySvg)
        svgParts.push(`<g class="svg-glyph svg-glyph-hand-key">${keySvg}</g>`);
    }

    const xmlDecl = inline ? "" : `<?xml version="1.0" encoding="UTF-8"?>\n`;
    const halo = `<defs><filter id="arrow-halo" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="${darkMode ? "#0a0a0f" : "white"}"/><feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="${darkMode ? "#0a0a0f" : "white"}"/><feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="${darkMode ? "#0a0a0f" : "white"}"/></filter></defs>`;
    return `${xmlDecl}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}" width="${VIEWBOX_SIZE}" height="${VIEWBOX_SIZE}" role="img" aria-label="Pictograph${input.letter ? ` for letter ${input.letter}` : ""}">${halo}
${svgParts.join("\n")}
</svg>`;
  }

  // ==========================================================================
  // COLOR RESOLUTION
  // ==========================================================================

  private resolveColor(
    cssVar: string,
    darkValue: string,
    lightValue: string,
    darkMode: boolean,
    themeable: boolean
  ): string {
    if (themeable) {
      return `var(${cssVar}, ${darkValue})`;
    }
    return darkMode ? darkValue : lightValue;
  }

  private resolveMotionColor(
    hand: HandSide,
    darkMode: boolean,
    themeable: boolean,
    customColors?: HandColorPair | null
  ): string {
    if (customColors) return customColors[hand];
    return hand === "left"
      ? this.resolveColor(
          "--dm-motion-blue",
          BLUE_COLOR_DARK,
          BLUE_COLOR_LIGHT,
          darkMode,
          themeable
        )
      : this.resolveColor(
          "--dm-motion-red",
          RED_COLOR_DARK,
          RED_COLOR_LIGHT,
          darkMode,
          themeable
        );
  }

  // ==========================================================================
  // GRID RENDERING
  // ==========================================================================

  private renderGrid(
    gridMode: GridMode,
    darkMode: boolean,
    themeable: boolean = false,
    showNonRadial: boolean = false
  ): string {
    // Diamond and box grids paint the shared points, as the app's dot grid
    // does: box is the diamond grid turned 45° clockwise, outer points as
    // rings. Skewed keeps its own artwork.
    if (gridMode !== GridMode.SKEWED) {
      const points = getGridPoints(gridMode).filter(
        (point) => point.kind !== "nonRadial" || showNonRadial
      );
      return this.gridPointsGroup(points, gridMode, darkMode, themeable);
    }
    const gridPath = join(
      this.projectRoot,
      "static/images/grid",
      "skewed_grid.svg"
    );

    if (!existsSync(gridPath)) {
      console.error("[Renderer] Grid file not found:", gridPath);
      return "";
    }

    try {
      let gridSvg = readFileSync(gridPath, "utf-8");

      // Extract inner content
      const innerMatch = gridSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : gridSvg;

      // Grid SVG has several issues to address:
      // 1. Outer circles and center point have NO fill attribute (default black)
      // 2. Hand points use class="normal-hand-point" with fill:currentColor
      // 3. Layer 2 points use fill:none (not visible in normal mode)
      //
      // Solution: Add explicit fill to circles without fill attribute
      const gridColor = this.resolveColor(
        "--dm-grid-point",
        "#ffffff",
        "#000000",
        darkMode,
        themeable
      );
      const opacity = darkMode ? "0.85" : "1.0"; // Solid black in light mode

      // Add fill attribute to circles that don't have one
      // The regex matches <circle that is NOT followed by fill= before the >
      innerContent = innerContent.replace(
        /<circle(?![^>]*fill=)/g,
        `<circle fill="${gridColor}"`
      );

      // Replace currentColor with the grid color (for hand points with fill:currentColor in CSS)
      // The CSS class .normal-hand-point { fill: currentColor } needs the color property set
      if (darkMode) {
        innerContent = innerContent.replace(/#000000/gi, gridColor);
        innerContent = innerContent.replace(/#000(?![\da-f])/gi, gridColor);
        innerContent = innerContent.replace(/black/gi, gridColor);
      }

      return `<g style="color: ${gridColor}" opacity="${opacity}">${innerContent}</g>`;
    } catch (error) {
      console.error("[Renderer] Failed to load grid:", error);
      return "";
    }
  }

  /**
   * The joined grids' points from the shared layout, each in this renderer's
   * grid color leaning toward its hand's color (both hands' where the grids
   * share the spot). Themeable output mixes the theme's CSS colors with
   * color-mix(), by the same share. Box grids draw their outer points as
   * rings, as one box grid does. Non-radial points are a one-grid overlay and
   * stay off.
   */
  private renderJoinedGrid(
    layout: GridJoinLayout,
    gridMode: GridMode,
    darkMode: boolean,
    themeable: boolean,
    handColors: Record<HandSide, string>
  ): string {
    const gridColor = this.gridColor(darkMode, themeable);
    return this.gridPointsGroup(
      layout.points,
      gridMode,
      darkMode,
      themeable,
      themeable
        ? this.themeableJoinedPointColors(layout, gridColor, handColors)
        : joinedPointColors(layout.points, gridColor, handColors)
    );
  }

  private gridColor(darkMode: boolean, themeable: boolean): string {
    return this.resolveColor(
      "--dm-grid-point",
      "#ffffff",
      "#000000",
      darkMode,
      themeable
    );
  }

  /** Grid points in the grid color, or each in its entry of `colors`. */
  private gridPointsGroup(
    points: readonly { kind: GridPointKind; x: number; y: number }[],
    gridMode: GridMode,
    darkMode: boolean,
    themeable: boolean,
    colors?: readonly string[]
  ): string {
    const gridColor = this.gridColor(darkMode, themeable);
    // Solid black in light mode; slightly see-through white in dark mode.
    const opacity = darkMode ? "0.85" : "1.0";
    const box = isBoxGrid(gridMode);
    const circles = colors
      ? points
          .map((point, index) => gridPointsSvg([point], box, colors[index]!))
          .join("")
      : gridPointsSvg(points, box, gridColor);
    return `<g style="color: ${gridColor}" opacity="${opacity}">${circles}</g>`;
  }

  /** `joinedPointColors` for CSS-variable colors, as color-mix() values. */
  private themeableJoinedPointColors(
    layout: GridJoinLayout,
    gridColor: string,
    handColors: Record<HandSide, string>
  ): string[] {
    const handShare = Math.round(JOINED_GRID_TINT * 100);
    const shared = `color-mix(in srgb, ${handColors.left} 50%, ${handColors.right})`;
    return joinedPointsHands(layout.points).map(
      (hands) =>
        `color-mix(in srgb, ${gridColor} ${100 - handShare}%, ${
          hands === "both" ? shared : handColors[hands]
        })`
    );
  }

  // ==========================================================================
  // PROP RENDERING (USING CORRECT PLACEMENT)
  // ==========================================================================

  /**
   * Calculate beta offset when both props end at the same location.
   * Uses comprehensive direction maps that depend on location, orientation, and color.
   */
  private calculateBetaOffsetForProp(
    pictograph: PictographInput,
    motion: MotionInput,
    gridMode: GridMode,
    leftPropType: string | null = null,
    rightPropType: string | null = null
  ): { x: number; y: number } {
    // Build input for beta offset calculation
    // CRITICAL: Pass both prop types so beta-offset can detect when BOTH are hands
    const betaInput: BetaOffsetInput = {
      leftMotion: {
        startLocation: pictograph.leftMotion.startLocation,
        endLocation: pictograph.leftMotion.endLocation,
        endOrientation: pictograph.leftMotion.endOrientation,
        motionType: pictograph.leftMotion.motionType,
        hand: "left",
        propType: leftPropType || undefined,
      },
      rightMotion: {
        startLocation: pictograph.rightMotion.startLocation,
        endLocation: pictograph.rightMotion.endLocation,
        endOrientation: pictograph.rightMotion.endOrientation,
        motionType: pictograph.rightMotion.motionType,
        hand: "right",
        propType: rightPropType || undefined,
      },
      letter: pictograph.letter,
      gridMode,
    };

    // Target motion gets its own propType for offset direction calculation
    const targetPropType =
      motion.hand === "left" ? leftPropType : rightPropType;
    const targetMotion: BetaMotionInput = {
      startLocation: motion.startLocation,
      endLocation: motion.endLocation,
      endOrientation: motion.endOrientation,
      motionType: motion.motionType,
      hand: motion.hand,
      propType: targetPropType || undefined,
    };

    return calculateBetaOffset(betaInput, targetMotion);
  }

  /**
   * Position, rotation and colored artwork for one prop. With `joinOffset`
   * the prop sits on its own joined grid, moved by that offset, and takes no
   * beta offset.
   */
  private placeProp(
    pictograph: PictographInput,
    motion: MotionInput,
    gridMode: GridMode,
    darkMode: boolean,
    leftPropType: string | null = null,
    rightPropType: string | null = null,
    fanAppearance: FanAppearanceInput | null = null,
    themeable: boolean = false,
    customColors?: HandColorPair | null,
    joinOffset?: JoinVec
  ): PlacedProp | null {
    // Get the end location and orientation
    const endLocation = motion.endLocation.toLowerCase() as GridLocation;
    const endOrientation = (
      motion.endOrientation || Orientation.IN
    ).toLowerCase() as Orientation;

    // Use the CORRECTLY PORTED placement calculation
    const placement = calculatePropPlacement(
      endLocation,
      endOrientation,
      gridMode
    );
    const useStrictHandPoints = pictographRequiresStrictHandpoints(
      leftPropType ?? "staff",
      rightPropType ?? "staff"
    );
    const propPosition = useStrictHandPoints
      ? placement
      : {
          ...placement,
          ...getNormalHandPointCoordinates(endLocation, gridMode),
        };

    // Apply beta offset if both props end at the same location
    // Pass BOTH propTypes so hand props get the special "right on right, left on left" logic
    // On joined grids the prop moves by its own grid's offset instead.
    const offset =
      joinOffset ??
      this.calculateBetaOffsetForProp(
        pictograph,
        motion,
        gridMode,
        leftPropType,
        rightPropType
      );
    const finalX = propPosition.x + offset.x;
    const finalY = propPosition.y + offset.y;

    // Determine prop file name - use provided prop type or default to staff
    // Use the current motion's prop type
    const currentPropType =
      motion.hand === "left" ? leftPropType : rightPropType;
    const fanFile = isFanPropType(currentPropType)
      ? fanAppearanceFile(resolveFanAppearance(fanAppearance))
      : null;
    const propFileName =
      fanFile ??
      `${propArtworkStem(currentPropType ?? "staff", motion.hand === "right" ? "right" : "left")}.svg`;
    const propPath = fanFile
      ? join(this.projectRoot, "static/images/props/appearances", propFileName)
      : join(this.projectRoot, "static/images", PICTOGRAPH_PROP_ARTWORK_DIR, propFileName);
    if (!existsSync(propPath)) {
      console.error("[Renderer] Prop file not found:", propPath);
      return null;
    }

    // HAND PROP SPECIAL LOGIC (matching PropPlacer.ts and PropSvg.svelte):
    // 1. Hands should NEVER rotate - always use 0 degrees orientation
    // 2. Right hands are mirrored (scaleX(-1)) to show anatomy correctly.
    const isHand = currentPropType === "hand";
    const isRightHand = isHand && motion.hand === "right";
    const rotation = isHand ? 0 : placement.rotation;

    try {
      const propSvg = readFileSync(propPath, "utf-8");

      // Get viewBox dimensions
      const viewBoxMatch = propSvg.match(/viewBox\s*=\s*"([^"]+)"/i);
      let width = 100,
        height = 100;
      if (viewBoxMatch) {
        const parts = viewBoxMatch[1].split(/\s+/).map(parseFloat);
        width = parts[2] || 100;
        height = parts[3] || 100;
      }

      const color = this.resolveMotionColor(
        motion.hand,
        darkMode,
        themeable,
        customColors
      );
      const colorSuffix = motion.hand === "left" ? "blue" : "red";
      const selectiveColorMode =
        !!currentPropType &&
        (SELECTIVE_COLOR_PROP_TYPES as readonly string[]).includes(
          currentPropType.toLowerCase()
        );

      // Use the same color transform as the browser renderer. Its class/ID
      // suffixing is essential here: blue and red copies of props such as fan
      // both define `.st0`, and an unsuffixed red rule recolors both copies.
      const coloredPropSvg = fanFile
        ? applyFanFrameColor(propSvg, color)
        : applyColorToSvg(propSvg, color, {
            makeClassNamesUnique: true,
            colorSuffix,
            selectiveColorMode,
          });
      const renderedPropSvg = fanFile
        ? applyFanPaperContrast(coloredPropSvg, darkMode ? "dark" : "light")
        : coloredPropSvg;
      const innerMatch = renderedPropSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : renderedPropSvg;

      // App fan appearances share the regular fan's 260×207 pivot box. Big
      // Fan enlarges that same artwork inside its canonical 600×566.9 box so
      // the shared placement math continues to land on the grip.
      if (fanFile && currentPropType?.toLowerCase() === "bigfan") {
        width = 600;
        height = 566.9;
        innerContent = `<g transform="translate(60 92.3731) scale(1.8461538)">${innerContent}</g>`;
      }

      return {
        x: finalX,
        y: finalY,
        rotation,
        width,
        height,
        mirror: isRightHand,
        content: innerContent,
      };
    } catch (error) {
      console.error("[Renderer] Failed to load prop:", error);
      return null;
    }
  }

  private propMarkup(prop: PlacedProp): string {
    // The prop's center point is at the middle of its viewBox
    const centerX = prop.width / 2;
    const centerY = prop.height / 2;

    // Canvas2D renderer draws props at their FULL viewBox dimensions
    // within the 950x950 scene - NO additional scaling
    // Transform: translate to position → rotate → mirror the right hand → translate by -center
    const mirrorTransform = prop.mirror ? " scale(-1, 1)" : "";
    return `<g transform="translate(${prop.x}, ${prop.y}) rotate(${prop.rotation})${mirrorTransform} translate(${-centerX}, ${-centerY})">
  ${prop.content}
</g>`;
  }

  /**
   * Two props on joined grids lying along one line move apart by their beta
   * offset distance, unless an end rests on the other hand.
   */
  private nudgeJoinedProps(
    layout: GridJoinLayout,
    left: PlacedProp,
    right: PlacedProp,
    leftPropType: string | null,
    rightPropType: string | null
  ): void {
    const body = (prop: PlacedProp) => ({
      x: prop.x,
      y: prop.y,
      rotation: prop.rotation,
      halfLength: prop.width / 2,
    });
    const nudges = gridJoinPropNudges(layout.join, body(left), body(right), {
      left: getBetaOffsetSize(leftPropType ?? "staff"),
      right: getBetaOffsetSize(rightPropType ?? "staff"),
    });
    if (!nudges) return;
    left.x += nudges.left.x;
    left.y += nudges.left.y;
    right.x += nudges.right.x;
    right.y += nudges.right.y;
  }

  // ==========================================================================
  // ARROW RENDERING (USING CORRECT PLACEMENT + ADJUSTMENTS)
  // ==========================================================================

  /**
   * With `joinOffset` the arrow is placed for its hand alone (no special
   * placement, and a dash ignores the other hand) on that hand's joined grid.
   */
  private renderArrow(
    pictograph: PictographInput,
    motion: MotionInput,
    gridMode: GridMode,
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null,
    joinOffset?: JoinVec,
    propTypes: { left: string | null; right: string | null } = {
      left: null,
      right: null,
    }
  ): string {
    const motionType = motion.motionType.toLowerCase();

    // A zero-turn static prop stays still, so its canonical arrow is empty.
    // Once turns are added, the prop spins in place and needs the static arrow.
    if (motionType === "static" && (motion.turns ?? 0) === 0) {
      return "";
    }
    // Hands drawing their hand paths cannot spin, so a staying hand has no
    // arrow at any turns, as the app's hand path preparation drops it.
    if (motionType === "static" && drawsHandPaths(propTypes.left, propTypes.right)) {
      return "";
    }

    const startLocation = motion.startLocation.toLowerCase() as GridLocation;
    const endLocation = motion.endLocation.toLowerCase() as GridLocation;
    const startOrientation = motion.startOrientation?.toLowerCase() as
      | Orientation
      | undefined;

    // Box is the diamond placement frame turned 45Â° clockwise. The arrow's
    // location and anchor come from the displayed grid, but its glyph angle and
    // adjustment are looked up as the diamond arrow it presents and then turned
    // back onto the box, as the app's canonical placement frame does.
    const frameRotation = placementFrameRotation(gridMode);
    const canonicalGridMode = frameRotation ? GridMode.DIAMOND : gridMode;
    const toCanonical = (location: string) =>
      toCanonicalLocation(location, frameRotation);

    let location: GridLocation;

    // For DASH motions, use the dash location calculator
    if (motionType === "dash") {
      // Get the "other" motion for dash location calculation
      const otherMotion = joinOffset
        ? undefined
        : motion.hand === "left"
          ? pictograph.rightMotion
          : pictograph.leftMotion;

      const dashLocationInput: DashLocationInput = {
        letter: pictograph.letter,
        motionHand: motion.hand,
        motionStartLocation: motion.startLocation,
        motionEndLocation: motion.endLocation,
        motionTurns: motion.turns,
        motionRotationDirection: motion.rotationDirection,
        otherMotionType: otherMotion?.motionType,
        otherMotionStartLocation: otherMotion?.startLocation,
        otherMotionEndLocation: otherMotion?.endLocation,
        otherMotionTurns: otherMotion?.turns,
        otherMotionRotationDirection: otherMotion?.rotationDirection,
        gridMode,
      };

      location = calculateDashLocation(dashLocationInput) as GridLocation;
    } else {
      location = calculateArrowLocation(
        motionType as MotionType,
        startLocation,
        endLocation
      );
    }

    const position = getArrowAnchorCoordinates(motionType, location, gridMode);
    const canonicalLocation = toCanonical(location) as GridLocation;

    const adjustmentMotion = (
      source: MotionInput,
      hand: MotionInput["hand"]
    ): ArrowAdjustmentMotion => ({
      hand,
      motionType: source.motionType.toLowerCase(),
      rotationDirection: source.rotationDirection,
      startLocation: toCanonical(source.startLocation.toLowerCase()),
      endLocation: toCanonical(source.endLocation.toLowerCase()),
      startOrientation: source.startOrientation,
      endOrientation: source.endOrientation,
      turns: source.turns,
      propType: (hand === "left" ? propTypes.left : propTypes.right) ?? undefined,
    });

    // The app's special placements, rotation overrides and defaults, read in
    // the canonical frame.
    const adjustmentInput: ArrowAdjustmentPictograph = {
      letter: pictograph.letter,
      placementFrame:
        canonicalGridMode === GridMode.SKEWED ? "skewed" : "canonical",
      // Keyed on the displayed grid, as the app's special placements are.
      turnsTuple: generateTurnsTuple(
        pictograph.letter,
        pictograph.leftMotion,
        pictograph.rightMotion
      ),
      leftMotion: adjustmentMotion(pictograph.leftMotion, "left"),
      rightMotion: adjustmentMotion(pictograph.rightMotion, "right"),
    };
    const arrowMotion = adjustmentMotion(motion, motion.hand);
    const solo = { solo: !!joinOffset };

    const rotation = rotatePlacementAngleToDisplayed(
      resolveArrowRotation(adjustmentInput, arrowMotion, canonicalLocation, solo),
      frameRotation
    );
    const [canonicalAdjustX, canonicalAdjustY] = calculateArrowAdjustment(
      adjustmentInput,
      arrowMotion,
      canonicalLocation,
      solo
    );
    const adjustment = rotatePlacementVectorToDisplayed(
      { x: canonicalAdjustX, y: canonicalAdjustY },
      frameRotation
    );

    // A skewed step's arrows sit where the skew guide puts them, as in the app.
    const guidePlacement = placeGuideArrow(
      motion,
      joinOffset
        ? undefined
        : motion.hand === "left"
          ? pictograph.rightMotion
          : pictograph.leftMotion
    );

    // Apply adjustment to placement
    const finalX =
      (guidePlacement?.x ?? position.x + adjustment.x) + (joinOffset?.x ?? 0);
    const finalY =
      (guidePlacement?.y ?? position.y + adjustment.y) + (joinOffset?.y ?? 0);
    const finalRotation = guidePlacement?.rotation ?? rotation;

    // Determine arrow file path based on motion type and start orientation
    const arrowPath = this.getArrowPath(
      motionType,
      startOrientation,
      motion.turns,
      skewArrowArc(motion)
    );
    if (!arrowPath || !existsSync(arrowPath)) {
      console.error("[Renderer] Arrow file not found:", arrowPath);
      return "";
    }

    try {
      let arrowSvg = readFileSync(arrowPath, "utf-8");

      // Get viewBox dimensions
      const viewBoxMatch = arrowSvg.match(/viewBox\s*=\s*"([^"]+)"/i);
      let width = 100,
        height = 100;
      if (viewBoxMatch) {
        const parts = viewBoxMatch[1].split(/\s+/).map(parseFloat);
        width = Math.abs(parts[2]) || 100;
        height = Math.abs(parts[3]) || 100;
      }

      // Extract inner content
      const innerMatch = arrowSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : arrowSvg;

      // Apply color - replace any existing fill colors with the arrow color
      // Arrow SVGs use #2e3192 as their base color
      const color = this.resolveMotionColor(
        motion.hand,
        darkMode,
        themeable,
        customColors
      );

      innerContent = innerContent.replace(/#000000/gi, color);
      innerContent = innerContent.replace(/black/gi, color);
      innerContent = innerContent.replace(/#2e3192/gi, color); // Arrow base color

      const centerX = width / 2;
      const centerY = height / 2;

      // Floats never mirror; anti mirrors clockwise, the rest counter.
      const shouldMirror = shouldMirrorArrow(
        motionType,
        motion.rotationDirection
      );

      // Canvas2D renderer transform order:
      // translate to position → rotate → mirror (if needed) → translate by -center
      const mirrorTransform = shouldMirror ? " scale(-1, 1)" : "";
      return `<g filter="url(#arrow-halo)" transform="translate(${finalX}, ${finalY}) rotate(${finalRotation})${mirrorTransform} translate(${-centerX}, ${-centerY})">
  ${innerContent}
</g>`;
    } catch (error) {
      console.error("[Renderer] Failed to load arrow:", error);
      return "";
    }
  }

  private getArrowPath(
    motionType: string,
    startOrientation: Orientation | undefined,
    turns: number | "fl" | undefined,
    skewArc: SkewArc | null
  ): string {
    // Float turns use a special arrow that's the same regardless of motion type
    // Located at static/images/arrows/float.svg
    if (turns === "fl") {
      return join(this.projectRoot, "static/images/arrows/float.svg");
    }

    return join(
      this.projectRoot,
      "static",
      resolveFullArrowAssetPath({
        motionType: motionType as RenderMotionType,
        startOrientation: startOrientation as RenderOrientation | undefined,
        turns,
        skewArc,
      })
    );
  }

  // ==========================================================================
  // GLYPH RENDERING
  // ==========================================================================

  /**
   * Render turn numbers next to the TKA letter glyph
   */
  private renderTurnNumbers(
    letter: string,
    leftMotion: MotionInput | undefined,
    rightMotion: MotionInput | undefined,
    letterWidth: number,
    letterHeight: number,
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null
  ): string {
    if (!leftMotion || !rightMotion) return "";
    // Same column as the app's TurnsColumn: the turns tuple orders the slots,
    // each number takes its hand's color, sits past the dash, and centers in
    // the wider slot; a halved motion adds its "/" mark.
    const parsed = parseTurnsTuple(
      generateTurnsTuple(letter, leftMotion, rightMotion)
    );
    const hands = turnsColumnHands(letter, leftMotion, rightMotion);
    const positions = calculateTurnPositions(
      { width: letterWidth, height: letterHeight },
      45,
      letter.endsWith("-")
    );
    const slots = [
      { value: parsed.top, halved: parsed.topHalved, hand: hands.top, at: positions.top },
      { value: parsed.bottom, halved: parsed.bottomHalved, hand: hands.bottom, at: positions.bottom },
    ];
    const columnWidth = Math.max(
      ...slots.map((slot) =>
        getSlotUnitWidth(getTurnNumberWidth(slot.value), slot.halved)
      )
    );

    const parts: string[] = [];
    for (const slot of slots) {
      const ownWidth = getTurnNumberWidth(slot.value);
      const x =
        slot.at.x + getSlotOffsetX(columnWidth, ownWidth, slot.halved);
      const color = slot.hand === "left" ? "blue" : "red";
      const draw = (value: number | "fl" | "half", atX: number) =>
        this.renderSingleTurnNumber(
          value,
          atX,
          slot.at.y,
          color,
          darkMode,
        themeable,
          customColors
        );
      if (shouldDisplayTurn(slot.value)) parts.push(draw(slot.value, x));
      if (slot.halved) parts.push(draw("half", x + ownWidth + MARK_GAP));
    }
    return parts.filter(Boolean).join("\n");
  }

  /**
   * Render a single turn number SVG
   */
  private renderSingleTurnNumber(
    turns: number | "fl" | "half",
    x: number,
    y: number,
    color: "blue" | "red",
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null
  ): string {
    // Convert turns value to filename
    const filename = turns === "fl" ? "float.svg" : `${turns}.svg`; // "half" is the halved-motion mark
    const turnPath = join(this.projectRoot, "static/images/numbers", filename);

    if (!existsSync(turnPath)) {
      console.error("[Renderer] Turn number file not found:", turnPath);
      return "";
    }

    try {
      let turnSvg = readFileSync(turnPath, "utf-8");

      // Get viewBox dimensions
      const viewBoxMatch = turnSvg.match(/viewBox\s*=\s*"([^"]+)"/i);
      let viewBox = "0 0 30 45";
      let width = 30,
        height = 45;
      if (viewBoxMatch) {
        viewBox = viewBoxMatch[1];
        const parts = viewBox.split(/\s+/).map(parseFloat);
        width = parts[2] || 30;
        height = parts[3] || 45;
      }

      // Extract inner content
      const innerMatch = turnSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : turnSvg;

      // Apply color - turn numbers use CSS class with fill: #010101
      // IMPORTANT: We must convert CSS class fills to inline fills because multiple
      // embedded SVGs with the same class names (.cls-1) will conflict in the document
      const fillColor = this.resolveMotionColor(
        color === "blue" ? "left" : "right",
        darkMode,
        themeable,
        customColors
      );

      // Remove the entire <defs><style>...</style></defs> block to avoid CSS conflicts
      innerContent = innerContent.replace(/<defs>[\s\S]*?<\/defs>/gi, "");
      // Also remove standalone <style> blocks (float.svg has style without defs wrapper)
      innerContent = innerContent.replace(
        /<style[^>]*>[\s\S]*?<\/style>/gi,
        ""
      );

      // Add inline fill to paths that use CSS classes (cls-1 or st0 depending on SVG source)
      // cls-1 is used by most number SVGs, st0 is used by float.svg
      innerContent = innerContent.replace(
        /class="cls-1"/gi,
        `fill="${fillColor}"`
      );
      innerContent = innerContent.replace(
        /class="st0"/gi,
        `fill="${fillColor}"`
      );

      // Also replace any existing fill colors just in case
      innerContent = innerContent.replace(
        /fill="#010101"/gi,
        `fill="${fillColor}"`
      );
      innerContent = innerContent.replace(
        /fill="#000000"/gi,
        `fill="${fillColor}"`
      );
      innerContent = innerContent.replace(
        /fill="black"/gi,
        `fill="${fillColor}"`
      );
      innerContent = innerContent.replace(
        /stroke="#000000"/gi,
        `stroke="${fillColor}"`
      );

      return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${viewBox}">
  ${innerContent}
</svg>`;
    } catch (error) {
      console.error("[Renderer] Failed to load turn number:", error);
      return "";
    }
  }

  /**
   * Render letter with turn numbers as a combined group
   */
  private renderLetterWithTurns(
    letter: string,
    leftMotion: MotionInput | undefined,
    rightMotion: MotionInput | undefined,
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null,
    direction: "s" | "o" | null = null
  ): string {
    // A dash letter draws its base letter, then the dash beside it, as the
    // app's glyph does; the turns column and direction dot key off the base.
    const hasDash = letter.endsWith("-");
    const baseLetter = hasDash ? letter.slice(0, -1) : letter;
    const typeFolder = LETTER_TYPE_FOLDER[baseLetter] || "Type1";
    const letterPath = join(
      this.projectRoot,
      "static/images/letters_trimmed",
      typeFolder,
      `${baseLetter}.svg`
    );

    if (!existsSync(letterPath)) {
      const textColor = this.resolveColor(
        "--dm-glyph-fill",
        "#e6e6e6",
        "#000000",
        darkMode,
        themeable
      );
      return `<text x="${TKA_GLYPH_X}" y="${TKA_GLYPH_Y + 80}" font-family="Georgia, serif" font-size="100" font-weight="bold" fill="${textColor}">${letter}</text>`;
    }

    try {
      let letterSvg = readFileSync(letterPath, "utf-8");

      // Get the FULL viewBox - including any offset (critical for trimmed letters)
      const viewBoxMatch = letterSvg.match(/viewBox\s*=\s*"([^"]+)"/i);
      let viewBox = "0 0 100 100";
      let width = 100,
        height = 100;
      if (viewBoxMatch) {
        viewBox = viewBoxMatch[1];
        const parts = viewBox.split(/\s+/).map(parseFloat);
        width = parts[2] || 100;
        height = parts[3] || 100;
      }

      // Extract inner content
      const innerMatch = letterSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : letterSvg;

      // Apply dark mode / themeable color
      // Many SVGs don't specify fill color (defaulting to black) - we need to add explicit fill
      const glyphFill = this.resolveColor(
        "--dm-glyph-fill",
        "#e6e6e6",
        "#000000",
        darkMode,
        themeable
      );
      if (darkMode || themeable) {
        innerContent = innerContent.replace(/#000000/gi, glyphFill);
        innerContent = innerContent.replace(/black/gi, glyphFill);
        // For paths without explicit fill, add one (handles SVGs that rely on default black)
        innerContent = innerContent.replace(
          /<path(?![^>]*fill=)/gi,
          `<path fill="${glyphFill}" `
        );
      }

      // Render turn numbers (positioned relative to letter)
      const turnNumbersSvg = this.renderTurnNumbers(
        letter,
        leftMotion,
        rightMotion,
        width,
        height,
        darkMode,
        themeable,
        customColors
      );

      // Same/opposite direction dot: above the letter for "s", below for "o"
      let directionDotSvg = "";
      if (direction) {
        const radius = DIRECTION_DOT.SIZE / 2;
        const dotCenterY =
          direction === "s"
            ? -DIRECTION_DOT.PADDING - radius
            : height + DIRECTION_DOT.PADDING + radius;
        const dotFill = this.resolveColor(
          "--dm-glyph-fill",
          "#ffffff",
          "#231f20",
          darkMode,
          themeable
        );
        directionDotSvg = `<circle cx="${width / 2}" cy="${dotCenterY}" r="${radius}" fill="${dotFill}"/>`;
      }

      let dashSvg = "";
      if (hasDash) {
        const dashFill = this.resolveColor(
          "--dm-glyph-fill",
          "#ffffff",
          "#231f20",
          darkMode,
          themeable
        );
        dashSvg = `<rect x="${width + 10}" y="${(height - 20) / 2}" width="70" height="20" rx="9.5" ry="9.5" fill="${dashFill}"/>`;
      }

      // Combine letter, dash, turn numbers and direction dot in a group
      return `<g transform="translate(${TKA_GLYPH_X}, ${TKA_GLYPH_Y})">
  <svg width="${width}" height="${height}" viewBox="${viewBox}">
    ${innerContent}
  </svg>
${dashSvg}
${turnNumbersSvg}
${directionDotSvg}
</g>`;
    } catch (error) {
      console.error("[Renderer] Failed to load letter:", error);
      const textColor = this.resolveColor(
        "--dm-glyph-fill",
        "#e6e6e6",
        "#000000",
        darkMode,
        themeable
      );
      return `<text x="${TKA_GLYPH_X}" y="${TKA_GLYPH_Y + 80}" font-family="Georgia, serif" font-size="100" font-weight="bold" fill="${textColor}">${letter}</text>`;
    }
  }

  private renderVTGGlyph(
    letter: string,
    startPlacement: string,
    darkMode: boolean,
    themeable: boolean = false
  ): string {
    const vtgMode = this.calculateVTGMode(letter, startPlacement);
    if (!vtgMode) return "";

    const vtgPath = join(
      this.projectRoot,
      "static/images/vtg_glyphs",
      `${vtgMode}.svg`
    );
    if (!existsSync(vtgPath)) {
      console.error("[Renderer] TnD glyph not found:", vtgPath);
      return "";
    }

    try {
      let vtgSvg = readFileSync(vtgPath, "utf-8");

      // Extract inner content
      const innerMatch = vtgSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : vtgSvg;

      // Apply dark mode / themeable color
      // Many SVGs don't specify fill color (defaulting to black) - we need to add explicit fill
      const glyphFill = this.resolveColor(
        "--dm-glyph-fill",
        "#e6e6e6",
        "#000000",
        darkMode,
        themeable
      );
      if (darkMode || themeable) {
        innerContent = innerContent.replace(/#000000/gi, glyphFill);
        innerContent = innerContent.replace(/black/gi, glyphFill);
        // For paths without explicit fill, add one (handles SVGs that rely on default black)
        innerContent = innerContent.replace(
          /<path(?![^>]*fill=)/gi,
          `<path fill="${glyphFill}" `
        );
      }

      // Position in bottom-right corner
      const offsetWidth = VIEWBOX_SIZE * VTG_OFFSET_PERCENTAGE;
      const offsetHeight = VIEWBOX_SIZE * VTG_OFFSET_PERCENTAGE;
      const xPosition = VIEWBOX_SIZE - VTG_GLYPH_WIDTH - offsetWidth;
      const yPosition = VIEWBOX_SIZE - VTG_GLYPH_HEIGHT - offsetHeight;

      return `<g transform="translate(${xPosition}, ${yPosition})">
  <svg width="${VTG_GLYPH_WIDTH}" height="${VTG_GLYPH_HEIGHT}" viewBox="0 0 201.24 133.6">
    ${innerContent}
  </svg>
</g>`;
    } catch (error) {
      console.error("[Renderer] Failed to load TnD glyph:", error);
      return "";
    }
  }

  /**
   * Render elemental glyph (top-right corner)
   * Only shows for Type1 letters (A-V)
   */
  private renderElementalGlyph(
    letter: string,
    startPlacement: string,
    darkMode: boolean,
    themeable: boolean = false,
    xShift: number = 0
  ): string {
    void darkMode;
    void themeable;
    const letterUpper = letter.toUpperCase();

    // Only show for Type1 letters
    if (!TYPE1_LETTERS.has(letterUpper)) {
      return "";
    }

    // Calculate elemental type from VTG mode
    const vtgMode = this.calculateVTGMode(letter, startPlacement);
    if (!vtgMode) return "";

    const elementalType = VTG_TO_ELEMENTAL[vtgMode];
    if (!elementalType) return "";

    const markup = this.loadElementalGlyphMarkup(elementalType);
    return markup ? this.placeElementalGlyph(markup, xShift) : "";
  }

  /**
   * Prop timing-and-direction glyph: the props' element (spin direction and
   * start-bearing phase, not the hand paths) in the top-right slot. Mirrors
   * ElementalGlyph.svelte corner="top-right".
   */
  private renderPropTnDGlyph(left: MotionInput, right: MotionInput): string {
    const elementalType = derivePropElementalType(left, right);
    if (!elementalType) return "";
    const markup = this.loadElementalGlyphMarkup(elementalType);
    if (!markup) return "";

    return this.placeElementalGlyph(markup, 0);
  }

  /** Load one element icon and inline its class fills and gradient defs. */
  private loadElementalGlyphMarkup(
    elementalType: ElementalType
  ): { viewBox: string; innerContent: string; defsBlock: string } | null {
    const elementalPath = join(
      this.projectRoot,
      "static/images/elements",
      `${elementalType}.svg`
    );
    if (!existsSync(elementalPath)) {
      console.error("[Renderer] Elemental glyph not found:", elementalPath);
      return null;
    }

    try {
      let elementalSvg = readFileSync(elementalPath, "utf-8");

      // Extract viewBox from original SVG
      const viewBoxMatch = elementalSvg.match(/viewBox="([^"]+)"/i);
      const viewBox = viewBoxMatch ? viewBoxMatch[1] : "0 0 95 125";

      // Extract inner content
      const innerMatch = elementalSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
      let innerContent = innerMatch ? innerMatch[1] : elementalSvg;

      // Parse CSS classes and their fill colors from <style> block
      const styleMatch = innerContent.match(/<style>([\s\S]*?)<\/style>/i);
      const classToFill: Record<string, string> = {};

      if (styleMatch) {
        const styleContent = styleMatch[1];
        // Match patterns like ".cls-1 { fill: #63b7cd; }" or ".cls-3 { fill: url(#Sky_4); }"
        const classMatches = styleContent.matchAll(
          /\.(cls-\d+|st\d+)\s*\{[^}]*fill:\s*([^;}\s]+)/gi
        );
        for (const match of classMatches) {
          classToFill[match[1]] = match[2];
        }
      }

      // Extract gradient definitions (linearGradient, radialGradient) - need to preserve these
      const defsMatch = innerContent.match(/<defs>([\s\S]*?)<\/defs>/i);
      let gradientDefs = "";
      if (defsMatch) {
        // Extract only gradient definitions, not the style block
        const defsContent = defsMatch[1];
        const gradientMatches = defsContent.match(
          /<linearGradient[\s\S]*?<\/linearGradient>|<radialGradient[\s\S]*?<\/radialGradient>/gi
        );
        if (gradientMatches) {
          // Make gradient IDs unique by prefixing with element type
          gradientDefs = gradientMatches
            .join("\n")
            .replace(/id="([^"]+)"/g, `id="${elementalType}_$1"`)
            .replace(
              /xlink:href="#([^"]+)"/g,
              `xlink:href="#${elementalType}_$1"`
            );
        }
      }

      // Remove entire defs block (we'll add gradients back separately)
      innerContent = innerContent.replace(/<defs>[\s\S]*?<\/defs>/gi, "");

      // Replace CSS classes with inline fill attributes
      for (const [className, fillValue] of Object.entries(classToFill)) {
        // Update gradient references to use unique IDs
        let actualFill = fillValue;
        if (fillValue.startsWith("url(#")) {
          actualFill = fillValue.replace(
            /url\(#([^)]+)\)/,
            `url(#${elementalType}_$1)`
          );
        }
        const classRegex = new RegExp(`class="${className}"`, "gi");
        innerContent = innerContent.replace(classRegex, `fill="${actualFill}"`);
      }

      // Also handle fill-rule if present (fire uses this)
      innerContent = innerContent.replace(/fill-rule:\s*evenodd;?/gi, "");
      // Add fill-rule as attribute where needed (check if cls-1 or cls-2 had fill-rule)
      if (styleMatch && styleMatch[1].includes("fill-rule: evenodd")) {
        innerContent = innerContent.replace(
          /<path /g,
          '<path fill-rule="evenodd" '
        );
      }

      const defsBlock = gradientDefs ? `<defs>${gradientDefs}</defs>` : "";
      return { viewBox, innerContent, defsBlock };
    } catch (error) {
      console.error("[Renderer] Failed to load elemental glyph:", error);
      return null;
    }
  }

  /** Place a loaded element icon in the top-right slot (matching ElementalGlyph.svelte). */
  private placeElementalGlyph(
    markup: { viewBox: string; innerContent: string; defsBlock: string },
    xShift: number
  ): string {
    const offsetWidth = VIEWBOX_SIZE * ELEMENTAL_OFFSET_PERCENTAGE;
    const offsetHeight = VIEWBOX_SIZE * ELEMENTAL_OFFSET_PERCENTAGE;
    const xPosition =
      VIEWBOX_SIZE - ELEMENTAL_GLYPH_WIDTH - offsetWidth - xShift;
    const yPosition = offsetHeight;

    return `<g>
  ${markup.defsBlock}
  <svg x="${xPosition}" y="${yPosition}" width="${ELEMENTAL_GLYPH_WIDTH}" height="${ELEMENTAL_GLYPH_HEIGHT}" viewBox="${markup.viewBox}" preserveAspectRatio="xMidYMid meet">
    ${markup.innerContent}
  </svg>
</g>`;
  }

  private renderPlacementGlyph(
    startPlacement: string,
    endPlacement: string,
    darkMode: boolean,
    themeable: boolean = false
  ): string {
    const startGroup = this.extractPlacementGroup(startPlacement);
    const endGroup = this.extractPlacementGroup(endPlacement);

    if (!startGroup || !endGroup) return "";

    const groupToSvg: Record<string, string> = {
      alpha: "α.svg",
      beta: "β.svg",
      gamma: "γ.svg",
    };

    const startFileName = groupToSvg[startGroup];
    const endFileName = groupToSvg[endGroup];

    if (!startFileName || !endFileName) return "";

    const startPath = join(
      this.projectRoot,
      "static/images/letters_trimmed/Type6",
      startFileName
    );
    const endPath = join(
      this.projectRoot,
      "static/images/letters_trimmed/Type6",
      endFileName
    );
    const arrowPath = join(this.projectRoot, "static/images/arrow.svg");

    if (
      !existsSync(startPath) ||
      !existsSync(endPath) ||
      !existsSync(arrowPath)
    ) {
      console.error("[Renderer] Placement glyph files not found");
      return "";
    }

    try {
      // Load SVG and extract both content and viewBox
      const loadAndProcess = (
        filePath: string,
        isArrow: boolean = false
      ): { content: string; viewBox: string } => {
        const svg = readFileSync(filePath, "utf-8");

        // Extract viewBox from original SVG
        const viewBoxMatch = svg.match(/viewBox="([^"]+)"/i);
        const viewBox = viewBoxMatch ? viewBoxMatch[1] : "0 0 100 100";

        // Extract inner content
        const innerMatch = svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
        let content = innerMatch ? innerMatch[1] : svg;

        // Remove CSS style blocks (resvg doesn't handle CSS in nested SVGs)
        content = content.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "");

        const fillColor = this.resolveColor(
          "--dm-glyph-fill",
          "#e6e6e6",
          "#231F20",
          darkMode,
          themeable
        );

        if (isArrow) {
          // Arrow SVG uses .st0 for stroke line, .st1 for fill polygon
          content = content.replace(
            /class="st0"/gi,
            `fill="none" stroke="${fillColor}" stroke-width="4" stroke-miterlimit="10"`
          );
          content = content.replace(/class="st1"/gi, `fill="${fillColor}"`);
        } else {
          // Placement letters (α, β, γ) - add fill to paths without one
          content = content.replace(
            /<path(?![^>]*fill)/g,
            `<path fill="${fillColor}"`
          );
        }

        // Replace any remaining color references
        if (darkMode || themeable) {
          content = content.replace(/#231F20/gi, fillColor);
          content = content.replace(/#000000/gi, fillColor);
          content = content.replace(/black/gi, fillColor);
        }
        return { content, viewBox };
      };

      const start = loadAndProcess(startPath);
      const end = loadAndProcess(endPath);
      const arrow = loadAndProcess(arrowPath, true); // isArrow = true

      // Use max letter width (92.22) for consistent spacing, same as browser
      const LETTER_WIDTH = 92.22;
      const LETTER_HEIGHT = 100;

      // Calculate dimensions
      const scaledLetterWidth = LETTER_WIDTH * PLACEMENT_SCALE_FACTOR;
      const scaledLetterHeight = LETTER_HEIGHT * PLACEMENT_SCALE_FACTOR;
      const scaledArrowWidth = PLACEMENT_ARROW_WIDTH * PLACEMENT_SCALE_FACTOR;
      const scaledArrowHeight = PLACEMENT_ARROW_HEIGHT * PLACEMENT_SCALE_FACTOR;

      // Calculate positions (matching browser's PlacementGlyph.svelte exactly)
      const centerLine = scaledLetterHeight / 2;
      const startX = 0;
      const startY = centerLine - scaledLetterHeight / 2;
      const arrowX =
        scaledLetterWidth + PLACEMENT_SPACING * PLACEMENT_SCALE_FACTOR;
      const arrowY = centerLine - scaledArrowHeight / 2;
      const endX = scaledLetterWidth + scaledArrowWidth + PLACEMENT_SPACING;
      const endY = centerLine - scaledLetterHeight / 2;

      // Total width for centering (browser uses: scaledLetterWidth + scaledArrowWidth + scaledLetterWidth + SPACING)
      const totalWidth =
        scaledLetterWidth +
        scaledArrowWidth +
        scaledLetterWidth +
        PLACEMENT_SPACING;
      const groupX = VIEWBOX_SIZE / 2 - totalWidth / 2;

      // Use the actual viewBox from each SVG file, preserving aspect ratio with preserveAspectRatio="xMidYMid meet"
      return `<g transform="translate(${groupX}, ${PLACEMENT_GLYPH_Y})">
  <svg x="${startX}" y="${startY}" width="${scaledLetterWidth}" height="${scaledLetterHeight}" viewBox="${start.viewBox}" preserveAspectRatio="xMidYMid meet">
    ${start.content}
  </svg>
  <svg x="${arrowX}" y="${arrowY}" width="${scaledArrowWidth}" height="${scaledArrowHeight}" viewBox="${arrow.viewBox}" preserveAspectRatio="xMidYMid meet">
    ${arrow.content}
  </svg>
  <svg x="${endX}" y="${endY}" width="${scaledLetterWidth}" height="${scaledLetterHeight}" viewBox="${end.viewBox}" preserveAspectRatio="xMidYMid meet">
    ${end.content}
  </svg>
</g>`;
    } catch (error) {
      console.error("[Renderer] Failed to render placement glyph:", error);
      return "";
    }
  }

  // ==========================================================================
  // REVERSAL INDICATOR RENDERING
  // ==========================================================================

  /**
   * Render reversal indicators on the left edge of the pictograph.
   * Uses the shared core calculateReversalPositions for consistent positioning
   * across both browser and MCP renderers.
   *
   * Positioning (from unified core, matching ReversalIndicators.svelte):
   * - Single reversal: dot is centered vertically at CENTER_Y (475)
   * - Both reversals: RED on top, BLUE on bottom, spaced by DOT_SPACING
   * - All dots are at X_POSITION (71.5) on the left edge
   */
  private renderReversalIndicators(
    leftReversal: boolean,
    rightReversal: boolean,
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null
  ): string {
    // Use shared core calculation for positioning
    const { dots } = calculateReversalPositions(
      leftReversal,
      rightReversal,
      darkMode
    );

    if (dots.length === 0) return "";

    const circles = dots.map((dot) => {
      const hand =
        dot.color === BLUE_COLOR_DARK || dot.color === BLUE_COLOR_LIGHT
          ? "left"
          : "right";
      const fill = this.resolveMotionColor(
        hand,
        darkMode,
        themeable,
        customColors
      );
      return `<circle cx="${dot.cx}" cy="${dot.cy}" r="${dot.r}" fill="${fill}"/>`;
    });

    return `<g class="reversal-indicators">${circles.join("\n")}</g>`;
  }

  /**
   * Start-placement hand colour key. Geometry comes from the shared
   * calculateHandColorKeyLayout so this matches PictographRenderer exactly.
   */
  private renderHandColorKey(
    showLeft: boolean,
    showRight: boolean,
    darkMode: boolean,
    themeable: boolean = false,
    customColors?: HandColorPair | null
  ): string {
    const textColor = this.resolveColor(
      "--dm-text-color",
      "#ffffff",
      "#231f20",
      darkMode,
      themeable
    );
    return renderHandColorKeySvg({
      showLeft,
      showRight,
      centerX: VIEWBOX_SIZE / 2,
      textColor,
      colorForHand: (hand) =>
        this.resolveMotionColor(hand, darkMode, themeable, customColors),
    });
  }

  /** Draw the complete key with bundled Gelasio after Resvg draws every other glyph. */
  private async drawHandColorKeyOnPng(
    png: Buffer,
    size: number,
    input: PictographInput,
    options: RenderVisibilityOptions
  ): Promise<Buffer> {
    ensureGelasioRegistered();
    const canvas = createCanvas(size, size);
    const context = canvas.getContext("2d");
    context.drawImage(await loadImage(png), 0, 0, size, size);

    const scale = size / VIEWBOX_SIZE;
    const darkMode = options.darkMode !== false;
    drawHandColorKey(context, {
      showLeft: (options.showLeftMotion ?? true) && !!input.leftMotion,
      showRight: (options.showRightMotion ?? true) && !!input.rightMotion,
      scale,
      centerX: (VIEWBOX_SIZE / 2) * scale,
      textColor: darkMode ? "#ffffff" : "#231f20",
      colorForHand: (hand) =>
        this.resolveMotionColor(
          hand,
          darkMode,
          false,
          options.primaryPropColors
        ),
    });
    return canvas.toBuffer("image/png");
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  private parseGridMode(gridMode?: string): GridMode {
    if (!gridMode) return GridMode.DIAMOND;
    const normalized = gridMode.toLowerCase();
    if (normalized === "box") return GridMode.BOX;
    if (normalized === "skewed") return GridMode.SKEWED;
    return GridMode.DIAMOND;
  }

  private calculateVTGMode(
    letter: string,
    startPlacement: string
  ): VTGMode | null {
    const letterUpper = letter.toUpperCase();
    if (letterUpper.length !== 1 || letterUpper < "A" || letterUpper > "V") {
      return null;
    }

    const modeOrFunction = DIAMOND_VTG_MAP[letterUpper];
    if (!modeOrFunction) return null;

    if (typeof modeOrFunction === "function") {
      return modeOrFunction(startPlacement);
    }
    return modeOrFunction;
  }

  private extractPlacementGroup(placement: string): string | null {
    const match = placement.match(/[a-z]+/i);
    return match ? match[0].toLowerCase() : null;
  }

  private svgToPng(svg: string, size: number): Buffer {
    const resvg = new Resvg(svg, {
      fitTo: {
        mode: "width",
        value: size,
      },
      font: {
        loadSystemFonts: true,
      },
    });

    const pngData = resvg.render();
    return Buffer.from(pngData.asPng());
  }
}

// Singleton instance
let rendererInstance: StandaloneRenderer | null = null;

export function getStandaloneRenderer(): StandaloneRenderer {
  if (!rendererInstance) {
    rendererInstance = new StandaloneRenderer();
  }
  return rendererInstance;
}
