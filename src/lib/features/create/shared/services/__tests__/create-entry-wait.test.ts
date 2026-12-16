import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEntryWait } from "../create-entry-wait";

const CAP = 4000;

function setup(warmNow: string[] = []) {
  const warm = new Set(warmNow);
  const pending = new Map<string, () => void>();
  const wait = createEntryWait({
    isWarm: (id) => warm.has(id),
    warm: (id) =>
      new Promise<void>((resolve) => {
        pending.set(id, () => {
          warm.add(id);
          resolve();
        });
      }),
    capMs: CAP,
  });
  return { wait, land: (id: string) => pending.get(id)?.() };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createEntryWait", () => {
  it("goes at once when the code is already in", () => {
    const { wait } = setup(["generate"]);
    const go = vi.fn();
    expect(wait.request("generate", go)).toBe(false);
    expect(go).toHaveBeenCalledTimes(1);
    expect(wait.waitingFor).toBeNull();
  });

  it("goes only once the code lands", async () => {
    const { wait, land } = setup();
    const go = vi.fn();
    expect(wait.request("generate", go)).toBe(true);
    expect(wait.waitingFor).toBe("generate");
    await vi.advanceTimersByTimeAsync(1000);
    expect(go).not.toHaveBeenCalled();
    land("generate");
    await vi.advanceTimersByTimeAsync(0);
    expect(go).toHaveBeenCalledTimes(1);
    // The cap that follows does not send it again.
    await vi.advanceTimersByTimeAsync(CAP);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("lets the latest tap win", async () => {
    const { wait, land } = setup();
    const first = vi.fn();
    const second = vi.fn();
    wait.request("generate", first);
    wait.request("assemble", second);
    land("generate");
    await vi.advanceTimersByTimeAsync(CAP);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("drops the wait when the board is left", async () => {
    const { wait, land } = setup();
    const go = vi.fn();
    wait.request("generate", go);
    wait.cancel();
    land("generate");
    await vi.advanceTimersByTimeAsync(CAP);
    expect(go).not.toHaveBeenCalled();
    expect(wait.waitingFor).toBeNull();
  });

  it("goes anyway at the cap when the code never lands", async () => {
    const { wait } = setup();
    const go = vi.fn();
    wait.request("generate", go);
    await vi.advanceTimersByTimeAsync(CAP - 1);
    expect(go).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
