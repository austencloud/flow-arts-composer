<script lang="ts">
  import { getGlyphCache } from "#lib/shared/render/get-glyph-cache.js";
  import { isDashLetter, getBaseLetter } from "#lib/shared/pictograph/tka-glyph/utils/letter-image-getter.js";
  import { spellWordHeading } from "#lib/shared/foundation/utils/word-simplifier.js";
  import {
    getSkewBraceInk,
    skewBraceInkFontScale,
    skewBraceLineBoxDrop,
  } from "#lib/shared/pictograph/tka-glyph/utils/skew-brace-layout.js";

  interface Props {
    word: string;
    /** Height of each glyph in px. Dash bar scales proportionally. */
    height?: number;
    darkMode?: boolean;
    /** Scale the complete word as one unit when its parent is narrower. */
    fitToParent?: boolean;
  }

  let { word, height = 32, darkMode = false, fitToParent = false }: Props = $props();

  const cache = getGlyphCache();

  const DASH_HEIGHT_RATIO = 0.20;
  const DASH_WIDTH_RATIO = 0.70;
  const DASH_GAP_RATIO = 0.10;
  const LETTER_GAP_RATIO = 0.12;
  const DOT_SIZE_RATIO = 0.15;
  const GROUP_GAP_RATIO = 0.35;
  // Brace ink as tall as the letters in whatever face system-ui resolves to.
  // Centring the brace's box centres the font's ascent+descent, not its ink,
  // so each brace is raised by the measured drop (in brace em).
  const BRACE_INK = getSkewBraceInk();
  const BRACE_SCALE = skewBraceInkFontScale(BRACE_INK);
  const BRACE_DROP = skewBraceLineBoxDrop(BRACE_INK);

  // Glyph images exist for letters only; braces are drawn as text. A word
  // that is one whole skewed span (every rotate-45 fuse) gets a pair around
  // the row. A partly skewed word is spelled out the way WordHeader spells
  // it, so each pair can sit at its span's real boundaries.
  // The heading painted on a saved card spells its word with the same rule.
  const { segments, wholeWordSkewed, partialSpans } = $derived(
    spellWordHeading(word)
  );
  const hasGroups = $derived(segments.length > 1 || segments.some((segment) => segment.repeat > 1));
  const neededBaseLetters = $derived.by(() => [
    ...new Set(
      segments.flatMap((segment) =>
        segment.tokens.map((token) =>
          isDashLetter(token) ? getBaseLetter(token) : token
        )
      )
    ),
  ]);
  let glyphLoadVersion = $state(0);
  let availableWidth = $state(0);
  let naturalWidth = $state(0);
  const fitScale = $derived(
    fitToParent && availableWidth > 0 && naturalWidth > availableWidth
      ? availableWidth / naturalWidth
      : 1
  );
  // A transform leaves the row's layout box at its natural width. Taking the
  // overflow back out of layout keeps the scaled row inside its parent however
  // the parent aligns it; TkaLabel pins it left, and the viewer uses safe center.
  const fitOverflow = $derived(
    fitScale < 1 ? naturalWidth - availableWidth : 0
  );

  // The app-wide warmup waits for an idle moment. A gallery card can appear
  // before that, so load the exact letters this word needs and repaint when
  // the shared cache receives them.
  $effect(() => {
    const missing = neededBaseLetters.filter(
      (letter) => letter && !cache.getGlyphDataUrl(letter)
    );
    if (missing.length === 0) return;

    cache.loadGlyphsByLetter(missing).then(() => {
      glyphLoadVersion++;
    });
  });

  function getGlyphUrl(letter: string): string | null {
    void glyphLoadVersion;
    return cache.getGlyphDataUrl(letter);
  }
</script>

