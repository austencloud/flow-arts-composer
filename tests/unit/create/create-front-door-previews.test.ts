// @vitest-environment jsdom

/**
 * The Create front door's cards host live previews of their methods. Every
 * card reserves its stage, the previews mount when the board first opens,
 * the cards take turns once the page settles, and choosing a method or
 * closing the board ends the turns. Names, order, and analytics stay as
 * they were. Spec:
 * docs/superpowers/specs/2026-10-06-create-method-previews-design.md
 */
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Section } from "#lib/shared/navigation/domain/types.js";
import { CREATE_TABS } from "#lib/shared/navigation/config/tab-definitions.js";
import { t } from "#lib/shared/i18n/i18n.svelte.js";
import { FIRST_VIEW_WAIT_MS } from "#lib/shared/application/services/boot-screen.js";
import { METHOD_PREVIEW_SCENES } from "#lib/features/create/shared/components/method-previews/method-preview-scenes.js";
import {
  METHOD_PREVIEW_TIMING,
  methodPreviewTurnMs,
} from "#lib/features/create/shared/state/method-preview-turns.svelte.js";
import { __resetRenderGatingSharedState } from "#lib/shared/render-gating/render-activity-gate.js";

const analytics = vi.hoisted(() => ({
  logCreateFrontDoorViewed: vi.fn(),
  logCreateMethodSelected: vi.fn(),
}));

vi.mock(
  "#lib/features/create/shared/services/create-entry-analytics.js",
  () => analytics
);
vi.mock("#lib/shared/application/get-haptic-feedback.js", () => ({
  getHapticFeedback: () => ({ trigger: vi.fn() }),
}));
// Outside the app shell getSettings() returns a copy read once, so the app's
// Reduce Motion setting cannot change mid-test. This stand-in reads it from a
// reactive map the tests flip, as the live settings object lets the front door
// follow a change.
const appMotionSetting = await vi.hoisted(async () => {
  const { SvelteMap } = await import("svelte/reactivity");
  return new SvelteMap<"reducedMotion", boolean>();
});
vi.mock(
  "#lib/shared/application/state/app-state.svelte.js",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("#lib/shared/application/state/app-state.svelte.js")
      >();
    return {
      ...original,
      getSettings: () => ({
        ...original.getSettings(),
        get reducedMotion() {
          return appMotionSetting.get("reducedMotion") ?? false;
        },
      }),
    };
  }
);
// The real preview box loads scene modules jsdom cannot draw. The stand-in
// reports ready on mount and shows the props it was given.
vi.mock(
  "#lib/features/create/shared/components/method-previews/CreateMethodPreview.svelte",
  async () => ({
    default: (await import("./FakeMethodPreview.svelte")).default,
  })
);

const { default: FrontDoorHost } = await import("./FrontDoorHost.svelte");
const { heldBack } = await import("./FakeMethodPreview.svelte");

// vitest-setup.ts swaps document.createElement for canvas stubs that are not
// DOM nodes. Mounting a component needs jsdom's own, from document's prototype.
const realCreateElement = Object.getPrototypeOf(document)
  .createElement as typeof document.createElement;

/** Every method, in the order a first visit's board has them. */
const ALL = [
  "assemble",
  "construct",
  "generate",
  "shape-engine",
  "fuse",
  "tunnel",
  "loop",
] as const;
const [FIRST, SECOND, THIRD] = ALL;
const WITH_SCENES = ALL.filter((id) =>
  Object.hasOwn(METHOD_PREVIEW_SCENES, id)
);

