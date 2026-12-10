<!--
WordHeader.svelte

Word/sequence name display for animation area.
Displays ABOVE the canvas as a full-width header (matches image export style).

Uses simplifyAndTruncate to match the workspace WordLabel's shortened display.
Truncates to 12 letter units max to reduce visual overwhelm during playback.
Dark mode: Controlled via prop (for preview isolation) or falls back to :root.dark class.
Supports letter highlighting during animation playback.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    simplifyAndTruncate,
    compressWord,
    parseWordNotation,
    stripWordNotation,
    type WordUnit,
  } from "#lib/shared/foundation/utils/word-simplifier.js";
  import {
    getSkewBraceInk,
    SKEW_BRACE_FONT_SCALE,
    skewBraceLineBoxDrop,
  } from "#lib/shared/pictograph/tka-glyph/utils/skew-brace-layout.js";
  import { untrack } from "svelte";
  import DifficultyBadge from "#lib/shared/components/DifficultyBadge.svelte";
  import LOOPIconStrip from "#lib/shared/components/LOOPIconStrip.svelte";
  import TurnPatternGlyph from "#lib/shared/components/TurnPatternGlyph.svelte";
  import ReversalPatternGlyph from "#lib/shared/components/ReversalPatternGlyph.svelte";
  import { deriveTurnLabel } from "#lib/shared/foundation/domain/sequence-patterns/turn-pattern.js";
  import type { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
  import type { Period } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
  import type {
    LoopReflectionAxis,
    ReversalGlyphData,
    TurnGlyphEntry,
  } from "@tka/render-composition";
  import { getGlyphCache } from "#lib/shared/render/get-glyph-cache.js";
  import { activeGlyphColumn } from "#lib/shared/animation-engine/domain/word-header-highlight.js";
  import {
    isDashLetter,
    getBaseLetter,
  } from "#lib/shared/pictograph/tka-glyph/utils/letter-image-getter.js";
  import { browser } from "$app/env";
  import { opaqueFade } from "#lib/shared/transitions/motion.js";
  import { cubicOut } from "svelte/easing";
  import { motionDuration } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";

  const cache = browser ? getGlyphCache() : null;
  let glyphLoadVersion = $state(0);

  function getGlyphUrl(letter: string): string | null {
    void glyphLoadVersion;
    if (!cache) return null;
    const base = isDashLetter(letter) ? getBaseLetter(letter) : letter;
    return cache.getGlyphDataUrl(base);
  }

  /** Width of the glyph image in em (it renders at 1em tall), once cached. */
  function getGlyphAspect(letter: string): number | null {
    void glyphLoadVersion;
    if (!cache) return null;
    const base = isDashLetter(letter) ? getBaseLetter(letter) : letter;
    return cache.getGlyphAspect(base);
  }

  function isAlphaGlyph(letter: string): boolean {
    const base = isDashLetter(letter) ? getBaseLetter(letter) : letter;
    return base === "α";
  }

  let {
    word = null,
    visible = true,
    darkMode = false,
    presentation = "canvas",
    align = "center",
    activeStepNumber = null,
    difficultyLevel = null,
    loopComponents = null,
    rotationPeriod,
    inversionPeriod,
    reflectionAxis,
    overlayComponents,
    turnGlyphEntries = null,
    reversalGlyph = null,
    showWord = true,
  }: {
    word?: string | null;
    visible?: boolean;
    darkMode?: boolean;
    presentation?: "canvas" | "chrome";
    /** Where a word with room to spare sits in its line. */
    align?: "center" | "start";
    activeStepNumber?: number | null;
    difficultyLevel?: number | null;
    loopComponents?: Set<LOOPComponent> | null;
    rotationPeriod?: Period;
    inversionPeriod?: Period;
    reflectionAxis?: LoopReflectionAxis;
    /**
     * Components rendered LAST in the icon strip, after one faded separator
     * dot — same segment grammar as the group-dot in the word text above.
     */
    overlayComponents?: Set<LOOPComponent> | null;
    turnGlyphEntries?: readonly TurnGlyphEntry[] | null;
    reversalGlyph?: ReversalGlyphData | null;
    /** Draw the word; off keeps the strip for the marks beside it. */
    showWord?: boolean;
  } = $props();

  // Animation state machine: "idle" | "exiting" | "entering"
  let animationPhase = $state<"idle" | "exiting" | "entering">("idle");

  // The word currently being displayed (may lag behind `word` during transitions)
  let displayedWord = $state<string | null>(null);

  // Track for detecting changes (not reactive - only read/written inside the effect)
  let wasVisible = false;
  let lastWord: string | null = null;

  // Timers live at component level so cleanup doesn't race with effect re-runs
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let enterTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  function clearAnimationTimers() {
    clearTimeout(exitTimer);
    clearTimeout(enterTimer);
    clearTimeout(idleTimer);
    exitTimer = enterTimer = idleTimer = undefined;
  }

  // Exit animation duration (per letter stagger + base)
  const EXIT_DURATION_BASE = 80;
  const EXIT_STAGGER_PER_LETTER = 40;
  const ENTER_DELAY = 100; // Gap between exit and enter

  function startWordTransition() {
    clearAnimationTimers();
    animationPhase = "exiting";

    const oldLetterCount = displayedWord
      ? simplifyAndTruncate(displayedWord, 12).length
      : 1;
    const exitDuration =
      EXIT_DURATION_BASE + oldLetterCount * EXIT_STAGGER_PER_LETTER;

    exitTimer = setTimeout(() => {
      // `word` is intentionally read when the exit finishes. Several sequence
      // changes can arrive during the animation, and only the newest title
      // should enter.
      displayedWord = word;
      animationPhase = "entering";

      enterTimer = setTimeout(() => {
        animationPhase = "idle";
        if (visible && displayedWord !== word) startWordTransition();
      }, 400);
    }, exitDuration + ENTER_DELAY);
  }

  // Handle visibility and word changes with proper exit → enter sequencing.
  // Only tracks `word` and `visible` props. Internal state (animationPhase,
  // displayedWord, wasVisible, lastWord) is read via untrack() to prevent
  // the effect from re-triggering when it writes to them.
  $effect(() => {
    // Track these two props as dependencies
    const currentWord = word;
    const currentlyVisible = visible;

    // Read internal state without tracking - this effect manages these values,
    // so re-triggering on its own writes would cause a cleanup race condition
    // that clears animation timers before they fire.
    const prevWord = untrack(() => lastWord);
    const prevVisible = untrack(() => wasVisible);
    const currentDisplayedWord = untrack(() => displayedWord);
    const currentPhase = untrack(() => animationPhase);

    const wordChanged =
      currentWord !== prevWord && currentWord !== null && prevWord !== null;
    const becameVisible = currentlyVisible && !prevVisible;
    const initialMount =
      currentlyVisible && currentDisplayedWord === null && currentWord !== null;

    if (wordChanged && currentlyVisible && currentPhase === "idle") {
      // Word changed while visible: exit old, then enter new
      startWordTransition();
    } else if ((becameVisible || initialMount) && currentPhase === "idle") {
      // First appearance: just enter
      clearAnimationTimers();
      displayedWord = currentWord;
      animationPhase = "entering";

      idleTimer = setTimeout(() => {
        animationPhase = "idle";
        if (visible && displayedWord !== word) startWordTransition();
      }, 400);
    } else if (!currentlyVisible && prevVisible) {
      // Hiding: reset state
      clearAnimationTimers();
      animationPhase = "idle";
    } else if (currentWord !== prevWord && currentPhase === "idle") {
      // Word changed but wasn't visible before, just update
      displayedWord = currentWord;
    }

    wasVisible = currentlyVisible;
    lastWord = currentWord;
  });

  // Unmount-only timer cleanup. The effect above intentionally does NOT return
  // a cleanup (it would clear timers on every re-run - the race documented
  // there), so this dependency-free effect handles destroy instead.
  $effect(() => {
    return clearAnimationTimers;
  });

  // Derive display text from displayedWord (the word currently showing)
  // Uses simplifyAndTruncate to match the workspace WordLabel's shortened display
  const displayText = $derived(
    displayedWord ? simplifyAndTruncate(displayedWord, 12) : null
  );

  // Compressed-segment display: repeated runs collapse to their pattern with a
  // faded dot between segments (e.g. BΦ-BΦ-BΦ-BΦ-AΦ-AΦ-AΦ-AΦ- → BΦ- · AΦ-).
  // Matches TKAWordGlyph and the export renderHeader path. Null → fall back to
  // the simplifyAndTruncate display above.
  // The compressor reads letters only, so the skew braces come off first. A
  // word that is one whole skewed span (every rotate-45 fuse) gets its pair
  // back around the compressed row; a word with a partial span keeps the unit
  // display below, where the braces can sit at the span's real boundaries.
  const compressedSegments = $derived.by(() => {
    if (!displayedWord) return null;
    const units = parseWordNotation(displayedWord);
    const skewedCount = units.filter((unit) => unit.skewed).length;
    if (skewedCount > 0 && skewedCount < units.length) return null;
    const segments = compressWord(stripWordNotation(displayedWord));
    if (segments.length < 2 && !segments.some((segment) => segment.repeat > 1))
      return null;
    const letterCount = segments.reduce((n, s) => n + s.tokens.length, 0);
    if (letterCount > 12) return null;
    return segments;
  });

  // True when every letter of the displayed word sits in the skewed frame, so
  // the compressed row wears one brace pair around the whole word.
  const wholeWordSkewed = $derived.by(() => {
    const units = parseWordNotation(displayedWord ?? "");
    return units.length > 0 && units.every((unit) => unit.skewed);
  });

  // Computed: Whether animation highlighting is active
  const hasActiveHighlighting = $derived(
    activeStepNumber !== null && activeStepNumber >= 1
  );

  /**
   * The display text as TKA letter units with their skew flag. The parser
   * keeps a trailing dash with its letter ("Λ-") and reads the braces as span
   * marks rather than letters, so the beat count never includes them. The
   * truncation marker simplifyAndTruncate appends is not notation; it comes
   * back as three dot units so a cut-off word still shows its "...".
   */
  const parsedLetters = $derived.by((): WordUnit[] => {
    if (!displayText) return [];
    const units = parseWordNotation(displayText);
    if (displayText.endsWith("...")) {
      units.push(
        { letter: ".", skewed: false },
        { letter: ".", skewed: false },
        { letter: ".", skewed: false }
      );
    }
    return units;
  });

  type DisplayUnit =
    | { kind: "letter"; letter: string; letterIdx: number }
    | { kind: "dot" }
    | { kind: "brace"; side: "open" | "close" };

  // How far the brace glyph's ink hangs below the middle of its box, measured
  // once for this page's fonts. The .skew-brace rule raises it by this much.
  const BRACE_DROP = skewBraceLineBoxDrop(getSkewBraceInk()).toFixed(4);

  const OPEN_BRACE: DisplayUnit = { kind: "brace", side: "open" };
  const CLOSE_BRACE: DisplayUnit = { kind: "brace", side: "close" };

  const displayUnits = $derived.by((): DisplayUnit[] => {
    if (compressedSegments) {
      const units: DisplayUnit[] = [];
      if (wholeWordSkewed) units.push(OPEN_BRACE);
      let letterIdx = 0;
      compressedSegments.forEach((seg, si) => {
        if (si > 0) units.push({ kind: "dot" });
        for (const token of seg.tokens) {
          units.push({ kind: "letter", letter: token, letterIdx: letterIdx++ });
        }
      });
      if (wholeWordSkewed) units.push(CLOSE_BRACE);
      return units;
    }
    // One brace pair around every maximal run of skewed letters: the same
    // grouping renderWordNotation writes into the stored word.
    const units: DisplayUnit[] = [];
    let open = false;
    parsedLetters.forEach((unit, i) => {
      if (unit.skewed && !open) {
        units.push(OPEN_BRACE);
        open = true;
      } else if (!unit.skewed && open) {
        units.push(CLOSE_BRACE);
        open = false;
      }
      units.push({ kind: "letter", letter: unit.letter, letterIdx: i });
    });
    if (open) units.push(CLOSE_BRACE);
    return units;
  });

  /**
   * How many `em` of width this word needs, so CSS can pick a font size that
   * fits instead of letting flex crush the glyphs.
   *
   * Each glyph image renders 1em tall at its own aspect ratio, and the cache
   * knows that ratio from the SVG, so the sum is exact once the glyphs are in:
   * the letters run from about 0.6em (F) to 1.2em (W), and an average
   * under-counted a long eight-count title enough to clip its first letter. A
   * dash adds `.dash-bar`'s 0.70em and the 0.08em gap inside the letter; every
   * unit adds the 0.08em gap between units. Glyphs not cached yet fall back to
   * the alphabet average and the sum re-derives when they arrive.
   *
   * Computed from metadata, not measured: measuring means rendering, reading
   * `scrollWidth`, then restyling, and this component sits in an animation
   * loop.
   */
  const wordEmWidth = $derived.by(() => {
    let em = 0;
    for (const unit of displayUnits) {
      if (unit.kind === "dot") {
        em += 0.43; // 0.15em dot + 0.2em margins + gap
      } else if (unit.kind === "brace") {
        em += 0.55; // a brace at 1.15em is ~0.45em wide, plus the gap
      } else {
        const glyph = getGlyphAspect(unit.letter) ?? 0.82;
        em += glyph + 0.08;
        if (isDashLetter(unit.letter)) em += 0.7 + 0.08;
      }
    }
    return Math.max(em, 0.88);
  });

  // The badges sit on top of the header, outside the flow, so the word has to
  // be told how much of each edge they take. Each side reserves its own badge:
  // on a card-sized header the LOOP strip is twice the level badge, and
  // insetting both sides by the wider one cost a long eight-count title a
  // third of its size. Measured because the strip's width depends on how many
  // icons it shows.
  let difficultyBadgeWidth = $state(0);
  let loopBadgeWidth = $state(0);

  // The LOOP icons shrink with the header on the canvas band, the way the
  // baked card header's do, so a card-sized preview keeps room for its word.
  // The viewer chrome keeps the fixed 20px icons: it has the width to spare.
  let headerWidth = $state(0);
  const patternWidth = $derived(
    ((presentation === "chrome"
      ? 20
      : Math.min(34, Math.max(16, headerWidth * 0.07))) *
      10) /
      6
  );
  const patternGap = 4;
  // The glyph boxes are sized to what they draw (see .pattern-glyph), so the
  // 4px gap is the real distance from each glyph to its badge. Measured for
  // the word's reserved space; 0 until the first layout, when the full
  // 10-unit width stands in.
  let turnGlyphWidth = $state(0);
  let reversalGlyphWidth = $state(0);
  // The fit decision stays on the full 10-unit box rather than the measured
  // width: a measured width only exists once the glyph is shown, so deciding
  // on it would flip the glyph off and on as it is measured.
  const patternsFit = $derived.by(() => {
    if (headerWidth < (presentation === "chrome" ? 180 : 300)) return false;
    const edge = Math.min(12, Math.max(6, headerWidth * 0.03));
    const left =
      (difficultyLevel != null ? difficultyBadgeWidth : 0) +
      (turnGlyphEntries?.length ? patternWidth + patternGap : 0);
    const right =
      (loopComponents ? loopBadgeWidth : 0) +
      (reversalGlyph ? patternWidth + patternGap : 0);
    // Keep the word at its intended size. Dense metadata yields first.
    const wordWidth =
      wordEmWidth *
      (presentation === "chrome"
        ? 28
        : Math.min(28, Math.max(10, headerWidth * 0.06)));
    return headerWidth - 2 * (Math.max(left, right) + edge + 10) >= wordWidth;
  });
  const showTurnGlyph = $derived(patternsFit && !!turnGlyphEntries?.length);
  const showReversalGlyph = $derived(patternsFit && !!reversalGlyph);
  const turnPatternLabel = $derived(
    t("viewer_ui_turn_pattern_label", {
      pattern: turnGlyphEntries ? deriveTurnLabel(turnGlyphEntries) : "",
    })
  );
  const reversalPatternLabel = $derived(
    reversalGlyph
      ? t("viewer_ui_reversal_pattern_label", {
          pattern: reversalGlyph.sequence.slice(0, reversalGlyph.period),
        })
      : ""
  );
  const leftIndicatorWidth = $derived(
    (difficultyLevel != null ? difficultyBadgeWidth : 0) +
      (showTurnGlyph ? (turnGlyphWidth || patternWidth) + patternGap : 0)
  );
  const rightIndicatorWidth = $derived(
    (loopComponents ? loopBadgeWidth : 0) +
      (showReversalGlyph
        ? (reversalGlyphWidth || patternWidth) + patternGap
        : 0)
  );
  const loopIconSize = $derived(
    presentation === "chrome"
      ? 20
      : Math.round(Math.min(20, Math.max(13, headerWidth * 0.062)))
  );

  const neededBaseLetters = $derived.by(() => [
    ...new Set(
      displayUnits.flatMap((unit) =>
        unit.kind === "letter"
          ? [
              isDashLetter(unit.letter)
                ? getBaseLetter(unit.letter)
                : unit.letter,
            ]
          : []
      )
    ),
  ]);

  // The global glyph warmup runs while the browser is idle. Playback can
  // start first, so load this header's letters immediately and repaint when
  // the shared, non-reactive cache receives them.
  $effect(() => {
    if (!cache) return;
    const missing = neededBaseLetters.filter(
      (letter) => letter && !cache.getGlyphDataUrl(letter)
    );
    if (missing.length === 0) return;

    cache.loadGlyphsByLetter(missing).then(() => {
      glyphLoadVersion++;
    });
  });

  /**
   * Active letter index with wrapping for circular sequences (0-indexed).
   * With compressed segments, the step number walks the EXPANDED word
   * (each segment spans tokens.length × repeat steps) and maps back to the
   * segment's displayed tokens, so the highlight cycles within the pattern.
   */
  const activeLetterIndex = $derived.by(() => {
    if (!hasActiveHighlighting) return -1;
    if (compressedSegments) {
      const total = compressedSegments.reduce(
        (n, s) => n + s.tokens.length * s.repeat,
        0
      );
      if (total === 0) return -1;
      let s0 = (activeStepNumber! - 1) % total;
      let offset = 0;
      for (const seg of compressedSegments) {
        const span = seg.tokens.length * seg.repeat;
        if (s0 < span) return offset + (s0 % seg.tokens.length);
        s0 -= span;
        offset += seg.tokens.length;
      }
      return -1;
    }
    if (parsedLetters.length === 0) return -1;
    // activeStepNumber is 1-indexed, modulo to wrap around
    return (activeStepNumber! - 1) % parsedLetters.length;
  });

  // The glyphs dim and light on the same gate as the letters, so while a new
  // word is entering all three sit fully lit together. Each glyph wraps the
  // step by its own period, not by the word's compression.
  const glyphsHighlight = $derived(
    hasActiveHighlighting && animationPhase === "idle"
  );
  const turnGlyphColumn = $derived(
    glyphsHighlight && turnGlyphEntries
      ? activeGlyphColumn(activeStepNumber, turnGlyphEntries.length)
      : null
  );
  const reversalGlyphColumn = $derived(
    glyphsHighlight && reversalGlyph
      ? activeGlyphColumn(activeStepNumber, reversalGlyph.period)
      : null
  );
</script>

{#if visible && displayUnits.length > 0}
  <svelte:element
    this={presentation === "chrome" ? "span" : "div"}
    class="word-header"
    class:dark-mode={darkMode}
    class:chrome={presentation === "chrome"}
    class:align-start={align === "start"}
    data-controlled="true"
    bind:clientWidth={headerWidth}
    out:opaqueFade={{ duration: DURATION.normal, easing: cubicOut }}
  >
    {#if difficultyLevel != null}
      <div class="badge-wrapper" bind:clientWidth={difficultyBadgeWidth}>
        <DifficultyBadge
          level={difficultyLevel}
          size="var(--badge-size)"
          fontSize="var(--badge-font)"
        />
      </div>
    {/if}

    {#if showTurnGlyph && turnGlyphEntries}
      <div
        class="pattern-glyph turn-pattern"
        bind:clientWidth={turnGlyphWidth}
        style:left="calc(clamp(6px, 3cqw, 12px) + {difficultyLevel != null
          ? difficultyBadgeWidth + patternGap
          : 0}px)"
        role="img"
        aria-label={turnPatternLabel}
        title={turnPatternLabel}
      >
        <TurnPatternGlyph
          entries={turnGlyphEntries}
          activeIndex={turnGlyphColumn}
        />
      </div>
    {/if}
    {#if showReversalGlyph && reversalGlyph}
      <div
        class="pattern-glyph reversal-pattern"
        bind:clientWidth={reversalGlyphWidth}
        style:right="calc(clamp(6px, 3cqw, 12px) + {loopComponents
          ? loopBadgeWidth + patternGap
          : 0}px)"
        role="img"
        aria-label={reversalPatternLabel}
        title={reversalPatternLabel}
      >
        <ReversalPatternGlyph
          {...reversalGlyph}
          maxWidthCqi={10}
          activeIndex={reversalGlyphColumn}
        />
      </div>
    {/if}

    <!-- `--word-em` lets the CSS shrink the WHOLE word to fit rather than letting
         flex squeeze the glyphs individually. See .word-text. -->
    <span
      class="word-text"
      class:word-hidden={!showWord}
      aria-hidden={showWord ? undefined : "true"}
      style="--word-em: {wordEmWidth.toFixed(
        2
      )}; --badge-left: {leftIndicatorWidth}px; --badge-right: {rightIndicatorWidth}px; --badge-left-on: {difficultyLevel !=
        null || showTurnGlyph
        ? 1
        : 0}; --badge-right-on: {loopComponents || showReversalGlyph
        ? 1
        : 0}; --brace-scale: {SKEW_BRACE_FONT_SCALE}; --brace-drop: {BRACE_DROP}"
    >
      {#if hasActiveHighlighting && displayUnits.length > 0 && animationPhase === "idle"}
        {#each displayUnits as unit, index (index)}
          {#if unit.kind === "dot"}
            <span class="group-dot"></span>
          {:else if unit.kind === "brace"}
            <span class="skew-brace"
              >{#if unit.side === "open"}&#123;{:else}&#125;{/if}</span
            >
          {:else}
            {@const url = getGlyphUrl(unit.letter)}
            <span
              class="letter"
              class:active={activeLetterIndex === unit.letterIdx}
            >
              {#if url}
                <img
                  src={url}
                  alt={unit.letter}
                  class="glyph-img"
                  class:alpha-baseline={isAlphaGlyph(unit.letter)}
                  draggable="false"
                />
                {#if isDashLetter(unit.letter)}<span class="dash-bar"
                  ></span>{/if}
              {:else}{unit.letter}{/if}
            </span>
          {/if}
        {/each}
      {:else}
        {#each displayUnits as unit, index (index)}
          {#if unit.kind === "dot"}
            <span
              class="group-dot animated"
              class:entering={animationPhase === "entering"}
              class:exiting={animationPhase === "exiting"}
              class:visible={animationPhase === "idle"}
              style="--letter-index: {index}; --total-letters: {displayUnits.length}; --reverse-index: {displayUnits.length -
                1 -
                index}"
            ></span>
          {:else if unit.kind === "brace"}
            <span
              class="skew-brace animated"
              class:entering={animationPhase === "entering"}
              class:exiting={animationPhase === "exiting"}
              class:visible={animationPhase === "idle"}
              style="--letter-index: {index}; --total-letters: {displayUnits.length}; --reverse-index: {displayUnits.length -
                1 -
                index}"
              >{#if unit.side === "open"}&#123;{:else}&#125;{/if}</span
            >
          {:else}
            {@const url = getGlyphUrl(unit.letter)}
            <span
              class="letter animated"
              class:entering={animationPhase === "entering"}
              class:exiting={animationPhase === "exiting"}
              class:visible={animationPhase === "idle"}
              style="--letter-index: {index}; --total-letters: {displayUnits.length}; --reverse-index: {displayUnits.length -
                1 -
                index}"
            >
              {#if url}
                <img
                  src={url}
                  alt={unit.letter}
                  class="glyph-img"
                  class:alpha-baseline={isAlphaGlyph(unit.letter)}
                  draggable="false"
                />
                {#if isDashLetter(unit.letter)}<span class="dash-bar"
                  ></span>{/if}
              {:else}{unit.letter}{/if}
            </span>
          {/if}
        {/each}
      {/if}
    </span>

    {#if loopComponents}
      <div class="loop-icon-badge" bind:clientWidth={loopBadgeWidth}>
        <LOOPIconStrip
          activeComponents={loopComponents}
          {rotationPeriod}
          {inversionPeriod}
          {reflectionAxis}
          overlayComponents={overlayComponents ?? undefined}
          size={loopIconSize}
          {darkMode}
          showFreeformWhenEmpty={false}
        />
      </div>
    {/if}
  </svelte:element>
{/if}

<style>
  /* Full-width header attached to canvas (matches image export style) */
  .word-header {
    /*
      Be the box this header's own `cqw` measures.

      Every `cqw` below — the type size, the padding, the badge insets — was
      written to mean "a share of this header". Without a container declared here
      they resolved against the nearest ancestor that happened to declare one,
      which on a profile tile is `.stage`: a 338px tile asked a 677px box how big
      to be, got twice the answer, and the word overflowed. Deeper into an
      AnimatorCanvas or a landing hero it resolved somewhere else again, so the
      header was never sized to itself anywhere.
    */
    container-type: inline-size;

    /* The level badge and the LOOP strip scale with the header, like the baked
       card header's, down to a floor that still reads. */
    --badge-size: clamp(16px, 7cqw, 34px);
    --badge-font: clamp(9px, 4cqw, 18px);

    width: 100%;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    flex-shrink: 0;
    background: var(--theme-panel-bg, rgb(240, 240, 240));
    border-bottom: 1px solid var(--theme-stroke, rgba(0, 0, 0, 0.08));
    /* Smooth transition synced with canvas background (var(--duration-fast)) */
    transition:
      background var(--duration-fast) var(--ease-standard-out),
      border-color var(--duration-fast) var(--ease-standard-out);
  }

  .badge-wrapper {
    position: absolute;
    left: clamp(6px, 3cqw, 12px);
    top: 50%;
    transform: translateY(-50%);
  }

  .loop-icon-badge {
    position: absolute;
    right: clamp(6px, 3cqw, 12px);
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    /* No box behind the icons: they sit on the header itself, like the level
       badge on the other side. */
    height: var(--badge-size);
  }

  .pattern-glyph {
    --glyph-unit: calc(var(--badge-size) / 6);
    --glyph-muted: #6b7280;
    /* Resting beat columns stay fainter than the lit one but readable. The
       letters' 0.2 is right for big white glyphs; thin coloured bars nearly
       vanish at it (Austen picked 0.35, 2026-10-26). */
    --glyph-rest-opacity: 0.35;
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    /* Sized to the glyph it draws, so `patternGap` is the visible distance to
       the badge on both sides; a one-column reversal pattern no longer floats
       in the middle of a 10-unit box. Both glyphs size their marks from
       --glyph-unit and their own props, never from this box, so the cap only
       bounds them. */
    width: fit-content;
    max-width: calc(var(--glyph-unit) * 10);
    height: var(--badge-size);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .turn-pattern {
    align-items: flex-end;
  }

  .word-header.dark-mode .pattern-glyph {
    --glyph-muted: #9ca3af;
  }

  .word-text.word-hidden {
    visibility: hidden;
  }

  .word-text {
    display: flex;
    /* A TKA word reads left to right in every language. Without this an
       Arabic page lays the letters out right to left, so CΨΩX showed as XΩΨC. */
    direction: ltr;
    align-items: center;
    /* `safe` so that if a word ever does outgrow its box it clips at the end
       rather than losing its first letter on the left. */
    justify-content: safe center;
    gap: 0.08em;

    /* Clear space the word keeps from each badge: its edge offset, its
       measured width, and a breathing gap. Zero on a side with no badge, so a
       header without badges (the viewer chrome) gives the word its full width. */
    --badge-gap: calc(clamp(6px, 3cqw, 12px) + clamp(4px, 2.5cqw, 10px));
    --inset-left: calc(
      var(--badge-left, 0px) + var(--badge-gap) * var(--badge-left-on, 0)
    );
    --inset-right: calc(
      var(--badge-right, 0px) + var(--badge-gap) * var(--badge-right-on, 0)
    );
    /* The width the word may use, between the two badge zones. The box sits
       exactly there, so the word centers in the free room rather than under
       the header's midpoint, where the wider badge would overlap it. */
    --word-room: calc(100cqw - var(--inset-left) - var(--inset-right));
    width: max(var(--word-room), 0px);
    margin-left: var(--inset-left);
    margin-right: var(--inset-right);

    /* A word with room to spare still centers under the header's midpoint,
       like the baked card header; it only slides toward the narrower badge by
       as much as it needs. `1em` here is this word's fitted size, so the slack
       is the free width either side of the word inside the room. */
    --word-width: calc(var(--word-em, 1) * 1em);
    --word-slack: max(calc((var(--word-room) - var(--word-width)) / 2), 0px);
    --center-shift: calc((var(--inset-right) - var(--inset-left)) / 2);
    translate: clamp(
        calc(-1 * var(--word-slack)),
        var(--center-shift),
        var(--word-slack)
      )
      0;

    /*
      Two bounds, and the smaller wins.

      The first is the design size. The second is what actually FITS: `--word-em`
      is this word's width in `em`, summed per unit in the script above, and the
      room is the header less the badge zones on both sides — so the largest em
      that fits is `--word-room / --word-em`. The floor sits at 10px rather than
      12 because a 15-unit title in a 160px archive tile cannot fit above that.

      Without that second bound a long word overflowed, and because these letters
      are flex items they absorbed it by SHRINKING — every glyph kept its 28px
      height while its box was squeezed to a sliver. Measured on a 12-unit title:
      `W-` (a 120×100 glyph) and `Θ-` (79×100) both rendered 21.8px wide, and O,
      Y, E, Z, D collapsed to 0. On another, 65×100 glyphs came out 5.6px. That is
      the mangling — not a font problem, a layout one. The whole word now scales
      down together and every glyph keeps its own aspect ratio.
    */
    font-size: min(
      clamp(10px, 6cqw, 28px),
      calc(var(--word-room) / max(var(--word-em, 1), 1))
    );

    /* Belt to the braces above: with the fit-to-width font size the word should
       never exceed its box, but a wildly narrow container must clip rather than
       crush. */
    box-sizing: content-box;
    overflow: hidden;
    white-space: nowrap;

    /* The image path is exactly 1em tall; the FONT fallback path (a cache miss,
       and the "..." truncation marker) inherits a normal line-height and came out
       42px against the images' 28px, making the header taller than its
       neighbours in a row of tiles. */
    line-height: 1;

    /* Vertical only: the horizontal room is governed by the insets above. */
    padding: clamp(6px, 3cqw, 12px) 0;
  }

  .word-header.dark-mode {
    background: var(--theme-panel-bg, rgb(15, 15, 20));
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }

  /* Viewer chrome uses the same glyph loading, compression, entrance motion,
     and active-letter treatment without bringing the canvas band along. */
  .word-header.chrome,
  .word-header.chrome.dark-mode {
    --badge-size: clamp(24px, 7cqw, 34px);
    --badge-font: clamp(12px, 4cqw, 18px);
    /* A host short of height lowers --word-size (Fuse on a phone). */
    min-height: var(--word-size, 28px);
    background: transparent;
    border-bottom: 0;
  }

  .word-header.chrome .word-text {
    padding: 0;
    font-size: min(
      clamp(18px, 40cqw, var(--word-size, 28px)),
      calc(var(--word-room) / max(var(--word-em, 1), 1))
    );
  }

  .word-header.align-start .word-text {
    justify-content: flex-start;
  }

  .word-header.chrome .pattern-glyph {
    --glyph-unit: calc(20px / 6);
    height: 20px;
  }

  :global(:root.dark) .word-header:not([data-controlled]) {
    background: var(--theme-panel-bg, rgb(15, 15, 20));
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }

  .glyph-img {
    height: 1em;
    width: auto;
    display: block;
    /* Hold the glyph's own aspect ratio. `width: auto` alone does not survive
       being a flex item in a container that is out of room — the default
       `flex-shrink: 1` overrides it and squashes the box. */
    flex-shrink: 0;
  }

  .glyph-img.alpha-baseline {
    transform: translateY(10%);
  }

  .word-header.dark-mode .glyph-img,
  :global(:root.dark) .word-header:not([data-controlled]) .glyph-img {
    filter: invert(0.9);
  }

  .dash-bar {
    display: inline-block;
    height: 0.2em;
    width: 0.7em;
    background: currentColor;
    border-radius: 9999px;
    flex-shrink: 0;
  }

  .letter {
    display: inline-flex;
    align-items: center;
    gap: 0.08em;
    /* Never absorb the parent's overflow. `.dash-bar` and `.group-dot` already
       declared this; the letters themselves — the things most visibly damaged by
       it — did not. */
    flex-shrink: 0;
    font-family: "TKA Letters", var(--font-sans, sans-serif);
    font-feature-settings:
      "liga" 1,
      "dlig" 1;
    font-weight: normal;
    opacity: 0.2;
    /* Opacity only. Tweening `filter` meant a drop-shadow blur convolution per
       letter per frame, and this header re-marks its active letter on every
       step of playback — the most frequently restyled text on the page. The
       glow now snaps in with the opacity ramp: one raster per state change
       instead of one per frame. */
    transition: opacity var(--duration-fast) var(--ease-standard);
  }

  .letter.active {
    opacity: 1;
    filter: drop-shadow(0 0 10px rgba(255, 255, 255, 0.3));
  }

  /* Segment separator for compressed words (BΦ- · AΦ-). Matches TKAWordGlyph. */
  .group-dot {
    display: inline-block;
    width: 0.15em;
    height: 0.15em;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.4;
    margin: 0 0.1em;
    flex-shrink: 0;
  }

  /* Skew-span braces: notation around a run of skewed-frame letters, drawn as
     text because no glyph image exists for them. They take the pictograph's
     brace-to-letter ratio (SkewBraces.svelte, via --brace-scale) so they read
     as brackets around the letters instead of as two more, smaller letters.
     The box is held to the letters' 1em so the taller glyph overflows evenly
     rather than growing the header. Centring the box centres the font's
     ascent+descent, not the brace's ink, so the brace is raised by the
     measured difference (--brace-drop, in brace em). During playback they
     rest at the group-dot's weight: structure, not a beat. */
  .skew-brace {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    position: relative;
    top: calc(-1em * var(--brace-drop, 0));
    height: calc(1em / var(--brace-scale, 1));
    overflow: visible;
    font-family:
      system-ui,
      -apple-system,
      "Segoe UI",
      sans-serif;
    font-size: calc(var(--brace-scale, 1) * 1em);
    font-weight: 500;
    line-height: 1;
    opacity: 0.4;
    transition: opacity var(--duration-fast) var(--ease-standard);
  }

  .letter.animated,
  .group-dot.animated,
  .skew-brace.animated {
    opacity: 0;
    transform: translateY(8px) scale(0.8);
  }

  .letter.animated {
    display: inline-flex;
  }

  .letter.animated.entering,
  .group-dot.animated.entering,
  .skew-brace.animated.entering {
    animation: letterEnter var(--duration-emphasis) var(--ease-spring) forwards;
    animation-delay: calc(
      var(--letter-index) *
        (var(--duration-fast) / max(var(--total-letters), 4))
    );
  }

  .letter.animated.exiting,
  .group-dot.animated.exiting,
  .skew-brace.animated.exiting {
    opacity: 1;
    transform: translateY(0) scale(1);
    animation: letterExit var(--duration-normal) var(--ease-standard-in)
      forwards;
    animation-delay: calc(
      var(--letter-index) *
        (var(--duration-instant) / max(var(--total-letters), 4))
    );
  }

  .letter.animated.visible,
  .group-dot.animated.visible,
  .skew-brace.animated.visible {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  /* The dot rests at 0.4 opacity, so its enter/exit keyframes target that
     instead of letterEnter/letterExit's fill-forwards opacity of 1. */
  .group-dot.animated.entering {
    animation-name: dotEnter;
  }

  .group-dot.animated.exiting {
    opacity: 0.4;
    animation-name: dotExit;
  }

  .group-dot.animated.visible {
    opacity: 0.4;
  }

  @keyframes dotEnter {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.8);
    }
    to {
      opacity: 0.4;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes dotExit {
    from {
      opacity: 0.4;
      transform: translateY(0) scale(1);
    }
    to {
      opacity: 0;
      transform: translateY(-6px) scale(0.85);
    }
  }

  @keyframes letterEnter {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.8);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes letterExit {
    from {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
    to {
      opacity: 0;
      transform: translateY(-6px) scale(0.85);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .letter.animated,
    .letter.animated.entering,
    .letter.animated.exiting,
    .letter.animated.visible {
      animation: none;
      opacity: 1;
      transform: none;
    }

    .group-dot.animated,
    .group-dot.animated.entering,
    .group-dot.animated.exiting,
    .group-dot.animated.visible {
      animation: none;
      opacity: 0.4;
      transform: none;
    }
  }
</style>
