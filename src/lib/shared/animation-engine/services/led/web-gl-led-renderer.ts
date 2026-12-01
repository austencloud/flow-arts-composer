/**
 * WebGLLedRenderer - photometric LED overlay
 *
 * Creates a transparent WebGL2 canvas overlaid on the Canvas2D animation canvas
 * and renders addressable LED props as a long-exposure photograph of themselves.
 *
 * Every quantity here comes from `domain/led-photometry.ts`. Nothing in this
 * file authors light: a prop carries a fixed flux budget, its LEDs divide that
 * budget between them, each LED deposits its share along the path it sweeps
 * during the frame, and the frames integrate under an explicit shutter.
 *
 * Architecture per frame:
 *   1. Streak pass:  one Gaussian capsule per LED per sub-step, additive, HDR
 *   2. Accumulate:   eye — history * exp(-dt/tau) + deposit, at a fixed gain
 *                    camera — two staggered box accumulators, same fixed gain
 *   3. Downsample:   5-level 13-tap chain, partial Karis on the first level
 *   4. Upsample:     3x3 tent mixed upward by the glare weight
 *   5. Display:      lerp composite, AgX tone map, straight-alpha output
 *
 * @deprecated Superseded by render-graph WebGPULedExecutor (WGSL port of the
 * same pipeline against the same photometry module). Gated behind
 * window.__TKA_UNIFIED_VIEWER.
 */

import { frameOffset, measureFrame } from "../../domain/types/canvas-frame";
import type { LedFrameInput, LedOverlayConfig, LedSample } from "../../domain/types/led-types";
import { ledBrightnessToFloat } from "../../domain/types/led-types";
import {
	BLOOM_COMPOSITE_STRENGTH,
	BLOOM_COMPOSITE_STRENGTH_MAX,
	BLOOM_TENT_RADIUS_FRAME_FRACTION,
	CAMERA_EXPOSURE_MAX_S,
	CAMERA_EXPOSURE_MIN_S,
	DISPLAY_EXPOSURE_GAIN,
	EYE_TIME_CONSTANT_S,
	GLARE_WEIGHT_MAX,
	GLARE_WEIGHT_MIN,
	MAX_SUB_STEPS,
	SHUTTER_GAIN_REFERENCE_S,
	effectiveSigmaPx,
	emitterSigmaPx,
	perLedFlux,
	pixelSigmaAtScale,
	propFluxAtScale,
	shutterNormalization,
	streakDensity,
	subStepCount,
	advanceBoxShutter,
	type LedShutter,
} from "../../domain/led-photometry";
import { LED_SAMPLER_MAX_LEDS } from "../led-sampler";
import { bloomChainSizes } from "./led-bloom-chain";
import { LedRepeatFrameGuard } from "./led-repeat-frame";
import {
	FULLSCREEN_VERT,
	LED_STREAK_VERT,
	LED_STREAK_FRAG,
	LED_ACCUMULATE_FRAG,
	LED_BOX_RESOLVE_FRAG,
	BLOOM_DOWNSAMPLE_FRAG,
	BLOOM_UPSAMPLE_FRAG,
	LED_DISPLAY_FRAG,
} from "./led-shader-sources";

const MAX_DPR = 2;
const MAX_LEDS = LED_SAMPLER_MAX_LEDS;

/** Floats per instance. One instance is one sub-step of one LED.
 *  Layout: [ax, ay, bx, by, r, g, b, density, sigma, capStart, capEnd,
 *  cutStartX, cutStartY, cutEndX, cutEndY] */
const INSTANCE_STRIDE_FLOATS = 15;

/** A join cut further than this from square to its own chord (cosine) is a
 *  cusp, not a curve; such a chord is cut square instead. */
const MIN_CUT_ALIGNMENT = 0.3;

// Scratch for writeJoinCuts, so building a frame allocates nothing.
const CUT_DIR = new Float32Array(2);
const CUT_NEIGHBOUR = new Float32Array(2);
const CUT_START = new Float32Array(2);
const CUT_END = new Float32Array(2);

/** Normalizes (x, y) into `out`, falling back to the chord (dx, dy) when the
 *  cut is degenerate or too oblique to be a join on a curve. */
function setCut(out: Float32Array, x: number, y: number, dx: number, dy: number): void {
	const len = Math.hypot(x, y);
	if (len > 1e-6) {
		const nx = x / len;
		const ny = y / len;
		if (nx * dx + ny * dy >= MIN_CUT_ALIGNMENT) {
			out[0] = nx;
			out[1] = ny;
			return;
		}
	}
	out[0] = dx;
	out[1] = dy;
}

/** Instances allocated up front. The buffer grows on demand up to
 *  MAX_LEDS * MAX_SUB_STEPS; a typical spin asks for 1-4 sub-steps, so
 *  reserving the ceiling would waste half a megabyte permanently. */
const INITIAL_SEGMENT_CAPACITY = MAX_LEDS * 2;
const MAX_SEGMENT_CAPACITY = MAX_LEDS * MAX_SUB_STEPS;

/** If the gap between frames exceeds this (seconds), or an LED jumps further
 *  than MAX_STREAK_VIEWBOX, the frame is a discontinuity: the capsule collapses
 *  to a stationary splat rather than stretching across a pause or a reset. */
const MAX_STREAK_DT = 0.1;
const MAX_STREAK_VIEWBOX = 400;

/** Substituted for the real elapsed time on the first frame and across a
 *  discontinuity, where the measured gap says nothing about motion. */
const FALLBACK_DT = 1 / 60;
const MIN_DT = 1 / 240;

const NO_PRIORS: readonly (readonly LedSample[])[] = [];

/** Where one LED's path began this frame, for whole-frame cap decisions
 *  across the prior-set passes. */
interface FrameStart {
	x: number;
	y: number;
	firstSegment: number;
	startCap: number;
}

// Framebuffer types (mirrored from WebGLFireRenderer)

interface DoubleFBO {
	read: FBOAttachment;
	write: FBOAttachment;
}

interface FBOAttachment {
	fbo: WebGLFramebuffer;
	texture: WebGLTexture;
}

/** Diagnostic switches read from `window.__tka_led_blast`. */
interface LedBlastFlags {
	noTrail: boolean;
	noBloom: boolean;
	noBloomUpsample: boolean;
	spritesOnly: boolean;
}

/** The frame's centred square, the region LED positions are drawn in. */
function centredSquare(width: number, height: number): { x: number; y: number; side: number } {
	const side = Math.min(width, height);
	return {
		x: Math.round((width - side) / 2),
		y: Math.round((height - side) / 2),
		side,
	};
}

// Shader program with cached uniform locations

interface ShaderProgram {
	program: WebGLProgram;
	uniforms: Map<string, WebGLUniformLocation>;
}

/** One prop's LEDs for one frame. Photometry is per-prop: flux, footprint and
 *  sub-step count all depend on how many LEDs share this strip and how long it
 *  is on screen. */
interface PropGroup {
	/** Indices into `input.leds`. */
	members: number[];
	firstLedIndex: number;
	lastLedIndex: number;
	firstMember: number;
	lastMember: number;
}

export class WebGLLedRenderer {
	private canvas: HTMLCanvasElement | null = null;
	private gl: WebGL2RenderingContext | null = null;
	private initialized = false;
	private dpr = 1;

	// Shader programs
	private streakProgram: ShaderProgram | null = null;
	private accumProgram: ShaderProgram | null = null;
	private boxResolveProgram: ShaderProgram | null = null;
	private bloomDownProgram: ShaderProgram | null = null;
	private bloomUpProgram: ShaderProgram | null = null;
	private displayProgram: ShaderProgram | null = null;

	// Geometry
	private quadVAO: WebGLVertexArrayObject | null = null;
	private streakVAO: WebGLVertexArrayObject | null = null;
	private quadBuffer: WebGLBuffer | null = null;
	private instanceBuffer: WebGLBuffer | null = null;
	private segmentCapacity = INITIAL_SEGMENT_CAPACITY;
	private instanceData: Float32Array = new Float32Array(
		INITIAL_SEGMENT_CAPACITY * INSTANCE_STRIDE_FLOATS,
	);

