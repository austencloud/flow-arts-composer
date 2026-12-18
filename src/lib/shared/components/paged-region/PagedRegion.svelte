<script lang="ts">
  /**
   * A box of controls that never scrolls. Content that does not fit is cut
   * into pages at the top of a whole item, and a 44px previous and next
   * control with the page count says there is more and moves between them.
   * A swipe does the same. It opens on the page holding the current choice
   * (whatever inside is pressed, selected, checked or current), or on page 1
   * when something inside carries `data-page-open-first`. Keyboard focus that
   * lands off the page turns to its page; the box itself never scrolls.
   *
   * The content lays out at its natural height; a host that sizes something
   * to the box reads `viewportHeight`. Page arithmetic: ./paged-region.ts.
   */
  import { onMount, type Snippet } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import {
    anchorItemAt,
    clampPage,
    findAnchor,
    itemKeyOf,
    keyAnchor,
    pageForFocus,
    pageOfOffset,
    pageStarts,
    pageWindowHeight,
    type PageItem,
  } from "./paged-region";

  interface Props {
    children: Snippet;
    /**
     * Changing this reopens the region on the page holding the current
     * choice: a new tool or a new performer. Content that only changes size
     * keeps the page the person is on.
     */
    resetKey?: string;
    /**
     * Where the controls sit. `sides`: at the box's left and right ends, for
     * a wide band. `footer`: one row along the bottom, for a narrow column
     * whose width the content needs.
     */
    controls?: "sides" | "footer";
    /**
     * What stands at the top of the current page, by name (see `keyAnchor`).
     * Only a page turn, a focus turn or a reset sets it; a measure never
     * does, so a window turning through a layout where everything fits on
     * one page still lands on the page holding the same thing. A host that
     * remounts the region binds it.
     */
    anchor?: string;
    /** The box's own height, for content that sizes itself to one page. */
    viewportHeight?: number;
    /** The number of pages, for a host or a check that reads it. */
    pageCount?: number;
  }

  let {
    children,
    resetKey = "",
    controls = "sides",
    anchor = $bindable(""),
    viewportHeight = $bindable(0),
    pageCount = $bindable(1),
  }: Props = $props();

  /** Whole pieces a page break may fall before, never through. */
  const ITEM_SELECTOR = [
    "[data-page-item]",
    "[data-page-heading]",
    "button",
    "[role='button']",
    "[role='radio']",
    "[role='slider']",
    "[role='switch']",
    "[role='tab']",
    "input",
    "select",
    "textarea",
    "label",
    "h2",
    "h3",
    "h4",
    "p",
    "strong",
    // A drawing is one piece.
    "svg",
    "img",
    "canvas",
    "figure",
    "[role='img']",
  ].join(", ");
  const DRAWING_SELECTOR = "svg, img, canvas, figure, [role='img']";
  const CONTROL_SELECTOR =
    "button, [role='button'], [role='radio'], [role='switch'], [role='tab'], label";
  /** A slider and its label are one piece: the slider's nearest box that
   *  holds only it and its words, up to this tall. */
  const SLIDER_SELECTOR = "[role='slider'], input[type='range']";
  const SLIDER_GROUP_MAX_PX = 140;
  /** Text that names what follows it, outside any control. */
  const HEADING_SELECTOR = "h2, h3, h4, [data-page-heading]";
  function isHeading(element: HTMLElement): boolean {
    if (element.matches(HEADING_SELECTOR)) return true;
    if (!element.matches("p, strong, span")) return false;
    if (element.closest("button, label, [role='button'], [role='radio']")) {
      return false;
    }
    // A section label: short uppercase text with nothing to press in it.
    return getComputedStyle(element).textTransform === "uppercase";
  }

  /** What counts as the current choice when the region opens. */
  const CHOICE_SELECTOR = [
    "[aria-pressed='true']",
    "[aria-selected='true']",
    "[aria-checked='true']",
    "[aria-current]:not([aria-current='false'])",
  ].join(", ");
  const SWIPE_PX = 40;

  let viewportEl = $state<HTMLElement | null>(null);
  let contentEl = $state<HTMLElement | null>(null);
  let windowEl = $state<HTMLElement | null>(null);
  let starts = $state<number[]>([0]);
  let contentHeight = $state(0);
  let page = $state(0);
  let openOnChoice = true;
  let lastResetKey: string | null = null;

  const count = $derived(starts.length);
  const paged = $derived(count > 1);
  const start = $derived(starts[clampPage(page, count)] ?? 0);
  const windowHeight = $derived(
    pageWindowHeight(starts, clampPage(page, count), viewportHeight, contentHeight)
  );

  $effect(() => {
    pageCount = count;
  });

  $effect(() => {
    if (resetKey === lastResetKey) return;
    lastResetKey = resetKey;
    openOnChoice = true;
    scheduleMeasure();
  });

  /**
   * Where an element sits in the content, to the fraction of a pixel. A pane
   * still sliding in moves this; the measures taken as content settles (see
   * onMount) read it again once it stops.
   */
  function contentTop(element: HTMLElement, origin: number): number {
    return element.getBoundingClientRect().top - origin;
  }

  /** The box holding a slider and its label, or null when there is none. */
  function sliderGroup(slider: Element, root: HTMLElement): HTMLElement | null {
    let group: HTMLElement | null = null;
    for (
      let box = slider.parentElement;
      box && box !== root && root.contains(box);
      box = box.parentElement
    ) {
      if (box.querySelectorAll(SLIDER_SELECTOR).length > 1) break;
      if (box.getBoundingClientRect().height > SLIDER_GROUP_MAX_PX) break;
      group = box;
    }
    return group;
  }

  type MeasuredItem = PageItem & { element: HTMLElement };

  function measureItems(origin: number): MeasuredItem[] {
    if (!contentEl) return [];
    const items: MeasuredItem[] = [];
    const add = (element: HTMLElement, keepWithNext: boolean): void => {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      items.push({
        top: rect.top - origin,
        bottom: rect.bottom - origin,
        keepWithNext,
        element,
      });
    };
    for (const element of contentEl.querySelectorAll<HTMLElement>(
      ITEM_SELECTOR
    )) {
      // A drawing inside a control is that control's: a preview that spills
      // past its tile must not make page breaks of its own.
      if (
        element.matches(DRAWING_SELECTOR) &&
        element.parentElement?.closest(CONTROL_SELECTOR)
      ) {
        continue;
      }
      add(element, isHeading(element));
    }
    // Choices drawn in one bordered box (Prop | Custom): the box stands taller
    // than its buttons, so it is the piece a page may not open inside.
    const boxes = new Set<HTMLElement>();
    for (const control of contentEl.querySelectorAll(CONTROL_SELECTOR)) {
      const box = control.parentElement;
      if (!box || box === contentEl || boxes.has(box)) continue;
      boxes.add(box);
      if (box.getBoundingClientRect().height > SLIDER_GROUP_MAX_PX) continue;
      if (parseFloat(getComputedStyle(box).borderTopWidth) > 0) add(box, false);
    }
    for (const slider of contentEl.querySelectorAll(SLIDER_SELECTOR)) {
      const group = sliderGroup(slider, contentEl);
      if (group) add(group, false);
    }
    return items.sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  }

  let lastItems: MeasuredItem[] = [];
  let lastKeys: string[] = [];

  /** What an item is: the kind of thing and what a person reads or hears. */
  function itemKey(element: HTMLElement): string {
    const named =
      element.dataset.pageKey ??
      element.getAttribute("aria-label") ??
      element.textContent ??
      "";
    return itemKeyOf(element.tagName, element.getAttribute("class") ?? "", named);
  }

  /** The current choice nearest the top of the content, as laid out now. */
  function choiceTop(origin: number): number {
    if (!contentEl || contentEl.querySelector("[data-page-open-first]")) return 0;
    let top = Infinity;
    for (const choice of contentEl.querySelectorAll<HTMLElement>(CHOICE_SELECTOR)) {
      if (choice.getBoundingClientRect().height <= 0) continue;
      top = Math.min(top, contentTop(choice, origin));
    }
    return Number.isFinite(top) ? top : 0;
  }

  function measure(): void {
    if (!viewportEl || !contentEl) return;
    // Focus can scroll a clipped box; pages move by transform only.
    resetScroll();
    const viewport = viewportEl.getBoundingClientRect().height;
    const origin = contentEl.getBoundingClientRect().top;
    const items = measureItems(origin);
    lastItems = items;
    lastKeys = items.map((item) => itemKey(item.element));
    // A control that stands past its box's foot (a colour well) still
    // shows whole on the last page.
    const height = Math.max(
      contentEl.getBoundingClientRect().height,
      ...items.map((item) => item.bottom)
    );
    const next = pageStarts(items, viewport, height);
    viewportHeight = viewport;
    contentHeight = height;
    if (next.join() !== starts.join()) starts = next;

    if (openOnChoice) {
      // Until he turns a page, the page is decided again on every measure:
      // content arrives in steps (a picker changing arrangement, pictures
      // loading), and a choice found on the first frame can sit elsewhere
      // once it settles. Content that reads from its top (an effect's
      // tuning: its name, then its looks) opens on page 1.
      page = pageOfOffset(next, choiceTop(origin));
      rememberAnchor();
      return;
    }
    // Hold the remembered item; a measure never writes over it, since one
    // taken mid-turn can find everything on a single page.
    const at = findAnchor(lastKeys, anchor);
    if (at >= 0) {
      page = pageOfOffset(next, items[at]!.top);
    } else {
      // What it named has gone (new content): keep the page, note its top.
      page = clampPage(page, next.length);
      rememberAnchor();
    }
  }

  /**
   * Note which item stands at the top of the page now showing. Reads state,
   * not the deriveds above: it also runs from events while the region is
   * leaving (a turn of the window), when those deriveds have gone inert.
   */
  function rememberAnchor(): void {
    const at = anchorItemAt(lastItems, starts[clampPage(page, starts.length)] ?? 0);
    anchor = keyAnchor(lastKeys, at);
  }

  function resetScroll(): void {
    for (const box of [viewportEl, windowEl]) {
      if (box && (box.scrollTop !== 0 || box.scrollLeft !== 0)) {
        box.scrollTop = 0;
        box.scrollLeft = 0;
      }
    }
  }

  // A turn made by keyboard focus is a cut, not a slide, so the focused
  // control is on show the moment it takes focus.
  let focusCut = $state(false);
  let focusCutFrame: number | null = null;

  /** Keyboard focus off the page turns to its page; nothing scrolls. */
  function onFocusIn(event: FocusEvent): void {
    resetScroll();
    const target = event.target as HTMLElement | null;
    if (!paged || !target || !contentEl?.contains(target)) return;
    const origin = contentEl.getBoundingClientRect().top;
    const rect = target.getBoundingClientRect();
    if (rect.height <= 0) return;
    // Read against the page's own start, since the content is shifted.
    const top = rect.top - origin;
    const bottom = rect.bottom - origin;
    const target_page = pageForFocus(
      starts,
      clampPage(page, starts.length),
      viewportHeight,
      top,
      bottom
    );
    if (target_page === clampPage(page, starts.length)) return;
    focusCut = true;
    go(target_page);
    if (focusCutFrame !== null) cancelAnimationFrame(focusCutFrame);
    focusCutFrame = requestAnimationFrame(() => {
      focusCutFrame = requestAnimationFrame(() => {
        focusCutFrame = null;
        focusCut = false;
      });
    });
  }

  /** When to look again after new content arrives: past the motion tokens. */
  const SETTLE_REMEASURE_MS = [DURATION.normal + 50, DURATION.emphasis + 150];

  let frame: number | null = null;
  function scheduleMeasure(): void {
    if (typeof requestAnimationFrame === "undefined") return;
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      measure();
    });
  }

  onMount(() => {
    const observer = new ResizeObserver(scheduleMeasure);
    if (viewportEl) observer.observe(viewportEl);
    if (contentEl) observer.observe(contentEl);
    // A panel swapped for another of the same height (an effect's tuning in
    // place of the list) resizes nothing, so watch for new content too, and
    // measure again once a crossfade or slide inside has settled.
    // Script-driven motion (a crossfade's height, a panel sliding in) fires
    // no DOM event when it ends, so new content is measured again as it
    // settles, not only on arrival.
    const settleTimers = new Set<ReturnType<typeof setTimeout>>();
    const measureAsItSettles = (): void => {
      scheduleMeasure();
      for (const delay of SETTLE_REMEASURE_MS) {
        const timer = setTimeout(() => {
          settleTimers.delete(timer);
          scheduleMeasure();
        }, delay);
        settleTimers.add(timer);
      }
    };
    const mutations = new MutationObserver(measureAsItSettles);
    if (contentEl) {
      mutations.observe(contentEl, { childList: true, subtree: true });
      contentEl.addEventListener("transitionend", scheduleMeasure);
      contentEl.addEventListener("animationend", scheduleMeasure);
    }
    scheduleMeasure();
    return () => {
      mutations.disconnect();
      for (const timer of settleTimers) clearTimeout(timer);
      contentEl?.removeEventListener("transitionend", scheduleMeasure);
      contentEl?.removeEventListener("animationend", scheduleMeasure);
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  });

  function go(next: number): void {
    const target = clampPage(next, starts.length);
    if (target === page) return;
    // His own turn: from now on the page holds what he turned to.
    openOnChoice = false;
    page = target;
    rememberAnchor();
  }

  let swipeStart: { x: number; y: number; id: number } | null = null;

  function onPointerDown(event: PointerEvent): void {
    const target = event.target as Element | null;
    // A slider or a text field owns its own drag.
    if (target?.closest("input, textarea, select, [role='slider']")) return;
    swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  function onPointerUp(event: PointerEvent): void {
    if (!swipeStart || swipeStart.id !== event.pointerId) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;
    if (!paged) return;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const distance = horizontal ? dx : dy;
    if (Math.abs(distance) < SWIPE_PX) return;
    go(page + (distance < 0 ? 1 : -1));
  }
</script>

<div
  class="paged-region"
  class:paged
  data-controls={controls}
  data-page={page + 1}
  data-page-count={count}
  onpointerdown={onPointerDown}
  onpointerup={onPointerUp}
  onpointercancel={() => (swipeStart = null)}
>
  {#if paged && controls === "sides"}
    <button
      class="page-step previous"
      type="button"
      disabled={page === 0}
      aria-label={t("poi_lab_prev_page")}
      onclick={() => go(page - 1)}
    >
      <i class="fas fa-chevron-left" aria-hidden="true"></i>
    </button>
  {/if}

  <div
    class="page-viewport"
    bind:this={viewportEl}
    onfocusin={onFocusIn}
    onscroll={resetScroll}
  >
    <div
      class="page-window"
      class:focus-cut={focusCut}
      bind:this={windowEl}
      onscroll={resetScroll}
      style:height={paged ? `${windowHeight}px` : undefined}
    >
      <div
        class="page-content"
        bind:this={contentEl}
        style:transform={paged ? `translateY(${-start}px)` : undefined}
      >
        {@render children()}
      </div>
    </div>
  </div>

  {#if paged}
    <div class="page-controls">
      {#if controls === "footer"}
        <button
          class="page-step previous"
          type="button"
          disabled={page === 0}
          aria-label={t("poi_lab_prev_page")}
          onclick={() => go(page - 1)}
        >
          <i class="fas fa-chevron-left" aria-hidden="true"></i>
        </button>
      {/if}
      <span
        class="page-count"
        aria-live="polite"
        aria-label={t("poi_lab_page_info", { page: page + 1, total: count })}
        >{page + 1} / {count}</span
      >
      <button
        class="page-step next"
        type="button"
        disabled={page === count - 1}
        aria-label={t("poi_lab_next_page")}
        onclick={() => go(page + 1)}
      >
        <i class="fas fa-chevron-right" aria-hidden="true"></i>
      </button>
    </div>
  {/if}
</div>

<style>
  .paged-region {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    /* A sideways swipe turns the page; left to the browser it would start a
       pan and cancel the pointer before it lifts. */
    touch-action: pan-y;
  }

  .paged-region.paged[data-controls="sides"] {
    grid-template-columns: 44px minmax(0, 1fr) 44px;
    column-gap: 4px;
  }

  .paged-region.paged[data-controls="footer"] {
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .page-viewport {
    position: relative;
    min-width: 0;
    min-height: 0;
    /* Clips pages; never scrolls. The controls move between pages. */
    overflow: hidden;
  }

  .page-window {
    position: relative;
    overflow: hidden;
    transition: height var(--duration-normal) var(--ease-out);
  }

  .page-content {
    /* The offset parent every item's place is read against. */
    position: relative;
    transition: transform var(--duration-normal) var(--ease-out);
  }

  .page-window.focus-cut,
  .page-window.focus-cut .page-content {
    transition: none;
  }

  .page-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }

  [data-controls="sides"] .page-controls {
    flex-direction: column;
    justify-content: center;
  }

  [data-controls="footer"] .page-controls {
    padding-top: 6px;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
  }

  .page-step {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    flex: none;
    padding: 0;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 12px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    color: var(--theme-text, #fff);
    font-size: var(--font-size-base);
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      opacity var(--transition-fast);
  }

  [data-controls="sides"] .page-step.previous {
    align-self: center;
  }

  .page-step:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .page-step:not(:disabled):hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.1));
  }

  .page-step:focus-visible {
    outline: 2px solid var(--theme-accent, #4a9eff);
    outline-offset: 2px;
  }

  .page-count {
    min-width: 44px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  @media (prefers-reduced-motion: reduce) {
    .page-window,
    .page-content,
    .page-step {
      transition: none;
    }
  }
</style>
