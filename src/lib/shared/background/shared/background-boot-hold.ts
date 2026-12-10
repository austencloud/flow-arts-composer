/**
 * Holds the animated background still while the boot screen covers the page.
 *
 * The boot screen (#app-loading in app.html) is opaque and sits over the
 * whole page, so every background frame painted under it is unseen. On a
 * first visit at mid-range phone speed the cosmic background's frame loop was
 * the largest single job in the processor profile of opening Create: about
 * 5 s of script over the visit, plus its canvas drawing, all of it competing
 * with the app setting itself up behind the screen (measured 2026-12-07 on d2,
 * scripts/startup-measure.ps1 -CpuProfile).
 *
 * The hold waits for the background to be ready and to paint one frame, so a
 * picture is already on the canvas when the screen fades. It does not stop
 * the setup itself: a frozen controller defers setBackground, and doing that
 * work as the screen leaves would move the cost onto the first moment the page
 * is seen. The hold lets go as soon as the screen starts to leave.
 */
export interface BackgroundBootHoldDeps {
  /** True once the background is mounted and its systems are set up. */
  isReady: () => boolean;
  /** True while the boot screen covers the page. */
  covers: () => boolean;
  /** Calls `go` once the boot screen starts to leave; returns a cancel. */
  runAfter: (go: () => void) => () => void;
  hold: () => void;
  release: () => void;
  frame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
}

export const BOOT_SCREEN_HOLD_KEY = "background-host:boot-screen";

export function holdBackgroundBehindBootScreen(
  deps: BackgroundBootHoldDeps
): () => void {
  if (!deps.covers()) return () => {};

  let held = false;
  let done = false;
  let frameId: number | null = null;

  const finish = (): void => {
    if (done) return;
    done = true;
    if (frameId !== null) deps.cancelFrame(frameId);
    frameId = null;
    if (held) deps.release();
    held = false;
  };

  // Wait for a ready background, then one more frame so it has painted.
  let readyFrames = 0;
  const check = (): void => {
    frameId = null;
    if (done) return;
    if (deps.isReady()) readyFrames += 1;
    if (readyFrames >= 2) {
      held = true;
      deps.hold();
      return;
    }
    frameId = deps.frame(check);
  };
  frameId = deps.frame(check);

  const cancelAfter = deps.runAfter(finish);
  return () => {
    cancelAfter();
    finish();
  };
}