	/** Per-LED previous-frame positions in input canvas coords, keyed by
	 *  `propIndex*1000 + ledIndex`. Those coords include the frame's centring
	 *  offset, so a change of `inputFrame` carries them onto the new square
	 *  (`carryPositions`). */
	private prevPositions: Map<number, { x: number; y: number }> = new Map();
	/** The input frame the stored positions were measured in. A change moves
	 *  every LED at once (the square re-centres and rescales), which would
	 *  otherwise deposit a streak from the old spot to the new one. */
	private inputFrame = { width: 0, height: 0 };
	/** Previous-frame position of each LED in this frame's order, viewbox coords. */
	private prevScratch = new Float32Array(MAX_LEDS * 2);
	/** Reused across frames; a per-frame Map would allocate inside the RAF loop. */
	private propGroups: Map<number, PropGroup> = new Map();
	/** Sub-step rotation and center tables, indexed 0..subSteps. */
	private stepCos = new Float32Array(MAX_SUB_STEPS + 1);
	private stepSin = new Float32Array(MAX_SUB_STEPS + 1);
	private stepCx = new Float32Array(MAX_SUB_STEPS + 1);
	private stepCy = new Float32Array(MAX_SUB_STEPS + 1);
	/** Timestamp of the last frame rendered, in seconds (from the input). */
	private lastFrameTime = -1;
	/** Per-frame path starts, keyed like prevPositions; used only when a frame
	 *  deposits more than one pass. */
	private readonly frameStart: Map<number, FrameStart> = new Map();
	/** Recognises a re-render of the moment already on the canvas. */
	private repeatGuard = new LedRepeatFrameGuard(MAX_LEDS);

	// Framebuffers
	private depositFBO: FBOAttachment | null = null;
	private accumFBOs: DoubleFBO | null = null;
	/** The two staggered box-shutter accumulators. Camera mode only; allocated
	 *  with the rest so a shutter switch never stalls on a texture upload. */
	private boxFBOs: { a: FBOAttachment; b: FBOAttachment } | null = null;
	/** Seconds each box accumulator has been integrating. Seeded one exposure
	 *  apart on the first camera frame; see advanceBoxShutter. */
	private boxAgeA = 0;
	private boxAgeB = 0;
	private boxSeeded = false;
	private bloomMips: FBOAttachment[] = [];
	private bloomMipSizes: Array<{ w: number; h: number }> = [];
	/** Leading bloom levels that only prefilter; the glare is read from the one after. */
	private bloomPrefilter = 0;
	/** The `k` the bloom chain was built for. */
	private bloomK = 1;
	/** Canvas pixels per look pixel this frame; 1 when the caller gave no look scale. */
	private lookK = 1;
	private lookScaleCss: number | undefined;

	// Display dimensions (physical pixels)
	private displayWidth = 0;
	private displayHeight = 0;

	// Reduced motion
	private reducedMotion = false;

	initialize(container: HTMLElement, width: number, height: number): boolean {
		this.canvas = document.createElement("canvas");
		this.canvas.style.position = "absolute";
		this.canvas.style.top = "0";
		this.canvas.style.left = "0";
		this.canvas.style.width = "100%";
		this.canvas.style.height = "100%";
		this.canvas.style.pointerEvents = "none";
		this.canvas.style.zIndex = "3";
		this.canvas.style.background = "transparent";
		this.canvas.setAttribute("aria-hidden", "true");
		this.canvas.dataset.animationLayer = "led";

		this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
		this.displayWidth = Math.round(width * this.dpr);
		this.displayHeight = Math.round(height * this.dpr);
		this.canvas.width = this.displayWidth;
		this.canvas.height = this.displayHeight;

		container.appendChild(this.canvas);

		return this.initGLContext(width, height, true);
	}

	initializeHeadless(width: number, height: number): boolean {
		this.canvas = new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement;
		this.dpr = 1;
		this.displayWidth = width;
		this.displayHeight = height;
		return this.initGLContext(width, height, false);
	}

	private initGLContext(_width: number, _height: number, isDom: boolean): boolean {
		this.gl = this.canvas!.getContext("webgl2", {
			alpha: true,
			premultipliedAlpha: false,
			antialias: false,
			depth: false,
			stencil: false,
			preserveDrawingBuffer: true,
		}) as WebGL2RenderingContext | null;

		if (!this.gl) {
			console.warn("WebGL2 not available for LED overlay");
			this.cleanup();
			return false;
		}

		const gl = this.gl;

		const ext = gl.getExtension("EXT_color_buffer_float");
		if (!ext) {
			console.warn("EXT_color_buffer_float not available - LED overlay requires float FBOs");
			this.cleanup();
			return false;
		}
		gl.getExtension("OES_texture_float_linear");

		if (!this.compileAllPrograms()) {
			this.cleanup();
			return false;
		}

		this.createGeometry();
		this.createFramebuffers();
		this.clearAllFramebuffers();

		gl.disable(gl.DEPTH_TEST);

		if (isDom && typeof window !== "undefined" && window.matchMedia) {
			this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		}

		this.initialized = true;
		return true;
	}

	resize(width: number, height: number): void {
		if (!this.canvas || !this.gl) return;
		const gl = this.gl;
		const previousWidth = this.displayWidth;
		const previousHeight = this.displayHeight;

		this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
		this.displayWidth = Math.round(width * this.dpr);
		this.displayHeight = Math.round(height * this.dpr);
		this.canvas.width = this.displayWidth;
		this.canvas.height = this.displayHeight;

		// Recreate all framebuffers at the new size, carrying the retained light
		// across. Wiping it put every trail out at once and brought the lights
		// back dim, which showed whenever the canvas settled into a new box (the
		// end of a post's opening tunnel).
		const history = this.accumFBOs
			? {
					width: previousWidth,
					height: previousHeight,
					accum: this.accumFBOs.read,
					box: this.boxSeeded ? this.boxFBOs : null,
				}
			: null;
		const kept = history
			? [history.accum, ...(history.box ? [history.box.a, history.box.b] : [])]
			: [];
		this.destroyFramebuffers(new Set(kept));
		this.createFramebuffers();
		this.clearAllFramebuffers();
		if (history) {
			this.carryHistory(history);
			for (const target of kept) {
				gl.deleteTexture(target.texture);
				gl.deleteFramebuffer(target.fbo);
			}
		}
	}

