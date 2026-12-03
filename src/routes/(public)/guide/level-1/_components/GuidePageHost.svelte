<script lang="ts">
  import LinkChip from "#lib/shared/ui/components/LinkChip.svelte";
  import Sentences from "../../_components/Sentences.svelte";
  /**
   * GuidePageHost - ONE guide topic rendered as its own page: the crawlable,
   * prerendered SEO surface AND the interactive reader for that topic, in one
   * component. Replaces the doorway/scroller split (spec:
   * 2026-07-14-guide-crawlable-paginated-reader-design.md).
   *
   * Reflowable topics render as crawlable, mobile-friendly editorial pages:
   * Austen's verbatim prose + every pictograph's synchronous describePictograph
   * aria-label. Topics that have not migrated to the shared content model fall
   * back to the SAME print-faithful built page used by /print and /book.
   *
   * The companion (tap-a-strip-to-animate) reuses GuideReader's exact context
   * wiring, dynamic-imported + client-gated so its canvas player never touches
   * the prerender path. Topic-to-topic movement is real <a href> client nav
   * between sibling prerendered routes.
   */
  import { onMount } from "svelte";
  import { GUIDE_BODY_PAGES, GROUP_TITLES } from "../_data/guide-manifest";
  import { webPageNeighbours } from "../_data/guide-reader-nav";
  import { level1Thread } from "../_data/lesson-line";
  import { BUILT } from "../_data/built-pages";
  import { GUIDE_CONTENT, hasReflowContent } from "../_data/guide-content";
  import { seoForSlug } from "../_data/guide-page-seo";
  import { taglineInIntro } from "../_data/flow-intro";
  import FlowFrame from "./FlowFrame.svelte";
  import GuideScreens from "../../_components/fit/GuideScreens.svelte";
  import {
    DEFAULT_SCREEN_ROOM,
    tighterRoom,
    watchScreenRoom,
    type ScreenRoom,
  } from "../../_components/fit/guide-screen-url";
  import {
    flowRenderItems,
    flowScreens,
    pageRepeats,
    taglineInHero,
  } from "../_data/flow-render-items";
  import { localizeLevel1Block } from "../_data/localize-level1-content";
  import GuidePage from "./GuidePage.svelte";
  import GuideCompanionHost from "../../_components/GuideCompanionHost.svelte";
  import { getConceptExperienceForGuideSlug } from "#lib/features/learn/domain/concept-experience-registry.js";
  import { buildConceptStartPath } from "#lib/features/learn/domain/concept-routes.js";
  import { setGuidePrintMode } from "../_data/guide-data-context";
  import { loadOverrides } from "../_data/guide-overrides.svelte";
  import "../_styles/guide.css";
  import { TOPIC_PAGES } from "../_topics/topic-pages";
  import {
    HAND_TYPE_KICKER,
    HAND_TYPE_SLUGS,
  } from "../_topics/hand-type-switcher";
  import { guideRelatedLinks } from "../_data/guide-related-links";
  import { plannedVideoFor } from "../../_data/planned-videos";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { localHref } from "#lib/shared/i18n/localized-href.svelte.js";

  let { slug }: { slug: string } = $props();

  const meta = $derived(GUIDE_BODY_PAGES.find((p) => p.id === slug));
  const bodyIndex = $derived(GUIDE_BODY_PAGES.findIndex((p) => p.id === slug));
  const seo = $derived(seoForSlug(slug, meta?.title ?? slug));
  const content = $derived(GUIDE_CONTENT[slug] ?? null);
  const Sheet = $derived(BUILT[slug]);
  const canFlow = $derived(hasReflowContent(slug));
  const useFlow = $derived(canFlow);
  const interactiveLesson = $derived(getConceptExperienceForGuideSlug(slug));
  const relatedLinks = $derived(guideRelatedLinks(slug));
  // Footage this page still needs (planned-videos.ts): a quiet note on the
  // first screen tells the reader it is coming.
  const plannedVideo = $derived(plannedVideoFor(slug));
  // Topics migrated to the shared-record template render their own page in
  // place of the title band and FlowFrame (guide rethink pilot, 2026-10-10).
  const TopicPage = $derived(TOPIC_PAGES[slug] ?? null);
  // The six hand combinations' pages read as one run under one kicker.
  const topicKicker = $derived(
    HAND_TYPE_SLUGS.has(slug)
      ? HAND_TYPE_KICKER
      : meta
        ? `Level 1 · ${GROUP_TITLES[meta.group]}`
        : "Level 1"
  );

  // A reflow topic shows one screen at a time (GuideScreens): its screens
  // and their pill labels come from the same split FlowFrame draws.
  // The cut follows the window's room for words (guide-screen-url.ts); a
  // screen that overflows anyway asks for a tighter one.
  let windowRoom = $state<ScreenRoom>(DEFAULT_SCREEN_ROOM);
  let tighter = $state(0);
  const MAX_TIGHTER = 3;
  // The "Video coming" note sits over the first screen's content, so that
  // screen is cut with room for its words; otherwise a phone's first screen
  // overflowed and recut the whole page (2026-11-07, Negative Space 10 → 17).
  const VIDEO_NOTE_COST = 20;
  const room = $derived.by(() => {
    const r = tighterRoom(windowRoom, tighter);
    if (!plannedVideo) return r;
    const words =
      t("guide_video_coming_label").length +
      t("guide_video_coming_body").length;
    return { ...r, lead: words + VIDEO_NOTE_COST };
  });
  // Most taglines open the page's own intro; show the line once, in the intro.
  // A tagline lifted from a later screen (CCCC) shows there, not under the
  // title as well.
  const heroTagline = $derived.by(() => {
    if (!seo.tagline || !canFlow || !taglineInHero(seo.tagline, room))
      return null;
    const intro = content ? taglineInIntro(content, seo.tagline) : "none";
    if (intro === "contains") return null;
    if (content && intro === "none" && pageRepeats(content, seo.tagline))
      return null;
    return seo.tagline;
  });
  const pageScreens = $derived(
    useFlow && content
      ? flowScreens(
          flowRenderItems(content, seo.tagline ?? "", localizeLevel1Block, {
            room,
          }),
          t("guide_screen_intro")
        )
      : []
  );
  $effect(() => {
    void slug;
    tighter = 0;
  });
  const screenLabels = $derived(pageScreens.map((s) => s.label));

  // The web's order skips the print pages folded into another page.
  const neighbours = $derived(webPageNeighbours(slug));
  const prev = $derived(neighbours.prev);
  const next = $derived(neighbours.next);

  const thread = $derived(level1Thread(slug));

  const prevLink = $derived(
    prev
      ? { href: localHref(`/guide/level-1/${prev.id}`), title: prev.title }
      : null
  );
  const nextLink = $derived(
    next
      ? { href: localHref(`/guide/level-1/${next.id}`), title: next.title }
      : null
  );

  // Pictographs render eagerly (no IntersectionObserver - matches /print, and a
  // scaled/off-screen sheet needs it). getGuidePrintMode() → light ink-on-white.
  setGuidePrintMode();

  // Sheet scale-to-fit for the few topics that do not have reflow content.
  let sheetWrap = $state<HTMLDivElement>();
  let scale = $state(1);
  // .sheet-scale sits centred in .sheet-wrap via `margin: 0 auto` at its OWN
  // unscaled 816px width. Below scale 1, .sheet-wrap is narrower than 816px so
  // the auto margins clamp to 0 (flush-left) and the scaled-down box exactly
  // fills the wrap - no shift needed there. At/above scale 1, .sheet-wrap is
  // wider than 816px so the margins DO centre the unscaled box - but
  // transform-origin: top left then grows it rightward from that already-
  // centred position as scale climbs, not from the wrap's centre. Shifting
  // left by half the EXTRA width the upscale adds (816 * (scale - 1) / 2)
  // re-centres it; max(0, ...) keeps the below-1 case untouched (already
  // correct, needs zero shift).
  const sheetShiftPx = $derived(408 * Math.max(0, scale - 1));

  // Effective page theme (drives dark-mode pictographs in the flow view). Mirrors
  // the CSS resolution: an explicit data-theme wins, else prefers-color-scheme.
  // Client-only - the prerendered HTML carries only pictograph aria-labels (the
  // SVG hydrates), so this never causes an SSR mismatch. Reactive to a theme toggle.
  let isDark = $state(false);

  // Fit lives in an $effect keyed on the bind so route changes between reflow
  // and sheet-only topics cannot leave the sheet stuck at scale 1.
  $effect(() => {
    const el = sheetWrap;
    if (!el) return;
    const fit = () => {
      // Content-box width, not clientWidth: clientWidth includes .sheet-wrap's
      // own inline padding, and a scale derived from it makes the scaled sheet
      // overflow that padding (phantom horizontal scrollbar) - and fires the
      // upscale shift while margin:auto is still clamped flush-left (clipped
      // left edge on ~850px viewports). Content width keeps scale>1 exactly in
      // sync with "margin:auto is actively centering".
      const cs = getComputedStyle(el);
      const inner =
        el.clientWidth -
        parseFloat(cs.paddingLeft) -
        parseFloat(cs.paddingRight);
      const widthScale = inner / 816;
      scale = Math.min(widthScale, 1.9);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  });

  // Per-topic scroll persistence. The topic pages scroll the WINDOW (the route
  // is normal document flow), and SvelteKit's own restore fires before the
  // async pictographs have grown the page, so a dev-server full reload (HMR)
  // used to clamp the position back to the top. Same recipe as GuideReader:
  // persist on scroll (rAF-throttled, guarded during restore), restore with a
  // retry loop that waits for the document to be tall enough to land there.
  const TOPIC_SCROLL_KEY = $derived(`guide-topic-scroll-${slug}`);
  let restoringScroll = false;
  function persistScroll() {
    if (restoringScroll) return;
    try {
      sessionStorage.setItem(TOPIC_SCROLL_KEY, String(window.scrollY));
    } catch {
      // sessionStorage unavailable - position just won't persist.
    }
  }
  onMount(() =>
    watchScreenRoom((v) => {
      windowRoom = v;
      tighter = 0;
    })
  );
  onMount(() => {
    let scrollRaf = 0;
    const onWinScroll = () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        persistScroll();
      });
    };
    window.addEventListener("scroll", onWinScroll, { passive: true });

    let cancelled = false;
    const target = (() => {
      try {
        return Number(sessionStorage.getItem(TOPIC_SCROLL_KEY) ?? 0);
      } catch {
        return 0;
      }
    })();
    if (target > 0) {
      restoringScroll = true;
      let attempts = 0;
      const park = () => {
        if (cancelled) return;
        const maxScroll =
          document.documentElement.scrollHeight - window.innerHeight;
        if (maxScroll >= target || attempts >= 120) {
          window.scrollTo({
            top: Math.min(target, Math.max(0, maxScroll)),
            behavior: "instant",
          });
          restoringScroll = false;
          return;
        }
        attempts += 1;
        requestAnimationFrame(park);
      };
      requestAnimationFrame(park);
    }

    loadOverrides();
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const resolveTheme = () => {
      const attr = root.getAttribute("data-theme");
      isDark = attr ? attr === "dark" : mq.matches;
    };
    resolveTheme();
    mq.addEventListener("change", resolveTheme);
    const themeObs = new MutationObserver(resolveTheme);
    themeObs.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      cancelled = true;
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      window.removeEventListener("scroll", onWinScroll);
      mq.removeEventListener("change", resolveTheme);
      themeObs.disconnect();
    };
  });
