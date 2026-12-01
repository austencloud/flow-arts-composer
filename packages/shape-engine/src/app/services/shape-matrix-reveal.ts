/**
 * shape-matrix-reveal — the Surprise choreography.
 *
 * A roll changes three things at once: the 4×4 grid, one crossing in it, and
 * the hand relationship that animates it. Shown all at once the result is
 * unreadable. The reveal explains the roll in the order it was made:
 *
 *   rows land → columns land → the crossings appear → one crossing is chosen
 *   → its mandala takes the stage → the relationship lands and plays.
 *
 * Every step is a Web Animations call on elements that already hold their
 * final state, so the page is correct at every frame and nothing needs to be
 * undone when the run ends. Reduced motion skips the whole schedule: the
 * final state is already on screen and the recipe bar announces the draw.
 */

import { EASE_STANDARD } from "@austencloud/motion";
import { motionDuration } from "@austencloud/motion";
import { DURATION, STAGGER } from "@austencloud/motion";

export interface RevealBeat {
  /** Delay from the roll, in milliseconds. */
  at: number;
  duration: number;
  /** Extra delay per item, for the four headers of an axis. */
  stagger: number;
}

export const SHAPE_MATRIX_REVEAL: Record<
  "rows" | "columns" | "crossings" | "chosen" | "relationship" | "hero",
  RevealBeat
> = {
  rows: { at: 0, duration: DURATION.emphasis, stagger: STAGGER.normal },
  columns: {
    at: DURATION.normal + STAGGER.normal,
    duration: DURATION.emphasis,
    stagger: STAGGER.normal,
  },
  crossings: {
    at: DURATION.emphasis + DURATION.normal,
    duration: DURATION.dramatic,
    stagger: 0,
  },
  chosen: {
    at: DURATION.scene,
    duration: DURATION.dramatic + DURATION.fast,
    stagger: 0,
  },
  relationship: {
    at: DURATION.scene + DURATION.normal,
    duration: DURATION.dramatic,
    stagger: 0,
  },
  hero: {
    at: DURATION.scene + DURATION.normal,
    duration: DURATION.dramatic + DURATION.instant,
    stagger: 0,
  },
};

/** How long the chosen crossing and its headers keep their highlight class. */
export const SHAPE_MATRIX_REVEAL_HOLD_MS = DURATION.scene * 2;
export const SHAPE_MATRIX_REVEAL_CHOSEN_CLASS = "reveal-chosen";

export interface RevealAnimator {
  /** Returns the animation, where the host has one to stop. */
  animate: (
    element: Element,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ) => { cancel: () => void } | void;
  reducedMotion: () => boolean;
  setTimeout: (fn: () => void, ms: number) => unknown;
}

function defaultAnimator(): RevealAnimator {
  return {
    animate: (element, keyframes, options) => {
      if (typeof (element as HTMLElement).animate !== "function") return;
      return (element as HTMLElement).animate(keyframes, options);
    },
    reducedMotion: () =>
      typeof window !== "undefined" &&
      ((typeof document !== "undefined" &&
        document.documentElement.dataset.motionPreference === "reduce") ||
        (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ??
          false)),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
  };
}

function staggered(
  animator: RevealAnimator,
  elements: Element[],
  beat: RevealBeat,
  keyframes: Keyframe[]
): void {
  elements.forEach((element, index) => {
    animator.animate(element, keyframes, {
      delay: beat.at + index * beat.stagger,
      duration: motionDuration(beat.duration),
      easing: EASE_STANDARD,
      fill: "backwards",
    });
  });
}

/**
 * Run the grid half of the reveal inside the grid's own host: the row
 * headers, the column headers, the interior, then the chosen crossing with
 * the two headers that name it.
 */
export function runShapeMatrixGridReveal(
  host: ParentNode,
  animator: RevealAnimator = defaultAnimator()
): void {
  if (animator.reducedMotion()) return;

  const rowHeads = [...host.querySelectorAll(".rowhead")];
  const colHeads = [...host.querySelectorAll(".colhead")];
  const cells = [...host.querySelectorAll(".cell")];

  staggered(animator, rowHeads, SHAPE_MATRIX_REVEAL.rows, [
    { opacity: 0, transform: "translateX(-0.4rem)" },
    { opacity: 1, transform: "translateX(0)" },
  ]);
  staggered(animator, colHeads, SHAPE_MATRIX_REVEAL.columns, [
    { opacity: 0, transform: "translateY(-0.4rem)" },
    { opacity: 1, transform: "translateY(0)" },
  ]);
  // One stable surface, not a slot-machine waterfall.
  staggered(animator, cells, SHAPE_MATRIX_REVEAL.crossings, [
    { opacity: 0.12 },
    { opacity: 1 },
  ]);

  runShapeMatrixChosenBeat(host, animator);
}

