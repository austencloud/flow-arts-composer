/**
 * Client-side hooks
 */
import type { ClientInit, HandleClientError } from "@sveltejs/kit/hooks";
import { browser, dev, version } from "$app/env";
import { Capacitor } from "@capacitor/core";
import { isRunningAsStandalone } from "#lib/shared/mobile/services/platform-detector.js";
import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
import {
  markSwUpdateReload,
  prepareSwBeforeStart,
  type UpdateNoticeEvent,
} from "#lib/shared/offline/services/sw-update-manager.js";
import {
  importWithoutRecovery,
  preloadFailuresAreQuiet,
  reloadUnlessHeld,
} from "#lib/shared/offline/services/reload-hold.js";
import {
  installViteReloadTracers,
  printReloadBreadcrumb,
  recordReloadReason,
} from "#lib/shared/dev/reload-breadcrumb.js";
import {
  claimChunkRecoveryStep,
  markChunkRecoveryReload,
  printChunkRecoveryReloadBreadcrumb,
} from "#lib/shared/offline/services/chunk-recovery-marker.js";
import { forceFreshReload } from "#lib/shared/foundation/services/force-fresh.js";
import { isPageLeaving } from "#lib/shared/net/asset-fetch.js";
import { viewer3DWarmupOwnsPreloadErrors } from "#lib/shared/3d/scene-boot/viewer-3d-warmup-guard.js";

const UPDATE_ACTION_TOAST_MS = 15_000;

interface UpdateWords {
  generic: string;
  release: (version: string) => string;
  reload: string;
}

const ENGLISH_UPDATE_WORDS: UpdateWords = {
  generic: "An update is ready.",
  release: (v) => `TKA v${v} is ready. Reload to see what's new.`,
  reload: "Reload",
};

// The update prompt in the visitor's language. The translations are already
// loaded by the time a prompt can show; if they cannot load, English.
async function updateWords(): Promise<UpdateWords> {
  try {
    const { t } = await import("#lib/shared/i18n/i18n.svelte.js");
    return {
      generic: t("settings_app_update_ready"),
      release: (v) => t("settings_app_update_release_ready", { version: v }),
      reload: t("nav_ui_reload"),
    };
  } catch {
    return ENGLISH_UPDATE_WORDS;
  }
}

// A reload held back by a running export (reload-hold.ts) is offered once the
// export ends, in the same words as the update toast.
function offerReload(reload: () => void): void {
  void updateWords().then((words) =>
    showToast({
      message: words.generic,
      type: "info",
      duration: UPDATE_ACTION_TOAST_MS,
      action: { label: words.reload, onClick: reload },
    })
  );
}

// Asks the server which deploy is live. SvelteKit writes the build's version
// to /_app/version.json and into this page's code; when they match, the page
// already runs the newest deploy. The service worker passes this file to the
// network. Null when it cannot be told.
async function pageRunsLiveDeploy(): Promise<boolean | null> {
  try {
    const response = await fetch("/_app/version.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return null;
    const live = ((await response.json()) as { version?: unknown }).version;
    return typeof live === "string" ? live === version : null;
  } catch {
    return null;
  }
}

// One "update_notice" event per notice, quiet switch and Reload tap, so the
// visitor numbers show when the notice appears and whether Reload had
// anything to switch in. Loaded without the stale-file repair: analytics
// never gets to reload the page.
function recordUpdateNotice(event: UpdateNoticeEvent): void {
  const properties = {
    outcome: event.kind,
    worker_waiting: event.kind === "reload-tapped" ? event.waiting : null,
    seconds_into_visit: Math.round(performance.now() / 1000),
    page_version: version,
    app_version: __APP_VERSION__,
  };
  void importWithoutRecovery(
    () => import("#lib/shared/analytics/services/posthog.js")
  )
    .then(({ captureWhenReady }) =>
      captureWhenReady("update_notice", properties)
    )
    .catch(() => {});
}

// Dev: explain the previous automatic reload (if any) before the boot noise
// starts, and arm the tracers for Vite's own full-reload/ws-disconnect reloads.
// Every automatic reload path in dev records a reason first; this is the print.
if (browser && dev) {
  printReloadBreadcrumb();
  installViteReloadTracers();
}

if (typeof window !== "undefined" && "Capacitor" in window) {
  import("#lib/shared/offline/services/native-update.svelte.js")
    .then(({ startNativeUpdates }) => startNativeUpdates())
    .catch(() => {});
}

// Suppress Three.js "Multiple instances" warning caused by Vite optimizer
// bundling globe.gl's three-globe with a separate copy despite pnpm dedupe.
if (browser) {
  const _origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    if (
      typeof args[0] === "string" &&
      args[0].includes("Multiple instances of Three.js being imported")
    )
      return;
    _origWarn.apply(console, args);
  };
}

