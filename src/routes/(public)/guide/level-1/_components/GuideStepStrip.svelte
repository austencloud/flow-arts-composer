<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  /**
   * One sequence as a start box + a NEAT grid of fused step rows. The start
   * position is never mixed into the step flow: it takes its own leading
   * COLUMN (a separate framed cell, top-aligned like the card's top-left
   * start) or its own ROW above the steps - whichever leaves the steps in
   * fewer, wider rows. The steps prefer the WIDEST fitting layout (one row
   * when it fits, else the widest even divisor: 16 → 8×2 before 4×4) - this
   * is a wide band, not a portrait card, so width is used before height and
   * rows always stack in aligned columns.
   *
   * The step block is ONE solid rounded rectangle - cells flush with hairline
   * seams in BOTH axes (the choreo card grid), the start box fused onto it
   * with the same seam as between two steps - and nothing ever scrolls
   * sideways (a single scrollable row survives only as the SSR/no-JS
   * fallback). Step numbers are the pictograph's own StepNumber overlay
   * ("Start" on the start box, 1..N on the steps, top-left), the way the
   * Create step grid and the cards draw them; the strip draws no labels.
   *
   * Cells are real GuidePictographs: each carries its synchronous
   * describePictograph aria-label, so the notation lands in SSR HTML and the
   * strip is crawlable by construction.
   */
  import GuidePictograph from "./GuidePictograph.svelte";
  import { isStartBox } from "../_data/guide-sequence-adapter";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import type { PictographRender } from "../_data/guide-content-blocks";
  import type { Snippet } from "svelte";

  let {
    items,
    numbered = false,
    caption,
    render,
    picTheme = "light",
    startAside,
    activeBeat = null,
    availableWidth,
    minCell = 104,
    maxCell = 132,
    fill = false,
    fillCols,
  }: {
    items: PictographData[];
    /**
     * Number the cells with the pictograph's own step numbers: "Start" on the
     * start box, 1..N on the steps. Same as render.showStepNumbers.
     */
    numbered?: boolean;
    /** Optional figcaption under the strip. */
    caption?: string;
    /** Flow render hints; defaults match FlowFrame's long-standing behavior. */
    render?: PictographRender;
    picTheme?: "light" | "dark";
    /**
     * Content for the start ROW: rendered beside the start box, filling the
     * band the tab layout leaves free (a sequence's label/caption). Providing
     * it forces the tab layout - the start box fused onto the grid's top-left
     * - so the text always has that band to live in.
     */
    startAside?: Snippet;
    /**
     * The beat currently playing (0 = start box, 1..N = steps), from the
     * showcase's live scrub/playback position. Rings that cell with the
     * existing `.guide-step-active` style (guide.css - the same ring the
     * companion's click-to-animate uses). null (default) = no highlight, so
     * every existing caller (FlowFrame) renders byte-identical.
     */
    activeBeat?: number | null;
    /**
     * The width the strip may fill, measured by a host whose band hugs the
     * strip (SequenceShowcase's compact variant). The strip's own width there
     * is the grid it last chose, so measuring itself would never let it grow
     * when the window widens. Omitted → the strip measures itself.
     */
    availableWidth?: number;
    /**
     * Cell width bounds. A one-screen guide page passes a smaller minimum
     * and a larger maximum, so the steps stay in one row on a phone and grow
     * with a 4K window (GuideScreens). Omitted → the reading-page sizes.
     */
    minCell?: number;
    maxCell?: number;
    /**
     * The start box and the steps share the strip's whole width in one row,
     * each cell square, no outer frame of their own, hairline seams between
     * them, and the playing step ringed inside its cell: the strip under the
     * player in the figure card (SequenceShowcase's "card" variant), whose
     * frame is the card's. Needs no measuring, so the first paint is final.
     */
    fill?: boolean;
    /** With `fill`: at most this many cells a row, the rest wrapping into
        rows of the same cell size (a long word under its card). */
    fillCols?: number;
  } = $props();

  const r = $derived({
    propType: render?.propType ?? PropType.HAND,
    showTKA: render?.showTKA ?? true,
    showPlacements: render?.showPlacements ?? false,
    showElemental: render?.showElemental ?? false,
    showReversals: render?.showReversals ?? false,
    showNonRadialPoints: render?.showNonRadialPoints ?? false,
    showStepNumbers: numbered || (render?.showStepNumbers ?? false),
    showHandKey: render?.showHandKey,
  });

  const MIN_CELL = $derived(minCell);
  const MAX_CELL = $derived(maxCell);
  const NARROW_STRIP_W = 480;
  /** A one-screen page's cell width at fit 1. */
  const FIT_CELL_PX = 150;
  /** A one-screen guide page passes its own cell bounds (GuideScreens). */
  const oneScreen = $derived(maxCell > 132);

  const startBox = $derived(
    items.length && isStartBox(items[0] as unknown as StepData) ? items[0]! : null
  );
  /**
   * The step number each cell's pictograph draws comes from its data: the
   * start box carries 0 (StepNumber's "Start"), each step its 1-based place
   * in the strip. Authored strips leave the start box's stepNumber null, so
   * the data is set here rather than any label being drawn on top.
   */
  const numberedItems = $derived.by(() => {
    if (!r.showStepNumbers) return items;
    const offset = startBox ? 0 : 1;
    return items.map((pos, i) => {
      const want = i + offset;
      const has = (pos as { stepNumber?: number | null }).stepNumber;
      return has === want ? pos : ({ ...pos, stepNumber: want } as PictographData);
    });
  });
  const startCell = $derived(startBox ? numberedItems[0]! : null);
  const steps = $derived(startBox ? numberedItems.slice(1) : numberedItems);

  type Mode = "scroll" | "column" | "row" | "none";
  const chunk = (list: PictographData[], size: number): PictographData[][] => {
    const rows: PictographData[][] = [];
    for (let start = 0; start < list.length; start += size) rows.push(list.slice(start, start + size));
    return rows;
  };

  let ownW = $state(0);
  const measuredW = $derived(availableWidth || ownW);

  const layout = $derived.by(() => {
    const n = steps.length;
    if (!n) return { mode: "none" as Mode, rows: [] as PictographData[][], cols: 1, cellW: 0 };
    if (fill) {
      const cols = fillCols && fillCols < n ? fillCols : n;
      return { mode: (startBox ? "column" : "none") as Mode, rows: chunk(steps, cols), cols, cellW: 0 };
    }
    if (!measuredW) return { mode: "scroll" as Mode, rows: [steps], cols: n, cellW: 0 };
    // This is a WIDE band, not a portrait card: prefer the WIDEST layout that
    // fits - one row when it fits, else the widest EVEN divisor of the step
    // count (16 → 8×2 before 4×4) so rows always stack in aligned columns.
    // Balanced-ceiling fallback only for counts with no fitting divisor.
    const neatCols = (maxCols: number): number => {
      const cap = Math.max(1, maxCols);
      if (n <= cap) return n;
      for (let c = cap; c >= 2; c--) if (n % c === 0) return c;
      return Math.ceil(n / Math.ceil(n / cap));
    };
    if (startBox) {
      const rowCols = neatCols(Math.floor(measuredW / MIN_CELL));
      const rowLayout = () => ({
        mode: "row" as Mode,
        rows: chunk(steps, rowCols),
        cols: rowCols,
        cellW: Math.min(MAX_CELL, Math.floor(measuredW / rowCols)),
      });
      // A start-row aside (the sequence's label) forces the TAB layout - the
      // start box fused to the grid's top-left with the text beside it -
      // except on a one-screen page's phone-width strip, where the tab's
      // extra row costs more height than the screen has. There the label is
      // left out: the screen's pill already names the sequence.
      if (startAside && (!oneScreen || measuredW >= NARROW_STRIP_W)) return rowLayout();
      // Otherwise: own COLUMN or own ROW - whichever takes fewer rows in all.
      // The own-row layout spends a whole row on the start box, so it counts.
      // Ties go to the column (the start then leads the reading direction,
      // the card's top-left corner).
      const colCols = neatCols(Math.floor(measuredW / MIN_CELL) - 1);
      const colCellW = Math.min(MAX_CELL, Math.floor(measuredW / (colCols + 1)));
      const colFits = colCellW >= MIN_CELL;
      const columnWins = colFits && Math.ceil(n / colCols) <= 1 + Math.ceil(n / rowCols);
      if (columnWins) {
        return { mode: "column" as Mode, rows: chunk(steps, colCols), cols: colCols, cellW: colCellW };
      }
      return rowLayout();
    }
    const cols = neatCols(Math.floor(measuredW / MIN_CELL));
    return {
      mode: "none" as Mode,
      rows: chunk(steps, cols),
      cols,
      cellW: Math.min(MAX_CELL, Math.floor(measuredW / cols)),
    };
  });

  // A one-screen page also caps the cells by its fit scale, so GuideFitBox
  // can shrink a strip that would otherwise fill the width and overflow the
  // screen's height (the cell count per row still follows the width alone).
  const cellWidth = $derived(
    !layout.cellW
      ? undefined
      : oneScreen
        ? `min(${layout.cellW}px, calc(${FIT_CELL_PX}px * var(--fit, 1)))`
        : `${layout.cellW}px`
  );
