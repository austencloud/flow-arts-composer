import type {
  IDirectRenderer,
  DirectRenderOptions,
  RenderTiming,
} from "./IDirectRenderer";
import type { PictographData } from "../../pictograph/shared/domain/models/pictograph-data";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { PreparedPictographData } from "../../pictograph/shared/domain/models/prepared-pictograph-data";
import { GridMode } from "../../pictograph/grid/domain/enums/grid-enums";
import { getSvgImageCache } from "./svg-image-cache";
import type { DrawableImage } from "./svg-image-cache";
import { getSvgAssetLoader } from "./svg-asset-loader";
import { isDashLetter } from "../../pictograph/tka-glyph/utils/letter-image-getter";
import type { Letter } from "../../foundation/domain/models/letter";
import type { PictographPreparer } from "../../pictograph/shared/services/pictograph-preparer";
import { turnsTupleGenerator } from "../../pictograph/arrow/positioning/placement/services/turns-tuple-generator";
import {
  drawTKAGlyph,
  drawTurnsColumn,
  drawDirectionDot,
  drawSkewBracesGlyph,
  drawElementalGlyph,
  drawPropElementalGlyph,
  drawPlacementGlyph,
  drawSoloMotionGlyph,
  drawReversalIndicators,
} from "./canvas-2d-glyph-renderer";
import {
  wrapSvgContent,
  shouldMirrorProp,
  drawElementWithTransform,
  drawDash,
} from "./canvas-2d-transform-helper";
import { createRenderCanvas } from "./create-render-canvas";
import { drawTintedImage } from "@tka/render-composition";
import type { RenderCanvas } from "./types";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  getGridJoinLayout,
  getGridPoints,
  isBoxGrid,
  joinedPointColors,
  type GridJoinLayout,
} from "@tka/render-core";
import {
  applyJoinedGridFit,
  paintGridPoints,
  paintJoinedGridPoints,
} from "./joined-grid-painter";
import { getJoinedActiveHandPoints } from "./layer-key-deriver";
import { isVisibleMotion } from "../../pictograph/shared/domain/models/motion-data";

import {
  applyColorToSvg,
  getMotionColor,
  SELECTIVE_COLOR_PROP_TYPES,
} from "#lib/shared/utils/svg-color-utils.js";

const VIEWBOX_SIZE = 950;

const GRID_POINT_COLOR_LIGHT = "#000000";
const GRID_POINT_COLOR_DARK = "#ffffff";
// Dark-mode tint for the grid SVGs, which are black on transparent. White at
// 85% alpha reproduces the old `invert(1) opacity(0.85)` canvas filter, but
// through source-in compositing, because node-canvas (the pictograph CLI and
// the server render route) ignores ctx.filter and drew the points black.
const DARK_GRID_TINT = "rgba(255, 255, 255, 0.85)";
const getTurnsTupleGenerator = () => turnsTupleGenerator;

// One broken asset can be requested by every visible cell. Report each unique
// prop/browser failure once so PostHog gets the cause without a grid-sized
// burst of duplicate exceptions.
const reportedPropDrawFailures = new Set<string>();

/**
 * A prop's decoded artwork and the transform it draws with, without a
 * position baked in. `preparePropSprite` resolves this ahead of time (async:
 * it decodes and colors the SVG) so a caller can composite it synchronously
 * later at a position of its own choosing - e.g. mid-motion, interpolated
 * between two beats, where the draw itself has to happen inside a
 * synchronous paint pass.
 */
export interface PreparedPropSprite {
  img: DrawableImage;
  centerX: number;
  centerY: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  mirror: boolean;
}

function reportPropDrawFailure(
  color: HandSide,
  propType: string | undefined,
  viewBox: string | undefined,
  error: unknown
): void {
  const normalizedError =
    error instanceof Error ? error : new Error(String(error));
  const failureKey = [
    color,
    propType ?? "unknown",
    normalizedError.name,
    normalizedError.message,
  ].join(":");
  if (reportedPropDrawFailures.has(failureKey)) return;
  reportedPropDrawFailures.add(failureKey);
  const details = {
    renderer: "canvas2d",
    render_surface: "pictograph",
    prop_color: color,
    prop_type: propType ?? "unknown",
    prop_view_box: viewBox,
    error_name: normalizedError.name,
    error_message: normalizedError.message,
  };
  console.warn("[Canvas2D] Failed to draw prop", details, normalizedError);
  // This renderer also runs inside the composition worker, where PostHog
  // cannot load: posthog.ts imports `$app/env`, which only resolves on the
  // main thread. A static import here made every worker fail at startup
  // (production 2026-10-20/21), so report from the page only, lazily.
  if (typeof document === "undefined") return;
  void import("#lib/shared/analytics/services/posthog.js")
    .then(({ captureException }) => captureException(normalizedError, details))
    .catch(() => {});
}