	/**
	 * Copies retained light from the framebuffers of the previous size into the
	 * new ones. LED positions live in the frame's centred square, so the old
	 * square is scaled onto the new one; light outside it is dropped.
	 */
	private carryHistory(history: {
		width: number;
		height: number;
		accum: FBOAttachment;
		box: { a: FBOAttachment; b: FBOAttachment } | null;
	}): void {
		const gl = this.gl!;
		if (history.width <= 0 || history.height <= 0) return;
		const from = centredSquare(history.width, history.height);
		const to = centredSquare(this.displayWidth, this.displayHeight);
		const pairs: Array<[FBOAttachment, FBOAttachment]> = [
			[history.accum, this.accumFBOs!.read],
		];
		if (history.box && this.boxFBOs) {
			pairs.push([history.box.a, this.boxFBOs.a], [history.box.b, this.boxFBOs.b]);
			this.boxSeeded = true;
		}
		for (const [source, target] of pairs) {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source.fbo);
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.fbo);
			gl.blitFramebuffer(
				from.x, from.y, from.x + from.side, from.y + from.side,
				to.x, to.y, to.x + to.side, to.y + to.side,
				gl.COLOR_BUFFER_BIT,
				gl.LINEAR,
			);
		}
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
		gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
	}

	private _diagFrameCount = 0;

	// Nuclear blast diagnostic flags — set from console:
	// window.__tka_led_blast = { noTrail: true }  etc.
	private getBlastFlags(): LedBlastFlags {
		const w = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>).__tka_led_blast as Record<string, boolean> | undefined : undefined;
		return {
			noTrail: w?.noTrail === true,
			noBloom: w?.noBloom === true,
			noBloomUpsample: w?.noBloomUpsample === true,
			spritesOnly: w?.spritesOnly === true,
		};
	}

	renderLeds(input: LedFrameInput, config: LedOverlayConfig): void {
		if (!this.gl || !this.initialized) return;
		const gl = this.gl;

		if (this._diagFrameCount < 3) {
			this._diagFrameCount++;
		}

		const blast = this.getBlastFlags();

		if (input.leds.length === 0) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			this.repeatGuard.reset();
			return;
		}

		// The look scale rides in on the frame, so a new value (a window resized
		// while the picture stands still) rebuilds the glare chain. The repeat
		// guard treats it like a resized frame: the carried light keeps its
		// per-pixel value when laid onto the new size, so showing it again is
		// right and no new exposure is deposited.
		this.lookScaleCss = input.lookScale;
		this.lookK = this.lookScaleFactor();
		if (this.lookK !== this.bloomK) this.rebuildBloomChain();

		// An export holds each frame's time for a dozen loop ticks; a repeat of
		// a continuous frame would only bead the trail. See LedRepeatFrameGuard.
		const lookKey = LedRepeatFrameGuard.lookKey(config.look, this.reducedMotion);
		const verdict = this.repeatGuard.classify(
			input,
			lookKey,
			this.displayWidth,
			this.displayHeight,
			this.lookK,
		);
		if (verdict === "repeat") return;
		if (verdict === "reframe" && !blast.noTrail && !blast.spritesOnly) {
			// The moment already drawn, on a frame that resized after it was drawn.
			// `resize` carried the retained light onto the new square; drawing it
			// as a new exposure deposited a dot at every LED and decayed the trail
			// again, once per frame of the opening tunnel's resizing box.
			this.adoptFrame(input.canvasWidth, input.canvasHeight);
			this.present(this.accumFBOs!.read.texture, config, blast);
			this.repeatGuard.record(
				input,
				lookKey,
				this.displayWidth,
				this.displayHeight,
				true,
				this.lookK,
			);
			return;
		}

		// Reset blend state to known baseline before each frame
		gl.disable(gl.BLEND);

		const currentTimeSec = input.currentTime / 1000;
		const rawDt = this.lastFrameTime >= 0 ? currentTimeSec - this.lastFrameTime : 0;
		// Prior sets bridge a slow frame: the streak rule is judged on the
		// per-pass delta so the bridged frame reads as a streak, not a gap. A
		// discontinuity still deposits one reference step in total.
		const priors = input.priorSamples ?? NO_PRIORS;
		const passes = priors.length + 1;
		const perPassRaw = rawDt / passes;
		const isDiscontinuity =
			rawDt <= 0 || perPassRaw > MAX_STREAK_DT || input.pathBreak === true;
		const passDt = isDiscontinuity
			? FALLBACK_DT / passes
			: Math.min(Math.max(perPassRaw, MIN_DT), MAX_STREAK_DT);
		// The shutter integrates the whole frame.
		const dt = isDiscontinuity ? FALLBACK_DT : passDt * passes;
		this.lastFrameTime = currentTimeSec;

		// A change of input frame size keeps the streak: buildSegments carries
		// the stored positions onto the new square. One pass per prior set, then
		// the final pass; caps are judged on the whole frame's path.
		this.frameStart.clear();
		let segmentCount = 0;
		for (let pass = 0; pass < passes; pass++) {
			segmentCount = this.buildSegments(
				pass < priors.length ? priors[pass]! : input.leds,
				input.canvasWidth,
				input.canvasHeight,
				config,
				passDt,
				isDiscontinuity && pass === 0,
				pass === 0,
				pass === passes - 1,
				segmentCount,
			);
		}
		if (segmentCount === 0) {
			this.repeatGuard.reset();
			return;
		}
		this.repeatGuard.record(
			input,
			lookKey,
			this.displayWidth,
			this.displayHeight,
			!isDiscontinuity,
			this.lookK,
		);

		gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
		gl.bufferSubData(
			gl.ARRAY_BUFFER,
			0,
			this.instanceData.subarray(0, segmentCount * INSTANCE_STRIDE_FLOATS),
		);

		// 1. Deposit this frame's streaks into the HDR buffer. Additive, because
		//    two emitters lighting the same pixel deposit the sum of their energy.
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.depositFBO!.fbo);
		gl.viewport(0, 0, this.displayWidth, this.displayHeight);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.useProgram(this.streakProgram!.program);
		gl.uniform2f(
			this.streakProgram!.uniforms.get("u_resolution")!,
			this.displayWidth,
			this.displayHeight,
		);
		gl.bindVertexArray(this.streakVAO);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, segmentCount);
		gl.bindVertexArray(null);

		// 2. Shutter accumulation
		const configured = config.look.shutter;
		// Reduced motion holds exactly one frame, so the box path's two-buffer
		// integration has nothing to integrate — take the eye path either way.
		const useBox =
			configured.mode === "camera" &&
			!this.reducedMotion &&
			!blast.noTrail &&
			!blast.spritesOnly &&
			this.boxFBOs !== null &&
			this.boxResolveProgram !== null;
		if (useBox) {
			this.accumulateBoxShutter(configured.exposureSeconds, dt);
		} else {
			// Whatever is in the box buffers is now stale by an unknown gap, so
			// re-entering camera mode starts from a clean, correctly staggered pair.
			this.boxSeeded = false;
		}
		const shutter = this.resolveShutter(configured);
		if (!useBox && !blast.noTrail && !blast.spritesOnly) {
			const tau = Math.max(shutter.timeConstantSeconds, 1e-6);
			// exp(-dt/tau), not a per-frame constant: the constant made the same
			// look decay differently at 30 and 60fps.
			const decay = this.reducedMotion ? 0 : Math.exp(-dt / tau);
			// Scales to a fixed detector gain, not to the persistence window — see
			// `shutterNormalization`. With persistence suppressed the accumulation
			// holds exactly one frame instead of integrating, so that branch is
			// scaled by the frame's own weight to land where a dwelling emitter
			// lands at the reference constant.
			const normalization = this.reducedMotion ? dt : shutterNormalization(shutter, dt);

			gl.disable(gl.BLEND);
			gl.useProgram(this.accumProgram!.program);
			gl.bindFramebuffer(gl.FRAMEBUFFER, this.accumFBOs!.write.fbo);
			gl.viewport(0, 0, this.displayWidth, this.displayHeight);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, this.depositFBO!.texture);
			gl.uniform1i(this.accumProgram!.uniforms.get("u_deposit")!, 0);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, this.accumFBOs!.read.texture);
			gl.uniform1i(this.accumProgram!.uniforms.get("u_history")!, 1);
			gl.uniform1f(this.accumProgram!.uniforms.get("u_decay")!, decay);
			gl.uniform1f(
				this.accumProgram!.uniforms.get("u_depositScale")!,
				1 / Math.max(normalization, 1e-6),
			);
			gl.bindVertexArray(this.quadVAO);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			gl.bindVertexArray(null);
			this.swapFBO(this.accumFBOs!);
		}

		const sceneTexture = (blast.noTrail || blast.spritesOnly)
			? this.depositFBO!.texture
			: this.accumFBOs!.read.texture;
		this.present(sceneTexture, config, blast);
	}

	/** Glare and tone mapping: shows `sceneTexture` on the visible canvas. */
	private present(
		sceneTexture: WebGLTexture,
		config: LedOverlayConfig,
		blast: LedBlastFlags,
	): void {
		const gl = this.gl!;
		const pre = this.bloomPrefilter;

		// 3-4. Glare pyramid
		if (!blast.noBloom && !blast.spritesOnly) {
			// 3. Downsample. No threshold and no knee: the buffer holds nothing
			//    but emitter light, so there is nothing to separate out.
			let srcTexture = sceneTexture;
			let srcWidth = this.displayWidth;
			let srcHeight = this.displayHeight;
			gl.disable(gl.BLEND);
			gl.useProgram(this.bloomDownProgram!.program);
			gl.bindVertexArray(this.quadVAO);

			for (let i = 0; i < this.bloomMips.length; i++) {
				const mip = this.bloomMips[i]!;
				const mipSize = this.bloomMipSizes[i]!;
				gl.bindFramebuffer(gl.FRAMEBUFFER, mip.fbo);
				gl.viewport(0, 0, mipSize.w, mipSize.h);
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, srcTexture);
				gl.uniform1i(this.bloomDownProgram!.uniforms.get("u_source")!, 0);
				gl.uniform2f(
					this.bloomDownProgram!.uniforms.get("u_texelSize")!,
					1.0 / srcWidth,
					1.0 / srcHeight,
				);
				// Karis on the first composited level only. The LED cores are the fireflies;
				// suppressing them at every level averages the subject away.
				gl.uniform1f(this.bloomDownProgram!.uniforms.get("u_karis")!, i === pre ? 1 : 0);
				gl.drawArrays(gl.TRIANGLES, 0, 6);

				srcTexture = mip.texture;
				srcWidth = mipSize.w;
				srcHeight = mipSize.h;
			}

			// 4. Upsample. Constant-alpha blending performs mix(up, tent, w) with
			//    w the per-mip glare weight, whose geometric progression is what
			//    sets the falloff exponent.
			if (!blast.noBloomUpsample) {
				const glare = Math.min(
					GLARE_WEIGHT_MAX,
					Math.max(GLARE_WEIGHT_MIN, config.look.glare),
				);
				const tentY = BLOOM_TENT_RADIUS_FRAME_FRACTION;
				const tentX = tentY * (this.displayHeight / Math.max(this.displayWidth, 1));

				gl.enable(gl.BLEND);
				gl.blendColor(0, 0, 0, glare);
				gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
				gl.useProgram(this.bloomUpProgram!.program);
				gl.uniform2f(this.bloomUpProgram!.uniforms.get("u_tentOffset")!, tentX, tentY);
				for (let i = this.bloomMips.length - 1; i > pre; i--) {
					const target = this.bloomMips[i - 1]!;
					const source = this.bloomMips[i]!;
					const targetSize = this.bloomMipSizes[i - 1]!;
					gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
					gl.viewport(0, 0, targetSize.w, targetSize.h);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, source.texture);
					gl.uniform1i(this.bloomUpProgram!.uniforms.get("u_source")!, 0);
					gl.drawArrays(gl.TRIANGLES, 0, 6);
				}
				gl.disable(gl.BLEND);
			}
			gl.bindVertexArray(null);
		}

		// 5. Composite and tone map, once, to the visible canvas.
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFuncSeparate(
			gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA,
			gl.ONE, gl.ONE_MINUS_SRC_ALPHA,
		);
		gl.useProgram(this.displayProgram!.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
		gl.uniform1i(this.displayProgram!.uniforms.get("u_scene")!, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.bloomMips[pre]!.texture);
		gl.uniform1i(this.displayProgram!.uniforms.get("u_bloom")!, 1);
		gl.uniform1f(
			this.displayProgram!.uniforms.get("u_bloomStrength")!,
			(blast.noBloom || blast.spritesOnly)
				? 0.0
				: Math.min(BLOOM_COMPOSITE_STRENGTH, BLOOM_COMPOSITE_STRENGTH_MAX),
		);
		gl.uniform1f(
			this.displayProgram!.uniforms.get("u_exposure")!,
			DISPLAY_EXPOSURE_GAIN,
		);
		gl.bindVertexArray(this.quadVAO);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
	}

	// Photometry -> instance data

	/**
	 * Integrates this frame's deposit into the two staggered box accumulators and
	 * resolves them into the scene texture the rest of the pipeline reads.
	 *
	 * Each accumulator is a plain sum with no decay, cleared every two exposures;
	 * scaling by the fixed sensor gain turns that sum into radiance, which is what
	 * a camera integrating at constant gain measures. Staggering the pair one
	 * exposure apart and blending under complementary triangular weights hides the
	 * clears and pins the effective window to exactly one exposure. See
	 * `advanceBoxShutter` and `LED_BOX_RESOLVE_FRAG`.
	 */
	private accumulateBoxShutter(exposureSeconds: number, dt: number): void {
		const gl = this.gl!;
		const box = this.boxFBOs!;
		const resolve = this.boxResolveProgram!;
		const exposure = Math.min(
			CAMERA_EXPOSURE_MAX_S,
			Math.max(CAMERA_EXPOSURE_MIN_S, exposureSeconds),
		);

		if (!this.boxSeeded) {
			// One exposure of stagger across a two-exposure period: see
			// advanceBoxShutter for why that is what integrates over `exposure`.
			this.boxAgeA = 0;
			this.boxAgeB = exposure;
			this.boxSeeded = true;
			gl.disable(gl.BLEND);
			for (const target of [box.a, box.b]) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
				gl.viewport(0, 0, this.displayWidth, this.displayHeight);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
			}
		}

		const phase = advanceBoxShutter(this.boxAgeA, this.boxAgeB, exposure, dt);
		this.boxAgeA = phase.ageA;
		this.boxAgeB = phase.ageB;

		// Add this frame's deposit to both sums. The accumulate program doubles as
		// the blit — a decay of 0 discards its history sample — and ONE/ONE
		// blending is what performs the accumulation, so no target is ever also an
		// input.
		gl.useProgram(this.accumProgram!.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.depositFBO!.texture);
		gl.uniform1i(this.accumProgram!.uniforms.get("u_deposit")!, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.depositFBO!.texture);
		gl.uniform1i(this.accumProgram!.uniforms.get("u_history")!, 1);
		gl.uniform1f(this.accumProgram!.uniforms.get("u_decay")!, 0);
		gl.uniform1f(this.accumProgram!.uniforms.get("u_depositScale")!, 1);
		gl.bindVertexArray(this.quadVAO);

		for (const [target, reset] of [
			[box.a, phase.resetA],
			[box.b, phase.resetB],
		] as Array<[FBOAttachment, boolean]>) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
			gl.viewport(0, 0, this.displayWidth, this.displayHeight);
			if (reset) {
				gl.disable(gl.BLEND);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
			}
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
		}
		gl.disable(gl.BLEND);

		// Resolve into the exponential path's own target, so both shutters hand the
		// same texture downstream and a mode switch inherits a valid history rather
		// than one black frame.
		gl.useProgram(resolve.program);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.accumFBOs!.write.fbo);
		gl.viewport(0, 0, this.displayWidth, this.displayHeight);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, box.a.texture);
		gl.uniform1i(resolve.uniforms.get("u_boxA")!, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, box.b.texture);
		gl.uniform1i(resolve.uniforms.get("u_boxB")!, 1);
		gl.uniform1f(resolve.uniforms.get("u_weightA")!, phase.weightA);
		gl.uniform1f(resolve.uniforms.get("u_weightB")!, phase.weightB);
		gl.uniform1f(resolve.uniforms.get("u_invGain")!, 1 / SHUTTER_GAIN_REFERENCE_S);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
		this.swapFBO(this.accumFBOs!);
	}

	/**
	 * The eye shutter the exponential accumulation path runs on.
	 *
	 * A camera exposure only reaches here when the box path is unavailable —
	 * reduced motion, which holds a single frame anyway, or a perf blast that has
	 * already cut the trail. Both discard history, so the substituted time
	 * constant never actually integrates anything.
	 */
	private resolveShutter(shutter: LedShutter): Extract<LedShutter, { mode: "eye" }> {
		if (shutter.mode === "camera") {
			return { mode: "eye", timeConstantSeconds: EYE_TIME_CONSTANT_S };
		}
		return shutter;
	}

	/**
	 * Fills the instance buffer with one capsule per LED per sub-step, starting
	 * at `startIndex`, and returns the new count. A frame is one pass unless
	 * prior sets bridge it; `firstPass`/`lastPass` mark the frame's ends so
	 * caps and state pruning apply to the whole frame, not to each pass.
	 */
	private buildSegments(
		leds: readonly LedSample[],
		canvasWidth: number,
		canvasHeight: number,
		config: LedOverlayConfig,
		dt: number,
		timeDiscontinuity: boolean,
		firstPass: boolean,
		lastPass: boolean,
		startIndex: number,
	): number {
		const keptPositions = this.adoptFrame(canvasWidth, canvasHeight);
		const isDiscontinuity = timeDiscontinuity || !keptPositions;

		const ledCount = Math.min(leds.length, MAX_LEDS);
		const scaleX = this.displayWidth / Math.max(canvasWidth, 1);
		const scaleY = this.displayHeight / Math.max(canvasHeight, 1);

		// Pass 1: resolve each LED's previous position and group by prop. Flux and
		// footprint are properties of a strip, so nothing can be computed per LED
		// until every LED on that strip is known.
		for (const group of this.propGroups.values()) {
			group.members.length = 0;
		}

		const seenKeys = new Set<number>();
		for (let i = 0; i < ledCount; i++) {
			const led = leds[i]!;
			// Stride 1000 so a 200-LED staff on any prop index keeps a unique key.
			const key = led.propIndex * 1000 + led.ledIndex;
			seenKeys.add(key);

			let prevX = led.x;
			let prevY = led.y;
			const stored = this.prevPositions.get(key);
			if (stored && !isDiscontinuity) {
				const ddx = led.x - stored.x;
				const ddy = led.y - stored.y;
				if (ddx * ddx + ddy * ddy <= MAX_STREAK_VIEWBOX * MAX_STREAK_VIEWBOX) {
					prevX = stored.x;
					prevY = stored.y;
				}
			}
			this.prevScratch[i * 2] = prevX;
			this.prevScratch[i * 2 + 1] = prevY;

			if (stored) {
				stored.x = led.x;
				stored.y = led.y;
			} else {
				this.prevPositions.set(key, { x: led.x, y: led.y });
			}

			let group = this.propGroups.get(led.propIndex);
			if (!group) {
				group = {
					members: [],
					firstLedIndex: led.ledIndex,
					lastLedIndex: led.ledIndex,
					firstMember: i,
					lastMember: i,
				};
				this.propGroups.set(led.propIndex, group);
			}
			if (group.members.length === 0) {
				group.firstLedIndex = led.ledIndex;
				group.lastLedIndex = led.ledIndex;
				group.firstMember = i;
				group.lastMember = i;
			} else if (led.ledIndex < group.firstLedIndex) {
				group.firstLedIndex = led.ledIndex;
				group.firstMember = i;
			} else if (led.ledIndex > group.lastLedIndex) {
				group.lastLedIndex = led.ledIndex;
				group.lastMember = i;
			}
			group.members.push(i);
		}

		// Drop state for LEDs that disappeared this frame so they start fresh
		// next time they reappear rather than streaking across the gap. A prior
		// set may lack an LED the frame still has (a layer the sampler could not
		// vouch for), so only the final pass prunes.
		if (lastPass) {
			for (const key of this.prevPositions.keys()) {
				if (!seenKeys.has(key)) this.prevPositions.delete(key);
			}
		}

		const propFlux = propFluxAtScale(this.lookK) * ledBrightnessToFloat(config.look.brightness);
		const pixelSigma = pixelSigmaAtScale(this.lookK);
		let written = startIndex;

		for (const group of this.propGroups.values()) {
			const count = group.members.length;
			if (count === 0) continue;

			const firstLed = leds[group.firstMember]!;
			const lastLed = leds[group.lastMember]!;
			const currFirstX = firstLed.x * scaleX;
			const currFirstY = firstLed.y * scaleY;
			const currLastX = lastLed.x * scaleX;
			const currLastY = lastLed.y * scaleY;
			const prevFirstX = this.prevScratch[group.firstMember * 2]! * scaleX;
			const prevFirstY = this.prevScratch[group.firstMember * 2 + 1]! * scaleY;
			const prevLastX = this.prevScratch[group.lastMember * 2]! * scaleX;
			const prevLastY = this.prevScratch[group.lastMember * 2 + 1]! * scaleY;

			const stripLengthPx = Math.hypot(currLastX - currFirstX, currLastY - currFirstY);
			const sigmaEff = effectiveSigmaPx(
				emitterSigmaPx(stripLengthPx, count, pixelSigma),
				pixelSigma,
			);
			const flux = perLedFlux(propFlux, count);

			// The strip is rigid, so its motion this frame is a rotation about its
			// own axis plus a translation of its midpoint. Recovering both is what
			// lets a sub-step follow the arc instead of chording it.
			const currAngle = Math.atan2(currLastY - currFirstY, currLastX - currFirstX);
			const prevAngle = Math.atan2(prevLastY - prevFirstY, prevLastX - prevFirstX);
			let deltaAngle = currAngle - prevAngle;
			if (!Number.isFinite(deltaAngle)) deltaAngle = 0;
			deltaAngle -= Math.round(deltaAngle / (Math.PI * 2)) * Math.PI * 2;

			const prevCx = (prevFirstX + prevLastX) * 0.5;
			const prevCy = (prevFirstY + prevLastY) * 0.5;
			const currCx = (currFirstX + currLastX) * 0.5;
			const currCy = (currFirstY + currLastY) * 0.5;

			const angularSpeed = Math.abs(deltaAngle) / dt;
			const subSteps = subStepCount(angularSpeed, dt, stripLengthPx * 0.5, sigmaEff);
			const subDt = dt / subSteps;

			for (let k = 0; k <= subSteps; k++) {
				const t = k / subSteps;
				const angle = deltaAngle * t;
				this.stepCos[k] = Math.cos(angle);
				this.stepSin[k] = Math.sin(angle);
				this.stepCx[k] = prevCx + (currCx - prevCx) * t;
				this.stepCy[k] = prevCy + (currCy - prevCy) * t;
			}
			const endCos = this.stepCos[subSteps]!;
			const endSin = this.stepSin[subSteps]!;

			for (const member of group.members) {
				const led = leds[member]!;
				const currX = led.x * scaleX;
				const currY = led.y * scaleY;
				const relX = this.prevScratch[member * 2]! * scaleX - prevCx;
				const relY = this.prevScratch[member * 2 + 1]! * scaleY - prevCy;

				// The sagitta the sub-step count answers to is this LED's own, and
				// an LED near the pivot has none: it needs one segment however
				// fast the tip is moving. Subdividing it anyway splits the splat
				// that surrounds it into wedges of dt/N and costs real energy,
				// which breaks the subdivision invariant. Steps merge in groups
				// rather than being recounted so the prop's rotation table stays
				// shared, and merged segments still tile the same path.
				const ledSteps = subStepCount(
					angularSpeed,
					dt,
					Math.hypot(relX, relY),
					sigmaEff,
				);
				const stepGroup = Math.max(1, Math.ceil(subSteps / ledSteps));

				// The rigid model lands close to the sampler's own end position but
				// not exactly on it. Distributing the residual linearly over the
				// path keeps the sub-steps continuous with the next frame.
				const modeledEndX = relX * endCos - relY * endSin + currCx;
				const modeledEndY = relX * endSin + relY * endCos + currCy;
				const correctX = currX - modeledEndX;
				const correctY = currY - modeledEndY;

				let ax = relX * this.stepCos[0]! - relY * this.stepSin[0]! + this.stepCx[0]!;
				let ay = relX * this.stepSin[0]! + relY * this.stepCos[0]! + this.stepCy[0]!;

				// The path continues across frames, so this frame's own ends are
				// joins as well. Rounding them deposits a half-Gaussian where one
				// frame hands off to the next AND another when the next frame starts
				// there, painting a bright dot at every frame boundary — an arc of
				// confetti rather than an arc. Round caps belong only to a genuinely
				// isolated splat: an emitter that barely moved this frame, or one
				// whose history was just discarded and so has no path to continue.
				// Across prior-set passes the frame's path is judged as a whole:
				// the first pass records where each LED started, the last pass
				// measures to the final position and patches the first pass's
				// start cap when the whole frame turned out isolated.
				let framePathPx: number;
				let start: FrameStart | null = null;
				if (firstPass && lastPass) {
					framePathPx = Math.hypot(currX - ax, currY - ay);
				} else {
					const key = led.propIndex * 1000 + led.ledIndex;
					start = this.frameStart.get(key) ?? null;
					if (firstPass || !start) {
						start = {
							x: ax,
							y: ay,
							firstSegment: written,
							startCap: isDiscontinuity ? 1 : 0,
						};
						this.frameStart.set(key, start);
					}
					framePathPx = Math.hypot(currX - start.x, currY - start.y);
				}
				const isolated = lastPass && framePathPx < sigmaEff;
				const pathStartCap = firstPass ? (isolated || isDiscontinuity ? 1 : 0) : 0;
				const pathEndCap = isolated ? 1 : 0;
				if (isolated && start && !firstPass && start.startCap === 0) {
					this.instanceData[start.firstSegment * INSTANCE_STRIDE_FLOATS + 9] = 1;
					start.startCap = 1;
				}
				const firstSegment = written;
				let firstTurn = 0;
				let lastTurn = 0;

				for (let k = 0; k < subSteps; k += stepGroup) {
					const kNext = Math.min(k + stepGroup, subSteps);
					const t = kNext / subSteps;
					const turn = (deltaAngle * (kNext - k)) / subSteps;
					if (k === 0) firstTurn = turn;
					lastTurn = turn;
					const bx =
						relX * this.stepCos[kNext]! - relY * this.stepSin[kNext]! + this.stepCx[kNext]! + correctX * t;
					const by =
						relX * this.stepSin[kNext]! + relY * this.stepCos[kNext]! + this.stepCy[kNext]! + correctY * t;

					if (written >= MAX_SEGMENT_CAPACITY) break;
					this.ensureSegmentCapacity(written + 1);

					const chordPx = Math.hypot(bx - ax, by - ay);
					// Subdivision-invariant: dt/N over chord/N deposits the same
					// total energy as the single undivided segment.
					const density =
						streakDensity(flux, subDt * (kNext - k), chordPx, sigmaEff) * led.brightness;

					const offset = written * INSTANCE_STRIDE_FLOATS;
					this.instanceData[offset + 0] = ax;
					this.instanceData[offset + 1] = ay;
					this.instanceData[offset + 2] = bx;
					this.instanceData[offset + 3] = by;
					this.instanceData[offset + 4] = led.r;
					this.instanceData[offset + 5] = led.g;
					this.instanceData[offset + 6] = led.b;
					this.instanceData[offset + 7] = density;
					this.instanceData[offset + 8] = sigmaEff;
					// Round caps only where the path genuinely ends; a round cap at
					// any join, within a frame or between two, deposits that join's
					// half-Gaussian twice.
					this.instanceData[offset + 9] = k === 0 ? pathStartCap : 0;
					this.instanceData[offset + 10] = kNext === subSteps ? pathEndCap : 0;
					written++;

					ax = bx;
					ay = by;
				}
				this.writeJoinCuts(firstSegment, written, firstTurn, lastTurn);
			}
		}

		return written;
	}

	/**
	 * Angles the butt-cap cuts of one LED's chords so neighbours meet on a
	 * shared line. Cut square, two chords that meet at an angle leave a wedge
	 * uncovered on the outside of the curve and overlap on the inside, and an
	 * arc shows a faint notch at every join. Joins inside the frame cut along
	 * the bisector of the two chords; the frame's own ends cut along the arc's
	 * tangent there, half a step's turn off the chord, so the next frame's
	 * first chord, cut the same way, meets this one.
	 */
	private writeJoinCuts(from: number, to: number, firstTurn: number, lastTurn: number): void {
		const data = this.instanceData;
		for (let i = from; i < to; i++) {
			const o = i * INSTANCE_STRIDE_FLOATS;
			this.chordDirection(i, CUT_DIR);
			const dx = CUT_DIR[0]!;
			const dy = CUT_DIR[1]!;

			if (i > from) {
				this.chordDirection(i - 1, CUT_NEIGHBOUR);
				setCut(CUT_START, CUT_NEIGHBOUR[0]! + dx, CUT_NEIGHBOUR[1]! + dy, dx, dy);
			} else {
				const half = -firstTurn * 0.5;
				const c = Math.cos(half);
				const s = Math.sin(half);
				setCut(CUT_START, dx * c - dy * s, dx * s + dy * c, dx, dy);
			}

			if (i < to - 1) {
				this.chordDirection(i + 1, CUT_NEIGHBOUR);
				setCut(CUT_END, dx + CUT_NEIGHBOUR[0]!, dy + CUT_NEIGHBOUR[1]!, dx, dy);
			} else {
				const half = lastTurn * 0.5;
				const c = Math.cos(half);
				const s = Math.sin(half);
				setCut(CUT_END, dx * c - dy * s, dx * s + dy * c, dx, dy);
			}

			data[o + 11] = CUT_START[0]!;
			data[o + 12] = CUT_START[1]!;
			data[o + 13] = CUT_END[0]!;
			data[o + 14] = CUT_END[1]!;
		}
	}

	/** Unit direction of segment `i`'s chord, or +x for a zero-length one. */
	private chordDirection(i: number, out: Float32Array): void {
		const o = i * INSTANCE_STRIDE_FLOATS;
		const dx = this.instanceData[o + 2]! - this.instanceData[o]!;
		const dy = this.instanceData[o + 3]! - this.instanceData[o + 1]!;
		const len = Math.hypot(dx, dy);
		if (len > 1e-6) {
			out[0] = dx / len;
			out[1] = dy / len;
		} else {
			out[0] = 1;
			out[1] = 0;
		}
	}

	/**
	 * Makes `width` x `height` the input frame, carrying the stored positions
	 * onto its square. Returns false when there were none to carry, so the next
	 * streak starts fresh.
	 */
	private adoptFrame(width: number, height: number): boolean {
		if (width === this.inputFrame.width && height === this.inputFrame.height) return true;
		const carried = this.carryPositions(this.inputFrame, { width, height });
		this.inputFrame.width = width;
		this.inputFrame.height = height;
		return carried;
	}

	/**
	 * Moves every stored position from one input frame onto another. LEDs are
	 * drawn in the frame's centred square, so a resize re-centres and rescales
	 * them all at once; carried onto the new square, an LED that held still
	 * deposits nothing and one that moved keeps its streak. A box animating its
	 * size (the opening tunnel settling into the animation's box) resizes every
	 * frame, and discarding the positions there drew one dot per frame. The
	 * retained light is carried the same way; see carryHistory.
	 *
	 * Returns false when there is no previous frame to carry from.
	 */
	private carryPositions(
		from: { width: number; height: number },
		to: { width: number; height: number },
	): boolean {
		if (from.width <= 0 || from.height <= 0) return false;
		const before = measureFrame(from.width, from.height);
		const after = measureFrame(to.width, to.height);
		const beforeOffset = frameOffset(before);
		const afterOffset = frameOffset(after);
		const scale = after.size / before.size;
		for (const position of this.prevPositions.values()) {
			position.x = afterOffset.x + (position.x - beforeOffset.x) * scale;
			position.y = afterOffset.y + (position.y - beforeOffset.y) * scale;
		}
		return true;
	}

	private ensureSegmentCapacity(needed: number): void {
		if (needed <= this.segmentCapacity) return;

		let capacity = this.segmentCapacity;
		while (capacity < needed && capacity < MAX_SEGMENT_CAPACITY) capacity *= 2;
		capacity = Math.min(capacity, MAX_SEGMENT_CAPACITY);

		const grown = new Float32Array(capacity * INSTANCE_STRIDE_FLOATS);
		grown.set(this.instanceData);
		this.instanceData = grown;
		this.segmentCapacity = capacity;

		const gl = this.gl;
		if (gl && this.instanceBuffer) {
			// The VAO holds the buffer object, not its storage, so reallocating
			// here leaves every attribute pointer valid.
			gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);
		}
	}

	dispose(): void {
		this.cleanup();
	}

	isInitialized(): boolean {
		return this.initialized;
	}

	getCanvas(): HTMLCanvasElement | null {
		return this.canvas;
	}

	readPixelStats(): { maxR: number; maxG: number; maxB: number; maxA: number; nonZero: number; total: number } | null {
		if (!this.gl || !this.canvas) return null;
		const gl = this.gl;
		const w = gl.canvas.width;
		const h = gl.canvas.height;
		const pixels = new Uint8Array(w * h * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		let maxR = 0, maxG = 0, maxB = 0, maxA = 0, nonZero = 0;
		for (let i = 0; i < pixels.length; i += 4) {
			if (pixels[i]! > 0 || pixels[i + 1]! > 0 || pixels[i + 2]! > 0 || pixels[i + 3]! > 0) nonZero++;
			if (pixels[i]! > maxR) maxR = pixels[i]!;
			if (pixels[i + 1]! > maxG) maxG = pixels[i + 1]!;
			if (pixels[i + 2]! > maxB) maxB = pixels[i + 2]!;
			if (pixels[i + 3]! > maxA) maxA = pixels[i + 3]!;
		}
		return { maxR, maxG, maxB, maxA, nonZero, total: w * h };
	}

	readTrailFBOStats(): { maxR: number; maxG: number; maxB: number; maxA: number } | null {
		if (!this.gl || !this.accumFBOs) return null;
		const gl = this.gl;
		const w = this.displayWidth;
		const h = this.displayHeight;
		const pixels = new Float32Array(w * h * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.accumFBOs.read.fbo);
		gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, pixels);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		let maxR = 0, maxG = 0, maxB = 0, maxA = 0;
		for (let i = 0; i < pixels.length; i += 4) {
			if (pixels[i]! > maxR) maxR = pixels[i]!;
			if (pixels[i + 1]! > maxG) maxG = pixels[i + 1]!;
			if (pixels[i + 2]! > maxB) maxB = pixels[i + 2]!;
			if (pixels[i + 3]! > maxA) maxA = pixels[i + 3]!;
		}
		return { maxR, maxG, maxB, maxA };
	}

	readBloomFBOStats(): { maxR: number; maxG: number; maxB: number; maxA: number } | null {
		if (!this.gl || !this.bloomMips.length) return null;
		const gl = this.gl;
		const sz = this.bloomMipSizes[this.bloomPrefilter]!;
		const pixels = new Float32Array(sz.w * sz.h * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomMips[this.bloomPrefilter]!.fbo);
		gl.readPixels(0, 0, sz.w, sz.h, gl.RGBA, gl.FLOAT, pixels);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		let maxR = 0, maxG = 0, maxB = 0, maxA = 0;
		for (let i = 0; i < pixels.length; i += 4) {
			if (pixels[i]! > maxR) maxR = pixels[i]!;
			if (pixels[i + 1]! > maxG) maxG = pixels[i + 1]!;
			if (pixels[i + 2]! > maxB) maxB = pixels[i + 2]!;
			if (pixels[i + 3]! > maxA) maxA = pixels[i + 3]!;
		}
		return { maxR, maxG, maxB, maxA };
	}

	setCanvasZIndex(z: number): void {
		if (this.canvas) this.canvas.style.zIndex = String(z);
	}

	// Geometry creation

	private createGeometry(): void {
		const gl = this.gl!;

		// Quad vertices: two triangles forming a [-1,1] quad
		const quadVertices = new Float32Array([
			-1, -1, 1, -1, -1, 1,
			-1, 1, 1, -1, 1, 1,
		]);

		this.quadBuffer = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, quadVertices, gl.STATIC_DRAW);

		this.instanceBuffer = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);

		// Fullscreen quad VAO (used by accumulate, bloom, display passes)
		this.quadVAO = gl.createVertexArray()!;
		gl.bindVertexArray(this.quadVAO);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		// Streak VAO with instanced attributes
		this.streakVAO = gl.createVertexArray()!;
		gl.bindVertexArray(this.streakVAO);

		// Attribute 0: quad vertices (per-vertex)
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

		// Instance attributes (per-instance, divisor 1).
		// Layout (15 floats, stride 60 bytes):
		//   1: a_segA     vec2   offset  0
		//   2: a_segB     vec2   offset  8
		//   3: a_color    vec3   offset 16
		//   4: a_density  float  offset 28
		//   5: a_sigma    float  offset 32
		//   6: a_capStart float  offset 36
		//   7: a_capEnd   float  offset 40
		//   8: a_cutStart vec2   offset 44
		//   9: a_cutEnd   vec2   offset 52
		gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
		const stride = INSTANCE_STRIDE_FLOATS * 4;

		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 0);
		gl.vertexAttribDivisor(1, 1);

		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 8);
		gl.vertexAttribDivisor(2, 1);

		gl.enableVertexAttribArray(3);
		gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 16);
		gl.vertexAttribDivisor(3, 1);

		gl.enableVertexAttribArray(4);
		gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 28);
		gl.vertexAttribDivisor(4, 1);

		gl.enableVertexAttribArray(5);
		gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 32);
		gl.vertexAttribDivisor(5, 1);

		gl.enableVertexAttribArray(6);
		gl.vertexAttribPointer(6, 1, gl.FLOAT, false, stride, 36);
		gl.vertexAttribDivisor(6, 1);

		gl.enableVertexAttribArray(7);
		gl.vertexAttribPointer(7, 1, gl.FLOAT, false, stride, 40);
		gl.vertexAttribDivisor(7, 1);

		gl.enableVertexAttribArray(8);
		gl.vertexAttribPointer(8, 2, gl.FLOAT, false, stride, 44);
		gl.vertexAttribDivisor(8, 1);

		gl.enableVertexAttribArray(9);
		gl.vertexAttribPointer(9, 2, gl.FLOAT, false, stride, 52);
		gl.vertexAttribDivisor(9, 1);

		gl.bindVertexArray(null);
	}

	// Framebuffer management

	private createFramebuffers(): void {
		const w = this.displayWidth;
		const h = this.displayHeight;

		this.depositFBO = this.createFBO(w, h);
		this.accumFBOs = {
			read: this.createFBO(w, h),
			write: this.createFBO(w, h),
		};
		this.boxFBOs = { a: this.createFBO(w, h), b: this.createFBO(w, h) };
		this.boxSeeded = false;

		this.buildBloomChain();
	}

	/** Canvas pixels per look pixel: the caller's look scale times the pixel ratio, or 1 with none. */
	private lookScaleFactor(): number {
		const css = this.lookScaleCss;
		if (css === undefined || !Number.isFinite(css) || css <= 0) return 1;
		return css * this.dpr;
	}

	private buildBloomChain(): void {
		const k = this.lookScaleFactor();
		const chain = bloomChainSizes(this.displayWidth, this.displayHeight, k);
		this.bloomMips = [];
		this.bloomMipSizes = [];
		for (const level of chain.levels) {
			this.bloomMips.push(this.createFBO(level.w, level.h));
			this.bloomMipSizes.push(level);
		}
		this.bloomPrefilter = chain.prefilterCount;
		this.bloomK = k;
	}

	/** Only the glare chain changes with the look scale; the retained light stays. */
	private rebuildBloomChain(): void {
		const gl = this.gl!;
		for (const mip of this.bloomMips) {
			gl.deleteTexture(mip.texture);
			gl.deleteFramebuffer(mip.fbo);
		}
		this.buildBloomChain();
		gl.clearColor(0, 0, 0, 0);
		for (const mip of this.bloomMips) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, mip.fbo);
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	private createFBO(w: number, h: number): FBOAttachment {
		const gl = this.gl!;

		const texture = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		// RGBA16F throughout: the chain is linear HDR, and an 8-bit stage
		// anywhere in it would clip the emitter cores before the tone map.
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);

		const fbo = gl.createFramebuffer()!;
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.bindTexture(gl.TEXTURE_2D, null);

		return { fbo, texture };
	}

	private clearAllFramebuffers(): void {
		const gl = this.gl!;
		gl.clearColor(0, 0, 0, 0);
		const targets = [
			this.depositFBO!,
			this.accumFBOs!.read,
			this.accumFBOs!.write,
			...(this.boxFBOs ? [this.boxFBOs.a, this.boxFBOs.b] : []),
			...this.bloomMips,
		];
		for (const target of targets) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		this.boxSeeded = false;
	}

	resetExportState(): void {
		if (!this.gl) return;
		this.clearAllFramebuffers();
		this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
		this.gl.clearColor(0, 0, 0, 0);
		this.gl.clear(this.gl.COLOR_BUFFER_BIT);
		this.prevPositions.clear();
		this.propGroups.clear();
		this.lastFrameTime = -1;
		this.repeatGuard.reset();
		this._diagFrameCount = 0;
	}

	/**
	 * Keep-warm clear. Blanks all FBOs + the visible default framebuffer and
	 * resets per-LED state so a parked LED can't flash its last frame or stale
	 * accumulated energy on re-show. preserveDrawingBuffer:true + persistent
	 * ping-pong accumulation FBOs would otherwise retain both across a
	 * display:none/'' toggle. Aliases resetExportState (which already does
	 * exactly this); the manager's parkLedWarm calls clearSimulation()
	 * generically across webgl renderers.
	 */
	clearSimulation(): void {
		this.resetExportState();
	}

	private swapFBO(fbo: DoubleFBO): void {
		const tmp = fbo.read;
		fbo.read = fbo.write;
		fbo.write = tmp;
	}

	/** `keep` names framebuffers the caller still reads and deletes itself. */
	private destroyFramebuffers(keep: ReadonlySet<FBOAttachment> = new Set()): void {
		const gl = this.gl;
		if (!gl) return;

		const destroySingle = (f: FBOAttachment | null) => {
			if (!f || keep.has(f)) return;
			gl.deleteTexture(f.texture);
			gl.deleteFramebuffer(f.fbo);
		};

		destroySingle(this.depositFBO);
		this.depositFBO = null;

		if (this.accumFBOs) {
			destroySingle(this.accumFBOs.read);
			destroySingle(this.accumFBOs.write);
			this.accumFBOs = null;
		}

		if (this.boxFBOs) {
			destroySingle(this.boxFBOs.a);
			destroySingle(this.boxFBOs.b);
			this.boxFBOs = null;
		}

		for (const mip of this.bloomMips) {
			destroySingle(mip);
		}
		this.bloomMips = [];
		this.bloomMipSizes = [];
	}

	// Shader compilation

	private compileAllPrograms(): boolean {
		// Streak program needs explicit attribute bindings before linking
		this.streakProgram = this.buildStreakProgram();

		// Fullscreen programs use FULLSCREEN_VERT with a_position at location 0
		this.accumProgram = this.buildFullscreenProgram(
			LED_ACCUMULATE_FRAG,
			["u_deposit", "u_history", "u_decay", "u_depositScale"],
		);
		this.bloomDownProgram = this.buildFullscreenProgram(
			BLOOM_DOWNSAMPLE_FRAG,
			["u_source", "u_texelSize", "u_karis"],
		);
		this.bloomUpProgram = this.buildFullscreenProgram(
			BLOOM_UPSAMPLE_FRAG,
			["u_source", "u_tentOffset"],
		);
		this.boxResolveProgram = this.buildFullscreenProgram(
			LED_BOX_RESOLVE_FRAG,
			["u_boxA", "u_boxB", "u_weightA", "u_weightB", "u_invGain"],
		);
		this.displayProgram = this.buildFullscreenProgram(
			LED_DISPLAY_FRAG,
			["u_scene", "u_bloom", "u_bloomStrength", "u_exposure"],
		);

		const all = [
			this.streakProgram,
			this.accumProgram,
			this.boxResolveProgram,
			this.bloomDownProgram,
			this.bloomUpProgram,
			this.displayProgram,
		];

		if (all.some(p => p === null)) {
			console.error("Failed to compile one or more LED shader programs");
			return false;
		}

		return true;
	}

	/**
	 * Builds the streak program with explicit attribute location bindings
	 * BEFORE linking, as required for instanced rendering.
	 */
	private buildStreakProgram(): ShaderProgram | null {
		const gl = this.gl!;

		const vertShader = this.compileShader(gl.VERTEX_SHADER, LED_STREAK_VERT);
		const fragShader = this.compileShader(gl.FRAGMENT_SHADER, LED_STREAK_FRAG);
		if (!vertShader || !fragShader) return null;

		const program = gl.createProgram()!;
		gl.attachShader(program, vertShader);
		gl.attachShader(program, fragShader);

		// Bind attribute locations BEFORE linking
		gl.bindAttribLocation(program, 0, "a_position");
		gl.bindAttribLocation(program, 1, "a_segA");
		gl.bindAttribLocation(program, 2, "a_segB");
		gl.bindAttribLocation(program, 3, "a_color");
		gl.bindAttribLocation(program, 4, "a_density");
		gl.bindAttribLocation(program, 5, "a_sigma");
		gl.bindAttribLocation(program, 6, "a_capStart");
		gl.bindAttribLocation(program, 7, "a_capEnd");
		gl.bindAttribLocation(program, 8, "a_cutStart");
		gl.bindAttribLocation(program, 9, "a_cutEnd");

		gl.linkProgram(program);

		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			console.error("LED streak shader link error:", gl.getProgramInfoLog(program));
			gl.deleteProgram(program);
			gl.deleteShader(vertShader);
			gl.deleteShader(fragShader);
			return null;
		}

		gl.detachShader(program, vertShader);
		gl.detachShader(program, fragShader);
		gl.deleteShader(vertShader);
		gl.deleteShader(fragShader);

		const uniforms = new Map<string, WebGLUniformLocation>();
		const loc = gl.getUniformLocation(program, "u_resolution");
		if (loc !== null) uniforms.set("u_resolution", loc);

		return { program, uniforms };
	}

	/**
	 * Builds a fullscreen pass program using FULLSCREEN_VERT.
	 * Binds a_position at location 0 before linking.
	 */
	private buildFullscreenProgram(
		fragSource: string,
		uniformNames: string[],
	): ShaderProgram | null {
		const gl = this.gl!;

		const vertShader = this.compileShader(gl.VERTEX_SHADER, FULLSCREEN_VERT);
		const fragShader = this.compileShader(gl.FRAGMENT_SHADER, fragSource);
		if (!vertShader || !fragShader) return null;

		const program = gl.createProgram()!;
		gl.attachShader(program, vertShader);
		gl.attachShader(program, fragShader);

		// Bind a_position at location 0 before linking
		gl.bindAttribLocation(program, 0, "a_position");

		gl.linkProgram(program);

		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			console.error("LED fullscreen shader link error:", gl.getProgramInfoLog(program));
			gl.deleteProgram(program);
			gl.deleteShader(vertShader);
			gl.deleteShader(fragShader);
			return null;
		}

		gl.detachShader(program, vertShader);
		gl.detachShader(program, fragShader);
		gl.deleteShader(vertShader);
		gl.deleteShader(fragShader);

		const uniforms = new Map<string, WebGLUniformLocation>();
		for (const name of uniformNames) {
			const loc = gl.getUniformLocation(program, name);
			if (loc !== null) {
				uniforms.set(name, loc);
			}
		}

		return { program, uniforms };
	}

	private compileShader(type: number, source: string): WebGLShader | null {
		const gl = this.gl!;
		const shader = gl.createShader(type);
		if (!shader) return null;

		gl.shaderSource(shader, source);
		gl.compileShader(shader);

		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			const typeName = type === gl.VERTEX_SHADER ? "vertex" : "fragment";
			console.error(`LED ${typeName} shader error:`, gl.getShaderInfoLog(shader));
			gl.deleteShader(shader);
			return null;
		}

		return shader;
	}

	// ============================================================
	// Cleanup
	// ============================================================

	private cleanup(): void {
		const gl = this.gl;

		this.destroyFramebuffers();

		if (gl) {
			// Delete shader programs
			const programs = [
				this.streakProgram,
				this.accumProgram,
				this.bloomDownProgram,
				this.bloomUpProgram,
				this.displayProgram,
			];
			for (const p of programs) {
				if (p) gl.deleteProgram(p.program);
			}

			// Delete VAOs
			if (this.streakVAO) gl.deleteVertexArray(this.streakVAO);
			if (this.quadVAO) gl.deleteVertexArray(this.quadVAO);

			// Delete buffers
			if (this.quadBuffer) gl.deleteBuffer(this.quadBuffer);
			if (this.instanceBuffer) gl.deleteBuffer(this.instanceBuffer);

			gl.getExtension("WEBGL_lose_context")?.loseContext();
		}

		this.streakProgram = null;
		this.accumProgram = null;
		this.bloomDownProgram = null;
		this.bloomUpProgram = null;
		this.displayProgram = null;

		this.quadVAO = null;
		this.streakVAO = null;
		this.quadBuffer = null;
		this.instanceBuffer = null;

		if (this.canvas) {
			if (typeof (this.canvas as any).remove === "function") {
				this.canvas.remove();
			}
			this.canvas = null;
		}

		this.gl = null;
		this.initialized = false;
	}
}

// ── EffectPlugin descriptor ──────────────────────────────────────────────────
import type { EffectPlugin } from "../effects/effect-plugin";
import type { LedIntent } from "#lib/shared/effects/domain/effects-config.js";
import { DEFAULT_EFFECTS_CONFIG } from "#lib/shared/effects/domain/defaults.js";

export const ledEffectPlugin: EffectPlugin<LedIntent> = {
  id: "led",
  kind: "led",
  createRenderer: () => new WebGLLedRenderer(),
  defaultConfig: DEFAULT_EFFECTS_CONFIG.led,
  // RenderLoopConfig slot name for the LED renderer instance
  configKey: "ledRenderer",
};
