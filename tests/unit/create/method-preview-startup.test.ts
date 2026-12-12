/**
 * How Create's board starts its previews behind the opening screen
 * (docs/superpowers/specs/2026-12-09-create-stills-design.md): with stills,
 * the screen waits only for the stills and the scenes load one at a time
 * after it lifts; without, it waits for every scene, as before.
 */
import { describe, expect, it, vi } from "vitest";
import { createMethodPreviewStartup } from "#lib/features/create/shared/state/method-preview-startup.svelte.js";
import type { MethodPreviewStill } from "#lib/features/create/shared/components/method-previews/method-preview-stills.js";

const ORDER = ["construct", "generate", "assemble"];

function still(id: string): MethodPreviewStill {
  return { src: `/images/create-stills/${id}.webp`, width: 160, height: 60 };
}

const ALL_STILLS = Object.fromEntries(ORDER.map((id) => [id, still(id)]));

function setup(
  overrides: {
    covered?: boolean;
    stills?: Record<string, MethodPreviewStill> | null;
  } = {}
) {
  const release = vi.fn();
  const hold = vi.fn(() => release);
  const warm = vi.fn();
  const marks: string[] = [];
  const decodes = new Map<string, (ok: boolean) => void>();
  let lift: (() => void) | null = null;
  const yields: Array<() => void> = [];
  const startup = createMethodPreviewStartup({
    order: () => ORDER,
    covered: () => overrides.covered ?? true,
    hold,
    chooseStills: () =>
      overrides.stills === undefined ? ALL_STILLS : overrides.stills,
    decode: (src) => new Promise((resolve) => decodes.set(src, resolve)),
    warm,
    afterLift: (go) => {
      lift = go;
      return () => {
        lift = null;
      };
    },
    yieldToMain: () => new Promise((resolve) => yields.push(resolve)),
    mark: (name) => marks.push(name),
  });
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  /** Lets every pending yield go, a round at a time. */
  const runYields = async () => {
    await flush();
    while (yields.length) {
      yields.shift()!();
      await flush();
    }
  };
  return {
    startup,
    hold,
    release,
    warm,
    marks,
    decodes,
    lift: () => lift?.(),
    flush,
    runYields,
    loading: () => ORDER.filter((id) => startup.mayLoad(id)),
  };
}

describe("Create board previews behind the opening screen", () => {
  it("without stills, holds until every scene is in and loads them all at once", async () => {
    const t = setup({ stills: null });
    t.startup.open();
    expect(t.startup.mode).toBe("scenes");
    expect(t.hold).toHaveBeenCalledTimes(1);
    expect(t.warm).toHaveBeenCalledWith(ORDER);
    expect(t.loading()).toEqual(ORDER);
    expect(t.startup.stillFor("construct")).toBeNull();
    t.startup.settle("construct");
    t.startup.settle("generate");
    expect(t.release).not.toHaveBeenCalled();
    t.startup.settle("assemble");
    expect(t.release).toHaveBeenCalledTimes(1);
  });

  it("opened with no screen covering the page, holds nothing and loads every scene", () => {
    const t = setup({ covered: false });
    t.startup.open();
    expect(t.startup.mode).toBe("scenes");
    expect(t.hold).not.toHaveBeenCalled();
    expect(t.warm).not.toHaveBeenCalled();
    expect(t.loading()).toEqual(ORDER);
  });

  it("with stills, holds only until every still has decoded, and marks it", async () => {
    const t = setup();
    t.startup.open();
    expect(t.startup.mode).toBe("stills");
    expect(t.hold).toHaveBeenCalledTimes(1);
    expect(t.warm).not.toHaveBeenCalled();
    // No scene loads behind the screen.
    expect(t.loading()).toEqual([]);
    expect(t.startup.stillFor("generate")).toEqual(still("generate"));
    t.decodes.get(still("construct").src)!(true);
    t.decodes.get(still("generate").src)!(true);
    await t.flush();
    expect(t.release).not.toHaveBeenCalled();
    t.decodes.get(still("assemble").src)!(true);
    await t.flush();
    expect(t.marks).toEqual(["create:stills:ready"]);
    expect(t.release).toHaveBeenCalledTimes(1);
  });

  it("a still that fails leaves its card on the tint and does not hold the screen", async () => {
    const t = setup();
    t.startup.open();
    t.decodes.get(still("construct").src)!(true);
    t.decodes.get(still("generate").src)!(false);
    t.decodes.get(still("assemble").src)!(true);
    await t.flush();
    expect(t.release).toHaveBeenCalledTimes(1);
    expect(t.startup.stillFor("generate")).toBeNull();
    expect(t.startup.stillFor("assemble")).toEqual(still("assemble"));
  });

  it("a board missing a still for any card uses scenes", () => {
    const { assemble: _left, ...partial } = ALL_STILLS;
    const t = setup({ stills: partial });
    t.startup.open();
    expect(t.startup.mode).toBe("scenes");
  });

  it("after the lift, loads the scenes one at a time in board order", async () => {
    const t = setup();
    t.startup.open();
    t.lift();
    await t.runYields();
    expect(t.loading()).toEqual(["construct"]);
    t.startup.settle("construct");
    await t.runYields();
    expect(t.loading()).toEqual(["construct", "generate"]);
    // A failed scene passes the turn on as well.
    t.startup.settle("generate");
    await t.runYields();
    expect(t.loading()).toEqual(ORDER);
  });

  it("a tap stops further loads, and reopening the board carries on", async () => {
    const t = setup();
    t.startup.open();
    t.lift();
    await t.runYields();
    t.startup.pause();
    t.startup.settle("construct");
    await t.runYields();
    expect(t.loading()).toEqual(["construct"]);
    t.startup.resume();
    await t.runYields();
    expect(t.loading()).toEqual(["construct", "generate"]);
  });

  it("a tap during the yield before a load stops that load", async () => {
    const t = setup();
    t.startup.open();
    t.lift();
    await t.flush();
    t.startup.pause();
    await t.runYields();
    expect(t.loading()).toEqual([]);
  });

  it("closing the board lets the screen go", () => {
    const t = setup();
    t.startup.open();
    t.startup.release();
    expect(t.release).toHaveBeenCalledTimes(1);
  });

  it("opens once", () => {
    const t = setup({ stills: null });
    t.startup.open();
    t.startup.open();
    expect(t.hold).toHaveBeenCalledTimes(1);
  });
});
