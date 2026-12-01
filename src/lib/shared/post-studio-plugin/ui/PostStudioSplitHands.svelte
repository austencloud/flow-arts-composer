<script lang="ts" module>
  import type { ComponentProps } from "svelte";
  import type AnimatorCanvasComponent from "#lib/shared/animation-engine/components/AnimatorCanvas.svelte";
  import type { SplitHandCast as Cast } from "../split-hands-paint";

  type AnimatorSettings = Partial<
    ComponentProps<typeof AnimatorCanvasComponent>
  >;

  /** One of the split's canvases: a hand's, or a performer's. */
  export interface SplitCanvas {
    /** The name the split's poses place it by. */
    key: string;
    /** The hand it draws; null for both. */
    hand: "left" | "right" | null;
    cast: Cast;
    /** What it plays where that is not what the single canvas plays. */
    own?: AnimatorSettings;
  }
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import AnimatorCanvas from "#lib/shared/animation-engine/components/AnimatorCanvas.svelte";
  import type { SplitPaintGroup } from "#lib/shared/media-composition/domain/post-animation-split.js";
  import {
    paintSplitComposite,
    registerSplitPainter,
    SPLIT_HAND_ANIMATOR_FLAGS,
  } from "../split-hands-paint";

  /**
   * An animation's split: one hidden animator for each of its canvases (each
   * hand, or each performer and then each of their hands), and the one canvas
   * they are composited onto where `groupsIn` puts them. The parent mounts
   * each canvas a little before it first moves, so its animator is drawing by
   * the time it shows. Everything else an animator draws (grid, trails,
   * mandala, effects, path lines) is set by `canvas`, the settings the single
   * canvas uses, so a hand's canvas draws what a one-hand clip of that hand
   * draws, and a performer's what a clip of that performer draws.
   */
  let {
    canvases,
    groupsIn,
    canvas,
    onReadyChange,
  }: {
    /** Every canvas that is mounted, front performer first, left hand first. */
    canvases: readonly SplitCanvas[];
    /** Where everything is now, in a box this size. */
    groupsIn: (width: number, height: number) => SplitPaintGroup[];
    /** The animator settings they all share with the single canvas. */
    canvas: AnimatorSettings;
    /** Whether every animator has started drawing. */
    onReadyChange?: (ready: boolean) => void;
  } = $props();

  let composite = $state<HTMLCanvasElement | null>(null);
  const sources = new Map<string, HTMLElement>();
  const started = new SvelteSet<string>();
  const ready = $derived(canvases.every(({ key }) => started.has(key)));
  $effect(() => onReadyChange?.(ready));
  onDestroy(() => onReadyChange?.(false));

  function source(node: HTMLElement, key: string) {
    sources.set(key, node);
    return {
      destroy() {
        sources.delete(key);
        started.delete(key);
        scratch.flat.delete(key);
      },
    };
  }

  const scratch = {
    main: document.createElement("canvas"),
    flat: new Map<string, HTMLCanvasElement>(),
  };
  function paint(): void {
    if (!composite) return;
    paintSplitComposite(
      composite,
      canvases.map(({ key, hand }) => ({
        key,
        hand,
        element: sources.get(key) ?? null,
      })),
      groupsIn,
      scratch
    );
  }

  // The export repaints on demand right before it captures.
  $effect(() => {
    const target = composite;
    if (!target) return;
    return registerSplitPainter(target, paint);
  });

  /**
   * Frames a still preview may go without a repaint. The animators keep
   * drawing for a while after their inputs settle (artwork arriving, trails
   * fading, a setting changed inside the engine), and no input here shows
   * that, so a still frame still repaints this often.
   */
  const STILL_REPAINT_FRAMES = 8;

  // The preview repaints while anything that feeds the picture changes: the
  // poses, the canvases, the shared settings (which carry the beat and the
  // time), or playback. Otherwise it repaints only every few frames.
  $effect(() => {
    if (!composite) return;
    let lastInputs: readonly unknown[] = [];
    let lastSize = "";
    let still = 0;
    let frame = requestAnimationFrame(function tick() {
      const inputs = [groupsIn, canvases, canvas] as const;
      const box = composite?.getBoundingClientRect();
      const size = box ? `${box.width}x${box.height}` : "";
      const changed =
        canvas.isPlaying === true ||
        size !== lastSize ||
        inputs.some((input, index) => input !== lastInputs[index]);
      if (changed || ++still >= STILL_REPAINT_FRAMES) {
        paint();
        still = 0;
        lastInputs = inputs;
        lastSize = size;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

<div class="split-hands" aria-hidden="true">
  <div class="split-sources" data-split-source>
    {#each canvases as { key, cast, own } (key)}
      <div class="split-source" use:source={key}>
        <AnimatorCanvas
          {...canvas}
          {...own}
          leftProp={cast.left}
          rightProp={cast.right}
          additionalLayers={cast.layers}
          primaryPropColors={cast.colors}
          {...SPLIT_HAND_ANIMATOR_FLAGS}
          onInitialized={() => started.add(key)}
        />
      </div>
    {/each}
  </div>
  <canvas class="split-composite" data-split-composite bind:this={composite}
  ></canvas>
</div>

<style>
  .split-hands,
  .split-sources,
  .split-source,
  .split-composite {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .split-hands {
    z-index: 1;
  }
  /* Drawn, never seen: the composite shows them. */
  .split-sources {
    opacity: 0;
  }
  .split-composite {
    width: 100%;
    height: 100%;
  }
</style>
