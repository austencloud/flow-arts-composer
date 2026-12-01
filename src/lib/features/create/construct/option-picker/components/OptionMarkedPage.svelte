<!-- OptionMarkedPage - every marked step together on one page, over the list
     they came from. Each tile travels from its own place in the list and back
     to it; the rest of the list fades behind them. -->
<script lang="ts">
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import {
    reversalDetector,
    type PictographWithReversals,
  } from "#lib/shared/create/services/reversal-detector.js";
  import type { PreparedPictographData } from "#lib/shared/pictograph/option/prepared-pictograph-data.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import { createLayoutMotion } from "#lib/shared/transitions/layout-flip.js";
  import {
    arrive,
    leave,
    motionDuration,
    opaqueFade,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { createRootFontRamp } from "#lib/shared/ui/root-font-ramp.svelte.js";
  import { tick, untrack } from "svelte";
  import type { OptionMarkContext } from "../context/option-mark-context";
  import { findTileHomes } from "../services/marked-page-homes";
  import {
    fitMarkedPage,
    markedPageBoxes,
    type TileBox,
  } from "../services/marked-page-layout";
  import OptionCard from "./OptionCard.svelte";

  interface Props {
    marks: OptionMarkContext;
    /** The list's marked steps, in its own order. Empty while it reloads. */
    marked: readonly PictographData[];
    /** The list under this page, where the tiles come from and go back to. */
    list: HTMLElement | null;
    /** What this page takes from the list: all of it, only the marked tiles
     *  on their way back, or nothing. */
    cover: "none" | "over" | "returning";
    /** Phone-sized controls. */
    compact: boolean;
    currentSequence: PictographData[];
    onSelect: (option: PreparedPictographData) => void;
  }

  let {
    marks,
    marked,
    list,
    cover = $bindable(),
    compact,
    currentSequence,
    onSelect,
  }: Props = $props();

  const titleId = $props.id();
  const ramp = createRootFontRamp();

  let stage = $state<"closed" | "opening" | "open" | "returning">("closed");
  let tiles = $state.raw<PictographWithReversals[]>([]);
  /** While set, the tiles in it stand at their places in the list. */
  let homes = $state.raw<ReadonlyMap<string, TileBox> | null>(null);
  /** Where the tiles last set out from, which their rows here go by. */
  let origins = $state.raw<ReadonlyMap<string, TileBox>>(new Map());
  /** The list starts its rows at the right, as in Arabic. */
  let fromRight = $state(false);
  /** The list is loading other steps than the ones on this page. */
  let stale = $state(false);
  let landed = $state(false);
  let heldFocus = false;
  /** Counts the changes, so an overtaken one stops where it is. */
  let run = 0;

  let root = $state<HTMLElement | null>(null);
  let width = $state(0);
  let height = $state(0);
  let titleHeight = $state(0);
  let wayBackHeight = $state(0);

  const title = $derived(marks.title(tiles.length));
  const gap = $derived(ramp.scaled(8));
  const inset = $derived(ramp.scaled(compact ? 8 : 12));
  const space = $derived(ramp.scaled(compact ? 12 : 20));
  const above = $derived(title ? titleHeight + space : 0);
  const below = $derived(wayBackHeight + space);
  const fit = $derived.by(() => {
    const roomWidth = width - 2 * inset;
    const roomHeight = height - 2 * inset - above - below;
    const share = Math.min(roomWidth, roomHeight) * 0.3;
    return fitMarkedPage({
      count: tiles.length,
      width: roomWidth,
      height: roomHeight,
      gap,
      maxSize: ramp.scaled(Math.min(320, Math.max(160, share))),
      from: tiles.map((tile) => origins.get(tile.id)),
      fromRight,
    });
  });
  const top = $derived((height - above - fit.height - below) / 2);
  const boxes = $derived(
    markedPageBoxes(fit, {
      count: tiles.length,
      left: (width - fit.width) / 2,
      top: top + above,
      gap,
      fromRight,
    })
  );

  const motion = createLayoutMotion({
    getRoot: () => root,
    groups: [{ selector: "[data-marked-tile]", datasetKey: "markedTile" }],
    getDuration: () => motionDuration(DURATION.dramatic),
  });

  $effect(() => {
    const asked = marks.onlyMarked;
    const next = marked;
    untrack(() => follow(asked, next));
  });

  function follow(asked: boolean, next: readonly PictographData[]): void {
    if (!asked) {
      if (stage === "opening" || stage === "open") void goBack(next);
      else if (stage === "returning" && !stillListed(next)) close();
      return;
    }
    stale = stage !== "closed" && next.length === 0;
    if (stale) heldFocus ||= hasFocus();
    if (next.length === 0 || stage === "opening") return;
    if (stage === "closed") void open(next);
    else if (stage === "open" && sameTiles(next)) tiles = draw(next);
    else void moveTo(next);
  }

  async function open(next: readonly PictographData[]): Promise<void> {
    const turn = ++run;
    landed = false;
    tiles = draw(next);
    homes = findTileHomes(list, tiles);
    origins = homes;
    fromRight = !!list && getComputedStyle(list).direction === "rtl";
    stage = "opening";
    cover = "over";
    await tick();
    if (turn !== run) return;
    motion.capture();
    homes = null;
    stage = "open";
    await tick();
    motion.play();
  }

  /** Other steps are marked now, or the page was asked for again mid-way. */
  async function moveTo(next: readonly PictographData[]): Promise<void> {
    run += 1;
    heldFocus = false;
    motion.capture();
    origins = places();
    tiles = draw(next);
    homes = null;
    stage = "open";
    cover = "over";
    await tick();
    motion.play();
  }

  async function goBack(next: readonly PictographData[]): Promise<void> {
    const turn = ++run;
    const focused = heldFocus || hasFocus();
    heldFocus = false;
    // Once other steps stand in the list there is nowhere to travel back to:
    // the page fades, and the list comes up after it.
    const listed = stillListed(next) ? findTileHomes(list, tiles) : new Map();
    const travels = listed.size > 0;
    if (travels) {
      motion.capture();
      homes = listed;
      tiles = tiles.filter((tile) => listed.has(tile.id));
      stage = "returning";
      cover = "returning";
    } else {
      close();
    }
    await tick();
    const glides = travels ? motion.play() : [];
    if (focused) focusList();
    if (!travels) return;
    await Promise.allSettled(glides.map((glide) => glide.finished));
    if (turn !== run) return;
    landed = true;
    close();
  }

  /** Where the tiles stand now, or are on their way to. */
  function places(): Map<string, TileBox> {
    const standing = new Map<string, TileBox>();
    tiles.forEach((tile, index) => {
      const box = homes?.get(tile.id) ?? boxes[index];
      if (box) standing.set(tile.id, box);
    });
    return standing;
  }

  function close(): void {
    run += 1;
    stage = "closed";
    cover = "none";
  }

  function draw(next: readonly PictographData[]): PictographWithReversals[] {
    return reversalDetector.detectReversalsForOptions(currentSequence, [
      ...next,
    ]);
  }

  function sameTiles(next: readonly PictographData[]): boolean {
    return (
      next.length === tiles.length &&
      next.every((option, index) => option.id === tiles[index]?.id)
    );
  }

  function stillListed(next: readonly PictographData[]): boolean {
    const ids = new Set(next.map((option) => option.id));
    return tiles.every((tile) => ids.has(tile.id));
  }

  function hasFocus(): boolean {
    return root?.contains(document.activeElement) ?? false;
  }

  /** The next Tab goes on from the list, which is no stop of its own. */
  function focusList(): void {
    const target = list;
    if (!target) return;
    target.tabIndex = -1;
    target.addEventListener("blur", () => target.removeAttribute("tabindex"), {
      once: true,
    });
    target.focus({ preventScroll: true });
  }

  /** A tile that travels from the list is in sight already. */
  function arriveUnlessHome(
    node: Element,
    { index, id }: { index: number; id: string }
  ) {
    return homes?.has(id) ? { duration: 0 } : arrive(node, { index });
  }
</script>

{#if stage !== "closed"}
  <div
    class="marked-page"
    class:compact
    role="group"
    aria-labelledby={title ? titleId : undefined}
    aria-label={title ? undefined : marks.mark?.label}
    inert={stale || stage === "returning"}
    bind:this={root}
    bind:clientWidth={width}
    bind:clientHeight={height}
    out:opaqueFade={{ duration: landed ? 0 : DURATION.fast }}
  >
    {#if title && stage !== "returning"}
      <h3
        id={titleId}
        class="title"
        style:top="{top}px"
        bind:offsetHeight={titleHeight}
        in:opaqueFade|global={{
          duration: DURATION.normal,
          delay: DURATION.fast,
        }}
        out:opaqueFade={{ duration: DURATION.fast }}
      >
        {title}
      </h3>
    {/if}
    {#each tiles as tile, index (tile.id)}
      {@const box = homes?.get(tile.id) ?? boxes[index]}
      <div
        class="place"
        data-marked-tile={tile.id}
        style:left="{box?.left ?? 0}px"
        style:top="{box?.top ?? 0}px"
      >
        <div in:arriveUnlessHome|global={{ index, id: tile.id }} out:leave>
          <OptionCard
            pictograph={tile as PreparedPictographData}
            size={box?.size ?? 0}
            leftReversal={tile.leftReversal}
            rightReversal={tile.rightReversal}
            {onSelect}
          />
        </div>
      </div>
    {/each}
    {#if stage !== "returning"}
      <div
        class="way-back"
        style:top="{top + above + fit.height + space}px"
        bind:offsetHeight={wayBackHeight}
        in:opaqueFade|global={{
          duration: DURATION.normal,
          delay: DURATION.fast,
        }}
        out:opaqueFade={{ duration: DURATION.fast }}
      >
        <PanelButton
          size={compact ? "compact" : "md"}
          onclick={() => marks.showAll.press()}
        >
          <i class="fas fa-xmark" aria-hidden="true"></i>
          <span>{marks.showAll.label}</span>
        </PanelButton>
      </div>
    {/if}
  </div>
{/if}

<style>
  .marked-page {
    position: absolute;
    inset: 0;
    /* Over the list's own raised rows, which go up to 20. */
    z-index: 30;
  }

  .title {
    position: absolute;
    inset-inline: 0.75rem;
    margin: 0;
    color: var(--theme-text);
    font-size: var(--font-size-lg, 18px);
    font-weight: 650;
    line-height: 1.3;
    text-align: center;
    text-wrap: balance;
  }

  .compact .title {
    font-size: var(--font-size-base, 16px);
  }

  .place {
    position: absolute;
  }

  .way-back {
    position: absolute;
    inset-inline: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }

  .way-back :global(button) {
    pointer-events: auto;
  }

  .way-back i {
    color: var(--theme-text-dim);
    font-size: var(--font-size-compact, 12px);
  }
</style>