// Always expose cache benchmark utility globally (in both dev and prod for testing)
if (browser) {
  import("#lib/shared/render/utils/cache-benchmark.js")
    .then((module) => {
      // Explicitly expose on window
      (
        window as unknown as {
          runCacheBenchmark: typeof module.runCacheBenchmark;
        }
      ).runCacheBenchmark = module.runCacheBenchmark;
    })
    .catch(() => {
      // Cache benchmark not available - expected in some builds
    });
}

// Dev mode: tear down ALL service workers + their caches to prevent stale
// production SWs from intercepting Vite HMR fetches.
//
// The footgun: the browser runs the SW bytes that were INSTALLED (from a prior
// prod/preview visit), not the current static/sw.js. An old sw.js that predates
// the localhost-bypass intercepts HMR chunk/asset fetches with no-timeout
// cache-first logic → "Failed to fetch" + dead HMR until a manual hard refresh.
//
// unregister() alone is insufficient: it does NOT release the SW from the page
// it is ALREADY controlling. So if a stale SW controls this load, we also force
// a single guarded reload so the page reloads uncontrolled and HMR works again.
if (browser && dev && "serviceWorker" in navigator) {
  const SW_ESCAPE_KEY = "tka-dev-sw-escape";
  void (async () => {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      // Spare the FCM-only worker: it has no fetch handler, so it cannot
      // interfere with HMR — and killing it would break push on the dev
      // origin every session (fcm-token-manager registers it on demand).
      await Promise.all(
        registrations
          .filter(
            (reg) =>
              !(
                reg.active ??
                reg.waiting ??
                reg.installing
              )?.scriptURL.includes("firebase-messaging-sw")
          )
          .map((reg) => reg.unregister())
      );

      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }

      const controller = navigator.serviceWorker.controller;
      const controllerIsFcmOnly = controller?.scriptURL.includes(
        "firebase-messaging-sw"
      );
      if (controller && !controllerIsFcmOnly) {
        // A stale SW is still controlling this page. A plain reload is not
        // enough: the SW may serve a CACHED HTML shell that points at old chunk
        // hashes, so the reload just re-loads stale code (e.g. an old renderer
        // bundle over the dev.tkaflowarts.com tunnel). Cache-bust the navigation
        // with a unique query so the HTML — and thus the fresh chunk hashes — is
        // refetched from the network. Same trick as forceFreshReload().
        if (!sessionStorage.getItem(SW_ESCAPE_KEY)) {
          sessionStorage.setItem(SW_ESCAPE_KEY, "1");
          recordReloadReason(
            "stale service worker escape",
            "a production SW controlled this dev page; reloading uncontrolled so HMR works"
          );
          const url = new URL(window.location.href);
          url.searchParams.set("fresh", String(Date.now()));
          window.location.replace(url.toString());
        }
      } else {
        // Clean (no controller) — re-arm the escape for any future stale SW.
        // The root layout removes the one-shot URL marker after SvelteKit's
        // router is ready, using its navigation API.
        sessionStorage.removeItem(SW_ESCAPE_KEY);
      }
    } catch {
      // Best-effort cleanup; never block app boot on SW teardown.
    }
  })();
}

