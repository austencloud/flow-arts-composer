<script lang="ts">
  import { onMount } from "svelte";
  import GuideShell from "./_components/GuideShell.svelte";
  import SequenceShowcase from "./level-1/_components/SequenceShowcase.svelte";
  import HubPictograph from "./_components/HubPictograph.svelte";
  import GuideScreens from "./_components/fit/GuideScreens.svelte";
  import { watchSmallScreen } from "./_components/fit/guide-screen-url";
  import DifficultyBadge from "#lib/shared/components/DifficultyBadge.svelte";
  import {
    GROUP_TITLES,
    bodyPagesByGroup,
  } from "./level-1/_data/guide-manifest";
  import { THE_GRID_ALPHA3 } from "./level-1/_data/the-grid-pictograph";
  import { aabbWordSteps } from "./level-1/_data/aabb-word";
  import {
    bakeReversals,
    stripToSequence,
  } from "./level-1/_data/guide-sequence-adapter";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    EX_C,
    EX_S,
    TOPIC_THUMBS,
    GLYPH_A_TURN,
  } from "./level-2/_data/glyph-examples";
  import {
    ZANS_DIAMOND_ORIGINAL,
    zansDiamondStrip,
  } from "#lib/shared/guide-topics/zans-diamond-topic.js";
  import { getAvailableConcepts } from "#lib/features/learn/domain/concept-experience-registry.js";
  import {
    buildConceptPath,
    buildConceptStartPath,
  } from "#lib/features/learn/domain/concept-routes.js";
  import { Orientation } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import { tDynamic } from "#lib/shared/i18n/i18n.svelte.js";
  import { page } from "$app/state";
  import LocaleAlternates from "#lib/shared/components/LocaleAlternates.svelte";
  import { localHref } from "#lib/shared/i18n/localized-href.svelte.js";
  import {
    localizePath,
    splitLocalePath,
  } from "#lib/shared/i18n/seo-locales.js";

  const hubUrl = $derived(
    `https://tkaflowarts.com${localizePath("/guide", splitLocalePath(page.url.pathname).locale)}`
  );

  const firstTopic = bodyPagesByGroup()[0]?.entries[0]?.entry;
  const firstTopicHref = firstTopic
    ? `/guide/level-1/${firstTopic.id}`
    : "/guide/level-1";

  // Lesson first (approved 2026-10-10): the primary action opens the first
  // published lesson from its first step; reading the written guide is the
  // second choice.
  const firstLessonId = getAvailableConcepts()[0]?.id;
  const firstLessonHref = firstLessonId
    ? buildConceptStartPath(firstLessonId)
    : buildConceptPath();

  // Show, then tell (2026-10-10): Level 1's three stages, each with a real
  // picture of what it teaches. The word is the Words page's own AABB.
  const [aabbStart, ...aabb] = aabbWordSteps(
    "guide-hub-word",
    Orientation.IN,
    Orientation.IN
  );
  const word = bakeReversals(aabb);
  // The first screen plays that same word with staves: the player holds the
  // start position, plays and loops, and its four beats sit in one row under
  // it, the way the Guide's word screens draw it (SequenceShowcase's word
  // stack).
  const heroItems = [aabbStart!, ...word];
  const heroSequence = stripToSequence(heroItems as never, {
    word: "AABB",
    name: "AABB",
  });
  const heroRender = {
    propType: PropType.STAFF,
    showTKA: true,
    showReversals: true,
  };
  const levelOne = bodyPagesByGroup().map((bucket) => ({
    group: bucket.group,
    title: GROUP_TITLES[bucket.group],
    href: `/guide/level-1/${bucket.entries[0]?.entry.id ?? ""}`,
  }));

  // The front page drills down like every guide page (2026-10-24 fit pass):
  // the way in, Level 1's three stages, then everything else. The window is
  // the page and it never scrolls.
  // On a phone the section list runs across two screens, so it never pans.
  let small = $state(false);
  let heroCopyH = $state(0);
  // On a phone the four beats show only when each tile can be 88px or more
  // (the Guide's floor for row pictographs) with the player at least as wide
  // as the row. The player is as wide as its row and as tall as the height
  // the words leave, so the row fits when that player is 4 x 88px plus the
  // tiles' 4px frame. Measured on the page, not listed by device.
  const TILE_MIN = 88;
  let heroEl: HTMLElement | undefined = $state();
  let heroRoom = $state({ w: 0, h: 0, gap: 0 });
  let heroRow = $state(true);
  function measureHeroRoom() {
    if (!heroEl) return;
    const style = getComputedStyle(heroEl);
    heroRoom = {
      w: heroEl.clientWidth,
      h: parseFloat(style.getPropertyValue("--fit-area-h")) || 0,
      // The words-to-picture gap as the page sets it (--hero-gap on a
      // phone), so this check and the player's CSS sums agree.
      gap: parseFloat(style.rowGap) || 0,
    };
  }
  $effect(() => {
    if (!heroEl) return;
    const box = heroEl.closest(".fit-content") ?? heroEl;
    const ro = new ResizeObserver(measureHeroRoom);
    ro.observe(box);
    ro.observe(heroEl);
    measureHeroRoom();
    return () => ro.disconnect();
  });
  $effect(() => {
    const phone = typeof window !== "undefined" && window.innerWidth < 768;
    const rowPlayer = Math.min(
      (heroRoom.h - heroCopyH - heroRoom.gap - 4) / 1.25,
      heroRoom.w
    );
    heroRow = !phone || !heroRoom.h || rowPlayer >= TILE_MIN * 4 + 4;
  });
  onMount(() => watchSmallScreen((v) => (small = v)));
  const SECTIONS_ON_FIRST_PHONE_SCREEN = 3;
  const screenLabels = $derived([
    tDynamic("guide_hub_screen_start"),
    tDynamic("guide_hub_level1_title"),
    tDynamic("guide_hub_read_by_section"),
    // The phone's second list screen carries a number, as on the Ratios page.
    ...(small ? [`${tDynamic("guide_hub_read_by_section")} (2)`] : []),
  ]);
  const nextPage = firstTopic
    ? { href: localHref(firstTopicHref), title: firstTopic.title }
    : null;

  // Each row of the list carries a picture of its section (2026-11-20, Guide
  // pass 2), drawn by the same HubPictograph as the stages above. Picks:
  // Level 2 is turns, so the A with a turn; Ratios, the one-to-one turn
  // example; the Codex, a lettered C; Motion paths, the S with two arcs; Zan's
  // Diamond, one step of that pattern; the book, the first picture of the
  // Words page's word.
  const sectionPictures = {
    level2: GLYPH_A_TURN,
    ratios: TOPIC_THUMBS["one-one-turns"],
    codex: EX_C,
    motion_paths: EX_S,
    zans_diamond: zansDiamondStrip(ZANS_DIAMOND_ORIGINAL)[2],
  } as const;
  const bookPicture = word[0];

  // Level 1 lives in its stages; the list carries the rest.
  const guideSections = [
    {
      key: "level2",
      href: "/guide/level-2/turns",
    },
    {
      key: "ratios",
      href: "/guide/ratios",
    },
    {
      key: "codex",
      href: "/codex",
    },
    {
      key: "motion_paths",
      href: "/guide/motion-paths",
    },
    {
      key: "zans_diamond",
      href: "/guide/zans-diamond",
    },
  ] as const;
