import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { StartPlacementData } from "#lib/shared/foundation/domain/models/start-placement-data.js";
import type { PictographData } from "../../pictograph/shared/domain/models/pictograph-data";
import type { StepLabels } from "./step-number-renderer";
import type { SequenceData } from "../../foundation/domain/models/sequence-data";
import { PropType } from "../../pictograph/prop/domain/enums/prop-type";
import type { PictographVisibilityOptions } from "../utils/pictograph-to-svg";
import { createStartPlacementFromBeatStart } from "#lib/shared/create/services/sequence-transforms.js";
import { gridJoinCellResolver, isGridJoin } from "@tka/render-core";
// These 5 imports are loaded dynamically at usage sites to avoid pulling
// Svelte stores and $app/env into the composition worker bundle.
// See: getVisibilitySettings(), renderPictographDirect(), storePictographBlob()
import type { PreviewCellRenderOptions } from "../../sequence-viewer/services/preview-cell-renderer";
import type { SequenceExportOptions } from "../domain/models/sequence-export-options";
import type { CompositionProgressCallback } from "./types";
import type { TextRenderer } from "./text-renderer";
import type { PictographBlobCache } from "./pictograph-blob-cache";
import type { PictographKeyHasher } from "#lib/shared/render/services/pictograph-key-hasher.js";
import type { PictographMemoryCache } from "./pictograph-memory-cache";
import type { Canvas2DDirectRenderer } from "./canvas-2d-direct-renderer";
import type { LayerCompositor } from "./layer-compositor";
import { drawStepNumber, stepLabelFor } from "./step-number-renderer";
import { drawHandColorKey } from "./canvas-2d-glyph-renderer";
import { isVisibleMotion } from "../../pictograph/shared/domain/models/motion-data";
import type { QRCodeGenerator } from "../../qr/services/qr-code-generator";
import { ShortCodeShareError } from "../../qr/domain/short-code-error";
import { IncompleteWordError } from "../../foundation/services/word-deriver";
import {
  blobToImage,
  canvasToImage,
  imageToBlob,
} from "./image-format-converter";
import { createRenderCanvas } from "./create-render-canvas";
import type { RenderCanvas } from "./types";
import { findEmptyCellForQR } from "./cell-border-renderer";
import {
  renderDurationBadge,
  stepHasDurationBadge,
} from "@tka/render-composition";
import {
  computeCardFrontLayout,
  paintCardFrontBackground,
  paintCardFrontChrome,
  buildCellLayerOptions,
} from "./card-front-assembler";
import type {
  CardFrontLayout,
  CardFrontChromeDeps,
} from "./card-front-assembler";
import type { LayerRenderOptions, LayerVisibility } from "./types";
import { composeCardImage as composeCardImageFn } from "./card-composer";
import { ensureCardFonts } from "./gelasio-fonts";
import { getSvgAssetLoader } from "./svg-asset-loader";
import { getLetterImagePath } from "../../pictograph/tka-glyph/utils/letter-image-getter";
import {
  getTurnNumberImagePath,
  parseTurnsTuple,
  type TurnValue,
} from "../../pictograph/tka-glyph/utils/turn-tuple-parser";
import { turnsTupleGenerator } from "../../pictograph/arrow/positioning/placement/services/turns-tuple-generator";
// mandala geometry calculate() loaded dynamically to keep its dependency graph out of the worker bundle until needed
import { renderMandalaToCanvas } from "../../mandala/services/mandala-renderer";
import { cardMandalaPalette } from "../../mandala/domain/mandala-palette";
import { mandalaGridJoinOffsets } from "../../mandala/services/mandala-grid-join";
import { pairTipEnds } from "../../pictograph/prop/domain/prop-tip-ends";
import {
  cardMandalaSquare,
  getMandalaPlacements,
} from "../../sequence-viewer/services/get-mandala-placements";
import type { PreparedPictographData } from "../../pictograph/shared/domain/models/prepared-pictograph-data";
import type { CardExportTrace } from "./card-export-trace";

const yieldToEventLoop: () => Promise<void> =
  (
    globalThis as unknown as Record<string, Record<string, () => Promise<void>>>
  ).scheduler?.yield?.bind(
    (globalThis as unknown as Record<string, unknown>).scheduler
  ) ?? (() => new Promise<void>((r) => setTimeout(r, 0)));

// While a card's asset prefetch is in flight, report activity this often so a
// slow origin cannot look like a wedged render. Bounded so a genuinely stuck
// asset chain still lets the render queue reclaim its slot; each individual
// request is already capped by assetFetch's own timeout.
const PREFETCH_HEARTBEAT_MS = 3_000;
const PREFETCH_HEARTBEAT_MAX_MS = 60_000;

/**
 * Await `work`, calling `beat` every PREFETCH_HEARTBEAT_MS while it runs, for
 * at most PREFETCH_HEARTBEAT_MAX_MS. The same bounded sign of life the
 * prefetch burst gives, for one cell's render: a cell whose placement data is
 * still downloading is slow, not wedged.
 */
async function withHeartbeat<T>(
  work: Promise<T>,
  beat: (() => void) | undefined
): Promise<T> {
  if (!beat) return work;
  const startedAt = Date.now();
  const heartbeat = setInterval(() => {
    if (Date.now() - startedAt < PREFETCH_HEARTBEAT_MAX_MS) beat();
  }, PREFETCH_HEARTBEAT_MS);
  try {
    return await work;
  } finally {
    clearInterval(heartbeat);
  }
}

/**
 * The visibility one cell is rasterized with. Shared by the serial raster loop
 * and the parallel asset prefetch so both derive the same preparer cache key.
 * If the two ever drifted, the prefetch would silently warm nothing.
 */
function resolveCellVisibility(
  base: PictographVisibilityOptions | undefined,
  leftPropType?: PropType,
  rightPropType?: PropType
): PictographVisibilityOptions {
  return {
    ...base,
    leftPropType: leftPropType ?? base?.leftPropType,
    rightPropType: rightPropType ?? base?.rightPropType,
  };
}

export class ImageComposer {
  private layer1Hits = 0;
  private layer1Misses = 0;
  private layer2Hits = 0;
  private layer2Misses = 0;

  private compositionL2Hits = 0;
  private compositionL1Hits = 0;
  private compositionFreshRenders = 0;

