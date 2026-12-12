/**
 * Still pictures of the Create board's previews, for a first visit.
 * Spec: docs/superpowers/specs/2026-12-09-create-stills-design.md
 *
 * On a first visit the board is the view behind the opening screen, and the
 * screen used to stay up until every card's scene had loaded and drawn. Now,
 * when the board can tell that its scenes will draw the look a first-time
 * visitor gets, each card shows a still of its scene's finished picture,
 * captured from the real scenes by scripts/capture-create-stills.mjs, and the
 * screen leaves once the stills are in. The scenes load after it, one at a
 * time, and replace their stills with no visible change.
 *
 * The stills were captured on real boards at a set of reference window
 * sizes, once with Assemble as the top card (a first visit) and once with
 * Construct (someone who used it last). A board with any other method on top
 * has no stills. A scene composes for its box's exact size, so a still only matches
 * a scene drawn at the box size it was captured at: a card showing a still
 * draws its scene at that size too, and both are scaled together to fit the
 * card's box. The board picks the reference whose boxes fit its own best and
 * uses no stills when none fits closely.
 *
 * Everything else (a changed prop or color, another theme, a signed-in
 * account, a board opened from inside Create) keeps the scenes-only board.
 */
import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
import { getAnimationVisibilityManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
import {
  getUser,
  isInitialized,
} from "#lib/shared/auth/state/auth-state.svelte.js";
import { getLocale, getLocaleDirection } from "#lib/shared/i18n/i18n.svelte.js";
import {
  fitStill,
  stillFitsBox,
  type MeasuredBox,
} from "./method-preview-layout";
import manifestJson from "./method-preview-stills.json";

/** One captured box: its size in CSS px and its picture. */
export interface MethodPreviewStillBox {
  width: number;
  height: number;
  /** The picture's file under STILLS_BASE_URL. */
  file?: string;
  /**
   * Pictures by locale, for a box whose picture holds a word (Generate's
   * labelled button). A locale without one gets no stills.
   */
  locales?: Readonly<Record<string, string>>;
}

export interface MethodPreviewStillsReference {
  /** The reference window, CSS px. */
  viewport: { width: number; height: number };
  /** The method on the board's top card. */
  top: string;
  /** Device pixels per CSS pixel it was captured at. */
  density: number;
  /**
   * The look the board drew there: previewLookSignature() on the capture
   * board. A phone and a desktop start on different backgrounds, so their
   * themes differ.
   */
  look: string;
  boxes: Readonly<Record<string, MethodPreviewStillBox>>;
}

export interface MethodPreviewStillsManifest {
  /** Hash of the scene sources captured from (see the stills test). */
  sourceHash: string;
  references: readonly MethodPreviewStillsReference[];
}

/** The file keeps each look once; its references point into the list. */
const manifestFile = manifestJson as {
  sourceHash: string;
  looks: string[];
  references: (Omit<MethodPreviewStillsReference, "look"> & { look: number })[];
};

export const STILLS_MANIFEST: MethodPreviewStillsManifest = {
  sourceHash: manifestFile.sourceHash,
  references: manifestFile.references.map((reference) => ({
    ...reference,
    look: manifestFile.looks[reference.look] ?? "",
  })),
};

/** Where the pictures are served from. */
export const STILLS_BASE_URL = "/images/create-stills/";

/** A still a card shows: its picture and the box size its scene draws at. */
export interface MethodPreviewStill {
  src: string;
  width: number;
  height: number;
}

/**
 * The CSS custom properties the scenes paint with. The theme follows the
 * background, so the board compares their values, not a theme name.
 */
export const PREVIEW_THEME_VARS = [
  "--theme-accent",
  "--theme-card-bg",
  "--theme-stroke",
  "--theme-stroke-strong",
  "--theme-text",
  "--theme-text-on-accent",
] as const;

export interface PreviewLookSources {
  settings: () => Record<string, unknown>;
  darkMode: () => boolean;
  themeVar: (name: string) => string;
}

const liveLookSources: PreviewLookSources = {
  settings: () => getSettings() as unknown as Record<string, unknown>,
  darkMode: () => getAnimationVisibilityManager().isDarkMode(),
  themeVar: (name) =>
    typeof document === "undefined"
      ? ""
      : getComputedStyle(document.documentElement)
          .getPropertyValue(name)
          .trim(),
};

/**
 * Everything the scenes read that changes what they draw, as one string:
 * the props and their colors and styles (pictographs, Assemble's grid art,
 * Shape's matrix), the pictographs' dark or light drawing, and the theme's
 * colors. Tunnel keeps its own effects, colors and visibility, and the
 * scenes' sequences and pages are fixed (method-preview-demo.ts), so neither
 * is in it. Two boards with the same signature draw the same pictures.
 */
export function previewLookSignature(
  sources: PreviewLookSources = liveLookSources
): string {
  const settings = sources.settings();
  const read = (key: string) => settings[key] ?? null;
  return JSON.stringify({
    props: {
      propType: read("propType"),
      leftPropType: read("leftPropType"),
      rightPropType: read("rightPropType"),
      triangleGrip: read("triangleGrip"),
      buugengStyle: read("buugengStyle"),
      triadBuild: read("triadBuild"),
      leftBuugengFlipped: read("leftBuugengFlipped"),
      rightBuugengFlipped: read("rightBuugengFlipped"),
      fanAppearance: read("fanAppearance"),
      primaryPropColors: read("primaryPropColors"),
    },
    darkMode: sources.darkMode(),
    theme: Object.fromEntries(
      PREVIEW_THEME_VARS.map((name) => [name, sources.themeVar(name)])
    ),
  });
}

/**
 * Whether nobody is signed in, so no account settings can arrive and change
 * the look after the board is built. Unknown (auth still restoring) is no.
 */
export function signedOutForSure(): boolean {
  return isInitialized() && getUser() === null;
}

function boxFile(box: MethodPreviewStillBox, locale: string): string | null {
  if (box.locales) return box.locales[locale] ?? null;
  return box.file ?? null;
}

/**
 * The stills for this board, or null when it should load its scenes the
 * usual way. `boxes` holds every scene card's measured box. A reference
 * qualifies when the board has the same top card and the look it was
 * captured in, and it has a picture for every card, each in the same shape
 * as the card's box and fitting it within the scale range and slack; the
 * best fit wins (least scaling, then least slack).
 */
export function chooseStills(
  boxes: Readonly<Record<string, MeasuredBox>>,
  options: {
    manifest?: MethodPreviewStillsManifest;
    /** The method on the board's top card. */
    top: string;
    look: string;
    locale: string;
    /** The screen's device pixels per CSS pixel. */
    density: number;
  }
): Record<string, MethodPreviewStill> | null {
  const manifest = options.manifest ?? STILLS_MANIFEST;
  const ids = Object.keys(boxes);
  if (ids.length === 0) return null;
  let best: {
    score: number;
    stills: Record<string, MethodPreviewStill>;
  } | null = null;
  for (const reference of manifest.references) {
    if (reference.top !== options.top) continue;
    if (reference.look !== options.look) continue;
    // Thin lines draw dimmer at one device pixel per CSS pixel than a denser
    // picture shrunk to it, so such a screen has its own stills.
    if ((reference.density === 1) !== options.density < 1.25) continue;
    let score = 0;
    const stills: Record<string, MethodPreviewStill> = {};
    for (const id of ids) {
      const box = boxes[id]!;
      const still = reference.boxes[id];
      const file = still ? boxFile(still, options.locale) : null;
      if (!still || !file || !stillFitsBox(still, box)) {
        score = Number.POSITIVE_INFINITY;
        break;
      }
      const { scale, slack } = fitStill(still, box);
      score += Math.abs(Math.log(scale)) + slack;
      stills[id] = {
        src: `${STILLS_BASE_URL}${file}`,
        width: still.width,
        height: still.height,
      };
    }
    if (score < (best?.score ?? Number.POSITIVE_INFINITY)) {
      best = { score, stills };
    }
  }
  return best?.stills ?? null;
}

/**
 * The stills for the board in `root`, measured now, or null. `ids` are its
 * scene cards in board order, top card first. The board
 * qualifies only when nobody is signed in and the look matches the
 * captured one.
 */
export function stillsForBoard(
  root: ParentNode,
  ids: readonly string[]
): Record<string, MethodPreviewStill> | null {
  const look = previewLookSignature();
  // For the capture script: the look this board draws.
  (globalThis as { __tkaCreatePreviewLook?: string }).__tkaCreatePreviewLook =
    look;
  // A right-to-left board lays its scenes out mirrored; no stills for it.
  if (!signedOutForSure() || getLocaleDirection() !== "ltr") return null;
  const top = ids[0];
  if (!top) return null;
  const boxes: Record<string, MeasuredBox> = {};
  for (const id of ids) {
    const stage = root.querySelector<HTMLElement>(
      `.method-card[data-method-id="${CSS.escape(id)}"] .method-stage`
    );
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    if (width <= 0 || height <= 0) return null;
    boxes[id] = { width, height };
  }
  return chooseStills(boxes, {
    top,
    look,
    locale: getLocale(),
    density: window.devicePixelRatio || 1,
  });
}

/** Fetches and decodes a picture; resolves false when it cannot. */
export function decodeStill(src: string): Promise<boolean> {
  if (typeof Image === "undefined") return Promise.resolve(false);
  const image = new Image();
  image.decoding = "async";
  image.src = src;
  return image.decode().then(
    () => true,
    () => false
  );
}
