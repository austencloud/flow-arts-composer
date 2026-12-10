/**
 * Service-worker update manager.
 *
 * Detects when a new SW has installed and is WAITING (a new deploy), prompts
 * the caller via an injected callback, applies the update on request, and
 * reloads the page exactly once when the new worker takes control.
 *
 * UI-agnostic by design: the prompt is a callback, so this is unit-testable
 * against a fake ServiceWorkerRegistration and never imports a component.
 * Wired in src/hooks.client.ts (production registration only).
 */

/**
 * What happened to one update, for the visitor numbers. "shown": the notice
 * appeared. "quiet-switch": the page already ran the new deploy, so the new
 * worker was switched in without a notice. "reload-tapped": the person tapped
 * Reload; `waiting` says whether a worker was there to switch in.
 */
export type UpdateNoticeEvent =
  | { kind: "shown" }
  | { kind: "quiet-switch" }
  | { kind: "reload-tapped"; waiting: boolean };

/**
 * True when the open page already runs the newest deploy, false when it does
 * not, null when that cannot be told (offline, a failed lookup).
 */
export type PageCurrentCheck = () => Promise<boolean | null>;

/** How long Reload waits for the new worker to take over before reloading anyway. */
export const APPLY_TAKEOVER_TIMEOUT_MS = 3_000;

export interface SwUpdateManagerDeps {
  /** The app worker's registration, from getRegistration() or register(). */
  registration: ServiceWorkerRegistration;
  /** Defaults to navigator.serviceWorker. Injectable for tests. */
  serviceWorker?: ServiceWorkerContainer;
  /**
   * Called once when an update is ready. Receives `apply`, which activates the
   * waiting worker (posts SKIP_WAITING). The caller shows UI and calls `apply`
   * when the user opts in.
   */
  onUpdateReady: (apply: () => void) => void;
  /** Defaults to a full-page reload. Injectable for tests. */
  reload?: () => void;
  /** Records that the next boot came from an accepted SW update. */
  markReload?: () => void;
  /** A startup path already posted SKIP_WAITING and is awaiting takeover. */
  activationAlreadyRequested?: boolean;
  /**
   * Asked before the notice shows. Since every deploy installs a new worker
   * (stamp-service-worker.js), most returning visits load the new page from
   * the network and then see the new worker install a few seconds in; a
   * Reload there would change nothing. When this says the page is already
   * current, the worker is switched in quietly and no notice shows.
   */
  isPageCurrent?: PageCurrentCheck;
  /** Told about every notice, quiet switch and Reload tap. */
  onRecord?: (event: UpdateNoticeEvent) => void;
}

export interface StartupSwUpdateDeps {
  registration: ServiceWorkerRegistration;
  serviceWorker?: ServiceWorkerContainer;
  reload?: () => void;
  markReload?: () => void;
  timeoutMs?: number;
}

export type StartupSwUpdateResult = "none" | "reloading" | "deferred";

export interface SwStartupDeps {
  /** Registers the app worker; the caller owns its script URL and options. */
  register: () => Promise<ServiceWorkerRegistration>;
  onUpdateReady: (apply: () => void) => void;
  serviceWorker?: ServiceWorkerContainer;
  /** Defaults to once the window load event has fired. Injectable for tests. */
  afterPageLoad?: (task: () => void) => void;
  reload?: () => void;
  markReload?: () => void;
  timeoutMs?: number;
  isPageCurrent?: PageCurrentCheck;
  onRecord?: (event: UpdateNoticeEvent) => void;
}

export type SwStartupResult = "start" | "reloading";

export const SW_UPDATE_RELOAD_MARKER_KEY = "tka-sw-update-reload";

export function markSwUpdateReload(
  storage: Storage | null = typeof sessionStorage === "undefined"
    ? null
    : sessionStorage
): void {
  try {
    storage?.setItem(SW_UPDATE_RELOAD_MARKER_KEY, String(Date.now()));
  } catch {
    // A denied sessionStorage write must never prevent an accepted update.
  }
}

