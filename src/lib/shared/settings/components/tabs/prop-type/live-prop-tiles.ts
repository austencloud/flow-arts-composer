/**
 * Live prop tiles: every tile in the prop picker plays the sequence that is
 * playing, with that tile's prop, in time with the main animation.
 *
 * Austen's 2026-12-12 ask ("you should just be able to see a grid of
 * animations occurring so you can see them all in action and pick the one
 * that you like"), built on his yes to card del (live picker). The motion
 * comes from live-prop-motion.ts; PropSelectionSheet starts and stops it.
 *
 * The motion is the same for every tile, so it is read once per frame from
 * the host (the two hands' poses the main animation already holds) and only
 * the sprite changes per tile. One canvas lies over the whole grid and draws
 * each tile's pair into that tile's picture box; there is no canvas per tile,
 * which keeps iOS clear of its total canvas memory cap. Drawing stops while
 * the page is hidden and when the layer is stopped (the sheet closing).
 */
import type { PropState } from "#lib/shared/foundation/domain/types/prop-state.js";
import {
  generateLeftPropSvg,
  generateRightPropSvg,
  getBaseMotionColors,
} from "#lib/shared/animation-engine/services/svg-generator.js";
import { basePropTypeOfRenderKey } from "#lib/shared/pictograph/prop/domain/prop-look.js";

/** The two hands' poses this frame, as the main animation holds them. */
export interface LiveMotion {
  left: PropState;
  right: PropState;
}

export interface LivePropTilesOptions {
  /** Read once per frame; null leaves the still pictures in place. */
  motion: () => LiveMotion | null;
  /** Where to look for the picker's tiles (the sheet may be portaled). */
  scope?: ParentNode;
  /** Draw at most this many device pixels per CSS pixel. */
  maxPixelRatio?: number;
  /** How much of the tile's picture box the motion may fill. */
  fill?: number;
  /**
   * Poses sampled across the whole sequence. Each tile is framed to its own
   * prop's motion over all of them, worked out once per sequence and prop
   * and held while it plays (a per-frame frame would pump). Without samples
   * a tile frames the whole grid.
   */
  samples?: () => readonly LiveMotion[] | null;
  /**
   * Which hand a pick changes and the props the hands hold now. With Left or
   * Right picked, a tile shows its prop in that hand and the other hand keeps
   * its prop. Null, or "both", gives both hands the tile's prop.
   */
  hands?: () => LiveHands | null;
  /** The person's Buugeng-family flips, as the animation canvas reads them. */
  flips?: () => { left: boolean; right: boolean };
}

export interface LiveHands {
  hand: "both" | "left" | "right";
  left: string;
  right: string;
}

/** Props that honour the person's flip setting (frame-parameter-builder.ts). */
const FLIPPABLE = new Set(["buugeng", "bigbuugeng", "trigeng"]);

/** Whether a prop, or a look of one (a render key), follows the flips. */
function flippable(prop: string): boolean {
  return FLIPPABLE.has(basePropTypeOfRenderKey(prop));
}

/**
 * A tile is any element naming what it plays: `data-prop-tile` (the grid's
 * props) or `data-live-prop` (a family tile, or a details choice naming a
 * render key such as a Buugeng style or a fan look). Its picture box is the
 * grid's `.prop-image-container`, or the element marked `data-live-art`
 * (itself, or inside it). Tiles sharing a `data-live-frame` group share one
 * scale, so Standard and Big keep their true sizes side by side.
 */
const TILE_SELECTOR = "[data-prop-tile], [data-live-prop]";
const ART_SELECTOR = ".prop-image-container, [data-live-art]";

function artOf(tile: HTMLElement): HTMLElement | null {
  if (tile.hasAttribute("data-live-art")) return tile;
  return tile.querySelector<HTMLElement>(ART_SELECTOR);
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of a box its scrolling ancestors (up to the host) still show. */
function visibleRect(el: HTMLElement, host: HTMLElement): Rect {
  const r = el.getBoundingClientRect();
  const out: Rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  for (let node = el.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      const c = node.getBoundingClientRect();
      out.left = Math.max(out.left, c.left);
      out.top = Math.max(out.top, c.top);
      out.right = Math.min(out.right, c.right);
      out.bottom = Math.min(out.bottom, c.bottom);
    }
    if (node === host) break;
  }
  return out;
}

