import { describe, expect, it } from "vitest";
import { holdBackgroundBehindBootScreen } from "./background-boot-hold";

function rig(opts: { covers?: boolean; ready?: boolean } = {}) {
  const state = { covers: opts.covers ?? true, ready: opts.ready ?? false, held: false, holds: 0, releases: 0 };
  let frames: Array<() => void> = [];
  let leave: (() => void) | null = null;
  const cancel = holdBackgroundBehindBootScreen({
    isReady: () => state.ready,
    covers: () => state.covers,
    runAfter: (go) => {
      leave = go;
      return () => { leave = null; };
    },
    hold: () => { state.held = true; state.holds += 1; },
    release: () => { state.held = false; state.releases += 1; },
    frame: (cb) => { frames.push(cb); return frames.length; },
    cancelFrame: () => { frames = []; },
  });
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const due = frames;
      frames = [];
      due.forEach((cb) => cb());
    }
  };
  return { state, tick, cancel, leave: () => leave?.() };
}

describe("holdBackgroundBehindBootScreen", () => {
  it("does nothing when no boot screen covers the page", () => {
    const r = rig({ covers: false, ready: true });
    r.tick(5);
    expect(r.state.holds).toBe(0);
  });

  it("holds only after the background is ready and has had a frame to paint", () => {
    const r = rig();
    r.tick(3);
    expect(r.state.held).toBe(false);
    r.state.ready = true;
    r.tick(1);
    expect(r.state.held).toBe(false);
    r.tick(1);
    expect(r.state.held).toBe(true);
  });

  it("lets go when the boot screen starts to leave", () => {
    const r = rig({ ready: true });
    r.tick(2);
    expect(r.state.held).toBe(true);
    r.leave();
    expect(r.state.held).toBe(false);
    expect(r.state.releases).toBe(1);
  });

  it("never holds when the screen leaves before the background is ready", () => {
    const r = rig();
    r.leave();
    r.state.ready = true;
    r.tick(5);
    expect(r.state.holds).toBe(0);
    expect(r.state.releases).toBe(0);
  });

  it("releases once on cancel, even after the screen has left", () => {
    const r = rig({ ready: true });
    r.tick(2);
    r.cancel();
    r.leave();
    r.cancel();
    expect(r.state.releases).toBe(1);
  });
});
