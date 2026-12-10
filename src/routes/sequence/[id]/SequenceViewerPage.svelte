<script lang="ts">
  import { withSavedProps } from "#lib/shared/foundation/services/prop-viewing.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    captureActivePropConfig,
    resolveRecordedPropConfig,
  } from "#lib/shared/foundation/services/recorded-prop-intent.js";
  import { getLibraryRepository } from "#lib/shared/library/get-library-repository.js";
  import { getSequenceRepository } from "#lib/shared/create/get-sequence-repository.js";
  import { loadByIdentifier } from "#lib/shared/sequence-viewer/services/sequence-data-provider.js";
  import { loadSequencesByIds } from "#lib/features/choreo-card/services/catalog-loader.js";
  import type { SequenceRouteMeta } from "./sequence-seo";
  import {
    arrivalProperties,
    resolveSequenceArrival,
    resolveSequenceCloseLanding,
    resolveSequenceCloseTarget,
    type SequenceDoor,
  } from "./sequence-close-target";
  import ComposerDoorLine, {
    COMPOSER_DOOR_LINE_HEIGHT,
  } from "./ComposerDoorLine.svelte";
  import { hasNavigatedBetweenPages } from "#lib/shared/navigation/services/client-navigation.js";
  import { isSidewaysViewport } from "#lib/shared/ui/sideways-viewport.js";
  import { isViewerSideways } from "#lib/shared/sequence-viewer/services/viewer-shell-model.js";
  import { isEscapeShortcutActivation } from "#lib/shared/keyboard/domain/escape-shortcut-target.js";
  import {
    trackSequenceRemixStarted,
    trackViewerClosed,
    type SequenceViewerSource,
  } from "#lib/shared/sequence-viewer/analytics/viewer-events.js";
  import { markComposerHandoffDoor } from "#lib/shared/create/analytics/composer-handoff-door.js";
  import { page } from "$app/state";
  import { beforeNavigate, goto } from "$app/navigation";
  import { browser } from "$app/env";
  import { finishBootScreen } from "#lib/shared/application/services/boot-screen.js";
  import { mutateCurrentUrl } from "#lib/shared/navigation/services/url-state.js";
  import { deepLinker } from "#lib/shared/navigation/services/deep-linker.js";
  import { onMount, onDestroy } from "svelte";
  import {
    configureShortCodeManager,
    getShortCodeManager,
  } from "#lib/shared/qr/get-short-code-manager.js";
  import {
    MAX_SHORT_CODE_LENGTH,
    type ShortCodeSequenceLoader,
  } from "#lib/shared/qr/services/short-code-manager.js";
  import { isInlineEncoded } from "#lib/shared/navigation/services/inline-qr-envelope.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { hydrateSequence } from "#lib/shared/navigation/services/sequence-hydrator.js";
  import { createRouteLoadFence } from "#lib/shared/navigation/services/route-load-fence.js";
  import { loopDetector } from "#lib/features/create/generate/circular/services/loop-detector.js";
  import { registerLoopDetector } from "#lib/shared/create/get-loop-detector.js";
  import { registerLoopDisplayResolver } from "#lib/shared/loop-labeler/get-loop-display-resolver.js";
  import { resolveLoopDisplay } from "#lib/features/loop-labeler/services/loop-display-resolver.js";
  import {
    parsePropsFromURL,
    parseSequenceRouteId,
    decodeSequenceWithCompression,
  } from "#lib/shared/navigation/services/sequence-encoder.js";
  import { decodeViewMode } from "#lib/shared/browse/domain/browse-view-mode.js";
  import { getPublicSequenceHashMatcher } from "#lib/shared/sequence-viewer/get-public-sequence-hash-matcher.js";
  import { initializeAppServices } from "#lib/shared/application/state/services.svelte.js";
  import { getImageCompositionManager } from "#lib/shared/share/state/image-composition-state.svelte.js";
  import {
    consumeSequenceRouteHandoff,
    type SequenceRouteHandoff,
  } from "#lib/shared/coordinators/sequence-handoff.svelte.js";
  import SequenceViewerOrchestrator from "#lib/shared/sequence-viewer/components/SequenceViewerOrchestrator.svelte";
  import type { OrchestratorContext } from "#lib/shared/sequence-viewer/domain/viewer-orchestrator-context.js";
  import SequenceViewerShell from "#lib/shared/sequence-viewer/components/SequenceViewerShell.svelte";
  import { authDrawerState } from "#lib/shared/auth/state/auth-drawer-state.svelte.js";
  import { inboxState } from "#lib/shared/inbox/state/inbox-state.svelte.js";
  import { collectionPickerState } from "#lib/features/library/state/collection-picker-state.svelte.js";
  import {
    initialSplitConfigForUrl,
    initialViewerModeForUrl,
  } from "#lib/shared/sequence-viewer/services/viewer-modes.js";

  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import SequencePageLoading from "./SequencePageLoading.svelte";
  import SequenceFirstFrame from "./SequenceFirstFrame.svelte";
  import {
    lookupGiveUpDelay,
    recordSequenceShown,
  } from "./sequence-arrival.js";
  import { useSequencePageLoading } from "./sequence-page-loading.svelte.js";
  import { markScan } from "#lib/shared/analytics/scan-perf.js";
  import { settingsService } from "#lib/shared/settings/state/settings-state.svelte.js";
  import { registerLibraryRepository } from "#lib/shared/composition-root/register-library-repository.js";
  import {
    beginScanVisit,
    captureScanAction,
    captureScanEvent,
    captureScanExport,
    endScanViewerSession,
    refreshScanSessionAttribution,
    updateScanAttribution,
  } from "#lib/shared/analytics/scan-analytics.js";
  import { initPostHog } from "#lib/shared/analytics/services/posthog.js";
  import {
    authState,
    initializeAuthListener,
  } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { getInAppBrowserDetector } from "#lib/shared/auth/get-in-app-browser-detector.js";
  import { buildScanAppHandoffHref } from "#lib/shared/qr/services/scan-app-handoff.js";
  import { readScanSequenceCode } from "#lib/shared/qr/services/scan-sequence-handoff.js";
  import { setScanCardCloudProbe } from "#lib/shared/sequence-viewer/scan-card-cloud-context.js";
  import {
    initialScanPlaybackBpm,
    saveScanPlaybackBpm,
  } from "#lib/shared/sequence-viewer/services/scan-playback-tempo.js";

  // This standalone route never mounts MainApplication's composition root, so
  // nothing registered the library repository
  // or the visual save coordinator. SequenceViewerShell's Save then threw
  // "Visual sequence saving has not been registered" on the first tap, and the
  // shell's saved/owner sync threw on getLibraryRepository() for signed-in
  // viewers. Register during component init, before the descendant viewer
  // mounts, so the first saved-state sync cannot race route bootstrap.
  // Re-registering is idempotent - app mode supplies the same factories.
  if (browser) registerLibraryRepository();

  interface Props {
    data: {
      meta: SequenceRouteMeta;
      /** The short code's sequence, resolved and hydrated by the server load. */
      preparedSequence?: SequenceData | null;
      /** Show the record's word and stored picture while the sequence loads. */
      firstFrame?: boolean;
      /** The server found no record for this short code. */
      sequenceMissing?: boolean;
    };
  }

  const { data }: Props = $props();

  // Route params
  const sequenceId = $derived(page.params.id);
  const scanOriginCode = readScanSequenceCode(
    page.params.id,
    page.url.searchParams
  );
  const isDemo = page.url.searchParams.get("demo") === "1";
  const fromShapeEngine = page.url.searchParams.get("from") === "shape-engine";
  const playFromShapeEngine =
    fromShapeEngine && page.url.searchParams.get("play") === "1";
  const shareFromShapeEngine =
    fromShapeEngine && page.url.searchParams.get("share") === "1";
  const saveFromShapeEngine =
    fromShapeEngine && page.url.searchParams.get("save") === "1";
  // `/embed/sequence/[id]` mounts this same page body inside a third-party
  // iframe (see docs/architecture/sharing-export-experience.md's embed
  // player). It has exactly the same "nowhere to go" chrome problem the demo
  // phone widget solved: no Close, no account entry, no Share (an iframe
  // origin is not a link worth sharing), nothing that navigates away. Reuse
  // the shell's existing `embedded` trim instead of forking a second one.
  const isEmbedRoute = $derived(
    page.route.id?.startsWith("/embed/sequence") ?? false
  );
  const isEmbedded = $derived(isDemo || isEmbedRoute);
  const scanAnalyticsCode = isDemo ? null : scanOriginCode;
  const analyticsSource: SequenceViewerSource = scanOriginCode
    ? "qr"
    : fromShapeEngine
      ? "shape_engine"
      : "external_link";

  // Whether this page was reached by moving between pages inside the app.
  // Read once, now: the root layout records a client navigation before the
  // page it leads to mounts. A shared link, a scan or a reload reads false.
  const reachedInApp = browser && hasNavigatedBetweenPages();

  // Scan-origin cards keep the cloud pictograph path after /q hands off. This
  // context must exist before the descendant orchestrator mounts.
  if (scanOriginCode) setScanCardCloudProbe(true);

  // URL params for state restoration
  const urlViewMode = $derived(
    page.url.searchParams.get("view") as "animation" | "image" | "split" | null
  );
  const urlBpm = $derived(
    parseInt(page.url.searchParams.get("bpm") || "") || null
  );
  const urlTime = $derived(
    parseInt(page.url.searchParams.get("t") || "") || null
  );

  // URL metadata params (from share URLs)
  const urlWord = $derived(page.url.searchParams.get("word"));
  const urlCreator = $derived(page.url.searchParams.get("creator"));
  const urlNotes = $derived(page.url.searchParams.get("notes"));
  const urlDarkMode = $derived(page.url.searchParams.get("dark"));
  const urlDifficulty = $derived(page.url.searchParams.get("difficulty"));
  const urlBirthday = $derived(page.url.searchParams.get("birthday"));

  // URL render mode param (2D/3D)
  const urlRenderMode = $derived(
    page.url.searchParams.get("render") as "2d" | "3d" | null
  );

  // URL prop params (from QR codes with prop info)
  const urlLeftProp = $derived(page.url.searchParams.get("bp"));
  const urlRightProp = $derived(page.url.searchParams.get("rp"));

  // URL view mode param (from QR codes with browse view mode).
  // NOT the viewer mode. `vm` here is the printed-card BROWSE view mode
  // (`short-code-manager.ts` writes `vm=hsb`), decoded below into hand-path and
  // per-prop visibility. The viewer's own URL-state session carries
  // `ViewerMode` on `pane` and never reads, writes, or removes `vm` (see
  // SequenceViewerOrchestrator). Do not "unify" them — this plumbing is not
  // redundant.
  const urlViewModeParam = $derived(page.url.searchParams.get("vm"));
  const decodedBrowseViewMode = $derived(
    urlViewModeParam ? decodeViewMode(urlViewModeParam) : null
  );
  const urlHandPathMode = $derived(decodedBrowseViewMode?.subject === "hands");
  const urlInitialLeftVisible = $derived(
    decodedBrowseViewMode?.granularity === "solo"
      ? decodedBrowseViewMode.hand === "left"
      : true
  );
  const urlInitialRightVisible = $derived(
    decodedBrowseViewMode?.granularity === "solo"
      ? decodedBrowseViewMode.hand === "right"
      : true
  );

  // Guest preview mode - forces unauthenticated view for debugging shared link UX
  const forceGuest = $derived(page.url.searchParams.get("guest") === "1");

  // Sequence loading state
  let sequence = $state<SequenceData | null>(null);
  /** The route id, when it resolved as a short code. Share reuses it. */
  let resolvedShortCode = $state<string | null>(null);
  // Send to a friend flips inboxState.isOpen, but the drawer it expects lives
  // in MainApplication, which this route never mounts. Mount it here on first
  // open (and keep it) so a signed-in viewer's send actually shows a picker,
  // without paying the conversation subscription on every viewer visit.
  let inboxHostMounted = $state(false);
  $effect(() => {
    if (inboxState.isOpen || inboxState.hostRequested) inboxHostMounted = true;
  });
  // The viewer's "Add to collection" opens the app-level collections picker,
  // which MainApplication hosts and this route never mounts. Same on-first-open
  // mount as the inbox above.
  let collectionPickerHostMounted = $state(false);
  $effect(() => {
    if (collectionPickerState.isOpen) collectionPickerHostMounted = true;
  });
  let isLoading = $state(true);
  let loadError = $state<string | null>(null);
  // The route drew the record's word and picture; this page keeps them on
  // screen, in the same markup, until the sequence itself is ready.
  const showFirstFrame =
    data.firstFrame === true &&
    Boolean(data.meta.word || data.meta.thumbnailUrl);
  // How the sequence arrived, for the "sequence_shown" timing.
  let arrivedBy = $state<"server" | "handoff" | "link" | "lookup">("lookup");
  $effect(() => {
    if (!browser || isLoading || loadError || !sequence) return;
    if (!page.url.pathname.startsWith("/sequence/")) return; // not the embed
    recordSequenceShown({ arrivedBy, firstFrame: showFirstFrame });
  });
  // The route's bar (or this page's own, in the embed), carried on until the
  // sequence resolves. A failed load is given up so its timing isn't kept.
  const loading = useSequencePageLoading();
  const loadingSession = browser ? loading.open() : null;
  $effect(() => {
    if (!loadingSession || isLoading) return;
    if (loadError || !sequence) loadingSession.abandon();
    else loadingSession.complete();
  });
  // This page never mounts the app shell that ends app.html's boot screen, so
  // its 15 s safety net did. A 2D view ends it once the viewer is up; a 3D
  // view once the scene reveals.
  $effect(() => {
    if (!browser || isLoading) return;
    const revealed = () =>
      document.querySelector('[data-scene-revealed="true"]') !== null;
    if (urlRenderMode !== "3d" || loadError || revealed())
      return finishBootScreen();
    const observer = new MutationObserver(() => {
      if (!revealed()) return;
      observer.disconnect();
      finishBootScreen();
    });
    observer.observe(document.body, {
      subtree: true,
      attributeFilter: ["data-scene-revealed"],
    });
    return () => observer.disconnect();
  });
  let handoffData = $state<SequenceRouteHandoff | null>(null);

  // Mobile detection
  let isMobile = $state(false);

  /**
   * A cold arrival: someone who came from outside the app (a scan, or a link
   * opened as the first page of the visit) with no return path. They get the
   * line that names the Composer, "Edit this" on the header button, and a
   * Back that opens the Composer. Everyone else sees today's page.
   */
  const arrival = $derived(
    isEmbedded
      ? null
      : resolveSequenceArrival({
          returnPath: handoffData?.returnPath,
          scanOrigin: !!scanOriginCode,
          reachedInApp,
        })
  );
  // A phone held sideways has no row to spare under the header; the renamed
  // header button is its door.
  const showComposerLine = $derived(
    !!arrival &&
      !isViewerSideways({
        sidewaysViewport: isSidewaysViewport(),
        phoneHost: isMobile,
      })
  );
  // The loading frame holds the line's room before the handoff is read, so
  // the stage does not move when the viewer arrives. No room sideways, where
  // the line is not shown.
  const holdComposerLineRoom = $derived(
    !isEmbedded &&
      (!!scanOriginCode || !reachedInApp) &&
      !isViewerSideways({
        sidewaysViewport: isSidewaysViewport(),
        phoneHost: isMobile,
      })
  );
  let viewerOpenedAt = 0;

  let scanInitialBpm = $state(60);
  let scanResolutionReported = false;

  const scanOpenAppHref = $derived(
    scanOriginCode
      ? buildScanAppHandoffHref(scanOriginCode, page.url.searchParams, {
          android:
            browser && getInAppBrowserDetector().getPlatform() === "android",
          origin: page.url.origin,
        })
      : "/browse/gallery"
  );

  // Track if orchestrator needs to restore time from URL after init
  let pendingTimeRestore = $state<number | null>(null);

  // Cleanup
  let resizeCleanup: (() => void) | null = null;

  /**
   * Latest-run-wins guard for the async bootstrap below. `+page.svelte` keys
   * this component on the route id so a same-route navigation remounts it, but
   * a remount cannot recall a lookup the outgoing instance already started.
   * Every `await` in the bootstrap is followed by a staleness check so a reply
   * that arrives for the previous URL is dropped instead of assigned.
   */
  const routeLoad = createRouteLoadFence();

  onMount(async () => {
    viewerOpenedAt = performance.now();
    markScan("viewer-page-mounted");
    loadingSession?.reach("viewer");
    // The root layout only imports composition-root in app mode, so this
    // standalone route never got the short-code registration and
    // getShortCodeManager() threw on EVERY id that is not an inline blob —
    // short codes, library doc ids, sync-room ids all dead-ended at "Failed to
    // load sequence". Wire the one registration this route consumes, the way
    // /q/[code] wires the three its bare layout skips. Resolution reads the
    // short-code doc directly; it never needs the public gallery loader.
    // Only when nothing else configured it — in app mode the composition root
    // supplies the real browse loader and must win (same guard the store's
    // hero-scan-code uses).
    try {
      getShortCodeManager();
    } catch {
      configureShortCodeManager({
        loadFullSequenceData: async () => null,
      } satisfies ShortCodeSequenceLoader);
    }

    // Without MainApplication's composition root, the
    // animation playback path's getLoopDetector() throws and the whole
    // animation/3D view dead-ends at "Animation data not available"; the
    // loop display resolver degrades silently, dropping LOOP labels.
    // Registering is idempotent — app mode re-registers the same singletons.
    registerLoopDetector(loopDetector);
    registerLoopDisplayResolver(resolveLoopDisplay);

    // The card compositor draws a QR only when a generator was injected, and
    // that injection lives in composition-root/deferred-registrations, which
    // this landing-mode route never imports. Without it every card this route
    // renders (Download card, the send-sheet preview, Post Studio) reserves the
    // QR cell and leaves it blank. Same injection the store's print pipeline
    // does for its bare routes. Lazy: qr-code-styling is not on this route's
    // critical path.
    void Promise.all([
      import("#lib/shared/render/get-image-composer.js"),
      import("#lib/shared/qr/get-qr-code-generator.js"),
    ])
      .then(([composer, qr]) =>
        composer.getImageComposer().setQRCodeGenerator(qr.getQRCodeGenerator())
      )
      .catch((error) =>
        console.warn(
          "[SequenceViewerPage] QR generator injection failed:",
          error
        )
      );

    // Non-blocking: settings sync happens in background.
    // Don't block the viewer on service initialization.
    initializeAppServices().catch(() => {});

    if (scanAnalyticsCode) {
      void initPostHog().catch(() => {});
      beginScanVisit(scanAnalyticsCode, {
        sequenceWord: data.meta.word,
        deckName: data.meta.deckName,
        isAuthenticated: () => authState.isAuthenticated,
      });
      void initializeAuthListener();
    }

    // Mobile detection
    const checkMobile = () => {
      isMobile = window.innerWidth < 768;
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    resizeCleanup = () => window.removeEventListener("resize", checkMobile);

    // Start sequence loading immediately - don't wait for services
    void initializeRoute();
  });

  // Back (the browser's button or a back swipe) ends the scan as "back";
  // without this it read as a plain route unmount.
  beforeNavigate((navigation) => {
    if (scanAnalyticsCode && navigation.type === "popstate") {
      endScanViewerSession("back");
    }
  });

  onDestroy(() => {
    routeLoad.dispose();
    resizeCleanup?.();
    if (scanAnalyticsCode) endScanViewerSession("route_unmount");
  });

  $effect(() => {
    void authState.isAuthenticated;
    if (scanAnalyticsCode) refreshScanSessionAttribution();
  });

  /** Apply URL metadata params to a decoded sequence (fills in data lost during encoding). */
  function applyUrlMetadata(seq: SequenceData): SequenceData {
    // Build a mutable updates object and cast to Partial<SequenceData>
    // since updateSequenceData uses spread which bypasses readonly
    const updates: Record<string, unknown> = {};

    if (urlWord && !seq.word) updates.word = urlWord;
    if (urlCreator && !seq.ownerDisplayName)
      updates.ownerDisplayName = urlCreator;
    if (urlDifficulty && !seq.difficultyLevel)
      updates.difficultyLevel = urlDifficulty;

    if (urlNotes) {
      updates.metadata = { ...seq.metadata, notes: urlNotes };
    }

    if (urlBirthday && !seq.birthday) {
      // Parse YYYYMMDD back into a Date - restore to birthday (original creation date),
      // not createdAt (when added to library), so the field round-trips correctly
      const y = urlBirthday.slice(0, 4);
      const m = urlBirthday.slice(4, 6);
      const d = urlBirthday.slice(6, 8);
      const date = new Date(`${y}-${m}-${d}`);
      if (!isNaN(date.getTime())) {
        updates.birthday = date;
      }
    }

    if (Object.keys(updates).length === 0) return seq;
    return { ...seq, ...updates } as SequenceData;
  }

  // Link props belong to this presentation, never to the visitor's settings.
  function applyUrlPropPreferences() {
    if (!sequence || (!urlLeftProp && !urlRightProp)) return;
    const parsed = parsePropsFromURL(page.url.searchParams);
    const saved =
      resolveRecordedPropConfig(sequence) ??
      captureActivePropConfig(settingsService.settings);
    sequence = withSavedProps(
      sequence,
      captureActivePropConfig({
        ...saved,
        leftPropType: (parsed.leftPropType as PropType) || saved.leftPropType,
        rightPropType:
          (parsed.rightPropType as PropType) || saved.rightPropType,
      })
    );
  }

  function reportScanResolutionSuccess(resolved: SequenceData): void {
    if (!scanAnalyticsCode || scanResolutionReported) return;
    scanResolutionReported = true;
    scanInitialBpm = initialScanPlaybackBpm(scanAnalyticsCode, resolved);

    const props = parsePropsFromURL(page.url.searchParams);
    updateScanAttribution({
      sequenceWord:
        resolved.word || resolved.displayName || resolved.name || null,
      deckName: data.meta.deckName,
      leftProp: props.leftPropType ? String(props.leftPropType) : null,
      rightProp: props.rightPropType ? String(props.rightPropType) : null,
    });
    captureScanEvent("qr_scan_resolution", {
      outcome: "success",
      category: "resolved",
      stage: "ready",
    });
  }

  function reportScanResolutionFailure(): void {
    if (!scanAnalyticsCode || scanResolutionReported) return;
    scanResolutionReported = true;
    captureScanEvent("qr_scan_resolution", {
      outcome: "failure",
      category: navigator.onLine ? "not_found" : "offline",
      stage: "load",
    });
  }

  function handleScanBpmChange(bpm: number): void {
    if (scanOriginCode) saveScanPlaybackBpm(scanOriginCode, bpm);
  }

  function requestGatedScanExport(
    ctx: OrchestratorContext,
    kind: "video" | "card"
  ): void {
    if (!authState.isFullAccount) {
      captureScanExport(kind, "gated", { source: "sequence_route" });
    }
    ctx.invokeGatedAction("download", () => void ctx.handleExport());
  }

  function resumeGatedScanExport(ctx: OrchestratorContext): void {
    void ctx.handleExport();
  }

  /**
   * Remix from this page. The viewer's built-in Remix switches the app's
   * module in place, which only works inside the app shell; this route has
   * none, so the URL changed and the screen stayed put. Hand the sequence over
   * the way Create reads it on arrival, then load the Create route. Create
   * needs no account to open, so a guest goes straight in.
   */
  function remixInCreate(door: SequenceDoor): void {
    const current = sequence;
    if (!current) return;
    markComposerHandoffDoor({ door, ...arrivalProperties(arrival) });
    deepLinker.setData("create", current, "construct");
    try {
      localStorage.setItem(
        "tka-pending-edit-sequence",
        JSON.stringify(current)
      );
    } catch {
      // Storage blocked: the in-memory hand-over above still reaches Create.
    }
    void goto("/create/construct");
  }

  function analyticsContext() {
    return { sequenceId: sequence?.id ?? "", source: analyticsSource };
  }

  /** The "Made with Flow Arts Composer" line: Remix under another name. */
  function openComposerFromLine(): void {
    if (!sequence) return;
    trackSequenceRemixStarted(analyticsContext(), {
      source: "composer_line",
      ...arrivalProperties(arrival),
    });
    captureScanAction("remix", { source: "composer_line" });
    if (scanAnalyticsCode) endScanViewerSession("remix");
    remixInCreate("composer_line");
  }

  /**
   * Whether Construct already holds the visitor's own work. Read only when
   * Back is pressed, never at load. A store that cannot be read counts as
   * holding work: then Back opens their Composer and hands nothing over.
   */
  async function constructHoldsWork(): Promise<boolean> {
    try {
      const { sequencePersister } = await import(
        "#lib/features/create/shared/services/sequence-persister.js"
      );
      return await sequencePersister.modeHoldsWork("construct");
    } catch {
      return true;
    }
  }

  // Opens the public Codex on the sequence's first letter. It used to open
  // /learn/guide/codex, which boots the whole app (20 s on a throttled phone,
  // most of a minute on a scanner's real one, 2026-11-10) and then showed
  // only a card pointing at /codex. /codex is a light public page, so a scan
  // visitor goes from the card to the letter without the app boot.
  // The Codex letter table is about 215 KB and only this tap needs it, so it
  // loads here, not with the scan.
  async function lookUpLetters(): Promise<void> {
    const current = sequence;
    if (!current) return;
    const { codexHrefForSteps } = await import("./codex-link");
    void goto(codexHrefForSteps(current.steps ?? []));
  }

  /**
   * Fire-and-forget: compute encoderHash, query publicSequences, enrich viewer.
   * If it fails (offline, no match, error), the viewer works fine from URL data alone.
   */
  async function matchPublicRecord(seq: SequenceData, run: number) {
    try {
      const matcher = getPublicSequenceHashMatcher();
      const result = await matcher.findPublicMatch(seq);
      // The longest-lived write in the route: a fire-and-forget attribution
      // lookup started for the previous share link must not re-assign the
      // sequence the current one already resolved.
      if (routeLoad.isStale(run)) return;

      if (result.matched && result.publicRecord) {
        const pub = result.publicRecord;
        sequence = {
          ...seq,
          ownerId: pub.ownerId,
          ownerDisplayName: pub.ownerDisplayName,
          intendedProp: seq.intendedProp,
          creatorIntent: pub.creatorIntent ?? undefined,
          word: seq.word || pub.word,
          name: seq.name === "Shared Sequence" ? pub.name : seq.name,
        } as SequenceData;
      }
    } catch {
      // Silent failure - progressive enhancement only
    }
  }

  async function loadReleasedCatalogSequence(
    id: string,
    run: number
  ): Promise<boolean> {
    const catalogId = data.meta.catalogId;
    if (data.meta.source !== "catalog" || !catalogId) return false;

    try {
      const [catalogSequence] = await loadSequencesByIds(catalogId, [id]);
      if (routeLoad.isStale(run)) return true;
      if (!catalogSequence) return false;

      const hydrated = await hydrateSequence(
        applyUrlMetadata(catalogSequence),
        {
          loopDetector,
        }
      );
      if (routeLoad.isStale(run)) return true;

      sequence = hydrated;
      applyUrlPropPreferences();
      isLoading = false;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Route bootstrap with a guaranteed floor.
   *
   * Every failure used to have to be caught by the branch that produced it, and
   * one wasn't: route-id parsing threw `URIError` on any legacy QR payload whose
   * base45 body contains a `%`, escaped every branch below, and left `isLoading`
   * true forever - a spinner with no error card, no recovery links, and no scan
   * failure telemetry. A resolution that cannot finish must still end the load.
   */
  async function initializeRoute() {
    const run = routeLoad.begin();

    try {
      await resolveRouteSequence(run);
    } catch (err) {
      if (routeLoad.isStale(run)) return;
      console.error("[SequenceRoute] Route bootstrap failed:", err);
      if (!sequence) {
        loadError = "Invalid sequence URL";
        isLoading = false;
      }
    }

    if (routeLoad.isStale(run)) return;

    // Store pending time restore from URL (orchestrator will handle after animation init)
    if (urlTime) {
      pendingTimeRestore = urlTime;
    }

    if (sequence && !loadError) reportScanResolutionSuccess(sequence);
    else if (loadError) reportScanResolutionFailure();
  }

  async function resolveRouteSequence(run: number) {
    // Try handoff data first (from Browse gallery)
    handoffData = consumeSequenceRouteHandoff();

    if (handoffData?.sequence) {
      arrivedBy = "handoff";
      sequence = handoffData.sequence;
      // Apply URL prop preferences even when using handoff (QR might have props)
      applyUrlPropPreferences();
      isLoading = false;
    } else if (sequenceId) {
      const parsed = parseSequenceRouteId(sequenceId);

      if (parsed.encoded) {
        try {
          const decoded = await hydrateSequence(
            decodeSequenceWithCompression(parsed.encoded),
            { loopDetector }
          );
          if (routeLoad.isStale(run)) return;

          arrivedBy = "link";
          sequence = applyUrlMetadata(decoded);

          // Apply URL dark mode preference before the orchestrator mounts
          if (urlDarkMode !== null) {
            const imageComposition = getImageCompositionManager();
            imageComposition.setDarkMode(urlDarkMode === "1");
          }

          // Apply URL prop preferences (from QR codes with embedded prop info)
          applyUrlPropPreferences();

          isLoading = false;

          // Background: try to match against public library for attribution
          void matchPublicRecord(sequence!, run);
        } catch (err) {
          if (routeLoad.isStale(run)) return;
          console.error(
            "[SequenceRoute] Failed to decode sequence from URL:",
            err
          );
          loadError = "Invalid sequence URL";
          isLoading = false;
        }
      } else if (parsed.inlineQr) {
        // A legacy self-contained QR payload. The short-code manager owns that
        // envelope (`q1:`/`r1:`/`raw:`) and decodes it with the radio off.
        await loadSequenceFromId(parsed.inlineQr, run);
      } else if (parsed.legacyId && data.preparedSequence) {
        // The server already resolved and hydrated this short code, so the
        // stage can draw without booting Firestore or the dataframes.
        resolvedShortCode = parsed.legacyId;
        arrivedBy = "server";
        sequence = data.preparedSequence;
        applyUrlPropPreferences();
        isLoading = false;
      } else if (parsed.legacyId) {
        // The lookups below boot the database and try every store in turn,
        // with no time limit of their own. Past the give-up time the page says
        // the sequence is not available; a lookup that still finds it after
        // that replaces the message with the sequence.
        const giveUp = setTimeout(
          () => {
            if (routeLoad.isStale(run) || !isLoading) return;
            loadError = NOT_AVAILABLE_MESSAGE;
            isLoading = false;
          },
          lookupGiveUpDelay(data.sequenceMissing === true, performance.now())
        );
        try {
          const loadedFromCatalog = await loadReleasedCatalogSequence(
            parsed.legacyId,
            run
          );
          if (!loadedFromCatalog) {
            await loadSequenceFromId(parsed.legacyId, run);
          }
        } finally {
          clearTimeout(giveUp);
        }
      } else {
        loadError = "No sequence data in URL";
        isLoading = false;
      }
    } else {
      loadError = "No sequence ID provided";
      isLoading = false;
    }
  }

  const NOT_AVAILABLE_MESSAGE =
    "It may have been deleted by the owner while you were browsing the feed.";

  async function loadSequenceFromId(id: string, run: number) {
    if (!loadError) isLoading = true;
    resolvedShortCode = null;

    try {
      // A self-contained `s~` payload goes straight to the short-code manager:
      // its inline branch is the one decoder that understands the QR envelope
      // and it resolves offline, before any network leg. The pre-step that used
      // to sit here handed the payload to the URL decoder instead, which either
      // threw (`q1:`/`r1:`) or, for a `raw:` envelope, read `s~raw:iiSS` as the
      // header and returned a plausible but wrong sequence.
      // A minted short code is four to six characters. Anything longer that is
      // not an inline payload (a sequence id, a Firestore document id, a word)
      // can never be one, and asking every short-code store first only earned
      // a spurious "unresolved" console error and a wasted Firestore read.
      const shortCodeManager = getShortCodeManager();
      let resolvedSequence: SequenceData | null = null;
      if (isInlineEncoded(id) || id.length <= MAX_SHORT_CODE_LENGTH) {
        resolvedSequence = await shortCodeManager.resolveShortCode(id);
        if (routeLoad.isStale(run)) return;
        if (resolvedSequence) resolvedShortCode = id;
      }

      if (!resolvedSequence) {
        resolvedSequence = await loadByIdentifier(id, { wordFallback: false });
        if (routeLoad.isStale(run)) return;
      }

      // Try user's Firestore library (e.g. sync room IDs are Firestore doc IDs)
      if (!resolvedSequence) {
        try {
          const libraryRepo = getLibraryRepository();
          resolvedSequence = await libraryRepo.getSequence(id);
        } catch {
          // Library lookup failed (not logged in, etc.)
        }
        if (routeLoad.isStale(run)) return;
      }

      // Last resort: a word that exists only as a bundled legacy PNG. This runs
      // after every store that can answer by document id, because the import
      // mints a new random id and would otherwise shadow the real document.
      if (!resolvedSequence) {
        try {
          resolvedSequence = await getSequenceRepository().getSequence(id);
        } catch {
          // No bundled PNG for this word
        }
        if (routeLoad.isStale(run)) return;
      }

      if (!resolvedSequence) {
        loadError = NOT_AVAILABLE_MESSAGE;
        isLoading = false;
        return;
      }

      const hydrated = await hydrateSequence(resolvedSequence, {
        loopDetector,
      });
      if (routeLoad.isStale(run)) return;

      sequence = hydrated;
      // Found after the give-up time: the sequence replaces the message.
      loadError = null;
      // Apply URL prop preferences (from QR codes with embedded prop info)
      applyUrlPropPreferences();
      isLoading = false;
      if (!resolvedShortCode) void canonicalizeAddress(hydrated, run);
    } catch (err) {
      if (routeLoad.isStale(run)) return;
      console.error("[SequenceRoute] Failed to load sequence:", err);
      loadError = "Failed to load sequence";
      isLoading = false;
    }
  }

  // ============================================================================
  // NAVIGATION
  // ============================================================================

  let closing = false;
  async function handleClose(reason?: "navigate" | "escape") {
    if (isEmbedded || reason === "navigate" || closing) return;
    const escape = reason === "escape" || isEscapeShortcutActivation();
    if (reason === "escape" && scanAnalyticsCode)
      endScanViewerSession("escape");
    const target = resolveSequenceCloseTarget({
      returnPath: handoffData?.returnPath,
      arrival,
    });
    closing = true;
    const holdsWork =
      target.kind === "composer" ? await constructHoldsWork() : false;
    const landing = resolveSequenceCloseLanding(target, holdsWork);
    trackViewerClosed(
      analyticsContext(),
      escape ? "escape" : "back",
      Math.max(0, Math.round(performance.now() - viewerOpenedAt)),
      { close_landing: landing, ...arrivalProperties(arrival) }
    );
    if (target.kind === "history-back") {
      closing = false;
      window.history.back();
      return;
    }
    if (target.kind === "path") {
      void goto(target.path);
      return;
    }
    if (landing === "composer_this_sequence") {
      trackSequenceRemixStarted(analyticsContext(), {
        source: "close",
        ...arrivalProperties(arrival),
      });
      remixInCreate("close");
      return;
    }
    void goto("/create/construct");
  }

  /**
   * Rewrite a document-id address to the sequence's short code.
   *
   * The route accepts a raw document id so library, sync-room and legacy links
   * keep working, but the legacy imports use the word itself as their id, so
   * `/sequence/DCKΨ-` reads as if typing a word were the way in. It never is:
   * two variations of one word share nothing but the word, and only the code
   * names one of them. The lookup is a read of the existing code (never a
   * mint), it runs after the sequence is already on screen, and a sequence
   * without a code simply keeps the address it arrived on.
   */
  async function canonicalizeAddress(seq: SequenceData, run: number) {
    let code: string | null = null;
    try {
      code = await getShortCodeManager().findExistingCodeForSequence(seq);
    } catch {
      return;
    }
    if (!code || routeLoad.isStale(run)) return;
    resolvedShortCode = code;
    mutateCurrentUrl((url) => {
      url.pathname = `/sequence/${code}`;
    });
  }

  function updateUrlParam(key: string, value: string) {
    if (!browser) return;
    mutateCurrentUrl((url) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
  }
</script>

{#if isLoading}
  <div
    class="sequence-route-page"
    class:hold-door-room={holdComposerLineRoom}
    style:--composer-door-room="{COMPOSER_DOOR_LINE_HEIGHT}px"
  >
    <div class="loading-container">
      {#if showFirstFrame}
        <SequenceFirstFrame meta={data.meta} session={loadingSession} />
      {:else if loadingSession}
        <SequencePageLoading session={loadingSession} />
      {/if}
    </div>
  </div>
{:else if loadError || !sequence}
  <div class="sequence-route-page">
    <div class="error-container">
      <div class="error-card">
        <i class="fas fa-exclamation-circle error-icon" aria-hidden="true"></i>
        <h1>This sequence isn't available</h1>
        <p>
          {loadError ||
            "The link may be broken, or the sequence was deleted by its owner."}
        </p>
        <div class="recovery-actions">
          <a class="recovery-button" href="/browse/gallery">
            <i class="fas fa-compass" aria-hidden="true"></i>
            Browse Sequences
          </a>
          <a class="recovery-button ghost" href="/create">
            <i class="fas fa-pen" aria-hidden="true"></i>
            Create Your Own
          </a>
        </div>
      </div>
    </div>
  </div>
{:else}
  {@const resolvedSequence = sequence}
  <SequenceViewerOrchestrator
    {sequence}
    {isMobile}
    {forceGuest}
    demoScanProps={isDemo && !!scanOriginCode}
    initialBpm={urlBpm ||
      (scanOriginCode ? scanInitialBpm : handoffData?.playbackState?.bpm || 60)}
    initialStep={handoffData?.playbackState?.currentStep || 0}
    initialViewMode={playFromShapeEngine
      ? "animation"
      : urlViewMode || undefined}
    playOnOpen={playFromShapeEngine}
    initialRenderMode={urlRenderMode || (scanOriginCode ? "2d" : undefined)}
    initialViewerMode={initialViewerModeForUrl(
      !!scanOriginCode,
      page.url.searchParams.get("pane"),
      urlRenderMode
    )}
    initialSplitConfig={initialSplitConfigForUrl(!!scanOriginCode)}
    deferInteractiveStartup={!!scanOriginCode}
    initialActiveEffect={scanOriginCode ? "trails" : undefined}
    handPathMode={urlHandPathMode}
    initialLeftVisible={urlInitialLeftVisible}
    initialRightVisible={urlInitialRightVisible}
    onClose={handleClose}
    onUrlParamChange={updateUrlParam}
    onBpmChange={scanOriginCode ? handleScanBpmChange : undefined}
    onGatedDownload={scanOriginCode ? resumeGatedScanExport : undefined}
    shortCode={resolvedShortCode}
  >
    {#snippet children(ctx)}
      <main
        class="sequence-route-page"
        data-fullscreen={ctx.isFullscreen}
      >
        {#snippet composerLine()}
          {#if !ctx.practiceActive}
            <ComposerDoorLine onOpen={openComposerFromLine} />
          {/if}
        {/snippet}
        <SequenceViewerShell
          {ctx}
          sequence={resolvedSequence}
          {analyticsSource}
          contextContent={showComposerLine ? composerLine : undefined}
          shareOnOpen={shareFromShapeEngine}
          saveOnOpen={saveFromShapeEngine}
          {isMobile}
          startAnimationAfterCard={!!scanOriginCode}
          demoScanProps={isDemo && !!scanOriginCode}
          embedded={isEmbedded}
          onClose={handleClose}
          navigation={{
            label: handoffData?.returnLabel
              ? t("browse_verified_back_to", {
                  destination: handoffData.returnLabel,
                })
              : t("common_back"),
          }}
          promoteRemix
          onRemix={(source) => remixInCreate(source)}
          remixWording={arrival
            ? {
                label: t("viewer_header_edit_this"),
                ariaLabel: t("viewer_header_edit_this_aria"),
              }
            : null}
          remixAnalytics={arrivalProperties(arrival)}
          openAppHref={scanOpenAppHref}
          onAccountSignIn={scanOriginCode ? ctx.openSignInPrompt : undefined}
          guideAction={scanOriginCode
            ? {
                label: t("viewer_scan_look_up_letters"),
                onSelect: lookUpLetters,
              }
            : null}
          exportOverrides={scanOriginCode
            ? {
                onVideoExport: () => requestGatedScanExport(ctx, "video"),
                onCardExport: () => requestGatedScanExport(ctx, "card"),
                videoBusy: ctx.isExporting,
                videoProgress: ctx.exportProgress,
                cardBusy: ctx.isExporting,
              }
            : undefined}
          showFullscreenControls
        />
      </main>
    {/snippet}
  </SequenceViewerOrchestrator>
{/if}

<!-- Account asks (publishing, the share sheet's upload paths) open this drawer
     through authDrawerState. MainApplication mounts it for the in-app viewer;
     this standalone route has no shell, so without its own mount a guest
     clicking Record Scene or Share saw nothing happen at all. -->
{#if !authState.isFullAccount}
  {#await import("#lib/shared/auth/components/AuthModal.svelte") then mod}
    <mod.default
      open={authDrawerState.open}
      initialMode={authDrawerState.initialMode}
      reason={authDrawerState.reason}
      onClose={() => authDrawerState.hide()}
    />
  {/await}
{/if}

<!-- Same gap for the signed-in half of that flow: "Send to a friend" opens the
     inbox picker, which MainApplication mounts and this route does not. The
     subscription provider comes with it — the picker lists
     inboxState.conversations, and only the provider fills them. -->
{#if inboxHostMounted}
  {#await import("#lib/shared/inbox/components/InboxSubscriptionProvider.svelte") then mod}
    <mod.default />
  {/await}
  {#await import("#lib/shared/inbox/components/InboxDrawer.svelte") then mod}
    <mod.default />
  {/await}
{/if}

<!-- Same gap for "Add to collection": the picker sheet lives in a host that
     MainApplication mounts, so without this a signed-in owner's tap opened
     nothing on this route. -->
{#if collectionPickerHostMounted}
  {#await import("#lib/features/library/components/collection-picker/CollectionPickerHost.svelte") then mod}
    <mod.default />
  {/await}
{/if}

<style>
  .sequence-route-page {
    /* One shared clock for the practice push (matches the drawer host). */
    --ws-dur: 300ms;
    --ws-ease: cubic-bezier(0.2, 0, 0, 1);
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
  }

  /* Loading state */
  .loading-container {
    flex: 1;
    position: relative;
  }

  /* A cold arrival's viewer opens with the Composer line under its header;
     the loading frame keeps that room so the stage does not move. */
  .hold-door-room .loading-container {
    margin-top: var(--composer-door-room);
  }

  /* Error state */
  .error-container {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }

  .error-card {
    text-align: center;
    padding: 2rem;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: 1rem;
    max-width: 400px;
  }

  .error-icon {
    font-size: 48px;
    color: var(--semantic-error, #ef4444);
    margin-bottom: 1rem;
  }

  .error-card h1 {
    font-size: 1.5rem;
    font-weight: 600;
    color: var(--theme-text, #ffffff);
    margin: 0 0 0.5rem 0;
  }

  .error-card p {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    margin: 0 0 1.5rem 0;
    font-size: var(--font-size-sm, 14px);
  }

  .recovery-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
  }

  .recovery-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-height: var(--min-touch-target);
    padding: 0.75rem 1.25rem;
    background: var(--theme-accent, #f43f5e);
    color: white;
    border: none;
    border-radius: 0.5rem;
    font-weight: 600;
    font-size: var(--font-size-sm, 14px);
    text-decoration: none;
    cursor: pointer;
    transition: filter var(--duration-normal) var(--ease-standard);
  }

  .recovery-button.ghost {
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.06));
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.18));
    color: var(--theme-text, #ffffff);
  }

  .recovery-button:hover {
    filter: brightness(1.1);
  }

  .recovery-button:focus-visible {
    outline: 2px solid var(--theme-accent, #f43f5e);
    outline-offset: 2px;
  }
</style>