</script>

<svelte:head>
  <title>{tDynamic("guide_hub_seo_title")}</title>
  <meta name="description" content={tDynamic("guide_hub_seo_description")} />
  <link rel="canonical" href={hubUrl} />
  <LocaleAlternates path="/guide" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={hubUrl} />
  <meta property="og:title" content={tDynamic("guide_hub_title")} />
  <meta
    property="og:description"
    content={tDynamic("guide_hub_social_description")}
  />
  <meta property="og:site_name" content="The Kinetic Alphabet" />
  <meta
    property="og:image"
    content="https://tkaflowarts.com/branding/og-image.png"
  />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="The Kinetic Alphabet" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@tkaflowarts" />
  <meta name="twitter:title" content={tDynamic("guide_hub_title")} />
  <meta
    name="twitter:description"
    content={tDynamic("guide_hub_social_description")}
  />
  <meta
    name="twitter:image"
    content="https://tkaflowarts.com/branding/og-image.png"
  />
</svelte:head>

<GuideShell>
  <main class="guide-hub guide-page-route">
    <GuideScreens
      title={tDynamic("guide_hub_title")}
      labels={screenLabels}
      {nextPage}
    >
      {#snippet screen(n)}
        {#if n === 0}
          <section
            class="hero"
            class:no-row={!heroRow}
            bind:this={heroEl}
            aria-label={screenLabels[0]}
            style:--copy-h="{heroCopyH}px"
          >
            <div class="hero-copy" bind:clientHeight={heroCopyH}>
              <p class="lead">{tDynamic("guide_hub_lead")}</p>
              <div class="intro-actions">
                <a class="primary-action" href={firstLessonHref}>
                  {tDynamic("guide_hub_start_lesson")}
                  <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
                </a>
                <a class="secondary-action" href={localHref(firstTopicHref)}>
                  {tDynamic("guide_hub_read_guide")}
                </a>
              </div>
            </div>
            <div class="hero-art">
              <SequenceShowcase
                sequence={heroSequence}
                items={heroItems as never}
                render={heroRender}
                variant="compact"
                picTheme="dark"
                loop
              />
            </div>
          </section>
        {:else if n === 1}
          <section class="level-one" aria-labelledby="level-one-heading">
            <h2 id="level-one-heading" class="level-heading">
              <DifficultyBadge level={1} size="1.4em" />
              {tDynamic("guide_hub_level1_title")}
            </h2>
            <p class="section-lead">{tDynamic("guide_welcome_pictographs")}</p>
            <ol class="stages">
              {#each levelOne as stage (stage.group)}
                <li class="stage" class:word-stage={stage.group === "1.2"}>
                  <a href={localHref(stage.href)}>
                    <span class="stage-art" aria-hidden="true">
                      {#if stage.group === "1.0"}
                        <HubPictograph
                          pictographData={THE_GRID_ALPHA3}
                          hands
                          showTKA={false}
                        />
                      {:else if stage.group === "1.1"}
                        <HubPictograph pictographData={word[2]} />
                      {:else}
                        {#each word as step (step.id)}
                          <HubPictograph pictographData={step} showReversals />
                        {/each}
                      {/if}
                    </span>
                    <span class="stage-label">
                      <span class="stage-number">{stage.group}</span>
                      <strong>{stage.title}</strong>
                      <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                    </span>
                  </a>
                </li>
              {/each}
            </ol>
          </section>
        {:else}
          <section class="section-index" aria-labelledby="section-index-heading">
            <h2 id="section-index-heading">
              {tDynamic("guide_hub_read_by_section")}
            </h2>
            <div class="section-list">
              {#each !small ? guideSections : n === 2 ? guideSections.slice(0, SECTIONS_ON_FIRST_PHONE_SCREEN) : guideSections.slice(SECTIONS_ON_FIRST_PHONE_SCREEN) as section (section.key)}
                <a class="section-row" href={localHref(section.href)}>
                  <span class="row-art" aria-hidden="true">
                    <HubPictograph pictographData={sectionPictures[section.key]} />
                  </span>
                  <span class="section-copy">
                    <strong>
                      {#if section.key === "level2"}
                        <DifficultyBadge level={2} size="1.3em" />
                      {/if}
                      {tDynamic(`guide_hub_${section.key}_title`)}
                    </strong>
                    <span>{tDynamic(`guide_hub_${section.key}_description`)}</span>
                  </span>
                  <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
                </a>
              {/each}
              {#if !small || n === 3}
              <a class="section-row" href="/guides/level-1.pdf" download>
                <span class="row-art" aria-hidden="true">
                  <HubPictograph pictographData={bookPicture} />
                </span>
                <span class="section-copy">
                  <strong class="pdf-title">
                    <i class="fa-solid fa-file-arrow-down" aria-hidden="true"></i>
                    {tDynamic("guide_hub_pdf_title")}
                  </strong>
                  <span class="pdf-description"
                    >{tDynamic("guide_hub_pdf_description")}</span
                  >
                  <span class="pdf-action"
                    >{tDynamic("guide_hub_download_pdf")}</span
                  >
                </span>
              </a>
              {/if}
            </div>
          </section>
        {/if}
      {/snippet}
    </GuideScreens>
  </main>
</GuideShell>

<style>
  .guide-hub {
    --guide-accent: var(--theme-accent, #7c9cff);
    --ink: var(--theme-text, #f6f4ff);
    --ink-dim: var(--theme-text-dim, rgba(236, 233, 245, 0.68));
    --guide-stroke: var(--theme-stroke, rgba(255, 255, 255, 0.12));
    --guide-card: var(--theme-card-bg, rgba(255, 255, 255, 0.035));
    grid-column: full;
    width: 100%;
    min-width: 0;
    color: var(--ink);
    font-family: Inter, system-ui, sans-serif;
  }

  h2 {
    margin: 0;
    color: var(--ink);
    font-size: clamp(1.3rem, 1rem + 1vw, 1.75rem);
    font-weight: 740;
    letter-spacing: -0.02em;
    text-align: center;
    text-wrap: balance;
  }

  .level-heading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
  }

  /* Start: the welcome and the way in beside a pictograph drawing itself,
     one pair centred in the screen. Only the picture grows with the window
     (--fit); the words keep their size. */
  .hero {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: center;
    gap: clamp(2rem, 5vw, 5rem);
  }
  .hero-copy {
    display: flex;
    flex: 0 1 26rem;
    min-width: 0;
    flex-direction: column;
    align-items: flex-start;
  }
  .lead {
    margin: 0;
    color: var(--ink-dim);
    font-size: clamp(1rem, 0.9rem + 0.4vw, 1.25rem);
    line-height: 1.6;
    text-wrap: pretty;
  }
  .intro-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-top: clamp(1rem, 3vh, 2rem);
  }
  /* As wide as the picture itself, so the pair centres on what is seen.
     The showcase sizes its player from the fit box's height (SequenceShowcase,
     the word stack's --room and --stack-w, with no words over the player);
     the box can't read that back, so this is the same sum. Change the two
     together. The beat strip under the player never goes under four 88px
     beats (the showcase's --strip-w, 22rem), so on a short wide window the
     box is the strip's width, not the smaller player's. */
  .hero-art {
    --hero-room: calc(var(--fit-area-h, 100vh) - 3.5rem);
    flex: 0 1 auto;
    width: max(
      min(100%, 22rem),
      min(
        100%,
        calc(36rem * var(--fit, 1)),
        calc(var(--hero-room) - 5.5rem),
        calc(var(--hero-room) * 0.8)
      )
    );
    min-width: 0;
  }

  .primary-action,
  .secondary-action,
  .pdf-action {
    display: inline-flex;
    min-height: 3rem;
    align-items: center;
    justify-content: center;
    gap: 0.7rem;
    border: 1px solid transparent;
    border-radius: 12px;
    color: var(--ink);
    font-size: 0.95rem;
    font-weight: 750;
    text-decoration: none;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background-color var(--duration-fast) var(--ease-standard);
  }
  .primary-action {
    padding: 0.7rem 1.1rem;
    background: var(--guide-accent);
    color: var(--theme-bg, #0b1020);
  }
  .primary-action:hover {
    background: color-mix(in srgb, var(--guide-accent) 84%, white);
  }
  .secondary-action {
    padding: 0.7rem 1.1rem;
    border-color: color-mix(in srgb, var(--ink) 30%, transparent);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .secondary-action:hover {
    border-color: color-mix(in srgb, var(--guide-accent) 58%, transparent);
    background: color-mix(in srgb, var(--guide-accent) 9%, transparent);
  }
  .primary-action:focus-visible,
  .secondary-action:focus-visible,
  .stage a:focus-visible,
  .section-row:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--guide-accent) 72%, white);
    outline-offset: 3px;
  }

  /* Level 1: why pictographs come first, then its three stages as three
     equal boxes. The word's four pictographs share their square as a
     two-by-two block, read left to right, top to bottom. */
  .level-one {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: clamp(0.5rem, 1.5vh, 1.25rem);
  }
  .section-lead {
    max-width: 44rem;
    margin: 0;
    text-align: center;
    color: var(--ink-dim);
    font-size: clamp(1rem, 0.9rem + 0.3vw, 1.15rem);
    line-height: 1.55;
    text-wrap: pretty;
  }
  .stages {
    --stage-gap: clamp(0.75rem, 2vw, 2rem);
    display: flex;
    justify-content: center;
    gap: var(--stage-gap);
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .stage {
    min-width: 0;
    width: calc(13rem * var(--fit, 1));
    max-width: calc((100% - 2 * var(--stage-gap)) / 3);
  }
  .stage a {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.6rem;
    border: 1px solid var(--guide-stroke);
    border-radius: 16px;
    background: var(--guide-card);
    color: var(--ink);
    text-decoration: none;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background-color var(--duration-fast) var(--ease-standard);
  }
  .stage a:hover {
    border-color: var(--guide-accent);
    background: color-mix(in srgb, var(--guide-accent) 8%, transparent);
  }
  .stage-art {
    display: grid;
    align-content: center;
    border-radius: 12px;
    overflow: hidden;
  }
  .word-stage .stage-art {
    aspect-ratio: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1px;
    background: var(--guide-stroke);
  }
  .stage-label {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    font-size: 1.05rem;
  }
  .stage-label strong {
    flex: 1 1 auto;
    min-width: 0;
  }
  .stage-label i,
  .section-row > i {
    flex: 0 0 auto;
    color: color-mix(in srgb, var(--guide-accent) 76%, white);
    font-size: 0.9rem;
  }
  /* Stages carry their book numbers (1.0, 1.1, 1.2), the same as the
     sidebar, so they don't read as Levels 1-3. */
  .stage-number {
    flex: 0 0 auto;
    color: var(--ink-dim);
    font-size: 0.95rem;
    font-style: italic;
    font-variant-numeric: tabular-nums;
  }

  /* More guides: every other part of the guide as a box, and the printable
     book last. */
  .section-index {
    display: grid;
    gap: clamp(0.5rem, 1.5vh, 1.25rem);
    width: min(100%, 76rem);
    margin: 0 auto;
  }
  .section-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 21rem), 1fr));
    gap: clamp(0.5rem, 1vw, 1rem);
  }
  .section-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: clamp(0.6rem, 1.4vh, 1.1rem) 1rem;
    border: 1px solid var(--guide-stroke);
    border-radius: 14px;
    background: var(--guide-card);
    color: var(--ink);
    text-decoration: none;
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      background-color var(--duration-fast) var(--ease-standard);
  }
  .section-row:hover {
    border-color: color-mix(in srgb, var(--guide-accent) 60%, transparent);
    background: color-mix(in srgb, var(--guide-accent) 8%, transparent);
  }
  /* The section's picture: a figure, never under 88px. */
  .row-art {
    flex: 0 0 auto;
    width: 5.5rem;
    border-radius: 10px;
    overflow: hidden;
  }
  .section-copy {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    flex-direction: column;
    gap: 0.2rem;
  }
  .section-copy strong {
    display: flex;
    align-items: center;
    gap: 0.5em;
    font-size: 1.05rem;
    letter-spacing: -0.01em;
  }
  .section-copy > strong.pdf-title {
    white-space: nowrap;
  }
  .section-copy > span {
    color: var(--ink-dim);
    font-size: 0.9rem;
    line-height: 1.4;
  }
  .section-copy > .pdf-action {
    align-self: flex-start;
    margin-top: 0.3rem;
    color: var(--ink);
    flex: 0 0 auto;
    min-height: 2.5rem;
    padding: 0.4rem 0.9rem;
    border-color: var(--guide-stroke);
    background: color-mix(in srgb, var(--ink) 4%, transparent);
    font-size: 0.85rem;
  }

  /* Narrow windows: the buttons fill the column and each stage sits in a
     row, its square beside its name, so the word's pictographs stay
     readable. */
  @media (max-width: 600px) {
    .hero {
      flex-direction: column;
      flex-wrap: nowrap;
      gap: 1rem;
    }
    .hero-copy {
      flex: 0 0 auto;
      align-items: center;
    }
    .lead {
      text-align: center;
    }
    .intro-actions {
      width: 100%;
      flex-direction: column;
    }
    .primary-action,
    .secondary-action {
      width: 100%;
    }
    .stages {
      flex-direction: column;
      align-items: stretch;
      gap: 0.6rem;
    }
    .stage {
      width: 100%;
      max-width: none;
    }
    .stage a {
      flex-direction: row;
      align-items: center;
      gap: 0.85rem;
    }
    .stage-art {
      flex: 0 0 auto;
      width: calc(5.5rem * var(--fit, 1));
    }
    .stage-label {
      flex: 1 1 auto;
      align-items: center;
    }
    .section-copy > span {
      font-size: 0.85rem;
      line-height: 1.3;
    }
  }

  /* Phones (under 768px): the picture is the hero. The buttons share one
     compact row, and the player takes every pixel of height the words leave,
     with its four beats in a row exactly as wide as it is. Its bottom
     progress line lies along the canvas edge instead of in a band of its
     own. The laptop layout is untouched. */
  @media (width < 768px) {
    /* The words as one calm block, then the picture. --hero-gap is the
       room between them; the player's sums below and the beat-row check in
       the script (heroRow) read it, so they follow it. */
    .hero {
      --hero-gap: 0.6rem;
      flex-direction: column;
      gap: var(--hero-gap);
    }
    .hero-copy {
      flex: 0 0 auto;
      align-items: center;
    }
    .lead {
      text-align: center;
      text-wrap: balance;
      line-height: 1.5;
    }
    .intro-actions {
      width: 100%;
      flex-direction: row;
      gap: 0.4rem;
      margin-top: 0.6rem;
    }
    .primary-action,
    .secondary-action {
      flex: 1 1 0;
      width: auto;
      min-width: 0;
      min-height: 2.25rem;
      gap: 0.4rem;
      padding: 0 0.5rem;
      font-size: var(--font-size-compact);
      white-space: nowrap;
    }
    .hero-art {
      width: 100%;
    }
    .hero-art :global(.word-stack) {
      --stack-w: min(
        calc(
          (
              var(--fit-area-h, 100vh) - var(--copy-h, 0px) - var(--hero-gap) -
                0.7rem - 4px
            ) / 1.25
        ),
        100cqw,
        calc(36rem * var(--fit, 1))
      );
      --strip-w: var(--stack-w);
    }
    /* No room for four 88px beats: the row steps aside and the player takes
       its height too. */
    .hero.no-row .hero-art :global(.word-strip) {
      display: none;
    }
    .hero.no-row .hero-art :global(.word-stack) {
      --stack-w: min(
        calc(
          var(--fit-area-h, 100vh) - var(--copy-h, 0px) - var(--hero-gap) - 4px
        ),
        100cqw,
        calc(36rem * var(--fit, 1))
      );
    }
    .hero-art :global(.progress-slot) {
      position: relative;
      z-index: 4;
      height: 0;
    }
    .hero-art :global(.progress-slot .progress-row) {
      position: absolute;
      inset-inline: 0;
      bottom: 0;
      --playback-line-band: transparent;
    }
    .hero-art :global(.progress-slot .playback-line .line) {
      top: auto;
      bottom: 0;
    }
  }

  /* The shortest phones: the sentences set tighter before the player gives
     up any size. */
  @media (width < 768px) and (height <= 700px) {
    .hero {
      --hero-gap: 0.4rem;
    }
    .lead {
      font-size: var(--font-size-sm);
      line-height: 1.3;
    }
    .intro-actions {
      margin-top: 0.4rem;
    }
  }

  /* Smaller windows: the pill already names the screen, so its heading steps
     aside for screen readers only, and the rows tighten so all six fit. */
  @media (max-width: 959.98px), (max-height: 800px) {
    .section-index > h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .section-list {
      gap: 0.45rem;
    }
    .section-row {
      padding: 0.5rem 0.85rem;
    }
    .section-copy {
      gap: 0.1rem;
    }
    .section-copy strong {
      font-size: 1rem;
    }
    .pdf-description {
      display: none;
    }
  }
</style>
