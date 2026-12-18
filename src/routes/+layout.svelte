<script module lang="ts">
  import { browser } from "$app/env";

  // Boot milestone for the app.html fill: this layout's module, and with it
  // the app's entry scripts, has loaded. Runs once at module evaluation,
  // before anything mounts.
  if (browser) {
    (
      window as unknown as { __tkaBootMilestone?: (name: string) => void }
    ).__tkaBootMilestone?.("scripts");
  }
</script>

<script lang="ts">
  import type { Snippet, Component } from "svelte";
  import { onMount } from "svelte";
  import {
    afterNavigate,
    beforeNavigate,
    onNavigate,
    goto,
  } from "$app/navigation";
  import { noteClientNavigation } from "#lib/shared/navigation/services/client-navigation.js";
  import {
    isInModuleHistoryStep,
    isShallowGoto,
  } from "#lib/shared/navigation/services/url-state.js";
  import {
    CARRY_PARAM,
    notifyCarryNavigation,
  } from "#lib/shared/carry/carry-param.js";
  import { keepBareParams } from "#lib/shared/navigation/services/url-bare-params.js";
  import { page } from "$app/state";
  import { finishBootScreen } from "#lib/shared/application/services/boot-screen.js";
  import { dev } from "$app/env";
  import MarketingChrome from "#lib/shared/landing/components/MarketingChrome.svelte";
  import { siteCopyLocale } from "#lib/shared/landing/site-copy.js";
  import {
    followPageLanguage,
    pinDocumentLanguage,
  } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    localizedPageLocale,
    routePathFor,
  } from "#lib/shared/i18n/seo-locales.js";
  import ViewCaptureListener from "#lib/shared/review/ViewCaptureListener.svelte";
  import { detectSiteMode, type SiteMode } from "../config/domains";
  import { navigationMorphs } from "#lib/shared/transitions/navigation-morphs.js";
  import { installRouteMotion } from "@austencloud/motion";
  import {
    startSiteFlight,
    tileFlight,
  } from "#lib/shared/transitions/tile-flight.svelte.js";
  import { isConstrainedConnection } from "#lib/shared/platform/network-conditions.js";
  import { pruneRouteScopedParams } from "#lib/shared/navigation/services/url-parameter-policy.js";
  import {
    markLanding,
    installLandingMarkReader,
  } from "#lib/shared/performance/landing-marks.js";
  import type { LayoutData } from "./$types";
  // The motion clock (durations, --ease-standard*, staggers), shared with
  // Ringmaster and the website. app.css keeps the Composer's own ease and
  // composite tokens on top of it.
  import "@austencloud/motion/css/tokens.css";
  import "@austencloud/motion/css/named-route-morph.css";
  import "@austencloud/motion/css/route-transitions.css";
  import "../app.css";
  // Chip toggle tokens - maps --chip-* to TKA design values
  import "@austencloud/chip-toggle/css/tka-tokens.css";
  // Import modern view transitions CSS
  import "#lib/shared/transitions/view-transitions.css";
  // Gallery results-grid filter motion (exit / move / staggered enter). Scoped
  // to `.pane-results-body`; inert on every other surface.
  import "#lib/shared/transitions/results-motion.css";

  /**
   * Morph instrumentation (DEV only). Times named-snapshot preparation and flags
   * long tasks during the animation window, printed under the `[morph]` prefix.
   * `vt.ready` resolves once both named snapshots and the pseudo-tree are ready;
   * the document root and persistent cosmic canvas are deliberately excluded.
   * A large ready delta now points at incoming-page mount or shared-element
   * rasterization cost. This is the launchpad-dive stutter probe; zero prod cost.
   */
  function startMorphProbe(route: string) {
    const t0 = performance.now();
    const longTasks: number[] = [];
    let po: PerformanceObserver | undefined;
    try {
      po = new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          longTasks.push(Math.round(e.duration));
      });
      po.observe({ entryTypes: ["longtask"] });
    } catch {
      po = undefined;
    }
    const since = () => Math.round(performance.now() - t0);
    const drainLongTasks = () => {
      for (const entry of po?.takeRecords() ?? []) {
        longTasks.push(Math.round(entry.duration));
      }
    };
    const stop = () => {
      drainLongTasks();
      po?.disconnect();
    };
    return {
      attach(vt: { ready: Promise<void>; finished: Promise<void> }) {
        vt.ready.then(
          () => console.debug(`[morph] ${route} snapshot→ready ${since()}ms`),
          (error) => console.debug(`[morph] ${route} snapshot rejected`, error)
        );
        vt.finished.then(
          () => {
            stop();
            // console.debug is deliberately not wrapped by the development
            // console bridge, so profiling cannot POST inside its own window.
            console.debug(`[morph] ${route} finished ${since()}ms`);
            console.debug(
              `[morph] ${route} long tasks (ms):`,
              longTasks.length ? longTasks : "none"
            );
          },
          (error) => {
            stop();
            console.debug(`[morph] ${route} transition rejected`, error);
            console.debug(
              `[morph] ${route} long tasks before rejection (ms):`,
              longTasks.length ? longTasks : "none"
            );
          }
        );
      },
      cancel() {
        stop();
      },
    };
  }

  // Writes the page made itself, and Browse's Back and Forward between its
  // own screens, are the page's motion: a route fade on top replays the
  // arrived screen once the route settles.
  const pageOwnsMotion = (navigation: object) =>
    isShallowGoto(navigation) || isInModuleHistoryStep(navigation, ["browse"]);

  installRouteMotion({
    routes: {},
    onNavigate,
    morphs: navigationMorphs,
    isShallow: pageOwnsMotion,
    onTransition: (transition, navigation) => {
      startSiteFlight(transition, navigation);
      if (import.meta.env.DEV) {
        startMorphProbe(
          `${navigation.from?.url?.pathname}→${navigation.to?.url?.pathname}`
        ).attach(transition);
      }
    },
  });

  // Pages that ask "was I reached from inside the app?" read this while they
  // initialize; onNavigate reports a client navigation before the new page mounts.
  onNavigate((navigation) => {
    noteClientNavigation(
      navigation.from?.url.pathname,
      navigation.to?.url.pathname
    );
  });

  // Each page shows its own language before it is drawn: public pages their
  // URL's, the rest the reader's choice. onNavigate runs for real moves only,
  // Back included, never for a link preloaded on hover.
  onNavigate((navigation) => {
    const to = navigation.to;
    if (!to) return;
    return followPageLanguage(to.url.pathname);
  });

  beforeNavigate((navigation) => {
    tileFlight.navigationStarting(navigation.to?.url.pathname);
    navigation.complete.catch(() => tileFlight.disarm());
  });
  afterNavigate((navigation) => {
    if (navigation.to) {
      tileFlight.navigationSettled(
        navigation.from?.url?.pathname,
        navigation.to.url.pathname
      );
    }
  });

  afterNavigate((navigation) => {
    if (typeof window === "undefined") return;
    // The carry (a guest's sequences leaving an in-app browser) keeps its
    // address part right after every navigation. Inert until it starts.
    notifyCarryNavigation(isShallowGoto(navigation));
    // Its own cleanup below is a shallow write, as are the params other code
    // writes on purpose; only a real arrival is pruned.
    if (isShallowGoto(navigation)) return;
    const pathname = navigation.to?.url.pathname ?? "";

    const arrived = window.location.href;
    const url = new URL(arrived);
    // `fresh` only forces the recovered document through the network. Once the
    // router has accepted that document, it no longer belongs in the URL.
    let changed = url.searchParams.has("fresh");
    if (changed) url.searchParams.delete("fresh");
    // Deleting a parameter rewrites the whole query, which turns a bare flag
    // such as ?mandala into ?mandala=. Compare with bare flags kept, so a
    // prune that removed nothing is not mistaken for a change.
    const beforeRouteCleanup = keepBareParams(arrived, url).search;
    pruneRouteScopedParams(url, pathname);
    const pruned = keepBareParams(arrived, url);
    changed ||= pruned.search !== beforeRouteCleanup;

    if (changed) {
      const cleaned =
        pruned.pathname + (pruned.search ? pruned.search : "") + pruned.hash;
      // Initial afterNavigate callbacks run immediately before SvelteKit marks
      // its router ready. Cross that boundary before using its history API.
      queueMicrotask(
        () => void goto(cleaned, { shallow: true, replace: true })
      );
    }
  });

  let { children, data } = $props<{
    children: Snippet;
    data: LayoutData;
  }>();

  // Marketing routes share one persistent cosmic chrome (MarketingChrome) hosted
  // here at the root layout, which never unmounts across client-side navigation.
  // That keeps the COSMIC background + SiteHeader mounted while only the page
  // content transitions — no flash of the body's saved-theme gradient between
  // pages. App routes (everything else) render children exactly as before.
  // Exact marketing pages + whole subtrees (/shop/*) that all render the same
  // persistent cosmic chrome. The whole /guide subtree joins it: the hub's
  // homepage shared element morphs beneath a stationary header, and the deep
  // guide pages get the same header, footer and theme instead of a second copy
  // mounted by GuideShell.
  const MARKETING_EXACT = new Set([
    "/",
    "/about",
    // /roots is a 301 redirect to /notation (routes/(public)/roots/+page.ts) and
    // never renders its own chrome, so it's intentionally absent here. /roots/software
    // is a standalone kept page (not part of the redirect) and needs its own entry.
    "/roots/software",
    "/support",
    // Festival signup funnel — the QR on every sample-pack signup card lands
    // here. Wants the cosmic chrome and the .mkt-shell root ramp for 4K.
    "/start",
    "/composer",
    "/atlas",
    "/faq",
    "/tricks",
    "/learn/staff-spinning-choreography",
    // The archive, moved off /notation on 2026-09-03 and withdrawn on
    // 2026-10-14: /history shows the "being rebuilt" note and the full
    // archive sits unlisted at /history/draft. Two exact pages, not a subtree.
    "/history",
    "/history/draft",
  ]);
  // /notation is a subtree: the per-prop and per-system pages
  // (/notation/props and the old per-prop addresses) all render the same persistent
  // chrome. Its own index only redirects to /history.
  const MARKETING_SUBTREES = [
    "/shop",
    "/notation",
    "/learn/concepts",
    "/timing-and-direction",
    "/guide",
    "/codex",
  ];
  // Carve-outs inside those subtrees. The QfT app is an instrument, not a page
  // about one: it wants the whole viewport, owns its own bottom chrome, and
  // carries its own way back out to /notation/props#poi. The persistent site header on
  // top of that reads as a page wrapped around an app. Shape Engine used to
  // sit here as /notation/shape-matrix; it now owns /shape-engine, outside
  // every marketing subtree, so it needs no carve-out.
  const MARKETING_EXCLUDE = new Set(["/notation/qft"]);
  // The guide's sheet surfaces stay chrome-free: the print, book, handbook and
  // cover-lab pages (+page@(public)) render bare 8.5x11 sheets for printing,
  // and so do the Codex sub-pages: its print sheets (/codex/print) and two
  // noindex dev tools (poster, parity). /codex itself sits under the site
  // header, so it keeps the chrome.
  const MARKETING_EXCLUDE_PATTERN =
    /^\/(?:codex\/|guide\/level-[12]\/(?:print|book|handbook|cover-lab)\/?$)/;
  const isMarketing = $derived.by(() => {
    const p = routePathFor(page.url.pathname);
    if (MARKETING_EXCLUDE.has(p)) return false;
    if (MARKETING_EXCLUDE_PATTERN.test(p)) return false;
    if (MARKETING_EXACT.has(p)) return true;
    return MARKETING_SUBTREES.some(
      (root) => p === root || p.startsWith(root + "/")
    );
  });

  // Public pages are written in English until their site copy is translated.
  // Following an Arabic locale there turned English sentences right-to-left:
  // the home tiles mirrored into their artwork and every full stop and
  // question mark moved to the front of its line.
  const isPublicPage = $derived(
    isMarketing || (page.route.id?.startsWith("/(public)/") ?? false)
  );
  // A localized page (/de/guide/...) is written in its URL's language.
  const localizedLocale = $derived(localizedPageLocale(page.url.pathname));
  $effect(() => {
    pinDocumentLanguage(
      isPublicPage ? (localizedLocale ?? siteCopyLocale()) : null
    );
  });

  $effect(() => {
    const geo = data?.geo;
    // Presence belongs to the authenticated application. Public pages and
    // focused /test harnesses deliberately use the firebase-free landing
    // bootstrap, so importing the tracker here would undo that boundary.
    if (!geo || typeof window === "undefined" || detectSiteMode() !== "app")
      return;

    let cancelled = false;
    void import("#lib/shared/presence/get-presence-tracker.js")
      .then(({ getPresenceTracker }) => {
        if (!cancelled) getPresenceTracker().setLocation(geo);
      })
      .catch((error) =>
        console.warn("[Layout] Presence location update failed:", error)
      );

    return () => {
      cancelled = true;
    };
  });

  /**
   * First-path-segment → module chunk preloader. Keep synchronized with
   * ModuleRenderer.moduleLoaders. Unlisted segments fall through to lazy load.
   */
  const URL_TO_MODULE: Record<string, () => Promise<unknown>> = {
    create: () =>
      import("#lib/features/create/shared/components/CreateModule.svelte"),
    generate: () =>
      import("#lib/features/create/shared/components/CreateModule.svelte"),
    browse: () =>
      import("#lib/features/browse/shared/components/BrowseModule.svelte"),
    compose: () => import("#lib/features/compose/ComposeModule.svelte"),
    animate: () => import("#lib/features/compose/ComposeModule.svelte"),
    museum: () => import("#lib/features/museum/MuseumModule.svelte"),
    learn: () => import("#lib/features/learn/LearnTab.svelte"),
    train: () => import("#lib/features/train/components/TrainModule.svelte"),
    arena: () => import("#lib/features/arena/ArenaModule.svelte"),
    settings: () => import("#lib/features/settings/SettingsModule.svelte"),
    tika: () => import("#lib/features/tika/TikaModule.svelte"),
    festivals: () => import("#lib/features/festivals/FestivalModule.svelte"),
    admin: () => import("#lib/features/admin/components/AdminDashboard.svelte"),
    stage: () => import("#lib/features/stage/StageModule.svelte"),
  };

  function startActiveModulePreload(
    pathname = typeof window === "undefined" ? "" : window.location.pathname
  ): void {
    if (typeof window === "undefined") return;
    // Dev mode: each ES module is a separate HTTP request. Preloading the
    // module chunk (150+ files for /create) contends with the DI container
    // fetch and slows both. Skip in dev - ModuleRenderer lazy loads anyway.
    // Prod mode: chunks are bundled; HTTP/2 multiplexes them at negligible
    // cost, so parallel preload is pure win.
    if (!import.meta.env.PROD) return;
    const segment = pathname.split("/")[1] ?? "";
    const loader = URL_TO_MODULE[segment];
    if (loader) {
      // Fire-and-forget. Cache warms up while DI/firebase/auth resolve in parallel.
      trackBootImport(`active-module:${segment}`, loader).catch(() => {
        // Preload failure is non-critical - ModuleRenderer retries on demand.
      });
    }
  }

  function trackBootImport<T>(
    label: string,
    load: () => Promise<T>
  ): Promise<T> {
    // Start before the import: timing only its later await misses preloaded work.
    const start = performance.now();
    const finish = (outcome: "ok" | "error") => {
      try {
        performance.measure(`boot:import:${label}:${outcome}`, {
          start,
          end: performance.now(),
        });
      } catch {
        /* timing must not prevent startup */
      }
    };
    return load().then(
      (value) => {
        finish("ok");
        return value;
      },
      (error) => {
        finish("error");
        throw error;
      }
    );
  }

  function startAppImports(pathname?: string) {
    // Prod-only: also kick off the active module chunk so ModuleRenderer's
    // later dynamic import resolves from cache. A navigation that has not
    // arrived yet passes its destination; otherwise it is the current page.
    startActiveModulePreload(pathname);
    const common = {
      bootProfiler: import("#lib/shared/analytics/boot-profiler.js"),
      di: trackBootImport(
        "composition-root",
        () => import("#lib/shared/composition-root/index.js")
      ),
      firebase: trackBootImport(
        "firebase",
        () => import("#lib/shared/auth/firebase.js")
      ),
      authState: trackBootImport(
        "auth-state",
        () => import("#lib/shared/auth/state/auth-state.svelte.js")
      ),
      i18n: import("#lib/shared/i18n/i18n.svelte.js"),
      modalUrlState:
        import("#lib/shared/application/state/ui/modal-url-state.svelte.js"),
      cacheBuster: import("#lib/shared/utils/cache-buster.js"),
      nativeInitializer:
        import("#lib/shared/platform/get-native-initializer.js"),
    };
    // Prod-only: preload MainApp too. In dev, AppShellLoader's own import() is
    // fast enough - adding it here pulls too many deps into initial parallel
    // fetch and slows DI.
    if (import.meta.env.PROD) {
      (common as Record<string, Promise<unknown>>).mainApp = trackBootImport(
        "main-application",
        () =>
          import("#lib/shared/application/components/MainApplication.svelte")
      );
    }
    return common;
  }

  // The SSR check is static, so the server build drops every import above.
  // `typeof window` alone is a runtime check that Rollup keeps, which bundled
  // the whole app shell into the Cloudflare Worker.
  let preloadedImports: ReturnType<typeof startAppImports> | null =
    !import.meta.env.SSR &&
    typeof window !== "undefined" &&
    detectSiteMode() === "app"
      ? startAppImports()
      : null;

  // Site mode detection - determines whether we load the heavy app stack
  let siteMode = $state<SiteMode>("loading");

  // App-mode state
  let containerReady = $state(false);
  let containerError = $state<string | null>(null);

  // Only the app shell ([...appPath]) reports `ready` to the boot screen.
  // Any other app-mode page (/start, /admin, the internal tools, an error
  // page) lets it go here once its page is drawn: after the container is up,
  // or at once when startup failed and the error is what is drawn. These
  // pages used to wait out a 15 s timer that no longer exists. On landing and
  // retro routes the screen is already hidden and this does nothing.
  let bootScreenReleased = false;
  $effect(() => {
    if (bootScreenReleased) return;
    const shell = page.route.id === "/[...appPath]" && !page.error;
    if (!containerError && (shell || !(containerReady || page.error))) return;
    bootScreenReleased = true;
    requestAnimationFrame(() => finishBootScreen());
  });

  // Dynamically loaded app-only components (null until loaded)
  let WarningBannerComp = $state<Component | null>(null);
  let EmailVerificationBannerComp = $state<Component | null>(null);
  let FullscreenPromptComp = $state<Component | null>(null);
  let ReportUserModalComp = $state<Component | null>(null);
  let ModalUrlRestorerComp = $state<Component | null>(null);

  // Track cleanup functions for app-mode resources
  let appCleanup: (() => void) | null = null;

  // Update viewport height on window resize and visualViewport changes
  function updateViewportHeight() {
    if (typeof window !== "undefined") {
      const viewport = window.visualViewport;
      const height = viewport?.height ?? window.innerHeight;
      const offsetTop = viewport?.offsetTop ?? 0;
      const offsetBottom = Math.max(0, window.innerHeight - height - offsetTop);
      const rootStyle = document.documentElement.style;

      rootStyle.setProperty("--viewport-height", `${height}px`);
      rootStyle.setProperty("--viewport-offset-top", `${offsetTop}px`);
      rootStyle.setProperty("--viewport-offset-bottom", `${offsetBottom}px`);
    }
  }

  /**
   * Tell Austen a visitor without an account arrived (visit-report.ts). Idle
   * time so it never competes with the first paint; once per page load.
   */
  function scheduleVisitReport(): void {
    const run = () =>
      void import("#lib/shared/analytics/services/visit-report.js")
        .then(({ reportVisit }) => reportVisit())
        .catch(() => {});
    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(run, { timeout: 3000 });
    } else {
      setTimeout(run, 0);
    }
  }

  /**
   * Landing mode init: minimal work, no Firebase, no DI, no auth.
   * Just CSS + viewport height + i18n.
   */
  async function initLandingMode() {
    updateViewportHeight();

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateViewportHeight);
    }
    window.addEventListener("resize", updateViewportHeight);

    // Start after the browser has painted the usable page. Deferring this for
    // several seconds used to drop the exact early clicks that explain a first
    // visit, and skipping it on constrained links made those visitors entirely
    // invisible. PostHog still loads asynchronously and never blocks the UI.
    // Development harnesses measure and inspect product components. Their
    // traffic is not useful analytics, and downloading PostHog beside a large
    // 3D scene distorts the very startup behavior those pages exist to review.
    const isDevelopmentHarness =
      import.meta.env.DEV && window.location.pathname.startsWith("/test/");
    const analyticsFrame = isDevelopmentHarness
      ? null
      : requestAnimationFrame(() => {
          void import("#lib/shared/analytics/services/posthog.js")
            .then(({ initPostHog }) => initPostHog())
            .then(() =>
              import("#lib/shared/analytics/web-vitals.js").then(
                ({ initWebVitals }) => initWebVitals()
              )
            )
            .catch((error) => console.warn("Landing analytics failed:", error));
        });

    if (!isDevelopmentHarness) scheduleVisitReport();

    // i18n is lightweight - safe for landing
    const { initI18n } = await import("#lib/shared/i18n/i18n.svelte.js");
    await initI18n();

    // Landing doesn't need DI container or auth - mark ready immediately
    containerReady = true;

    // A guest's sequences carried out of an in-app browser wait for the app.
    if (window.location.search.includes(`${CARRY_PARAM}=`)) {
      void import("#lib/features/carry/carry-boot.js")
        .then(({ holdCarryOnLanding }) => holdCarryOnLanding())
        .catch((err: unknown) => console.warn("[Layout] Carry skipped:", err));
    }

    return () => {
      if (analyticsFrame !== null) cancelAnimationFrame(analyticsFrame);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener(
          "resize",
          updateViewportHeight
        );
      }
      window.removeEventListener("resize", updateViewportHeight);
    };
  }

  /**
   * Until the settings service starts, getSettings() hands out the settings
   * saved in this browser, frozen at first read. MainApplication starts it for
   * the app shell, but standalone app routes (/coven, /endless-spinner, /test
   * pages) never mount MainApplication, so without this their pictographs keep
   * the prop they loaded with and ignore later changes, including one synced
   * from another tab. Landing mode skips it on purpose: the service brings
   * Firebase Auth and Firestore, which public pages never download. A landing
   * route that needs live settings starts the service itself, as the sequence
   * viewer does.
   */
  function startSettingsService(): void {
    void import("#lib/shared/application/state/services.svelte.js")
      .then(({ initializeAppServices }) => initializeAppServices())
      .catch((error: unknown) =>
        console.warn("[Layout] Settings service failed to start:", error)
      );
  }

  /**
   * App mode init: full bootstrap - DI container, Firebase, auth, analytics.
   * Same logic as the original layout, but loaded dynamically.
   */
  async function initAppMode() {
    // Landing→app upgrade: the beforeNavigate hook below has usually started
    // the imports already. Anything that reached app mode another way starts
    // them now.
    if (!preloadedImports) preloadedImports = startAppImports();
    const imports = preloadedImports;

    // A QR scan can resume Android before the app's dependency container has
    // loaded. Start the native listener now so that intent is retained while
    // the rest of the app catches up behind the launch screen.
    void imports.nativeInitializer
      .then(({ getNativeInitializer }) => getNativeInitializer().initialize())
      .catch((err: unknown) =>
        console.warn("[Layout] Native init skipped:", err)
      );

    // Set inside runDeferred() once library-sync-retry loads; unsubscribed
    // in this function's cleanup below.
    let unsubscribeLibrarySyncRetry: (() => void) | undefined;

    const { bootProfiler } = await imports.bootProfiler;
    bootProfiler.mark("total-init");

    // Boot milestone: SvelteKit has hydrated and onMount is running
    if (typeof (window as any).__tkaBootMilestone === "function") {
      (window as any).__tkaBootMilestone("hydrated");
    } else {
      const loadingScreen = document.getElementById("app-loading");
      if (loadingScreen) {
        loadingScreen.classList.add("loaded");
        loadingScreen.addEventListener("transitionend", () =>
          loadingScreen.remove()
        );
      }
    }

    // Load composition root - triggers all service registrations
    bootProfiler.mark("di-container");
    // Load the selected language alongside the container. Child components
    // must not capture English labels while the saved locale is still loading.
    await Promise.all([
      imports.di,
      imports.i18n.then(async ({ initI18n }) => {
        bootProfiler.mark("i18n");
        await initI18n();
        bootProfiler.end("i18n");
      }),
    ]);
    bootProfiler.end("di-container");

    // Mark container ready so children can render immediately
    containerReady = true;
    startSettingsService();

    // A guest's sequences leaving an in-app browser ride in the address: the
    // sender writes them there, a normal browser takes them in. Loaded on its
    // own so the encoder stays out of start-up code.
    let stopCarry: (() => void) | undefined;
    void import("#lib/features/carry/carry-boot.js")
      .then(({ bootCarry }) => {
        stopCarry = bootCarry();
      })
      .catch((err: unknown) => console.warn("[Layout] Carry skipped:", err));

    // Preload TKA letter glyph images (canvas word headers fall back to plain
    // text until these are ready). Decoding ~70 SVGs into canvas-ready images is
    // main-thread work, so we defer it to idle instead of racing it against the
    // first paint and the active module's load. On a slow connection that
    // contention is exactly what makes the page feel janky on arrival.
    const preloadGlyphs = () => {
      import("#lib/shared/render/services/text-renderer.js")
        .then(({ textRenderer }) => textRenderer.preloadGlyphImages())
        .catch(() => {});
    };
    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(preloadGlyphs);
    } else {
      setTimeout(preloadGlyphs, 0);
    }

    // Desktop only: route 3D asset URLs onto the offline bundle before any
    // scene can mount. A local manifest read; no-op on web/mobile.
    const { installDesktopAssetRuntime } =
      await import("#lib/shared/desktop/desktop-asset-runtime.js");
    await installDesktopAssetRuntime().catch((err: unknown) =>
      console.warn("[Layout] Desktop asset bundle unavailable:", err)
    );

    // Initialize desktop Tauri features (window state, updater).
    // No-op on web/mobile - the isDesktop check inside returns immediately.
    const { getDesktopInitializer } =
      await import("#lib/shared/desktop/get-desktop-initializer.js");
    const desktopInitializer = getDesktopInitializer();
    desktopInitializer
      .initialize()
      .catch((err: unknown) =>
        console.warn("[Layout] Desktop init skipped:", err)
      );

    // Prefetch browse data so it's ready before the user navigates there.
    // Uses requestIdleCallback to avoid competing with the active module's load.
    //
    // On a constrained connection (data-saver, slow/congested mobile) we back off
    // the speculative network work entirely: it's a multi-MB download for tabs the
    // user may never open, and on 4G it steals bandwidth from whatever they're
    // actually doing — which is what makes animations stutter on arrival. Both the
    // gallery and the Creators tab still load on demand when actually opened.
    const constrainedConnection = isConstrainedConnection();
    // A fast connection does not make the entire public gallery useful to
    // someone opening Construct. Keep local cache/mutation wiring, but let
    // Browse own its network load when it is actually the requested workspace.
    const prefetchBrowseNetwork =
      !constrainedConnection &&
      window.location.pathname.split("/")[1] === "browse";
    bootProfiler.milestone("browse:prefetch-policy", {
      network: prefetchBrowseNetwork,
      constrainedConnection,
    });
    const prefetchBrowseData = async () => {
      // Gallery: always warm from the IndexedDB cache (local, instant). On a
      // constrained connection or another workspace, skip the fresh Firestore
      // sync. Browse itself loads its network data on demand when opened.
      //
      // The desktop build seeds that cache from its bundled public index on
      // first launch; wait for it so the warm finds data instead of an empty
      // table. Resolved immediately on the web.
      await desktopInitializer.dataSeeded.catch(() => undefined);
      try {
        const { getGalleryPrefetcher } =
          await import("#lib/features/browse/shared/get-gallery-prefetcher.js");
        const prefetcher = getGalleryPrefetcher();
        if (prefetcher && typeof prefetcher.prefetch === "function") {
          prefetcher
            .prefetch({ skipNetworkSync: !prefetchBrowseNetwork })
            .catch((err: unknown) =>
              console.warn("[Layout] Gallery prefetch failed:", err)
            );
        }
      } catch (err) {
        console.warn("[Layout] Gallery prefetcher not available:", err);
      }

      // Creators: purely speculative warming for the Creators tab. Skip it
      // on other workspaces or constrained connections; the tab loads on demand.
      if (prefetchBrowseNetwork) {
        import("#lib/features/creators/state/creators-data-state.svelte.js")
          .then(({ creatorsDataState }) => {
            if (!creatorsDataState.isInitialized) {
              Promise.all([
                creatorsDataState.loadCreators(),
                creatorsDataState.loadFeaturedCreators(),
              ]).catch((err: unknown) =>
                console.warn("[Layout] Creators prefetch failed:", err)
              );
            }
          })
          .catch((err: unknown) =>
            console.warn("[Layout] Creators module import failed:", err)
          );
      }
    };

    if (typeof requestIdleCallback !== "undefined") {
      // timeout bounds the boot-window starvation: during startup the main
      // thread is saturated, so a no-timeout idle callback can be deferred
      // 8-27s. 2s caps how late the gallery warm starts.
      requestIdleCallback(prefetchBrowseData, { timeout: 2000 });
    } else {
      setTimeout(prefetchBrowseData, 0);
    }

    // Analytics: PostHog
    bootProfiler.mark("posthog");
    void (async () => {
      try {
        const { initPostHog } =
          await import("#lib/shared/analytics/services/posthog.js");
        await initPostHog();
        const { initializePostHogLifecycleReporter } =
          await import("#lib/shared/analytics/services/posthog-lifecycle-reporter.js");
        initializePostHogLifecycleReporter();
      } catch (error) {
        console.warn(
          "[Layout] Optional analytics initialization failed:",
          error
        );
      } finally {
        bootProfiler.end("posthog");
      }
    })();

    // Modal URL state
    const { initModalUrlState, cleanupModalUrlState } =
      await imports.modalUrlState;
    initModalUrlState();

    // Viewport height
    updateViewportHeight();
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateViewportHeight);
      window.visualViewport.addEventListener("scroll", updateViewportHeight);
    }
    window.addEventListener("resize", updateViewportHeight);

    // Cache clear shortcut
    const { registerCacheClearShortcut } = await imports.cacheBuster;
    registerCacheClearShortcut();

    // Firestore + Auth
    bootProfiler.mark("firestore-init");
    try {
      const { getFirestoreInstance } = await imports.firebase;
      await getFirestoreInstance();
      (window as any).__tkaBootMilestone?.("cloud");
    } catch (error) {
      console.error("[App Init] Firestore initialization failed:", error);
    }
    bootProfiler.end("firestore-init");

    // Arrow placement is presentation data. Load it for every visitor so guest
    // and signed-in pictographs use the same canonical authored values.
    import("#lib/shared/pictograph/arrow/positioning/placement/services/initialize-arrow-placement-data.js")
      .then(({ initializeArrowPlacementData }) =>
        initializeArrowPlacementData()
      )
      .catch((error) =>
        console.warn("Arrow placement data initialization failed:", error)
      );

    scheduleVisitReport();

    bootProfiler.mark("auth-init");
    const { authState, awaitAuthSettled } = await imports.authState;
    await authState.initialize();
    bootProfiler.end("auth-init");
    // An admin's browser never reports its own visits, even signed out later.
    void awaitAuthSettled()
      .then(() => import("#lib/shared/analytics/services/visit-report.js"))
      .then(({ rememberAdminBrowser }) =>
        rememberAdminBrowser(authState.isAdmin)
      )
      .catch(() => {});
    (window as any).__tkaBootMilestone?.("session");

    bootProfiler.end("total-init");
    // Don't print summary yet - wait for the active feature module to signalReady.
    // 3s timeout is the safety net if no module signals.
    bootProfiler.scheduleSummary(3000);

    const runDeferred = () => {
      // Web Vitals - analytics, never user-visible
      bootProfiler.mark("web-vitals");
      import("#lib/shared/analytics/web-vitals.js")
        .then(({ initWebVitals }) => initWebVitals())
        .catch((error) => console.warn("Web Vitals failed:", error))
        .finally(() => bootProfiler.end("web-vitals"));

      // Cloud thumbnail manifest - only needed when user visits browse
      bootProfiler.mark("thumbnail-manifest");
      import("#lib/shared/browse/services/cloud-thumbnail-cache.js")
        .then(({ loadManifest }) => loadManifest())
        .catch((error) =>
          console.warn("Cloud thumbnail manifest failed:", error)
        )
        .finally(() => bootProfiler.end("thumbnail-manifest"));

      // Library sync retry - one pass now, one more on every reconnect, for
      // sequences a guest/user saved whose background Firestore sync never
      // landed (offline, transient error). See docs/superpowers/specs/
      // active/2026-07-18-onboarding-silent-work-loss.md.
      bootProfiler.mark("library-sync-retry");
      import("#lib/features/library/services/library-sync-retry.js")
        .then(({ initLibrarySyncRetry }) => {
          unsubscribeLibrarySyncRetry = initLibrarySyncRetry();
        })
        .catch((error) =>
          console.warn("Library sync retry init failed:", error)
        )
        .finally(() => bootProfiler.end("library-sync-retry"));

      // Secondary UI components (banners, prompts) - slot in when ready
      bootProfiler.mark("ui-components");
      Promise.all([
        import("#lib/features/moderation/components/WarningBanner.svelte"),
        import("#lib/shared/auth/components/EmailVerificationBanner.svelte"),
        import("#lib/shared/components/FullscreenPrompt.svelte"),
        import("#lib/features/moderation/components/ReportUserModal.svelte"),
        import("#lib/shared/application/components/ModalUrlRestorer.svelte"),
      ])
        .then(([warning, email, full, report, modal]) => {
          WarningBannerComp = warning.default;
          EmailVerificationBannerComp = email.default;
          FullscreenPromptComp = full.default;
          ReportUserModalComp = report.default;
          ModalUrlRestorerComp = modal.default;
        })
        .catch((error) => console.warn("UI components failed:", error))
        .finally(() => bootProfiler.end("ui-components"));
    };

    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(runDeferred);
    } else {
      setTimeout(runDeferred, 0);
    }

    // Return cleanup
    return () => {
      authState.cleanup();
      cleanupModalUrlState();
      unsubscribeLibrarySyncRetry?.();
      stopCarry?.();

      if (window.visualViewport) {
        window.visualViewport.removeEventListener(
          "resize",
          updateViewportHeight
        );
        window.visualViewport.removeEventListener(
          "scroll",
          updateViewportHeight
        );
      }
      window.removeEventListener("resize", updateViewportHeight);
    };
  }

  onMount(() => {
    // First thing, before any other mount work: hydration is done. Everything
    // after this point is the app's own scheduling, not the network's.
    markLanding("hydrated");
    installLandingMarkReader();

    // Back-gesture guard: in standalone PWA mode, one accidental back swipe
    // exits the app. Push a dummy history entry and re-push on popstate so
    // the first swipe is absorbed. Rapid double-back still exits.
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as any).standalone === true;

    let backGuardCleanup: (() => void) | undefined;
    if (isStandalone) {
      history.pushState({ __backGuard: true }, "");

      const onPopState = (e: PopStateEvent) => {
        if (e.state?.__backGuard) return;
        history.pushState({ __backGuard: true }, "");
      };

      window.addEventListener("popstate", onPopState);
      backGuardCleanup = () =>
        window.removeEventListener("popstate", onPopState);
    }

    siteMode = detectSiteMode();

    // Retro routes get a lightweight bootstrap: Firebase + auth + DI container,
    // but skip prefetch, analytics, moderation banners, modal state, web vitals.
    const isRetroRoute = ["/1989", "/1995", "/1998", "/2003"].some((r) =>
      window.location.pathname.startsWith(r)
    );
    if (isRetroRoute) {
      const loadingScreen = document.getElementById("app-loading");
      if (loadingScreen) loadingScreen.remove();

      import("#lib/features/retro/shared/services/retro-init.js")
        .then(({ initRetroMode }) => initRetroMode())
        .then(() => {
          containerReady = true;
          startSettingsService();
        })
        .catch((error) => {
          console.error("[Layout] Retro init failed:", error);
          containerError = String(error);
        });
      return;
    }

    const isLanding = siteMode === "landing";

    const initPromise = isLanding ? initLandingMode() : initAppMode();

    initPromise
      .then((cleanup) => {
        appCleanup = cleanup;
      })
      .catch((error) => {
        console.error("[Layout] Initialization failed:", error);
        containerError = String(error);
      });

    return () => {
      backGuardCleanup?.();
      appCleanup?.();
    };
  });

  // Upgrade from landing mode → app mode when navigating to an app route.
  // This happens when a user scans a QR code (/q/[code] = landing mode),
  // then dismisses the viewer and lands on an app route like /browse/gallery.
  // Without this, auth/DI/Firestore are never initialized and the app
  // shows "Warming up..." forever.
  let appModeUpgradeStarted = false;

  // Start the app's code the moment a landing page heads into the app (Remix
  // on a sequence page, "Open the app"), not once the new route has loaded
  // and mounted. initAppMode then picks up these downloads instead of
  // starting them a second or more later.
  beforeNavigate((navigation) => {
    if (siteMode !== "landing" || preloadedImports) return;
    if (navigation.willUnload || isShallowGoto(navigation)) return;
    const to = navigation.to?.url;
    if (!to || to.origin !== window.location.origin) return;
    if (detectSiteMode(to) !== "app") return;
    preloadedImports = startAppImports(to.pathname);
  });

  afterNavigate((navigation) => {
    if (isShallowGoto(navigation)) return;
    if (siteMode !== "landing" || appModeUpgradeStarted) return;
    const newMode = detectSiteMode();
    if (newMode === "app") {
      appModeUpgradeStarted = true;
      siteMode = "app";
      initAppMode()
        .then((cleanup) => {
          appCleanup = cleanup;
        })
        .catch((error) => {
          console.error("[Layout] App mode upgrade failed:", error);
          containerError = String(error);
        });
    }
  });
