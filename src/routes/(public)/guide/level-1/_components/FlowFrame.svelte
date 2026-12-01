<script lang="ts">
  /**
   * The reflow frame: stacks GuideBlocks in reading order down a mobile-first,
   * theme-aware editorial column. Ignores the `sheet` pt hints. Rendered inside
   * the reader (flow toggle) AND on the prerendered /guide/level-1/<slug> route
   * (crawlable). Pictographs render eagerly via GuidePictograph, whose synchronous
   * describePictograph aria-label lands in SSR HTML. One source with SheetFrame.
   *
   * Owns its OWN light/dark palette (prefers-color-scheme + [data-theme]) - it does
   * NOT inherit the app's --theme-* vars, which are set for the dark-cosmic canvas
   * and render faint ink on the white editorial column.
   */
  import GuidePictograph from "./GuidePictograph.svelte";
  import GuideGridExplorer from "./GuideGridExplorer.svelte";
  import GuideStepStrip from "./GuideStepStrip.svelte";
  import SequenceShowcase from "./SequenceShowcase.svelte";
  import { wordStackBeats, captionIsTimingNote } from "../_data/word-stack";
  import FigureCardRow, { type FigureCardExtras } from "./FigureCardRow.svelte";
  import Sentences from "../../_components/Sentences.svelte";
  import GridSvg from "#lib/shared/pictograph/grid/components/GridSvg.svelte";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { flowProse } from "../_data/flow-prose";
  import { stripToSequence } from "../_data/guide-sequence-adapter";
  import { deriveWord } from "#lib/shared/foundation/services/word-deriver.js";
  import { simplifyRepeatedWord } from "#lib/shared/foundation/utils/word-simplifier.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type {
    GuideBlock,
    PictographRender,
  } from "../_data/guide-content-blocks";
  import {
    localizeLevel1Block,
    localizeLevel1Text,
  } from "../_data/localize-level1-content";
  import {
    flowRenderItems,
    isFigureCardInRun,
    isPackable,
    type FlowRenderItem,
  } from "../_data/flow-render-items";
  import type { ScreenRoom } from "../../_components/fit/guide-screen-url";

  let {
    content,
    darkMode = false,
    tagline = "",
    layout = "default",
    screen = undefined,
    room = undefined,
  }: {
    content: GuideBlock[];
    darkMode?: boolean;
    tagline?: string;
    layout?: "default" | "grid-reference";
    /**
     * Show one screen of the page: the render-item indexes the host's
     * flowScreens split gave it. Unset = the whole page.
     */
    screen?: number[];
    /** Passed to flowRenderItems; the host's split must use the same. */
    room?: ScreenRoom;
  } = $props();

  // Theme handed to each pictograph: "dark" renders on the dark editorial theme
  // (dark fill + light grid/props); "light" keeps the print ink-on-white look.
  const picTheme = $derived(darkMode ? "dark" : "light");

  // Print-sheet <br>s become spaces except before a bullet and after a label
  // line (flow-prose.ts).

  // Which text each showcase owns, and how the page splits into screens,
  // live in flow-render-items.ts (pure, tested).
  const renderItems = $derived(
    flowRenderItems(content, tagline, localizeLevel1Block, { room })
  );
  // `screen` set: draw only that screen's items (the topic page's one-screen
  // view). Unset: the whole page in reading order (the reader, print-like).
  const visible = $derived(
    screen === undefined
      ? renderItems.map((item, i) => ({ item, i }))
      : screen.map((i) => ({
          item: renderItems[i]!,
          i,
        }))
  );

  // One screen: gallery figures and bare strips that share a screen sit side
  // by side in one wrapping row, each with its caption, instead of stacking
  // down the page (the cut packs them: flow-render-items.ts).
  type ChoiceBlock = Extract<GuideBlock, { kind: "figureChoice" }>;
  type Segment =
    | { key: number; item: FlowRenderItem; row?: undefined }
    | {
        key: number;
        row: { item: FlowRenderItem; i: number }[];
        /** The question asked about the row's figure cards. */
        choice?: ChoiceBlock;
      };
  const segments = $derived.by(() => {
    const out: Segment[] = [];
    for (const v of visible) {
      const last = out[out.length - 1];
      // A question rides with the row of figure cards above it.
      if (
        v.item.type === "block" &&
        v.item.block.kind === "figureChoice" &&
        last?.row &&
        last.row.every((r) => isFigureCardInRun(r.item))
      ) {
        last.choice = v.item.block;
        continue;
      }
      if (screen !== undefined && isPackable(v.item)) {
        if (last?.row) last.row.push(v);
        else out.push({ key: v.i, row: [v] });
      } else out.push({ key: v.i, item: v.item });
    }
    return out;
  });

  // Render hints → GuidePictograph props, defaulting to FlowFrame's prior hardcoded
  // behavior (HAND props, TKA glyph on, every other layer off).
  const r = (render?: PictographRender) => ({
    propType: render?.propType ?? PropType.HAND,
    showTKA: render?.showTKA ?? true,
    showPlacements: render?.showPlacements ?? false,
    showElemental: render?.showElemental ?? false,
    showReversals: render?.showReversals ?? false,
    showNonRadialPoints: render?.showNonRadialPoints ?? false,
  });

  // A sequence group → a playable SequenceData for the ChoreoCard. The word is
  // derived from the steps' own letters (unique per sequence, so cards don't
  // collide on the thumbnail cache key) rather than parsed from the caption.
  const groupSequence = (items: readonly unknown[]): SequenceData => {
    const strip = items as unknown as StepData[];
    // Derive the word from the strip's OWN step letters (skipping the start box) -
    // robust even when stripToSequence doesn't surface letters on `.steps` (some
    // sources, e.g. the reversal demos, otherwise fall back to a generic name).
    const fromLetters = strip
      .filter((s) => (s.stepNumber ?? 0) > 0)
      .map((s) => (s.letter as unknown as string) ?? "")
      .filter(Boolean)
      .join("");
    const full =
      fromLetters || deriveWord(stripToSequence(strip, {})) || "sequence";
    // A LOOP repeats its word by construction - show the smallest form (AABB, not
    // AABBAABB), per the simplified-word-display rule.
    const w = simplifyRepeatedWord(full) || full;
    return stripToSequence(strip, { word: w, name: w });
  };

  // A one-screen page's bare strip: as SequenceShowcase's strip beside the
  // canvas, cells grow past the reading size up to a 4K window's room.
  const ONE_SCREEN_CELLS = { minCell: 60, maxCell: 300 };

  const gridLabel = (mode: "diamond" | "box" | "merged") =>
    mode === "diamond"
      ? localizeLevel1Text(
          "Diamond grid: four points at north, east, south, and west"
        )
      : mode === "box"
        ? localizeLevel1Text("Box grid: four points on the diagonals")
        : localizeLevel1Text("8-point grid: diamond and box combined");

  const areaClass = (block: GuideBlock) =>
    block.flowArea ? `flow-area-${block.flowArea}` : "";
  const besideFigure = (block: GuideBlock) =>
    block.flowArea === "grid-overview" || block.flowArea === "grid-points";
