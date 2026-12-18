import { normalizeGooLiquidControls } from "../domain/effects-config";
import type { GooParams } from "../translators/canvas2d-types";
import type { EmitterTip } from "./emitter-tip";
import { emitterId, tipWearsEffect } from "./emitter-tip";
import { resolveGooLook2D, type GooLook2D } from "./goo-look-2d";
import {
  GOO_PIECE_FLOATS,
  GooLiquidGL,
  GooPieces,
  hexToLinear,
  type GooLiquidShade,
} from "./goo-liquid-gl";
import {
  GOO_NODES,
  GooStrandSim,
  nodeRadius,
  segmentRadius,
  sphereRadius,
  type GooDrop,
  type GooMaterial,
  type GooStrand,
  type GooTipInput,
} from "./goo-strand-sim";
import {
  BULB_BLEND,
  DROP_MIN_SHOWN,
  DROP_THICKNESS,
  ROOT_THICKNESS,
  STRAND_THICKNESS,
  dropShown,
  neckRadius,
  taperTornEnd,
} from "./goo-strand-shape";

/**
 * Goo for the Canvas2D backend: the 3D goo, seen flat.
 *
 * Each tracked tip grows a rope of liquid with the 3D goo's physics (see
 * `GooStrandSim`): it hangs, stretches, swings and curls as the prop moves,
 * beads and necks, and lets go of drops that ring as they fall away.
 *
 * Drawing is the 3D goo's wet material on a WebGL2 canvas (see
 * `GooLiquidGL`): every rope, drop and bead is a lit, rounded body of liquid
 * reflecting the same night studio. The shapes are the sim's, adjusted for the
 * eye (see `goo-strand-shape`). Where WebGL2 is missing the same shapes are
 * filled flat, each prop in its own color.
 *
 * Each prop has its own sim, so its liquid keeps its own color even after the
 * prop has stopped making more. Classic wears the prop's color; every other
 * look wears the palette's core.
 */

/** Canvas pixels per meter of liquid at the reference canvas. */
const PX_PER_METER = 145;
/** Size of the liquid at the default base radius, m. */
const BASE_RADIUS = 0.04;
/** Centerline samples per rope segment. */
const SUB = 3;
const RINGS = (GOO_NODES - 1) * SUB + 1;
/** Thinnest a thread is drawn, device px; finer ones would flicker. */
const HAIRLINE = 0.6;
/** Depth every piece is drawn at; the union of pieces sorts within it. */
const DEPTH_AIR = 0.75;
/** Draw at twice the resolution up to this many pixels, so edges stay crisp. */
const SUPERSAMPLE_MAX_PIXELS = 1_000_000;
/** Body glow of a look with no glow of its own, as a share of its halo. */
const BODY_GLOW_OF_HALO = 0.22;
/** Halo levels, each half the size of the one before. */
const HALO_LEVELS = 5;

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };
type Rgb = [number, number, number];
type Layer = { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Ctx2D };

/** One prop's liquid: its own sim, so it keeps its color after letting go. */
interface PropGoo {
  sim: GooStrandSim;
  tips: GooTipInput[];
  /** The color the liquid was last made in, and its linear form. */
  hex: string;
  color: Rgb;
}

export class Goo2DRenderer {
  private props = new Map<number, PropGoo>();
  private painter: GooLiquidGL | null | undefined;
  private air = new GooPieces();
  /** Where each prop's pieces end in `air`, and the color it is drawn in. */
  private runEnd: number[] = [];
  private runHex: string[] = [];
  private runColor: Rgb = [0, 0, 0];
  private layers: Layer[] = [];
  private ringX = new Float32Array(RINGS);
  private ringY = new Float32Array(RINGS);
  private ringR = new Float32Array(RINGS);
  private shadeKey = "";
  private shade: GooLiquidShade | null = null;

  get strandCount(): number {
    let n = 0;
    for (const prop of this.props.values()) n += prop.sim.strands.length;
    return n;
  }

  get dropCount(): number {
    let n = 0;
    for (const prop of this.props.values()) n += prop.sim.drops.length;
    return n;
  }

