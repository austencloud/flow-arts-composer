/**
 * Mandala Guide Painter
 *
 * The ONE routine that strokes prepared mandala paths onto a 2D context:
 * blue and red hand strokes with round caps, then the purple overlap where
 * the two hands cross. `MandalaOverlayCanvas` paints every live frame with
 * it, and `mandala-guide-image.ts` paints still images (Shape Matrix tiles
 * and the detail hero floor) with it, so a still mandala and the animator's
 * guide are pixel-identical by construction rather than by tuning.
 *
 * Coordinates: `scale` maps mandala units to CSS pixels around the canvas
 * center; `dpr` maps CSS pixels to device pixels. Stroke width is given in
 * CSS pixels and compensated for `scale`, so a 2.5px guide is 2.5px whether
 * it sits in a 150px tile or a 1400px stage. Below that, the line thins with
 * the drawing (fitMandalaStrokeWidth): a fixed 2.5px line fills in a 32px
 * matrix tile or a 99px tunnel card until the mandala reads as a blob.
 */
import { MANDALA_GRID_RADIUS } from "../domain/mandala-constants";
import { compositeMandalaOverlap } from "./mandala-overlap-compositor";
import { mixColors } from "../domain/mandala-palette";
import { resolveViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
import type { PreparedMandalaPath } from "./types";
import type { MandalaHandOffsets } from "./mandala-grid-join";
import type {
	MandalaHandReveal,
	MandalaHandRevealMap,
} from "../domain/mandala-overlay-types";

export type MandalaGuideContext =
	| CanvasRenderingContext2D
	| OffscreenCanvasRenderingContext2D;

export interface MandalaGuidePaintTarget {
	context: MandalaGuideContext;
	/** Backing-store size in device pixels. */
	pixelWidth: number;
	pixelHeight: number;
	/** Device pixels per CSS pixel the target was allocated with. */
	dpr: number;
}

export interface MandalaGuidePaintOptions {
	paths: readonly PreparedMandalaPath[];
	/** Mandala units → CSS pixels. */
	scale: number;
	/** Stroke width in CSS pixels. */
	strokeWidth: number;
	/**
	 * Portion of every path revealed (0..1). Ignored when `reveal` is false:
	 * a guide is always the complete path.
	 */
	progress?: number;
	/** Progressive reveal (drawing mode) instead of the complete guide. */
	reveal?: boolean;
	/**
	 * Joined grids: each hand's figure moves this far (mandala units) onto
	 * its own grid. Absent or null for one grid, which paints as it always has.
	 */
	handOffsets?: MandalaHandOffsets | null;
	/**
	 * Each hand's visible span and emphasis while a host redraws a path (see
	 * MandalaHandReveal). A hand left out, or no map, paints as it always has.
	 * Applies to the complete guide; `reveal` (drawing mode) ignores it.
	 */
	handReveal?: MandalaHandRevealMap | null;
}

interface OverlapMaskPair {
	leftCanvas: OffscreenCanvas;
	leftContext: OffscreenCanvasRenderingContext2D;
	rightCanvas: OffscreenCanvas;
	rightContext: OffscreenCanvasRenderingContext2D;
}

/**
 * Two retained scratch canvases the purple-overlap pass intersects. Owned by
 * the painter's caller so a live overlay reuses them frame after frame.
 */
export class MandalaOverlapMasks {
	private leftCanvas: OffscreenCanvas | null = null;
	private leftContext: OffscreenCanvasRenderingContext2D | null = null;
	private rightCanvas: OffscreenCanvas | null = null;
	private rightContext: OffscreenCanvasRenderingContext2D | null = null;

	ensure(pixelWidth: number, pixelHeight: number): OverlapMaskPair | null {
		if (pixelWidth === 0 || pixelHeight === 0) return null;
		if (typeof OffscreenCanvas === "undefined") return null;

		const matches =
			this.leftCanvas?.width === pixelWidth &&
			this.leftCanvas?.height === pixelHeight &&
			this.rightCanvas?.width === pixelWidth &&
			this.rightCanvas?.height === pixelHeight;

		if (!matches) {
			this.leftCanvas = new OffscreenCanvas(pixelWidth, pixelHeight);
			this.leftContext = this.leftCanvas.getContext("2d");
			this.rightCanvas = new OffscreenCanvas(pixelWidth, pixelHeight);
			this.rightContext = this.rightCanvas.getContext("2d");
		}

		if (
			!this.leftCanvas ||
			!this.leftContext ||
			!this.rightCanvas ||
			!this.rightContext
		) {
			return null;
		}

		return {
			leftCanvas: this.leftCanvas,
			leftContext: this.leftContext,
			rightCanvas: this.rightCanvas,
			rightContext: this.rightContext,
		};
	}

	release(): void {
		this.leftCanvas = null;
		this.leftContext = null;
		this.rightCanvas = null;
		this.rightContext = null;
	}
}

/**
 * The hand circle's radius, in CSS pixels, at which a guide gets its full
 * stroke width. A Shape Matrix tile of about 120px (extent fit) or an
 * animator about 200px square reaches it, so those and anything larger keep
 * the width they ask for.
 */
const FULL_STROKE_HAND_RADIUS_PX = 32;

/** The thinnest a fitted line gets, in CSS pixels, so it never vanishes. */
const MIN_FITTED_STROKE_PX = 0.6;

/**
 * The stroke width, in CSS pixels, a guide drawn at `scale` paints with: the
 * requested width once the hand circle is FULL_STROKE_HAND_RADIUS_PX or
 * larger, thinning in proportion below that. A still and the live guide
 * drawn at the same scale get the same line, so the Shape Matrix hero's
 * still-to-live handoff is unchanged.
 */
export function fitMandalaStrokeWidth(
	strokeWidth: number,
	scale: number
): number {
	const handRadius = MANDALA_GRID_RADIUS * scale;
	const fitted =
		strokeWidth * Math.min(1, handRadius / FULL_STROKE_HAND_RADIUS_PX);
	return Math.max(Math.min(strokeWidth, MIN_FITTED_STROKE_PX), fitted);
}

/** How much wider a fully emphasised redraw line is than the guide. */
const REVEAL_EMPHASIS_WIDTH = 1.6;
/** How far toward white a fully emphasised redraw line is lifted. */
const REVEAL_EMPHASIS_LIGHT = 0.2;

/** A path's dash: the pattern, its offset, or null when nothing shows. */
export interface MandalaPathDash {
	dash: number[];
	offset: number;
}

const WHOLE_PATH: MandalaPathDash = { dash: [], offset: 0 };

/**
 * The dash that shows `from`..`to` (fractions of the path's length) of a path
 * `totalLength` long. The whole path is no dash at all, so a guide without a
 * reveal strokes exactly as before. An empty span is null: a zero-length dash
 * with round caps would still paint a dot.
 */
export function spanDash(
	totalLength: number,
	from: number,
	to: number
): MandalaPathDash | null {
	const start = Math.max(0, Math.min(1, from));
	const end = Math.max(0, Math.min(1, to));
	if (start <= 0 && end >= 1) return WHOLE_PATH;
	const visible = (end - start) * totalLength;
	if (!(visible > 1e-6)) return null;
	// One dash `visible` long, then a gap the length of the whole path, with
	// the pattern pushed forward so the dash begins `start` along the path.
	// Everything before it falls in the previous period's gap (start <= 1).
	return { dash: [visible, totalLength], offset: -start * totalLength };
}

function revealDash(
	path: PreparedMandalaPath,
	progress: number,
	reveal: boolean,
	handReveal: MandalaHandReveal | undefined
): MandalaPathDash | null {
	if (reveal) {
		const clamped = Math.max(0, Math.min(1, progress));
		return { dash: [path.totalLength * clamped, path.totalLength], offset: 0 };
	}
	if (!handReveal) return WHOLE_PATH;
	return spanDash(path.totalLength, handReveal.from, handReveal.to);
}

function handEmphasis(
	reveal: boolean,
	handReveal: MandalaHandReveal | undefined
): number {
	if (reveal || !handReveal?.emphasis) return 0;
	return Math.max(0, Math.min(1, handReveal.emphasis));
}

function paintHandMask(
	context: OffscreenCanvasRenderingContext2D,
	hand: PreparedMandalaPath["hand"],
	target: MandalaGuidePaintTarget,
	options: MandalaGuidePaintOptions,
	center: { x: number; y: number },
	adjustedStrokeWidth: number,
	progress: number,
	reveal: boolean
): void {
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.clearRect(0, 0, target.pixelWidth, target.pixelHeight);
	context.globalCompositeOperation = "source-over";
	context.globalAlpha = 1;
	context.setTransform(target.dpr, 0, 0, target.dpr, 0, 0);
	context.translate(center.x, center.y);
	context.scale(options.scale, options.scale);
	const offset = options.handOffsets?.[hand];
	if (offset) context.translate(offset.x, offset.y);
	context.strokeStyle = "white";
	context.lineWidth = adjustedStrokeWidth;
	context.lineCap = "round";
	context.lineJoin = "round";
	const handReveal = options.handReveal?.[hand];
	context.lineWidth =
		adjustedStrokeWidth *
		(1 + REVEAL_EMPHASIS_WIDTH * handEmphasis(reveal, handReveal));

	for (const path of options.paths) {
		if (path.hand !== hand) continue;
		const dash = revealDash(path, progress, reveal, handReveal);
		if (!dash) continue;
		context.setLineDash(dash.dash);
		context.lineDashOffset = dash.offset;
		context.stroke(path.path2d);
	}
}

/**
 * Clear the target and paint the complete mandala guide (or the revealed
 * portion of it) with the purple overlap on top. Leaves the context's
 * transform as it found it.
 */
export function paintMandalaGuide(
	target: MandalaGuidePaintTarget,
	options: MandalaGuidePaintOptions,
	masks: MandalaOverlapMasks
): void {
	const { context, pixelWidth, pixelHeight, dpr } = target;
	const reveal = options.reveal ?? false;
	const progress = reveal ? (options.progress ?? 1) : 1;
	// The guide is centred in whatever rectangle it is handed. On a square that
	// is the engine's grid centre; on a wider overlay frame the square sits
	// centred too, so the two still coincide.
	const center = { x: pixelWidth / dpr / 2, y: pixelHeight / dpr / 2 };
	// Compensate stroke width for the scale transform so it stays constant in
	// CSS pixels (thinned for a small drawing).
	const adjustedStrokeWidth =
		fitMandalaStrokeWidth(options.strokeWidth, options.scale) / options.scale;

	context.save();
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.clearRect(0, 0, pixelWidth, pixelHeight);
	context.setTransform(dpr, 0, 0, dpr, 0, 0);
	context.translate(center.x, center.y);
	context.scale(options.scale, options.scale);

	for (const path of options.paths) {
		const handReveal = options.handReveal?.[path.hand];
		const dash = revealDash(path, progress, reveal, handReveal);
		if (!dash) continue;
		const emphasis = handEmphasis(reveal, handReveal);
		context.strokeStyle = path.color;
		context.lineWidth =
			adjustedStrokeWidth * (1 + REVEAL_EMPHASIS_WIDTH * emphasis);
		context.lineCap = "round";
		context.lineJoin = "round";
		context.globalAlpha = 1;
		context.setLineDash(dash.dash);
		context.lineDashOffset = dash.offset;
		const offset = options.handOffsets?.[path.hand];
		if (offset) {
			context.save();
			context.translate(offset.x, offset.y);
		}
		context.stroke(path.path2d);
		if (emphasis > 0) {
			// A fresh line reads brighter: the same stroke again, part white.
			context.strokeStyle = "white";
			context.globalAlpha = REVEAL_EMPHASIS_LIGHT * emphasis;
			context.stroke(path.path2d);
		}
		if (offset) context.restore();
	}
	context.restore();

	const hasLeft = options.paths.some((path) => path.hand === "left");
	const hasRight = options.paths.some((path) => path.hand === "right");
	if (!hasLeft || !hasRight) return;

	const pair = masks.ensure(pixelWidth, pixelHeight);
	if (!pair) return;

	paintHandMask(
		pair.leftContext,
		"left",
		target,
		options,
		center,
		adjustedStrokeWidth,
		progress,
		reveal
	);
	paintHandMask(
		pair.rightContext,
		"right",
		target,
		options,
		center,
		adjustedStrokeWidth,
		progress,
		reveal
	);

	// Derive the intersection from the same hand colors as the visible paths.
	// A fixed purple incorrectly labels green/red or other custom palettes.
	const colors = resolveViewerCustomColorPair({
		left: options.paths.find((path) => path.hand === "left")?.color,
		right: options.paths.find((path) => path.hand === "right")?.color,
	});
	compositeMandalaOverlap({
		targetContext: context,
		overlapMaskContext: pair.leftContext,
		overlapMaskCanvas: pair.leftCanvas,
		otherMaskCanvas: pair.rightCanvas,
		width: pair.leftCanvas.width,
		height: pair.leftCanvas.height,
		color: mixColors(colors.left, colors.right),
	});
}
