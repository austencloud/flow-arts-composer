// @vitest-environment jsdom
//
// Inside Instagram's or Facebook's browser the install card used to rise four
// seconds after a first sequence, over its Play button, in a browser that
// cannot install anything. There it now waits until the sequence has been
// played and the player is closed or paused. Everywhere else it is unchanged.
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCreate } from "./install-after-play-fakes.svelte";

const h = vi.hoisted(() => ({ inApp: false, offer: vi.fn() }));

vi.mock("#lib/shared/pwa/install-nudge-state.svelte.js", () => ({
  installNudge: { offer: h.offer, waitsForPlay: () => h.inApp },
}));
vi.mock("#lib/shared/guest-note/guest-note-state.svelte.js", () => ({
  guestNote: { offer: () => false },
}));
vi.mock("#lib/shared/auth/state/auth-drawer-state.svelte.js", () => ({
  authDrawerState: { open: false },
}));
vi.mock("#lib/shared/navigation/state/navigation-state.svelte.js", () => ({
  navigationState: { activeTab: "generate" },
}));
vi.mock("#lib/shared/mobile/get-pwa-engagement-tracker.js", () => ({
  getPWAEngagementTracker: () => {
    throw new Error("not in this test");
  },
}));

import { createPWAEngagementEffect } from "#lib/features/create/shared/state/managers/pwa-engagement-manager.svelte.js";

let stop: (() => void) | null = null;
const wait = async (ms: number) => {
  flushSync();
  await vi.advanceTimersByTimeAsync(ms);
};
const tap = () => window.dispatchEvent(new Event("pointerdown"));

/** Create opened on an empty tool, then a sequence made by hand. */
async function makeASequence() {
  const create = fakeCreate();
  stop = createPWAEngagementEffect({
    CreateModuleState: create.createState as never,
    panelState: create.panelState,
  });
  flushSync();
  await wait(3000); // past the restore window
  create.make("first");
  flushSync();
  return create;
}

beforeEach(() => {
  vi.useFakeTimers();
  h.offer.mockClear();
  h.inApp = false;
});
afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
});

describe("install card after a first sequence", () => {
  it("in Safari, Chrome and the rest, rises after four quiet seconds as before", async () => {
    await makeASequence();
    await wait(3900);
    expect(h.offer).not.toHaveBeenCalled();
    await wait(200);
    expect(h.offer).toHaveBeenCalledOnce();
    expect(h.offer).toHaveBeenCalledWith("first_sequence");
  });

  describe("inside an app's browser", () => {
    beforeEach(() => (h.inApp = true));

    it("waits for a play, never rises while it plays, and comes once the player closes", async () => {
      const create = await makeASequence();
      await wait(15_000);
      expect(h.offer).not.toHaveBeenCalled();

      tap();
      create.play();
      await wait(1000);
      create.ready();
      await wait(20_000);
      expect(h.offer).not.toHaveBeenCalled();

      tap();
      create.close();
      await wait(3900);
      expect(h.offer).not.toHaveBeenCalled();
      await wait(200);
      expect(h.offer).toHaveBeenCalledOnce();
    });

    it("counts a paused player as stopped", async () => {
      const create = await makeASequence();
      create.play();
      create.ready();
      await wait(8000);
      expect(h.offer).not.toHaveBeenCalled();
      tap();
      create.pause();
      await wait(4100);
      expect(h.offer).toHaveBeenCalledOnce();
    });

    it("stays away while the sequence plays on in the full viewer", async () => {
      const create = await makeASequence();
      create.play();
      create.ready();
      create.toViewer();
      await wait(30_000);
      expect(h.offer).not.toHaveBeenCalled();
    });

    it("offers nothing to someone who never plays", async () => {
      await makeASequence();
      await wait(120_000);
      expect(h.offer).not.toHaveBeenCalled();
    });
  });
});
