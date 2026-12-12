import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TKAWordGlyphHarness from "./__tests__/TKAWordGlyphHarness.svelte";
import { measureHtmlBraceInk } from "#lib/shared/pictograph/tka-glyph/utils/__tests__/html-brace-ink.js";

const glyphCacheState = vi.hoisted(() => ({
  loaded: new Set<string>(),
  loadCalls: [] as string[][],
  pendingLetters: [] as string[],
  resolvePending: null as (() => void) | null,
}));

vi.mock("#lib/shared/render/get-glyph-cache.js", () => ({
  getGlyphCache: () => ({
    getGlyphDataUrl: (letter: string) =>
      glyphCacheState.loaded.has(letter) ? "/test-glyph.svg" : null,
    loadGlyphsByLetter: (letters: string[]) => {
      glyphCacheState.loadCalls.push([...letters]);
      glyphCacheState.pendingLetters = [...letters];

      return new Promise<void>((resolve) => {
        glyphCacheState.resolvePending = () => {
          for (const letter of glyphCacheState.pendingLetters) {
            glyphCacheState.loaded.add(letter);
          }
          resolve();
        };
      });
    },
  }),
}));

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

beforeEach(() => {
  glyphCacheState.loaded.clear();
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    glyphCacheState.loaded.add(letter);
  }
  glyphCacheState.loadCalls.length = 0;
  glyphCacheState.pendingLetters = [];
  glyphCacheState.resolvePending = null;
});

describe("TKAWordGlyph fitToParent", () => {
  it("keeps every glyph inside a narrow host and returns to natural scale", async () => {
    const longWord = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const screen = render(TKAWordGlyphHarness, {
      width: 280,
      word: longWord,
    });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(host.querySelectorAll("img")).toHaveLength(longWord.length);
    });
    await nextPaint();

    const row = host.querySelector(".glyph-row") as HTMLElement;
    const hostRect = host.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    expect(rowRect.left).toBeGreaterThanOrEqual(hostRect.left - 0.5);
    expect(rowRect.right).toBeLessThanOrEqual(hostRect.right + 0.5);
    expect(row.style.transform).not.toBe("scale(1)");

    await screen.rerender({ width: 280, word: "AB" });
    await nextPaint();

    expect(row.style.transform).toBe("scale(1)");
  });

  it("uses the TKA font while a Greek glyph loads, then swaps in its SVG", async () => {
    render(TKAWordGlyphHarness, {
      width: 280,
      word: "γ",
    });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(host.querySelector(".glyph-fallback")?.textContent).toBe("γ");
    });

    const fallback = host.querySelector(".glyph-fallback") as HTMLElement;
    expect(getComputedStyle(fallback).fontFamily).toContain("TKA Letters");
    expect(glyphCacheState.loadCalls).toEqual([["γ"]]);

    glyphCacheState.resolvePending?.();

    await vi.waitFor(() => {
      expect(host.querySelector('img[alt="γ"]')).not.toBeNull();
    });
    expect(host.querySelector(".glyph-fallback")).toBeNull();
  });
});

describe("TKAWordGlyph skew braces", () => {
  it("braces a whole skewed span without falling through to the fallback path", async () => {
    render(TKAWordGlyphHarness, { width: 280, word: "{AB}" });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(host.querySelectorAll("img")).toHaveLength(2);
    });

    expect(host.querySelectorAll(".skew-brace")).toHaveLength(2);
    expect(host.querySelectorAll(".glyph-fallback")).toHaveLength(0);
  });

  it("centres each brace's ink on the letters and matches their height", async () => {
    render(TKAWordGlyphHarness, { width: 280, word: "{AB}" });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(host.querySelectorAll("img")).toHaveLength(2);
    });

    const letterBox = host.querySelector("img")!.getBoundingClientRect();
    const letterCentre = (letterBox.top + letterBox.bottom) / 2;
    const braces = [...host.querySelectorAll<HTMLElement>(".skew-brace")];
    expect(braces).toHaveLength(2);
    for (const brace of braces) {
      const ink = measureHtmlBraceInk(brace);
      expect(Math.abs(ink.centreY - letterCentre)).toBeLessThanOrEqual(
        0.03 * letterBox.height
      );
      // Same brace-to-letter ratio as the pictograph: ink as tall as the letter.
      expect(Math.abs(ink.height - letterBox.height)).toBeLessThanOrEqual(
        0.06 * letterBox.height
      );
    }
  });

  /** The word as it reads on screen: letters by their alt text, braces by their text. */
  function readWord(host: HTMLElement): string {
    return [...host.querySelectorAll<HTMLElement>("img, .skew-brace")]
      .map((part) => part.getAttribute("alt") ?? part.textContent)
      .join("");
  }

  it.each(["A{B}", "{C}CC", "A{ST}G{A}B", "W-{X-}Y"])(
    "puts a brace pair at each span's own boundaries in %s",
    async (word) => {
      render(TKAWordGlyphHarness, { width: 600, word });

      const host = page.getByTestId("glyph-host").element() as HTMLElement;
      await vi.waitFor(() => {
        expect(readWord(host)).toBe(word);
      });
    }
  );

  it("folds a partly skewed word only where the whole word repeats, as the viewer's bar does", async () => {
    const screen = render(TKAWordGlyphHarness, { width: 600, word: "UU{UUUUUU}" });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(readWord(host)).toBe("UU{UUUUUU}");
    });

    await screen.rerender({ width: 600, word: "A{B}A{B}" });
    await vi.waitFor(() => {
      expect(readWord(host)).toBe("A{B}");
    });
  });

  it("still folds the repeats of a word with no skew, and of one skewed throughout", async () => {
    const screen = render(TKAWordGlyphHarness, { width: 600, word: "UUUUUUUU" });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(readWord(host)).toBe("U");
    });

    await screen.rerender({ width: 600, word: "{UUUU}" });
    await vi.waitFor(() => {
      expect(readWord(host)).toBe("{U}");
    });
  });

  it("keeps a whole skewed span (braces included) inside a narrow host", async () => {
    render(TKAWordGlyphHarness, { width: 60, word: "{AB}" });

    const host = page.getByTestId("glyph-host").element() as HTMLElement;
    await vi.waitFor(() => {
      expect(host.querySelectorAll("img")).toHaveLength(2);
    });
    await nextPaint();

    const row = host.querySelector(".glyph-row") as HTMLElement;
    // The braces render as children of .glyph-row, so once the row (measured
    // at its natural, unscaled width via bind:offsetWidth) is confirmed to
    // fit inside the host, the braces are covered by that same fit - no
    // separate rect needed for them. Real Chromium layout here (this suite
    // runs under @vitest/browser-playwright, not jsdom), so offsetWidth and
    // getBoundingClientRect reflect actual rendered geometry.
    expect(row.querySelectorAll(".skew-brace")).toHaveLength(2);
    const hostRect = host.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    expect(rowRect.left).toBeGreaterThanOrEqual(hostRect.left - 0.5);
    expect(rowRect.right).toBeLessThanOrEqual(hostRect.right + 0.5);
    expect(row.style.transform).not.toBe("scale(1)");
  });
});