/** runAfterNamedRouteMorphIdle waits this long without requestIdleCallback, as in jsdom. */
const IDLE_FALLBACK_MS = 180;
/** After the page settles, once the cards have already arrived. */
const FIRST_TURN_MS = IDLE_FALLBACK_MS + METHOD_PREVIEW_TIMING.startDelayMs;
/** The cards' wave: one stagger per card after the first, then a fade. */
function waveMs(sceneCount: number): number {
  return (
    (sceneCount - 1) * METHOD_PREVIEW_TIMING.revealStaggerMs +
    METHOD_PREVIEW_TIMING.revealFadeMs
  );
}
/** The first time the board opens, the turns also wait for the wave. */
function firstOpenTurnMs(sceneCount = WITH_SCENES.length): number {
  return (
    Math.max(IDLE_FALLBACK_MS, waveMs(sceneCount)) +
    METHOD_PREVIEW_TIMING.startDelayMs
  );
}
const TURN_CYCLE_MS =
  METHOD_PREVIEW_TIMING.turnMs + METHOD_PREVIEW_TIMING.gapMs;

function methodsFor(ids: readonly string[]): Section[] {
  return ids.map((id) => {
    const tab = CREATE_TABS.find((candidate) => candidate.id === id);
    if (!tab) throw new Error(`Unknown Create tab ${id}`);
    return tab;
  });
}