export class Canvas2DDirectRenderer implements IDirectRenderer {
  private initialized = false;
  private memoryUsage = 0;
  private preparer?: PictographPreparer;

  // Global preparer function that can be set at app initialization
  private static globalPreparerGetter?: () => PictographPreparer | undefined;

  /**
   * Set a global preparer getter function
   * Called once at app initialization to wire up DI container
   */
  static setGlobalPreparerGetter(getter: () => PictographPreparer | undefined) {
    Canvas2DDirectRenderer.globalPreparerGetter = getter;
  }

  constructor(preparer?: PictographPreparer) {
    this.preparer = preparer;
  }

  getName(): string {
    return "canvas2d";
  }

  isSupported(): boolean {
    // Check for OffscreenCanvas (works in workers)
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(1, 1);
      return !!canvas.getContext("2d");
    }
    // Fallback to HTMLCanvasElement (main thread only)
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      return !!canvas.getContext("2d");
    }
    return false;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    // Initialize the asset loader (pre-loads grids)
    const assetLoader = getSvgAssetLoader();
    await assetLoader.initialize();

    this.initialized = true;
  }

  async renderPictograph(
    pictograph: PictographData | StepData,
    options: DirectRenderOptions
  ): Promise<RenderCanvas> {
    const { canvas } = await this.renderPictographWithTiming(
      pictograph,
      options
    );
    return canvas;
  }

  async renderPictographWithTiming(
    pictograph: PictographData | StepData,
    options: DirectRenderOptions
  ): Promise<{ canvas: RenderCanvas; timing: RenderTiming }> {
    const timing: RenderTiming = {
      totalMs: 0,
      setupMs: 0,
      drawMs: 0,
      finalizeMs: 0,
    };

    const totalStart = performance.now();

    // Setup canvas at requested size
    const setupStart = performance.now();
    const canvas = createRenderCanvas(options.size, options.size);

    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) {
      throw new Error("Failed to get 2D context");
    }
    timing.setupMs = performance.now() - setupStart;

    // Draw all elements
    const drawStart = performance.now();
    await this.drawPictograph(
      ctx,
      pictograph as PreparedPictographData,
      options
    );
    timing.drawMs = performance.now() - drawStart;

    timing.finalizeMs = 0;
    timing.totalMs = performance.now() - totalStart;

    return { canvas, timing };
  }

  /**
   * Ensure pictograph has prepared data, calling PictographPreparer if needed
   */
  private async ensurePrepared(
    pictograph: PictographData | StepData,
    options: DirectRenderOptions
  ): Promise<PreparedPictographData> {
    const asPrepared = pictograph as PreparedPictographData;

    // If already prepared, return as-is
    if (asPrepared._prepared) {
      return asPrepared;
    }

    // Try injected preparer first, then global getter
    const preparer =
      this.preparer || Canvas2DDirectRenderer.globalPreparerGetter?.();

    if (preparer) {
      try {
        const prepared = await preparer.prepareSingle(pictograph, {
          fanAppearance: options.visibility.fanAppearance,
          triangleGrip: options.visibility.triangleGrip,
          buugengStyle: options.visibility.buugengStyle,
          triadBuild: options.visibility.triadBuild,
          themeMode: options.visibility.darkMode ? "dark" : "light",
          leftPropType: options.visibility.leftPropType,
          rightPropType: options.visibility.rightPropType,
          handPathMode: options.visibility.handPathMode ?? false,
          leftBuugengFlipped: options.visibility.leftBuugengFlipped,
          rightBuugengFlipped: options.visibility.rightBuugengFlipped,
        });
        return prepared;
      } catch (error) {
        console.warn("[Canvas2D] Failed to prepare pictograph:", error);
      }
    }

    // No preparer available - return unprepared (arrows/props won't render)
    return asPrepared;
  }

  /**
   * Main drawing function - renders all pictograph elements in EXACT SVG order
   */
  private async drawPictograph(
    ctx: CanvasRenderingContext2D,
    pictograph: PreparedPictographData,
    options: DirectRenderOptions
  ): Promise<void> {
    const _totalStart = performance.now();
    const { size, visibility } = options;
    const isDarkMode = visibility.darkMode ?? true;
    const scale = size / VIEWBOX_SIZE;

    // Ensure the pictograph has prepared data
    const prepareStart = performance.now();
    const preparedPictograph = await this.ensurePrepared(pictograph, options);
    const prepared = preparedPictograph._prepared;
    const _prepareTime = performance.now() - prepareStart;

    // 1. Draw background
    if (visibility.showBackground !== false) {
      ctx.fillStyle = isDarkMode ? "#0a0a0f" : "#ffffff";
      ctx.fillRect(0, 0, size, size);
    }

    // 2. Draw grid (skipped entirely when the Grid toggle is off — hides the
    //    base grid, hand points, and non-radial points together)
    const gridStart = performance.now();
    const gridMode = prepared?.gridMode ?? GridMode.DIAMOND;
    // Two joined grids are wider than one: the grids, props and arrows shrink
    // together about the center, and the glyphs drawn after them stay put.
    const joinLayout = prepared?.join
      ? getGridJoinLayout(prepared.join, prepared.joinedGrids ?? gridMode)
      : null;
    if (joinLayout) {
      ctx.save();
      applyJoinedGridFit(ctx, size, joinLayout);
    }
    if (visibility.showGrid === false) {
      // Grid hidden — draw nothing
    } else if (joinLayout) {
      this.drawJoinedGrid(
        ctx,
        size,
        isDarkMode,
        joinLayout,
        visibility.dotGrid
          ? (visibility.handPointVisibility ?? "all")
          : "all",
        preparedPictograph,
        visibility.primaryPropColors
      );
    } else if (visibility.dotGrid) {
      // The layer compositor's grid: painted dots, with only the hand points
      // the setting shows. Drawn before the props, so a prop covers the hand
      // point it sits on, as the live pictograph's grid does.
      this.drawBaseGridOnly(ctx, size, isDarkMode, gridMode);
      this.drawHandPoints(
        ctx,
        size,
        isDarkMode,
        gridMode,
        visibility.handPointVisibility ?? "all",
        visibility.showNonRadialPoints ?? false,
        preparedPictograph
      );
    } else {
      // Full mode: draw complete grid with all points
      await this.drawGrid(
        ctx,
        size,
        gridMode,
        isDarkMode,
        visibility.showNonRadialPoints ?? false
      );
    }
    const _gridTime = performance.now() - gridStart;

    // 3. Draw props (if prepared data exists)
    let propsTime = 0;
    if (prepared && visibility.showProps !== false) {
      const propsStart = performance.now();
      await this.drawProps(ctx, prepared, size, preparedPictograph, options);
      propsTime = performance.now() - propsStart; // eslint-disable-line @typescript-eslint/no-unused-vars
    }

    // 4. Draw arrows (if prepared data exists)
    let arrowsTime = 0;
    if (prepared && visibility.showArrows !== false) {
      const arrowsStart = performance.now();
      await this.drawArrows(ctx, prepared, size, options);
      arrowsTime = performance.now() - arrowsStart; // eslint-disable-line @typescript-eslint/no-unused-vars
    }
    if (joinLayout) ctx.restore();

    // Computed once (when TKA is visible at all) and threaded through to
    // both the braces and the turns column below, instead of each
    // independently calling the generator - but still gated behind
    // visibility.showTKA, matching both call sites' own guard, so a
    // hidden-TKA batch render (e.g. option-picker thumbnails) still pays
    // zero cost for this instead of one generator call per pictograph.
    // null (distinct from the healthy "(s, 0, 0)" default) marks
    // generation failure specifically, so drawDirectionDot below can skip
    // itself instead of misreading a failure as the legitimate "nothing
    // to show" tuple - see that call site for why the distinction matters.
    let turnsTuple: string | null = "(s, 0, 0)";
    if (visibility.showTKA) {
      try {
        turnsTuple =
          getTurnsTupleGenerator().generateTurnsTuple(preparedPictograph);
      } catch {
        turnsTuple = null;
      }
    }

    // 5. Draw TKA glyph (letter)
    let letterDimensions = { width: 100, height: 100 };
    let glyphTime = 0;
    if (visibility.showTKA && preparedPictograph.letter) {
      const glyphStart = performance.now();
      letterDimensions = await drawTKAGlyph(
        ctx,
        preparedPictograph.letter as Letter,
        size,
        isDarkMode
      );
      glyphTime = performance.now() - glyphStart; // eslint-disable-line @typescript-eslint/no-unused-vars

      if (isDashLetter(preparedPictograph.letter)) {
        drawDash(ctx, letterDimensions, scale, isDarkMode);
      }

      // 5b. Skew braces around the letter (skewed-frame beats only) - must
      // come before the turns column so its rightExtent clearance can
      // account for whatever the turns column is about to paint.
      drawSkewBracesGlyph(
        ctx,
        preparedPictograph,
        letterDimensions,
        scale,
        isDarkMode,
        // Both draw functions are no-ops on the "nothing to show" default,
        // so a failed generation (null) can keep using it here safely -
        // only drawDirectionDot below needs to tell the two cases apart.
        turnsTuple ?? "(s, 0, 0)"
      );
    }

    // 6. Draw turn numbers (TurnsColumn - to the RIGHT of letter)
    if (visibility.showTKA && preparedPictograph.motions) {
      await drawTurnsColumn(
        ctx,
        preparedPictograph,
        letterDimensions,
        scale,
        isDarkMode,
        turnsTuple ?? "(s, 0, 0)",
        visibility
      );
    }

    // 7. Draw direction dot (same/opp indicator) - skipped outright when
    // turnsTuple generation failed (null). drawDirectionDot paints a dot
    // for direction "s", which is exactly what the healthy default
    // "(s, 0, 0)" parses to, so falling back to that default here (like
    // the two draw calls above do) would have a throwing generator paint
    // a spurious dot where it used to paint nothing. A healthy generator
    // is unaffected either way.
    if (
      visibility.showTKA &&
      preparedPictograph.letter &&
      preparedPictograph.motions &&
      turnsTuple !== null
    ) {
      drawDirectionDot(
        ctx,
        preparedPictograph,
        letterDimensions,
        scale,
        isDarkMode,
        turnsTuple
      );
    }

    // 9. Draw fused Elemental+TnD glyph (bottom-right corner)
    if (visibility.showTnD || visibility.showElemental) {
      await drawElementalGlyph(
        ctx,
        preparedPictograph,
        gridMode,
        size,
        isDarkMode
      );
    }

    // 9b. Prop timing-and-direction glyph (top-right)
    if (visibility.showPropTnD) {
      await drawPropElementalGlyph(ctx, preparedPictograph, size);
    }

    // 11. Draw Position glyph or Solo motion glyph (top center)
    // When showTKA is false (e.g. ChoreoCard solo mode), skip the baked-in solo
    // glyph — CellRenderer provides its own HTML overlay for locations/turns.
    const singleColor =
      visibility.showLeftMotion === false ||
      visibility.showRightMotion === false;
    if (singleColor && visibility.showTKA) {
      drawSoloMotionGlyph(
        ctx,
        preparedPictograph,
        size,
        isDarkMode,
        visibility.showLeftMotion ?? true,
        visibility.showRightMotion ?? true,
        visibility.handPathMode ?? false
      );
    } else if (visibility.showPlacements) {
      await drawPlacementGlyph(ctx, preparedPictograph, size, isDarkMode);
    }

    // 12. Draw reversal indicators
    if (visibility.showReversals) {
      drawReversalIndicators(
        ctx,
        preparedPictograph,
        size,
        isDarkMode,
        visibility
      );
    }
  }

  /**
   * Draw the grid using actual SVG images
   */
  private async drawGrid(
    ctx: CanvasRenderingContext2D,
    size: number,
    gridMode: GridMode,
    isDarkMode: boolean,
    showNonRadial: boolean
  ): Promise<void> {
    if (gridMode === GridMode.SKEWED) {
      // No artwork is loaded for both families at once, so paint the shared
      // points: the same dots, and the same colors, as the dot grid.
      this.drawBaseGridOnly(ctx, size, isDarkMode, gridMode);
      this.drawHandPoints(ctx, size, isDarkMode, gridMode, "all", false, {
        motions: {},
      });
      return;
    }

    const assetLoader = getSvgAssetLoader();
    const gridType = gridMode === GridMode.BOX ? "box" : "diamond";
    const _scale = size / VIEWBOX_SIZE;

    // For box mode, we need to rotate the diamond grid 45 degrees
    const needsRotation = gridMode === GridMode.BOX;

    // Draw main grid
    const gridImg = assetLoader.getGridImage(
      gridType === "box" ? "diamond" : gridType
    );
    if (gridImg) {
      ctx.save();

      if (needsRotation) {
        // Rotate 45 degrees around center for box mode
        const center = size / 2;
        ctx.translate(center, center);
        ctx.rotate((45 * Math.PI) / 180);
        ctx.translate(-center, -center);
      }

      // Light mode draws the black grid as is; dark mode tints it light.
      if (isDarkMode) {
        drawTintedImage(ctx, gridImg, 0, 0, size, size, DARK_GRID_TINT);
      } else {
        ctx.drawImage(gridImg, 0, 0, size, size);
      }
      ctx.restore();
    }

    // Draw non-radial points overlay if enabled
    if (showNonRadial) {
      const nonRadialImg = assetLoader.getNonRadialPointsImage(
        gridType === "box" ? "diamond" : gridType
      );
      if (nonRadialImg) {
        ctx.save();

        if (needsRotation) {
          const center = size / 2;
          ctx.translate(center, center);
          ctx.rotate((45 * Math.PI) / 180);
          ctx.translate(-center, -center);
        }

        if (isDarkMode) {
          drawTintedImage(ctx, nonRadialImg, 0, 0, size, size, DARK_GRID_TINT);
        } else {
          ctx.drawImage(nonRadialImg, 0, 0, size, size);
        }
        ctx.restore();
      }
    }
  }

  /**
   * Draw only the base grid points (center + outer points). The dot grid
   * adds the hand points with `drawHandPoints`. Box outer points are rings,
   * a skewed grid's box ones included.
   */
  drawBaseGridOnly(
    ctx: CanvasRenderingContext2D,
    size: number,
    isDarkMode: boolean,
    gridMode: GridMode = GridMode.DIAMOND
  ): void {
    const pointColor = isDarkMode
      ? GRID_POINT_COLOR_DARK
      : GRID_POINT_COLOR_LIGHT;

    // Dark mode: slightly transparent white (avoids harsh pure white)
    // Light mode: solid black for maximum clarity
    ctx.save();
    ctx.globalAlpha = isDarkMode ? 0.85 : 1.0;
    ctx.fillStyle = pointColor;
    ctx.strokeStyle = pointColor;
    paintGridPoints(
      ctx,
      getGridPoints(gridMode).filter(
        (point) => point.kind === "center" || point.kind === "outer"
      ),
      size,
      isBoxGrid(gridMode)
    );
    ctx.restore();
  }

  /**
   * The hand points `handPointVisibility` shows ("active": the start and end
   * locations of the visible motions), plus the non-radial points when on.
   */
  private drawHandPoints(
    ctx: CanvasRenderingContext2D,
    size: number,
    isDarkMode: boolean,
    gridMode: GridMode,
    handPointVisibility: "all" | "active" | "none",
    showNonRadial: boolean,
    pictograph: Pick<PreparedPictographData, "motions">
  ): void {
    const lit = (location: string) =>
      [pictograph.motions?.left, pictograph.motions?.right].some(
        (motion) =>
          isVisibleMotion(motion) &&
          (motion.startLocation?.toLowerCase() === location ||
            motion.endLocation?.toLowerCase() === location)
      );
    const points = getGridPoints(gridMode).filter((point) =>
      point.kind === "hand"
        ? handPointVisibility === "all" ||
          (handPointVisibility === "active" && lit(point.location))
        : point.kind === "nonRadial" && showNonRadial
    );

    ctx.save();
    ctx.globalAlpha = isDarkMode ? 0.85 : 1.0;
    ctx.fillStyle = isDarkMode ? GRID_POINT_COLOR_DARK : GRID_POINT_COLOR_LIGHT;
    paintGridPoints(ctx, points, size, isBoxGrid(gridMode));
    ctx.restore();
  }

  /**
   * Both joined grids as dots, with the hand points `handPointVisibility`
   * shows ("active": the points each hand lights in its own grid). Each dot
   * leans toward its hand's color, and spots both grids share toward the mix.
   * Non-radial points are a single-grid overlay and stay off.
   */
  private drawJoinedGrid(
    ctx: CanvasRenderingContext2D,
    size: number,
    isDarkMode: boolean,
    layout: GridJoinLayout,
    handPointVisibility: "all" | "active" | "none",
    pictograph: PreparedPictographData,
    propColors: { left: string; right: string } | null | undefined
  ): void {
    const mode = isDarkMode ? "dark" : "light";
    const colors = joinedPointColors(
      layout.points,
      isDarkMode ? GRID_POINT_COLOR_DARK : GRID_POINT_COLOR_LIGHT,
      {
        left: propColors?.left ?? getMotionColor(HandSide.LEFT, mode),
        right: propColors?.right ?? getMotionColor(HandSide.RIGHT, mode),
      }
    );
    const active =
      handPointVisibility === "active"
        ? getJoinedActiveHandPoints(pictograph)
        : null;
    ctx.save();
    ctx.globalAlpha = isDarkMode ? 0.85 : 1.0;
    paintJoinedGridPoints(
      ctx,
      layout,
      size,
      colors,
      (point) =>
        point.kind !== "hand" ||
        (handPointVisibility !== "none" &&
          (!active ||
            point.members.some((member) =>
              active[member.hand].has(member.location)
            )))
    );
    ctx.restore();
  }

  private async drawProps(
    ctx: CanvasRenderingContext2D,
    prepared: NonNullable<PreparedPictographData["_prepared"]>,
    canvasSize: number,
    pictograph: PreparedPictographData,
    options: DirectRenderOptions
  ): Promise<void> {
    const { propPositions } = prepared;
    const scale = canvasSize / VIEWBOX_SIZE;

    const showLeft = options.visibility.showLeftMotion ?? true;
    const showRight = options.visibility.showRightMotion ?? true;

    for (const color of [HandSide.LEFT, HandSide.RIGHT]) {
      if (color === HandSide.LEFT && !showLeft) continue;
      if (color === HandSide.RIGHT && !showRight) continue;

      const position = propPositions[color];
      if (!position) continue;

      const sprite = await this.preparePropSprite(
        prepared,
        color,
        pictograph,
        options
      );
      if (!sprite) continue;

      try {
        drawElementWithTransform(ctx, sprite.img, {
          x: position.x * scale,
          y: position.y * scale,
          rotation: position.rotation,
          centerX: sprite.centerX,
          centerY: sprite.centerY,
          viewBoxWidth: sprite.viewBoxWidth,
          viewBoxHeight: sprite.viewBoxHeight,
          scale,
          shouldMirror: sprite.mirror,
        });
      } catch (error) {
        reportPropDrawFailure(
          color,
          prepared.propAssets[color]?.propType,
          prepared.propAssets[color]?.viewBox,
          error
        );
      }
    }
  }

  /**
   * Decodes and colors one hand's prop artwork without drawing it. `drawProps`
   * uses this for its own (static-position) draw; a caller that needs to draw
   * the same prop at a position `drawProps` doesn't know about - e.g.
   * interpolated mid-motion - calls this directly and then positions the
   * result itself with `drawElementWithTransform`. One place resolves a
   * prop's artwork, color, and mirroring either way.
   */
  async preparePropSprite(
    prepared: NonNullable<PreparedPictographData["_prepared"]>,
    color: HandSide,
    pictograph: PreparedPictographData,
    options: DirectRenderOptions
  ): Promise<PreparedPropSprite | null> {
    const assets = prepared.propAssets[color];
    if (!assets?.imageSrc) return null;

    try {
      const viewBoxParts = assets.viewBox.split(" ").map(Number);
      const viewBoxWidth = viewBoxParts[0] || 100;
      const viewBoxHeight = viewBoxParts[1] || 100;

      const displayColor = options.visibility.primaryPropColors?.[color];
      const artwork = displayColor
        ? applyColorToSvg(assets.imageSrc, displayColor, {
            sourceColors: [
              getMotionColor(color, "dark"),
              getMotionColor(color, "light"),
            ],
            selectiveColorMode: (
              SELECTIVE_COLOR_PROP_TYPES as readonly string[]
            ).includes(
              String(
                assets.propType ?? pictograph.motions?.[color]?.propType
              ).toLowerCase()
            ),
          })
        : assets.imageSrc;
      const wrapped = wrapSvgContent(
        artwork,
        viewBoxWidth,
        viewBoxHeight,
        false
      );

      const cacheKey = `prop_${color}_${this.hashString(wrapped.svg)}`;
      const img = await getSvgImageCache().getImage(wrapped.svg, cacheKey);
      const mirror = shouldMirrorProp(color, pictograph, options);

      return {
        img,
        centerX: assets.center.x,
        centerY: assets.center.y,
        viewBoxWidth,
        viewBoxHeight,
        mirror,
      };
    } catch (error) {
      reportPropDrawFailure(color, assets.propType, assets.viewBox, error);
      return null;
    }
  }

  private async drawArrows(
    ctx: CanvasRenderingContext2D,
    prepared: NonNullable<PreparedPictographData["_prepared"]>,
    canvasSize: number,
    options: DirectRenderOptions
  ): Promise<void> {
    const { arrowPositions, arrowAssets, arrowMirroring } = prepared;
    const svgCache = getSvgImageCache();
    const scale = canvasSize / VIEWBOX_SIZE;

    const showLeft = options.visibility.showLeftMotion ?? true;
    const showRight = options.visibility.showRightMotion ?? true;
    // Halo color matches the composed background (same isDarkMode the renderer
    // uses for the bg fill), so it is invisible against the background and only
    // shows where the arrow overlaps a same-colored prop. Shared definition.
    const isDarkMode = options.visibility.darkMode ?? true;

    for (const hand of [HandSide.LEFT, HandSide.RIGHT]) {
      if (hand === HandSide.LEFT && !showLeft) continue;
      if (hand === HandSide.RIGHT && !showRight) continue;

      const position = arrowPositions[hand];
      const assets = arrowAssets[hand];
      const mirror = arrowMirroring[hand] ?? false;

      if (!position || !assets?.imageSrc) continue;

      try {
        const viewBoxWidth = assets.viewBox.width || 100;
        const viewBoxHeight = assets.viewBox.height || 100;
        const fullViewBox = assets.viewBox.fullViewBox;

        const displayColor = options.visibility.primaryPropColors?.[hand];
        const artwork = displayColor
          ? applyColorToSvg(assets.imageSrc, displayColor)
          : assets.imageSrc;
        const wrapped = wrapSvgContent(
          artwork,
          viewBoxWidth,
          viewBoxHeight,
          true,
          fullViewBox,
          {
            id: `arrow-halo-${hand}`,
            isDarkMode,
          }
        );

        const cacheKey = `arrow_${hand}_exp_${this.hashString(wrapped.svg)}`;
        const img = await svgCache.getImage(wrapped.svg, cacheKey);

        let viewBoxMinX = 0,
          viewBoxMinY = 0;
        if (fullViewBox) {
          const parts = fullViewBox.split(/\s+/);
          viewBoxMinX = parseFloat(parts[0] || "0") || 0;
          viewBoxMinY = parseFloat(parts[1] || "0") || 0;
        }

        const adjustedCenterX =
          (assets.center?.x ?? viewBoxWidth / 2) -
          viewBoxMinX +
          wrapped.offsetX;
        const adjustedCenterY =
          (assets.center?.y ?? viewBoxHeight / 2) -
          viewBoxMinY +
          wrapped.offsetY;

        drawElementWithTransform(ctx, img, {
          x: position.x * scale,
          y: position.y * scale,
          rotation: position.rotation,
          centerX: adjustedCenterX,
          centerY: adjustedCenterY,
          viewBoxWidth: wrapped.newWidth,
          viewBoxHeight: wrapped.newHeight,
          scale,
          shouldMirror: mirror,
        });
      } catch (error) {
        console.warn(`[Canvas2D] Failed to draw ${hand} arrow:`, error);
      }
    }
  }

  /**
   * Simple string hash for cache keys
   */
  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return String(hash);
  }

  getMemoryUsage(): number {
    return this.memoryUsage;
  }

  dispose(): void {
    this.memoryUsage = 0;
    this.initialized = false;
  }
}

// DIRECT EXPORT - Use this instead of getCanvas2DRenderer()
// This avoids DI container rebuilds when this file changes
export const canvas2DDirectRenderer = new Canvas2DDirectRenderer();
