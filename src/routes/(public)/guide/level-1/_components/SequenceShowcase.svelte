<script lang="ts">
  /**
   * The single way the guide flow view presents a word sequence: a banner -
   * square live animation canvas on the LEFT, the section's text on the right -
   * with the sequence's steps unrolled beneath as one full-width GuideStepStrip.
   * Spec: docs/superpowers/specs/2026-07-16-sequence-showcase-design.md.
   *
   * DOM order is text-then-canvas (prose first for SSR/readers); the canvas sits
   * visually left via row-reverse. The strip is always prerendered (crawlable);
   * only the animation is browser-gated and LAZY-MOUNTED - the player mounts
   * within one screen of the viewport and unmounts a screen away, so a page of
   * many showcases only runs the players near the reader (the player warns about
   * stacking 100+). The reserved square keeps mount/unmount from shifting layout.
   * The gold ring (the sequence viewer's playback recipe) marks the canvas while
   * it's in frame.
   */
  import { onMount } from "svelte";
  import { browser } from "$app/env";
  import InlineAnimationPlayer from "#lib/features/browse/sequences/display/components/media-viewer/InlineAnimationPlayer.svelte";
  import GuideStepStrip from "./GuideStepStrip.svelte";
  import GuidePictograph from "./GuidePictograph.svelte";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { describePictograph } from "#lib/shared/pictograph/shared/domain/utils/pictograph-description.js";
  import { stripToSequence } from "../_data/guide-sequence-adapter";
  import { beatsWithoutStart, wordStackBeats } from "../_data/word-stack";
  import {
    AnimationVisibilityStateManager,
    getAnimationVisibilityManager,
  } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { guideTurnDisplayWord } from "../_data/guide-turn-display-word";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type { TrailSettings } from "#lib/shared/animation-engine/domain/types/trail-types.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import type {
    PictographRender,
    PoolEntry,
  } from "../_data/guide-content-blocks";
  import type { Snippet } from "svelte";
  import FigureCardControls from "./FigureCardControls.svelte";
  import { figureCardBpm } from "./guide-half-speed.svelte";
  import type { FigureRowTurns } from "./figure-row-turns.svelte";
  import type { FigureCues } from "../_data/guide-content-blocks";
  import type { InlinePlayerControls } from "#lib/features/browse/sequences/display/components/media-viewer/inline-player-controls";
  import {
    DEFAULT_TRAIL_SETTINGS,
    TrailMode,
  } from "#lib/shared/animation-engine/domain/types/trail-types.js";

  let {
    sequence,
    items,
    numbered = false,
    render,
    picTheme = "light",
    bpm = 60,
    variant = "feature",
    pool,
    text,
    strip,
    trail = null,
    loop = false,
    onStepChange,
    canvasLetter = true,
    visibility,
    stripBeside = false,
    stripUnder = false,
    stripMinCell,
    exampleLine,
    cardBeside = false,
    cues = null,
    thumbRingOn,
    turns = null,
  }: {
    /** Playable sequence for the animation canvas (the DEFAULT / entry-0 example). */
    sequence: SequenceData;
    /** The same sequence's pictographs, in reading order, for the step strip. */
    items: PictographData[];
    /** Number the strip cells with the pictograph's own Start / 1..N. */
    numbered?: boolean;
    render?: PictographRender;
    picTheme?: "light" | "dark";
    bpm?: number;
    /**
     * Shape by content density:
     * - "feature": real section prose in the text slot → banner (canvas left,
     *   text column right) with the strip full-width beneath.
     * - "compact": caption-only text → one tight band that hugs its content:
     *   smaller canvas left, label + strip stacked right. A caption-sized label
     *   in the feature banner's text column leaves a void of empty space.
     * - "pair": one motion that a single pictograph draws whole → the text on
     *   top, then two equal squares: the live canvas and `items[0]`. The reader
     *   watches the motion beside its notation at the same size, with no strip
     *   of start and end poses the animation already shows. `pool` and `strip`
     *   do not apply.
     * - "card": the figure card (2026-11-11). One frame: the canvas on top and
     *   its strip under it at the same width, Start and the steps in one row
     *   of square cells, so a two-step strip makes a card 2 wide by 3 tall.
     *   The text sits over it, or beside it with `cardBeside`. The card holds
     *   one size on every screen of a window: a share of the fit box's height
     *   (--fit-area-h, GuideFitBox). It reads --fit only so a screen whose
     *   words cannot break smaller may draw it a little smaller. `pool` and `strip` do
     *   not apply.
     */
    variant?: "feature" | "compact" | "pair" | "card";
    /**
     * Refreshable example pool. `pool[0]` is the DEFAULT (this component's
     * `sequence`/`items` props - the print example that prerenders). The reader
     * cycles to `pool[1..N]` client-side; each entry carries its own prose. Omit
     * → behaviour is byte-identical to a single frozen example.
     */
    pool?: PoolEntry[];
    /** The text slot: heading + prose (feature) or word + caption (compact). */
    text?: Snippet;
    /**
     * Override for the strip: when provided, renders in place of the internal
     * GuideStepStrip in BOTH variants (e.g. level-2's TurnStrip breakdown -
     * start/halfway/end/combined - rather than a plain pictograph row). The
     * canvas still plays `sequence`; the override is presentation-only for the
     * strip slot. Pool cycling is unsupported with a strip override (the pool
     * exists to refresh GuideStepStrip's own items - a fixed strip snippet has
     * no per-entry variant to cycle to) - if both are passed, `pool` is ignored.
     */
    strip?: Snippet<[number]>;
    /**
     * A trail for the canvas (e.g. hand tracking that draws a path as the
     * hand travels). Omitted → the player's own trail settings, as before.
     */
    trail?: TrailSettings | null;
    /**
     * Keep playing instead of playing once. A circular sequence wraps from
     * its last beat straight to beat 1, so the start pose shows only on the
     * first pass. Omitted → the single play the guide pages use.
     */
    loop?: boolean;
    /**
     * The player's live 1-based fractional beat, for a host whose text
     * follows the playing beat (0 while the start pose shows).
     */
    onStepChange?: (step: number) => void;
    /**
     * Draw the step's letter on the canvas. A page whose strips hide letters
     * (`render.showTKA: false`) and plays props passes false so the canvas
     * matches; hand renders never draw one. Omitted → the letter shows.
     */
    canvasLetter?: boolean;
    /**
     * The player's own display settings, e.g. to show the element glyphs.
     * Omitted → the visitor's shared settings.
     */
    visibility?: AnimationVisibilityStateManager;
    /**
     * Feature variant on a wide screen: the strip sits under the text, beside
     * the canvas, instead of full width beneath both. A one-screen guide page
     * uses it so the square and the steps share the height (GuideScreens).
     */
    stripBeside?: boolean;
    /**
     * With `stripBeside`: keep the one-screen strip sizes but run the strip
     * full width under the canvas and text, for a text column already full of
     * controls. Omitted → the strip sits beside on a wide screen.
     */
    stripUnder?: boolean;
    /**
     * With `stripBeside`: the smallest a step may draw before its strip wraps
     * to another row. Omitted → the sizes below.
     */
    stripMinCell?: number;
    /**
     * Draws the current pool example's line (for a page whose words can be
     * edited in place); gets the example's index. The pool's `proseHtml` still
     * reserves the height and fills the screen-reader text. Omitted → the
     * plain `proseHtml`.
     */
    exampleLine?: Snippet<[number]>;
    /** Card variant: the text beside the card instead of over it. The page
        decides from the window's room (screenRoom's cardBeside), so its
        cut and this layout agree. */
    cardBeside?: boolean;
    /** Card variant: teaching marks on the canvas (ghosts, hand path, thumb
        ring) and the Replay / ½× row under it. Omitted: as before. */
    cues?: FigureCues | null;
    /** Overrides `cues.thumbRing` (a question's answer reveals it). */
    thumbRingOn?: boolean;
    /** Card variant: the row this card plays in turn with, and its place in
        it. The row starts the opening play in place of the card's autoplay. */
    turns?: { row: FigureRowTurns; index: number } | null;
  } = $props();

  // Cue cards: the hand path is the one line, so the default trail is off.
  const CUE_TRAIL = { ...DEFAULT_TRAIL_SETTINGS, mode: TrailMode.OFF };
  const motionCues = $derived(
    cues && (cues.ghosts || cues.handPath || cues.thumbRing || thumbRingOn)
      ? {
          ghosts: !!cues.ghosts,
          handPath: !!cues.handPath,
          thumbRing: thumbRingOn ?? !!cues.thumbRing,
        }
      : null
  );
  const playerTrail = $derived(motionCues?.handPath ? CUE_TRAIL : trail);
  const playerBpm = $derived(cues?.controls ? figureCardBpm(bpm) : bpm);
  let controls: InlinePlayerControls | null = null;
  let playerReady = $state(false);
  function handlePlayerReady() {
    playerReady = true;
    if (!controls) return;
    if (turns) turns.row.ready(turns.index, controls);
    // A cue card that will not play by itself rests on its end pose, where
    // its marks show the whole motion.
    else if (reducedMotion && motionCues) controls.restAtEnd();
  }
  const dimmed = $derived(
    turns ? (turns.row.dimmed[turns.index] ?? false) : false
  );

  // The word screen: a start pose plus four steps, in the compact shape, with
  // no strip of its own and no pool, stacks the player over its four beats
  // (the start pose is the player's own hold before it plays). Anything else
  // keeps the band it had.
  // A short phone shows the same word as a card; its row drops the Start tile
  // the same way, so four beats get the width five did.
  const stackBeats = $derived(
    variant === "compact" && !strip && !(pool && pool.length > 1)
      ? wordStackBeats(items)
      : null
  );
  // A Guide player draws only the figure: no timing and direction badge in
  // the corner (the strip under it already carries the steps). The visitor's
  // other display settings carry over. Made once, up front: a manager cannot
  // be built while rendering.
  const sharedVisibility = getAnimationVisibilityManager();
  const guideVisibility = (() => {
    const m = new AnimationVisibilityStateManager({ ephemeral: true });
    m.replaceAll({ ...sharedVisibility.snapshot(), elementalGlyph: false });
    m.setMotionPolicySource(sharedVisibility);
    return m;
  })();

  const propType = $derived(render?.propType ?? PropType.HAND);
  // The text alternative names only what the strip draws: no letter when the
  // letter glyph is hidden.
  const describe = (p: PictographData) =>
    describePictograph(render?.showTKA === false ? { ...p, letter: null } : p);

  // Index is CLIENT state (default 0), so entries 1+ never render server-side -
  // only the default example's strip prerenders (the SEO / page-weight split).
  // A `strip` override disables the pool (see the prop doc above).
  let exampleIndex = $state(0);
  const effectivePool = $derived(
    strip || variant === "pair" ? undefined : pool
  );
  const hasPool = $derived(!!effectivePool && effectivePool.length > 1);
  const total = $derived(effectivePool?.length ?? 1);
  const entry = $derived(effectivePool?.[exampleIndex]);
  // Current strip: the pool entry's items, or the plain `items` prop.
  const curItems = $derived(entry ? entry.items : items);
  const cardBeats = $derived(
    variant === "card" && !turns && !strip
      ? beatsWithoutStart(curItems)
      : curItems
  );
  // Current playable sequence: entry 0 reuses the SSR'd `sequence` prop
  // (byte-identical); entries 1+ build lazily via the same path FlowFrame uses.
  // $derived memoises, so this only rebuilds when the index changes (on cycle),
  // giving the player a referentially-stable sequence between cycles.
  const curSequence = $derived(
    entry && exampleIndex > 0
      ? stripToSequence(entry.items as unknown as StepData[], {
          word: entry.word,
          name: entry.word,
        })
      : sequence
  );

  function nextExample() {
    if (!pool || pool.length < 2) return;
    exampleIndex = (exampleIndex + 1) % pool.length;
  }

  let rootEl: HTMLElement | undefined = $state();

  // Compact band: it hugs its strip, so the strip can't learn from its own
  // width how much room it has - it would keep the grid it first chose when
  // the window widens. Measure the room here instead: the whole showcase,
  // less the canvas and the band's gap when they sit side by side.
  let showcaseW = $state(0);
  let compactCanvasW = $state(0);
  let wordsH = $state(0);
  let bandEl: HTMLElement | undefined = $state();
  const stripRoom = $derived.by(() => {
    if (!bandEl || !showcaseW) return undefined;
    const style = getComputedStyle(bandEl);
    if (style.flexDirection === "column") return showcaseW;
    return showcaseW - compactCanvasW - (parseFloat(style.columnGap) || 0);
  });
  // Wide enough that canvas | (text over strip) leaves the strip room for
  // readable steps; narrower, the strip runs full width beneath.
  const STRIP_BESIDE_MIN_W = 900;
  const beside = $derived(
    stripBeside && !stripUnder && showcaseW >= STRIP_BESIDE_MIN_W
  );
  // One-screen pages: steps stay in one row on a phone and grow on 4K.
  // Beside the canvas the strip has height to spare, so its steps wrap to a
  // second row before they shrink under a readable size. A long strip under
  // the canvas (a 16-count on a phone) takes smaller steps in two rows, so
  // the canvas, the strip and the words still share one screen.
  const LONG_STRIP_STEPS = 9;
  const cellBounds = $derived(
    stripBeside
      ? {
          minCell:
            stripMinCell ??
            (beside ? 96 : curItems.length > LONG_STRIP_STEPS ? 42 : 60),
          maxCell: 300,
        }
      : {}
  );
  let near = $state(false);
  let inView = $state(false);

  // ── Loop etiquette (spec decision 3) ────────────────────────────────────
  // Play ONCE, the first time the canvas actually scrolls into view (not just
  // "near" — near only gates lazy-mount) — never on later re-scrolls, and
  // never at all under prefers-reduced-motion (static start pose + play badge
  // instead). `hasEnteredView` is sticky: it flips true once and stays there.
  let reducedMotion = $state(false);
  let hasEnteredView = $state(false);
  $effect(() => {
    if (inView && !hasEnteredView) hasEnteredView = true;
  });
  const shouldAutoPlay = $derived(!reducedMotion && hasEnteredView);
  $effect(() => {
    if (hasEnteredView) turns?.row.enterView();
  });

  // ── Playhead sync (spec decision 4 / ledger B1) ─────────────────────────
  // The live 1-based fractional beat from InlineAnimationPlayer.onStepChange,
  // converted to a 0..1 ratio across the whole sequence (same zero-based/
  // modulo-free shape as SequenceProgressBar's own `progress` derivation,
  // minus the loop-wrap modulo — single-play showcases never wrap) and to an
  // integer "beat N" (0 = start) for GuideStepStrip's per-cell highlight.
  let liveStep = $state(0);
  function handleStepChange(step: number) {
    liveStep = step;
    onStepChange?.(step);
  }
  const totalBeats = $derived(curSequence?.steps?.length ?? 0);
  const activeT = $derived.by(() => {
    if (totalBeats <= 0) return 0;
    const zeroBased = liveStep < 1 ? 0 : liveStep - 1;
    return Math.max(0, Math.min(1, zeroBased / totalBeats));
  });
  const activeBeat = $derived(liveStep < 1 ? 0 : Math.floor(liveStep));
  // A card in a play-in-turn row marks a cell only while it plays: a card
  // waiting its turn (or resting after) shows no "playing" ring.
  let cardPlaying = $state(false);
  const cardBeat = $derived(turns && !cardPlaying ? null : activeBeat);
  // A word longer than four beats keeps its cells readable: up to eight a
  // row, under a card as wide as the row needs, the player centred over it.
  const cardCols = $derived(Math.min(8, Math.max(1, cardBeats.length)));

  onMount(() => {
    if (typeof window !== "undefined" && "matchMedia" in window) {
      reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
    }
    const el = rootEl;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      near = true;
      inView = true;
      return;
    }
    // Mount/unmount gate - one screen of buffer each side (hysteresis so normal
    // scrolling doesn't churn the player).
    const nearIO = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) near = entry.isIntersecting;
      },
      { root: null, rootMargin: "100% 0px", threshold: 0 }
    );
    // Gold-ring gate - actual on-screen presence.
    const viewIO = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) inView = entry.isIntersecting;
      },
      { root: null, rootMargin: "0px", threshold: 0.15 }
    );
    nearIO.observe(el);
    viewIO.observe(el);
    return () => {
      nearIO.disconnect();
      viewIO.disconnect();
    };
  });