describe("Create front door, method previews", () => {
  let host: HTMLElement;
  let frontDoor: ReturnType<typeof mount> | null = null;
  let bootScreen: HTMLElement | null = null;
  let stubbedCreateElement: typeof document.createElement;
  const onSelect = vi.fn();

  function render({
    methods = methodsFor(ALL),
    lastUsedMode = null,
  }: {
    methods?: Section[];
    lastUsedMode?: string | null;
  } = {}): void {
    frontDoor = mount(FrontDoorHost, {
      target: host,
      props: {
        methods,
        lastUsedMode,
        onSelect,
      },
    });
    flushSync();
  }

  /** CreateModule shows and hides the board through its `active` prop. */
  function setOpen(open: boolean): void {
    frontDoor?.setActive(open);
    flushSync();
  }

  /** Run the clock, then let the DOM catch up with the turns it moved. */
  function advance(ms: number): void {
    vi.advanceTimersByTime(ms);
    flushSync();
  }

  function playingMethod(): string | null {
    return (
      host
        .querySelector(".method-index")
        ?.getAttribute("data-playing-method") ?? null
    );
  }

  function card(methodId: string): HTMLButtonElement {
    const button = host.querySelector<HTMLButtonElement>(
      `[data-method-id="${methodId}"]`
    );
    if (!button) throw new Error(`No card for ${methodId}`);
    return button;
  }

  function preview(methodId: string): HTMLElement | null {
    return host.querySelector<HTMLElement>(
      `.fake-preview[data-method="${methodId}"]`
    );
  }

  /**
   * jsdom has no IntersectionObserver, so the render gate fails open and the
   * board always counts as on screen. This stand-in records what the gate
   * observes and lets a test say whether that element is on screen. Install
   * it before render(): the gate checks for the observer when it is created.
   */
  function stubIntersectionObserver(): {
    observed: Set<Element>;
    report(target: Element, isIntersecting: boolean): void;
  } {
    const observed = new Set<Element>();
    let notify: IntersectionObserverCallback | null = null;

    class FakeIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        notify = callback;
      }
      observe(target: Element): void {
        observed.add(target);
      }
      unobserve(target: Element): void {
        observed.delete(target);
      }
      disconnect(): void {
        observed.clear();
      }
    }
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);

    return {
      observed,
      report(target, isIntersecting) {
        if (!notify) throw new Error("The render gate made no observer");
        notify(
          [{ target, isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver
        );
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    stubbedCreateElement = document.createElement;
    document.createElement = realCreateElement.bind(document);
    host = document.createElement("div");
    document.body.append(host);
    onSelect.mockReset();
    analytics.logCreateFrontDoorViewed.mockReset();
    analytics.logCreateMethodSelected.mockReset();
  });

  afterEach(() => {
    if (frontDoor) unmount(frontDoor);
    frontDoor = null;
    host.remove();
    bootScreen?.remove();
    bootScreen = null;
    heldBack.clear();
    delete window.__tkaBootHold;
    document.createElement = stubbedCreateElement;
    delete document.documentElement.dataset.motionPreference;
    appMotionSetting.clear();
    // The gate's observer pool is module-level, so a stubbed observer would
    // outlive the test that installed it.
    __resetRenderGatingSharedState();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reserves a stage in every card and mounts the previews when the board first opens", () => {
    render();

    expect(host.querySelectorAll(".method-stage")).toHaveLength(ALL.length);
    expect(host.querySelector(".fake-preview")).toBeNull();

    setOpen(true);

    expect(WITH_SCENES.length).toBeGreaterThan(0);
    const previews = [...host.querySelectorAll<HTMLElement>(".fake-preview")];
    expect(previews.map((element) => element.dataset.method)).toEqual(
      WITH_SCENES
    );
    for (const element of previews) {
      const tab = CREATE_TABS.find(
        (candidate) => candidate.id === element.dataset.method
      );
      expect(element.dataset.color).toBe(tab?.color);
    }
  });

  it("keeps each card one button named by its words", () => {
    render();
    setOpen(true);

    for (const id of ALL) {
      const button = card(id);
      const stage = button.querySelector(".method-stage");
      expect(stage?.getAttribute("aria-hidden")).toBe("true");
      expect(stage?.textContent?.trim()).toBe("");
      expect(
        stage?.querySelector("a, button, input, select, textarea, [tabindex]")
      ).toBeNull();
      const tab = CREATE_TABS.find((candidate) => candidate.id === id);
      expect(button.querySelector(".method-name")?.textContent?.trim()).toBe(
        t(tab?.labelKey ?? "")
      );
      expect(button.getAttribute("aria-label")).toBeNull();
    }
    for (const id of WITH_SCENES) {
      expect(
        card(id)
          .querySelector(".method-name .method-glyph")
          ?.getAttribute("aria-hidden")
      ).toBe("true");
    }
  });

  function boardOrder(): (string | undefined)[] {
    return [
      ...host.querySelectorAll<HTMLElement>(".method-card[data-method-id]"),
    ].map((button) => button.dataset.methodId);
  }

  it("gives the wide top card to the first method in the order, whatever it is", () => {
    render({ lastUsedMode: "tunnel" });
    setOpen(true);
    expect(boardOrder()[0]).toBe("tunnel");
    const wide = [...host.querySelectorAll(".method-item.top-method")];
    expect(wide).toHaveLength(1);
    expect(wide[0]?.querySelector(".method-card")).toBe(card("tunnel"));
  });

  it("moves a method to the top the next time the board opens, never while it shows", () => {
    render();
    setOpen(true);
    expect(boardOrder()).toEqual([...ALL]);

    // Fuse is chosen, its workspace takes over, and the board comes back.
    frontDoor?.setLastUsed("fuse");
    flushSync();
    expect(boardOrder()).toEqual([...ALL]);
    setOpen(false);
    expect(boardOrder()).toEqual([...ALL]);
    setOpen(true);
    expect(boardOrder()[0]).toBe("fuse");
    expect(boardOrder()[1]).toBe("construct");

    // Back before an entry has finished: the board never left the screen.
    frontDoor?.setEntering("loop");
    setOpen(false);
    frontDoor?.setLastUsed("loop");
    setOpen(true);
    frontDoor?.setEntering(null);
    flushSync();
    expect(boardOrder()[0]).toBe("fuse");
  });

  it("starts the turns in board order once the page has settled", () => {
    render();
    setOpen(true);

    advance(firstOpenTurnMs() - 1);
    expect(playingMethod()).toBeNull();

    advance(1);
    expect(playingMethod()).toBe(FIRST);
    expect(preview(FIRST)?.dataset.playing).toBe("true");

    advance(TURN_CYCLE_MS);
    expect(playingMethod()).toBe(SECOND);
    expect(preview(FIRST)?.dataset.playing).toBe("false");
  });

  it("brings the cards in together, in board order, before the first turn", () => {
    render();
    setOpen(true);

    // Every stand-in is ready on mount, so the wave starts at once.
    const stagger = METHOD_PREVIEW_TIMING.revealStaggerMs;
    expect(preview(FIRST)?.dataset.revealed).toBe("true");
    expect(preview(SECOND)?.dataset.revealed).toBe("false");

    advance(stagger);
    expect(preview(SECOND)?.dataset.revealed).toBe("true");
    expect(preview(THIRD)?.dataset.revealed).toBe("false");

    advance(stagger * (WITH_SCENES.length - 2));
    for (const id of WITH_SCENES) {
      expect(preview(id)?.dataset.revealed).toBe("true");
    }
    // The first turn waits for the last card's fade.
    expect(playingMethod()).toBeNull();
  });

  it("keeps the turns waiting while the boot screen covers the page", async () => {
    // app.html's boot screen covers a first visit while the board mounts.
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);

    render();
    setOpen(true);

    advance(FIRST_TURN_MS + TURN_CYCLE_MS * 2);
    expect(playingMethod()).toBeNull();

    // The turns start after the screen leaves, then the page settles.
    bootScreen.classList.add("loaded");
    await Promise.resolve();
    advance(FIRST_TURN_MS - 1);
    expect(playingMethod()).toBeNull();

    advance(1);
    expect(playingMethod()).toBe(FIRST);
    expect(preview(FIRST)?.dataset.playing).toBe("true");
  });

  /** app.html's boot hold registry: which holds are open. */
  function stubBootHolds(): {
    open: Set<string>;
    asked: string[];
    limits: Map<string, unknown>;
  } {
    const open = new Set<string>();
    const asked: string[] = [];
    const limits = new Map<string, unknown>();
    window.__tkaBootHold = (name: string, waitMs?: number | string) => {
      asked.push(name);
      limits.set(name, waitMs);
      open.add(name);
      return () => open.delete(name);
    };
    return { open, asked, limits };
  }

  /** Replaces every scene loader with one that records the call order. */
  function spyOnSceneLoaders(): string[] {
    const requested: string[] = [];
    for (const id of Object.keys(METHOD_PREVIEW_SCENES)) {
      vi.spyOn(METHOD_PREVIEW_SCENES, id).mockImplementation(() => {
        requested.push(id);
        return Promise.resolve({} as never);
      });
    }
    return requested;
  }

  it("holds the boot screen with the first-view limit, and warms the scene code once in board order", async () => {
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);
    const holds = stubBootHolds();
    const requested = spyOnSceneLoaders();

    render();
    expect(requested).toEqual([]);
    setOpen(true);
    expect(holds.limits.get("create-previews")).toBe(FIRST_VIEW_WAIT_MS);
    expect(requested).toEqual(WITH_SCENES);

    // Closing and opening again neither holds nor warms a second time.
    setOpen(false);
    setOpen(true);
    expect(requested).toEqual(WITH_SCENES);
    vi.restoreAllMocks();
  });

  it("neither holds nor warms for a board that never opens, or opens after the screen left", () => {
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);
    const holds = stubBootHolds();
    const requested = spyOnSceneLoaders();

    render();
    advance(1000);
    expect(holds.asked).toEqual([]);
    expect(requested).toEqual([]);

    bootScreen.classList.add("loaded");
    setOpen(true);
    expect(holds.asked).toEqual([]);
    expect(requested).toEqual([]);
    vi.restoreAllMocks();
  });

  it("prepares every card behind the boot screen and holds it until all have drawn", async () => {
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);
    const holds = stubBootHolds();

    render();
    setOpen(true);

    // Preparation does not wait for the screen: every stand-in drew on
    // mount, so all arrive at once, with no fade, and the hold is released
    // once that has reached the page.
    expect(holds.asked).toEqual(["create-previews"]);
    expect(holds.open.size).toBe(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(holds.open.size).toBe(0);
    for (const id of WITH_SCENES) {
      expect(preview(id)?.dataset.revealed).toBe("true");
      expect(preview(id)?.dataset.instant).toBe("true");
    }

    // Playback does: no turn until the screen leaves and the page settles.
    advance(FIRST_TURN_MS + TURN_CYCLE_MS * 2);
    expect(playingMethod()).toBeNull();
    bootScreen.classList.add("loaded");
    await Promise.resolve();
    advance(FIRST_TURN_MS);
    expect(playingMethod()).toBe(FIRST);
  });

  it("brings the ready cards in at once when the screen leaves on its hold cap", async () => {
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);
    const holds = stubBootHolds();
    const hung = WITH_SCENES[WITH_SCENES.length - 1]!;
    heldBack.add(hung);

    render();
    setOpen(true);
    expect(holds.open.has("create-previews")).toBe(true);
    for (const id of WITH_SCENES) {
      expect(preview(id)?.dataset.revealed).toBe("false");
    }

    // app.html's cap dismisses with the hold still open.
    bootScreen.classList.add("loaded");
    await Promise.resolve();
    await tick();
    for (const id of WITH_SCENES) {
      const shown = id === hung ? "false" : "true";
      expect(preview(id)?.dataset.revealed).toBe(shown);
      if (id !== hung) expect(preview(id)?.dataset.instant).toBe("true");
    }
  });

  it("does not hold the boot screen for a board that is not the first view", () => {
    bootScreen = document.createElement("div");
    bootScreen.id = "app-loading";
    document.body.append(bootScreen);
    const holds = stubBootHolds();

    // A visit that lands on a workspace: the board stays closed behind it.
    render();
    advance(1000);
    expect(holds.asked).toEqual([]);

    // Opened after the screen has gone: nothing to hold, the wave as usual.
    bootScreen.classList.add("loaded");
    setOpen(true);
    expect(holds.asked).toEqual([]);
    expect(preview(FIRST)?.dataset.instant).toBe("false");
    expect(preview(SECOND)?.dataset.revealed).toBe("false");
  });

  it("ends the turns when a method is chosen", () => {
    render();
    setOpen(true);
    advance(firstOpenTurnMs());
    expect(playingMethod()).toBe(FIRST);

    card("generate").click();
    flushSync();

    expect(onSelect).toHaveBeenCalledWith("generate", expect.any(HTMLElement));
    expect(playingMethod()).toBeNull();
    advance(TURN_CYCLE_MS * 3);
    expect(playingMethod()).toBeNull();
  });

  it("shows every finished picture and plays nothing under reduced motion", () => {
    document.documentElement.dataset.motionPreference = "reduce";
    render();
    setOpen(true);

    expect(host.querySelectorAll(".fake-preview")).toHaveLength(
      WITH_SCENES.length
    );
    advance(FIRST_TURN_MS + TURN_CYCLE_MS * 2);
    expect(playingMethod()).toBeNull();
  });

  it("plays only while the board is on screen", () => {
    const observer = stubIntersectionObserver();
    render();
    const board = host.querySelector(".method-index");
    if (!board) throw new Error("No board");
    expect(observer.observed.has(board)).toBe(true);

    // An observer reports once as soon as it watches an element. The board
    // starts below the fold, so the opened board waits.
    observer.report(board, false);
    setOpen(true);
    advance(FIRST_TURN_MS + TURN_CYCLE_MS);
    expect(playingMethod()).toBeNull();

    observer.report(board, true);
    advance(METHOD_PREVIEW_TIMING.gapMs);
    expect(playingMethod()).toBe(FIRST);

    // Scrolling away cuts the turn. Nothing plays however long it stays away.
    observer.report(board, false);
    flushSync();
    expect(playingMethod()).toBeNull();
    expect(preview(FIRST)?.dataset.playing).toBe("false");
    advance(TURN_CYCLE_MS * 3);
    expect(playingMethod()).toBeNull();

    // Coming back replays the cut card, then the turns carry on.
    observer.report(board, true);
    advance(METHOD_PREVIEW_TIMING.gapMs);
    expect(playingMethod()).toBe(FIRST);
    advance(TURN_CYCLE_MS);
    expect(playingMethod()).toBe(SECOND);
  });

  it("stops the turns when reduced motion is switched on mid-round", () => {
    const queriesBefore = vi.mocked(window.matchMedia).mock.results.length;
    render();
    setOpen(true);
    advance(firstOpenTurnMs());
    expect(playingMethod()).toBe(FIRST);

    // vitest-setup.ts stubs matchMedia, and the stub's addEventListener
    // records its calls. The front door listens on the reduced-motion query
    // for changes to the system setting.
    const changeListeners = vi
      .mocked(window.matchMedia)
      .mock.results.slice(queriesBefore)
      .map((result) => result.value as MediaQueryList)
      .filter((query) => query.media === "(prefers-reduced-motion: reduce)")
      .flatMap((query) =>
        vi
          .mocked(query.addEventListener)
          .mock.calls.filter(([type]) => type === "change")
          .map(([, listener]) => listener as EventListener)
      );
    expect(changeListeners).toHaveLength(1);

    // reducedMotion() reads this attribute beside the media query.
    document.documentElement.dataset.motionPreference = "reduce";
    changeListeners[0]?.(new Event("change"));
    flushSync();

    expect(playingMethod()).toBeNull();
    advance(TURN_CYCLE_MS * 3);
    expect(playingMethod()).toBeNull();
  });

  it("follows the app's Reduce Motion setting while the board is open", () => {
    render();
    setOpen(true);
    advance(firstOpenTurnMs());
    expect(playingMethod()).toBe(FIRST);

    appMotionSetting.set("reducedMotion", true);
    flushSync();

    expect(playingMethod()).toBeNull();
    advance(TURN_CYCLE_MS * 3);
    expect(playingMethod()).toBeNull();

    // Switching it back off starts the rounds over.
    appMotionSetting.set("reducedMotion", false);
    flushSync();
    advance(FIRST_TURN_MS);
    expect(playingMethod()).toBe(FIRST);
  });

  it("ends the turns when the board closes and starts over when it opens again", () => {
    render();
    setOpen(true);
    advance(firstOpenTurnMs());
    expect(playingMethod()).toBe(FIRST);

    setOpen(false);
    expect(playingMethod()).toBeNull();
    // The previews stay mounted behind the workspace.
    expect(host.querySelectorAll(".fake-preview")).toHaveLength(
      WITH_SCENES.length
    );
    advance(TURN_CYCLE_MS * 2);
    expect(playingMethod()).toBeNull();

    setOpen(true);
    advance(FIRST_TURN_MS - 1);
    expect(playingMethod()).toBeNull();
    advance(1);
    expect(playingMethod()).toBe(FIRST);
  });

  it("reports the view once and the choice as before", () => {
    render({ lastUsedMode: "generate" });
    setOpen(true);
    advance(FIRST_TURN_MS);

    expect(analytics.logCreateFrontDoorViewed).toHaveBeenCalledTimes(1);
    expect(analytics.logCreateFrontDoorViewed).toHaveBeenCalledWith({
      source: "direct",
      methodCount: ALL.length,
    });

    card("generate").click();

    expect(analytics.logCreateMethodSelected).toHaveBeenCalledWith({
      method: "generate",
      source: "direct",
      isLastUsed: true,
    });
  });

  it("keeps the icon box, and skips the turn, for a method without a scene", () => {
    const [construct] = methodsFor(["construct"]);
    if (!construct) throw new Error("No Construct tab");
    render({
      methods: [
        ...methodsFor(["construct", "generate"]),
        { ...construct, id: "sketch" },
      ],
    });
    setOpen(true);

    const sketch = card("sketch");
    expect(sketch.querySelector(".method-stage .method-icon")).not.toBeNull();
    expect(sketch.querySelector(".method-glyph")).toBeNull();
    expect(preview("sketch")).toBeNull();

    advance(firstOpenTurnMs(2));
    expect(playingMethod()).toBe("construct");
    advance(TURN_CYCLE_MS);
    expect(playingMethod()).toBe("generate");
    // Generate's turn runs longer than the others.
    advance(methodPreviewTurnMs("generate") + METHOD_PREVIEW_TIMING.gapMs);
    expect(playingMethod()).toBe("construct");
  });
});