export function consumeSwUpdateReloadMarker(
  storage: Storage | null = typeof sessionStorage === "undefined"
    ? null
    : sessionStorage,
  now = Date.now()
): { occurred: boolean; ageMs: number | null } {
  try {
    const raw = storage?.getItem(SW_UPDATE_RELOAD_MARKER_KEY) ?? null;
    storage?.removeItem(SW_UPDATE_RELOAD_MARKER_KEY);
    if (raw === null) return { occurred: false, ageMs: null };
    const recordedAt = Number(raw);
    return {
      occurred: true,
      ageMs: Number.isFinite(recordedAt) ? Math.max(0, now - recordedAt) : null,
    };
  } catch {
    return { occurred: false, ageMs: null };
  }
}

/**
 * Activates a worker that was already waiting when this page began loading.
 * The caller runs this from SvelteKit's client init hook, before hydration, so
 * an old deploy never reaches the visible application just to show a toast.
 */
export async function applyWaitingSwUpdateBeforeStart(
  deps: StartupSwUpdateDeps
): Promise<StartupSwUpdateResult> {
  const container = deps.serviceWorker ?? navigator.serviceWorker;
  const waiting = deps.registration.waiting;
  if (!waiting || !container.controller) return "none";

  const reload = deps.reload ?? (() => location.reload());
  const markReload = deps.markReload ?? markSwUpdateReload;
  const timeoutMs = deps.timeoutMs ?? 2_500;

  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      container.removeEventListener("controllerchange", onControllerChange);
      clearTimeout(timeoutId);
    };

    const finish = (result: StartupSwUpdateResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onControllerChange = () => {
      finish("reloading");
      markReload();
      reload();
    };

    const timeoutId = setTimeout(() => finish("deferred"), timeoutMs);
    container.addEventListener("controllerchange", onControllerChange);

    try {
      waiting.postMessage({ type: "SKIP_WAITING" });
    } catch {
      finish("deferred");
    }
  });
}

/**
 * Wire update detection for a registration. Returns a disposer that removes
 * all listeners (rarely needed — the app lives for the tab's lifetime).
 */
export function createSwUpdateManager(deps: SwUpdateManagerDeps): () => void {
  const { registration, onUpdateReady } = deps;
  const container = deps.serviceWorker ?? navigator.serviceWorker;
  const reload = deps.reload ?? (() => location.reload());
  const markReload = deps.markReload ?? markSwUpdateReload;

  const record = (event: UpdateNoticeEvent) => {
    try {
      deps.onRecord?.(event);
    } catch {
      // Recording is an observer; it never stands between a person and Reload.
    }
  };

  let notified = false;
  let activationRequested = deps.activationAlreadyRequested ?? false;
  let refreshing = false;
  let takeoverFallback: ReturnType<typeof setTimeout> | null = null;
  const installingListeners = new Map<ServiceWorker, () => void>();

  const reloadOnce = () => {
    if (refreshing) return;
    refreshing = true;
    if (takeoverFallback !== null) clearTimeout(takeoverFallback);
    markReload();
    reload();
  };

  // Reload always reloads. With a worker waiting, it is switched in and the
  // takeover reloads the page; if the takeover never comes (the worker was
  // dropped, or iOS lost it), the page reloads anyway. With no worker waiting
  // (it already took over, or was discarded), a plain reload still fetches
  // the newest page: the network comes first for page loads.
  const apply = () => {
    const waiting = registration.waiting;
    record({ kind: "reload-tapped", waiting: Boolean(waiting) });
    if (!waiting) {
      reloadOnce();
      return;
    }
    activationRequested = true;
    try {
      waiting.postMessage({ type: "SKIP_WAITING" });
    } catch {
      reloadOnce();
      return;
    }
    takeoverFallback = setTimeout(reloadOnce, APPLY_TAKEOVER_TIMEOUT_MS);
  };

  const show = () => {
    record({ kind: "shown" });
    onUpdateReady(apply);
  };

  // The page already runs the new deploy: switch the worker in without a
  // reload (activationRequested stays false, so the takeover does not reload)
  // and stay ready to notify for a later deploy in this same tab.
  const switchQuietly = () => {
    const waiting = registration.waiting;
    if (!waiting) {
      notified = false;
      return;
    }
    try {
      waiting.postMessage({ type: "SKIP_WAITING" });
    } catch {
      show();
      return;
    }
    record({ kind: "quiet-switch" });
    notified = false;
  };

  const notify = () => {
    if (notified) return;
    notified = true;
    const check = deps.isPageCurrent;
    if (!check) {
      show();
      return;
    }
    check().then(
      (current) => (current === true ? switchQuietly() : show()),
      () => show()
    );
  };

  // Case A: a worker is already waiting when we wire up (installed on a prior
  // page view). A waiting worker only exists when one already controls the
  // page, so this is always a genuine update.
  if (registration.waiting && container.controller) {
    notify();
  }

  // Case B: a new worker begins installing now. Fire only once it reaches
  // "installed" AND a controller already exists — otherwise it is the very
  // first install, which should activate silently with no reload prompt.
  const watchInstalling = (installing: ServiceWorker | null) => {
    if (!installing) return;
    if (installingListeners.has(installing)) return;
    const onStateChange = () => {
      if (installing.state === "installed" && container.controller) {
        notify();
      }
    };
    installingListeners.set(installing, onStateChange);
    installing.addEventListener("statechange", onStateChange);
    onStateChange();
  };
  const onUpdateFound = () => watchInstalling(registration.installing);
  registration.addEventListener("updatefound", onUpdateFound);
  // register() can discover an update before the caller receives the
  // registration promise. Do not miss an install already in progress.
  watchInstalling(registration.installing);

  // A controllerchange also fires when the very first worker calls
  // clients.claim(). Reload only after this manager explicitly requested a
  // waiting update's activation; otherwise a first-time visitor gets bounced
  // back through the route's loading screen after the page has already opened.
  const onControllerChange = () => {
    if (!activationRequested) return;
    reloadOnce();
  };
  container.addEventListener("controllerchange", onControllerChange);

  // A long-lived tab discovers a new deploy when it regains focus. Cheap, no
  // timer to leak. update() rejections are non-fatal (offline, etc.).
  const onVisibility = () => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "visible"
    ) {
      registration.update().catch(() => {});
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }

  return () => {
    registration.removeEventListener("updatefound", onUpdateFound);
    for (const [worker, listener] of installingListeners) {
      worker.removeEventListener("statechange", listener);
    }
    installingListeners.clear();
    container.removeEventListener("controllerchange", onControllerChange);
    if (takeoverFallback !== null) clearTimeout(takeoverFallback);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
  };
}