// Dev: auto-recover from a failed HMR update.
// When a child module fails to hot-reload (commonly: a .svelte/.svelte.ts file
// saved mid-write by an external editor or cloud agent), Vite leaves an
// undefined module in the graph and the HMR apply throws an unhandled rejection
// inside the HMR client (HMRClient.queueUpdate → "reading 'default'"). The
// affected pane goes dead until a manual refresh.
//
// Recovery does NOT reload immediately: during a multi-agent write storm an
// instant reload usually lands on a file the agent is STILL mid-writing, so it
// re-fails and thrashes. Instead we SCHEDULE a reload ~700ms out (longer than the
// server's 400ms awaitWriteFinish coalescing window). If Vite manages to apply a
// clean update on its own before then (vite:afterUpdate), the pending reload is
// cancelled — the page self-healed and no reload is needed. Only if the failure
// persists past the settle window do we full-reload. The sessionStorage guard
// caps it to one reload per 4s so a genuinely-broken file (Vite overlay shows the
// real error) pulses slowly instead of looping.
if (browser && dev) {
  const HMR_RELOAD_KEY = "tka-hmr-reload";
  const SETTLE_MS = 700;
  let pendingReload: ReturnType<typeof setTimeout> | null = null;

  const isHmrClientFailure = (reason: unknown): boolean => {
    const stack = (reason as Error)?.stack ?? "";
    return /HMRClient|queueUpdate|fetchUpdate|warnFailedUpdate/.test(stack);
  };

  const recoverFromHmrFailure = (reason: unknown): void => {
    if (!isHmrClientFailure(reason)) return;
    if (sessionStorage.getItem(HMR_RELOAD_KEY)) return; // already reloaded recently
    if (pendingReload !== null) return; // a reload is already queued
    console.warn(
      "[hmr-guard] HMR apply failed — reloading in " +
        SETTLE_MS +
        "ms unless it self-heals"
    );
    pendingReload = setTimeout(() => {
      sessionStorage.setItem(HMR_RELOAD_KEY, "1");
      recordReloadReason(
        "HMR apply crashed",
        String((reason as Error)?.message ?? reason).slice(0, 200) ||
          "a module was saved mid-write and failed to hot-apply"
      );
      location.reload();
    }, SETTLE_MS);
  };

  // If a later HMR update applies cleanly, the failure was transient (mid-write).
  // Cancel the scheduled reload — the page already recovered.
  if (import.meta.hot) {
    import.meta.hot.on("vite:afterUpdate", () => {
      if (pendingReload !== null) {
        clearTimeout(pendingReload);
        pendingReload = null;
        console.warn("[hmr-guard] HMR self-healed — reload cancelled");
      }
    });
  }

  window.addEventListener("unhandledrejection", (event) =>
    recoverFromHmrFailure(event.reason)
  );
  window.addEventListener("error", (event) =>
    recoverFromHmrFailure(event.error)
  );

  // Re-arm after the page has stayed alive: a later edit may legitimately need
  // another recovery reload. If a reload immediately re-errors during boot, the
  // guard is still set within this window, so the loop is broken.
  setTimeout(() => sessionStorage.removeItem(HMR_RELOAD_KEY), 4000);
}

// The last stop after both automatic recoveries failed within a minute. Plain
// DOM on purpose: whatever is broken is the chunk graph, so this cannot lean on
// a Svelte component, the i18n bundle or anything else that loads lazily.
function showChunkLoadFailureNotice(): void {
  if (document.getElementById("tka-chunk-load-failure")) return;
  const notice = document.createElement("div");
  notice.id = "tka-chunk-load-failure";
  notice.setAttribute("role", "alert");
  notice.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;" +
    "align-items:center;justify-content:center;gap:16px;padding:24px;" +
    "background:#111;color:#fff;font:16px/1.4 system-ui,sans-serif;text-align:center";
  const message = document.createElement("p");
  message.style.margin = "0";
  message.textContent =
    "The app could not finish loading. Reload to try again.";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Reload";
  reload.style.cssText =
    "min-height:44px;padding:0 24px;border:0;border-radius:8px;" +
    "background:#fff;color:#111;font:inherit;font-weight:600;cursor:pointer";
  reload.addEventListener("click", () => {
    reload.disabled = true;
    void forceFreshReload();
  });
  notice.append(message, reload);
  (document.body ?? document.documentElement).append(notice);
  reload.focus();
}