  /** Props that still have liquid, making more or letting go. For tests. */
  get propCount(): number {
    return this.props.size;
  }

  /** The pieces of the last frame, in device pixels. For tests. */
  get drawn(): GooPieces {
    return this.air;
  }

  render(
    ctx: CanvasRenderingContext2D,
    params: GooParams,
    emitters: EmitterTip[],
    dt: number,
    scale: number = 1
  ): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const m: Matrix =
      typeof ctx.getTransform === "function"
        ? ctx.getTransform()
        : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const bounds = {
      width: W / (Math.hypot(m.a, m.b) || 1),
      height: H / (Math.hypot(m.c, m.d) || 1),
    };

    for (const prop of this.props.values()) prop.tips.length = 0;
    for (const e of emitters) {
      if (!tipWearsEffect(e, params.trackingMode)) continue;
      let prop = this.props.get(e.propIndex);
      if (!prop) {
        prop = { sim: new GooStrandSim(), tips: [], hex: "", color: [0, 0, 0] };
        this.props.set(e.propIndex, prop);
      }
      prop.tips.push({ id: emitterId(e.propIndex, e.tipIndex), x: e.x, y: e.y });
      // Classic is the prop's own color; the rest wear the palette's core.
      const hex = params.palette === "classic" ? e.color : params.resolvedPalette.core;
      if (hex !== prop.hex) {
        prop.hex = hex;
        prop.color = hexToLinear(hex);
      }
    }
    const look = resolveGooLook2D(params.palette);
    const liquid = normalizeGooLiquidControls(params);
    const k = PX_PER_METER * scale;
    const material: GooMaterial = {
      viscosity: liquid.viscosity,
      tension: liquid.surfaceTension,
      intensity: clamp01(params.intensity),
      ambient: clamp01(params.ambientEmission),
      motion: clamp01(params.motionEmission),
      ambientSpawnRate: params.ambientSpawnRate,
      motionSpawnRate: params.motionSpawnRate,
      referenceSpeed: params.motionReferenceSpeed,
      baseRadius: BASE_RADIUS * (params.baseRadius > 0 ? params.baseRadius / 4 : 1),
      gravity: liquid.gravity,
      spew: params.spewStyle ?? "flow",
      pxPerMeter: k,
      look,
    };
    for (const [index, prop] of this.props) {
      prop.sim.step(prop.tips, dt, material, bounds);
      // A prop that has stopped is stepped until its last drop is gone.
      if (!prop.tips.length && !prop.sim.strands.length && !prop.sim.drops.length) {
        this.props.delete(index);
      }
    }

    const rs = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const ss = W * H <= SUPERSAMPLE_MAX_PIXELS ? 2 : 1;
    const M: Matrix = { a: m.a * ss, b: m.b * ss, c: m.c * ss, d: m.d * ss, e: m.e * ss, f: m.f * ss };
    this.buildAir(material, M, k, rs * ss);
    if (!this.air.count) return;

