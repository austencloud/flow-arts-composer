<script lang="ts" generics="T">
  // One cell of a card that redraws on the card's wave (card-redraw-wave.ts).
  // When the cell's content changes, the old tile stays until the diagonal
  // front reaches it. Then the new tile rises in on top while the old one
  // slips away beneath it, so the cell never stands empty (a drawing that
  // carries its own paper would otherwise leave a dark hole between the
  // two halves). Cells whose content did not change stay still.
  //
  // For cards whose drawings prepare themselves (PictographContainer). The
  // live choreo card holds its own prepared drawings instead
  // (LiveCardPictograph), because it must not swap before the new one is
  // ready.
  import { untrack, type Snippet } from "svelte";
  import {
    cardRedrawDelay,
    cardRedrawWaveEnabled,
    type CardRedrawWave,
  } from "../services/card-redraw-wave";

  let {
    value,
    contentKey,
    wave,
    enabled = true,
    children,
  }: {
    value: T;
    /** Equal keys mean the same drawing, so the cell does not wave. */
    contentKey: string;
    /** The card's one start time and this cell's band on it. */
    wave: CardRedrawWave;
    /** Off: a change shows at once (a card whose edits travel instead). */
    enabled?: boolean;
    children: Snippet<[T]>;
  } = $props();

  interface Layer {
    readonly id: number;
    readonly value: T;
    readonly role: "still" | "in" | "out";
    readonly delayMs: number;
  }

  let nextId = 1;
  let shownKey = untrack(() => contentKey);
  let layers = $state.raw<Layer[]>([
    { id: 0, value: untrack(() => value), role: "still", delayMs: 0 },
  ]);

  // Runs before the DOM updates, so the frame the new content arrives on
  // still paints the old tile.
  $effect.pre(() => {
    const key = contentKey;
    const next = value;
    untrack(() => {
      const top = layers[layers.length - 1]!;
      if (key === shownKey) {
        // Same drawing, new object: keep the shown tile's data current.
        if (top.value !== next) {
          layers = [...layers.slice(0, -1), { ...top, value: next }];
        }
        return;
      }
      shownKey = key;
      if (!enabled || !cardRedrawWaveEnabled()) {
        layers = [{ id: nextId++, value: next, role: "still", delayMs: 0 }];
        return;
      }
      const delayMs = cardRedrawDelay(wave, performance.now());
      // Every tile on show leaves; one still on its way out keeps going.
      layers = [
        ...layers.map((layer) =>
          layer.role === "out" ? layer : { ...layer, role: "out" as const, delayMs }
        ),
        { id: nextId++, value: next, role: "in", delayMs },
      ];
    });
  });

  function settle(id: number, event: AnimationEvent) {
    if (event.target !== event.currentTarget) return;
    if (event.animationName === "stepWaveOut") {
      layers = layers.filter((layer) => layer.id !== id);
    } else if (event.animationName === "stepCascade") {
      layers = layers.map((layer) =>
        layer.id === id && layer.role === "in"
          ? { ...layer, role: "still" as const }
          : layer
      );
    }
  }
</script>

<div class="redraw-cell">
  {#each layers as layer (layer.id)}
    <div
      class="layer"
      class:wave-out={layer.role === "out"}
      class:wave-in={layer.role === "in"}
      style:--wave-delay="{layer.delayMs}ms"
      onanimationend={(event) => settle(layer.id, event)}
      onanimationcancel={(event) => settle(layer.id, event)}
    >
      {@render children(layer.value)}
    </div>
  {/each}
</div>

<style>
  .redraw-cell {
    display: grid;
    width: 100%;
    height: 100%;
  }

  /* Every tile in the same grid area, the newest on top. */
  .layer {
    grid-area: 1 / 1;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  .layer.wave-out {
    animation: stepWaveOut var(--duration-fast) var(--ease-standard-in) both;
    animation-delay: var(--wave-delay, 0ms);
  }

  .layer.wave-in {
    animation: stepCascade var(--duration-dramatic) var(--ease-out) backwards;
    animation-delay: var(--wave-delay, 0ms);
  }
</style>
