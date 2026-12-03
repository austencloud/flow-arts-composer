/**
 * Holds the app's own automatic reloads while work that a reload would destroy
 * is running or waiting: a video export, and then the finished file until the
 * person dismisses it or leaves the export surface.
 *
 * The app reloads itself in two places: the stale-chunk recovery in
 * hooks.client.ts and the service worker takeover in sw-update-manager.ts.
 * Either one landing mid-export throws the render away, and on a finished
 * export it throws away the file before it is saved. While a hold is open
 * those reloads wait; when the last hold closes, the reload is offered (the
 * caller's `offer`) rather than run.
 *
 * This cannot stop the browser itself from reloading the page (iOS ends a
 * page that uses too much memory and reloads it); it only covers reloads this
 * app starts.
 */

let openHolds = 0;
const afterRelease: Array<() => void> = [];

export interface ReloadHoldOptions {
  /**
   * Closes the hold on its own after this long, for holds whose end depends on
   * the person (a finished file waiting for Save). A hold the code forgets to
   * close then cannot block every later recovery for the rest of the visit.
   */
  maxMs?: number;
}

/** Opens a hold. Call the returned function once the work ends; extra calls do nothing. */
export function holdAutomaticReloads(
  options: ReloadHoldOptions = {}
): () => void {
  openHolds++;
  let released = false;
  let backstop: ReturnType<typeof setTimeout> | null = null;
  const release = () => {
    if (released) return;
    released = true;
    if (backstop !== null) clearTimeout(backstop);
    openHolds--;
    if (openHolds > 0) return;
    const queued = afterRelease.splice(0);
    for (const task of queued) {
      try {
        task();
      } catch (error) {
        console.error("[reload-hold] deferred reload failed:", error);
      }
    }
  };
  if (options.maxMs !== undefined)
    backstop = setTimeout(release, options.maxMs);
  return release;
}

export function automaticReloadsHeld(): boolean {
  return openHolds > 0;
}

/**
 * Runs `reload` now when nothing holds reloads. Otherwise waits for the last
 * hold to close and then calls `offer(reload)` once, however many reloads
 * asked in the meantime.
 */
export function reloadUnlessHeld(
  reload: () => void,
  offer: (reload: () => void) => void
): void {
  if (openHolds === 0) {
    reload();
    return;
  }
  // Several reload requests during one export become one offer.
  afterRelease.length = 0;
  afterRelease.push(() => offer(reload));
}

let quietImports = 0;

/**
 * Runs an import nobody is waiting on (analytics after a delivery, say) so
 * that its failure does not start the stale-chunk recovery. Vite raises
 * `vite:preloadError` before the caller's own `.catch` runs, and the recovery
 * reloads the page, which would throw away whatever the person just made for
 * a chunk that only fed a counter. While such an import is pending, preload
 * errors are left alone; the import still rejects for its caller.
 */
export async function importWithoutRecovery<T>(
  load: () => Promise<T>
): Promise<T> {
  quietImports++;
  try {
    return await load();
  } finally {
    quietImports--;
  }
}

/** True while an {@link importWithoutRecovery} import is pending. */
export function preloadFailuresAreQuiet(): boolean {
  return quietImports > 0;
}
