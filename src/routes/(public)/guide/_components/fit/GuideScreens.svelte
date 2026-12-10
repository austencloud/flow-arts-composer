<!--
  A guide page shown one screen at a time, the way /codex drills down: the
  page is exactly the window under the site header and never scrolls.

  Header: the page's kicker and title, then one pill per screen where they
  all fit their row. Where they do not (measured, not guessed from a
  breakpoint), one box takes the row in their place: the list icon, the
  current screen's name and "n / N". It opens the shell's contents drawer,
  which lists this page's screens first (2026-11-15). Body: the
  current screen, drawn at the zoom that fills the space (GuideFitBox).
  Footer: Back and Next, which step through the screens and then on to the
  previous or next page, with All guides between them. They are one-line
  pills sized to their words at the two edges, All guides centred
  (2026-10-31).

  A lesson of a chapter (`thread`, 2026-11-23, Austen: the lessons are one
  continuous flow, "A, one line") has neither pills nor box count: one thin
  line across the whole chapter stands over the title, a piece per lesson,
  filling screen by screen and carrying on from page to page. Where the
  Contents button shows (phones, tablets, touch screens) the box takes its
  place with the lesson's name, the line right under it, and the title steps
  aside, since the box says it.

  A page may draw the Back and Next names itself (in a combination's
  colours). A page may also draw its title and its list of screens inside its screens
  (`bodyHead`, the hand combinations' run, 2026-11-01): the frame's title
  then stays for screen readers only, the frame draws no pill row, and each
  screen gets the frame's `go` to switch screens from its own list. Such a
  page changes only its card and words between screens (Austen, same day:
  the title and the list must hold still), so the frame keeps its screen
  mounted instead of crossfading the whole screen, records the screen in
  the URL without a history step, and centres the screen in the body. Every
  other page keeps the plain defaults.

  A page whose screens may be opened in any order (`anyOrder`, 2026-11-24,
  Austen on the six Dual-Shift modes) counts the screens opened: its line
  fills by how many have been viewed, so it never runs back, Next leads to
  one not viewed yet until there is none, and Back never counts a new one.

  Which screen shows is URL state (`?screen=2`), so a link opens on the right
  screen and the phone's Back steps back one screen.

  Before hydration the first screen stands where the live frame will draw
  it, centered in the same box, so the page does not change shape when the
  script lands. It is drawn but not shown: the server cannot know the
  window, so its figures and its screen split (the pills) would be the wrong
  size and count, and the page would jump when the live frame took over.
  The title and the Back and Next row show at once; the screen and its
  pills fade in once, at their fitted size. Without scripts the first
  paint shows as it is. The other screens follow in reading order, visually
  hidden, so the prerendered page keeps every word and pictograph label for
  search engines.

  A steady-head page (one figure at one size on every screen, its pills
  fixed) is the exception (2026-10-31, Austen: the words must not wait for
  the script): the server already knows its first screen and its pills, so
  both show at once, and the first paint stays over the live frame until
  the live frame has fitted, then fades into it. Its screens stand at the
  top of the body. A body-head page's first paint is the exception to that
  exception (2026-11-02, Austen: the run's screen showed at its designed
  size, then jumped to its fitted one as it loaded): its title, words and
  list share one group with its card, so the screen waits out of sight
  like any other page's and fades in once, fitted, under a header that
  shows at once.

  A body-head page reached by a link from another page of the same visit
  (the hand combinations' run, 2026-11-01) has no first paint to hand
  over from: it opens live on the URL's screen at once and asks the page
  transition to wait for its first fit (holdPageReady), so the route's
  crossfade runs between two finished pages. During that crossfade the
  header and the Back and Next row stand still and only the body fades
  (guide.css), so the switcher's highlight moves and nothing goes dark.
-->
<script lang="ts" module>
  // Set once the first guide frame of this visit has mounted: after that a
  // frame comes from a client-side navigation, never from the server's
  // first paint.
  let visitStarted = false;
  // Where the last page left its chapter's line, so the next page's line
  // moves on from there.
  let lastLine: { chapter: string; position: number } | null = null;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { browser } from "$app/env";
  import { afterNavigate } from "$app/navigation";
  import { holdPageReady } from "@austencloud/motion";
  import { tileFlight } from "#lib/shared/transitions/tile-flight.svelte.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getGuideChromeContext } from "../guide-chrome-context";
  import { Crossfade, opaqueFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { mutateCurrentUrl } from "#lib/shared/navigation/services/url-state.js";
  import GuideFitBox from "./GuideFitBox.svelte";
  import GuideLoadingMandala from "./GuideLoadingMandala.svelte";
  import {
    pieceFill,
    threadPosition,
    type LessonThread,
  } from "./lesson-thread";
  import {
    followScreen,
    readScreenParam,
    SCREEN_PARAM,
  } from "./guide-screen-url";
  import {
    nextUnviewed,
    previousViewed,
    readViewed,
    saveViewed,
  } from "./viewed-screens";

  type PageLink = { href: string; title: string } | null;
  /** Where Back or Next leads: another screen of this page, or a page. */
  type NavTarget =
    | { kind: "screen"; index: number; text: string }
    | { kind: "page"; href: string; text: string };

  let {
    title,
    titleContent,
    titleId,
    kicker,
    subtitle,
    labels,
    topics,
    prevPage = null,
    nextPage = null,
    hubHref,
    hubLabel,
    screen,
    lead,
    steadyHead = false,
    bodyHead = false,
    thread = null,
    threadName,
    anyOrder,
    navLabel,
    onoverflow,
    cutKey,
    floors,
  }: {
    title: string;
    /** Draws the title in place of the plain `title` string (a page whose
        words can be edited in place). */
    titleContent?: Snippet;
    /** id for the title, for aria-labelledby. */
    titleId?: string;
    kicker?: string;
    /** One line under the title (the tagline). */
    subtitle?: string | null;
    labels: string[];
    /** What each screen shows, for a page that cuts its screens by window
        size: a resize keeps the reader on the same topic in the new cut
        (`followScreen`). Without it a recut keeps the screen number. */
    topics?: string[][];
    prevPage?: PageLink;
    nextPage?: PageLink;
    /** The orange link back to the guide's front page; the front page
        itself has none. */
    hubHref?: string;
    hubLabel?: string;
    /** Draws one screen; `go` switches to another (a page's own list), and
        `viewed` holds the screens opened so far on an any-order page. */
    screen: Snippet<[number, (index: number) => void, ReadonlySet<number>]>;
    /** Drawn above the first screen's content (lesson links). */
    lead?: Snippet;
    /** The header stays the same on every screen, so every screen gets the
        same room: for a page whose screens draw one figure at one size. */
    steadyHead?: boolean;
    /** The page draws its title and its list of screens inside each screen:
        the frame's title stays for screen readers, and no pill row. */
    bodyHead?: boolean;
    /** The page's place on its chapter's line: the line shows in place of
        the pills. */
    thread?: LessonThread | null;
    /** The name the box shows on a screen, where it is not the title (a
        page that teaches several combinations). */
    threadName?: (index: number) => string;
    /** The screens may be opened in any order: the name their viewed ones
        are kept under for the visit. */
    anyOrder?: string;
    /** Draws a Back or Next name; plain text when absent. */
    navLabel?: Snippet<[NavTarget]>;
    /** A screen will not fit at the smallest scale: the page can cut smaller. */
    onoverflow?: () => void;
    /** Changes when the page recuts its screens, so a screen that panned gets
        measured again even if the number of screens stayed the same. */
    cutKey?: unknown;
    /** The smallest scale each screen's figures may draw at (default: the fit
        box's own floor). A screen that will not fit at its floor counts as
        not fitting, so the page hears onoverflow. */
    floors?: (number | undefined)[];
  } = $props();

  // A body-head page opened by a link within the visit starts live on the
  // URL's screen; every other start hands over from the first paint.
  const opensLinked = () => browser && visitStarted && bodyHead;
  const linkedIn = opensLinked();
  const urlScreen = () =>
    Math.min(
      readScreenParam(window.location.search),
      Math.max(0, labels.length - 1)
    );
  let live = $state(linkedIn);
  // A steady-head page's first paint stays over the live frame until the
  // live frame's first fit lands.
  let handedOver = $state(linkedIn);
  let index = $state(linkedIn ? urlScreen() : 0);
  // The route's crossfade waits for the linked page's first fit, and a homepage
  // tile opening into this page waits for it too, so the window never lands on
  // an empty frame (capped by the transition itself; released here at the latest
  // after a second).
  let releaseReady: (() => void) | null =
    linkedIn || tileFlight.kind === "open" ? holdPageReady() : null;
  function release(): void {
    releaseReady?.();
    releaseReady = null;
  }
  function ready(): void {
    handedOver = true;
    release();
  }
  // Only a steady-head page that draws its head in the frame shows its first
  // paint. Every other first paint leaves from out of sight, so its fade-out
  // never flashes it.
  const firstShows = $derived(steadyHead && !bodyHead);
  // While the body has nothing to show (its first paint out of sight, the
  // live frame still fitting), the boot mandala traces in its place.
  const waiting = $derived(!handedOver && !firstShows);
  let direction = $state<1 | -1>(1);
  let pillRow = $state<HTMLElement>();
  const chrome = getGuideChromeContext();
  const count = $derived(labels.length);
  const last = $derived(Math.max(0, count - 1));
  // The screen drawn. A recut can shorten the list before the effect below
  // moves `index`, and a page's screen snippet reads its own list at that
  // number: past the end it drew nothing.
  const shown = $derived(Math.min(index, last));

  // An any-order page's screens opened this visit. The one showing is always
  // among them, the server's first paint included.
  const opened = new SvelteSet<number>();
  function restoreViewed(): void {
    if (anyOrder) for (const n of readViewed(anyOrder)) opened.add(n);
  }
  if (linkedIn) restoreViewed();
  const viewed = $derived<ReadonlySet<number>>(
    new Set([...opened, shown].filter((n) => n <= last))
  );
  $effect(() => {
    if (!anyOrder || !live) return;
    opened.add(shown);
    saveViewed(anyOrder, opened);
  });

  function read(): void {
    index = Math.min(readScreenParam(window.location.search), last);
  }

  /** For a screen's own list of screens. */
  const goTo = (next: number): void => go(next);

  function go(next: number): void {
    if (next === index || next < 0 || next > last) return;
    direction = next > index ? 1 : -1;
    index = next;
    mutateCurrentUrl(
      (url) => {
        if (next === 0) url.searchParams.delete(SCREEN_PARAM);
        else url.searchParams.set(SCREEN_PARAM, String(next + 1));
      },
      // A page that keeps its screen mounted swaps a card, not a page:
      // no history step for each one.
      { mode: bodyHead ? "replace" : "push" }
    );
  }

  // Do all the pills fit their row? The row never scrolls sideways: where
  // they do not fit they are hidden (still laid out, so they keep being
  // measured and the row keeps its height) and the box shows instead. The
  // row and each pill are observed, so a resize, a recut or a late web
  // font all measure again. Without the shell (no drawer to open) the
  // pills always show.
  let boxed = $state(false);
  // Where the pills share the Contents button's line, they start just past
  // it; its width is the label's, which changes with the language.
  let contentsClear = $state<number | null>(null);
  function contentsButton(): HTMLElement | null {
    return document.querySelector<HTMLElement>(".mobile-menu-btn");
  }
  function measureFit(): void {
    if (!pillRow || !chrome) return;
    const btn = contentsButton();
    const row = pillRow.parentElement;
    if (btn && row && btn.offsetWidth > 0) {
      // offsetLeft ignores the tuck transform; the button is fixed.
      const clear = Math.ceil(
        btn.offsetLeft + btn.offsetWidth + 10 - row.getBoundingClientRect().left
      );
      if (clear !== contentsClear) contentsClear = Math.max(0, clear);
    }
    boxed = pillRow.scrollWidth > pillRow.clientWidth + 1;
  }
  $effect(() => {
    const row = pillRow;
    void labels;
    if (!row || !chrome) return;
    const observer = new ResizeObserver(measureFit);
    observer.observe(row);
    for (const pill of row.children) observer.observe(pill);
    const btn = contentsButton();
    if (btn) observer.observe(btn);
    return () => observer.disconnect();
  });

  // The shell lists this page's screens in its drawer, and its Contents
  // button steps aside while the box stands for it.
  $effect(() => {
    if (!chrome || count < 2 || (bodyHead && !thread)) return;
    chrome.setScreens({ title, labels, index: shown, go: goTo });
    return () => chrome.setScreens(null);
  });
  const showsBox = $derived(
    thread ? true : boxed && live && count > 1 && !bodyHead
  );
  const boxName = $derived(threadName?.(shown) ?? title);

  // The line starts where the last page of this chapter left it, then moves.
  const linePosition = $derived(
    thread
      ? threadPosition(thread, anyOrder ? viewed.size - 1 : shown, count)
      : 0
  );
  const carried = untrack(() =>
    browser && visitStarted && thread && lastLine?.chapter === thread.chapter
      ? lastLine.position
      : null
  );
  let lineMoved = $state(carried === null);
  const drawnPosition = $derived(
    lineMoved ? linePosition : (carried ?? linePosition)
  );
  $effect(() => {
    if (thread && live)
      lastLine = { chapter: thread.chapter, position: linePosition };
  });
  $effect(() => {
    if (!chrome) return;
    chrome.setBoxed(showsBox);
    return () => chrome.setBoxed(false);
  });

  function onPopState(): void {
    const before = index;
    read();
    direction = index >= before ? 1 : -1;
  }

  onMount(() => {
    visitStarted = true;
    const fallback = setTimeout(release, 1000);
    const lineFrame = requestAnimationFrame(() =>
      requestAnimationFrame(() => (lineMoved = true))
    );
    read();
    restoreViewed();
    live = true;
    // The page's own onMount runs after this one and may recut for the
    // window; that recut lands before the tick resolves.
    void tick().then(() => (ownCut = true));
    window.addEventListener("popstate", onPopState);
    return () => {
      clearTimeout(fallback);
      cancelAnimationFrame(lineFrame);
      release();
      window.removeEventListener("popstate", onPopState);
    };
  });

  // A link to another screen of this page (`?screen=12`) is a client-side
  // navigation, not a history step: read the URL again after it.
  afterNavigate(() => {
    if (live) onPopState();
  });

  // The split can change after mount (a phone gives long text its own
  // screen). A page that names its screens' topics keeps the reader on the
  // topic they were reading, and the URL follows without a history step;
  // otherwise reread the URL against the new count. Only a screen the URL
  // named is followed: the first read, against the server's cut, can clamp
  // a phone's ?screen=50, and that clamp is not where the reader is.
  //
  // The first recut after mount swaps the server's guess at the window for
  // the window's own cut. The URL's number was written under the window's
  // cut, so it is read again there: following the topic from the server's
  // cut sent a phone's reloaded ?screen=5 to screen 14 (2026-11-15).
  let cutBefore: string[][] | undefined;
  let ownCut = false;
  $effect.pre(() => {
    void count;
    const cut = topics;
    const isLive = live;
    untrack(() => {
      const before = cutBefore;
      cutBefore = cut;
      if (!isLive) return;
      const onUrl = index === readScreenParam(window.location.search);
      const was = before?.[index];
      // The same cut drawn again (a new list, the same screens) stays put:
      // a topic split over two phone screens would land on the first.
      if (was && cut?.[index]?.join() === was.join()) return;
      const next = ownCut && onUrl && was && cut ? followScreen(was, cut) : -1;
      if (next < 0) return read();
      if (next === index) return;
      index = next;
      mutateCurrentUrl(
        (url) => {
          if (next === 0) url.searchParams.delete(SCREEN_PARAM);
          else url.searchParams.set(SCREEN_PARAM, String(next + 1));
        },
        { mode: "replace" }
      );
    });
  });

  const prevScreen = $derived(
    anyOrder ? previousViewed(viewed, index) : index > 0 ? index - 1 : null
  );
  const nextScreen = $derived(
    anyOrder
      ? nextUnviewed(viewed, index, count)
      : index < last
        ? index + 1
        : null
  );
  const prevTarget = $derived<NavTarget | null>(
    prevScreen !== null
      ? { kind: "screen", index: prevScreen, text: labels[prevScreen] ?? "" }
      : prevPage
        ? { kind: "page", href: prevPage.href, text: prevPage.title }
        : null
  );
  const nextTarget = $derived<NavTarget | null>(
    nextScreen !== null
      ? { kind: "screen", index: nextScreen, text: labels[nextScreen] ?? "" }
      : nextPage
        ? { kind: "page", href: nextPage.href, text: nextPage.title }
        : null
  );
</script>

<!-- The Contents list icon, inline so it does not wait for the icon font. -->
{#snippet listIcon(name: string)}
  <svg class={name} viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5.5 4h8M5.5 8h8M5.5 12h8" />
    <path class="dots" d="M2.5 4h.01M2.5 8h.01M2.5 12h.01" />
  </svg>
{/snippet}

{#snippet stepName(target: NavTarget)}
  <span class="step-title"
    >{#if navLabel}{@render navLabel(target)}{:else}{target.text.replaceAll(
        "-",
        "\u2011"
      )}{/if}</span
  >
{/snippet}

<div
  class="guide-screens"
  data-sideways-owns-chrome
  class:live
  class:steady={steadyHead}
  class:body-head={bodyHead}
  class:threaded={thread !== null}
  class:later={live && index > 0 && !steadyHead}
>
  <header class="head">
    {#if thread}
      <!-- Where the reader is in the chapter; the contents list says it in
           words. -->
      <div class="line" aria-hidden="true">
        {#each thread.lengths as length, n (n)}
          <span class="piece" style:flex-grow={length}
            ><span
              class="filled"
              style:transform="scaleX({pieceFill(drawnPosition, n)})"
            ></span></span
          >
        {/each}
      </div>
    {/if}
    <div class="titles">
      {#if kicker}<p class="kicker">{kicker}</p>{/if}
      <h1 class="title" class:unseen={bodyHead} id={titleId}>
        {#if titleContent}{@render titleContent()}{:else}{title}{/if}
      </h1>
      {#if subtitle}<p class="subtitle">{subtitle}</p>{/if}
    </div>
    {#if thread}
      {#if chrome}
        <div class="thread-box">
          <button
            type="button"
            class="screen-box"
            aria-label={t("guide_screens_box_label", {
              name: boxName,
              n: shown + 1,
              total: count,
            })}
            aria-expanded={chrome.contentsOpen}
            aria-controls="guide-drawer"
            onclick={(event) => chrome.openContents(event.currentTarget)}
          >
            {@render listIcon("box-icon")}
            <span class="box-name">
              <Crossfade key={boxName} duration={DURATION.fast}>
                {boxName}
              </Crossfade>
            </span>
          </button>
        </div>
      {/if}
    {:else if count > 1 && !bodyHead}
      <!-- The pills and the box share one cell, both always laid out, so
           the row is the same height whichever shows. -->
      <div
        class="screens-row"
        class:boxed={showsBox}
        style:--contents-clear={contentsClear === null
          ? undefined
          : `${contentsClear}px`}
      >
        <nav
          class="pills"
          aria-label={t("guide_screens_parts")}
          bind:this={pillRow}
        >
          {#each labels as label, n (n)}
            <button
              type="button"
              class="pill"
              aria-current={n === shown ? "step" : undefined}
              onclick={() => go(n)}
            >
              <span class="pill-n">{n + 1}</span>{label}
            </button>
          {/each}
        </nav>
        {#if chrome}
          <button
            type="button"
            class="screen-box"
            aria-label={t("guide_screens_box_label", {
              name: labels[shown] ?? "",
              n: shown + 1,
              total: count,
            })}
            aria-expanded={chrome.contentsOpen}
            aria-controls="guide-drawer"
            onclick={(event) => chrome.openContents(event.currentTarget)}
          >
            {@render listIcon("box-icon")}
            <span class="box-name">
              <Crossfade key={shown} duration={DURATION.fast}>
                {labels[shown] ?? ""}
              </Crossfade>
            </span>
            <span class="box-count" aria-hidden="true"
              >{shown + 1} / {count}</span
            >
          </button>
        {/if}
      </div>
    {/if}
  </header>

  <div class="body">
    {#if waiting}
      <div class="waiting" out:opaqueFade={{ duration: DURATION.fast }}>
        <GuideLoadingMandala />
      </div>
    {/if}
    {#if live && bodyHead}
      <!-- The page's screen stays mounted; it crossfades its own card and
           words, and its title and list hold still. -->
      <GuideFitBox onready={ready}>
        {@render screen(shown, goTo, viewed)}
      </GuideFitBox>
    {:else if live}
      <Crossfade
        key={shown}
        duration={DURATION.normal}
        mode="swap"
        motion="step"
        {direction}
        fill
        label={labels[shown]}
      >
        <GuideFitBox
          contentKey={`${shown}/${labels.length}/${cutKey ?? 0}`}
          top={steadyHead}
          onready={ready}
          {onoverflow}
          min={floors?.[shown]}
        >
          {#if shown === 0 && lead}<div class="lead">{@render lead()}</div>{/if}
          {@render screen(shown, goTo, viewed)}
        </GuideFitBox>
      </Crossfade>
    {/if}
    {#if !live || (steadyHead && !handedOver && index === 0)}
      <!-- Prerender and first paint: screen 1 in the live frame's place;
           the rest stay in the page for search engines, out of sight. A
           steady-head page's first paint shows, and stays over the live
           frame until that has fitted. -->
      {#if !live}
        <noscript>
          <style>
            .guide-screens .first,
            .guide-screens .screens-row {
              opacity: 1 !important;
            }
            .guide-screens .waiting {
              display: none;
            }
          </style>
        </noscript>
      {/if}
      <div
        class="first"
        class:over={live}
        aria-hidden={live ? "true" : undefined}
        out:opaqueFade={{ opacity: firstShows ? 1 : 0 }}
      >
        <div class="first-content">
          {#if lead}<div class="lead">{@render lead()}</div>{/if}
          {@render screen(0, goTo, viewed)}
        </div>
      </div>
      {#if !live && count > 1}
        <div class="rest">
          {#each labels.slice(1) as _, n (n)}{@render screen(
              n + 1,
              goTo,
              viewed
            )}{/each}
        </div>
      {/if}
    {/if}
  </div>

  <nav class="controls" aria-label={t("guide_nav_aria")}>
    <!-- One line each: the chevron says which way, the name says where. -->
    {#if prevTarget?.kind === "screen"}
      <button
        type="button"
        class="step prev"
        aria-label={t("guide_screens_back_to", { name: prevTarget.text })}
        onclick={() => go(prevTarget.index)}
      >
        <i class="fa-solid fa-chevron-left" aria-hidden="true"></i>
        {@render stepName(prevTarget)}
      </button>
    {:else if prevTarget}
      <a
        class="step prev"
        href={prevTarget.href}
        aria-label={t("guide_screens_previous_page", { name: prevTarget.text })}
      >
        <i class="fa-solid fa-chevron-left" aria-hidden="true"></i>
        {@render stepName(prevTarget)}
      </a>
    {:else}
      <span class="step-spacer"></span>
    {/if}
    {#if hubHref}<a class="hub" href={hubHref}
        ><!-- On a narrow row the icon stands alone; the words stay its name. -->
        {@render listIcon("hub-icon")}<span class="hub-words"
          >{hubLabel ?? t("guide_nav_all_guides")}</span
        ></a
      >{:else}<span class="step-spacer"></span>{/if}
    {#if nextTarget?.kind === "screen"}
      <button
        type="button"
        class="step next"
        aria-label={t("guide_screens_next_to", { name: nextTarget.text })}
        onclick={() => go(nextTarget.index)}
      >
        {@render stepName(nextTarget)}
        <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
      </button>
    {:else if nextTarget}
      <a
        class="step next"
        href={nextTarget.href}
        aria-label={t("guide_screens_next_page", { name: nextTarget.text })}
      >
        {@render stepName(nextTarget)}
        <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
      </a>
    {:else}
      <span class="step-spacer"></span>
    {/if}
  </nav>
</div>

<style>
  /* One screen at a time: the guide layout is the window, the guide column
     drops its padding, and the site footer steps out (the Codex does the
     same). */
  :global(.guide-layout:has(.guide-screens)) {
    min-height: 0;
    height: 100dvh;
    overflow: hidden;
  }
  :global(.guide-content:has(.guide-screens)) {
    padding-top: 0;
    padding-bottom: 0;
  }
  :global(.mkt-layer:has(.guide-screens) > .site-footer) {
    display: none;
  }

  /* The whole window under the site header, and nothing more. */
  .guide-screens {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    /* One column the window's width: the pill row's unbroken line must not
       widen the frame past the screen. */
    grid-template-columns: minmax(0, 1fr);
    height: calc(100dvh - var(--marketing-header-h, 64px));
    min-height: 0;
    overflow: hidden;
    box-sizing: border-box;
    color: var(--ink, #1a1a1a);
    /* One spacing rhythm for the frame (2026-12-03). Each step follows the
       window's height, so a short phone gives its room to the figure.
       Loose: the room above a title. Step: from a title to what it heads,
       and the top and bottom of the body. Tight: a title and its tagline.
       Gutter: the one side edge the head, body and foot share, so the box,
       the figures and Back and Next line up. A wide window with a mouse
       takes larger loose and step values (the query further down). */
    --gs-loose: clamp(1rem, 2.4vh, 2.25rem);
    --gs-step: clamp(0.5rem, 1.4vh, 1.25rem);
    --gs-tight: clamp(0.25rem, 0.7vh, 0.5rem);
    --gs-gutter: clamp(0.5rem, 2vw, 3rem);
  }

  .head {
    display: grid;
    gap: var(--gs-step);
    min-width: 0;
    padding: var(--gs-loose) var(--gs-gutter) 0;
    text-align: center;
  }
  .titles {
    display: grid;
    justify-items: center;
    min-width: 0;
  }
  /* The guide content grid places h1s in its "full" column; here the
     title is one row of its own small grid. */
  .titles > * {
    grid-column: 1;
  }
  .kicker {
    margin: 0;
    font-family: Inter, system-ui, sans-serif;
    font-size: 0.75rem;
    font-weight: 650;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-dim, #555);
  }
  /* The guide's calligraphic title: compact on a short phone, a full title
     once the window has height to spare, capped like the Codex header. */
  .title {
    margin: 0;
    padding: 0;
    max-width: 100%;
    font-family: var(--guide-script, "Cormorant Garamond", Georgia, serif);
    font-style: italic;
    font-weight: var(--guide-script-weight, 400);
    font-size: calc(
      clamp(1.7rem, 0.6rem + 3.6vh, 3.75rem) * var(--guide-script-scale, 1) *
        var(--guide-script-narrow, 1)
    );
    line-height: 1.1;
    letter-spacing: 0;
    text-wrap: balance;
    color: var(--ink, #1a1a1a);
  }
  /* A page that draws its title in its screens keeps this one for screen
     readers and search only. */
  .title.unseen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .subtitle {
    margin: var(--gs-tight) 0 0;
    max-width: 60ch;
    font-family: "Cormorant Garamond", Georgia, serif;
    font-size: clamp(1rem, 0.75rem + 0.8vh, 1.4rem);
    font-style: italic;
    line-height: 1.3;
    color: var(--ink-dim, #555);
    text-wrap: balance;
  }

  /* The chapter's line: a piece per lesson, as long as the lesson. The
     kicker sits the loose step under it (this margin and the head's gap);
     on touch the box comes first and the line sits tight under it. */
  .line {
    display: flex;
    gap: 5px;
    width: min(100%, 56rem);
    margin: 0 auto calc(var(--gs-loose) - var(--gs-step));
  }
  .piece {
    flex: 1 1 0;
    min-width: 6px;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 20%, transparent);
  }
  .filled {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: #e8590c;
    transform-origin: left;
    transition: transform var(--duration-emphasis) var(--ease-standard, ease);
  }
  :global([dir="rtl"]) .filled {
    transform-origin: right;
  }
  @media (prefers-reduced-motion: reduce) {
    .filled {
      transition: none;
    }
  }
  /* The box stands for the Contents button, where that button shows. */
  .thread-box {
    display: none;
    justify-items: center;
    min-width: 0;
  }
  /* Thin top and bottom, so a two-line name keeps the box's one height. */
  .thread-box .screen-box {
    padding-block: 0.15rem;
  }

  /* The pills and the box stacked in one cell. */
  .screens-row {
    display: grid;
    min-width: 0;
  }
  .screens-row > * {
    grid-area: 1 / 1;
  }
  .screens-row.boxed .pills,
  .screens-row:not(.boxed) .screen-box {
    visibility: hidden;
  }
  /* A hidden pill whose name runs to two lines must not make the row
     taller than one line of pills, or that page's box and title sit lower
     than every other page's. */
  .screens-row.boxed .pills {
    max-height: 3.25rem;
  }

  /* One pill per screen, centred, when they all fit. They never scroll:
     their overflow is what the fit check reads, and then the box shows. */
  .pills {
    display: flex;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.15rem 0.25rem 0.35rem;
    overflow: hidden;
    justify-content: safe center;
  }
  /* The server's pill count is a guess at the window's screen split; the
     row keeps its height and shows once the page is live. */
  .guide-screens:not(.live) .screens-row {
    opacity: 0;
  }
  .guide-screens.live .screens-row {
    transition: opacity var(--duration-fast) var(--ease-standard);
  }

  /* The box: the Contents button grown across the row. The name wraps to
     a second line rather than being cut; type is fixed, never scaled with
     the window. */
  .screen-box {
    align-self: center;
    justify-self: center;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: min(100%, 36rem);
    min-width: 0;
    min-height: 44px;
    padding: 0.35rem 1rem 0.35rem 0.9rem;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 16%, transparent);
    border-radius: 22px;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 5%, transparent);
    color: var(--ink, #1a1a1a);
    font-family: Inter, system-ui, sans-serif;
    font-size: var(--font-size-sm);
    font-weight: 650;
    line-height: 1.25;
    text-align: start;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ease-standard);
  }
  .screen-box:hover {
    background: color-mix(in oklab, var(--ink, #1a1a1a) 10%, transparent);
  }
  .screen-box:focus-visible,
  .pill:focus-visible {
    outline: 2px solid oklch(0.74 0.11 265);
    outline-offset: 2px;
  }
  .box-icon {
    flex: none;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    opacity: 0.8;
  }
  .box-icon .dots {
    stroke-width: 2.4;
  }
  .box-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: break-word;
  }
  .box-count {
    flex: none;
    font-size: var(--font-size-sm);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--ink-dim, #555);
  }
  .pill {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 0.45em;
    min-height: 44px;
    padding: 0.35em 1em 0.35em 0.45em;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 22%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--ink, #1a1a1a) 4%, transparent);
    color: var(--ink, #1a1a1a);
    font-family: Inter, system-ui, sans-serif;
    font-size: 0.9rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }
  .pill:hover {
    background: color-mix(in oklab, var(--ink, #1a1a1a) 10%, transparent);
  }
  .pill[aria-current="step"] {
    background: #e8590c;
    border-color: transparent;
    color: #fff;
  }
  .pill-n {
    display: inline-grid;
    place-items: center;
    min-width: 1.7em;
    height: 1.7em;
    border-radius: 999px;
    background: color-mix(in oklab, currentColor 14%, transparent);
    font-size: 0.85em;
    font-variant-numeric: tabular-nums;
  }

  .body {
    position: relative;
    min-height: 0;
    min-width: 0;
    padding: var(--gs-step) var(--gs-gutter);
    overflow: hidden;
  }
  .waiting {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  /* The first paint's frame: GuideFitBox's box at the figures' designed
     size (--fit 1), so the live frame takes over in place. Like that box,
     it rests the screen at the optical centre: two parts of the spare room
     above, three below (a screen taller than the body starts at the top). */
  .first {
    display: grid;
    grid-template-rows: minmax(0, 2fr) auto minmax(0, 3fr);
    height: 100%;
    min-height: 0;
    overflow: hidden;
    /* Not shown: GuideFitBox fades the screen in at its fitted size. */
    opacity: 0;
  }
  /* A steady-head page's first screen shows before the script, at the top
     of the body like its live screens. */
  .steady .first {
    grid-template-rows: 0 auto minmax(0, 1fr);
    opacity: 1;
  }
  /* A page that keeps its screen mounted stands it at the optical centre
     of the body, and its first paint stays out of sight: its words, list
     and card share one group whose size only the live fit knows. */
  .steady.body-head .first {
    grid-template-rows: minmax(0, 2fr) auto minmax(0, 3fr);
    opacity: 0;
  }
  /* Once live, the first paint stays over the live frame (which is still
     fitting out of sight) until that has fitted. */
  .first.over {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    padding: inherit;
    pointer-events: none;
  }
  .first-content {
    grid-row: 2;
    width: 100%;
    min-width: 0;
    container-type: inline-size;
  }
  .rest {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .lead {
    display: flex;
    justify-content: center;
    margin-bottom: 0.5rem;
  }

  /* Back at the left edge, Next at the right, All guides centred between
     them whatever the lengths of the two names. Back and Next always get
     equal halves of what All guides leaves; on a narrow row (the query
     below reads this row's own width) All guides gives way first, down to
     its icon. */
  .controls {
    container: guide-foot / inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.6rem;
    padding: clamp(0.4rem, 1vh, 1rem) var(--gs-gutter)
      max(clamp(0.5rem, 1.2vh, 1.25rem), env(safe-area-inset-bottom));
    border-top: 1px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 12%, transparent);
    font-family: Inter, system-ui, sans-serif;
    font-size: 0.95rem;
  }
  .step {
    justify-self: start;
    max-width: 100%;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.5em;
    box-sizing: border-box;
    min-height: 44px;
    /* Thin top and bottom, so a two-line name fits the one-line height. */
    padding: 0.15em 1.1em;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 25%, transparent);
    border-radius: 999px;
    background: transparent;
    color: var(--ink, #1a1a1a);
    font: inherit;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ease-standard);
  }
  .step:hover {
    background: color-mix(in oklab, var(--ink, #1a1a1a) 8%, transparent);
  }
  .step.next {
    justify-self: end;
  }
  .step i {
    flex: none;
    font-size: 0.8em;
    color: var(--ink-dim, #555);
  }
  /* A name stays on one line when it fits and takes a second line inside
     the same pill when it does not ("Staff Placements", "Break it down");
     it is never cut mid-word or shrunk. */
  .step-title {
    display: -webkit-box;
    min-width: 0;
    max-height: 2.4em;
    overflow: hidden;
    font-weight: 650;
    line-height: 1.2;
    overflow-wrap: normal;
    /* A single word longer than the half ("Verhältnisse") breaks at a
       syllable rather than running past the pill. */
    hyphens: auto;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  /* All guides is one line always: its words, or on a narrow row its icon
     alone in a 44px square. */
  .hub {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    box-sizing: border-box;
    min-height: 44px;
    white-space: nowrap;
    padding: 0.4em 1.1em;
    border-radius: 999px;
    background: #e8590c;
    color: #fff;
    font-weight: 650;
    text-decoration: none;
    transition: background var(--duration-fast) var(--ease-standard);
  }
  .hub:hover {
    background: #d24e08;
  }
  .hub-icon {
    display: none;
    flex: none;
    width: 1.1rem;
    height: 1.1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .hub-icon .dots {
    stroke-width: 2.4;
  }
  .step-spacer {
    min-width: 0;
  }
  @container guide-foot (max-width: 480px) {
    .hub {
      width: 44px;
      height: 44px;
      padding: 0;
    }
    .hub-icon {
      display: block;
    }
    .hub-words {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* Each name fills its half, so both get the same room. */
    .step {
      width: 100%;
      gap: 0.3em;
      padding-inline: 0.55em;
    }
    .step.next {
      justify-content: flex-end;
      text-align: right;
    }
  }

  /* A wide window with a mouse (the rail's query) has height to give: the
     loose and step spacing open up a little. */
  @media (min-width: 1024px) and (hover: hover) and (pointer: fine) {
    .guide-screens {
      --gs-loose: clamp(1rem, 2.6vh, 2.5rem);
      --gs-step: clamp(0.75rem, 1.6vh, 1.5rem);
    }
    /* A lesson: its line stays 12px under the site header. */
    .threaded .head {
      padding-top: 0.75rem;
    }
  }

  /* The floating Contents pill sits over the top-left of the frame on
     phones, tablets and touch screens (GuideShell, same query). The pill
     row shares its line, starting just past it, and the title follows, so
     the header costs one row less than stacking under the pill. */
  @media (max-width: 1023.98px), not ((hover: hover) and (pointer: fine)) {
    /* The pill row's page (the only head this reaches; the rules below
       take the others): the box sits 12px under the site header, as a
       lesson's does, the pills and the Contents button on the same line. */
    .head {
      padding-top: 0.5rem;
    }
    /* From the box to the title, the loose step. The row is 4px (0.25rem)
       taller than the box under it, and the head's gap adds a step. */
    .head:has(.pills) .titles {
      margin-top: calc(var(--gs-loose) - var(--gs-step) - 0.25rem);
    }
    /* One screen, no pill row: the title clears the Contents pill. */
    .head:not(:has(.pills)) {
      padding-top: calc(44px + 1.5rem);
    }
    /* The pills start just past the Contents button; the box stands for
       that button and keeps its 36rem cap, so a tablet or a wide touch
       screen gets a centred box, not a bar the width of the window. */
    .screens-row {
      order: -1;
    }
    .pills {
      margin-left: var(--contents-clear, 10rem);
      min-height: 44px;
      justify-content: flex-start;
    }
    .kicker {
      display: none;
    }
    /* A page that draws its own title (the hand combinations' run): the
       title comes with the screen. */
    .body-head .head {
      padding-top: 1rem;
      gap: 0.3rem;
    }
    /* A lesson: the box with its name where the Contents button was, the
       chapter's line under it; the box says the title. */
    .threaded .head {
      gap: 0.6rem;
      padding-top: 0.75rem;
    }
    .thread-box {
      display: grid;
      order: -2;
    }
    .line {
      order: -1;
      margin-bottom: 0;
    }
    .threaded .title {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
  /* A short window (a phone, the Fold inner screen in landscape) spends its
     height on the screen itself: no kicker or tagline line. Twin of
     `bandShowsTagline` in guide-screen-url.ts (`screenRoom`), which keeps the
     opening paragraph on the page while this hides the tagline: change the
     700px line in both places. */
  @media (max-height: 700px) {
    .kicker,
    .subtitle {
      display: none;
    }
  }
  /* Below a large window, past the first screen: the kicker and tagline
     were read on screen 1, so their lines go to the figure. */
  @media (max-width: 1279.98px), (max-height: 800px) {
    .later .kicker,
    .later .subtitle {
      display: none;
    }
  }
  /* A phone, or a narrow portrait window (the Fold's inner screen held
     upright), past the first screen: the active pill names the screen and
     the title has been read, so the title steps aside for the figure. It
     stays in the page for screen readers and search. The queries are
     SMALL_SCREEN_QUERY and NARROW_PORTRAIT_QUERY in guide-screen-url.ts,
     the windows the screen split already treats as small. */
  @media (max-width: 639.98px),
    (max-height: 640px),
    (max-width: 959.98px) and (orientation: portrait) {
    .later .title {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* No title, so no room kept above it: the screen comes up under the
       pills. */
    .later .head:has(.pills) .titles {
      margin-top: 0;
    }
  }
  /* A phone: the footer row tightens so Back and Next keep room for a whole
     name (All guides is already its icon here, the container query above).
     Its sides are the frame's gutter, like the head and body. */
  @media (max-width: 520px) {
    .controls {
      gap: 0.25rem;
      font-size: 0.875rem;
    }
    .pills {
      justify-content: flex-start;
    }
  }
  /* A short phone: the box and the line take no more than the old chip row
     did, so the screen under them keeps its height. */
  @media (max-width: 480px) and (max-height: 800px) {
    .threaded .head {
      padding-top: 0.35rem;
      gap: 0.35rem;
    }
  }

  /* A phone held sideways (the Fold's cover on its side, about 340px tall
     with the browser bar). The site header steps aside
     (data-sideways-owns-chrome, MarketingChrome) and one 44px row holds
     everything: the Contents button (GuideShell, fixed at its left), the
     title, the screen pills, then Back, All guides and Next at the right as
     compact buttons that keep their names for screen readers. There is no
     bottom bar; the screen gets the whole height under the row. */
  @media (max-height: 480px) and (min-width: 700px) {
    :global(.guide-layout:has(.guide-screens)) {
      padding-top: 0;
    }
    .guide-screens {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: 44px minmax(0, 1fr);
      grid-template-areas:
        "head controls"
        "body body";
    }
    .head,
    .head:not(:has(.pills)),
    .body-head .head,
    .threaded .head {
      grid-area: head;
      display: flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 0;
      /* Clears the fixed Contents button. */
      padding: 0 0 0 calc(0.5rem + 40px + 0.6rem);
      text-align: start;
    }
    .titles,
    .head:has(.pills) .titles {
      flex: 0 1 auto;
      justify-items: start;
      /* One row: no loose step above the title here. */
      margin-top: 0;
    }
    .title {
      max-width: 22rem;
      font-size: 1.35rem;
      line-height: 1.2;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* A lesson: its title, whether the frame or the page draws it, then the
       line over the rest of the row. */
    .threaded .title,
    .threaded .title.unseen {
      position: static;
      width: auto;
      height: auto;
      clip-path: none;
      /* A long name takes a second line; it is never cut. */
      font-size: 1.2rem;
      line-height: 1.1;
      white-space: normal;
      overflow: visible;
      text-wrap: balance;
    }
    .thread-box {
      display: none;
    }
    .line {
      order: 0;
      flex: 1 1 0;
      width: auto;
      min-width: 4rem;
      max-width: 20rem;
      margin: 0 0 0 auto;
    }
    .threaded .titles {
      order: -1;
      min-width: 0;
    }
    /* Sideways the Contents button keeps its icon; where the pills do not
       fit they are simply not shown. */
    .screens-row {
      order: 0;
      /* Only the room the title leaves: the hidden pills' natural width
         must not squeeze the title. */
      flex: 1 1 0;
      align-items: center;
    }
    .screen-box {
      display: none;
    }
    .pills {
      align-items: center;
      margin-left: 0;
      min-height: 0;
      padding: 0;
    }
    .pill {
      min-height: 36px;
      font-size: 0.85rem;
    }
    .pill-n {
      font-size: var(--font-size-xs);
    }
    .body {
      grid-area: body;
      padding-block: 0.25rem 0.4rem;
    }
    .controls {
      grid-area: controls;
      /* Sized by its buttons here, so it cannot be a size container. */
      container-type: normal;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0 0.6rem 0 0.6rem;
      border-top: none;
      font-size: 0.85rem;
    }
    .step,
    .step.next {
      justify-content: center;
      width: 36px;
      min-height: 36px;
      padding: 0;
    }
    .step-title,
    .step-spacer {
      display: none;
    }
    .hub {
      min-height: 36px;
      padding: 0 0.9em;
    }
  }
</style>