/**
 * Runs in SvelteKit's client init hook, which SvelteKit waits on before it
 * hydrates the page, so only one job belongs here: moving a returning visitor
 * onto an update that was already waiting (applyWaitingSwUpdateBeforeStart).
 * A local registration lookup says whether there is one.
 *
 * Registering waits until the page has loaded. On a first visit, register()
 * downloads and runs the worker script before it resolves, and the install
 * that follows downloads the app shell, its boot chunks and a few hundred
 * pictograph SVGs, all competing with the page the visitor is waiting for.
 */
export async function prepareSwBeforeStart(
  deps: SwStartupDeps
): Promise<SwStartupResult> {
  const container = deps.serviceWorker ?? navigator.serviceWorker;
  const afterPageLoad = deps.afterPageLoad ?? runAfterPageLoad;
  const watchForUpdates = (
    registration: ServiceWorkerRegistration,
    activationAlreadyRequested: boolean
  ) =>
    createSwUpdateManager({
      registration,
      serviceWorker: container,
      onUpdateReady: deps.onUpdateReady,
      reload: deps.reload,
      markReload: deps.markReload,
      activationAlreadyRequested,
      isPageCurrent: deps.isPageCurrent,
      onRecord: deps.onRecord,
    });

  const existing = await container.getRegistration("/");
  if (existing) {
    const startupUpdate = await applyWaitingSwUpdateBeforeStart({
      registration: existing,
      serviceWorker: container,
      reload: deps.reload,
      markReload: deps.markReload,
      timeoutMs: deps.timeoutMs,
    });
    if (startupUpdate === "reloading") return "reloading";
    watchForUpdates(existing, startupUpdate === "deferred");
  }

  // Returning visitors register too: it moves an older registration onto the
  // current script and options, and does nothing when those already match.
  afterPageLoad(() => {
    deps.register().then(
      (registration) => {
        // Same registration, same object: a returning visit is already watched.
        if (registration !== existing) watchForUpdates(registration, false);
      },
      (err) => console.error("[SW] Registration failed:", err)
    );
  });
  return "start";
}

function runAfterPageLoad(task: () => void): void {
  if (document.readyState === "complete") {
    task();
  } else {
    window.addEventListener("load", () => task(), { once: true });
  }
}
