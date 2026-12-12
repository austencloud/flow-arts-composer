/**
 * How the Create board's previews start when the board is the visit's first
 * view, behind the opening screen. Spec:
 * docs/superpowers/specs/2026-12-09-create-stills-design.md
 *
 * Two ways, chosen once when the board opens:
 *
 * - Scenes (as before): the screen stays up, under the `create-previews`
 *   hold, until every card's scene has drawn its finished picture or failed.
 *   Every scene loads at once behind the screen.
 * - Stills: when the board can show stills of those finished pictures
 *   (method-preview-stills.ts), the hold lasts only until each still has
 *   decoded or failed (a failed still leaves its card on the tint). Once the
 *   screen has lifted, the scenes load one at a time in board order, with a
 *   yield between them, and each replaces its still. A tap on a card pauses
 *   the loads; reopening the board resumes them.
 *
 * Opened later from inside Create (no screen covering the page), neither
 * applies: every scene loads as it always has. Owns the hold, the choice and
 * the load order only; the reveal and the turns stay with their owners.
 */
import { untrack } from "svelte";
import type { MethodPreviewStill } from "../components/method-previews/method-preview-stills";

export type MethodPreviewStartupMode = "idle" | "scenes" | "stills";

export interface MethodPreviewStartupOptions {
  /** Method ids with a scene, in board order. */
  order: () => readonly string[];
  /** Whether the opening screen covers the page. */
  covered: () => boolean;
  /** Takes the `create-previews` hold; returns its release. */
  hold: () => () => void;
  /** The stills this board can show, or null for scenes. */
  chooseStills: () => Record<string, MethodPreviewStill> | null;
  /** Fetches and decodes a still; false when it could not. */
  decode: (src: string) => Promise<boolean>;
  /** Starts fetching the scenes' code (the scenes way only). */
  warm: (ids: readonly string[]) => void;
  /** Runs `go` once the screen has lifted; returns a cancel. */
  afterLift: (go: () => void) => () => void;
  /** Hands the main thread back between two scene loads. */
  yieldToMain: () => Promise<void>;
  /** Runs once the release has reached the page (the board's tick). */
  afterUpdate?: (go: () => void) => void;
  /** Timing marks for the waterfall. */
  mark?: (name: string) => void;
}

export interface MethodPreviewStartup {
  readonly mode: MethodPreviewStartupMode;
  /** The still a card shows until its scene arrives, if any. */
  stillFor(id: string): MethodPreviewStill | null;
  /** Whether a card's scene may load now. */
  mayLoad(id: string): boolean;
  /** The board opened. */
  open(): void;
  /** A card's scene drew its finished picture or failed to load. */
  settle(id: string): void;
  /** A tap on a card: no further scene starts loading. */
  pause(): void;
  /** The board opened again: the loads carry on. */
  resume(): void;
  /** The board closed or went away: the hold is let go. */
  release(): void;
  dispose(): void;
}

export function createMethodPreviewStartup(
  options: MethodPreviewStartupOptions
): MethodPreviewStartup {
  const mark = options.mark ?? (() => {});
  const afterUpdate = options.afterUpdate ?? ((go: () => void) => go());

  let mode = $state<MethodPreviewStartupMode>("idle");
  let stills = $state.raw<Record<string, MethodPreviewStill>>({});
  /** Scenes allowed to load, in the stills way. */
  let allowed = $state.raw<ReadonlySet<string>>(new Set());
  const settled = new Set<string>();
  let releaseHold = (): void => {};
  let cancelLift = (): void => {};
  let lifted = false;
  let paused = false;
  let advancing = false;
  let disposed = false;

  function releaseNow(): void {
    const release = releaseHold;
    releaseHold = () => {};
    release();
  }

  function openScenes(covered: boolean): void {
    mode = "scenes";
    if (!covered) return;
    options.warm(options.order());
    releaseHold = options.hold();
  }

  function openStills(chosen: Record<string, MethodPreviewStill>): void {
    mode = "stills";
    stills = chosen;
    releaseHold = options.hold();
    const ids = options.order();
    let pending = ids.length;
    const done = (id: string, ok: boolean): void => {
      if (disposed) return;
      if (!ok) {
        const { [id]: _failed, ...rest } = stills;
        stills = rest;
      }
      pending -= 1;
      if (pending > 0) return;
      mark("create:stills:ready");
      afterUpdate(releaseNow);
    };
    for (const id of ids) {
      const still = chosen[id];
      if (!still) {
        done(id, false);
        continue;
      }
      void options.decode(still.src).then((ok) => done(id, ok));
    }
    cancelLift = options.afterLift(() => {
      lifted = true;
      void advance();
    });
  }

  /** Lets the next scene in board order load, after a yield. */
  async function advance(): Promise<void> {
    if (advancing) return;
    advancing = true;
    try {
      while (!disposed && lifted && !paused) {
        const ids = options.order();
        // One at a time: wait while a scene is loading.
        if (ids.some((id) => allowed.has(id) && !settled.has(id))) return;
        const next = ids.find((id) => !allowed.has(id));
        if (!next) return;
        await options.yieldToMain();
        if (disposed || paused) return;
        allowed = new Set([...allowed, next]);
      }
    } finally {
      advancing = false;
    }
  }

  function open(): void {
    if (mode !== "idle" || disposed) return;
    const covered = options.covered();
    if (options.order().length === 0 || !covered) {
      openScenes(false);
      return;
    }
    const chosen = options.chooseStills();
    if (chosen && options.order().every((id) => chosen[id])) {
      openStills(chosen);
    } else {
      openScenes(true);
    }
  }

  function settle(id: string): void {
    if (disposed) return;
    settled.add(id);
    if (mode === "scenes") {
      if (options.order().every((orderId) => settled.has(orderId))) {
        afterUpdate(releaseNow);
      }
      return;
    }
    if (mode === "stills") void advance();
  }

  return {
    get mode() {
      return mode;
    },
    stillFor: (id) => (mode === "stills" ? (stills[id] ?? null) : null),
    mayLoad: (id) =>
      mode === "scenes" || (mode === "stills" && allowed.has(id)),
    open: () => untrack(open),
    settle: (id) => untrack(() => settle(id)),
    pause: () => {
      paused = true;
    },
    resume: () => {
      if (!paused) return;
      paused = false;
      untrack(() => void advance());
    },
    release: releaseNow,
    dispose: () => {
      disposed = true;
      cancelLift();
      releaseNow();
    },
  };
}