</script>

<GuideCompanionHost pageTitle={meta?.title ?? ""} levelLabel="Level 1">
  <main
    class="guide-page-route"
    class:screens={Boolean(TopicPage) || Boolean(useFlow && content)}
  >
    {#if TopicPage}
      <TopicPage
        darkMode={isDark}
        kicker={topicKicker}
        title={seo.h1}
        {slug}
        frame={{
          prevPage: prevLink,
          nextPage: nextLink,
          hubHref: localHref("/guide"),
          thread,
        }}
        lessonHref={interactiveLesson
          ? buildConceptStartPath(interactiveLesson.conceptId)
          : null}
        lessonId={interactiveLesson?.conceptId ?? null}
      />
    {:else if useFlow && content}
      <GuideScreens
        title={seo.h1}
        kicker={topicKicker}
        subtitle={heroTagline}
        labels={screenLabels}
        {thread}
        cutKey={tighter}
        onoverflow={() => {
          if (tighter < MAX_TIGHTER) tighter += 1;
        }}
        prevPage={prevLink}
        nextPage={nextLink}
        hubHref={localHref("/guide")}
        lead={interactiveLesson || relatedLinks.length > 0 || plannedVideo
          ? lessonLinks
          : undefined}
      >
        {#snippet screen(n)}
          <FlowFrame
            {content}
            darkMode={isDark}
            tagline={seo.tagline ?? ""}
            layout={slug === "the-grid" ? "grid-reference" : "default"}
            screen={pageScreens[n]?.items ?? []}
            {room}
          />
        {/snippet}
      </GuideScreens>
    {:else}
      <header class="topic-hero" class:sheet-topic={!canFlow}>
        <!-- Built sheet fallbacks paint their own title. Reflow pages use this
           compact title band so the topic begins without a stack of controls. -->
        <div class="topic-title">
          <h1 class:visually-hidden={!canFlow}>{seo.h1}</h1>
          {#if heroTagline}<p class="hero-tagline">
              <Sentences text={heroTagline} />
            </p>{/if}
        </div>
        {#if interactiveLesson || relatedLinks.length > 0}
          <span class="interactive-lesson">
            {#if interactiveLesson}
              <LinkChip
                href={buildConceptStartPath(interactiveLesson.conceptId)}
                ><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i>
                Learn this interactively</LinkChip
              >
            {/if}
            {#each relatedLinks as link (link.href)}
              <LinkChip href={localHref(link.href)}
                ><i class="fa-solid fa-{link.icon}" aria-hidden="true"></i>
                {t(link.labelKey)}</LinkChip
              >
            {/each}
          </span>
        {/if}
      </header>

      {#if useFlow && content}
        <FlowFrame
          {content}
          darkMode={isDark}
          tagline={seo.tagline ?? ""}
          layout={slug === "the-grid" ? "grid-reference" : "default"}
        />
      {:else if Sheet}
        <!-- Print-friendly fallback: the SAME built _pages sheet the book uses,
           scaled to fit its available screen footprint. -->
        <div
          class="sheet-wrap"
          bind:this={sheetWrap}
          style="height: {1056 * scale}px"
        >
          <div
            class="sheet-scale"
            style="transform: translateX(-{sheetShiftPx}px) scale({scale})"
          >
            <GuidePage
              title={meta?.title}
              pageNumber={bodyIndex >= 0 ? bodyIndex + 1 : undefined}
              fullBleed={true}
            >
              <Sheet />
            </GuidePage>
          </div>
        </div>
      {/if}
    {/if}

    {#if !(useFlow && content) && !TopicPage}
      <nav class="topic-nav" aria-label={t("guide_nav_aria")}>
        {#if prev}
          <a
            class="nav-link prev"
            href={localHref(`/guide/level-1/${prev.id}`)}
          >
            <span class="nav-dir">{t("guide_nav_previous")}</span><span class="nav-title"
              >{prev.title}</span
            >
          </a>
        {:else}
          <span class="nav-spacer"></span>
        {/if}
        <a class="nav-link hub" href={localHref("/guide")}
          >{t("guide_nav_all_guides")}</a
        >
        {#if next}
          <a
            class="nav-link next"
            href={localHref(`/guide/level-1/${next.id}`)}
          >
            <span class="nav-dir">{t("guide_nav_next")}</span><span class="nav-title"
              >{next.title}</span
            >
          </a>
        {:else}
          <span class="nav-spacer"></span>
        {/if}
      </nav>
    {/if}
  </main>
</GuideCompanionHost>

{#snippet lessonLinks()}
  {#if plannedVideo}
    <!-- Sits with the first screen's words; its type never reads --fit. -->
    <p class="video-coming" data-planned-video={plannedVideo.slug}>
      <span
        ><strong>{t("guide_video_coming_label")}</strong>
        {t("guide_video_coming_body")}</span
      >
    </p>
  {/if}
  {#if interactiveLesson || relatedLinks.length > 0}<span class="interactive-lesson">
    {#if interactiveLesson}
      <LinkChip href={buildConceptStartPath(interactiveLesson.conceptId)}
        ><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i>
        Learn this interactively</LinkChip
      >
    {/if}
    {#each relatedLinks as link (link.href)}
      <LinkChip href={localHref(link.href)}
        ><i class="fa-solid fa-{link.icon}" aria-hidden="true"></i>
        {t(link.labelKey)}</LinkChip
      >
    {/each}
  </span>{/if}
{/snippet}

<style>
  /* Standalone editorial topic page - owns its light/dark palette (not the app's
     dark-canvas --theme-* vars) and hands FlowFrame the matching --ink. */
  .guide-page-route {
    min-height: 100vh;
    background: #fbfaf7;
    color: #1a1a1a;
    padding-block: 1.5rem 0;
    --ink: #1a1a1a;
    --ink-dim: #555;
    --glyph-invert: 0;
    /* The page's own ground, for a disc that must read on any fill. */
    --guide-plate: #fbfaf7;
    /* Size container so FlowFrame's card rows can break out to a fraction of THIS
       route's width (cqw) - using wide/4K screens - while the reading column stays
       narrow. inline-size only: block-size (min-height: 100vh) is unaffected. */
    container-type: inline-size;
  }
  /* One screen at a time (GuideScreens owns the frame): the route spans
     the full width on every screen. */
  .guide-page-route.screens {
    min-height: 0;
    padding-block: 0;
  }
  :global(.guide-content > .guide-page-route.screens) {
    grid-column: full;
  }

  /* A centred section break, like every Guide page header: title, tagline,
     then the lesson links, on the reading column's axis. */
  .topic-hero {
    max-width: 76rem;
    margin: 0 auto;
    padding: 1rem 1.5rem 0.75rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 0.65rem;
    text-align: center;
  }
  .topic-title {
    min-width: 0;
  }
  /* The page title in the guide's signature calligraphic script (the same
     --guide-script the printed sheet uses for its title), so the crawl/flow
     surface opens with the book's identity rather than a plain serif. Sized up
     from the sheet's fixed 48pt to a fluid hero, coloured with the editorial ink
     so it reads on both the warm-white and dark columns. */
  .topic-hero h1 {
    margin: 0;
    padding: 0;
    font-family: var(--guide-script, "Cormorant Garamond", Georgia, serif);
    font-style: italic;
    font-weight: var(--guide-script-weight, 400);
    font-size: calc(clamp(3rem, 6cqw, 4.4rem) * var(--guide-script-scale, 1));
    line-height: 0.95;
    letter-spacing: 0;
    color: var(--ink, #1a1a1a);
  }
  /* Sheet mode: keep the h1 in the a11y tree (page still has one heading) but
     take it out of the visual flow, since the sheet paints its own title. */
  .topic-hero h1.visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .hero-tagline {
    margin: 0.2rem 0 0;
    font-family: "Cormorant Garamond", Georgia, serif;
    font-size: clamp(1.15rem, 2.6vw, 1.4rem);
    font-style: italic;
    line-height: 1.4;
    color: var(--ink-dim, #555);
  }
  /* This page owns a light and a dark palette, so the chip reads its colors
     from the page's ink rather than the app's dark-canvas theme. */
  /* A small side note, quiet beside the page's words: one size at every
     window (guide type roles), never a screen of its own. */
  .video-coming {
    max-width: 34rem;
    margin: 0 auto;
    padding: 0.35rem 0.8rem;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 14%, transparent);
    border-radius: 12px;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--ink-dim, #555);
    text-align: start;
  }
  .video-coming strong {
    color: var(--ink, #1a1a1a);
    font-weight: 600;
  }
  .interactive-lesson {
    --theme-text: var(--ink, #1a1a1a);
    --theme-accent: #647ff1;
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
  }
  /* Print-friendly sheet: fit-to-width scale (up to 1.9x - see sheetShiftPx),
     its own footprint box so the scaled 816×1056 sheet doesn't leave a gap OR
     overlap the nav below (transform doesn't affect layout - .sheet-wrap's
     height is bound to the live scaled height via inline style). Centered,
     horizontal scroll on very narrow screens. max-width raised well past the
     816*1.9=1550px the sheet needs at its cap, so wide/4K viewports actually
     have room to reach it (816px's own max-width alone would cap fit-width
     scale at ~1.1x, never reaching 1.9). */
  .sheet-wrap {
    max-width: 112.5rem;
    margin: 1rem auto 0;
    padding: 0 1rem;
    overflow-x: auto;
  }
  .sheet-scale {
    width: 816px;
    height: 1056px;
    transform-origin: top left;
    /* Reserve the SCALED footprint on .sheet-wrap itself (bound in the markup to
       1056 * scale) - see sheetShiftPx above for why the transform also carries a
       translateX. */
    margin: 0 auto;
  }

  .topic-nav {
    max-width: 44rem;
    margin: 1rem auto 0;
    padding: 1rem 1.5rem 2rem;
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 0.75rem;
    border-top: 1px solid
      color-mix(in oklab, var(--ink, #1a1a1a) 15%, transparent);
  }
  .nav-link {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 44px;
    padding: 0.6rem 1.1rem;
    border-radius: 12px;
    border: 1px solid color-mix(in oklab, var(--ink, #1a1a1a) 25%, transparent);
    color: var(--ink, #1a1a1a);
    text-decoration: none;
    flex: 1 1 0;
    transition: background var(--duration-instant) var(--ease-standard);
  }
  .nav-link:hover {
    background: color-mix(in oklab, var(--ink, #1a1a1a) 8%, transparent);
  }
  .nav-link.next {
    text-align: right;
  }
  .nav-link.hub {
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    font-weight: 650;
    background: #e8590c;
    color: #fff;
    border-color: transparent;
  }
  .nav-link.hub:hover {
    background: #d24e08;
  }
  .nav-dir {
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-dim, #555);
  }
  .nav-title {
    font-size: 0.98rem;
    font-weight: 600;
  }
  .nav-spacer {
    flex: 1 1 0;
  }

  @container (max-width: 44rem) {
    .topic-hero {
      padding: 1rem 1rem 0.5rem;
      position: relative;
    }
    .topic-hero h1 {
      font-size: clamp(2.8rem, 15cqw, 3.6rem);
    }
    /* On a phone the empty slot beside the first or last page would push
       the two buttons to one side; let the buttons share the row instead. */
    .nav-spacer {
      display: none;
    }
    .nav-link.hub {
      flex: 1 1 0;
    }
  }

  /* Dark mode lets the site's own navy backdrop show through, as the Guide
     hub does, instead of painting a separate gray page over it. */
  @media (prefers-color-scheme: dark) {
    .guide-page-route {
      background: transparent;
      color: #ececf2;
      --ink: #ececf2;
      --ink-dim: #a8a8b4;
      --glyph-invert: 1;
      --guide-plate: var(--guide-canvas, oklch(0.13 0.015 270));
    }
  }
  :global(:root[data-theme="light"]) .guide-page-route {
    background: #fbfaf7;
    color: #1a1a1a;
    --ink: #1a1a1a;
    --ink-dim: #555;
    --glyph-invert: 0;
    --guide-plate: #fbfaf7;
  }
  :global(:root[data-theme="dark"]) .guide-page-route {
    background: transparent;
    color: #ececf2;
    --ink: #ececf2;
    --ink-dim: #a8a8b4;
    --glyph-invert: 1;
    --guide-plate: var(--guide-canvas, oklch(0.13 0.015 270));
  }
</style>