  private canvas2DInitialized = false;

  private useCompositionalCaching = true;

  constructor(
    private readonly TextRenderer: TextRenderer,
    private readonly blobCache: PictographBlobCache,
    private readonly keyHasher: PictographKeyHasher,
    private readonly memoryCache: PictographMemoryCache,
    private readonly canvas2DRenderer: Canvas2DDirectRenderer,
    private readonly layerCompositor?: LayerCompositor,
    private qrCodeGenerator?: QRCodeGenerator
  ) {}

  setQRCodeGenerator(generator: QRCodeGenerator): void {
    this.qrCodeGenerator = generator;
  }

  // Resolves once the arrow placement stores (special, default, global and
  // prop-geometry overrides) have loaded. The main-thread composer is given one
  // so no cell is positioned, and then cached, with half the placement tiers
  // missing. The worker composer has none: its stores arrive pre-loaded in the
  // seed snapshot.
  private placementReady: (() => Promise<void>) | null = null;

  // Synchronous "have all four placement stores loaded" check, injected beside
  // placementReady (this module must not import the Firebase-bound owner). A
  // cell prepared while it reads false is provisional: drawn with default arrow
  // spots, so it is kept only in this composer's memory cache, under a key that
  // is read only while the data is still missing, and never written to
  // IndexedDB. Absent (the worker composer, tests) means always loaded.
  private isPlacementLoaded: (() => boolean) | null = null;

  setPlacementReadiness(
    ready: () => Promise<void>,
    isLoaded?: () => boolean
  ): void {
    this.placementReady = ready;
    this.isPlacementLoaded = isLoaded ?? null;
  }

  // composeCardFrontParallel runs cell rasterization on a worker pool but reuses
  // this composer for glyph preload, visibility resolution, chrome deps, the
  // duration badge, and the per-cell main-thread fallback. These thin accessors
  // expose exactly what that path needs without duplicating composer state.

  async preloadHeaderGlyphs(word: string): Promise<void> {
    await this.TextRenderer.preloadGlyphImagesForWord(word);
  }

  async resolveVisibilitySettings(
    options: Partial<SequenceExportOptions>
  ): Promise<PictographVisibilityOptions> {
    const v = await this.getVisibilitySettings(options.visibilityOverrides);
    if (options.leftVisible === false) v.showLeftMotion = false;
    if (options.rightVisible === false) v.showRightMotion = false;
    if (v.showLeftMotion === false || v.showRightMotion === false)
      v.showTKA = false;
    return v;
  }

  get textRenderer() {
    return this.TextRenderer;
  }

  get qrGenerator() {
    return this.qrCodeGenerator;
  }

  drawDurationBadgePublic(
    ctx: CanvasRenderingContext2D,
    duration: number,
    x: number,
    y: number,
    size: number,
    dark: boolean
  ): void {
    this.drawDurationBadge(ctx, duration, x, y, size, dark);
  }

  async composeCellMainThread(
    prepared: PreparedPictographData,
    options: LayerRenderOptions,
    visibility: LayerVisibility,
    stepNumber: number | undefined
  ): Promise<ImageBitmap> {
    await this.ensureCanvas2DInitialized();
    if (!this.layerCompositor) throw new Error("layerCompositor unavailable");
    const result = await this.layerCompositor.compose(
      prepared,
      options,
      visibility,
      stepNumber
    );
    const c = result.canvas;
    return c instanceof OffscreenCanvas
      ? c.transferToImageBitmap()
      : createImageBitmap(c);
  }

  setCompositionalCaching(enabled: boolean): void {
    this.useCompositionalCaching = enabled && !!this.layerCompositor;
  }

  getLayerCacheStats() {
    return this.layerCompositor?.getCacheStats() ?? null;
  }

  private async ensureCanvas2DInitialized(): Promise<void> {
    if (!this.canvas2DInitialized) {
      await this.canvas2DRenderer.initialize();
      this.canvas2DInitialized = true;
    }
  }