// Production: auto-recover from stale chunks after a deploy.
// When the SW serves an old HTML shell that references chunk hashes the server
// no longer has, dynamic imports fail. A cache-busted reload usually fetches
// the new shell; if it does not, a second try clears the service worker
// itself, and a third failure stops and asks the person instead of looping.
if (browser && !dev) {
  // Explain the previous stale-chunk recovery (if any) before the boot noise,
  // and park it for the session_start event. Prod counterpart of the dev
  // breadcrumb above; the SW update reload reports itself the same way.
  printChunkRecoveryReloadBreadcrumb();

  // Every chunk a failed page needed fails at once, so one bad shell fires a
  // burst of preloadErrors. Only the first one on this page decides; the rest
  // would read the stamp it just wrote and escalate on the spot.
  let chunkRecoveryStarted = false;

  window.addEventListener("vite:preloadError", () => {
    // Vite turns a cancelled preload error into a fulfilled import whose value
    // is undefined. The page is already leaving, but app startup keeps running
    // long enough to destructure that missing module and emit a cascade of fake
    // state/initializer failures. Let the import reject so its caller stops;
    // the rejection listener below keeps the expected exit quiet.
    //
    // A link tap on a freshly loaded page is not a stale shell. WebKit and
    // Firefox cancel the page's in-flight lazy-chunk loads as soon as the
    // navigation starts, while this page's scripts still run, so the
    // cancelled imports land here. Recovering then would replace the link's
    // navigation with a reload of this same page (a visitor report: the first
    // "Open the app" tap reloaded the landing page; the second, with the
    // chunks cached, went through). The click flag is set before the loads
    // are cancelled, so a leaving page lets the navigation win.
    if (isPageLeaving()) return;
    // A 3D warm-up the visitor did not ask for failed (a stale deploy or a
    // dropped connection before any tap). It swallows its own rejection; a
    // reload here would be one the visitor never caused. Their tap's import
    // takes this path normally (viewer-3d-warmup-guard.ts).
    if (viewer3DWarmupOwnsPreloadErrors()) return;
    // An import nobody waits on (analytics after a file is handed over) does
    // not get to reload the page; see importWithoutRecovery in reload-hold.ts.
    if (preloadFailuresAreQuiet()) return;
    if (chunkRecoveryStarted) return;
    chunkRecoveryStarted = true;

    // A running video export holds reloads (reload-hold.ts): the recovery
    // waits for it to end and is then offered, not run, so neither the render
    // nor the finished file is thrown away. An offer the person lets pass
    // leaves the next failure free to recover on its own.
    reloadUnlessHeld(recoverFromStaleChunk, (recover) => {
      chunkRecoveryStarted = false;
      offerReload(() => {
        chunkRecoveryStarted = true;
        recover();
      });
    });
  });

  function recoverFromStaleChunk(): void {
    // Time-based steps, NOT cleared on boot: the old clear-on-load guard could
    // loop (fail → reload → boot clears guard → fail → reload …) when the SW
    // kept serving the same stale shell — one user logged 74 of these in a row.
    // Within a minute this allows one soft and one hard reload, then gives up.
    const step = claimChunkRecoveryStep();
    if (step === "give-up") {
      showChunkLoadFailureNotice();
      return;
    }
    markChunkRecoveryReload(step);
    if (step === "hard") {
      // The soft reload came back to the same dead chunk, so the worker is
      // still handing out an old shell. Drop it and its caches and boot
      // uncontrolled. Imported statically: this path cannot need a lazy chunk.
      void forceFreshReload();
      return;
    }
    // Cache-bust the navigation: a plain reload can re-serve the identical
    // SW-cached HTML shell with the same dead chunk hashes (same trick as the
    // dev SW-escape above). sw.js sends `?fresh=` navigations to the network
    // and never answers them with its cached shell.
    const url = new URL(window.location.href);
    url.searchParams.set("fresh", String(Date.now()));
    window.location.replace(url.toString());
  }

  // Report uncaught errors with their script location, full stack and route.
  // PostHog auto-captures these too, but minified ones such as
  // "e is not a function" reached it with no stack frames; this record keeps
  // file:line:column so a source-mapped build can name the function.
  window.addEventListener("error", (event) => {
    // Resource load failures (img, script, link) fire non-bubbling error
    // events that only reach window in the capture phase; this listener is
    // bubble-phase, so every event here is a script error.
    const pathname = window.location.pathname;
    Promise.all([
      import("#lib/shared/error/domain/window-error-report.js"),
      import("#lib/shared/error/services/error-telemetry-reporter.js"),
    ])
      .then(([{ buildWindowErrorReport }, { reportErrorTelemetry }]) => {
        const report = buildWindowErrorReport(event, pathname);
        if (report) reportErrorTelemetry(report, { skipPostHog: true });
      })
      .catch(() => {});
  });

  // Report unhandled promise rejections to error telemetry
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const message = reason?.message || String(reason) || "Unknown rejection";
    const stack = reason?.stack;

    if (message.includes("ResizeObserver loop")) {
      return;
    }

    const isModuleLoadFailure =
      message.includes("Failed to fetch dynamically imported module") ||
      // Safari's and Firefox's phrasings of the same stale-chunk failure the
      // vite:preloadError handler above already recovers from.
      message.includes("Importing a module script failed") ||
      message
        .toLowerCase()
        .includes("error loading dynamically imported module") ||
      message.includes("MIME type");
    if (isModuleLoadFailure) {
      event.preventDefault();
      return;
    }

    import("#lib/shared/error/services/error-telemetry-reporter.js")
      .then(({ reportErrorTelemetry }) => {
        reportErrorTelemetry(
          {
            message: `Unhandled rejection: ${message.slice(0, 200)}`,
            severity: "warning",
            context: {
              module: "global",
              action: "unhandledrejection",
              additionalData: {
                url: window.location.pathname,
                stack: stack?.slice(0, 1000),
              },
            },
            error: reason instanceof Error ? reason : undefined,
          },
          // PostHog capture_exceptions already auto-captures unhandled
          // rejections — mirroring here would double-count the $exception.
          { skipPostHog: true }
        );
      })
      .catch(() => {});
  });
}