    const shade = this.resolveShade(params, look);
    if (this.painter === undefined || this.painter?.lost) {
      this.painter = GooLiquidGL.create();
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = params.blendMode ?? "source-over";
    ctx.globalAlpha = 1;
    const glow = look.halo > 0 ? this.glowLayers(W, H, ss === 1 ? 1 : 0) : null;
    let image: HTMLCanvasElement | OffscreenCanvas | null = null;
    if (this.painter) {
      this.painter.draw(W * ss, H * ss, this.air, shade);
      image = this.painter.canvas;
    } else {
      image = this.fillFlat(W * ss, H * ss, this.air, shade.alpha);
    }
    if (image) {
      if (glow) {
        // Each level is the one before, halved, so the halo is smooth.
        let from = image as CanvasImageSource;
        for (const level of glow) {
          level.ctx.drawImage(from, 0, 0, level.canvas.width, level.canvas.height);
          from = level.canvas as CanvasImageSource;
        }
        this.addGlow(ctx, look, W, H, glow);
      }
      ctx.globalCompositeOperation = params.blendMode ?? "source-over";
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image as CanvasImageSource, 0, 0, W, H);
    }
    ctx.restore();
  }

  /** The ropes and the drops in flight, in device pixels. */
  private buildAir(material: GooMaterial, m: Matrix, k: number, rs: number): void {
    this.air.clear();
    this.runEnd.length = 0;
    this.runHex.length = 0;
    for (const prop of this.props.values()) {
      this.runColor = prop.color;
      for (const strand of prop.sim.strands) this.ropePieces(strand, m, k, rs);
      for (const drop of prop.sim.drops) this.dropPiece(drop, material, m, k, rs);
      this.runEnd.push(this.air.count);
      this.runHex.push(prop.hex);
    }
  }

  /**
   * The 3D goo's rope surface: a rounded root, the centerline as a
   * Catmull-Rom curve whose radius follows each segment's volume, and the
   * bulb blended in as a sphere. The radius is drawn thicker than the sim's,
   * thinned toward a thread near the snap size, and pointed at a torn end.
   */
  private ropePieces(strand: GooStrand, m: Matrix, k: number, rs: number): void {
    const n = strand.count;
    if (n < 1) return;
    const { ringX: X, ringY: Y, ringR: R } = this;
    const bulb = sphereRadius(strand.bulb);
    const glob = strand.attached ? strand.nozzle * 0.75 * ROOT_THICKNESS : 0;
    const pinch = strand.pinch;
    const px = strand.x;
    const py = strand.y;
    const point = (p: Float32Array, node: number) => {
      if (node < 0) return 2 * p[0]! - p[1]!;
      if (node >= n) return 2 * p[n - 1]! - p[n - 2]!;
      return p[node]!;
    };
    const blend = (radius: number, x: number, y: number) => {
      const toBulb = Math.hypot(x - px[n - 1]!, y - py[n - 1]!);
      radius = smoothMax(radius, Math.sqrt(Math.max(0, bulb * bulb - toBulb * toBulb)), bulb * BULB_BLEND);
      if (glob > 0) {
        const toRoot = Math.hypot(x - px[0]!, y - py[0]!);
        radius = smoothMax(radius, Math.sqrt(Math.max(0, glob * glob - toRoot * toRoot)), glob * 0.35);
      }
      return radius;
    };
    let rings = 0;
    if (n === 1) {
      X[0] = px[0]!;
      Y[0] = py[0]!;
      R[0] = Math.max(bulb, glob);
      rings = 1;
    } else {
      for (let segment = 0; segment < n - 1; segment++) {
        const thread = segmentRadius(strand, segment);
        const start = nodeRadius(strand, segment);
        const end = segment + 1 === n - 1 ? thread : nodeRadius(strand, segment + 1);
        for (let sample = 0; sample < SUB; sample++) {
          const t = sample / SUB;
          const x = catmull(point(px, segment - 1), point(px, segment), point(px, segment + 1), point(px, segment + 2), t);
          const y = catmull(point(py, segment - 1), point(py, segment), point(py, segment + 1), point(py, segment + 2), t);
          const radius = (1 - t) * (1 - t) * start + 2 * t * (1 - t) * thread + t * t * end;
          X[rings] = x;
          Y[rings] = y;
          R[rings] = blend(neckRadius(radius, pinch), x, y);
          rings++;
        }
      }
      X[rings] = px[n - 1]!;
      Y[rings] = py[n - 1]!;
      R[rings] = Math.max(bulb, segmentRadius(strand, n - 2));
      rings++;
    }
    if (!strand.attached) taperTornEnd(X, Y, R, rings, strand.nozzle, strand.age);
    // A rope this fat already reads as thick; doubling it would make a club of it.
    for (let i = 0; i < rings; i++) R[i] = Math.min(R[i]!, 0.017 + (R[i]! - 0.017) * 0.25);
    const scale = k * rs * STRAND_THICKNESS;
    let ax = m.a * X[0]! * k + m.c * Y[0]! * k + m.e;
    let ay = m.b * X[0]! * k + m.d * Y[0]! * k + m.f;
    let ar = Math.max(HAIRLINE, R[0]! * scale);
    if (rings === 1) {
      this.air.push(ax, ay, ar, ax, ay, ar, 1, 1, DEPTH_AIR, this.runColor);
      return;
    }
    for (let ring = 1; ring < rings; ring++) {
      const bx = m.a * X[ring]! * k + m.c * Y[ring]! * k + m.e;
      const by = m.b * X[ring]! * k + m.d * Y[ring]! * k + m.f;
      const br = Math.max(HAIRLINE, R[ring]! * scale);
      this.air.push(ax, ay, ar, bx, by, br, 1, 1, DEPTH_AIR, this.runColor);
      ax = bx;
      ay = by;
      ar = br;
    }
  }

  /**
   * A falling drop rings between long and flat as surface tension pulls it
   * round, and leans out along its flight.
   */
  private dropPiece(
    drop: GooDrop,
    material: GooMaterial,
    m: Matrix,
    k: number,
    rs: number
  ): void {
    const shown = dropShown(drop.age);
    if (shown <= DROP_MIN_SHOWN) return;
    const size = drop.r;
    const tension = clamp01(material.tension);
    const omega =
      2 * Math.PI * (7 + 9 * tension) * Math.sqrt(0.02 / Math.max(drop.r, 0.003));
    const ring =
      drop.wobble *
      Math.exp(-drop.age * (5 + 12 * clamp01(material.viscosity))) *
      Math.cos(drop.age * omega);
    const speed = Math.hypot(drop.vx, drop.vy);
    const stretch = Math.max(0.6, 1 + ring + Math.min(0.22, speed * 0.035));
    let ux = speed > 0.05 ? drop.vx / speed : drop.ax;
    let uy = speed > 0.05 ? drop.vy / speed : drop.ay;
    let radius = size / Math.sqrt(stretch);
    let half = size * stretch - radius;
    if (stretch < 1) {
      // Flattened across its flight instead.
      [ux, uy] = [-uy, ux];
      radius = size * stretch;
      half = size / Math.sqrt(stretch) - radius;
    }
    const x = drop.x * k;
    const y = drop.y * k;
    const hx = ux * half * k * DROP_THICKNESS;
    const hy = uy * half * k * DROP_THICKNESS;
    const r = Math.max(HAIRLINE, radius * k * rs * DROP_THICKNESS);
    this.air.push(
      m.a * (x - hx) + m.c * (y - hy) + m.e,
      m.b * (x - hx) + m.d * (y - hy) + m.f,
      r,
      m.a * (x + hx) + m.c * (y + hy) + m.e,
      m.b * (x + hx) + m.d * (y + hy) + m.f,
      r,
      1,
      shown,
      DEPTH_AIR,
      this.runColor
    );
  }

  private resolveShade(params: GooParams, look: GooLook2D): GooLiquidShade {
    const key = `${params.clarity}|${look.metal}|${look.glow}|${look.halo}`;
    if (this.shade && key === this.shadeKey) return this.shade;
    const metal = look.metal * 0.9;
    this.shadeKey = key;
    this.shade = {
      // Liquid metal is opaque however clear the setting is.
      alpha: Math.max(metal, 0.97 - 0.1 * clamp01(params.clarity)),
      metal,
      // The body's own glow; looks with a halo but no glow still lift a little.
      glow: look.glow > 0 ? look.glow : look.halo * BODY_GLOW_OF_HALO,
    };
    return this.shade;
  }

  /**
   * Without WebGL2: the same shapes, filled flat, each prop in its own color
   * and each fading drop at its own opacity.
   */
  private fillFlat(
    W: number,
    H: number,
    pieces: GooPieces,
    alpha: number
  ): HTMLCanvasElement | OffscreenCanvas | null {
    const layer = this.layer(0, W, H);
    if (!layer) return null;
    const g = layer.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    const d = pieces.data;
    let first = 0;
    for (let run = 0; run < this.runEnd.length; run++) {
      const end = this.runEnd[run]!;
      g.fillStyle = this.runHex[run]!;
      // One path per stretch of equal opacity; overlapping pieces merge in it.
      let open = false;
      let current = -1;
      for (let i = first; i < end; i++) {
        const o = i * GOO_PIECE_FLOATS;
        const a = d[o + 7]! * alpha;
        if (a !== current) {
          if (open) g.fill();
          g.globalAlpha = a;
          g.beginPath();
          current = a;
          open = true;
        }
        traceRoundCone(g, d[o]!, d[o + 1]!, d[o + 4]!, d[o + 2]!, d[o + 3]!, d[o + 5]!);
      }
      if (open) g.fill();
      first = end;
    }
    return layer.canvas;
  }

  /**
   * The halo's levels, each half the size of the one before, cleared for this
   * frame. `first` skips the full-size level when the picture is already that
   * size. Null when a level cannot be made.
   */
  private glowLayers(W: number, H: number, first: number): Layer[] | null {
    const levels: Layer[] = [];
    for (let i = first; i < HALO_LEVELS; i++) {
      const level = this.layer(1 + i, Math.max(1, Math.ceil(W / 2 ** i)), Math.max(1, Math.ceil(H / 2 ** i)));
      if (!level) return null;
      level.ctx.setTransform(1, 0, 0, 1, 0, 0);
      level.ctx.globalCompositeOperation = "source-over";
      level.ctx.globalAlpha = 1;
      level.ctx.imageSmoothingEnabled = true;
      level.ctx.clearRect(0, 0, level.canvas.width, level.canvas.height);
      levels.push(level);
    }
    return levels;
  }

  /** A soft halo: the liquid shrunk, smeared by scaling, and added back. */
  private addGlow(
    ctx: CanvasRenderingContext2D,
    look: GooLook2D,
    W: number,
    H: number,
    levels: Layer[]
  ): void {
    const n = levels.length;
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, 0.45 * look.halo);
    ctx.drawImage(levels[n - 3]!.canvas as CanvasImageSource, 0, 0, W, H);
    ctx.globalAlpha = Math.min(1, 0.35 * look.halo);
    ctx.drawImage(levels[n - 2]!.canvas as CanvasImageSource, 0, 0, W, H);
    ctx.globalAlpha = Math.min(1, 0.6 * look.halo);
    ctx.drawImage(levels[n - 1]!.canvas as CanvasImageSource, 0, 0, W, H);
  }

  private layer(slot: number, w: number, h: number): Layer | null {
    const held = this.layers[slot];
    if (held && held.canvas.width === w && held.canvas.height === h) return held;
    const canvas = createOffscreen(w, h);
    const ctx = canvas?.getContext("2d") as Ctx2D | null | undefined;
    if (!canvas || !ctx) return null;
    this.layers[slot] = { canvas, ctx };
    return this.layers[slot]!;
  }

  dispose(): void {
    this.props.clear();
    this.air.clear();
    this.runEnd.length = 0;
    this.runHex.length = 0;
    this.layers = [];
  }
}

/** Two circles joined by their outer tangents. */
function traceRoundCone(
  ctx: Ctx2D,
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number
): void {
  const length = Math.hypot(bx - ax, by - ay);
  if (length <= Math.abs(ar - br)) {
    const [x, y, r] = ar >= br ? [ax, ay, ar] : [bx, by, br];
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
    return;
  }
  const heading = Math.atan2(by - ay, bx - ax);
  const spread = Math.acos((ar - br) / length);
  ctx.moveTo(ax + ar * Math.cos(heading + spread), ay + ar * Math.sin(heading + spread));
  ctx.arc(ax, ay, ar, heading + spread, heading - spread + Math.PI * 2);
  ctx.arc(bx, by, br, heading - spread, heading + spread);
  ctx.closePath();
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
  );
}

function smoothMax(a: number, b: number, width: number): number {
  if (width <= 0) return Math.max(a, b);
  const overlap = Math.max(0, width - Math.abs(a - b)) / width;
  return Math.max(a, b) + overlap * overlap * width * 0.25;
}


function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function createOffscreen(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  try {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  } catch {
    /* fall through */
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}
