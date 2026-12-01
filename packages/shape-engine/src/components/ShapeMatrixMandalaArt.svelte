<!-- packages/shape-engine/src/components/ShapeMatrixMandalaArt.svelte
  The one Shape Matrix mandala artwork primitive. A matrix tile and the
  detail hero's cold floor are two instances of THIS component, each asking
  the shared guide painter (shape-matrix-artwork.ts) for an image at its own
  measured pixel size — so the strokes are the animator's strokes at every
  size, never a scaled raster.

  `claim` stamps the shared `view-transition-name` through the name registry,
  so only the endpoint that currently owns the artwork carries it and the
  native shared-element transition can morph one instance into the other.

  It fills its parent (which must own a square box). A change of `artKey`
  (a different flower or pair) crossfades in place through the shared
  Crossfade primitive; a resize repaints the current image without one.

  `drawIn` draws a picture on with the guide painter's reveal (the still's
  progressive twin) before the still shows. The reveal's last frame is the
  still, so the image takes over in the same frame with no fade. The first
  fill draws onto an empty tile. Each later run, a Surprise roll, keeps the
  old still up until this tile's turn, unwinds its line and draws the new.
  A run that `redraws` one hand (a ratio edit to one axis) unwinds and draws
  only that hand's line; the other stays whole throughout. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Crossfade } from "@austencloud/motion";
  import {
    shapeMatrixDrawPose,
    shapeMatrixDraws,
    shapeMatrixDrawTurnEnd,
    shapeMatrixOldLine,
    shapeMatrixOldLineCarried,
    type MandalaArtDrawIn,
    type ShapeMatrixOldLine,
  } from "../services/shape-matrix-draw-in";
  import { claimedViewTransitionName } from "#lib/shared/transitions/claimed-view-transition-name.js";
  import { DURATION, STAGGER } from "@austencloud/motion";
  import {
    registerMandalaArtMeasurer,
    SHAPE_MATRIX_ACTIVE_MANDALA_NAME,
  } from "../services/shape-matrix-artwork";

  let {
    paint,
    artKey,
    alt = "",
    claim = false,
    instant = false,
    finish = false,
    drawIn,
  }: {
    /** Image source for a square of `sizePx` CSS pixels; "" paints nothing. */
    paint: (sizePx: number) => string;
    /** Identity of the artwork; changing it crossfades, resizing does not. */
    artKey: string;
    alt?: string;
    /** True on the ONE instance that owns the shared-element name right now. */
    claim?: boolean;
    /**
     * Show the current source with no crossfade. A shared-element transition
     * snapshots the element the frame it changes; a crossfade in progress
     * would put the OUTGOING image in that snapshot.
     */
    instant?: boolean;
    /**
     * A flight is taking this art's picture: a drawing in progress shows
     * whole, on the canvas it is already in. A fresh image might not have
     * decoded by the time the browser takes its snapshot.
     */
    finish?: boolean;
    /** Draw the picture on instead of fading it in. */
    drawIn?: MandalaArtDrawIn;
  } = $props();

  let host = $state<HTMLDivElement | null>(null);
  let side = $state(0);
  // A pane folded shut keeps the picture it had, at the size it had, and
  // paints nothing new: no resize repaint as its box shrinks to the tile's
  // smallest size on the way out, and no fresh pair painted at a size it is
  // about to leave. Unseen, those repaints cost the tap 50 ms. The pane
  // opening again measures its real size and paints once.
  let held = $state(false);
  let lastSrc = "";
  const src = $derived.by(() => {
    if (held && lastSrc) return lastSrc;
    lastSrc = side > 0 ? paint(side) : "";
    return lastSrc;
  });

  /** The last run this art is through with: drawn, or passed over. */
  // svelte-ignore state_referenced_locally
  let settledRun = $state<number | null>(
    drawIn?.timeline.elapsed() === Infinity ? drawIn.run : null
  );
  const running = $derived(drawIn !== undefined && drawIn.run !== settledRun);
  /** The still a roll replaces, left up until this tile's turn. */
  let kept = $state.raw<{ src: string; key: string } | null>(null);
  const onCanvas = $derived(running && kept === null);
  const stillSrc = $derived(kept ? kept.src : src);
  const stillKey = $derived(kept ? kept.key : artKey);

  type Line = { spec: MandalaArtDrawIn; progress: number };
  /** What the canvas holds: whose line, and how much of it. */
  let line: Line | null = null;
  /** The line this run unwinds. */
  let outgoing: (ShapeMatrixOldLine & { spec: MandalaArtDrawIn }) | null = null;
  /** The run a flight showed whole: it does not go back to drawing. */
  let finishedRun: number | null = null;

  function settle(run: number): void {
    settledRun = run;
    kept = null;
    line = null;
    outgoing = null;
  }

  /* A new run is met before the page changes, while the old picture is still
     the one on screen. */
  let met = untrack(() => ({ spec: drawIn, key: artKey }));
  $effect.pre(() => {
    const now = { spec: drawIn, key: artKey };
    untrack(() => {
      const before = met;
      met = now;
      if (!now.spec || !before.spec || now.spec.run === before.spec.run) return;
      const { delayMs } = now.spec;
      if (settledRun !== before.spec.run) {
        // Caught mid-run. A line still waiting to go back, or on its way,
        // carries on; a new one that had started is the next to go.
        if (outgoing && (kept !== null || line?.spec === outgoing.spec))
          outgoing = shapeMatrixOldLineCarried(
            outgoing,
            before.spec.timeline.elapsed()
          );
        else
          outgoing = line && {
            spec: line.spec,
            ...shapeMatrixOldLine(line.progress, delayMs),
          };
        return;
      }
      // Folded shut, or not painted yet: the new picture, the ordinary way.
      if (held || !lastSrc) return settle(now.spec.run);
      kept = { src: lastSrc, key: before.key };
      outgoing = { spec: before.spec, ...shapeMatrixOldLine(1, delayMs) };
    });
  });

  let drawCanvas = $state<HTMLCanvasElement | null>(null);
  $effect(() => {
    // A different flower draws from where this one had got to.
    void artKey;
    const spec = drawIn;
    if (!running || !spec) return;
    const { run, timeline } = spec;
    if (finishedRun === run && !finish) return settle(run);
    if (finish) {
      const canvas = drawCanvas;
      if (kept) kept = null;
      else if (canvas && side > 0) {
        const frame = spec.frame(canvas, side, spec.redraws);
        if (!frame) return;
        frame.paint(1);
        line = { spec, progress: 1 };
        finishedRun = run;
      }
      return;
    }
    /* Tracked on purpose. The first fill starts once the page is shown, and a
       roll that goes out of sight waits where it is until it is back. */
    if (!spec.shown() || (run > 0 && held)) return;

    const turn = {
      delayMs: spec.delayMs,
      unwindMs: spec.unwindMs,
      old: outgoing,
    };
    const end = shapeMatrixDrawTurnEnd(turn);
    /* Reduced motion, or a fill that already went past this tile: it shows
       its picture the ordinary way. */
    if (!shapeMatrixDraws() || !(timeline.elapsed() < end)) return settle(run);

    // The old still, untouched, until its line starts back.
    if (kept)
      return timeline.subscribe((elapsed) => {
        if (elapsed >= (turn.old?.at ?? 0)) kept = null;
        return true;
      });

    const canvas = drawCanvas;
    if (!canvas || !(side > 0)) return;
    /* Each line's frame is made as its time comes. Both of them up front, for
       every tile, would hold the first stroke back by the whole grid. */
    let painter: {
      spec: MandalaArtDrawIn;
      frame: ReturnType<MandalaArtDrawIn["frame"]>;
    } | null = null;
    // The old line goes back the way this run draws: one hand, or all.
    const paintLine = (of: MandalaArtDrawIn, progress: number): boolean => {
      if (painter?.spec !== of)
        painter = { spec: of, frame: of.frame(canvas, side, spec.redraws) };
      if (!painter.frame) return false;
      painter.frame.paint(progress);
      line = { spec: of, progress };
      return true;
    };
    const paintAt = (elapsed: number): boolean => {
      const pose = shapeMatrixDrawPose(elapsed, turn);
      if (pose.line === "new") return paintLine(spec, pose.progress);
      if (
        pose.line === "old" &&
        outgoing &&
        paintLine(outgoing.spec, pose.progress)
      )
        return true;
      // Between the two lines, the hand this run leaves alone stays drawn.
      if (spec.redraws) return paintLine(spec, 0);
      if (line)
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      line = null;
      return true;
    };

    if (run === 0) {
      painter = { spec, frame: spec.frame(canvas, side, spec.redraws) };
      if (!painter.frame) {
        // No paths yet: wait for them. A canvas that can't draw: the still.
        // Only here is the still asked for before a drawing ends. Painting
        // every tile's picture up front held the first stroke back by the
        // whole grid.
        if (src) settle(run);
        return;
      }
    }
    // From where the timeline is, not from blank: geometry that changes
    // mid-draw (the prop's reach arriving) carries on drawing, unbroken.
    if (!paintAt(timeline.elapsed())) return settle(run);
    return timeline.subscribe((elapsed) => {
      if (paintAt(elapsed) && elapsed < end) return true;
      settle(run);
      return false;
    });
  });

  $effect(() => {
    const node = host;
    if (!node) return;
    const measure = () => {
      held = node.closest("[data-pane-folded]") !== null;
      if (held) return;
      side = Math.round(Math.min(node.clientWidth, node.clientHeight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    // The morph re-measures synchronously before its new-state capture; the
    // observer alone would report a frame too late (see shape-matrix-artwork).
    const unregister = registerMandalaArtMeasurer(measure);
    return () => {
      ro.disconnect();
      unregister();
    };
  });
</script>

<div
  class="mandala-art"
  bind:this={host}
  use:claimedViewTransitionName={{
    name: SHAPE_MATRIX_ACTIVE_MANDALA_NAME,
    enabled: claim,
  }}
>
  {#if onCanvas}
    <canvas class="draw-in" bind:this={drawCanvas} aria-hidden="true"></canvas>
  {:else if stillSrc}
    {#if instant}
      <img class="instant" src={stillSrc} {alt} draggable="false" />
    {:else}
      <!-- Crossfade shows the picture it mounts with at once, so the still
           that follows a drawing takes over in the same frame. -->
      <Crossfade
        key={stillKey}
        fill
        duration={DURATION.emphasis}
        delay={STAGGER.micro}
      >
        <img src={stillSrc} {alt} draggable="false" />
      </Crossfade>
    {/if}
  {/if}
</div>

<style>
  .mandala-art {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  .mandala-art img.instant,
  .mandala-art canvas.draw-in {
    position: absolute;
    inset: 0;
  }

  .mandala-art canvas.draw-in {
    display: block;
    width: 100%;
    height: 100%;
  }

  .mandala-art img {
    display: block;
    width: 100%;
    height: 100%;
    user-select: none;
    -webkit-user-drag: none;
  }
</style>