  private async getVisibilitySettings(
    overrides?: SequenceExportOptions["visibilityOverrides"]
  ): Promise<PictographVisibilityOptions> {
    // Tripwire: the LOCKED card path (deckCard / printMode) must pass a full,
    // explicit visibility set so it never inherits the global vm. If a deckCard
    // render arrives with partial overrides it would silently leak app-wide
    // toggles onto printed cards — warn loudly in dev.
    if (
      (import.meta as any).env?.DEV &&
      overrides?.printMode === true &&
      overrides.showNonRadialPoints === undefined
    ) {
      console.warn(
        "[ImageComposer] Locked card render passed partial visibilityOverrides " +
          "(showNonRadialPoints undefined) — it will inherit the global vm. " +
          "Use buildCanonicalCardVisibility() for deck/print renders."
      );
    }
    if (
      overrides?.showTKA !== undefined &&
      overrides.showTnD !== undefined &&
      overrides.showElemental !== undefined &&
      overrides.showPlacements !== undefined &&
      overrides.showReversals !== undefined &&
      overrides.showNonRadialPoints !== undefined
    ) {
      // Resolve prop types: prefer overrides, fall back to app settings, then default to STAFF
      let leftPropType = overrides.leftPropType;
      let rightPropType = overrides.rightPropType;
      if (!leftPropType || !rightPropType) {
        try {
          const { getSettings } =
            await import("#lib/shared/application/state/app-state.svelte.js");
          const appSettings = getSettings();
          leftPropType ??= appSettings.leftPropType;
          rightPropType ??= appSettings.rightPropType;
        } catch {
          // Worker context — no app state available, use default prop type
          leftPropType ??= PropType.STAFF;
          rightPropType ??= PropType.STAFF;
        }
      }
      return {
        fanAppearance: overrides.fanAppearance,
        // Like the fan build, only an explicit grip reaches a locked card, so a
        // deck or print render keeps the notation corner grip.
        triangleGrip: overrides.triangleGrip,
        buugengStyle: overrides.buugengStyle,
        triadBuild: overrides.triadBuild,
        primaryPropColors: overrides.primaryPropColors,
        showTKA: overrides.showTKA,
        showTnD: overrides.showTnD,
        showElemental: overrides.showElemental,
        showPropTnD: overrides.showPropTnD,
        showPlacements: overrides.showPlacements,
        showHandColorKey: overrides.showHandColorKey,
        showReversals: overrides.showReversals,
        showNonRadialPoints: overrides.showNonRadialPoints,
        darkMode: overrides.darkMode,
        showGrid: overrides.showGrid,
        handPointVisibility: overrides.handPointVisibility,
        leftPropType,
        rightPropType,
        // Locked card path: chirality comes ONLY from explicit overrides so a
        // printed card never inherits the operator's personal handedness.
        leftBuugengFlipped: overrides.leftBuugengFlipped,
        rightBuugengFlipped: overrides.rightBuugengFlipped,
        handPathMode: overrides.handPathMode,
      };
    }

    // Fallback path: read from Svelte stores (not available in worker context)
    const { getVisibilityStateManager } =
      await import("../../pictograph/shared/state/visibility-state.svelte");
    const visibilityManager = getVisibilityStateManager();
    await visibilityManager.ensureSettingsLoaded();

    const { getAnimationVisibilityManager } =
      await import("../../animation-engine/state/animation-visibility-state.svelte");
    const animVisibilityManager = getAnimationVisibilityManager();

    const { getSettings } =
      await import("#lib/shared/application/state/app-state.svelte.js");
    const appSettings = getSettings();

    const globalSettings: PictographVisibilityOptions = {
      fanAppearance: appSettings.fanAppearance,
      triangleGrip: appSettings.triangleGrip,
      buugengStyle: appSettings.buugengStyle,
      triadBuild: appSettings.triadBuild,
      primaryPropColors: appSettings.primaryPropColors,
      showTKA: visibilityManager.getGlyphVisibility("tkaGlyph"),
      showTnD: visibilityManager.getGlyphVisibility("tndGlyph"),
      showElemental: visibilityManager.getGlyphVisibility("elementalGlyph"),
      showPropTnD: visibilityManager.getGlyphVisibility("propTndGlyph"),
      showPlacements: visibilityManager.getGlyphVisibility("placementsGlyph"),
      showHandColorKey: visibilityManager.getGlyphVisibility("handColorKey"),
      showReversals: visibilityManager.getGlyphVisibility("reversalIndicators"),
      showNonRadialPoints: visibilityManager.getNonRadialVisibility(),
      darkMode: animVisibilityManager.isDarkMode(),
      handPointVisibility: visibilityManager.getHandPointVisibility(),
      leftPropType: appSettings.leftPropType,
      rightPropType: appSettings.rightPropType,
      leftBuugengFlipped: appSettings.leftBuugengFlipped ?? false,
      rightBuugengFlipped: appSettings.rightBuugengFlipped ?? false,
    };

    if (overrides) {
      return {
        fanAppearance: overrides.fanAppearance ?? globalSettings.fanAppearance,
        triangleGrip: overrides.triangleGrip ?? globalSettings.triangleGrip,
        buugengStyle: overrides.buugengStyle ?? globalSettings.buugengStyle,
        triadBuild: overrides.triadBuild ?? globalSettings.triadBuild,
        primaryPropColors:
          overrides.primaryPropColors !== undefined
            ? overrides.primaryPropColors
            : globalSettings.primaryPropColors,
        showTKA: overrides.showTKA ?? globalSettings.showTKA,
        showTnD: overrides.showTnD ?? globalSettings.showTnD,
        showElemental: overrides.showElemental ?? globalSettings.showElemental,
        showPropTnD: overrides.showPropTnD ?? globalSettings.showPropTnD,
        showPlacements:
          overrides.showPlacements ?? globalSettings.showPlacements,
        showHandColorKey:
          overrides.showHandColorKey ?? globalSettings.showHandColorKey,
        showReversals: overrides.showReversals ?? globalSettings.showReversals,
        showNonRadialPoints:
          overrides.showNonRadialPoints ?? globalSettings.showNonRadialPoints,
        darkMode: overrides.darkMode ?? globalSettings.darkMode,
        showGrid: overrides.showGrid ?? true,
        handPointVisibility:
          overrides.handPointVisibility ?? globalSettings.handPointVisibility,
        leftPropType: overrides.leftPropType ?? globalSettings.leftPropType,
        rightPropType: overrides.rightPropType ?? globalSettings.rightPropType,
        leftBuugengFlipped:
          overrides.leftBuugengFlipped ?? globalSettings.leftBuugengFlipped,
        rightBuugengFlipped:
          overrides.rightBuugengFlipped ?? globalSettings.rightBuugengFlipped,
        handPathMode: overrides.handPathMode,
      };
    }

    return globalSettings;
  }

  async composeSequenceImage(
    sequence: SequenceData,
    options: Partial<SequenceExportOptions>,
    onProgress?: CompositionProgressCallback,
    signal?: AbortSignal,
    trace?: CardExportTrace
  ): Promise<RenderCanvas> {
    if (!sequence.steps || sequence.steps.length === 0) {
      throw new Error("Sequence must have at least one beat");
    }

    // Ensure Gelasio is loaded into document.fonts before any canvas text draw
    // (no-op in the worker, which seeds self.fonts at init). Cached after first.
    const endFonts = trace?.start("fonts");
    await ensureCardFonts();
    endFonts?.();

    this.compositionL2Hits = 0;
    this.compositionL1Hits = 0;
    this.compositionFreshRenders = 0;

    const endVisibility = trace?.start("visibility-settings");
    const visibilitySettings = await this.getVisibilitySettings(
      options.visibilityOverrides
    );
    endVisibility?.();

    if (options.leftVisible === false)
      visibilitySettings.showLeftMotion = false;
    if (options.rightVisible === false)
      visibilitySettings.showRightMotion = false;

    if (
      visibilitySettings.showLeftMotion === false ||
      visibilitySettings.showRightMotion === false
    ) {
      visibilitySettings.showTKA = false;
    }

    const layout = computeCardFrontLayout(
      sequence,
      options,
      visibilitySettings
    );
    const endGlyphs = trace?.start("header-glyphs");
    await this.preloadHeaderGlyphs(
      options.addWord && !options.renderWordAsText
        ? options.customName || layout.derivedWord
        : ""
    );
    endGlyphs?.();
    const {
      columns,
      rows,
      stepSize,
      canvasWidth,
      canvasHeight,
      gridOffsetX,
      gridOffsetY,
      isDarkMode,
    } = layout;

    const canvas = createRenderCanvas(canvasWidth, canvasHeight);

    // Both HTMLCanvasElement and OffscreenCanvas provide compatible 2D contexts.
    // Cast to CanvasRenderingContext2D to satisfy downstream method signatures.
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) {
      throw new Error("Failed to get 2D context");
    }

