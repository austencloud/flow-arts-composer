<script lang="ts">
  import { getLocaleDirection, t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { EmblaCarouselType } from "embla-carousel";
  import emblaCarouselSvelte from "embla-carousel-svelte";
  import { onDestroy, onMount } from "svelte";

  // Props - Compatible with old API
  interface Props {
    children?: import("svelte").Snippet;
    showArrows?: boolean;
    showIndicators?: boolean;
    className?: string;
    height?: string;
    width?: string;
    onPanelChange?: (panelIndex: number) => void;
    onContentAreaChange?: (bounds: {
      left: number;
      right: number;
      width: number;
      top: number;
      bottom: number;
      height: number;
    }) => void;
    initialPanelIndex?: number;
    freezeNavigation?: boolean; // Prevent navigation button recreation during transitions
    loop?: boolean; // Enable infinite scrolling - wraps from last to first and vice versa
    topPadding?: number; // Dynamic padding for content that extends above viewport (e.g., type labels)
    preservePosition?: boolean; // Preserve scroll position across reInit (default: false)
    storageKey?: string; // SessionStorage key for position persistence (required if preservePosition is true)
    emblaApiRef?: EmblaCarouselType | undefined; // Bindable ref to the embla API for programmatic control
    /** Centers the arrows this many px below the viewport's center, so a host
     *  whose slides put a header above their content can line the arrows up
     *  with the content. Null keeps them at the container's middle. */
    arrowCenterOffset?: number | null;
    /** The swipe direction. "y" stacks the panels and pages them up and
     *  down, for hosts whose tabs run down a side rail. Arrows are a
     *  left/right affordance, so a vertical container never shows them. */
    axis?: "x" | "y";
  }

  let {
    children,
    showArrows = true,
    showIndicators = true,
    className = "",
    height = "100%",
    width = "100%",
    onPanelChange,
    onContentAreaChange,
    initialPanelIndex = 0,
    freezeNavigation = false,
    loop = false,
    topPadding = 0,
    preservePosition = false,
    storageKey = undefined,
    emblaApiRef: _emblaApiRef = $bindable(),
    arrowCenterOffset = null,
    axis = "x",
  }: Props = $props();

  const vertical = $derived(axis === "y");
  // In Arabic the page lays the panels out right to left, so Embla has to
  // slide that way too. Told "ltr" there, it moved every panel after the
  // first further off screen and pages 2 onward showed nothing.
  const slideDirection = $derived(
    axis === "x" ? getLocaleDirection() : "ltr"
  );
  const arrowsShown = $derived(showArrows && !vertical);

  // The viewport ends --embla-bottom-gap above the container's bottom edge,
  // so its center sits half that gap above the container's 50%.
  const arrowTop = $derived(
    arrowCenterOffset === null
      ? null
      : `calc((100% - var(--embla-bottom-gap)) / 2 + ${arrowCenterOffset}px)`
  );

  // Embla state
  let emblaApi: EmblaCarouselType;
  let emblaNode: HTMLElement;
  // Initialize to 0, emblaApi.scrollTo(initialPanelIndex) handles initial position
  let currentIndex = $state(0);
  let canScrollPrev = $state(false);
  let canScrollNext = $state(false);
  let slides = $state<HTMLElement[]>([]);

  // Reactive values
  let totalSlides = $derived(slides.length);
  let hasMultipleSlides = $derived(totalSlides > 1);

  // Freeze navigation state during transitions to prevent button recreation
  let frozenHasMultipleSlides = $state(false);

  // Initialize frozen state on mount
  $effect(() => {
    // Initialize frozen state to current value on first run
    if (frozenHasMultipleSlides === false && hasMultipleSlides) {
      frozenHasMultipleSlides = hasMultipleSlides;
    }
  });

  // Update frozen state when not frozen
  $effect(() => {
    if (!freezeNavigation) {
      frozenHasMultipleSlides = hasMultipleSlides;
    }
  });

  // Use frozen state for navigation rendering
  let shouldShowNavigation = $derived(
    freezeNavigation ? frozenHasMultipleSlides : hasMultipleSlides
  );

  // Arrow dimensions for content area calculation
  const DEFAULT_ARROW_WIDTH = 48; // Matches CSS button size (WCAG AAA compliant)
  const ARROW_SPACING = 0; // Additional spacing buffer if needed

  let measuredArrowWidth = $state(DEFAULT_ARROW_WIDTH);

  // CRITICAL: Always reserve arrow padding space when showArrows is true
  // This prevents the "burst" effect where content initially renders at full width,
  // then shrinks when arrows appear after slide count is determined.
  // We assume arrows WILL be present initially to avoid layout shift.
  let navPadding = $derived.by(() =>
    arrowsShown ? measuredArrowWidth + ARROW_SPACING : 0
  );

  let prevArrowButton = $state<HTMLButtonElement | undefined>();
  let nextArrowButton = $state<HTMLButtonElement | undefined>();

  let resizeObserver: ResizeObserver | undefined;
  let resizeFallback: (() => void) | undefined;

  // Embla initialization
  function onEmblaInit(event: CustomEvent<EmblaCarouselType>) {
    emblaApi = event.detail;
    _emblaApiRef = emblaApi; // Expose to parent via bindable prop

    // Set up event listeners
    emblaApi.on("select", onSelect);
    emblaApi.on("init", onInit);
    emblaApi.on("reInit", onInit);

    // Initial state
    onInit();
    onSelect();
  }

  // Calculate content area bounds between arrows
  function calculateContentAreaBounds() {
    if (onContentAreaChange && emblaNode) {
      const viewportRect = emblaNode.getBoundingClientRect();

      // CRITICAL: Always assume arrow space when showArrows is true
      // This matches the navPadding calculation above and prevents layout shift
      // where content initially renders larger then shrinks when arrows appear
      const navPaddingValue = arrowsShown
        ? measuredArrowWidth + ARROW_SPACING
        : 0;
      const leftOffset = navPaddingValue;
      const rightOffset = navPaddingValue;

      const contentBounds = {
        left: viewportRect.left + leftOffset,
        right: viewportRect.right - rightOffset,
        width: viewportRect.width - leftOffset - rightOffset,
        top: viewportRect.top,
        bottom: viewportRect.bottom,
        height: viewportRect.height,
      };

      onContentAreaChange(contentBounds);
    }
  }

  function onInit() {
    if (!emblaApi) return;
    slides = emblaApi.slideNodes();

    // Restore scroll position after reInit if preservePosition is enabled
    if (preservePosition && storageKey && typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem(storageKey);
        if (stored) {
          const savedIndex = parseInt(stored, 10);
          if (
            !isNaN(savedIndex) &&
            savedIndex >= 0 &&
            savedIndex < slides.length
          ) {
            // Use jump: true to instantly restore position without animation
            emblaApi.scrollTo(savedIndex, true);
          }
        }
      } catch (error) {
        console.warn(
          "Failed to restore scroll position from sessionStorage:",
          error
        );
      }
    }

    // Calculate initial content area bounds to ensure they're available early
    calculateContentAreaBounds();
  }

  function onSelect() {
    if (!emblaApi) return;
    currentIndex = emblaApi.selectedScrollSnap();
    canScrollPrev = emblaApi.canScrollPrev();
    canScrollNext = emblaApi.canScrollNext();

    // Notify parent of panel change
    onPanelChange?.(currentIndex);

    // Calculate content area bounds between arrows
    calculateContentAreaBounds();
  }

  // Navigation functions
  function scrollPrev() {
    if (emblaApi && canScrollPrev) {
      emblaApi.scrollPrev();
    }
  }

  function scrollNext() {
    if (emblaApi && canScrollNext) {
      emblaApi.scrollNext();
    }
  }

  function scrollTo(index: number) {
    if (emblaApi) {
      emblaApi.scrollTo(index);
    }
  }

  function updateArrowPadding() {
    const prevWidth = prevArrowButton?.getBoundingClientRect().width ?? 0;
    const nextWidth = nextArrowButton?.getBoundingClientRect().width ?? 0;
    const maxWidth = Math.max(prevWidth, nextWidth);

    measuredArrowWidth = maxWidth > 0 ? maxWidth : DEFAULT_ARROW_WIDTH;

    // Update content bounds whenever arrow sizing changes
    calculateContentAreaBounds();
  }

  onMount(() => {
    updateArrowPadding();

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => updateArrowPadding());
    } else {
      resizeFallback = () => updateArrowPadding();
      window.addEventListener("resize", resizeFallback);
    }
  });

  // A mouse wheel turns one page per gesture along the carousel's own axis:
  // the main wheel when the panels stack (axis "y"), a side wheel or
  // trackpad sideways swipe when they sit in a row. Wheel movement across
  // the axis is left alone. A gesture ends after a short quiet gap, so a
  // free-spinning wheel or trackpad momentum still turns only one page.
  const WHEEL_PAGE_THRESHOLD = 40;
  const WHEEL_GESTURE_GAP_MS = 180;

  $effect(() => {
    const node = emblaNode;
    if (!node) return;
    const alongY = vertical;
    let travelled = 0;
    let turned = false;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;

    const onWheel = (event: WheelEvent) => {
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? node.clientHeight
            : 1;
      const along = (alongY ? event.deltaY : event.deltaX) * unit;
      const across = (alongY ? event.deltaX : event.deltaY) * unit;
      if (Math.abs(along) <= Math.abs(across)) return;
      if (!emblaApi || emblaApi.scrollSnapList().length < 2) return;
      event.preventDefault();

      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        travelled = 0;
        turned = false;
      }, WHEEL_GESTURE_GAP_MS);

      if (turned) return;
      travelled += along;
      if (Math.abs(travelled) < WHEEL_PAGE_THRESHOLD) return;
      turned = true;
      // In a right-to-left language the pages run from the right, so a
      // sideways swipe goes the same way as dragging the pages.
      const forward =
        !alongY && slideDirection === "rtl" ? travelled < 0 : travelled > 0;
      if (forward) emblaApi.scrollNext();
      else emblaApi.scrollPrev();
    };

    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(quietTimer);
      node.removeEventListener("wheel", onWheel);
    };
  });

  // Embla moves the slides with transforms; the viewport itself must never
  // scroll. It clips with overflow: hidden, but the browser still scrolls it
  // natively to bring a focused tile or a scrollIntoView target into view
  // (a tap on a tile in a slide still moving does this). Embla's own focus
  // handling (watchFocus, 8.6) resets only scrollLeft and only after a Tab
  // key, so any other native scroll left the page resting between
  // positions. Hold both offsets at 0.
  $effect(() => {
    const node = emblaNode;
    if (!node) return;
    const holdAtOrigin = () => {
      if (node.scrollLeft !== 0) node.scrollLeft = 0;
      if (node.scrollTop !== 0) node.scrollTop = 0;
    };
    node.addEventListener("scroll", holdAtOrigin, { passive: true });
    return () => node.removeEventListener("scroll", holdAtOrigin);
  });

  onDestroy(() => {
    resizeObserver?.disconnect();

    if (resizeFallback) {
      window.removeEventListener("resize", resizeFallback);
    }
  });

  $effect(() => {
    const prev = prevArrowButton;
    const next = nextArrowButton;

    updateArrowPadding();

    if (!resizeObserver) return;

    if (prev) resizeObserver.observe(prev);
    if (next) resizeObserver.observe(next);

    return () => {
      if (prev) resizeObserver?.unobserve(prev);
      if (next) resizeObserver?.unobserve(next);
    };
  });