/** One box holding both. */
function unionBox(a: MotionBox, b: MotionBox): MotionBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/** The props a tile shows in each hand. */
export function tileHands(
  tileProp: string,
  hands: LiveHands | null
): { left: string; right: string } {
  const prop = tileProp.toLowerCase();
  return {
    left: hands?.hand === "right" ? hands.left.toLowerCase() : prop,
    right: hands?.hand === "left" ? hands.right.toLowerCase() : prop,
  };
}

/** A prop's motion box in grid units, centred on the grid's middle. */
export interface MotionBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface LivePropTilesStats {
  frames: number;
  tiles: number;
  /** Mean milliseconds spent drawing one frame of the whole grid. */
  meanDrawMs: number;
  /** Slowest frame drawn, in milliseconds. */
  maxDrawMs: number;
}

interface Sprite {
  image: HTMLImageElement;
  width: number;
  height: number;
  /** Farthest inked point from the sprite's centre (its hand), in sprite units. */
  reach: number;
}

/**
 * How far the drawn prop reaches from its hand. Several prop pictures carry
 * empty margin (the chicken, the poi), so the picture's own box would shrink
 * them to specks; this reads the inked pixels once per prop.
 */
function inkedReach(image: HTMLImageElement, width: number, height: number): number {
  const fallback = Math.hypot(width, height) / 2;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const probe = document.createElement("canvas");
  probe.width = w;
  probe.height = h;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (!ctx) return fallback;
  ctx.drawImage(image, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let reach = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3]! > 24) {
        reach = Math.max(reach, Math.hypot(x - w / 2, y - h / 2));
      }
    }
  }
  return reach > 0 ? reach + 2 : fallback;
}