</script>

{#snippet player()}
  {#if browser && near}
    <!-- InlineAnimationPlayer reacts to sequence changes (its $effect reloads on
         id/word/name change), so cycling just hands it curSequence - no remount,
         no layout shift (the reserved square never moves). -->
    <InlineAnimationPlayer
      sequence={curSequence}
      displayWord={curSequence.word
        ? guideTurnDisplayWord(curSequence.word)
        : null}
      chrome="minimal"
      fill={true}
      autoPlay={turns ? false : shouldAutoPlay}
      externalBpm={playerBpm}
      leftPropType={propType}
      rightPropType={propType}
      scrubbable
      singlePlay={!loop}
      beatIndicators={false}
      trailSettingsOverride={playerTrail}
      {motionCues}
      onControlsRef={(c) => (controls = c)}
      onReady={handlePlayerReady}
      onPlayingChange={(playing) => {
        cardPlaying = playing;
        turns?.row.playingChange(turns.index, playing);
      }}
      hideTkaGlyph={!canvasLetter}
      hideStepNumbers
      visibilityManagerOverride={visibility ?? guideVisibility}
      onStepChange={handleStepChange}
    />
  {/if}
{/snippet}

<!-- The cycle affordance + the per-example prose (ghost-sizer stacked so the
     column reserves the tallest variant - zero layout shift on cycle). -->
{#snippet poolControls()}
  {#if hasPool}
    <div class="example-prose" aria-live="polite">
      <!-- Ghost sizers: every variant, hidden, reserve the tallest height. -->
      {#each pool ?? [] as e, i (i)}
        <p class="ex-ghost" aria-hidden="true">{e.proseHtml}</p>
      {/each}
      <!-- The live prose sits atop the sizers; its text changes on cycle and the
           aria-live region announces it. -->
      <p class="ex-live">
        {#if exampleLine}{@render exampleLine(exampleIndex)}{:else}{entry?.proseHtml}{/if}
      </p>
    </div>
    <div class="cycle">
      <button
        type="button"
        class="cycle-btn"
        onclick={nextExample}
        aria-label={entry?.loopLabel
          ? t("guide_show_another_loop_example", { loop: entry.loopLabel })
          : t("guide_show_another_example")}
      >
        {t("guide_topic_another_example")}
      </button>
    </div>
  {/if}
{/snippet}

{#snippet featureStrip()}
  {#if strip}
    {@render strip(activeT)}
  {:else if hasPool}
    <!-- Every pool entry has the same step count → the same strip height, so a
         keyed Crossfade swaps cleanly with zero layout shift (crossfade rule:
         cheap identical-height content, not the heavy no-remount path). -->
    <Crossfade key={exampleIndex} duration={DURATION.normal}>
      <GuideStepStrip
        items={curItems}
        {numbered}
        {render}
        {picTheme}
        {activeBeat}
        {...cellBounds}
      />
    </Crossfade>
  {:else}
    <GuideStepStrip
      {items}
      {numbered}
      {render}
      {picTheme}
      {activeBeat}
      {...cellBounds}
    />
  {/if}
{/snippet}

<section
  class="showcase"
  class:compact={variant === "compact"}
  class:pair={variant === "pair"}
  class:card={variant === "card"}
  class:has-strip={!!strip}
  bind:this={rootEl}
  bind:clientWidth={showcaseW}
>
  {#if variant === "card"}
    <!-- Text first in the DOM (prose before the figure for readers); beside,
         the card sits visually left. -->
    <div class="card-band" class:beside={cardBeside}>
      {#if text || hasPool}
        <div class="card-words">{@render text?.()}{@render poolControls()}</div>
      {/if}
      <div
        class="figure-card"
        class:in-view={inView}
        class:dimmed
        class:long={cardCols > 4}
        style:--cols={cardCols}
        style:--rows={Math.ceil(cardBeats.length / cardCols)}
      >
        <div class="canvas-box">
          {@render player()}
          {#if cues?.controls}
            <FigureCardControls
              disabled={!playerReady}
              onreplay={() => controls?.replay()}
            />
          {/if}
        </div>
        <GuideStepStrip
          items={cardBeats}
          {numbered}
          {render}
          {picTheme}
          activeBeat={cardBeat}
          fill
          fillCols={cardCols}
        />
      </div>
    </div>
  {:else if variant === "pair"}
    <!-- Text on top, then the canvas and the pictograph that draws the whole
         motion as two equal squares. -->
    <div class="pair-text">
      {@render text?.()}
    </div>
    <div class="pair-squares">
      <div class="canvas-box" class:in-view={inView}>
        {@render player()}
      </div>
      {#if items[0]}
        <div class="pair-still">
          <GuidePictograph
            data={items[0]}
            eager
            forceTheme={picTheme}
            {propType}
            showTKA={render?.showTKA ?? true}
            showPlacements={render?.showPlacements ?? false}
            showElemental={render?.showElemental ?? false}
            showReversals={render?.showReversals ?? false}
            showNonRadialPoints={render?.showNonRadialPoints ?? false}
          />
        </div>
      {/if}
    </div>
  {:else if stackBeats}
    <!-- The word screen: the player on top, its four beats in one row under
         it. No Start tile (the player holds the start pose) and no caption
         (the player's timing-and-direction mark). Any words the page wrote
         for the screen sit over the player. -->
    <div class="word-stack" style:--words-h="{wordsH ? wordsH + 8 : 0}px">
      <div class="word-words" bind:clientHeight={wordsH}>
        {@render text?.()}
      </div>
      <div class="canvas-box word-canvas" class:in-view={inView}>
        {@render player()}
      </div>
      <div class="word-strip">
        <GuideStepStrip
          items={stackBeats}
          {numbered}
          {render}
          {picTheme}
          {activeBeat}
          fill
        />
      </div>
    </div>
  {:else if variant === "compact"}
    <!-- One tight band: canvas | (label over strip). Hugs its content and
         centres - a caption-sized label gets no empty text column. -->
    <div class="compact-band" bind:this={bandEl}>
      <div
        class="canvas-box"
        class:in-view={inView}
        bind:clientWidth={compactCanvasW}
      >
        {@render player()}
      </div>
      <div class="compact-right">
        {#if strip}
          {@render strip(activeT)}
        {:else}
          <!-- The label rides in the strip's start ROW - beside the start box,
               filling the band the tab layout leaves free. -->
          <GuideStepStrip
            {items}
            {numbered}
            {render}
            {picTheme}
            startAside={text}
            {activeBeat}
            availableWidth={stripRoom}
            {...cellBounds}
          />
        {/if}
      </div>
    </div>
  {:else}
    <div class="banner" class:beside>
      <div class="banner-text">
        {@render text?.()}
        {@render poolControls()}
        {#if beside}{@render featureStrip()}{/if}
      </div>
      <div class="canvas-box" class:in-view={inView}>
        {@render player()}
      </div>
    </div>

    {#if !beside}{@render featureStrip()}{/if}
  {/if}

  <!-- Prerendered notation for crawlers + AT (standing rule: never drop it).
       The strip's own SSR aria-labels carry the same data; this block keeps the
       descriptions as continuous text. With a pool, ALL entries' descriptions +
       prose live here so the non-default examples stay crawlable even though
       only entry 0's strip renders visually server-side. -->
  <div class="sr-only">
    {#if hasPool}
      {#each pool ?? [] as e, ei (ei)}
        {#each e.items as pos, n (pos.id ?? `${ei}-${n}`)}
          <span>{describe(pos)}</span>
        {/each}
        <span>{e.proseHtml}</span>
      {/each}
    {:else}
      {#each items as pos, n (pos.id ?? n)}
        <span>{describe(pos)}</span>
      {/each}
    {/if}
  </div>
</section>

<style>
  .showcase {
    /* Its own inline-size container: the banner's stacking rules respond to the
       showcase's real width, wherever the host places it. Inline-size
       containment zeroes intrinsic width, so the showcase must fill its host
       (width: 100%) - a shrink-to-fit host collapses it to nothing. */
    container-type: inline-size;
    width: 100%;
    display: flex;
    flex-direction: column;
    /* The showcase's internal rhythm: banner ↔ strip. Deliberately TIGHTER than
       the space around the showcase (host margin-block), so canvas + text +
       strip read as one unit separated from the flow, not three strays. */
    gap: 0.85rem;
  }
  /* The strip is part of this unit - its standalone figure margins would stack
     on the gap above and double the space below. */
  .showcase :global(.guide-step-strip) {
    margin: 0;
  }

  /* Banner: canvas visually left (row-reverse; text is first in DOM), text
     column vertically centred against the square. */
  .banner {
    display: flex;
    flex-direction: row-reverse;
    align-items: center;
    gap: clamp(1.25rem, 4cqw, 2.5rem);
  }
  /* Strip beside the canvas: the text column carries the strip under the
     words, and both sit level with the square. */
  .banner.beside {
    align-items: stretch;
  }
  /* The square stays square when the text column runs taller than it. */
  /* Above the designed size (--fit > 1, a one-screen page with height to
     spare) the square may take up to half the band, so the room goes to the
     figure instead of empty bands above and below it (2026-11-07). At or
     below fit 1 it stays at its designed share. */
  .banner.beside .canvas-box {
    align-self: center;
    flex-basis: clamp(
      calc(260px * min(var(--fit, 1), 1)),
      clamp(40cqw, calc(40cqw * var(--fit, 1)), 50cqw),
      calc(380px * var(--fit, 1))
    );
  }
  .banner.beside .banner-text {
    justify-content: center;
    gap: 0.85rem;
  }
  .banner-text {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  /* Per-example prose: ghost-sizer grid-stack (no-layout-shift technique 1) -
     every variant occupies one grid cell so the column reserves the TALLEST,
     and cycling never resizes the text box or shoves the strip below. */
  .example-prose {
    display: grid;
    margin-top: 0.15rem;
  }
  .example-prose > .ex-ghost,
  .example-prose > .ex-live {
    grid-area: 1 / 1;
    margin: 0;
    font-family: "Cormorant Garamond", Georgia, serif;
    font-size: 1.2rem;
    font-weight: 500;
    line-height: 1.6;
    color: var(--ink, #1a1a1a);
    text-align: left;
  }
  .example-prose > .ex-ghost {
    visibility: hidden;
    pointer-events: none;
  }

  /* The cycle control reads as a button (clickables-look-like-buttons): a
     bordered, padded, hoverable control with a 44px touch target. Styled in the
     editorial ink palette so it sits in the print-adjacent guide, not the dark
     app chrome - a guide-local button, chosen over FilterChipBase mode="action"
     because that primitive paints with the app's --theme-* tokens (card-bg /
     stroke / text-on-accent) which the white editorial column doesn't set, so it
     renders as a washed-out invisible pill here. */
  .cycle {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    margin-top: 0.7rem;
  }
  /* The Guide's own ink button, the Back and Next pills' look. */
  .cycle-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    box-sizing: border-box;
    min-height: 44px;
    padding: 0.15em 1.1em;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 25%, transparent);
    border-radius: 999px;
    background: transparent;
    color: var(--ink, #1a1a1a);
    font-family: Inter, system-ui, sans-serif;
    font-size: 0.95rem;
    font-weight: 650;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background var(--duration-fast) var(--ease-standard);
  }
  @media (hover: hover) and (pointer: fine) {
    .cycle-btn:hover {
      background: color-mix(in oklab, var(--ink, #1a1a1a) 8%, transparent);
    }
  }
  .cycle-btn:focus-visible {
    outline: 2px solid
      color-mix(in srgb, var(--semantic-warning, #d4a017) 70%, transparent);
    outline-offset: 2px;
  }
  @container (max-width: 600px) {
    .example-prose > .ex-ghost,
    .example-prose > .ex-live {
      text-align: center;
    }
    .cycle {
      justify-content: center;
    }
  }

  /* Reserved square for the canvas - mounts/paints without shifting layout.
     Idle: quiet hairline. In frame: the sequence viewer's warm playback border.
     Pointed at: the full gold glow (one showcase lights at a time). */
  .canvas-box {
    position: relative;
    /* --fit: a one-screen guide page sizes its figures to the screen
       (GuideFitBox); everywhere else it is unset and these are the designed
       sizes. */
    flex: 0 0
      clamp(
        calc(230px * min(var(--fit, 1), 1)),
        clamp(34cqw, calc(34cqw * var(--fit, 1)), 46cqw),
        calc(330px * var(--fit, 1))
      );
    aspect-ratio: 1;
    border-radius: 14px;
    overflow: hidden;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 6%, transparent);
    border: 1.5px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 12%, transparent);
    transition:
      border-color var(--duration-emphasis) var(--ease-standard),
      box-shadow var(--duration-emphasis) var(--ease-standard);
  }
  .canvas-box.in-view {
    border-color: color-mix(in srgb, var(--semantic-warning) 42%, transparent);
  }
  @media (hover: hover) and (pointer: fine) {
    .canvas-box:hover {
      border-color: color-mix(
        in srgb,
        var(--semantic-warning) 85%,
        transparent
      );
      box-shadow:
        0 0 12px color-mix(in srgb, var(--semantic-warning) 38%, transparent),
        0 0 24px color-mix(in srgb, var(--semantic-warning) 16%, transparent);
    }
  }
  .canvas-box :global(.inline-animation-player) {
    width: 100%;
    height: 100%;
  }

  /* ── Compact: canvas | (label over strip), the band hugging its content and
     centred in the column. The canvas is smaller - it accompanies a labelled
     strip here rather than anchoring a prose section. */
  .compact-band {
    display: flex;
    align-items: center;
    gap: clamp(1rem, 3cqw, 2rem);
    width: fit-content;
    max-width: 100%;
    margin-inline: auto;
  }
  .compact .canvas-box {
    flex: 0 0
      clamp(
        calc(190px * min(var(--fit, 1), 1)),
        24cqw,
        calc(250px * var(--fit, 1))
      );
  }
  /* Strip-override compact (e.g. level-2's TurnStrip breakdown): the band
     fills the host and the strip column grows beside the canvas. fit-content
     sizing is impossible here - the strip is itself an inline-size container
     with zero intrinsic width, so hugging it collapses the whole band. */
  /* The animation on top and its breakdown under it, the same shape as a
     Level 1 figure card (2026-11-26, Austen: "animation on top and
     choreography on the bottom"). The canvas holds one size on every screen
     of a window (a share of the screen's height); only a screen whose words
     leave less room draws it smaller. */
  .compact.has-strip .compact-band {
    width: 100%;
    flex-direction: column;
    align-items: center;
    gap: clamp(0.5rem, 1.6vh, 1rem);
  }
  .compact.has-strip .canvas-box {
    flex: none;
    width: min(
      calc(var(--fit-area-h, 100vh) * 0.5),
      calc(320px * var(--fit, 1)),
      100%
    );
  }
  .compact.has-strip .compact-right {
    width: 100%;
    min-width: 0;
  }
  .compact-right {
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-width: 100%;
  }

  /* Narrow: stack - text (heading first), then the canvas centred at a capped
     width, then the strip below. */
  @container (max-width: 600px) {
    .banner {
      flex-direction: column;
      align-items: stretch;
      gap: 0.9rem;
    }
    /* A pool's words, button and player are the tallest stack there is. On a
       small window the button stands beside the small canvas, and wraps above
       it when the canvas has room to grow. The words take the height of the
       example showing, not the longest one: the fit box measures again when
       the example changes. */
    .example-prose > .ex-ghost {
      display: none;
    }
    .banner:has(.cycle) {
      flex-flow: row wrap;
      justify-content: center;
      align-items: center;
      gap: 0.5rem 0.75rem;
    }
    .banner:has(.cycle) .banner-text {
      display: contents;
    }
    .banner:has(.cycle) .banner-text > :global(*) {
      flex: 0 0 100%;
    }
    .banner:has(.cycle) .banner-text > .cycle {
      flex: 0 0 auto;
      flex-direction: column;
      gap: 0.25rem;
      margin-top: 0;
    }
    .banner:has(.cycle) .canvas-box {
      margin-inline: 0;
    }
    .canvas-box,
    .compact .canvas-box,
    .compact.has-strip .canvas-box {
      flex: none;
      width: min(100%, calc(20rem * var(--fit, 1)));
      margin-inline: auto;
    }
    .compact-band {
      flex-direction: column;
      align-items: stretch;
      width: 100%;
      gap: 0.9rem;
    }
  }

  /* Short landscape: a pool's heading, words, button and strip are taller than
     the window even with the figures at their smallest. The button moves under
     the canvas, level with the strip, and the words take the height of the
     example showing. */
  @media (max-height: 500px) {
    .example-prose > .ex-ghost {
      display: none;
    }
    .banner.beside:has(.cycle) {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 0.3rem clamp(1.25rem, 4cqw, 2.5rem);
      align-items: center;
    }
    .banner.beside:has(.cycle) .banner-text {
      display: contents;
    }
    .banner.beside:has(.cycle) .banner-text > :global(*) {
      grid-column: 2;
    }
    .banner.beside:has(.cycle) .canvas-box {
      grid-column: 1;
      grid-row: 1 / span 3;
      width: max(12rem, calc(380px * var(--fit, 1)));
    }
    .banner.beside:has(.cycle) .banner-text > .cycle {
      grid-column: 1;
      grid-row: 4;
      flex-direction: column;
      gap: 0.25rem;
      margin-top: 0;
    }
    .banner.beside:has(.cycle) .banner-text > :global(.crossfade) {
      grid-row: 4;
    }
  }

  /* ── Card: the canvas over its strip in one frame, the player's own
     hairline and rounding round the whole card, a seam between the canvas
     and the strip. Width: a share of the fit box's height, so every screen of a
     window draws the card at one size, capped by the room across. The
     --fit term binds only on a screen whose words overflow that share. */
  .card {
    --card-gap: clamp(1.5rem, 6cqw, 3.75rem);
    --card-words-min: 16rem;
    gap: 0;
  }
  .card-band {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.9rem;
  }
  .card-band.beside {
    flex-direction: row-reverse;
    justify-content: center;
    gap: var(--card-gap);
  }
  .card-words {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    width: 100%;
    min-width: 0;
  }
  .card-band.beside .card-words {
    flex: 0 1 30rem;
    min-width: var(--card-words-min);
  }
  .figure-card {
    --fill-corner: 12.5px;
    flex: none;
    display: flex;
    flex-direction: column;
    /* A host that sizes the card itself (FlowFrame's side-by-side pair)
       sets --card-w. */
    width: var(
      --card-w,
      min(
        calc(14rem * var(--fit, 1)),
        calc(var(--fit-area-h, 100vh) * 0.64 / 1.5),
        100cqw
      )
    );
    border-radius: 14px;
    overflow: hidden;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 6%, transparent);
    border: 1.5px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 12%, transparent);
    transition:
      border-color var(--duration-emphasis) var(--ease-standard),
      box-shadow var(--duration-emphasis) var(--ease-standard),
      opacity var(--duration-dramatic) var(--ease-standard);
  }
  /* Waiting its turn in a row that plays in turn. */
  .figure-card.dimmed {
    opacity: 0.32;
  }
  .card-band.beside .figure-card {
    width: var(
      --card-w,
      min(
        calc(14rem * var(--fit, 1)),
        calc(var(--fit-area-h, 100vh) * 0.93 / 1.5),
        calc(100cqw - var(--card-gap) - var(--card-words-min))
      )
    );
  }
  /* A long word: up to eight cells a row, each a share of the screen's
     height, the card as wide as the row, and the player centred over the
     rows, as tall as the card's height share leaves after them. */
  .figure-card.long {
    /* A fixed share left the fit nothing to shrink, so on small phones the
       screen scrolled and hid the step strip; below fit 1 the card yields
       (twice over: once was not enough at 360 x 591). */
    --card-h: calc(
      var(--fit-area-h, 100vh) * 0.64 * min(var(--fit, 1), 1) *
        min(var(--fit, 1), 1)
    );
    --cell: min(
      calc(6rem * var(--fit, 1)),
      calc(var(--fit-area-h, 100vh) * 0.13),
      calc(100cqw / var(--cols))
    );
    width: calc(var(--cols) * var(--cell));
  }
  .card-band.beside .figure-card.long {
    --card-h: calc(var(--fit-area-h, 100vh) * 0.93 * min(var(--fit, 1), 1));
    --cell: min(
      calc(6rem * var(--fit, 1)),
      calc(var(--fit-area-h, 100vh) * 0.15),
      calc((100cqw - var(--card-gap) - var(--card-words-min)) / var(--cols))
    );
    width: calc(var(--cols) * var(--cell));
  }
  .figure-card.long .canvas-box {
    align-self: center;
    width: max(
      2 * var(--cell),
      min(
        calc(var(--cols) * var(--cell)),
        calc(var(--card-h) - var(--rows) * var(--cell) - 4px)
      )
    );
    border-block-end: none;
  }
  /* The tint sits under the rows only, so the narrower player reads as part
     of the page, not a box inside a box. */
  .figure-card.long {
    background: none;
  }
  .figure-card.long :global(.guide-step-strip) {
    background: color-mix(in oklab, var(--ink, #1a1a1a) 6%, transparent);
    border-block-start: 1px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
  }
  .figure-card.in-view {
    border-color: color-mix(in srgb, var(--semantic-warning) 42%, transparent);
  }
  @media (hover: hover) and (pointer: fine) {
    .figure-card:hover {
      border-color: color-mix(
        in srgb,
        var(--semantic-warning) 85%,
        transparent
      );
      box-shadow:
        0 0 12px color-mix(in srgb, var(--semantic-warning) 38%, transparent),
        0 0 24px color-mix(in srgb, var(--semantic-warning) 16%, transparent);
    }
  }
  .figure-card .canvas-box,
  .figure-card .canvas-box:hover {
    flex: none;
    width: 100%;
    margin: 0;
    border: none;
    border-radius: 0;
    box-shadow: none;
    border-block-end: 1px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
  }

  /* ── Word stack: the player on top, the four beats in one row under it.
     The player is the biggest thing on the screen: a share of the fit box's
     height (one size on every screen of a window), less the showcase's own
     margins and the words' allowance, capped by the room across. The row
     under it is as wide as the player, but never so narrow that a beat
     draws under 88px (5.5rem), so on a short window the row stays at four
     beats of 88px and the player takes what height is left. */
  .word-stack {
    --room: calc(var(--fit-area-h, 100vh) - 3.5rem - var(--words-h, 0px));
    --stack-w: min(
      calc(var(--room) - 5.5rem),
      calc(var(--room) * 0.8),
      100cqw,
      calc(36rem * var(--fit, 1))
    );
    --strip-w: max(var(--stack-w), min(100cqw, 22rem));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
  }
  .word-words {
    width: 100%;
  }
  .word-words:empty {
    display: none;
  }
  .word-stack .canvas-box.word-canvas {
    flex: none;
    width: var(--stack-w);
    margin-inline: auto;
  }
  .word-strip {
    --fill-corner: 12.5px;
    width: var(--strip-w);
    border-radius: 14px;
    overflow: hidden;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 6%, transparent);
    border: 1.5px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 12%, transparent);
  }

  /* ── Pair: text over two equal squares at every width. In a host grid the
     showcase spans two of the host's rows as a subgrid, so pairs placed side
     by side keep their squares level when one text runs a line longer. A
     size container is an independent formatting context, which turns the
     subgrid off, so the pair drops the showcase's containment; its cqw gap
     reads the host's container instead. */
  .pair {
    container-type: normal;
    display: grid;
    grid-row: span 2;
    grid-template-rows: subgrid;
    row-gap: 0.85rem;
  }
  .pair-text {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .pair-squares {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(0.6rem, 2.5cqw, 1.25rem);
  }
  .pair .canvas-box,
  .pair-still {
    width: 100%;
    margin: 0;
  }
  .pair-still {
    aspect-ratio: 1;
    border-radius: 14px;
    overflow: hidden;
    border: 1.5px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 12%, transparent);
  }
  .pair-still :global(.guide-pictograph) {
    width: 100%;
  }
  /* guide.css sizes wrappers by size class at higher specificity than the
     component's own width: 100%, and GuidePictograph caps them at 140-280px.
     The square is the sizer here, as in FlowFrame's pic-card. */
  .pair-still :global(.pictograph-wrapper) {
    width: 100% !important;
    height: auto !important;
    aspect-ratio: 1;
    max-width: none !important;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .canvas-box,
    .figure-card {
      transition: none;
    }
  }
</style>