</script>

<!-- Embla Carousel Container -->
<div
  class="embla {className}"
  class:vertical
  style="height: {height}; width: {width}; --nav-padding: {navPadding}px;"
  style:--swipe-arrow-top={arrowTop}
>
  <!-- Navigation Arrows -->
  {#if arrowsShown && shouldShowNavigation}
    <button
      class="embla__button embla__button--prev"
      onclick={scrollPrev}
      disabled={!canScrollPrev}
      aria-label={t("slide_previous")}
      bind:this={prevArrowButton}
    >
      <svg class="embla__button__svg" viewBox="0 0 532 532">
        <path
          fill="currentColor"
          d="M355.66 11.354c13.793-13.805 36.208-13.805 50.001 0 13.785 13.804 13.785 36.238 0 50.034L201.22 266l204.442 204.61c13.785 13.805 13.785 36.239 0 50.044-13.793 13.796-36.208 13.796-50.002 0a5994246.277 5994246.277 0 0 0-229.332-229.454 35.065 35.065 0 0 1-10.326-25.126c0-9.2 3.393-18.26 10.326-25.2C172.192 194.973 332.731 34.31 355.66 11.354Z"
        />
      </svg>
    </button>
  {/if}

  <!-- Embla Viewport -->
  <div
    class="embla__viewport"
    bind:this={emblaNode}
    use:emblaCarouselSvelte={{
      options: {
        loop,
        startIndex: initialPanelIndex,
        axis,
        direction: slideDirection,
      },
      plugins: [],
    }}
    onemblaInit={onEmblaInit}
    style="--top-padding: {topPadding}px"
  >
    <div class="embla__container">
      {#if children}
        {@render children()}
      {/if}
    </div>
  </div>

  <!-- Navigation Arrows -->
  {#if arrowsShown && shouldShowNavigation}
    <button
      class="embla__button embla__button--next"
      onclick={scrollNext}
      disabled={!canScrollNext}
      aria-label={t("slide_next")}
      bind:this={nextArrowButton}
    >
      <svg class="embla__button__svg" viewBox="0 0 532 532">
        <path
          fill="currentColor"
          d="M176.34 520.646c-13.793 13.805-36.208 13.805-50.001 0-13.785-13.804-13.785-36.238 0-50.034L330.78 266 126.34 61.391c-13.785-13.805-13.785-36.239 0-50.044 13.793-13.796 36.208-13.796 50.002 0 22.928 22.947 206.395 206.507 229.332 229.454a35.065 35.065 0 0 1 10.326 25.126c0 9.2-3.393 18.26-10.326 25.2-45.865 45.901-206.404 206.564-229.332 229.52Z"
        />
      </svg>
    </button>
  {/if}

  <!-- Indicators -->
  {#if showIndicators && hasMultipleSlides}
    <div class="embla__dots">
      {#each slides as _, index}
        <button
          class="embla__dot"
          class:embla__dot--selected={index === currentIndex}
          onclick={() => scrollTo(index)}
          aria-label={t("slide_go_to", { number: index + 1 })}
        >
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .embla {
    position: relative;
    overflow: hidden;
    /* Column flex + a small bottom gap so the viewport never extends all the
       way to the bottom nav. The grid sizes itself to the viewport height, so
       this gap keeps the last pictograph row clear of the nav on short devices
       (the original clip bug). Pagination dots are disabled (showIndicators),
       so this gap replaces the space they used to reserve. */
    display: flex;
    flex-direction: column;
    --embla-bottom-gap: 10px;
    padding-bottom: var(--embla-bottom-gap);
  }

  .embla__viewport {
    overflow: hidden;
    width: 100%;
    flex: 1 1 auto;
    min-height: 0;
    /* Dynamic padding to prevent content from being clipped at top and bottom
       The panel-content applies a translateY transform to center content,
       which can push headers/labels above the viewport and bottom content below.
       This padding creates space at both ends, calculated dynamically based on
       actual header heights to ensure all content is fully visible. */
  }

  .embla__container {
    display: flex;
    height: 100%;
    touch-action: pan-y pinch-zoom;
  }

  .embla__container :global(> *) {
    transform: translate3d(0, 0, 0);
    flex: 0 0 100%; /* Each panel takes full width */
    min-width: 0;
    /* Add padding to each panel that matches the rendered arrow size */
    padding-left: var(--nav-padding, 44px);
    padding-right: var(--nav-padding, 44px);
    box-sizing: border-box;
  }

  /* Vertical paging: panels stack and the container claims vertical drags,
     leaving horizontal ones to the page. */
  .embla.vertical .embla__container {
    flex-direction: column;
    touch-action: pan-x pinch-zoom;
  }

  .embla.vertical .embla__container :global(> *) {
    min-height: 0;
  }

  .embla__button {
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0.5);
    -webkit-appearance: none;
    appearance: none;
    touch-action: manipulation;
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    cursor: pointer;
    border: none;
    padding: 0;
    margin: 0;
    /* Secondary navigation - WCAG AA touch target compliance */
    width: var(--min-touch-target);
    height: var(--min-touch-target);
    z-index: 1;
    border-radius: 50%;
    position: absolute;
    top: var(--swipe-arrow-top, 50%);
    transform: translateY(-50%);

    /* Subtle frosted glass - less prominent since swiping is primary */
    background: var(--theme-card-hover-bg);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    border: 1px solid var(--theme-stroke-strong);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
    color: rgba(255, 255, 255, 0.8);

    /* Smooth transitions matching app design system */
    transition:
      background-color
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard)),
      border-color
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard)),
      box-shadow
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard)),
      color
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard)),
      opacity
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard)),
      transform
        var(--transition-normal, var(--duration-emphasis) var(--ease-standard));

    /* Ensure opacity stays at 1 and doesn't inherit transition effects */
    opacity: 1 !important;
  }

  .embla__button:hover:not(:disabled) {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.2));
    border-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.25));
    transform: translateY(-50%) scale(1.05);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
    color: rgba(255, 255, 255, 0.95);
  }

  .embla__button:active:not(:disabled) {
    transform: translateY(-50%) scale(0.95);
    transition: transform var(--duration-instant) var(--ease-standard);
  }

  .embla__button:focus-visible {
    outline: 2px solid var(--primary-light, #818cf8);
    outline-offset: 2px;
  }

  .embla__button:disabled {
    color: rgba(255, 255, 255, 0.75); /* WCAG AAA */
    cursor: not-allowed;
    opacity: 0.5 !important;
  }

  /* Previous sits where the panels start reading: the left in English, the
     right in Arabic, with its chevron turned to point outward. */
  .embla__button--prev {
    inset-inline-start: 0rem;
  }

  .embla__button--next {
    inset-inline-end: 0rem;
  }

  .embla__button__svg {
    width: 40%;
    height: 40%;
  }

  .embla__button:dir(rtl) .embla__button__svg {
    transform: scaleX(-1);
  }

  /* Mobile: same size for WCAG AA compliance - swiping is primary, arrows are secondary */
  @media (max-width: 768px) {
    .embla__button {
      width: var(--min-touch-target);
      height: var(--min-touch-target);
    }
  }

  /* Reduced motion accessibility */
  @media (prefers-reduced-motion: reduce) {
    .embla__button {
      transition: none;
    }

    .embla__button:hover:not(:disabled) {
      transform: translateY(-50%);
    }

    .embla__button:active:not(:disabled) {
      transform: translateY(-50%);
    }
  }

  .embla__dots {
    flex: 0 0 auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    margin-top: 0.4rem;
  }

  .embla__dot {
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0.5);
    -webkit-appearance: none;
    appearance: none;
    background-color: transparent;
    touch-action: manipulation;
    display: inline-flex;
    text-decoration: none;
    cursor: pointer;
    border: 0;
    padding: 0;
    margin: 0;
    width: var(--min-touch-target);
    height: var(--min-touch-target);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
  }

  .embla__dot:after {
    box-shadow: inset 0 0 0 0.2rem rgba(0, 0, 0, 0.2);
    width: 1.4rem;
    height: 1.4rem;
    border-radius: 50%;
    display: flex;
    align-items: center;
    content: "";
  }

  .embla__dot--selected:after {
    box-shadow: inset 0 0 0 0.2rem rgba(0, 0, 0, 0.8);
  }
</style>
