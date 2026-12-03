import { describe, expect, it, vi } from "vitest";
import {
  automaticReloadsHeld,
  holdAutomaticReloads,
  importWithoutRecovery,
  preloadFailuresAreQuiet,
  reloadUnlessHeld,
} from "./reload-hold";

describe("reload hold", () => {
  it("reloads at once when nothing is running", () => {
    const reload = vi.fn();
    const offer = vi.fn();
    reloadUnlessHeld(reload, offer);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(offer).not.toHaveBeenCalled();
  });

  it("turns reloads asked for during a hold into one offer after the last release", () => {
    const releaseA = holdAutomaticReloads();
    const releaseB = holdAutomaticReloads();
    const reload = vi.fn();
    const offer = vi.fn();

    reloadUnlessHeld(reload, offer);
    reloadUnlessHeld(reload, offer);
    expect(reload).not.toHaveBeenCalled();

    releaseA();
    releaseA(); // a second release of the same hold changes nothing
    expect(automaticReloadsHeld()).toBe(true);
    expect(offer).not.toHaveBeenCalled();

    releaseB();
    expect(automaticReloadsHeld()).toBe(false);
    expect(offer).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();

    offer.mock.calls[0]?.[0]();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("closes a forgotten hold after its longest wait", () => {
    vi.useFakeTimers();
    try {
      const release = holdAutomaticReloads({ maxMs: 1000 });
      const offer = vi.fn();
      reloadUnlessHeld(vi.fn(), offer);

      vi.advanceTimersByTime(999);
      expect(automaticReloadsHeld()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(automaticReloadsHeld()).toBe(false);
      expect(offer).toHaveBeenCalledTimes(1);

      release(); // the owner's late release changes nothing
      expect(automaticReloadsHeld()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("imports that may not reload the page", () => {
  it("keep preload failures quiet only while they are pending", async () => {
    let fail!: (error: Error) => void;
    const pending = importWithoutRecovery(
      () => new Promise<never>((_, reject) => (fail = reject))
    );
    expect(preloadFailuresAreQuiet()).toBe(true);

    fail(new TypeError("Importing a module script failed."));
    await expect(pending).rejects.toThrow("Importing a module script failed.");
    expect(preloadFailuresAreQuiet()).toBe(false);
  });
});
