<!-- OptionMark - points out a step that does what the tab around the list is
     asking for: a ring round the tile and a round badge in its corner, small
     enough to leave the arrows alone. Both keep their share of the tile, so a
     tile that grows takes them along. It takes no taps. -->
<script lang="ts">
  import { opaqueFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import type { OptionMarkLook } from "../context/option-mark-context";

  let { mark }: { mark: OptionMarkLook | null } = $props();
</script>

{#if mark}
  <span
    class="option-mark"
    style:--mark-color={mark.color}
    style:--mark-on={mark.on}
    aria-hidden="true"
    transition:opaqueFade={{ duration: DURATION.normal }}
  >
    <span class="badge"><i class="fas {mark.icon}"></i></span>
  </span>
{/if}

<style>
  .option-mark {
    position: absolute;
    inset: 0;
    z-index: 2;
    border-radius: inherit;
    container-type: inline-size;
    pointer-events: none;
  }

  .option-mark::before {
    position: absolute;
    inset: 0;
    border: max(1px, 1.25cqw) solid var(--mark-color);
    border-radius: inherit;
    content: "";
  }

  .badge {
    position: absolute;
    top: 2.5cqw;
    inset-inline-end: 2.5cqw;
    display: grid;
    width: max(12px, 21cqw);
    aspect-ratio: 1;
    place-items: center;
    border-radius: 50%;
    background: var(--mark-color);
    color: var(--mark-on);
    font-size: min(12cqw, var(--font-size-3xl, 30px));
  }
</style>