</script>

<div
  class="flow-frame"
  class:grid-reference={layout === "grid-reference"}
  class:one-screen={screen !== undefined}
>
  {#each segments as seg (seg.key)}
    {#if seg.row && seg.row.every((v) => isFigureCardInRun(v.item))}
      <!-- Figure cards that share a screen: side by side, each under its own
           small title, with their question when they have one (the Staff
           Motions opener). -->
      <FigureCardRow
        row={seg.row}
        choice={seg.choice ?? null}
        beside={!!room?.rowBeside}
        card={flowItem}
      />
    {:else if seg.row}
      <div class="gallery-row">
        {#each seg.row as { item, i } (i)}
          <div
            class="flow-gallery"
            class:flow-strip-slot={item.type === "block" &&
              item.block.kind === "pictographGroup" &&
              item.block.layout === "strip"}
            style:--cells={item.type === "block" &&
            item.block.kind === "pictographGroup"
              ? item.block.items.length
              : undefined}
          >
            {@render flowItem(item)}
          </div>
        {/each}
      </div>
    {:else}
      {@render flowItem(seg.item)}
    {/if}
  {/each}
</div>

{#snippet flowItem(item: FlowRenderItem, extra?: FigureCardExtras)}
    {#if item.type === "showcase" && item.card.figureCard}
      <!-- The figure card: the player over its own two-cell strip, the words
           beside it on a wide window and over it on a small one
           (SequenceShowcase "card"). -->
      {@const scard = item.card}
      {@const sseq = groupSequence(scard.sequenceItems ?? scard.items)}
      {@const cardCaption =
        !!scard.caption &&
        !scard.figureTitle &&
        (item.text.length === 0 || !!item.keepCaption)}
      {@const cardPool = item.holdPool ? undefined : scard.pool?.entries}
      {@const hasWords =
        item.text.length > 0 || cardCaption || (cardPool?.length ?? 0) > 1}
      {#snippet cardWords()}
        {#each item.text as tb, m (m)}
          {#if tb.kind === "heading"}
            <div class="figure-head">
              {#if tb.kicker}<p class="flow-kicker">{tb.kicker}</p>{/if}
              {#if tb.level === 2}
                <h2 class="flow-h2 showcase-h">{tb.text}</h2>
              {:else}
                <h3 class="flow-h2 showcase-h">{tb.text}</h3>
              {/if}
            </div>
          {:else if tb.kind === "prose"}
            <!-- A figure card's words were written for the screen, not
                 wrapped by hand for the sheet: their line breaks are meant
                 (2026-11-11, the approved Prospin and Antispin wording). -->
            <p class="flow-p showcase-p">
              {@html scard.sheetWords
                ? flowProse(tb.html)
                : tb.html.replace(/\s{2,}/g, " ")}
            </p>
          {:else if tb.kind === "glyphImage"}
            <img class="flow-glyph showcase-glyph" src={tb.src} alt={tb.alt} />
          {/if}
        {/each}
        <!-- The card's own label ("DJ: Disco Jam"), when no words above
             already carry it. -->
        {#if cardCaption}
          <p class="flow-caption showcase-caption">{scard.caption}</p>
        {/if}
      {/snippet}
      <div
        class="flow-showcase figure"
        class:stacked={!(room?.cardBeside && hasWords)}
      >
        <SequenceShowcase
          sequence={sseq}
          items={scard.items}
          numbered={scard.numbered}
          loop={scard.loop}
          render={scard.render}
          variant="card"
          cardBeside={!!room?.cardBeside && hasWords}
          pool={cardPool}
          {picTheme}
          text={item.text.length || cardCaption ? cardWords : undefined}
          cues={scard.cues ?? null}
          thumbRingOn={extra?.thumbRingOn}
          turns={extra?.turns ?? null}
        />
      </div>
    {:else if item.type === "showcase"}
      <!-- A word sequence's showcase: square live animation beside the section's
           text, the steps unrolled as a strip beneath. The strip + text are
           prerendered (crawlable); only the animation is browser-gated, inside
           SequenceShowcase. -->
      {@const scard = item.card}
      {@const sseq = groupSequence(scard.sequenceItems ?? scard.items)}
      <div class="flow-showcase" class:compact={item.variant === "compact"}>
        <SequenceShowcase
          sequence={sseq}
          items={scard.items}
          numbered={scard.numbered}
          loop={scard.loop}
          render={scard.render}
          variant={item.variant}
          pool={item.holdPool ? undefined : scard.pool?.entries}
          stripBeside={screen !== undefined}
          {picTheme}
        >
          {#snippet text()}
            {@const stacked =
              item.variant === "compact" &&
              !((scard.pool?.entries.length ?? 0) > 1) &&
              wordStackBeats(scard.items) !== null}
            {@const dropCaption = stacked && captionIsTimingNote(scard.caption)}
            {#if item.text.length}
              {#each item.text as tb, m (m)}
                {#if tb.kind === "heading"}
                  {#if tb.level === 2}
                    <h2 class="flow-h2 showcase-h">{tb.text}</h2>
                  {:else}
                    <h3 class="flow-h3 showcase-h">{tb.text}</h3>
                  {/if}
                {:else if tb.kind === "prose"}
                  <p class="flow-p showcase-p">{@html flowProse(tb.html)}</p>
                {:else if tb.kind === "glyphImage"}
                  <img
                    class="flow-glyph showcase-glyph"
                    src={tb.src}
                    alt={tb.alt}
                  />
                {/if}
              {/each}
              {#if item.keepCaption && !dropCaption}
                <p class="flow-caption showcase-caption">{scard.caption}</p>
              {/if}
            {:else if dropCaption}
              <!-- The word screen's player carries the timing and direction
                   mark; the caption line says nothing more. -->
            {:else if scard.caption}
              <!-- Authored captions already name the word ("EK - Exploding
                   Kitten") - showing the derived word above one doubles it. -->
              <p class="flow-caption showcase-caption">{scard.caption}</p>
            {:else if !stacked}
              <h3 class="flow-h3 showcase-h">{sseq.word}</h3>
            {/if}
          {/snippet}
        </SequenceShowcase>
      </div>
    {:else}
      {@const block = item.block}
      {#if block.kind === "heading"}
        {#if block.level === 2}
          <h2 class="flow-h2">{block.text}</h2>
        {:else}
          <h3 class="flow-h3">{block.text}</h3>
        {/if}
      {:else if block.kind === "prose"}
        <!-- Centred prose sets one sentence per line; the grid reference's
             overview and points sit beside the hands figure, so they stay
             whole paragraphs. -->
        <p class="flow-p {areaClass(block)}">
          {#if besideFigure(block)}{@html flowProse(
              block.html
            )}{:else}<Sentences html={flowProse(block.html)} />{/if}
        </p>
      {:else if block.kind === "glyphImage"}
        <img class="flow-glyph" src={block.src} alt={block.alt} />
      {:else if block.kind === "pictograph"}
        {@const rp = r(block.render)}
        <figure class="flow-figure {areaClass(block)}">
          <div class="pic-card">
            <GuidePictograph
              data={block.data}
              size="md"
              eager
              forceTheme={picTheme}
              propType={rp.propType}
              showTKA={rp.showTKA}
              showPlacements={rp.showPlacements}
              showElemental={rp.showElemental}
              showReversals={rp.showReversals}
              showNonRadialPoints={rp.showNonRadialPoints}
            />
          </div>
          {#if block.caption}<figcaption>{block.caption}</figcaption>{/if}
        </figure>
      {:else if block.kind === "pictographGroup"}
        {@const rp = r(block.render)}
        {#if block.layout === "strip"}
          <!-- A sequence: one left-to-right strip (scrolls on narrow screens),
             the mobile-faithful form of the sheet's step rows. -->
          <!-- On a one-screen page the strip is the screen's figure: its
               cells grow with --fit (GuideStepStrip's one-screen bounds). -->
          <GuideStepStrip
            items={block.items}
            numbered={block.numbered}
            caption={block.caption}
            render={block.render}
            {picTheme}
            {...(screen !== undefined ? ONE_SCREEN_CELLS : {})}
          />
        {:else}
          <div class="flow-grid" style:--cols={block.flowCols ?? 4}>
            {#each block.items as pos, n (pos.id ?? n)}
              <div class="pic-card">
                <GuidePictograph
                  data={pos}
                  size="sm"
                  eager
                  forceTheme={picTheme}
                  propType={rp.propType}
                  showTKA={rp.showTKA}
                  showPlacements={rp.showPlacements}
                  showElemental={rp.showElemental}
                  showReversals={rp.showReversals}
                  showNonRadialPoints={rp.showNonRadialPoints}
                />
              </div>
            {/each}
          </div>
          {#if block.caption}<p class="flow-caption">{block.caption}</p>{/if}
        {/if}
      {:else if block.kind === "gridFigure"}
        <figure class="flow-grid-figure">
          <svg
            class="grid-fig"
            viewBox="0 0 950 950"
            role="img"
            aria-label={block.caption ?? gridLabel(block.mode)}
            style:background={darkMode ? "#0a0a0f" : "#ffffff"}
          >
            <desc>{block.caption ?? gridLabel(block.mode)}</desc>
            <rect
              width="950"
              height="950"
              fill={darkMode ? "#0a0a0f" : "#ffffff"}
            />
            {#if block.mode === "merged"}
              <GridSvg gridMode={GridMode.DIAMOND} {darkMode} />
              <GridSvg gridMode={GridMode.BOX} {darkMode} />
            {:else}
              <GridSvg
                gridMode={block.mode === "box"
                  ? GridMode.BOX
                  : GridMode.DIAMOND}
                {darkMode}
              />
            {/if}
          </svg>
          {#if block.caption}<figcaption>{block.caption}</figcaption>{/if}
        </figure>
      {:else if block.kind === "gridExplorer"}
        <div class={areaClass(block)}>
          <GuideGridExplorer
            modes={block.modes}
            initialMode={block.initialMode}
            {darkMode}
          />
        </div>
      {:else if block.kind === "printOnly"}
        {#each block.flow as fb, m (m)}
          {#if fb.kind === "prose"}<p class="flow-p">
              <Sentences html={flowProse(fb.html)} />
            </p>{/if}
          {#if fb.kind === "heading"}<h3 class="flow-h3">{fb.text}</h3>{/if}
        {/each}
      {/if}
      <!-- rule blocks are print-only chrome; the flow column uses spacing, not hairlines -->
    {/if}
{/snippet}

<style>
  /* Palette comes from the host via --ink/--ink-dim/--glyph-invert (with dark-ink
     fallbacks for a white host). FlowFrame must NOT declare --ink on .flow-frame -
     a local declaration would shadow the host's value and break the dark theme. */
  /* This column renders INSIDE the guide SPA shell (.guide-content), whose
     dark-scroll typography (Inter, lavender oklch, weight 370, smaller sizes) is
     set with (0,1,1) rules that beat inheritance. Every text element below
     therefore states its OWN color / font-family / size / weight explicitly - the
     scoped .flow-* selectors out-specify .guide-content h2/h3/p, but only for the
     properties they actually set. Leave one unset and the dark-SPA value shows
     through. */
  /* The frame gives prose and card rows a common content width. */
  .flow-frame {
    max-width: 62rem;
    margin: 0 auto;
    padding: 0.5rem 1.5rem 4rem;
    color: var(--ink, #1a1a1a);
    font-family: "Cormorant Garamond", Georgia, serif;
    font-size: 1.2rem;
    line-height: 1.7;
  }
  .flow-h2 {
    font-family: "Cormorant Garamond", Georgia, serif;
    color: var(--ink, #1a1a1a);
    font-size: clamp(1.6rem, 4vw, 2.1rem);
    margin: 2.25rem 0 0.6rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    text-align: center;
    text-wrap: balance;
  }
  .flow-h3 {
    font-family: "Cormorant Garamond", Georgia, serif;
    color: var(--ink, #1a1a1a);
    font-size: clamp(1.25rem, 3vw, 1.55rem);
    margin: 1.75rem 0 0.35rem;
    font-weight: 650;
    text-align: center;
    text-wrap: balance;
  }
  .flow-p {
    font-family: "Cormorant Garamond", Georgia, serif;
    color: var(--ink, #1a1a1a);
    font-size: 1.2rem;
    font-weight: 500;
    line-height: 1.7;
    margin: 0 0 1.1rem;
    text-align: center;
    margin-inline: auto;
    text-wrap: balance;
  }
  /* Plain <strong> emphasis stays ink + bold (guide-content colours it lavender);
     the red/blue letter spans below still win their own colour. */
  .flow-p :global(strong) {
    color: var(--ink, #1a1a1a);
    font-weight: 700;
  }
  .flow-p :global(.cR) {
    color: #cc2127;
    font-weight: 700;
  }
  .flow-p :global(.cB) {
    color: #2e3192;
    font-weight: 700;
  }
  .flow-p :global(.lg) {
    display: inline-block;
    width: 0.8em;
  }
  /* Section glyph: a modest opener, centered above the section name. */
  .flow-glyph {
    display: block;
    height: 3rem;
    width: auto;
    margin: 2.25rem auto 0.35rem;
    filter: invert(var(--glyph-invert, 0));
  }
  /* First section glyph shouldn't push a big gap under the intro. */
  .flow-glyph:first-of-type,
  .flow-p + .flow-glyph {
    margin-top: 1.5rem;
  }

  /* ── Pictograph card: a framed cell so every pictograph reads as a discrete
     figure (the sheet minis' hairline border), theme-aware in one rule - a faint
     border + matching fill derived from --ink, so it works on both the warm-white
     and dark editorial columns. Rounds + clips the pictograph's square corners. */
  .pic-card {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 1px 4px
      color-mix(in oklab, var(--ink, #1a1a1a) 7%, transparent);
  }
  .pic-card :global(.guide-pictograph) {
    width: 100%;
  }
  .pic-card :global(.pictograph-wrapper) {
    /* guide.css sizes wrappers by size class (.size-sm { width/height: 7.5rem })
       at higher specificity than the component's own width: 100%. Inside a
       pic-card the CARD is the sizer - the wrapper must fill it, or the frame
       letterboxes its pictograph between gray side bands. */
    width: 100% !important;
    height: auto !important;
    aspect-ratio: 1;
    max-width: none !important;
  }

  .flow-grid {
    display: grid;
    grid-template-columns: repeat(var(--cols), 1fr);
    gap: 0.75rem;
    max-width: 30rem;
    margin: 1rem auto 1.25rem;
  }
  @media (max-width: 520px) {
    .flow-grid {
      grid-template-columns: repeat(2, 1fr);
      max-width: 22rem;
    }
  }
  .flow-figure {
    margin: 1.5rem auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.55rem;
    max-width: 15rem;
  }

  /* ── Sequence showcase: banner (square animation + section text) over the
     step strip. SequenceShowcase owns its internal layout; this wrapper owns
     placement within the guide route's content width. */
  .flow-showcase {
    width: min(72rem, 94cqw);
    margin-inline: calc((100% - min(72rem, 94cqw)) / 2);
    margin-block: 1.9rem;
  }
  /* The figure card's words: section label and heading centred over the
     paragraphs. The label is TopicHeader's kicker (small capitals in the
     quiet ink). Headings of either level read at the section size. */
  .figure-head {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    margin-bottom: 0.35rem;
  }
  .flow-kicker {
    margin: 0;
    font-family: Inter, system-ui, sans-serif;
    font-size: var(--font-size-compact);
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-dim, #555);
    text-align: center;
  }
  .flow-showcase.figure .figure-head .showcase-h {
    margin: 0;
    text-align: center;
  }
  /* Words over the card read centred, as every stacked showcase does. */
  .flow-showcase.figure.stacked .showcase-p {
    text-align: center;
  }
  /* The band's own gap spaces the words from the card; a paragraph's margin
     under it would add a second gap the cut does not count. */
  .flow-showcase.figure .showcase-p:last-child {
    margin-bottom: 0;
  }
  /* Compact showcases (caption-only) read as figures in the flow, not feature
     bands - tighter rhythm between consecutive ones. */
  .flow-showcase.compact {
    margin-block: 1.4rem;
  }
  /* Inside the compact label, tight paragraph rhythm - the band is shallow. */
  .flow-showcase.compact .showcase-h {
    margin: 0 0 0.25rem;
  }
  .flow-showcase.compact .showcase-p {
    margin-bottom: 0.4rem;
  }
  .flow-showcase.compact .showcase-p:last-child,
  .flow-showcase.compact .showcase-h:last-child {
    margin-bottom: 0;
  }
  /* Text inside the showcase banner reads left-aligned and full-width in its
     column; headings drop the standalone section head's big top margin. Inside a
     stacked (narrow) showcase - the nearest @container is the showcase itself -
     everything re-centres. */
  .flow-p.showcase-p {
    text-align: left;
    max-width: none;
    margin-inline: 0;
    margin-bottom: 0.7rem;
  }
  .flow-h2.showcase-h,
  .flow-h3.showcase-h {
    text-align: left;
    margin: 0 0 0.35rem;
  }
  .one-screen .flow-h2.showcase-h,
  .one-screen .flow-h3.showcase-h {
    text-align: center;
  }
  .flow-glyph.showcase-glyph {
    margin-inline: 0;
  }
  .flow-caption.showcase-caption {
    margin: 0;
    max-width: none;
    text-align: left;
  }
  @container (max-width: 600px) {
    .flow-p.showcase-p,
    .flow-h2.showcase-h,
    .flow-h3.showcase-h,
    .flow-caption.showcase-caption {
      text-align: center;
    }
    .flow-glyph.showcase-glyph {
      margin-inline: auto;
    }
  }

  .flow-figure figcaption,
  .flow-caption,
  .flow-grid-figure figcaption {
    font-size: 1rem;
    font-style: italic;
    color: var(--ink-dim, #555);
    text-align: center;
    line-height: 1.4;
  }
  .flow-caption {
    margin: 0.15rem auto 0.25rem;
  }

  /* Grid diagram (The Grid page): the canonical GridSvg on a white square,
     points only - matching the printed proof's diamond/box/8-point figures. */
  .flow-grid-figure {
    margin: 1.5rem auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    max-width: 18rem;
  }
  .grid-fig {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
    border-radius: 12px;
    /* background is set inline (theme-aware): white in light, near-black in dark */
  }
  /* The proof shows points only - drop GridSvg's connecting lines. */
  .grid-fig :global(line) {
    display: none;
  }
  .grid-fig :global(.grid-container) {
    opacity: 1;
  }

  /* The Grid is the guide's one diagram-led reference page. Its authored prose
     stays in reading order in the DOM, while named areas recover the print
     sheet's deliberate left / figure / right relationship on roomy screens. */
  .flow-frame.grid-reference {
    max-width: 76rem;
    padding-top: 0.75rem;
    display: grid;
    grid-template-columns:
      minmax(15rem, 0.9fr)
      minmax(17rem, 0.8fr)
      minmax(15rem, 0.9fr);
    grid-template-areas:
      "overview hands points"
      "combination combination combination"
      "explorer explorer explorer"
      "closing closing closing";
    column-gap: clamp(1.5rem, 3cqw, 3.5rem);
    row-gap: 0.75rem;
    align-items: center;
  }

  .grid-reference .flow-area-grid-overview {
    grid-area: overview;
  }
  .grid-reference .flow-area-grid-hands {
    grid-area: hands;
  }
  .grid-reference .flow-area-grid-points {
    grid-area: points;
  }
  .grid-reference .flow-area-grid-combination {
    grid-area: combination;
  }
  .grid-reference .flow-area-grid-explorer {
    grid-area: explorer;
  }
  .grid-reference .flow-area-grid-closing {
    grid-area: closing;
  }

  .grid-reference .flow-area-grid-overview,
  .grid-reference .flow-area-grid-points {
    margin: 0;
    text-align: left;
    text-wrap: pretty;
  }

  .grid-reference .flow-area-grid-hands {
    width: min(100%, 18rem);
    margin-block: 0;
  }

  .grid-reference .flow-area-grid-combination {
    margin: 0.25rem auto 0;
  }

  .grid-reference .flow-area-grid-closing {
    margin: -0.1rem auto 0;
  }

  @container (max-width: 60rem) {
    .flow-frame.grid-reference {
      max-width: 48rem;
      grid-template-columns: minmax(0, 1fr) minmax(16rem, 0.85fr);
      grid-template-areas:
        "overview hands"
        "points hands"
        "combination combination"
        "explorer explorer"
        "closing closing";
      column-gap: 2rem;
    }

    .grid-reference .flow-area-grid-overview,
    .grid-reference .flow-area-grid-points {
    }
  }

  @container (max-width: 42rem) {
    .flow-frame.grid-reference {
      padding-inline: 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .grid-reference .flow-area-grid-overview,
    .grid-reference .flow-area-grid-points {
      margin-inline: auto;
      text-align: center;
      text-wrap: balance;
    }

    .grid-reference .flow-area-grid-hands {
      width: min(100%, 17rem);
      margin-block: 0.25rem;
    }
  }

  /* Wide/4K ramp: card grids and figures gain room above 1680px. */
  @media (min-width: 1680px) {
    .flow-grid {
      max-width: 40rem;
    }
    .flow-grid-figure {
      max-width: 24rem;
    }
    .flow-figure {
      max-width: 20rem;
    }
  }

  /* ── One screen (GuidePageHost's screen view): the frame fills its fit box
     and every figure band reads --fit, the scale GuideFitBox picks so the
     screen fills the window without scrolling. Prose keeps its reading
     measure and type size at every scale. */
  .flow-frame.one-screen {
    max-width: none;
    padding: 0 0.25rem;
  }
  .flow-frame.one-screen > :global(:first-child) {
    margin-top: 0;
  }
  .flow-frame.one-screen > :global(:last-child) {
    margin-bottom: 0;
  }
  .one-screen .flow-p {
    max-width: 44rem;
  }
  .one-screen .flow-h2 {
    margin-top: 0.75rem;
  }
  /* Below the designed size the showcase keeps its width while the fit
     search runs, so its layout (strip beside or below the canvas) does not
     flip with the scale; above it, a 4K window widens the showcase so the
     canvas and steps grow with --fit. */
  .one-screen .flow-showcase {
    width: min(100%, calc(84rem * max(1, var(--fit, 1))));
    margin-inline: auto;
    margin-block: 0.75rem;
  }
  .one-screen .flow-showcase.compact {
    margin-block: 0.6rem;
  }
  .one-screen .flow-grid {
    max-width: min(calc(30rem * var(--fit, 1)), 100%);
    margin-block: 0.6rem 0.75rem;
  }
  /* Galleries that share a screen wrap side by side. Each keeps the grid's
     width at this scale, so a smaller scale fits more per row and the
     screen only ever gets shorter as --fit drops. */
  .gallery-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-start;
    column-gap: 1.5rem;
  }
  .flow-gallery {
    flex: 0 1 auto;
    width: min(calc(30rem * var(--fit, 1)), 100%);
  }
  /* A strip's slot is as wide as its cells at this scale (GuideStepStrip's
     FIT_CELL_PX), so strips sit side by side when they fit and the screen
     only gets shorter as --fit drops. */
  .flow-gallery.flow-strip-slot {
    width: min(calc(var(--cells, 3) * 150px * var(--fit, 1)), 100%);
    /* Never so narrow that two strips squeeze onto a phone's one line: the
       search would shrink them to thumbnails rather than stack them
       (2026-11-07, Reversals at 375 wide). Stacked strips that still do
       not fit recut the screen. */
    min-width: min(100%, 18rem);
  }
  /* Figure cards side by side (FigureCardRow owns the row): each card fills
     its slot. */
  :global(.figure-slot) .flow-showcase.figure {
    width: 100%;
    margin: 0;
  }
  .flow-strip-slot :global(.guide-step-strip) {
    margin-block: 0.5rem;
  }
  .one-screen .flow-figure {
    max-width: calc(15rem * var(--fit, 1));
    margin-block: 0.75rem;
  }
  .one-screen .flow-grid-figure {
    max-width: calc(18rem * var(--fit, 1));
    margin-block: 0.75rem;
  }
  .one-screen .flow-glyph {
    margin-top: 0.5rem;
  }

  /* Palette is HOST-owned: the reader's flow page is always a white sheet (keep
     the dark-ink default), the crawl route sets --ink/--glyph-invert per
     light/dark. FlowFrame never assumes its own background, so it can't flip ink
     to light on a white host. */
</style>
