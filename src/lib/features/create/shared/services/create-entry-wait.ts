/**
 * A tap on a method card that beats its workspace's code waits on the board.
 *
 * Generate's entry lifts the card's own button and lets it ride to the real
 * one. Lifted before the workspace's code was in, it drifted, small, over an
 * empty board for as long as the code took to arrive: over a second after a
 * deploy, longer on a slow connection. Loading ahead of the tap already
 * existed (`warmInIdleSequence`), but a tap right after the board opens can
 * beat it, and loading earlier would cost the board's opening its frames.
 *
 * So the entry does not start until the code is in. Until then the card stays
 * pressed and its dice turns in place, and the entry then plays as it always
 * has. The latest tap wins, leaving the board cancels the wait, and after
 * `capMs` the entry starts anyway, as a backstop.
 */

export interface CreateEntryWaitOptions {
  isWarm(methodId: string): boolean;
  /** Loads what the method's workspace needs; settles when it is in or failed. */
  warm(methodId: string): Promise<unknown>;
  /** The longest a tap waits before the entry starts anyway. */
  capMs: number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface CreateEntryWait {
  /** The method a tap is waiting on, if any. */
  readonly waitingFor: string | null;
  /**
   * Runs `go` now when the method's code is in. Otherwise waits for it, or
   * for the cap, and returns true. A wait already running is dropped.
   */
  request(methodId: string, go: () => void): boolean;
  /** Drops the wait; its `go` never runs. */
  cancel(): void;
}

export function createEntryWait({
  isWarm,
  warm,
  capMs,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
}: CreateEntryWaitOptions): CreateEntryWait {
  let pending: { methodId: string; timer: unknown; go: () => void } | null =
    null;

  function cancel(): void {
    if (!pending) return;
    clearTimer(pending.timer);
    pending = null;
  }

  return {
    get waitingFor() {
      return pending?.methodId ?? null;
    },
    request(methodId, go) {
      cancel();
      if (isWarm(methodId)) {
        go();
        return false;
      }
      const wait = { methodId, timer: null as unknown, go };
      const fire = (): void => {
        if (pending !== wait) return;
        cancel();
        wait.go();
      };
      pending = wait;
      wait.timer = setTimer(fire, capMs);
      void warm(methodId).then(fire, fire);
      return true;
    },
    cancel,
  };
}