/**
 * The beat that names the choice: the chosen crossing pulses, and it and its
 * two headers light and settle back. A grid that draws its roll on runs it
 * alone, as soon as that crossing is drawn. The returned cancel ends it
 * early, so a second roll leaves no old tile lit or pulsing.
 */
export function runShapeMatrixChosenBeat(
  host: ParentNode,
  animator: RevealAnimator = defaultAnimator(),
  startAt: number = SHAPE_MATRIX_REVEAL.chosen.at
): () => void {
  if (animator.reducedMotion()) return () => {};

  const chosen = host.querySelector(".cell.sel");
  if (!chosen) return () => {};
  const row = chosen.closest("tr");
  const rowHead = row?.querySelector(".rowhead") ?? null;
  const columnIndex = row
    ? [...row.querySelectorAll(".cell")].indexOf(chosen)
    : -1;
  const colHead =
    columnIndex >= 0
      ? (host.querySelectorAll(".colhead")[columnIndex] ?? null)
      : null;

  const targets = [chosen, rowHead, colHead].filter(
    (element): element is Element => element !== null
  );
  let over = false;
  const settle = () => {
    for (const element of targets) {
      element.classList.remove(SHAPE_MATRIX_REVEAL_CHOSEN_CLASS);
    }
  };
  animator.setTimeout(() => {
    if (over) return;
    for (const element of targets) {
      element.classList.add(SHAPE_MATRIX_REVEAL_CHOSEN_CLASS);
    }
    animator.setTimeout(() => {
      if (!over) settle();
    }, SHAPE_MATRIX_REVEAL_HOLD_MS);
  }, startAt);
  const pulse = animator.animate(
    chosen,
    [
      { transform: "scale(1)" },
      { transform: "scale(1.12)", offset: 0.35 },
      { transform: "scale(1)" },
    ],
    {
      delay: startAt,
      duration: motionDuration(SHAPE_MATRIX_REVEAL.chosen.duration),
      easing: EASE_STANDARD,
    }
  );
  return () => {
    if (over) return;
    over = true;
    settle();
    pulse?.cancel();
  };
}

/**
 * Run the result half: the chosen relationship chip lands, then the hero
 * stage breathes in behind it. A compact layout runs the tile-to-hero morph
 * instead, so the caller decides whether the hero beat applies. `shift` moves
 * both beats along with a grid that names its crossing later than the
 * schedule's own chosen beat. The returned cancel ends both, so a second roll
 * leaves no old chip waiting to pulse.
 */
export function runShapeMatrixDetailReveal(
  host: ParentNode,
  options: { hero?: boolean; shift?: number } = {},
  animator: RevealAnimator = defaultAnimator()
): () => void {
  if (animator.reducedMotion()) return () => {};
  const shift = options.shift ?? 0;
  const beats: Array<ReturnType<RevealAnimator["animate"]>> = [];
  const cancel = () => {
    for (const beat of beats) beat?.cancel();
  };

  const chip = host.querySelector(
    'button.relationship-choice[aria-pressed="true"]'
  );
  if (chip) {
    beats.push(
      animator.animate(
        chip,
        [
          { transform: "scale(1)" },
          { transform: "scale(1.08)", offset: 0.4 },
          { transform: "scale(1)" },
        ],
        {
          delay: SHAPE_MATRIX_REVEAL.relationship.at + shift,
          duration: motionDuration(SHAPE_MATRIX_REVEAL.relationship.duration),
          easing: EASE_STANDARD,
        }
      )
    );
  }

  if (options.hero === false) return cancel;
  const hero = host.querySelector(".hero-frame");
  if (!hero) return cancel;
  beats.push(
    animator.animate(
      hero,
      [
        { opacity: 0.35, transform: "scale(0.965)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      {
        delay: SHAPE_MATRIX_REVEAL.hero.at + shift,
        duration: motionDuration(SHAPE_MATRIX_REVEAL.hero.duration),
        easing: EASE_STANDARD,
        fill: "backwards",
      }
    )
  );
  return cancel;
}
