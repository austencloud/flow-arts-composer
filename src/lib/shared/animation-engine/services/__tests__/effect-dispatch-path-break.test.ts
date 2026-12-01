import { describe, expect, it, vi } from "vitest";
import {
  EFFECT_DISPATCH_REGISTRY,
  type EffectDispatchContext,
  type EffectRenderer,
} from "../effect-dispatch-registry";

function run(effect: "animal" | "bloom", over: Partial<EffectDispatchContext>) {
  const entry = EFFECT_DISPATCH_REGISTRY.find((e) => e.effect === effect)!;
  const renderFrame = vi.fn();
  const renderer = { renderFrame } as unknown as EffectRenderer;
  const ctx = {
    loopDetectedThisFrame: false,
    isSeamlesslyLoopable: false,
    pathBreakThisFrame: false,
    ...over,
  } as EffectDispatchContext;
  entry.render(renderer, {}, [], 0.016, ctx);
  return renderFrame.mock.calls[0]!;
}

describe("effect dispatch path break", () => {
  it("tells Animal about a path break apart from a loop seam", () => {
    const broken = run("animal", { pathBreakThisFrame: true });
    expect(broken[3]).toBe(false);
    expect(broken[4]).toBe(true);
    expect(run("animal", {})[4]).toBe(false);
    const seam = run("animal", { loopDetectedThisFrame: true, isSeamlesslyLoopable: true });
    expect(seam[3]).toBe(true);
    expect(seam[4]).toBe(false);
  });
  it("tells Bloom about a path break", () => {
    expect(run("bloom", { pathBreakThisFrame: true })[3]).toBe(true);
    expect(run("bloom", {})[3]).toBe(false);
  });
});