</script>

<svelte:head>
  <!-- Default title only if page doesn't set one -->
  <meta charset="utf-8" />
</svelte:head>

<!-- Bare U copies the current view: camera pose and frame in a 3D room, URL
     and the element under the cursor everywhere else. Mounted at the root
     because "when I see something in the app" means any route, not one dev
     page. It is a debug tool, so dev builds only: `dev` is fixed at build
     time and production never mounts the listener. -->
{#if dev}
  <ViewCaptureListener />
{/if}

{#if containerError}
  <div class="error-screen">
    <h1>Critical Error</h1>
    <p>{containerError}</p>
    <button onclick={() => window.location.reload()}>Retry</button>
  </div>
{:else}
  <!-- App-only shell components (only after container initializes client-side;
       skipped during SSR and for landing mode). The #app-loading DOM in app.html
       covers the visible loading state until hydration completes. -->
  {#if containerReady && WarningBannerComp}
    <WarningBannerComp />
  {/if}

  {#if containerReady && EmailVerificationBannerComp}
    <EmailVerificationBannerComp />
  {/if}

  <!-- Render children always - required for SSR/prerender of public routes.
       App routes opt out of SSR via their own +layout.ts (ssr = false).
       Marketing routes wrap children in the persistent MarketingChrome (one
       cosmic background + SiteHeader shared across landing/about/roots/support). -->
  {#if isMarketing}
    <MarketingChrome>
      <div data-route-content>
        {@render children()}
      </div>
    </MarketingChrome>
  {:else}
    <div data-route-content>
      {@render children()}
    </div>
  {/if}

  {#if containerReady && FullscreenPromptComp}
    <FullscreenPromptComp />
  {/if}

  {#if containerReady && ReportUserModalComp}
    <ReportUserModalComp />
  {/if}

  {#if containerReady && ModalUrlRestorerComp}
    <ModalUrlRestorerComp />
  {/if}
{/if}

<style>
  .error-screen {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    padding: 2rem;
    text-align: center;
  }
</style>
