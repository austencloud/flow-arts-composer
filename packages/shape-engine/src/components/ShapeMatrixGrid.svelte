<!--
  The one Shape Matrix grid: axis headers, tiles, selection, and the fit
  formula that keeps a whole matrix on screen at whole pixels.

  Generic over its axis item so the Theory surface gets the same grid rather
  than a lookalike. What differs between the two surfaces is only how a tile is
  drawn and keyed, so those four things are props; layout, the touch-target
  floor, lazy paint, and the tile-to-hero shared element stay here.
-->
<script lang="ts" generics="TAxis = Flower">
  import { s as t } from "../strings.svelte.js";
  import { onMount, untrack, type Snippet } from "svelte";
  import { runOnceBootScreenLifts } from "#lib/shared/application/services/boot-screen.js";
  import type { ShapeMatrixData } from "../services/shape-matrix-flowers";
  import { flowerKey, type Flower } from "@tka/shape-domain";
  import { claimedViewTransitionName } from "#lib/shared/transitions/claimed-view-transition-name.js";
  import {
    cellArtworkSrc,
    headerArtworkSrc,
    shapeMatrixArtworkPainterForColors,
    SHAPE_MATRIX_ACTIVE_STAGE_NAME,
    type ShapeMatrixArtworkPainter,
  } from "../services/shape-matrix-artwork";
  import { localizedFlowerLabel } from "../services/shape-matrix-display";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import ShapeMatrixMandalaArt from "./ShapeMatrixMandalaArt.svelte";
  import {
    runShapeMatrixChosenBeat,
    runShapeMatrixGridReveal,
  } from "../app/services/shape-matrix-reveal";
  import {
    createCellRevealFrame,
    createHeaderRevealFrame,
  } from "../services/shape-matrix-render";
  import {
    SHAPE_MATRIX_DRAWN,
    createShapeMatrixDrawInTimeline,
    shapeMatrixDraws,
    shapeMatrixFillTurn,
    shapeMatrixRollDrawnAt,
    type MandalaArtDrawIn,
    type ShapeMatrixDrawGeometry,
    type ShapeMatrixFill,
  } from "../services/shape-matrix-draw-in";

  type CellVerdict = "legal" | "illegal" | "unsure";

  interface Props {
    /** Required by the default flower painters; unused when painters are given. */
    data?: ShapeMatrixData;
    /** Blue axis items to show as rows (already filtered). */
    rowAxis: TAxis[];
    /** Red axis items to show as columns (already filtered). */
    colAxis: TAxis[];
    /** Upper bound on a cell's edge; the actual size shrinks to fit the viewport. */
    maxCellPx?: number;
    /**
     * Lower bound on a cell's edge; below it the grid scrolls. A host that never
     * scrolls lowers it, so the whole matrix stays on screen on a phone.
     */
    minCellPx?: number;
    onselect: (pair: { left: TAxis; right: TAxis }) => void;
    /**
     * A header was activated: that axis item alone, on that hand. Without
     * this the headers stay the plain labels they have always been.
     */
    onsolo?: (hand: "left" | "right", item: TAxis) => void;
    /** The hand a header chose, so its header reads as the chosen one. */
    soloHand?: "left" | "right" | null;
    /**
     * One line over the grid saying an edge plays one hand and a tile both.
     * Only for a host whose headers play a hand alone (`onsolo`).
     */
    hint?: boolean;
    /** Optional externally-owned selection for restored/shared app state. */
    selectedPair?: { left: TAxis; right: TAxis } | null;
    /**
     * Tiles are toggle buttons by default (`aria-pressed` names the chosen
     * crossing). A host whose tiles navigate away instead of selecting passes
     * false so a screen reader hears a plain button, not a toggle.
     */
    pressable?: boolean;
    /** Alternative cell/header painter (e.g. the poi trail painter). Defaults to the club-style painter. */
    painter?: ShapeMatrixArtworkPainter;
    /** Per-cell verdict tint (poi-legality curation). Null/undefined = no tint. */
    overlayFor?: (left: TAxis, right: TAxis) => CellVerdict | null | undefined;
    /** Cells to de-emphasize (e.g. already-judged cells in a curation focus view). */
    dimFor?: (left: TAxis, right: TAxis) => boolean;
    /**
     * The selected tile owns the shared tile-to-hero `view-transition-name`
     * while this grid is the visible endpoint. Hosts that show the hero at the
     * same time (wide layouts) leave this off so the name is never doubled.
     */
    claimSelected?: boolean;
    /** Stable identity of an axis item. Defaults to the flower key. */
    keyOf?: (item: TAxis) => string;
    /** Spoken description of an axis item. Defaults to the flower label. */
    labelOf?: (item: TAxis) => string;
    /**
     * Header artwork source at a measured size. Defaults to the flower
     * painter. The grid passes the painter it resolved (the account's hand
     * inks, or the host's own), so a host that draws its own geometry still
     * paints it in the same ink as every other tile.
     */
    paintHeader?: (
      item: TAxis,
      hand: "left" | "right",
      sizePx: number,
      painter: ShapeMatrixArtworkPainter
    ) => string;
    /** Cell artwork source at a measured size. Defaults to the flower painter. */
    paintCell?: (
      left: TAxis,
      right: TAxis,
      sizePx: number,
      painter: ShapeMatrixArtworkPainter
    ) => string;
    /** Optional focus feedback from an external axis editor. */
    emphasizedAxis?: "left" | "right" | "both" | null;
    /** Optional guide or action for the otherwise-empty axis intersection. */
    corner?: Snippet;
    /**
     * Changes once per Surprise roll. The grid then redraws itself, corner
     * outward, over headers, tiles and a selection that are already final;
     * ordinary edits leave it be. A grid given its own painter has no reveal
     * twin to draw with, and plays the staged reveal instead.
     */
    revealToken?: number;
    /**
     * The first fill draws itself on, corner outward, with the guide
     * painter's reveal. Only the default flower painters have a reveal twin;
     * a grid given its own painter fades its stills in as before.
     */
    drawIn?: boolean;
    /**
     * Whether this grid is the one showing. Its first fill waits until it
     * is: a host that keeps a second grid mounted out of sight draws nothing
     * there, and that grid draws on when it is first opened. A roll it does
     * not see changes its pictures without a drawing.
     */
    onScreen?: boolean;
    /**
     * The paths behind `paintHeader` and `paintCell`, for a host that paints
     * its own geometry with the grid's painter (the Theory surface). With
     * them it draws on like the Matrix.
     */
    drawGeometry?: ShapeMatrixDrawGeometry<TAxis>;
    /**
     * Edits to the axes draw too (the Theory surface's ratios): an edit to one
     * hand's axis redraws that hand's headers and its line in every tile, the
     * way a roll redraws them all, and the other hand's line stays whole. An
     * edit to both redraws everything.
     */
    drawAxisEdits?: boolean;
    /**
     * A flight between the selected tile and the stage is taking its
     * pictures: the art that flies shows whole, not part drawn.
     */
    handoff?: boolean;
  }
  let {
    data,
    rowAxis,
    colAxis,
    maxCellPx = 100,
    minCellPx = 44,
    onselect,
    onsolo,
    soloHand = null,
    hint = false,
    selectedPair,
    pressable = true,
    painter,
    overlayFor,
    dimFor,
    claimSelected = false,
    /*
     * The flower defaults keep every existing consumer calling this component
     * exactly as before. They are the only place the generic axis is narrowed,
     * and they only run when the caller supplied no painter of its own.
     */
    keyOf = ((item: TAxis) => flowerKey(item as Flower)) as (
      item: TAxis
    ) => string,
    labelOf = ((item: TAxis) => localizedFlowerLabel(item as Flower)) as (
      item: TAxis
    ) => string,
    paintHeader,
    paintCell,
    emphasizedAxis = null,
    corner,
    revealToken = 0,
    drawIn = false,
    onScreen = true,
    drawGeometry,
    drawAxisEdits = false,
    handoff = false,
  }: Props = $props();

  // Ordinary Matrix grids are part of the user's workspace, so their stills
  // follow the same saved hand inks as the rest of the app. Hosts that supply
  // a painter remain deliberate, fixed artwork (for example POI curation).
  const defaultPainter = $derived(
    shapeMatrixArtworkPainterForColors(getSettings().primaryPropColors)
  );
  const effectivePainter = $derived(painter ?? defaultPainter);
  const painterArtKey = $derived(effectivePainter.cacheKey ?? "");
  const geometryArtKey = $derived(data?.geometryKey ?? "arc:tips");

  /* The reveal twins of the default painters' stills: same paths, fit, tip
     and ink, so a finished drawing is the still that replaces it. */
  // svelte-ignore state_referenced_locally
  const canDraw =
    !painter && (drawGeometry !== undefined || (!paintHeader && !paintCell));
  // svelte-ignore state_referenced_locally
  const coldStart = drawIn && canDraw;
  /* The Composer's opening screen can still cover the page when the paths
     arrive, and goes on covering it while it fades; the first fill waits
     until it can be seen through. */
  let pageShown = $state(!coldStart);
  onMount(() =>
    pageShown ? undefined : runOnceBootScreenLifts(() => (pageShown = true))
  );
  const shown = $derived(pageShown && onScreen);

  /**
   * One drawing of the whole grid: the first fill, then one per roll or axis
   * edit. Each hand's headers keep their own: an edit to the other axis
   * leaves them as they are.
   */
  interface Fill extends ShapeMatrixFill {
    /** The crossing a roll chose. */
    chosen: string | null;
    hands: Record<"left" | "right", ShapeMatrixFill>;
  }
  let wrap = $state<HTMLDivElement | null>(null);
  // svelte-ignore state_referenced_locally
  const firstFill: ShapeMatrixFill = {
    run: 0,
    timeline: coldStart
      ? createShapeMatrixDrawInTimeline()
      : SHAPE_MATRIX_DRAWN,
  };
  let fill = $state.raw<Fill>({
    ...firstFill,
    chosen: null,
    hands: { left: firstFill, right: firstFill },
  });
  const axisKeys = (axis: TAxis[]) =>
    drawAxisEdits ? axis.map(keyOf).join("|") : "";
  /* A roll is a token CHANGE after mount. The token the grid mounts with (a
     restored roll, or zero) is a state to show, not a roll to replay. An axis
     edit is likewise a change of its keys. Met before the page changes, so
     each tile still has its old picture to hand over. */
  let met: { token: number; left: string; right: string } | null = null;
  $effect.pre(() => {
    const now = {
      token: revealToken,
      left: axisKeys(rowAxis),
      right: axisKeys(colAxis),
    };
    untrack(() => {
      const before = met;
      met = now;
      if (before === null) return;
      // A roll that changes the axes too is a roll: everything redraws.
      const rolled = before.token !== now.token;
      const left = rolled || before.left !== now.left;
      const right = rolled || before.right !== now.right;
      if (!left && !right) return;
      const unseen =
        !shown || !wrap || wrap.closest("[data-pane-folded]") !== null;
      if (!canDraw || unseen || !shapeMatrixDraws()) return;
      const timeline = createShapeMatrixDrawInTimeline();
      const redrawn = (hand: "left" | "right", changed: boolean) =>
        changed ? { run: fill.hands[hand].run + 1, timeline } : fill.hands[hand];
      fill = {
        run: fill.run + 1,
        timeline,
        chosen: rolled ? selectedKey : null,
        redraws: left && right ? undefined : left ? "left" : "right",
        hands: { left: redrawn("left", left), right: redrawn("right", right) },
      };
    });
  });
  let revealedToken: number | null = null;
  $effect(() => {
    const token = revealToken;
    const host = wrap;
    if (!host) return;
    const previous = revealedToken;
    revealedToken = token;
    if (previous === null || previous === token) return;
    if (!canDraw) runShapeMatrixGridReveal(host);
  });

  function revealOptions() {
    const colors = getSettings().primaryPropColors;
    return colors ? { colors: { left: colors.left, right: colors.right } } : {};
  }
  // The host's geometry when it paints its own tiles; the flower data's
  // otherwise, the same paths headerArtworkSrc and cellArtworkSrc paint.
  function headerGeometry(f: TAxis, hand: "left" | "right") {
    if (drawGeometry) return drawGeometry.header(f, hand);
    const paths = data
      ? (hand === "left" ? data.left : data.right).get(flowerKey(f as Flower))
      : undefined;
    return paths && data ? { paths, tipDx: data.clubTipDx } : null;
  }
  function cellGeometry(b: TAxis, r: TAxis) {
    if (drawGeometry) return drawGeometry.cell(b, r);
    const left = data?.left.get(flowerKey(b as Flower));
    const right = data?.right.get(flowerKey(r as Flower));
    return left && right && data
      ? { left, right, tipDx: data.clubTipDx }
      : null;
  }
  function fillTurn(
    row: number,
    column: number,
    hand?: "left" | "right"
  ) {
    return shapeMatrixFillTurn(
      hand ? fill.hands[hand] : fill,
      row,
      column,
      () => shown
    );
  }
  function headerDrawIn(
    f: TAxis,
    hand: "left" | "right",
    row: number,
    column: number
  ): MandalaArtDrawIn | undefined {
    if (!canDraw) return undefined;
    return {
      ...fillTurn(row, column, hand),
      frame: (canvas, sizePx) => {
        const art = headerGeometry(f, hand);
        return art
          ? createHeaderRevealFrame(
              canvas,
              art.paths,
              hand,
              sizePx,
              art.tipDx,
              revealOptions()
            )
          : null;
      },
    };
  }
  function cellDrawIn(
    b: TAxis,
    r: TAxis,
    row: number,
    column: number
  ): MandalaArtDrawIn | undefined {
    if (!canDraw) return undefined;
    return {
      ...fillTurn(row, column),
      frame: (canvas, sizePx, redraws) => {
        const art = cellGeometry(b, r);
        return art
          ? createCellRevealFrame(
              canvas,
              art.left,
              art.right,
              sizePx,
              art.tipDx,
              revealOptions(),
              redraws
            )
          : null;
      },
    };
  }

  // Track counts for the CSS tile formula: the row-header column and the
  // column-header row join the axes.
  const cols = $derived(colAxis.length + 1);
  const rows = $derived(rowAxis.length + 1);

  // Cells and headers are painted by shape-matrix-artwork with the animation
  // canvas's own guide painter, at each tile's measured size (the primitive
  // measures itself), so the strokes are the animator's strokes from the 44px
  // touch-target floor through the 320px 4K layout.
  const headerPaint = (f: TAxis, hand: "left" | "right") => (sizePx: number) =>
    paintHeader
      ? paintHeader(f, hand, sizePx, effectivePainter)
      : data
        ? headerArtworkSrc(data, f as Flower, hand, sizePx, effectivePainter)
        : "";
  const cellPaint = (b: TAxis, r: TAxis) => (sizePx: number) =>
    paintCell
      ? paintCell(b, r, sizePx, effectivePainter)
      : data
        ? cellArtworkSrc(
            data,
            b as Flower,
            r as Flower,
            sizePx,
            effectivePainter
          )
        : "";

  let observed = $state(new Set<string>());
  function watch(node: HTMLElement, key: string) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            observed = new Set(observed).add(key);
            io.unobserve(node);
          }
      },
      { rootMargin: "240px" }
    );
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }

  let sel = $state<string | null>(null);
  const selectedKey = $derived(
    soloHand
      ? null
      : selectedPair === undefined
        ? sel
        : selectedPair
          ? `${keyOf(selectedPair.left)}__${keyOf(selectedPair.right)}`
          : null
  );
  /* While one hand is on stage the chosen thing is its header, not a cell:
     the tiles are pairs and none of them is what is playing. */
  const soloKey = $derived(
    soloHand && selectedPair
      ? keyOf(soloHand === "left" ? selectedPair.left : selectedPair.right)
      : null
  );

  /* While one hand is on stage, its header is the flower's place in the grid:
     the flight lands there and leaves from there. It follows the selection, so
     a flower picked on the stage flies back to its own header, in either hand. */
  const headerClaims = (hand: "left" | "right", item: TAxis) =>
    claimSelected && soloHand === hand && soloKey === keyOf(item);

  /* The flight needs its landing place on screen, and a choice made on the
     stage can name a flower scrolled out of view. */
  $effect(() => {
    if (!claimSelected || (!soloKey && !selectedKey)) return;
    wrap
      ?.querySelector<HTMLElement>(".head-button.solo, .cell.sel")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  /* The tiles are one composite control, not one tab stop each: a 12x12
     matrix would otherwise cost 144 Tabs to walk past. One tile carries the
     tab stop (the chosen crossing, else the last one focused, else the first),
     the arrows move between tiles, Home/End reach the row ends, and Ctrl with
     them reaches the corners. Tab leaves the grid in a single step. */
  let anchorRow = $state(0);
  let anchorCol = $state(0);
  function crossingOf(key: string): { row: number; col: number } | null {
    for (let row = 0; row < rowAxis.length; row++) {
      const left = keyOf(rowAxis[row]!);
      for (let col = 0; col < colAxis.length; col++)
        if (`${left}__${keyOf(colAxis[col]!)}` === key) return { row, col };
    }
    return null;
  }
  $effect(() => {
    const crossing = selectedKey ? crossingOf(selectedKey) : null;
    if (!crossing) return;
    anchorRow = crossing.row;
    anchorCol = crossing.col;
  });

  /* A roll's chosen crossing looks like any other until it is drawn; then its
     beat names it. A choice made meanwhile, or a flight, is the answer
     already, and shows at once. */
  let announcedRun = $state(0);
  const choosing = $derived(
    fill.run !== announcedRun &&
      fill.chosen !== null &&
      fill.chosen === selectedKey
  );
  let cancelBeat: (() => void) | null = null;
  $effect(() => {
    const { run, timeline, chosen } = fill;
    const host = wrap;
    const crossing = choosing && chosen ? crossingOf(chosen) : null;
    if (handoff || !crossing) announcedRun = run;
    else if (host && shown) {
      const drawnAt = shapeMatrixRollDrawnAt(crossing.row, crossing.col);
      return timeline.subscribe((elapsed) => {
        if (elapsed < drawnAt) return true;
        announcedRun = run;
        cancelBeat = runShapeMatrixChosenBeat(host, undefined, 0);
        return false;
      });
    }
  });
  $effect(() => {
    void fill;
    void selectedKey;
    return () => {
      cancelBeat?.();
      cancelBeat = null;
    };
  });
  const stopRow = $derived(
    Math.min(anchorRow, Math.max(rowAxis.length - 1, 0))
  );
  const stopCol = $derived(
    Math.min(anchorCol, Math.max(colAxis.length - 1, 0))
  );
  function onGridKeydown(event: KeyboardEvent) {
    const cell = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      "button.cell"
    );
    if (!cell || event.altKey || event.metaKey) return;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    let nextRow = row;
    let nextCol = col;
    switch (event.key) {
      case "ArrowRight":
        nextCol = col + 1;
        break;
      case "ArrowLeft":
        nextCol = col - 1;
        break;
      case "ArrowDown":
        nextRow = row + 1;
        break;
      case "ArrowUp":
        nextRow = row - 1;
        break;
      case "Home":
        nextCol = 0;
        if (event.ctrlKey) nextRow = 0;
        break;
      case "End":
        nextCol = colAxis.length - 1;
        if (event.ctrlKey) nextRow = rowAxis.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    nextRow = Math.max(0, Math.min(nextRow, rowAxis.length - 1));
    nextCol = Math.max(0, Math.min(nextCol, colAxis.length - 1));
    if (nextRow === row && nextCol === col) return;
    anchorRow = nextRow;
    anchorCol = nextCol;
    wrap
      ?.querySelector<HTMLButtonElement>(
        `button.cell[data-row="${nextRow}"][data-col="${nextCol}"]`
      )
      ?.focus();
  }
</script>

<!-- The tile size is container math, not a measurement: it is right in the
     same layout pass that sizes the pane. A shared-element transition captures
     the frame the compact view flips, when a ResizeObserver-fed size would
     still describe the pane the grid was collapsed in. -->
<div
  class="wrap"
  class:has-hint={hint && Boolean(onsolo)}
  bind:this={wrap}
  style="--cols:{cols}; --rows:{rows}; --cell-max:{maxCellPx}px; --cell-min:{minCellPx}px"
>
  {#if rowAxis.length === 0 || colAxis.length === 0}
    <div class="empty">{t("shape_engine_no_flowers")}</div>
  {:else}
    <table class="matrix" aria-label={t("shape_engine_grid_aria")}>
      {#if hint && onsolo}
        <caption class="hint">{t("shape_engine_grid_hint")}</caption>
      {/if}
      <thead>
        <tr>
          <th
            class="corner"
            class:interactive-corner={Boolean(corner)}
            scope="col"
            aria-label={corner ? undefined : t("shape_engine_grid_axes")}
          >
            {@render corner?.()}
          </th>
          {#each colAxis as rf, colIndex (colIndex)}
            <th
              class="colhead"
              class:axis-emphasized={emphasizedAxis === "right" ||
                emphasizedAxis === "both"}
              scope="col"
              title={labelOf(rf)}
            >
              {#if onsolo}
                <button
                  type="button"
                  class="head-button"
                  class:solo={soloHand === "right" && soloKey === keyOf(rf)}
                  aria-label={t("shape_engine_solo_right", {
                    flower: labelOf(rf),
                  })}
                  aria-pressed={soloHand === "right" && soloKey === keyOf(rf)}
                  use:claimedViewTransitionName={{
                    name: SHAPE_MATRIX_ACTIVE_STAGE_NAME,
                    enabled: headerClaims("right", rf),
                  }}
                  onclick={() => onsolo("right", rf)}
                >
                  <ShapeMatrixMandalaArt
                    paint={headerPaint(rf, "right")}
                    drawIn={headerDrawIn(rf, "right", 0, colIndex + 1)}
                    artKey={`right:${keyOf(rf)}:${geometryArtKey}:${painterArtKey}`}
                    alt={t("shape_engine_right_flower", {
                      flower: labelOf(rf),
                    })}
                    claim={headerClaims("right", rf)}
                    finish={handoff && headerClaims("right", rf)}
                  />
                </button>
              {:else}
                <ShapeMatrixMandalaArt
                  paint={headerPaint(rf, "right")}
                  drawIn={headerDrawIn(rf, "right", 0, colIndex + 1)}
                  artKey={`right:${keyOf(rf)}:${geometryArtKey}:${painterArtKey}`}
                  alt={t("shape_engine_right_flower", { flower: labelOf(rf) })}
                />
              {/if}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rowAxis as bf, rowIndex (rowIndex)}
          <tr>
            <th
              class="rowhead"
              class:axis-emphasized={emphasizedAxis === "left" ||
                emphasizedAxis === "both"}
              scope="row"
              title={labelOf(bf)}
            >
              {#if onsolo}
                <button
                  type="button"
                  class="head-button"
                  class:solo={soloHand === "left" && soloKey === keyOf(bf)}
                  aria-label={t("shape_engine_solo_left", {
                    flower: labelOf(bf),
                  })}
                  aria-pressed={soloHand === "left" && soloKey === keyOf(bf)}
                  use:claimedViewTransitionName={{
                    name: SHAPE_MATRIX_ACTIVE_STAGE_NAME,
                    enabled: headerClaims("left", bf),
                  }}
                  onclick={() => onsolo("left", bf)}
                >
                  <ShapeMatrixMandalaArt
                    paint={headerPaint(bf, "left")}
                    drawIn={headerDrawIn(bf, "left", rowIndex + 1, 0)}
                    artKey={`left:${keyOf(bf)}:${geometryArtKey}:${painterArtKey}`}
                    alt={t("shape_engine_left_flower", { flower: labelOf(bf) })}
                    claim={headerClaims("left", bf)}
                    finish={handoff && headerClaims("left", bf)}
                  />
                </button>
              {:else}
                <ShapeMatrixMandalaArt
                  paint={headerPaint(bf, "left")}
                  drawIn={headerDrawIn(bf, "left", rowIndex + 1, 0)}
                  artKey={`left:${keyOf(bf)}:${geometryArtKey}:${painterArtKey}`}
                  alt={t("shape_engine_left_flower", { flower: labelOf(bf) })}
                />
              {/if}
            </th>
            {#each colAxis as rf, colIndex (colIndex)}
              {@const key = `${keyOf(bf)}__${keyOf(rf)}`}
              {@const slotKey = `${rowIndex}:${colIndex}`}
              {@const verdict = overlayFor?.(bf, rf) ?? null}
              <td class="cell-td">
                <button
                  type="button"
                  class="cell"
                  class:sel={selectedKey === key}
                  class:unnamed={choosing && selectedKey === key}
                  class:v-legal={verdict === "legal"}
                  class:v-illegal={verdict === "illegal"}
                  class:v-unsure={verdict === "unsure"}
                  class:dim={dimFor?.(bf, rf) ?? false}
                  use:watch={slotKey}
                  use:claimedViewTransitionName={{
                    name: SHAPE_MATRIX_ACTIVE_STAGE_NAME,
                    enabled: claimSelected && selectedKey === key,
                  }}
                  aria-label={t("shape_engine_cell_pair", {
                    left: labelOf(bf),
                    right: labelOf(rf),
                  })}
                  aria-pressed={pressable ? selectedKey === key : undefined}
                  data-row={rowIndex}
                  data-col={colIndex}
                  tabindex={rowIndex === stopRow && colIndex === stopCol
                    ? 0
                    : -1}
                  onfocus={() => {
                    anchorRow = rowIndex;
                    anchorCol = colIndex;
                  }}
                  onkeydown={onGridKeydown}
                  onclick={() => {
                    sel = key;
                    announcedRun = fill.run;
                    onselect({ left: bf, right: rf });
                  }}
                >
                  {#if observed.has(slotKey)}
                    <span class="artwork">
                      <ShapeMatrixMandalaArt
                        paint={cellPaint(bf, rf)}
                        drawIn={cellDrawIn(bf, rf, rowIndex + 1, colIndex + 1)}
                        artKey={`${key}:${geometryArtKey}:${painterArtKey}`}
                        claim={claimSelected && selectedKey === key}
                        finish={handoff && claimSelected && selectedKey === key}
                      />
                    </span>
                  {/if}
                  <!-- Colour alone did not name the chosen crossing among
                       sixteen red and blue mandalas. As on the relationship
                       chips, the mark sits on the corner of every tile and
                       shows on the chosen one, so choosing moves nothing. -->
                  <span class="sel-mark" aria-hidden="true">
                    <i class="fas fa-check"></i>
                  </span>
                </button>
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  .wrap {
    overflow: auto;
    display: grid;
    height: 100%;
    place-content: safe center;
    background: var(--theme-panel-bg, #0a0f14);
    container-type: size;
    /* The header row and column each carry a 1px stroke outside the tile
       tracks; the fit formula leaves room for it or the table overflows by
       a pixel and grows a scrollbar. */
    --header-stroke: 2px;
    /* Fit the whole grid (headers + cells) into the viewport at whole pixels,
       never below the host's floor (44px by default). When it cannot fit at the
       floor (a large axis on a small viewport) it overflows and scrolls. */
    --cell: round(
      down,
      clamp(
        var(--cell-min, 44px),
        min(
          (100cqw - var(--header-stroke)) / var(--cols),
          (100cqh - var(--header-stroke) - var(--hint-h, 0px)) / var(--rows)
        ),
        var(--cell-max)
      ),
      1px
    );
  }
  /* The hint line's height comes out of the fit, so a grid that fills the
     pane's height still fits with the line over it. */
  .wrap.has-hint {
    --hint-h: 1.75rem;
  }
  .hint {
    caption-side: top;
    min-height: var(--hint-h);
    box-sizing: border-box;
    padding-bottom: 0.375rem;
    color: var(--theme-text-dim, rgb(255 255 255 / 0.72));
    font-size: var(--font-size-compact, 0.8125rem);
    font-weight: 600;
    line-height: 1.35rem;
    text-align: center;
  }
  .empty {
    padding: 48px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.82));
    text-align: center;
    font-size: var(--font-size-min, 14px);
  }

  table.matrix {
    border-collapse: separate;
    border-spacing: 0;
    width: max-content;
    margin: auto;
  }
  th,
  td {
    padding: 0;
  }

  /* The table needs this cell to align its sticky row and column headers. It is
     visually neutral because the colored flower headers already identify both
     axes; another left/right legend reads like a selectable matrix result. */
  .corner {
    position: sticky;
    top: 0;
    left: 0;
    z-index: 5;
    width: var(--cell);
    height: var(--cell);
    border-right: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, #111922);
  }

  .corner.interactive-corner {
    overflow: hidden;
  }

  .colhead {
    position: sticky;
    top: 0;
    z-index: 4;
    width: var(--cell);
    height: var(--cell);
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, #111922);
  }
  .rowhead {
    position: sticky;
    left: 0;
    z-index: 3;
    width: var(--cell);
    height: var(--cell);
    border-right: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, #111922);
  }

  .colhead,
  .rowhead {
    transition:
      background var(--duration-fast)
        var(--transition-easing, var(--ease-standard)),
      box-shadow var(--duration-fast)
        var(--transition-easing, var(--ease-standard));
  }

  .colhead.axis-emphasized {
    background: color-mix(
      in srgb,
      var(--prop-red, #ed1c24) 14%,
      var(--theme-card-bg, #111922)
    );
    box-shadow: inset 0 0 0 2px
      color-mix(in srgb, var(--prop-red-text, #f87171) 72%, transparent);
  }

  .rowhead.axis-emphasized {
    background: color-mix(
      in srgb,
      var(--prop-blue, #2e3192) 18%,
      var(--theme-card-bg, #111922)
    );
    box-shadow: inset 0 0 0 2px
      color-mix(in srgb, var(--prop-blue-text, #818cf8) 72%, transparent);
  }
  /* The art fills the header's content box. Sized to the tile itself it sat
     one border wider than its cell and the whole table overflowed its
     viewport by a few pixels, which is a scrollbar under a grid that fits. */
  /* A header is a button when the host offers the solo: the whole cell, so
     the artwork is the target, with the pressed ring the tiles use. */
  .head-button {
    display: block;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard);
  }

  .head-button:hover {
    border-color: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 45%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 8%,
      transparent
    );
  }

  .head-button:focus-visible {
    outline: 2px solid var(--theme-accent, #f59e0b);
    outline-offset: -2px;
  }

  .head-button.solo {
    border-color: var(--theme-accent, #f59e0b);
    background: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 14%,
      transparent
    );
  }

  /* As on the tiles, the pressed ring would scale into a thick band in flight;
     only the wash travels. */
  :global(html.shape-matrix-morph) .head-button {
    transition: none;
  }
  :global(html.shape-matrix-morph) .head-button.solo {
    border-color: transparent;
  }

  /* The sticky header row and column cover what scrolls under them. */
  .head-button,
  .cell {
    scroll-margin: var(--cell);
  }

  @media (prefers-reduced-motion: reduce) {
    .head-button {
      transition: none;
    }
  }

  .colhead :global(.mandala-art),
  .rowhead :global(.mandala-art) {
    width: 100%;
    height: 100%;
    aspect-ratio: 1;
  }

  .cell-td {
    width: var(--cell);
    height: var(--cell);
  }
  .cell {
    position: relative;
    width: var(--cell);
    height: var(--cell);
    /* The app's button floor would hold a cell at 44px whatever --cell says,
       and a host that asks for smaller would scroll. */
    min-width: 0;
    min-height: 0;
    aspect-ratio: 1;
    display: block;
    padding: 0;
    margin: 0;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
    background: transparent;
    cursor: pointer;
    /* Hover and focus answer inside the cell's own box: a background wash and
       an inset ring, so the grid never shifts. Named properties only. */
    transition:
      background var(--duration-fast)
        var(--transition-easing, var(--ease-standard)),
      box-shadow var(--duration-fast)
        var(--transition-easing, var(--ease-standard));
  }
  .artwork {
    position: absolute;
    inset: 0;
    display: block;
    transform-origin: 50% 50%;
    transition: transform var(--duration-fast)
      var(--transition-easing, var(--ease-standard));
  }
  .cell:hover,
  .cell:focus-visible {
    background: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 18%,
      transparent
    );
    box-shadow: inset 0 0 0 2px var(--theme-accent, #f59e0b);
    z-index: 2;
  }
  /* The artwork itself answers the pointer, but only where hovering is a
     deliberate act. Touch pointers get the ring and wash alone. */
  @media (hover: hover) and (pointer: fine) {
    .cell:hover .artwork,
    .cell:focus-visible .artwork {
      transform: scale(1.08);
    }
  }
  /* The chosen crossing advances on four axes at once, as the chosen
     relationship chip does: ring, wash, glow, mark. A hairline ring alone
     was lost among sixteen red and blue mandalas. */
  .cell.sel:not(.unnamed) {
    outline: none;
    z-index: 2;
    background: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 16%,
      transparent
    );
  }
  .cell.sel::after {
    content: "";
    position: absolute;
    inset: 1px;
    z-index: 2;
    border: 2px solid var(--theme-accent, #f59e0b);
    border-radius: 3px;
    box-shadow:
      inset 0 0 1rem
        color-mix(in srgb, var(--theme-accent, #f59e0b) 30%, transparent),
      0 0 0.75rem
        color-mix(in srgb, var(--theme-accent, #f59e0b) 45%, transparent);
    pointer-events: none;
    transition: opacity var(--duration-fast)
      var(--transition-easing, var(--ease-standard));
  }
  .sel-mark {
    position: absolute;
    top: 0.3rem;
    inset-inline-end: 0.3rem;
    z-index: 3;
    display: grid;
    place-items: center;
    width: clamp(
      min(0.85rem, calc(var(--cell) * 0.4)),
      calc(var(--cell) * 0.13),
      1.5rem
    );
    height: clamp(
      min(0.85rem, calc(var(--cell) * 0.4)),
      calc(var(--cell) * 0.13),
      1.5rem
    );
    border-radius: 999px;
    /* A light tint of the accent, as on the chips: the accent at full
       strength is mid-dark in several themes and a small mark on it read
       as a coloured dot rather than a check. */
    background: color-mix(in srgb, var(--theme-accent, #f59e0b) 32%, white);
    box-shadow: 0 0 0 2px var(--theme-panel-bg, #101721);
    color: #06090d;
    font-size: clamp(0.5rem, calc(var(--cell) * 0.065), 0.8rem);
    opacity: 0;
    transform: scale(0.5);
    pointer-events: none;
    transition:
      opacity var(--duration-fast)
        var(--transition-easing, var(--ease-standard)),
      transform var(--duration-fast)
        var(--transition-easing, var(--ease-standard));
  }
  .cell.sel:not(.unnamed) .sel-mark {
    opacity: 1;
    transform: scale(1);
  }
  /* A roll's crossing, until its drawing is done and its beat names it. */
  .cell.unnamed::after {
    opacity: 0;
  }
  /* The selected tile's box is the rectangle that flies to the detail stage.
     Its hairline rings would scale into thick bands mid-flight; the flat
     wash scales cleanly, so only the rings step aside for the morph. */
  :global(html.shape-matrix-morph) .cell.sel::after {
    opacity: 0;
  }
  :global(html.shape-matrix-morph) .cell.sel .sel-mark {
    opacity: 0;
  }
  /* The tile that just lost the selection must not carry its mark or ring
     into the snapshot of the page the flight leaves behind. */
  :global(html.shape-matrix-morph) .cell::after,
  :global(html.shape-matrix-morph) .cell .sel-mark {
    transition: none;
  }
  :global(html.shape-matrix-morph) .cell:hover,
  :global(html.shape-matrix-morph) .cell:focus-visible {
    box-shadow: none;
  }
  /* A hover ring still fading out, or the cell's hairline border, would scale
     into a thick band around the flower. */
  :global(html.shape-matrix-morph) .cell {
    transition: none;
  }
  :global(html.shape-matrix-morph) .cell.sel {
    border-color: transparent;
  }
  .cell:focus-visible {
    outline: 2px solid var(--theme-text, #fff);
    outline-offset: -2px;
    z-index: 2;
    position: relative;
  }

  /* Verdict tints: inset ring + wash, so the cell box never changes size. */
  .cell.v-legal {
    box-shadow: inset 0 0 0 2px
      color-mix(in srgb, var(--semantic-success, #4ade80) 85%, transparent);
    background: color-mix(
      in srgb,
      var(--semantic-success, #4ade80) 12%,
      transparent
    );
  }
  .cell.v-illegal {
    box-shadow: inset 0 0 0 2px
      color-mix(in srgb, var(--semantic-error, #f87171) 85%, transparent);
    background: color-mix(
      in srgb,
      var(--semantic-error, #f87171) 14%,
      transparent
    );
  }
  .cell.v-unsure {
    box-shadow: inset 0 0 0 2px
      color-mix(in srgb, var(--semantic-warning, #facc15) 80%, transparent);
    background: color-mix(
      in srgb,
      var(--semantic-warning, #facc15) 10%,
      transparent
    );
  }
  .cell.dim {
    opacity: 0.25;
  }

  /* The Surprise reveal names the chosen crossing: its row and column
     headers light in their hand colour and the tile's ring brightens, then
     all three settle back to the ordinary selection. */
  .rowhead:global(.reveal-chosen) {
    background: color-mix(
      in srgb,
      var(--prop-blue, #2e3192) 34%,
      var(--theme-card-bg, #111922)
    );
    box-shadow: inset 0 0 0 2px var(--prop-blue-text, #818cf8);
  }
  .colhead:global(.reveal-chosen) {
    background: color-mix(
      in srgb,
      var(--prop-red, #ed1c24) 26%,
      var(--theme-card-bg, #111922)
    );
    box-shadow: inset 0 0 0 2px var(--prop-red-text, #f87171);
  }
  .cell:global(.reveal-chosen) {
    z-index: 3;
    background: color-mix(
      in srgb,
      var(--theme-accent, #f59e0b) 22%,
      transparent
    );
    box-shadow: inset 0 0 0 2px var(--theme-accent, #f59e0b);
  }

  @media (prefers-reduced-motion: reduce) {
    .cell,
    .artwork,
    .sel-mark,
    .colhead,
    .rowhead {
      transition: none;
    }
    /* The ring and wash still answer; only the artwork motion is dropped. */
    .cell:hover .artwork,
    .cell:focus-visible .artwork {
      transform: none;
    }
  }
</style>
