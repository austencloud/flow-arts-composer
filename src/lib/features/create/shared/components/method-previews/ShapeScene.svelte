<script lang="ts">
  /**
   * ShapeScene
   *
   * Mirrors: Shape (the Shape Matrix). Each turn is a Surprise roll: a new
   * page of the matrix and a new crossing on it, as the Matrix rolls them
   * (nextShapePage, nextShapeSpot). The corner redraws the way the Matrix
   * grid draws a roll (shape-matrix-draw-in): corner outward, each header's
   * and tile's old line unwinds and the new one draws on. Once the chosen
   * crossing is drawn it lights with the two headers that name it
   * (runShapeMatrixChosenBeat), as the finger taps it. The tile grows into
   * the stage as the Matrix's tile-to-hero morph does, and its mandala draws
   * itself with the guide painter's reveal (createCellRevealFrame,
   * renderCell's twin). The finished drawing is the tile's own picture.
   *
   * The corner starts on the page the Matrix opens on
   * (SHAPE_MATRIX_DEFAULT_TURN), traced with the user's props and painted in
   * their hand colors. The next page's paths and tiles paint in the
   * background, one per task; a turn whose page is not ready yet rolls only
   * a new crossing. The table keeps the Matrix's class names (rowhead,
   * colhead, cell, sel) because the chosen beat finds its targets by them.
   *
   * Finished picture: the last roll's corner with its chosen tile marked,
   * and that tile's mandala complete on the stage.
   */
  import { onDestroy, onMount, tick } from "svelte";
  import { EASE_OUT } from "#lib/shared/transitions/motion.js";
  import type { GhostState } from "#lib/shared/attract/services/attract-ghost.svelte.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import {
    runAtBackgroundPriority,
    runAtUserVisiblePriority,
    yieldToScheduler,
  } from "#lib/shared/foundation/utils/background-scheduling.js";
  import type { MandalaGuideRevealFrame } from "#lib/shared/mandala/services/mandala-guide-image.js";
  import {
    runShapeMatrixChosenBeat,
    SHAPE_MATRIX_REVEAL_CHOSEN_CLASS,
    type RevealAnimator,
  } from "@tka/shape-engine/app/services/shape-matrix-reveal.js";
  import ShapeMatrixMandalaArt from "@tka/shape-engine/components/ShapeMatrixMandalaArt.svelte";
  import { flowerKey, type Flower } from "@tka/shape-domain";
  import { propPairFromLegacy } from "@tka/shape-engine/services/prop-pair.js";
  import {
    cellArtworkSrc,
    headerArtworkSrc,
    shapeMatrixArtworkPainterForColors,
  } from "@tka/shape-engine/services/shape-matrix-artwork.js";
  import {
    loadShapeMatrix,
    type ShapeMatrixData,
  } from "@tka/shape-engine/services/shape-matrix-flowers.js";
  import {
    SHAPE_MATRIX_DRAWN,
    createShapeMatrixDrawInTimeline,
    shapeMatrixFillTurn,
    shapeMatrixRollDrawnAt,
    type MandalaArtDrawIn,
    type ShapeMatrixDrawInTimeline,
    type ShapeMatrixFill,
  } from "@tka/shape-engine/services/shape-matrix-draw-in.js";
  import {
    createCellRevealFrame,
    createHeaderRevealFrame,
  } from "@tka/shape-engine/services/shape-matrix-render.js";
  import MethodPreviewFinger from "./MethodPreviewFinger.svelte";
  import {
    cellCenter,
    type ShapeLayout,
    shapeCellRect,
    shapeLayout,
    shapeStageCovers,
    transformOnto,
  } from "./method-preview-compositions";
  import {
    placeGhost,
    sceneGhost,
    tapAt,
    type SceneRun,
  } from "./method-preview-run";
  import { playSceneTurns } from "./method-preview-scene-turns.svelte";
  import type { MethodPreviewSceneProps } from "./method-preview-scenes";
  import {
    nextShapePage,
    nextShapeSpot,
    SHAPE_PREVIEW_FIRST_PAGE,
    SHAPE_PREVIEW_TIMING,
    shapeCorner,
    type ShapePage,
    type ShapeSpot,
  } from "./method-preview-shape";

  /** The Matrix reveal's easing. */
  const EASE = EASE_OUT;

  /** A page and its lit crossing; no spot yet means the layout's own. */
  interface ShapeRoll {
    page: ShapePage;
    spot: ShapeSpot | null;
  }

  /** The page the Matrix opens on, lit where the layout puts the light. */
  const FIRST_ROLL: ShapeRoll = { page: SHAPE_PREVIEW_FIRST_PAGE, spot: null };

  /** The roll's crossing, or the layout's when it falls outside the corner. */
  function spotIn(box: ShapeLayout, spot: ShapeSpot | null): ShapeSpot {
    return spot && spot.row < box.rows && spot.column < box.columns
      ? spot
      : box.chosen;
  }

  let {
    playing,
    turn,
    shape,
    width,
    height,
    accent,
    onready,
  }: MethodPreviewSceneProps = $props();

  let root = $state<HTMLElement | null>(null);
  let table = $state<HTMLTableElement | null>(null);
  let stage = $state<HTMLElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);
  let pose = $state.raw<GhostState | null>(null);
  let data = $state.raw<ShapeMatrixData | null>(null);
  /** Tiles with artwork so far, in reveal order. Each paints in its own task. */
  let paintedTiles = $state(0);
  /** The stage's laid-out content box, in CSS px (bind:clientWidth). */
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  /** False while the corner rebuilds: the tiles under the stage show then. */
  let stageShown = $state(true);
  /** True while the tapped tile grows into the stage. */
  let growing = $state(false);
  /** The page and crossing the corner shows. Each turn rolls both. */
  let shown = $state.raw<ShapeRoll>(FIRST_ROLL);
  /** The roll the stage draws: the corner's, once the old drawing fades. */
  let staged = $state.raw<ShapeRoll>(FIRST_ROLL);
  /**
   * The corner's drawing: its first picture shows at once, and each roll
   * redraws it on a fresh clock, as the Matrix grid does.
   */
  let fill = $state.raw<ShapeMatrixFill>({
    run: 0,
    timeline: SHAPE_MATRIX_DRAWN,
  });
  /** False while a roll draws: the chosen crossing is marked once drawn. */
  let named = $state(true);

  const layout = $derived(shapeLayout(shape, width, height));
  const chosen = $derived(layout ? spotIn(layout, shown.spot) : null);
  /** Where the stage stands: its own place, or on the tile it draws. */
  const stageRect = $derived.by(() => {
    if (!layout) return null;
    if (layout.grows) return layout.stage;
    const spot = spotIn(layout, staged.spot);
    return shapeCellRect(layout, spot.row, spot.column);
  });
  /** The cells the finished stage sits over, as "row:column". */
  const coveredCells = $derived.by(() => {
    const keys = new Set<string>();
    if (!layout || !stageRect) return keys;
    const box = { ...layout, stage: stageRect };
    for (let row = 0; row < layout.rows; row++) {
      for (let column = 0; column < layout.columns; column++) {
        if (shapeStageCovers(box, row, column)) keys.add(`${row}:${column}`);
      }
    }
    return keys;
  });
  const corner = $derived(
    data && layout ? shapeCorner(data.axis, layout, shown.page) : null
  );
  /** The staged tile's row flower (blue hand) and column flower (red hand). */
  const stagedPair = $derived.by(() => {
    if (!data || !layout) return null;
    const spot = spotIn(layout, staged.spot);
    const page = shapeCorner(data.axis, layout, staged.page);
    const left = page.rows[spot.row];
    const right = page.columns[spot.column];
    return left && right ? { left, right } : null;
  });
  // The Matrix's stills follow the user's saved hand colors (ShapeMatrixGrid).
  const painter = $derived(
    shapeMatrixArtworkPainterForColors(getSettings().primaryPropColors)
  );
  const headCount = $derived(
    corner && layout
      ? corner.rows.length + (layout.columnHeads ? corner.columns.length : 0)
      : 0
  );

  let disposed = false;
  let announced = false;
  /** The page the next roll opens, and whether its tiles have painted. */
  let upcoming: ShapePage | null = null;
  let upcomingReady = false;
  /** Bumped per preparation, so a newer one stops an older one. */
  let preparation = 0;
  /** True while a turn draws the stage; the finished picture waits. */
  let revealing = false;
  let frame: MandalaGuideRevealFrame | null = null;
  let frameKey = "";
  let frameCanvas: HTMLCanvasElement | null = null;
  /** Animations and timers a turn started, so settle can end them. */
  let animations: Animation[] = [];
  let timers: ReturnType<typeof setTimeout>[] = [];

  function track(
    element: Element,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ): Animation | null {
    const target = element as HTMLElement;
    if (typeof target.animate !== "function") return null;
    const animation = target.animate(keyframes, options);
    animations.push(animation);
    return animation;
  }

  /** The Matrix reveal's animator, recording what it starts. */
  const tracker: RevealAnimator = {
    animate: (element, keyframes, options) => {
      track(element, keyframes, options);
    },
    // No turn starts under reduced motion (plan: Spec Corrections 10).
    reducedMotion: () => false,
    setTimeout: (fn, ms) => {
      const id = setTimeout(fn, ms);
      timers.push(id);
      return id;
    },
  };

  function stopTracked(): void {
    for (const animation of animations) animation.cancel();
    for (const id of timers) clearTimeout(id);
    animations = [];
    timers = [];
  }

  function cellOrder(row: number, column: number): number {
    return headCount + row * (corner?.columns.length ?? 0) + column;
  }

  function isChosen(row: number, column: number): boolean {
    return row === chosen?.row && column === chosen?.column;
  }

  // The Matrix grid's draw-in for each header and tile, in the user's hand
  // colors (ShapeMatrixGrid's revealOptions), so a finished line is the
  // still that replaces it. Headers are row or column 0 of the fill.
  function revealOptions() {
    const colors = getSettings().primaryPropColors;
    return colors ? { colors: { left: colors.left, right: colors.right } } : {};
  }

  function headerDrawIn(
    matrix: ShapeMatrixData,
    flower: Flower,
    hand: "left" | "right",
    row: number,
    column: number
  ): MandalaArtDrawIn {
    return {
      ...shapeMatrixFillTurn(fill, row, column, () => true),
      frame: (target, sizePx) => {
        const paths = (hand === "left" ? matrix.left : matrix.right).get(
          flowerKey(flower)
        );
        return paths
          ? createHeaderRevealFrame(
              target,
              paths,
              hand,
              sizePx,
              matrix.clubTipDx,
              revealOptions()
            )
          : null;
      },
    };
  }

  function cellDrawIn(
    matrix: ShapeMatrixData,
    rowFlower: Flower,
    columnFlower: Flower,
    row: number,
    column: number
  ): MandalaArtDrawIn {
    return {
      ...shapeMatrixFillTurn(fill, row, column, () => true),
      frame: (target, sizePx) => {
        const left = matrix.left.get(flowerKey(rowFlower));
        const right = matrix.right.get(flowerKey(columnFlower));
        return left && right
          ? createCellRevealFrame(
              target,
              left,
              right,
              sizePx,
              matrix.clubTipDx,
              revealOptions()
            )
          : null;
      },
    };
  }

  /**
   * Wait until a fill's clock reaches `ms`. True when it did, false when the
   * turn ended first. The clock counts painted frames, as the tiles do.
   */
  function waitForFill(
    run: SceneRun,
    timeline: ShapeMatrixDrawInTimeline,
    ms: number
  ): Promise<boolean> {
    return new Promise((resolve) => {
      if (run.aborted) return resolve(false);
      if (timeline.elapsed() >= ms) return resolve(true);
      const stop = timeline.subscribe((elapsed) => {
        if (elapsed < ms) return true;
        resolve(true);
        return false;
      });
      run.onAbort(() => {
        stop();
        resolve(false);
      });
    });
  }

  /**
   * The stage's reveal frame for the staged tile. It is made again when the
   * box, the roll, the colors, or the canvas change; its finished paint is
   * the tile's picture at the stage's size. The colors and size follow live;
   * the props load once, at mount.
   */
  function stageFrame(): MandalaGuideRevealFrame | null {
    const target = canvas;
    const box = layout;
    const matrix = data;
    const pair = stagedPair;
    if (!target || !box || !matrix || !pair) return null;
    const colors = getSettings().primaryPropColors ?? undefined;
    const dpr =
      typeof window !== "undefined" ? (window.devicePixelRatio ?? 1) : 1;
    // A border snaps to device pixels (a 1px border is 1 device pixel at a
    // ratio of 1.5), so the box minus two CSS pixels can be a pixel short.
    // The laid-out box is the truth, and a tile measures itself the same way
    // (ShapeMatrixMandalaArt), so the stage matches the tile's own picture.
    const measured = Math.round(Math.min(stageWidth, stageHeight));
    const size = measured > 0 ? measured : box.stage.size - 2;
    const key = [
      size,
      dpr,
      matrix.geometryKey,
      matrix.props.left,
      matrix.props.right,
      flowerKey(pair.left),
      flowerKey(pair.right),
      colors?.left,
      colors?.right,
    ].join("|");
    // A stage that remounts at the same size is a new canvas.
    if (key !== frameKey || target !== frameCanvas) {
      frameKey = key;
      frameCanvas = target;
      frame = createCellRevealFrame(
        target,
        matrix.left.get(flowerKey(pair.left))!,
        matrix.right.get(flowerKey(pair.right))!,
        size,
        matrix.clubTipDx,
        { colors, dpr }
      );
    }
    return frame;
  }

  // The finished stage follows the box, the props, and the colors.
  $effect(() => {
    const finished = stageFrame();
    if (finished && !revealing) finished.paint(1);
  });

  // The card mounts this scene from an idle callback, and a yield inherits
  // that callback's background priority: each of the many yields in
  // `prepare` would then wait behind the other scenes' work, and Shape
  // would miss the reveal wave. The board is what the card waits on.
  onMount(() => {
    void runAtUserVisiblePriority(prepare);
  });

  onDestroy(() => {
    disposed = true;
    stopTracked();
  });

  /**
   * Load the matrix the way the Matrix does, for the user's props. A
   * flower's paths are built on first use and each tile paints a raster, so
   * both happen one per task: the board never stalls for the whole corner.
   */
  async function prepare(): Promise<void> {
    let matrix: ShapeMatrixData;
    try {
      matrix = await loadShapeMatrix(propPairFromLegacy(getSettings()));
    } catch (error) {
      console.warn("[method preview] Shape could not load the matrix", error);
      return;
    }
    const box = layout;
    if (disposed || !box) return;
    const warm = shapeCorner(matrix.axis, box);
    const builds = [
      ...warm.rows.map((flower) => () => matrix.left.get(flowerKey(flower))),
      ...warm.columns.map(
        (flower) => () => matrix.right.get(flowerKey(flower))
      ),
    ];
    for (const build of builds) {
      build();
      await yieldToScheduler();
      if (disposed) return;
    }
    data = matrix;
    await tick();
    const tiles =
      headCount + (corner ? corner.rows.length * corner.columns.length : 0);
    for (let count = 1; count <= tiles; count++) {
      paintedTiles = count;
      await tick();
      await yieldToScheduler();
      if (disposed) return;
    }
    // Any later corner (a resized box) paints at once.
    paintedTiles = Number.POSITIVE_INFINITY;
    await tick();
    const finished = stageFrame();
    if (!finished || announced) return;
    finished.paint(1);
    announced = true;
    onready();
    // The next page has no deadline: paint it behind the other cards.
    runAtBackgroundPriority(() => void prepareNextPage());
  }

  /** The side a header's or tile's artwork measures, as the art does. */
  function artSide(host: ParentNode, selector: string): number {
    const art = host.querySelector<HTMLElement>(`${selector} .mandala-art`);
    return art ? Math.round(Math.min(art.clientWidth, art.clientHeight)) : 0;
  }

  /**
   * Roll the next page and paint it ahead, one path or tile per task, at the
   * sizes the corner's artwork measures now. The rasters land in the
   * artwork cache, so the swap at the next turn paints nothing.
   */
  async function prepareNextPage(): Promise<void> {
    const box = layout;
    const matrix = data;
    const host = table;
    if (!box || !matrix || !host) return;
    const current = ++preparation;
    const next = nextShapePage(shown.page, matrix.axis, box);
    upcoming = next;
    upcomingReady = false;
    const ink = painter;
    const rowSide = artSide(host, ".rowhead");
    const columnSide = artSide(host, ".colhead");
    const cellSide = artSide(host, ".cell");
    const page = shapeCorner(matrix.axis, box, next);
    const steps = [
      ...page.rows.map((flower) => () => matrix.left.get(flowerKey(flower))),
      ...page.columns.map(
        (flower) => () => matrix.right.get(flowerKey(flower))
      ),
      ...page.rows.map(
        (flower) => () => headerArtworkSrc(matrix, flower, "left", rowSide, ink)
      ),
      ...page.columns.map(
        (flower) => () =>
          headerArtworkSrc(matrix, flower, "right", columnSide, ink)
      ),
      ...page.rows.flatMap((left) =>
        page.columns.map(
          (right) => () => cellArtworkSrc(matrix, left, right, cellSide, ink)
        )
      ),
    ];
    for (const step of steps) {
      await yieldToScheduler();
      if (disposed || current !== preparation) return;
      step();
    }
    upcomingReady = true;
  }

  function settle(): void {
    stopTracked();
    staged = shown;
    // A cut ends the corner's drawing too: every tile shows its picture.
    fill = { run: fill.run, timeline: SHAPE_MATRIX_DRAWN };
    named = true;
    revealing = false;
    stageShown = true;
    growing = false;
    pose = null;
    root
      ?.querySelectorAll(`.${SHAPE_MATRIX_REVEAL_CHOSEN_CLASS}`)
      .forEach((element) =>
        element.classList.remove(SHAPE_MATRIX_REVEAL_CHOSEN_CLASS)
      );
    stageFrame()?.paint(1);
  }

  /** Draw the stage's mandala from its first stroke to the finished tile. */
  function drawStage(run: SceneRun): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame !== "function") {
        resolve(true);
        return;
      }
      const startedAt = performance.now();
      let id = 0;
      const step = (now: number) => {
        const progress = Math.min(
          1,
          Math.max(0, (now - startedAt) / SHAPE_PREVIEW_TIMING.drawMs)
        );
        stageFrame()?.paint(progress);
        if (progress >= 1) {
          resolve(true);
          return;
        }
        id = requestAnimationFrame(step);
      };
      id = requestAnimationFrame(step);
      run.onAbort(() => {
        cancelAnimationFrame(id);
        resolve(false);
      });
    });
  }

  async function play(run: SceneRun): Promise<void> {
    const box = layout;
    const host = table;
    const stageBox = stage;
    const lit = chosen;
    if (!box || !host || !stageBox || !lit || !stageFrame()) return;
    revealing = true;
    // The Surprise: a new page once it has painted, and a new crossing. The
    // corner redraws on a fresh clock, and the crossing is not marked until
    // it is drawn.
    const ready = upcomingReady ? upcoming : null;
    shown = { page: ready ?? shown.page, spot: nextShapeSpot(lit, box) };
    fill = { run: fill.run + 1, timeline: createShapeMatrixDrawInTimeline() };
    named = false;
    if (ready || !upcoming) void prepareNextPage();
    await tick();
    if (run.aborted) return;
    const { timeline } = fill;
    const spot = spotIn(box, shown.spot);
    const chosenRect = shapeCellRect(box, spot.row, spot.column);
    const target = cellCenter(chosenRect);
    const drawnAt = shapeMatrixRollDrawnAt(spot.row, spot.column);

    // The finished stage steps aside while the corner redraws, and the tiles
    // under it show again at once.
    stageShown = false;
    const stageOut = track(stageBox, [{ opacity: 1 }, { opacity: 0 }], {
      duration: SHAPE_PREVIEW_TIMING.stageOutMs,
      easing: "ease-in",
      fill: "forwards",
    });

    // Once the chosen crossing is drawn, it lights with its two headers.
    const naming = waitForFill(run, timeline, drawnAt).then(async (drawn) => {
      if (!drawn) return;
      named = true;
      await tick();
      if (!run.aborted) runShapeMatrixChosenBeat(host, tracker, 0);
    });

    if (!(await run.wait(SHAPE_PREVIEW_TIMING.restageMs))) return;
    // The old drawing has faded, so the stage takes the new crossing now.
    staged = shown;
    const setsOff = drawnAt - SHAPE_PREVIEW_TIMING.tapLeadMs;
    if (!(await waitForFill(run, timeline, setsOff))) return;
    const finger = sceneGhost(run, () => root);
    pose = finger.ghost;
    placeGhost(
      finger,
      Math.max(0, target.x - box.cell * 0.6),
      Math.min(height, target.y + box.cell * 0.45)
    );
    if (!(await tapAt(finger, run, target.x, target.y))) return;
    await naming;
    if (!(await run.wait(SHAPE_PREVIEW_TIMING.growDelayMs))) return;

    // The tapped tile grows into the stage and its mandala draws itself. The
    // Matrix morphs a tile into its hero with a page-wide view transition;
    // the preview moves its own stage, starting over the tile.
    finger.ghost.visible = false;
    stageFrame()?.paint(0);
    // The tiles under the stage fade out as it grows over them.
    stageShown = true;
    growing = true;
    track(
      stageBox,
      [
        {
          opacity: 0,
          transform: transformOnto(stageRect ?? box.stage, chosenRect),
        },
        { opacity: 1, offset: 0.35 },
        { opacity: 1, transform: "none" },
      ],
      { duration: SHAPE_PREVIEW_TIMING.growMs, easing: EASE }
    );
    stageOut?.cancel();
    if (!(await drawStage(run))) return;
    settle();
  }

  playSceneTurns(() => ({ playing, turn }), play, {
    root: () => root,
    settle,
  });
