/**
 * The heading painted on a saved card spells a skewed word the way the card
 * heading in the viewer does (TKAWordGlyph): a brace pair at each skewed part,
 * one pair around a word skewed throughout, and nothing new on a plain word.
 */
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SKEW_BRACE_INK } from "#lib/shared/pictograph/tka-glyph/utils/skew-brace-layout.js";

const browserCache = vi.hoisted(() => ({ touched: 0 }));
vi.mock("#lib/shared/render/get-glyph-cache.js", () => ({
  getGlyphCache: () => {
    browserCache.touched++;
    return { loadGlyphsByLetter: async () => {}, getGlyphDataUrl: () => null };
  },
}));

const { TextRenderer } =
  await import("#lib/shared/render/services/text-renderer.js");

interface Mark {
  text: string;
  x: number;
  width: number;
  font?: string;
  y?: number;
}

const ADVANCE = 0.3;

/** A canvas that only remembers what was painted on the word's line. */
function recordingCanvas(width = 960, height = 80) {
  const marks: Mark[] = [];
  const dots: number[] = [];
  const ctx = {
    font: "",
    fillStyle: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    drawImage: (image: { letter: string }, x: number, _y: number, w: number) =>
      marks.push({ text: image.letter, x, width: w }),
    measureText: () => {
      const px = Number(/([\d.]+)px/.exec(ctx.font)?.[1] ?? 0);
      const ink = DEFAULT_SKEW_BRACE_INK;
      return {
        width: ADVANCE * px,
        actualBoundingBoxLeft: ink.open.left * px,
        actualBoundingBoxRight: ink.open.right * px,
        actualBoundingBoxAscent: ink.open.ascent * px,
        actualBoundingBoxDescent: ink.open.descent * px,
        fontBoundingBoxAscent: ink.fontAscent * px,
        fontBoundingBoxDescent: ink.fontDescent * px,
      };
    },
    fillText: (text: string, x: number, y: number) =>
      marks.push({
        text,
        x,
        y,
        width: ctx.measureText().width,
        font: ctx.font,
      }),
    arc: (x: number) => dots.push(x),
    ...Object.fromEntries(
      [
        "save",
        "restore",
        "fillRect",
        "beginPath",
        "moveTo",
        "lineTo",
        "stroke",
        "fill",
        "roundRect",
      ].map((name) => [name, () => {}])
    ),
  };
  const canvas = { width, height, getContext: () => ctx };
  return { canvas: canvas as never, marks, dots };
}

function heading(
  word: string,
  options: { width?: number; asText?: boolean } = {}
) {
  const renderer = new TextRenderer();
  const letters = ["A", "B", "C", "G", "S", "T", "U", "Y", "W-", "X-"];
  renderer.setGlyphBitmaps(
    letters.map((letter) => ({
      letter,
      bitmap: { letter } as never,
      naturalWidth: 80,
      naturalHeight: 100,
      isDash: letter.endsWith("-"),
    }))
  );
  const painted = recordingCanvas(options.width);
  renderer.renderWordHeader({
    canvas: painted.canvas,
    word,
    headerHeight: 80,
    showDifficultyBadge: false,
    renderAsText: options.asText,
  });
  return { ...painted, reads: painted.marks.map((mark) => mark.text).join("") };
}

describe("a skewed word on a saved card's heading", () => {
  it.each(["A{B}", "{C}CC", "A{ST}G{A}B", "W-{X-}Y", "UU{UUUUUU}"])(
    "puts a brace pair at each skewed part of %s",
    (word) => {
      expect(heading(word).reads).toBe(word);
    }
  );

  it("folds a partly skewed word only where the whole word repeats", () => {
    expect(heading("A{B}A{B}").reads).toBe("A{B}");
  });

  it("puts one pair around a word skewed throughout, its repeats still folded", () => {
    expect(heading("{UUUU}").reads).toBe("{U}");
    expect(heading("{U}").reads).toBe("{U}");
  });

  it("paints a plain word exactly as before, with no brace", () => {
    expect(heading("UUUUUUUU").reads).toBe("U");
    const grouped = heading("ABABGCGC");
    expect(grouped.reads).toBe("ABGC");
    expect(grouped.dots).toHaveLength(1);
  });

  it("keeps the marks in order, clear of each other and centred", () => {
    const { marks } = heading("A{ST}G{A}B");
    for (let i = 1; i < marks.length; i++) {
      const before = marks[i - 1]!;
      expect(marks[i]!.x).toBeGreaterThan(before.x + before.width);
    }
    const last = marks.at(-1)!;
    expect((marks[0]!.x + last.x + last.width) / 2).toBeCloseTo(480);
  });

  it("shrinks a long skewed word into the card, braces included", () => {
    const { marks } = heading("UU{UUUUUU}UU{UUUUUB}", { width: 300 });
    const last = marks.at(-1)!;
    expect(last.text).toBe("}");
    expect(marks[0]!.x).toBeGreaterThanOrEqual(0);
    expect(last.x + last.width).toBeLessThanOrEqual(300);
  });

  it("sits each brace's ink on the middle of the heading, as tall as the letters", () => {
    const brace = heading("A{B}").marks.find((mark) => mark.text === "{")!;
    const px = Number(/([\d.]+)px/.exec(brace.font!)![1]);
    const { ascent, descent } = DEFAULT_SKEW_BRACE_INK.open;
    expect(brace.y! - ((ascent - descent) / 2) * px).toBeCloseTo(40);
    expect((ascent + descent) * px).toBeCloseTo(80 * 0.65, 0);
  });

  it("asks for letters only, so a heading drawn off the page never goes looking for a brace", async () => {
    const renderer = new TextRenderer();
    renderer.setGlyphBitmaps([
      {
        letter: "U",
        bitmap: {} as ImageBitmap,
        naturalWidth: 80,
        naturalHeight: 100,
        isDash: false,
      },
    ]);
    browserCache.touched = 0;
    await renderer.preloadGlyphImagesForWord("UU{UU}");
    expect(browserCache.touched).toBe(0);
  });
});