    paintCardFrontBackground(ctx, layout, options);

    let derivedStartPlacement: StartPlacementData | null = null;
    const firstStep = sequence.steps[0];
    if (
      options.includeStartPlacement &&
      !sequence.startPlacement &&
      firstStep
    ) {
      derivedStartPlacement = createStartPlacementFromBeatStart(firstStep);
    }
    const effectiveStartPlacement =
      sequence.startPlacement ?? derivedStartPlacement;
    const hasStartPlacement =
      options.includeStartPlacement && effectiveStartPlacement;
    const totalItems = sequence.steps.length + (hasStartPlacement ? 1 : 0);
    let renderedCount = 0;

    const hasPropOverride =
      options.propTypeOverride ||
      options.leftPropTypeOverride ||
      options.rightPropTypeOverride;

    const effectiveLeftPropType =
      options.leftPropTypeOverride ?? options.propTypeOverride;
    const effectiveRightPropType =
      options.rightPropTypeOverride ?? options.propTypeOverride;

    // Prefetch and rasterize the same joined cells so their cache keys agree.
    const withJoin = gridJoinCellResolver({
      conjoined: sequence.conjoined,
    });
    const endCells = trace?.start("pictograph-cells");
    const startPlacementData =
      hasStartPlacement && effectiveStartPlacement
        ? hasPropOverride
          ? this.applyPropTypeOverride(
              effectiveStartPlacement,
              options.propTypeOverride,
              options.leftPropTypeOverride,
              options.rightPropTypeOverride
            )
          : effectiveStartPlacement
        : null;
    const stepCells = sequence.steps.map((beat) =>
      beat && hasPropOverride
        ? this.applyPropTypeOverride(
            beat,
            options.propTypeOverride,
            options.leftPropTypeOverride,
            options.rightPropTypeOverride
          )
        : beat
    );

    // Load every asset the card needs in one parallel round trip before the
    // serial raster loop below. Each cell used to fetch its props, arrows,
    // letter glyph and turn numbers on demand, one cell after the other, so a
    // cold card paid a dozen dependent round trips. On a starved dev server
    // (about 2 s per tiny SVG) that turned a 1.5 s card into 20 s and wedged
    // the gallery queue behind three such cards.
    // Every settled asset re-emits the "preparing" progress event. The render
    // queue treats each progress event as a sign of life and reclaims the slot
    // after 15 s of silence; a burst that stays silent until it fully resolves
    // would trip that deadline on a slow origin even while it is making steady
    // progress.
    const reportPreparing = () =>
      onProgress?.({ current: 0, total: totalItems, stage: "preparing" });
    reportPreparing();
    await this.prefetchCellAssets(
      [
        ...(startPlacementData ? [startPlacementData] : []),
        ...stepCells.filter((cell): cell is StepData => !!cell),
      ].map((cell) => withJoin(cell)),
      visibilitySettings,
      effectiveLeftPropType,
      effectiveRightPropType,
      signal,
      reportPreparing
    );

    onProgress?.({ current: 0, total: totalItems, stage: "rendering" });

    // A cell can wait on its own placement data (the special-placement file
    // for its letter loads on first use), which the prefetch above does not
    // always warm. On a slow phone that wait ran past the 15 s inactivity
    // deadline: production timeouts on /composer on 2026-11-07 all stalled at
    // "rendering 2 of 5" in this loop. Repeat the last progress mark while a
    // cell is in flight so slow work is not mistaken for a wedged render.
    const reportRendering = onProgress
      ? () =>
          onProgress({
            current: renderedCount,
            total: totalItems,
            stage: "rendering",
          })
      : undefined;

    if (startPlacementData) {
      const startStepNumber = options.addStepNumbers ? 0 : undefined;
      await withHeartbeat(
        this.renderPictographAt(
          ctx,
          withJoin(startPlacementData),
          0,
          0,
          stepSize,
          startStepNumber,
          gridOffsetY,
          visibilitySettings,
          effectiveLeftPropType,
          effectiveRightPropType,
          gridOffsetX,
          options.stepLabels
        ),
        reportRendering
      );
      renderedCount++;
      onProgress?.({
        current: renderedCount,
        total: totalItems,
        stage: "rendering",
      });
    }

    const { startRow, startColumn, stepsPerRow } = layout;

    for (let i = 0; i < sequence.steps.length; i++) {
      if (signal?.aborted)
        throw new DOMException("Render aborted", "AbortError");
      if (i > 0) await yieldToEventLoop();
      const beat = sequence.steps[i];
      const stepData = stepCells[i];
      if (!beat || !stepData) continue;
      const col = startColumn + (i % stepsPerRow);
      const row = startRow + Math.floor(i / stepsPerRow);
      const stepNumber = options.addStepNumbers ? i + 1 : undefined;
      await withHeartbeat(
        this.renderPictographAt(
          ctx,
          withJoin(stepData),
          col,
          row,
          stepSize,
          stepNumber,
          gridOffsetY,
          visibilitySettings,
          effectiveLeftPropType,
          effectiveRightPropType,
          gridOffsetX,
          options.stepLabels
        ),
        reportRendering
      );

      const beatDuration = beat.duration ?? 1;
      if (stepHasDurationBadge(beatDuration)) {
        const x = col * stepSize + gridOffsetX;
        const y = row * stepSize + gridOffsetY;
        this.drawDurationBadge(ctx, beatDuration, x, y, stepSize, isDarkMode);
      }

      renderedCount++;
      onProgress?.({
        current: renderedCount,
        total: totalItems,
        stage: "rendering",
      });
    }

    endCells?.({
      cells: totalItems,
    });
    const endChrome = trace?.start("card-decoration");
    await paintCardFrontChrome(
      canvas,
      ctx,
      layout,
      sequence,
      options,
      visibilitySettings,
      this.buildChromeDeps(sequence, layout, options, trace)
    );
    endChrome?.();