{#snippet brace(mark: string, margin = "")}
  <span class="skew-brace" style="font-size: {height * BRACE_SCALE}px; height: {height}px; top: {-BRACE_DROP}em; {margin}">{mark}</span>
{/snippet}

{#snippet glyph(token: string)}
  {@const baseLetter = isDashLetter(token) ? getBaseLetter(token) : token}
  {@const dataUrl = getGlyphUrl(baseLetter)}
  {@const isAlpha = baseLetter === 'α'}
  <span class="glyph" style="gap: {height * DASH_GAP_RATIO}px;">
    {#if dataUrl}
      <img src={dataUrl} alt={token} height={height} draggable="false" class:alpha-baseline={isAlpha} />
    {:else}
      <span
        class="glyph-fallback"
        class:alpha-baseline={isAlpha}
        style="height: {height}px; font-size: {height}px;"
      >{baseLetter}</span>
    {/if}
    {#if isDashLetter(token)}
      <span
        class="dash-bar"
        style="height: {height * DASH_HEIGHT_RATIO}px; width: {height * DASH_WIDTH_RATIO}px;"
      ></span>
    {/if}
  </span>
{/snippet}

{#if segments.length > 0}
  <div
    class="tka-word-glyph"
    class:dark-mode={darkMode}
    class:fit-to-parent={fitToParent}
    style="height: {height}px;"
    bind:clientWidth={availableWidth}
  >
    <div
      class="glyph-row"
      style="transform: scale({fitScale}); margin-right: {-fitOverflow}px;"
      bind:offsetWidth={naturalWidth}
    >
    {#if partialSpans}
      <span class="token-row" style="gap: {height * LETTER_GAP_RATIO}px;">
        {#each partialSpans as span}
          {#if span.skewed}{@render brace("{")}{/if}
          {#each span.tokens as token}
            {@render glyph(token)}
          {/each}
          {#if span.skewed}{@render brace("}")}{/if}
        {/each}
      </span>
    {:else}
      {#if wholeWordSkewed}
        {@render brace("{", `margin-right: ${height * LETTER_GAP_RATIO}px;`)}
      {/if}
      {#each segments as segment, segIdx}
        {#if segIdx > 0 && hasGroups}
          <span
            class="group-dot"
            style="width: {height * DOT_SIZE_RATIO}px; height: {height * DOT_SIZE_RATIO}px; margin: 0 {height * GROUP_GAP_RATIO * 0.5}px;"
          ></span>
        {/if}
        <span class="token-row" style="gap: {height * LETTER_GAP_RATIO}px;">
          {#each segment.tokens as token}
            {@render glyph(token)}
          {/each}
        </span>
      {/each}
      {#if wholeWordSkewed}
        {@render brace("}", `margin-left: ${height * LETTER_GAP_RATIO}px;`)}
      {/if}
    {/if}
    </div>
  </div>
{/if}

<style>
  /* A TKA word spells left to right in every language, like WordLabel.
     Without this an Arabic page laid the letters out right to left and the
     word read backwards ("-Z-Σ" for "Σ-Z-"), and a word too long for its box
     lost its first letters instead of its last. */
  .tka-word-glyph {
    direction: ltr;
    display: flex;
    align-items: center;
    overflow: hidden;
    /* Pin currentColor to the darkMode prop so the dash bar and group dot match
       the (image-based) letters instead of inheriting the app shell's text
       color. Without this, a light-mode card inside the dark app shell rendered
       a white dash on the light header. */
    color: #231f20;
  }

  .tka-word-glyph.dark-mode {
    color: #ffffff;
  }

  /* The word still sits where an Arabic page starts, on the right. `safe`
     keeps a word too long for its box clipped at its end. */
  .tka-word-glyph:dir(rtl) {
    justify-content: safe flex-end;
  }

  .tka-word-glyph.fit-to-parent {
    width: 100%;
    max-width: 100%;
    justify-content: center;
  }

  .glyph-row {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    transform-origin: left center;
  }

  .token-row {
    display: flex;
    align-items: center;
  }

  .glyph {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .glyph img {
    display: block;
    width: auto;
  }

  .glyph img.alpha-baseline {
    transform: translateY(10%);
  }

  .glyph-fallback {
    display: inline-flex;
    align-items: center;
    font-family: "TKA Letters", var(--font-sans, sans-serif);
    font-feature-settings: "liga" 1, "dlig" 1;
    font-weight: normal;
    line-height: 1;
    white-space: nowrap;
  }

  .glyph-fallback.alpha-baseline {
    transform: translateY(10%);
  }

  .dark-mode .glyph img {
    filter: invert(0.9);
  }

  /* Held to the letter height so the taller glyph overflows evenly instead of
     growing the row; `top` (inline) lifts the ink onto the letters' centre. */
  .skew-brace {
    display: inline-flex;
    align-items: center;
    position: relative;
    overflow: visible;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    font-weight: 500;
    line-height: 1;
    flex-shrink: 0;
  }

  .dash-bar {
    display: inline-block;
    background: currentColor;
    border-radius: 9999px;
    flex-shrink: 0;
  }

  .group-dot {
    display: inline-block;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.4;
    flex-shrink: 0;
  }
</style>