</script>

<div
  class="scene"
  class:growing
  bind:this={root}
  style:--accent={accent}
  style:--grow-ms="{SHAPE_PREVIEW_TIMING.growMs}ms"
>
  {#if layout && corner && data}
    {@const matrix = data}
    <table
      class="matrix"
      bind:this={table}
      style:left="{layout.x}px"
      style:top="{layout.y}px"
      style:--cell="{layout.cell}px"
      style:--columns={corner.columns.length + 1}
    >
      {#if layout.columnHeads}
        <thead>
          <tr>
            <th class="corner"></th>
            {#each corner.columns as flower, column (column)}
              <th class="colhead">
                {#if corner.rows.length + column < paintedTiles}
                  <ShapeMatrixMandalaArt
                    instant
                    paint={(size) =>
                      headerArtworkSrc(matrix, flower, "right", size, painter)}
                    artKey={`right:${flowerKey(flower)}`}
                    drawIn={headerDrawIn(matrix, flower, "right", 0, column + 1)}
                  />
                {/if}
              </th>
            {/each}
          </tr>
        </thead>
      {/if}
      <tbody>
        {#each corner.rows as rowFlower, row (row)}
          <tr>
            <th class="rowhead">
              {#if row < paintedTiles}
                <ShapeMatrixMandalaArt
                  instant
                  paint={(size) =>
                    headerArtworkSrc(matrix, rowFlower, "left", size, painter)}
                  artKey={`left:${flowerKey(rowFlower)}`}
                  drawIn={headerDrawIn(matrix, rowFlower, "left", row + 1, 0)}
                />
              {/if}
            </th>
            {#each corner.columns as columnFlower, column (column)}
              <td class="cell-td">
                <span
                  class="cell"
                  class:sel={named && isChosen(row, column)}
                  class:covered={stageShown &&
                    coveredCells.has(`${row}:${column}`)}
                >
                  {#if cellOrder(row, column) < paintedTiles}
                    <span class="artwork">
                      <ShapeMatrixMandalaArt
                        instant
                        paint={(size) =>
                          cellArtworkSrc(
                            matrix,
                            rowFlower,
                            columnFlower,
                            size,
                            painter
                          )}
                        artKey={`${flowerKey(rowFlower)}__${flowerKey(columnFlower)}`}
                        drawIn={cellDrawIn(
                          matrix,
                          rowFlower,
                          columnFlower,
                          row + 1,
                          column + 1
                        )}
                      />
                    </span>
                  {/if}
                </span>
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  {#if stageRect}
    <div
      class="stage"
      bind:this={stage}
      bind:clientWidth={stageWidth}
      bind:clientHeight={stageHeight}
      style:left="{stageRect.x}px"
      style:top="{stageRect.y}px"
      style:width="{stageRect.size}px"
      style:height="{stageRect.size}px"
    >
      <canvas bind:this={canvas}></canvas>
    </div>
  {/if}
  <MethodPreviewFinger {pose} />
</div>

<style>
  .scene {
    position: relative;
    width: 100%;
    height: 100%;
  }

  /* Grid tracks, not table layout: every tile is exactly --cell, so tiles
     sit where the composition put them. The table elements stay because the
     reveal finds a tile's row with closest("tr"). Its own stacking context
     keeps the chosen tile's ring under the stage. */
  .matrix {
    position: absolute;
    z-index: 0;
    display: grid;
    grid-template-columns: repeat(var(--columns), var(--cell));
    grid-auto-rows: var(--cell);
    margin: 0;
    border-spacing: 0;
  }

  .matrix thead,
  .matrix tbody,
  .matrix tr {
    display: contents;
  }

  .matrix th,
  .matrix td {
    box-sizing: border-box;
    width: var(--cell);
    height: var(--cell);
    padding: 0;
  }

  /* The Matrix's headers and tiles (ShapeMatrixGrid). */
  .corner {
    border-right: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: transparent;
  }

  .colhead {
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, #111922);
  }

  .rowhead {
    border-right: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-card-bg, #111922);
  }

  .colhead,
  .rowhead,
  .cell {
    transition:
      background var(--duration-fast)
        var(--transition-easing, var(--ease-standard)),
      box-shadow var(--duration-fast)
        var(--transition-easing, var(--ease-standard));
  }

  .cell {
    position: relative;
    display: block;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
  }

  .artwork {
    position: absolute;
    inset: 0;
    display: block;
  }

  /* The chosen crossing: the Matrix's wash and ring, in the method color. */
  .cell.sel {
    z-index: 2;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }

  .cell.sel::after {
    content: "";
    position: absolute;
    inset: 1px;
    z-index: 2;
    border: 2px solid var(--accent);
    border-radius: 3px;
    pointer-events: none;
  }

  /* The Surprise reveal names the chosen crossing (ShapeMatrixGrid). */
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
    background: color-mix(in srgb, var(--accent) 22%, transparent);
    box-shadow: inset 0 0 0 2px var(--accent);
  }

  /* The finished stage's background is translucent by design, so the tiles
     under it hide while it shows. The reveal animates .cell opacity itself,
     so a covered tile hides its contents and decorations instead. These
     rules sit after .cell.sel and the reveal highlight so they win. */
  .cell.covered,
  .cell.covered:global(.reveal-chosen) {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  .cell.covered .artwork,
  .cell.covered::after {
    opacity: 0;
  }

  /* The fade runs only while the tile grows into the stage. Uncovering when
     a turn starts, or after a cut, is instant. */
  .scene.growing .cell {
    transition:
      background var(--grow-ms) var(--ease-out),
      border-color var(--grow-ms) var(--ease-out),
      box-shadow var(--grow-ms) var(--ease-out);
  }

  .scene.growing .cell .artwork,
  .scene.growing .cell::after {
    transition: opacity var(--grow-ms) var(--ease-out);
  }

  /* The stage the chosen tile grows into, like the Matrix's detail hero. */
  .stage {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
    border-radius: 4px;
    background: var(--theme-card-bg, #111922);
    transform-origin: 0 0;
  }

  .stage::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px
      color-mix(in srgb, var(--accent) 55%, transparent);
    pointer-events: none;
  }

  .stage canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  @media (prefers-reduced-motion: reduce) {
    .colhead,
    .rowhead,
    .cell,
    .scene.growing .cell,
    .scene.growing .cell .artwork,
    .scene.growing .cell::after {
      transition: none;
    }
  }
</style>