</script>

{#snippet stepCell(pos: PictographData, beatNumber: number | null = null)}
  <div class="strip-cell" style:width={cellWidth}>
    <div class="pic-card" class:guide-step-active={activeBeat != null && beatNumber === activeBeat}>
      <GuidePictograph
        data={pos}
        size="sm"
        eager
        forceTheme={picTheme}
        propType={r.propType}
        showTKA={r.showTKA}
        showPlacements={r.showPlacements}
        showElemental={r.showElemental}
        showReversals={r.showReversals}
        showNonRadialPoints={r.showNonRadialPoints}
        showStepNumbers={r.showStepNumbers}
        showHandKey={r.showHandKey}
      />
    </div>
  </div>
{/snippet}

<figure class="guide-step-strip" class:grows={maxCell > 132} class:fill role="group" aria-label={caption ?? t("viewer_ui_sequence")} bind:clientWidth={ownW}>
  {#if layout.mode === "scroll"}
    <!-- Pre-measurement fallback (SSR / no-JS): aside above, everything in one
         scrollable row rather than overflowing the page. Vanishes once measured. -->
    {#if startAside}<div class="start-aside bare">{@render startAside()}</div>{/if}
    <div class="strip scroll">
      {#each numberedItems as pos, n (pos.id ?? n)}
        {@render stepCell(pos, startBox ? n : n + 1)}
      {/each}
    </div>
  {:else}
    <div class="unit" class:start-column={layout.mode === "column"} class:start-tab={layout.mode === "row"}>
      {#if startCell && layout.mode === "column"}
        <div class="start-slot">
          {@render stepCell(startCell, 0)}
        </div>
      {:else if startCell}
        <!-- The tab: start box fused onto the grid's top-left, the label
             filling the band beside it. -->
        <div class="start-row">
          <div class="start-slot">
            {@render stepCell(startCell, 0)}
          </div>
          {#if startAside}<div class="start-aside">{@render startAside()}</div>{/if}
        </div>
      {:else if startAside}
        <div class="start-aside bare">{@render startAside()}</div>
      {/if}
      <div class="rows" style:flex-grow={fill ? layout.cols : undefined} style:--fill-cols={fill ? layout.cols : undefined}>
        {#each layout.rows as row, ri (ri)}
          <div class="strip">
            {#each row as pos, ci (pos.id ?? ri * layout.cols + ci)}
              {@render stepCell(pos, ri * layout.cols + ci + 1)}
            {/each}
          </div>
        {/each}
      </div>
    </div>
  {/if}
  {#if caption}<figcaption>{caption}</figcaption>{/if}
</figure>

<style>
  .guide-step-strip {
    margin: 1.5rem auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    max-width: 100%;
    min-width: 0;
    width: 100%;
  }

  /* Start + steps. Column mode: start cell leads, top-aligned with the first
     step row (the card's top-left start). Row mode: start anchored to the
     grid's LEADING edge above it (the card's row-0 start), never adrift in
     the middle. */
  .unit {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    max-width: 100%;
  }
  /* Column layout: the start box fused onto the first step row's leading
     edge, the same hairline seam as between two steps (the choreo card grid's
     start cell). */
  .unit.start-column {
    flex-direction: row;
    justify-content: center;
  }
  /* Tab layout: the start box sits ON the grid (the grid's top edge is the
     shared hairline seam), its label filling the band beside it. */
  .start-row {
    /* The tab stays PINNED to the grid (flex-end) even when the label beside
       it is taller; the label centres itself in the band. */
    display: flex;
    align-items: flex-end;
    gap: 1.1rem;
    width: 100%;
    min-width: 0;
  }
  .start-aside {
    flex: 1 1 0;
    min-width: 0;
    align-self: center;
  }
  .start-aside.bare {
    flex: none;
    width: 100%;
    margin-bottom: 0.4rem;
  }
  /* The tab itself: framed on top and sides, OPEN at the bottom (the grid's
     top border closes it as a seam), top corners rounded only. */
  .start-tab .start-slot .pic-card {
    border: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
    border-block-end: none;
    border-radius: 12px 12px 0 0;
  }
  /* The grid corner under the tab squares off so tab + grid read as one shape. */
  .start-tab .strip:first-child .strip-cell:first-child .pic-card {
    border-start-start-radius: 0;
  }
  /* Rows fuse VERTICALLY too - the whole step block is one solid rounded
     rectangle with hairline seams in both axes, exactly the choreo card grid. */
  .rows {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    max-width: 100%;
    min-width: 0;
  }
  /* One fused bar: steps flush, hairline seams, outer corners rounded. */
  .strip {
    --seam: color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
    display: flex;
    gap: 0;
    max-width: 100%;
  }
  .strip.scroll {
    overflow-x: auto;
    padding: 0.25rem 0.25rem 0.6rem;
    scroll-snap-type: x proximity;
    justify-content: safe center;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
  }
  /* Cells wider than the reading-page size (a one-screen page on a large
     window): the pictograph fills its cell instead of stopping at sm. */
  .grows .pic-card :global(.pictograph-wrapper) {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    max-width: none;
  }
  .strip-cell {
    flex: 0 0 auto;
    width: clamp(104px, 30vw, 132px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3rem;
    scroll-snap-align: center;
  }
  /* Each step box carries its LEADING seam (inline) and its BOTTOM edge; the
     first row adds the top edge, each row's last cell the trailing edge - one
     continuous frame with hairline seams in both axes, closed even when a
     fallback layout leaves the last row short. */
  .pic-card {
    position: relative;
    width: 100%;
    border-block-end: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
    border-inline-start: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
    overflow: hidden;
    box-shadow: 0 1px 4px color-mix(in oklab, var(--ink, #1a1a1a) 7%, transparent);
  }
  .strip:first-child .pic-card {
    border-block-start: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
  }
  .strip-cell:last-child .pic-card {
    border-inline-end: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
  }
  /* Only the BLOCK's four outer corners round. */
  .strip:first-child .strip-cell:first-child .pic-card {
    border-start-start-radius: 12px;
  }
  .strip:first-child .strip-cell:last-child .pic-card {
    border-start-end-radius: 12px;
  }
  .strip:last-child .strip-cell:first-child .pic-card {
    border-end-start-radius: 12px;
  }
  .strip:last-child .strip-cell:last-child .pic-card {
    border-end-end-radius: 12px;
  }
  /* The start box is a complete little frame of its own (full border, all four
     corners) - overrides the fused-grid edge rules above. */
  .start-slot .pic-card {
    border: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
    border-radius: 12px;
  }
  /* Column layout: the start box is the block's leading cell. Framed on top,
     start and bottom; the first step's leading seam closes it. Only its
     leading corners round, and the grid's leading corners square off, so
     start + steps read as one shape. */
  .start-column .start-slot .pic-card {
    border: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
    border-inline-end: none;
    border-radius: 12px 0 0 12px;
  }
  .start-column .strip:first-child .strip-cell:first-child .pic-card {
    border-start-start-radius: 0;
  }
  .start-column .strip:only-child .strip-cell:first-child .pic-card {
    border-end-start-radius: 0;
  }
  .pic-card :global(.guide-pictograph) {
    width: 100%;
  }
  .pic-card :global(.pictograph-wrapper) {
    max-width: none !important;
  }
  /* ── Fill (the figure card's strip): one row across the card, the start
     box and each step an equal square share of the width. The card draws the
     frame and its seam over the strip; the cells draw only the seams between
     them. */
  .guide-step-strip.fill {
    margin: 0;
    gap: 0;
  }
  .fill .unit {
    width: 100%;
  }
  .fill .start-slot {
    flex: 1 1 0;
    min-width: 0;
  }
  .fill .rows {
    flex: 1 1 0;
    min-width: 0;
  }
  .fill .strip {
    width: 100%;
  }
  .fill .strip-cell {
    flex: 0 0 calc(100% / var(--fill-cols, 1));
    width: auto;
    min-width: 0;
  }
  /* A wrapped row sits under the one before it with the same seam. */
  .fill .strip + .strip {
    border-block-start: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
  }
  .fill .pic-card,
  .fill .start-slot .pic-card,
  .fill.guide-step-strip .start-column .start-slot .pic-card {
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  .fill .rows .pic-card,
  .fill .strip-cell + .strip-cell .pic-card {
    border-inline-start: 1px solid var(--seam, color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent));
  }
  .fill .unit:not(.start-column) .strip-cell:first-child .pic-card {
    border-inline-start: none;
  }
  .fill .pic-card :global(.pictograph-wrapper) {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    max-width: none;
  }
  /* The playing step's ring sits inside its cell, so the card's edge can
     never cut it (guide.css draws it outside, scaled up, on other strips). */
  .fill .pic-card.guide-step-active {
    transform: none;
    box-shadow: none;
    animation: none;
  }
  .fill .pic-card.guide-step-active::after {
    content: "";
    position: absolute;
    inset: 0;
    border: 3px solid rgba(251, 191, 36, 0.9);
    box-shadow: inset 0 0 10px rgba(251, 191, 36, 0.45);
    pointer-events: none;
    animation: fill-ring-in var(--duration-normal) var(--ease-standard-out) both;
  }
  /* A ring in one of the card's bottom corners follows the card's rounding
     (the host sets --fill-corner). */
  .fill .start-slot .pic-card::after {
    border-end-start-radius: var(--fill-corner, 0px);
  }
  .fill .strip-cell:last-child .pic-card::after {
    border-end-end-radius: var(--fill-corner, 0px);
  }
  @keyframes fill-ring-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill .pic-card.guide-step-active::after {
      animation: none;
    }
  }
  figcaption {
    font-size: 1rem;
    font-style: italic;
    color: var(--ink-dim, #555);
    text-align: center;
    line-height: 1.4;
  }
</style>