    return canvas;
  }

  /**
   * Single source of truth for the chrome (mandala/QR/header/footer) dependencies
   * passed to paintCardFrontChrome. Used by both composeSequenceImage (main-thread
   * serial path) and composeCardFrontParallel (worker-pool path) so the chrome
   * renders byte-identically regardless of how the cells were rasterized.
   */
  buildChromeDeps(
    sequence: SequenceData,
    layout: CardFrontLayout,
    options: Partial<SequenceExportOptions>,
    trace?: CardExportTrace
  ): CardFrontChromeDeps {
    const { columns, rows, stepSize, gridOffsetY, gridOffsetX, isDarkMode } =
      layout;
    const effectiveLeftPropType =
      options.leftPropTypeOverride ?? options.propTypeOverride;
    const effectiveRightPropType =
      options.rightPropTypeOverride ?? options.propTypeOverride;
    return {
      textRenderer: this.TextRenderer,
      qrCodeGenerator: this.qrCodeGenerator,
      renderMandalas: async (c) => {
        const endMandala = trace?.start("mandala");
        await this.renderMandalas(
          c,
          sequence,
          columns,
          rows,
          stepSize,
          gridOffsetY,
          gridOffsetX,
          isDarkMode,
          options,
          effectiveLeftPropType,
          effectiveRightPropType
        );
        endMandala?.();
      },
      renderQRCode: async (c) => {
        const emptyCell = findEmptyCellForQR(columns, rows, sequence, options);
        if (emptyCell) {
          await this.renderQRCode(
            c,
            sequence,
            emptyCell,
            stepSize,
            gridOffsetY,
            isDarkMode,
            effectiveLeftPropType,
            effectiveRightPropType,
            gridOffsetX,
            options.deckId,
            options.deckName,
            options.qrImageBitmap,
            trace
          );
        }
      },
    };
  }

  private writeThroughToPreviewCache(
    pictographData: StepData | PictographData,
    stepNumber: number | undefined,
    stepSize: number,
    visibilitySettings: PictographVisibilityOptions,
    blob: Blob
  ): void {
    // Custom palettes must not seed default preview cells.
    if (visibilitySettings.primaryPropColors) return;
    // Nor may joined grids: the preview-cell key has no join term.
    if ("conjoined" in pictographData && isGridJoin(pictographData.conjoined))
      return;
    const isDark = visibilitySettings.darkMode ?? false;
    const leftProp = visibilitySettings.leftPropType;
    const rightProp = visibilitySettings.rightPropType;
    const catDogModeEnabled = !!(
      leftProp &&
      rightProp &&
      leftProp !== rightProp
    );

    const previewOptions: PreviewCellRenderOptions = {
      fanAppearance: visibilitySettings.fanAppearance,
      // The blob was drawn with this grip; keying it otherwise would hand a
      // side-grip export to a corner-grip card cell, or the reverse.
      triangleGrip: visibilitySettings.triangleGrip,
      buugengStyle: visibilitySettings.buugengStyle,
      triadBuild: visibilitySettings.triadBuild,
      size: stepSize,
      leftPropType: leftProp,
      rightPropType: rightProp,
      catDogModeEnabled,
      // Write-through into the preview-cell cache: the key MUST carry the same
      // chirality this blob was rendered with, or an unflipped export would be
      // served to a flipped card cell.
      leftBuugengFlipped: visibilitySettings.leftBuugengFlipped ?? false,
      rightBuugengFlipped: visibilitySettings.rightBuugengFlipped ?? false,
      showStepNumbers: false,
      showNonRadialPoints: visibilitySettings.showNonRadialPoints ?? true,
      showGrid: visibilitySettings.showGrid ?? true,
      handPointVisibility: (visibilitySettings.handPointVisibility === "none"
        ? "active"
        : (visibilitySettings.handPointVisibility ?? "all")) as
        | "all"
        | "active",
      showTKA: visibilitySettings.showTKA ?? true,
      showReversals: visibilitySettings.showReversals ?? true,
      showHandColorKey: visibilitySettings.showHandColorKey ?? true,
      showPropTnD: visibilitySettings.showPropTnD ?? false,
      handPathMode: visibilitySettings.handPathMode ?? false,
    };

    import("../../sequence-viewer/services/cell-cache-key-deriver")
      .then(({ deriveCacheKey }) => {
        const previewKey = deriveCacheKey(
          pictographData as PictographData,
          stepNumber,
          isDark,
          previewOptions
        );
        this.blobCache.set(previewKey, blob).catch(() => {});
      })
      .catch(() => {
        // Worker context — preview cache write-through unavailable
      });
  }

  private async renderPictographAt(
    ctx: CanvasRenderingContext2D,
    pictographData: StepData | PictographData,
    column: number,
    row: number,
    stepSize: number,
    stepNumber?: number,
    titleOffset: number = 0,
    visibilitySettings?: PictographVisibilityOptions,
    leftPropType?: PropType,
    rightPropType?: PropType,
    horizontalOffset: number = 0,
    stepLabels?: StepLabels
  ): Promise<void> {
    try {
      const finalVisibilitySettings = resolveCellVisibility(
        visibilitySettings,
        leftPropType,
        rightPropType
      );

      if (
        this.useCompositionalCaching &&
        this.layerCompositor &&
        !finalVisibilitySettings.primaryPropColors
      ) {
        await this.renderPictographWithLayerCompositor(
          ctx,
          pictographData,
          column,
          row,
          stepSize,
          stepNumber,
          titleOffset,
          finalVisibilitySettings,
          horizontalOffset,
          stepLabels
        );
        return;
      }

      const baseKey = this.keyHasher.deriveKey(
        pictographData,
        finalVisibilitySettings
      );

      const blobKey = `${baseKey}:${stepSize}`;

      // A cell kept under the provisional key was drawn before the placement
      // data loaded; it is read only while the data is still missing, so it
      // stops being served the moment the data loads and then ages out.
      const provisionalKey = `${blobKey}:provisional`;
      let img =
        this.memoryCache.get(blobKey) ??
        (this.isPlacementLoaded && !this.isPlacementLoaded()
          ? this.memoryCache.get(provisionalKey)
          : undefined);
      let cellProvisional = false;

      if (img) {
        this.layer2Hits++;
        this.compositionL2Hits++;
      } else {
        this.layer2Misses++;

        const cachedBlob = await this.blobCache.get(blobKey);

        if (cachedBlob) {
          this.layer1Hits++;
          this.compositionL1Hits++;
          img = await blobToImage(cachedBlob);
        } else {
          this.layer1Misses++;
          this.compositionFreshRenders++;

          await this.ensureCanvas2DInitialized();

          // The direct renderer has no preparer of its own: handed a raw step it
          // still paints the grid, letter, and turn numbers but silently skips
          // every prop and arrow. Custom palettes land here (the compositor's
          // blue/red layer caches must not leak into them), so prepare first,
          // the same way the compositor branch does.
          const { prepared: preparedPictograph, placementLoaded } =
            await this.prepareForRasterTracked(
              pictographData,
              finalVisibilitySettings
            );
          cellProvisional = !placementLoaded;

          const pictographCanvas = await this.canvas2DRenderer.renderPictograph(
            preparedPictograph,
            {
              size: stepSize,
              visibility: finalVisibilitySettings,
              leftPropType: leftPropType,
              rightPropType: rightPropType,
            }
          );
          img = await canvasToImage(pictographCanvas);

          // Provisional cells never reach IndexedDB.
          if (!cellProvisional)
            imageToBlob(img).then((blob) => {
              this.blobCache.set(blobKey, blob).catch((err) => {
                console.warn("[ImageComposer] Failed to cache blob:", err);
              });
              this.writeThroughToPreviewCache(
                pictographData,
                stepNumber,
                stepSize,
                finalVisibilitySettings,
                blob
              );
            });
        }

        this.memoryCache.set(cellProvisional ? provisionalKey : blobKey, img);
      }

      const x = column * stepSize + horizontalOffset;
      const y = row * stepSize + titleOffset;
      ctx.drawImage(img, x, y, stepSize, stepSize);

      if (stepNumber !== undefined) {
        const isDarkMode = finalVisibilitySettings.darkMode ?? false;
        drawStepNumber(
          ctx,
          stepNumber,
          x,
          y,
          stepSize,
          isDarkMode,
          stepLabelFor(stepNumber, stepLabels)
        );
        // Custom palettes bypass the layer compositor, but Start still needs its key.
        if (
          stepNumber === 0 &&
          finalVisibilitySettings.showHandColorKey !== false
        ) {
          ctx.save();
          ctx.translate(x, y);
          drawHandColorKey(ctx, stepSize, isDarkMode, {
            showLeft:
              (finalVisibilitySettings.showLeftMotion ?? true) &&
              isVisibleMotion(pictographData.motions?.left),
            showRight:
              (finalVisibilitySettings.showRightMotion ?? true) &&
              isVisibleMotion(pictographData.motions?.right),
            primaryPropColors: finalVisibilitySettings.primaryPropColors,
          });
          ctx.restore();
        }
      }
    } catch (error) {
      console.error(`❌ Failed to render beat at (${column}, ${row}):`, error);
      const x = column * stepSize + horizontalOffset;
      const y = row * stepSize + titleOffset;
      ctx.fillStyle = "#ffeeee";
      ctx.fillRect(x + 5, y + 5, stepSize - 10, stepSize - 10);
      ctx.fillStyle = "#cc0000";
      ctx.font = "14px Arial";
      ctx.textAlign = "center";
      ctx.fillText("Error", x + stepSize / 2, y + stepSize / 2);
    }
  }

  private drawDurationBadge(
    ctx: CanvasRenderingContext2D,
    duration: number,
    x: number,
    y: number,
    cellSize: number,
    isDarkMode: boolean
  ): void {
    // Shared owner: the MCP card draws the same badge through the same function.
    renderDurationBadge(ctx, duration, x, y, cellSize, isDarkMode);
  }

  getCacheStats() {
    const memoryStats = this.memoryCache.getStats();
    const totalHits = this.layer1Hits + this.layer2Hits;
    const totalMisses = this.layer1Misses + this.layer2Misses;

    return {
      memoryCacheSize: memoryStats.size,
      memoryCacheMaxEntries: memoryStats.maxEntries,
      layer2Hits: this.layer2Hits,
      layer2Misses: this.layer2Misses,
      layer2HitRate:
        this.layer2Hits + this.layer2Misses > 0
          ? (
              (this.layer2Hits / (this.layer2Hits + this.layer2Misses)) *
              100
            ).toFixed(2) + "%"
          : "0%",

      layer1Hits: this.layer1Hits,
      layer1Misses: this.layer1Misses,
      layer1HitRate:
        this.layer1Hits + this.layer1Misses > 0
          ? (
              (this.layer1Hits / (this.layer1Hits + this.layer1Misses)) *
              100
            ).toFixed(2) + "%"
          : "0%",

      totalHits,
      totalMisses,
      overallHitRate:
        totalHits + totalMisses > 0
          ? ((totalHits / (totalHits + totalMisses)) * 100).toFixed(2) + "%"
          : "0%",
    };
  }

  async getLayer1Stats() {
    return this.blobCache.getStats();
  }

  async clearCache(includeIndexedDB: boolean = false): Promise<void> {
    this.memoryCache.clear();

    if (includeIndexedDB) {
      await this.blobCache.clear();
    }

    this.layer1Hits = 0;
    this.layer1Misses = 0;
    this.layer2Hits = 0;
    this.layer2Misses = 0;
  }

  private async renderQRCode(
    ctx: CanvasRenderingContext2D,
    sequence: SequenceData,
    cell: { col: number; row: number },
    stepSize: number,
    headerHeight: number,
    isDarkMode: boolean,
    leftPropType?: PropType,
    rightPropType?: PropType,
    horizontalOffset: number = 0,
    deckId?: string,
    deckName?: string,
    preRenderedQR?: CanvasImageSource,
    trace?: CardExportTrace
  ): Promise<void> {
    // Proceed if we have either a generator OR a pre-rendered image (the worker
    // path supplies a main-rendered bitmap because it has no QR generator).
    if (!this.qrCodeGenerator && !preRenderedQR) {
      return;
    }

    try {
      // A large QR centered in the cell — mirrors the centered Start pictograph
      // in the neighbouring cell so the grid reads evenly (no top-hugging). The
      // green center play button + the QR shape are self-evident ("scan to
      // play"), so no caption. Largest square after a small side margin.
      const sideMargin = Math.round(stepSize * 0.055);
      const qrSize = Math.floor(stepSize - 2 * sideMargin);

      // Pre-rendered QR is authored at a fixed resolution; drawImage scales it
      // to the cell below. Generated QR is produced at qrSize directly.
      const qrImage: CanvasImageSource = preRenderedQR
        ? preRenderedQR
        : await this.qrCodeGenerator!.generateAsImage(sequence, qrSize, {
            trace,
            style: "modern",
            margin: 1,
            darkMode: isDarkMode,
            leftPropType: leftPropType,
            rightPropType: rightPropType,
            deckId,
            deckName,
          });

      const cellLeft = cell.col * stepSize + horizontalOffset;
      const cellTop = cell.row * stepSize + headerHeight;
      const x = cellLeft + Math.floor((stepSize - qrSize) / 2);
      const y = cellTop + Math.floor((stepSize - qrSize) / 2);

      ctx.fillStyle = isDarkMode ? "#000000" : "#ffffff";
      ctx.fillRect(cellLeft, cellTop, stepSize, stepSize);

      ctx.drawImage(qrImage, x, y, qrSize, qrSize);
    } catch (error) {
      trace?.note("qrFailed", true);
      // A sequence the short-code format cannot carry (a beat with no letter,
      // one hand switching to two) has no QR to draw. That is the sequence,
      // not a fault: the card renders without the code and nothing is logged
      // as an error.
      if (
        error instanceof IncompleteWordError ||
        error instanceof ShortCodeShareError
      ) {
        return;
      }
      console.error("[ImageComposer] Failed to render QR code:", error);
    }
  }

  private async renderMandalas(
    ctx: CanvasRenderingContext2D,
    sequence: SequenceData,
    columns: number,
    rows: number,
    stepSize: number,
    gridOffsetY: number,
    gridOffsetX: number,
    isDarkMode: boolean,
    options: Partial<SequenceExportOptions>,
    leftPropType?: PropType,
    rightPropType?: PropType
  ): Promise<void> {
    try {
      const { calculate: calculateMandalaGeometry } =
        await import("../../mandala/services/mandala-geometry-calculator");
      const { getMandalaPathOptions } =
        await import("../../mandala/services/mandala-path-options");
      const tipEnds = pairTipEnds(leftPropType, rightPropType);
      // The card traces the same hand paths the animation draws, so it uses the
      // shape the caller was showing. Unset means the arc default.
      const paths = calculateMandalaGeometry(
        sequence.steps ?? [],
        leftPropType,
        rightPropType,
        getMandalaPathOptions(
          options.mandalaPathShape ?? "arc",
          tipEnds === 1 ? 1 : 2
        )
      );
      if (paths.left.length === 0 && paths.right.length === 0) return;

      const layoutMode = options.startPlacementLayout ?? "row";
      const { placements } = getMandalaPlacements({
        stepCount: sequence.steps?.length ?? 0,
        cols: columns,
        rows,
        includeStartPlacement: options.includeStartPlacement ?? false,
        showQRCode: options.visibilityOverrides?.showQRCode ?? false,
        leftVisible: options.leftVisible ?? true,
        rightVisible: options.rightVisible ?? true,
        mandalaEnabled: true,
        startPlacementLayout: layoutMode,
      });

      if (placements.length === 0) return;

      const visibility = await this.getVisibilitySettings(
        options.visibilityOverrides
      );
      const palette = cardMandalaPalette(
        isDarkMode,
        visibility.primaryPropColors
      );
      // Joined grids: the full mandala draws each hand's figure on its own
      // grid (one-hand cells stay centered), as the MCP card does.
      const handOffsets = mandalaGridJoinOffsets(
        sequence.conjoined,
        sequence.gridMode
      );

      for (const p of placements) {
        const show = p.variant === "full" ? ("both" as const) : p.variant;
        const { x, y, size } = cardMandalaSquare(p, {
          stepSize,
          gridOffsetX,
          gridOffsetY,
        });

        renderMandalaToCanvas(ctx, paths, {
          size,
          style: "stroke",
          show,
          strokeWidth: 3,
          palette,
          offsetX: x,
          offsetY: y,
          handOffsets,
        });
      }
    } catch (error) {
      console.error("[ImageComposer] Failed to render mandalas:", error);
    }
  }

  private applyPropTypeOverride<
    T extends StepData | PictographData | StartPlacementData,
  >(
    data: T,
    propType?: PropType,
    leftPropType?: PropType,
    rightPropType?: PropType
  ): T {
    const finalLeftProp = leftPropType ?? propType;
    const finalRightProp = rightPropType ?? propType;

    const result = {
      ...data,
      motions: {
        left:
          data.motions.left && finalLeftProp
            ? { ...data.motions.left, propType: finalLeftProp }
            : data.motions.left,
        right:
          data.motions.right && finalRightProp
            ? { ...data.motions.right, propType: finalRightProp }
            : data.motions.right,
      },
    };

    return result;
  }

  // Every rasterizer below (the layer compositor and the direct renderer) draws
  // props and arrows only from `_prepared`; neither prepares on its own. The
  // preparer is imported lazily because its dependency chain is heavy and
  // unavailable to unit tests, which inject a fake.
  private async prepareForRaster(
    pictographData: StepData | PictographData,
    visibilitySettings: PictographVisibilityOptions
  ): Promise<PreparedPictographData> {
    return (
      await this.prepareForRasterTracked(pictographData, visibilitySettings)
    ).prepared;
  }

  /**
   * prepareForRaster plus whether the placement data had loaded when the cell
   * was positioned. Decided once, right after the readiness wait and before
   * preparing: a cell prepared without the data stays provisional even if the
   * data lands midway.
   */
  private async prepareForRasterTracked(
    pictographData: StepData | PictographData,
    visibilitySettings: PictographVisibilityOptions
  ): Promise<{ prepared: PreparedPictographData; placementLoaded: boolean }> {
    if (this.placementReady) await this.placementReady();
    const placementLoaded = this.isPlacementLoaded
      ? this.isPlacementLoaded()
      : true;
    const themeMode = visibilitySettings.darkMode ? "dark" : "light";
    const { pictographPreparer: preparer } =
      await import("../../pictograph/shared/services/pictograph-preparer");
    const prepared = await preparer.prepareSingle(pictographData, {
      themeMode,
      fanAppearance: visibilitySettings.fanAppearance,
      triangleGrip: visibilitySettings.handPathMode
        ? undefined
        : visibilitySettings.triangleGrip,
      buugengStyle: visibilitySettings.handPathMode
        ? undefined
        : visibilitySettings.buugengStyle,
      triadBuild: visibilitySettings.handPathMode
        ? undefined
        : visibilitySettings.triadBuild,
      leftPropType: visibilitySettings.leftPropType,
      rightPropType: visibilitySettings.rightPropType,
      handPathMode: visibilitySettings.handPathMode ?? false,
      showLeftMotion: visibilitySettings.showLeftMotion,
      showRightMotion: visibilitySettings.showRightMotion,
      leftBuugengFlipped: visibilitySettings.leftBuugengFlipped,
      rightBuugengFlipped: visibilitySettings.rightBuugengFlipped,
    });
    return {
      prepared: prepared as unknown as PreparedPictographData,
      placementLoaded,
    };
  }

  /**
   * Warm every asset the card's cells will need in ONE parallel round trip:
   * canvas and grid init, each cell's prepared props and arrows, its letter
   * glyph, and its turn-number glyphs. The serial raster loop that follows then
   * only hits caches. Failures are swallowed on purpose: the loop re-requests
   * the same asset and reports the error exactly as before.
   *
   * `onSettled` fires as each asset lands, and on a bounded heartbeat while the
   * burst is in flight, so the caller can keep reporting activity while a slow
   * origin drags the burst out. The heartbeat matters because every cell's
   * placement-data chain tends to finish at about the same time, so settled
   * events alone leave a silent stretch longer than the render queue's 15 s
   * inactivity deadline; the serial path never had that gap because each cell
   * reported progress as it finished. The heartbeat stops after
   * PREFETCH_HEARTBEAT_MAX_MS so a wedged asset still lets the queue reclaim
   * the slot. On a warm page every call here is a cache hit and costs nothing
   * measurable.
   */
  private async prefetchCellAssets(
    cells: ReadonlyArray<StepData | PictographData>,
    visibilitySettings: PictographVisibilityOptions,
    leftPropType: PropType | undefined,
    rightPropType: PropType | undefined,
    signal?: AbortSignal,
    onSettled?: () => void
  ): Promise<void> {
    if (cells.length === 0 || signal?.aborted) return;

    const cellVisibility = resolveCellVisibility(
      visibilitySettings,
      leftPropType,
      rightPropType
    );
    const loader = getSvgAssetLoader();

    const letterPaths = new Set<string>();
    const turnValues = new Set<TurnValue>();
    let needsHalfMark = false;
    for (const cell of cells) {
      if (cell.letter) letterPaths.add(getLetterImagePath(cell.letter));
      // Same generator and parser the TKA overlay uses, so the prefetched turn
      // glyphs are exactly the ones it will ask for.
      const parsed = parseTurnsTuple(
        turnsTupleGenerator.generateTurnsTuple(cell)
      );
      for (const value of [parsed.top, parsed.bottom]) {
        if (getTurnNumberImagePath(value)) turnValues.add(value);
      }
      if (parsed.topHalved || parsed.bottomHalved) needsHalfMark = true;
    }

    // The compositor path prepares every cell. The custom-palette path serves
    // most cells from its blob cache, so preparing there would be wasted work;
    // it still gets the shared grids, letters and turn glyphs.
    const preparesCells =
      this.useCompositionalCaching &&
      !!this.layerCompositor &&
      !cellVisibility.primaryPropColors;

    const quietly = (work: Promise<unknown>) =>
      work.then(
        () => onSettled?.(),
        () => onSettled?.()
      );
    await withHeartbeat(
      Promise.all([
        quietly(this.ensureCanvas2DInitialized()),
        ...(preparesCells
          ? cells.map((cell) =>
              quietly(this.prepareForRaster(cell, cellVisibility))
            )
          : []),
        ...[...letterPaths].map((path) => quietly(loader.getLetterAsset(path))),
        ...[...turnValues].map((value) =>
          quietly(loader.getTurnNumberImage(value))
        ),
        ...(needsHalfMark ? [quietly(loader.getHalfMarkImage())] : []),
      ]),
      onSettled
    );
  }

  private async renderPictographWithLayerCompositor(
    ctx: CanvasRenderingContext2D,
    pictographData: StepData | PictographData,
    column: number,
    row: number,
    stepSize: number,
    stepNumber: number | undefined,
    titleOffset: number,
    visibilitySettings: PictographVisibilityOptions,
    horizontalOffset: number = 0,
    stepLabels?: StepLabels
  ): Promise<void> {
    if (!this.layerCompositor) {
      throw new Error("LayerCompositor not available");
    }

    await this.ensureCanvas2DInitialized();

    const preparedPictograph = await this.prepareForRaster(
      pictographData,
      visibilitySettings
    );

    const { options: layerOptions, visibility: layerVisibility } =
      buildCellLayerOptions(stepSize, visibilitySettings);

    const result = await this.layerCompositor.compose(
      preparedPictograph,
      layerOptions,
      layerVisibility,
      stepNumber,
      stepNumber === undefined
        ? undefined
        : stepLabelFor(stepNumber, stepLabels)
    );

    if (result.cacheStats.baseFromCache) {
      this.compositionL2Hits++;
      this.layer2Hits++;
    } else {
      this.compositionFreshRenders++;
      this.layer1Misses++;
    }

    const x = column * stepSize + horizontalOffset;
    const y = row * stepSize + titleOffset;
    ctx.drawImage(result.canvas, x, y, stepSize, stepSize);
  }

  async composeCardImage(
    sequence: SequenceData,
    options: Partial<SequenceExportOptions>,
    onProgress?: CompositionProgressCallback,
    signal?: AbortSignal,
    trace?: CardExportTrace
  ): Promise<RenderCanvas> {
    return composeCardImageFn(
      sequence,
      options,
      (seq, opts, prog, sig) =>
        this.composeSequenceImage(seq, opts, prog, sig, trace),
      onProgress,
      signal
    );
  }
}

// Default singleton removed — it pulled PictographBlobCache ($app/env) into
// the worker bundle. Use getImageComposer() from $lib/shared/render/getImageComposer
// for main-thread usage. The worker creates its own instances via composition.worker.ts.