/** Same units the animation canvas uses (canvas-2d-scene-drawing.ts). */
const HAND_PATH_RADIUS = 150;
const HIDE_STYLE_ID = "live-prop-tiles-style";
function loadImage(svg: string, width: number, height: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(width, height);
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("prop sprite failed to load"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

async function loadSprite(propType: string, side: "left" | "right"): Promise<Sprite> {
  const art =
    side === "left"
      ? await generateLeftPropSvg(propType)
      : await generateRightPropSvg(propType);
  const image = await loadImage(art.svg, art.width, art.height);
  return {
    image,
    width: art.width,
    height: art.height,
    reach: inkedReach(image, art.width, art.height),
  };
}

function ensureHideStyle(): void {
  if (document.getElementById(HIDE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = HIDE_STYLE_ID;
  // Only a tile whose sprites are ready gives up its still picture.
  style.textContent =
    "[data-live-tile] .prop-image-container > *, [data-live-tile] [data-live-art] > *, [data-live-tile][data-live-art] > * { visibility: hidden; }";
  document.head.appendChild(style);
}

function handPoint(pose: PropState): { x: number; y: number } {
  const dash = pose.x !== undefined && pose.y !== undefined;
  return {
    x: (dash ? pose.x! : Math.cos(pose.centerPathAngle)) * HAND_PATH_RADIUS,
    y: (dash ? pose.y! : Math.sin(pose.centerPathAngle)) * HAND_PATH_RADIUS,
  };
}

/**
 * Everywhere one prop pair reaches over the sampled poses: each hand's path
 * point widened by that prop's inked reach, so any turn of the prop fits.
 */
export function motionBox(
  samples: readonly LiveMotion[],
  leftReach: number,
  rightReach: number
): MotionBox {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (p: { x: number; y: number }, r: number) => {
    box.minX = Math.min(box.minX, p.x - r);
    box.minY = Math.min(box.minY, p.y - r);
    box.maxX = Math.max(box.maxX, p.x + r);
    box.maxY = Math.max(box.maxY, p.y + r);
  };
  for (const pose of samples) {
    grow(handPoint(pose.left), leftReach);
    grow(handPoint(pose.right), rightReach);
  }
  if (!Number.isFinite(box.minX)) {
    const r = HAND_PATH_RADIUS + Math.max(leftReach, rightReach);
    return { minX: -r, minY: -r, maxX: r, maxY: r };
  }
  return box;
}

/** The scale and centre that fit a motion box inside a tile's picture box. */
export function frameBox(
  box: MotionBox,
  width: number,
  height: number,
  fill = 0.92
): { scale: number; offsetX: number; offsetY: number } {
  const bw = Math.max(1, box.maxX - box.minX);
  const bh = Math.max(1, box.maxY - box.minY);
  const scale = Math.min(width / bw, height / bh) * fill;
  return {
    scale,
    offsetX: -((box.minX + box.maxX) / 2) * scale,
    offsetY: -((box.minY + box.maxY) / 2) * scale,
  };
}

function drawHand(
  ctx: CanvasRenderingContext2D,
  sprite: Sprite,
  pose: PropState,
  cx: number,
  cy: number,
  scale: number,
  noTurn: boolean,
  flipped: boolean
): void {
  const point = handPoint(pose);
  const x = cx + point.x * scale;
  const y = cy + point.y * scale;
  const width = sprite.width * scale;
  const height = sprite.height * scale;
  ctx.save();
  ctx.translate(x, y);
  // A hand never rotates, as on the animation canvas.
  ctx.rotate(noTurn ? 0 : pose.staffRotationAngle);
  if (flipped) ctx.scale(-1, 1);
  ctx.drawImage(sprite.image, -width / 2, -height / 2, width, height);
  ctx.restore();
}

export class LivePropTiles {
  private readonly sprites = new Map<string, Sprite | "loading" | "failed">();
  private readonly boxes = new Map<string, MotionBox>();
  private boxSamples: readonly LiveMotion[] | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private frame = 0;
  private running = false;
  private host: HTMLElement | null = null;
  private stats: LivePropTilesStats = { frames: 0, tiles: 0, meanDrawMs: 0, maxDrawMs: 0 };
  private totalDrawMs = 0;

  constructor(private readonly options: LivePropTilesOptions) {
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.dataset.liveTilesCanvas = "";
    Object.assign(this.canvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "2",
    });
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
  }

  /** Starts drawing; a reduced-motion visitor keeps the still pictures. */
  start(): boolean {
    if (this.running) return true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    ensureHideStyle();
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      this.draw();
    };
    this.frame = requestAnimationFrame(tick);
    return true;
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.host = null;
    this.scope()
      .querySelectorAll("[data-live-tile]")
      .forEach((tile) => tile.removeAttribute("data-live-tile"));
  }

  getStats(): LivePropTilesStats {
    return { ...this.stats };
  }

  private scope(): ParentNode {
    return this.options.scope ?? document;
  }

  private spriteFor(
    propType: string,
    side: "left" | "right",
    colors: string
  ): Sprite | null {
    // Keyed by colour too: a colour picked from the sheet repaints the tiles.
    const key = `${side}:${propType}:${colors}`;
    const entry = this.sprites.get(key);
    if (entry && entry !== "loading" && entry !== "failed") return entry;
    if (!entry) {
      this.sprites.set(key, "loading");
      loadSprite(propType, side).then(
        (sprite) => this.sprites.set(key, sprite),
        () => this.sprites.set(key, "failed")
      );
    }
    return null;
  }

  /** A pair's motion box, worked out once per sequence (sample list) and pair. */
  private boxFor(key: string, left: Sprite, right: Sprite): MotionBox {
    const samples = this.options.samples?.() ?? null;
    if (samples !== this.boxSamples) {
      this.boxes.clear();
      this.boxSamples = samples;
    }
    let box = this.boxes.get(key);
    if (!box) {
      box = motionBox(samples ?? [], left.reach, right.reach);
      this.boxes.set(key, box);
    }
    return box;
  }

  /** The grid the tiles sit in; the drill-down swaps it, so look each frame. */
  private attach(tiles: HTMLElement[]): HTMLElement | null {
    const first = tiles[0];
    const grid =
      first?.closest<HTMLElement>(".grid-scroll") ??
      first?.closest<HTMLElement>(".drill-view") ??
      first?.closest<HTMLElement>(".tile-wrapper")?.parentElement ??
      null;
    if (!grid) return null;
    if (this.host !== grid) {
      this.canvas.remove();
      if (getComputedStyle(grid).position === "static") grid.style.position = "relative";
      grid.appendChild(this.canvas);
      this.host = grid;
    }
    return grid;
  }

  private draw(): void {
    const motion = this.options.motion();
    const tiles = Array.from(this.scope().querySelectorAll<HTMLElement>(TILE_SELECTOR));
    const grid = motion ? this.attach(tiles) : null;
    if (!motion || !grid) {
      this.canvas.remove();
      this.host = null;
      tiles.forEach((tile) => tile.removeAttribute("data-live-tile"));
      return;
    }

    const started = performance.now();
    const rect = grid.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio ?? 2);
    const width = Math.round(rect.width * ratio);
    const height = Math.round(rect.height * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const hands = this.options.hands?.() ?? null;
    const flips = this.options.flips?.() ?? { left: false, right: false };
    const base = getBaseMotionColors();
    const colors = `${base.left}|${base.right}`;
    // First every ready tile and its box; a frame group then shares the
    // union of its members' boxes, so one scale draws them all.
    const ready: {
      tile: HTMLElement;
      art: HTMLElement;
      pair: { left: string; right: string };
      left: Sprite;
      right: Sprite;
      box: MotionBox;
      group: string | undefined;
    }[] = [];
    const groups = new Map<string, MotionBox>();
    for (const tile of tiles) {
      const tileProp = tile.dataset.liveProp ?? tile.dataset.propTile;
      const art = artOf(tile);
      if (!tileProp || !art) continue;
      const pair = tileHands(tileProp, hands);
      const left = this.spriteFor(pair.left, "left", colors);
      const right = this.spriteFor(pair.right, "right", colors);
      if (!left || !right) continue;
      const box = this.boxFor(`${pair.left}|${pair.right}`, left, right);
      const group = tile.dataset.liveFrame;
      const held = group ? groups.get(group) : undefined;
      if (group) groups.set(group, held ? unionBox(held, box) : box);
      ready.push({ tile, art, pair, left, right, box, group });
    }

    let drawn = 0;
    for (const { tile, art, pair, left, right, box, group } of ready) {
      const b = art.getBoundingClientRect();
      if (b.width < 4 || b.height < 4) continue;
      const frame = frameBox(
        (group ? groups.get(group) : undefined) ?? box,
        b.width,
        b.height,
        this.options.fill
      );
      const cx = b.left - rect.left + b.width / 2 + frame.offsetX;
      const cy = b.top - rect.top + b.height / 2 + frame.offsetY;
      const clip = visibleRect(art, grid);
      if (clip.right - clip.left < 1 || clip.bottom - clip.top < 1) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clip.left - rect.left, clip.top - rect.top, clip.right - clip.left, clip.bottom - clip.top);
      ctx.clip();
      drawHand(ctx, left, motion.left, cx, cy, frame.scale, pair.left === "hand",
        flippable(pair.left) && flips.left);
      // The red bare hand is the mirrored hand; a Buugeng follows its flip.
      drawHand(ctx, right, motion.right, cx, cy, frame.scale, pair.right === "hand",
        pair.right === "hand" || (flippable(pair.right) && flips.right));
      ctx.restore();
      if (!tile.hasAttribute("data-live-tile")) tile.setAttribute("data-live-tile", "");
      drawn += 1;
    }

    const spent = performance.now() - started;
    this.totalDrawMs += spent;
    this.stats.frames += 1;
    this.stats.tiles = drawn;
    this.stats.meanDrawMs = this.totalDrawMs / this.stats.frames;
    this.stats.maxDrawMs = Math.max(this.stats.maxDrawMs, spent);
  }
}