// SvelteKit routes unexpected load/navigation errors here — they never reach
// window.onerror, so PostHog's auto-capture misses them without this hook.
// Since SvelteKit 3, errors thrown with `error(...)` arrive too; those are
// expected, not reported.
export const handleError: HandleClientError = ({ kind, error }) => {
  if (kind === "app") return;
  const status = kind === "framework" ? error.status : 500;
  const message = kind === "framework" ? error.message : "Internal Error";
  // The error page only says "Internal Error"; in dev, print what threw.
  if (dev) console.error("[handleError]", error);
  if (browser && !dev) {
    import("#lib/shared/error/services/error-telemetry-reporter.js")
      .then(({ reportErrorTelemetry }) => {
        reportErrorTelemetry({
          message: `Client error: ${message.slice(0, 200)}`,
          severity: "error",
          context: {
            module: "global",
            action: "handleError",
            additionalData: {
              url: window.location.pathname,
              status,
              stack: (error as Error)?.stack?.slice(0, 1000),
            },
          },
          error: error instanceof Error ? error : undefined,
        });
      })
      .catch(() => {});
  }
};

// Production: register the minimal hand-written service worker
// (The old "tka-sync-queue" Background Sync registration was deleted — the SW
// has no sync listener, so it was a no-op. Firestore's own persistence queue
// handles offline writes while a tab is open.)
export const init: ClientInit = async () => {
  // Existing home-screen installs still launch /create. Let the dev install
  // join review without redirecting the app embedded inside that review page.
  if (
    browser &&
    dev &&
    window.top === window &&
    window.location.hostname === "dev.tkaflowarts.com" &&
    ["/", "/create", "/create/"].includes(window.location.pathname) &&
    !window.location.search &&
    !window.location.hash &&
    isRunningAsStandalone()
  ) {
    window.location.replace("/review");
    await new Promise<void>(() => {});
    return;
  }

  if (
    !browser ||
    dev ||
    Capacitor.isNativePlatform() ||
    // Tauri desktop: updates are owned by the Tauri updater, and a SW caching
    // the embedded bundle would keep serving it after the binary updates.
    // DesktopInitializer tears down workers left by older desktop builds.
    "__TAURI_INTERNALS__" in window ||
    !("serviceWorker" in navigator)
  ) {
    return;
  }

  try {
    // SvelteKit waits for this hook before hydrating, so a first visit must
    // not wait here for the worker to download and install; only an update
    // that was already waiting holds startup.
    const startup = await prepareSwBeforeStart({
      register: () =>
        navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        }),
      // A takeover that lands later (a startup activation that outlasted its
      // wait) must not reload over a running export. The marker is written
      // only when the reload really happens, so an offer let pass does not
      // report one on the next boot.
      markReload: () => {},
      reload: () =>
        reloadUnlessHeld(() => {
          markSwUpdateReload();
          location.reload();
        }, offerReload),
      isPageCurrent: pageRunsLiveDeploy,
      onRecord: recordUpdateNotice,
      onUpdateReady: (apply) => {
        void (async () => {
          const words = await updateWords();
          // A deploy that carries a published release says so; anything else,
          // or a failed lookup, keeps the plain wording.
          const message =
            await import("#lib/shared/offline/services/update-ready-copy.js")
              .then(({ updateReadyMessage }) =>
                updateReadyMessage(
                  __APP_VERSION__,
                  async () => {
                    const { getLatestVersion } =
                      await import("#lib/shared/feedback/services/version-service.js");
                    return getLatestVersion();
                  },
                  undefined,
                  words
                )
              )
              .catch(() => words.generic);
          showToast({
            message,
            type: "info",
            duration: UPDATE_ACTION_TOAST_MS,
            action: { label: words.reload, onClick: apply },
          });
        })();
      },
    });
    if (startup === "reloading") {
      // Keep SvelteKit from hydrating the old app while navigation switches to
      // the newly activated worker.
      await new Promise<void>(() => {});
      return;
    }
  } catch (err) {
    console.error("[SW] Registration failed:", err);
  }

  // Ask the browser to exempt our storage (Cache Storage + IndexedDB, the
  // whole offline kit) from best-effort eviction. Denials are fine: installed
  // PWAs and engaged origins usually get it, and everything self-heals on the
  // next online visit anyway.
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
};
