/**
 * How each change a LOOP can make looks in the LOOP tab: its colour and its
 * mark. A mix wears the look of the change it is named by first.
 */

import { LOOP_ICON_COLORS } from "@tka/render-composition";
import type { LoopChange, LoopForm, LoopRecipe } from "./loop-recipe";
import { leadChange } from "./loop-recipe";

/** One of the five changes, by the name the tab has always used for it. */
export type LoopFamily = LoopChange;

export interface LoopFamilyInfo {
  id: LoopFamily;
  /**
   * The type's own colour, read from the app's one list of LOOP colours, so
   * the tab can never drift from the cards and the pickers.
   */
  color: string;
  /** The same colour, light enough to read as words on a dark surface. */
  ink: string;
  /** What reads on top of a solid patch of the type's own colour. */
  on: string;
  /** Font Awesome icon class. */
  icon: string;
}

export const LOOP_FAMILIES: readonly LoopFamilyInfo[] = [
  {
    id: "rotated",
    color: LOOP_ICON_COLORS.rotated,
    ink: LOOP_ICON_COLORS.rotated,
    on: "#0b0f17",
    icon: "fa-rotate",
  },
  {
    id: "reflected",
    color: LOOP_ICON_COLORS.mirrored,
    // The app's purple is too dark for words on a dark surface.
    ink: "#a274d6",
    on: "#ffffff",
    icon: "fa-arrows-left-right",
  },
  {
    id: "swapped",
    color: LOOP_ICON_COLORS.swapped,
    ink: LOOP_ICON_COLORS.swapped,
    on: "#0b0f17",
    icon: "fa-shuffle",
  },
  {
    id: "inverted",
    color: LOOP_ICON_COLORS.inverted,
    ink: LOOP_ICON_COLORS.inverted,
    on: "#0b0f17",
    icon: "fa-circle-half-stroke",
  },
  {
    id: "rewound",
    color: LOOP_ICON_COLORS.rewound,
    ink: LOOP_ICON_COLORS.rewound,
    on: "#0b0f17",
    icon: "fa-backward",
  },
];

const BY_ID = new Map(LOOP_FAMILIES.map((info) => [info.id, info]));

export function loopFamily(id: LoopFamily): LoopFamilyInfo {
  return BY_ID.get(id)!;
}

/**
 * The look of a recipe, and of the exact LOOP once the steps settle it. A
 * LOOP that turns by quarters wears its own icon, so it never looks like a
 * half one.
 */
export function recipeLook(
  chosen: LoopRecipe,
  form: LoopForm | null
): LoopFamilyInfo {
  const info = loopFamily(leadChange(chosen));
  return info.id === "rotated" && form?.turn === 4
    ? { ...info, icon: "fa-arrows-spin" }
    : info;
}

/**
 * How one row of the finished card differs from the row above it: a turn, a
 * mirror across one of the four lines, or nothing the eye sees move.
 */
export type RowChange =
  | "r90"
  | "r180"
  | "r270"
  | "mx"
  | "my"
  | "mnw"
  | "mne"
  | "same";

/** Where both hands of one step begin and end. */
export interface StepLocations {
  leftStart: string;
  leftEnd: string;
  rightStart: string;
  rightEnd: string;
}

// Clockwise from east, the way a page turns: south is a quarter on from east.
const ANGLES: Readonly<Record<string, number>> = {
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
};

const TURNS: readonly { id: RowChange; map: (angle: number) => number }[] = [
  { id: "r90", map: (a) => a + 90 },
  { id: "r180", map: (a) => a + 180 },
  { id: "r270", map: (a) => a + 270 },
];

const MIRRORS: readonly { id: RowChange; map: (angle: number) => number }[] = [
  { id: "mx", map: (a) => 180 - a },
  { id: "my", map: (a) => 360 - a },
  // Across the line from top left to bottom right: east lands on south.
  { id: "mnw", map: (a) => 90 - a },
  // Across the line from top right to bottom left: east lands on north.
  { id: "mne", map: (a) => 270 - a },
];

const normal = (angle: number) => ((angle % 360) + 360) % 360;

/**
 * The move that carries the first step of a row onto the first step of the
 * next one, so the copies can fly the way the LOOP really works. Only the
 * moves the LOOP makes are tried: a turn for a LOOP that turns, a mirror for
 * one that reflects, and either for one that does both, since a turn and a
 * mirror together are another mirror. When the hands trade, each hand's
 * path is matched to the other's. Swapped, Inverted and Rewound alone keep
 * the steps' shape on the page, so they say "same" and redraw in place.
 */
export function rowChange(
  chosen: LoopRecipe,
  from: StepLocations | null,
  to: StepLocations | null
): RowChange {
  if (!from || !to) return "same";
  const turns = chosen.changes.includes("rotated");
  const mirrors = chosen.changes.includes("reflected");
  if (!turns && !mirrors) return "same";
  const candidates = [...(turns ? TURNS : []), ...(mirrors ? MIRRORS : [])];
  const before = [from.leftStart, from.leftEnd, from.rightStart, from.rightEnd];
  const direct = [to.leftStart, to.leftEnd, to.rightStart, to.rightEnd];
  const traded = [to.rightStart, to.rightEnd, to.leftStart, to.leftEnd];
  const matchings = chosen.changes.includes("swapped")
    ? [direct, traded]
    : [direct];
  for (const after of matchings) {
    for (const move of candidates) {
      const fits = before.every((location, index) => {
        const a = ANGLES[location];
        const b = ANGLES[after[index]!];
        return a !== undefined && b !== undefined && normal(move.map(a)) === b;
      });
      if (fits) return move.id;
    }
  }
  return "same";
}

/** One step played backwards: each hand starts where it ended. */
export function playedBackwards(
  step: StepLocations | null
): StepLocations | null {
  return step
    ? {
        leftStart: step.leftEnd,
        leftEnd: step.leftStart,
        rightStart: step.rightEnd,
        rightEnd: step.rightStart,
      }
    : null;
}

/**
 * Which rows of the card are the row above them played backwards. Rewound
 * alone and "Rewound + X" play every repeat backwards, and "Rewound, then X"
 * does too, since X also repeats the backwards pair. "X, then Rewound"
 * plays X's rows as they are, then the second half starts with the last row
 * backwards; the rest of that half keeps the order of the row above it.
 */
export function rowsBackwards(chosen: LoopRecipe, rows: number): boolean[] {
  const copies = Math.max(0, rows - 1);
  const rewound = chosen.changes.includes("rewound");
  return Array.from({ length: copies }, (_, copy) =>
    !rewound ? false : chosen.rewound !== "last" || copy + 1 === rows / 2
  );
}

/**
 * How each row below the first differs from the row above it, given where
 * the hands go in every step of every row. A backwards row starts where the
 * row above ended, so it is matched against that row's last step played
 * backwards, not its first.
 */
export function rowMoves(
  chosen: LoopRecipe,
  rows: readonly (readonly (StepLocations | null)[])[]
): { changes: RowChange[]; backwards: boolean[] } {
  const backwards = rowsBackwards(chosen, rows.length);
  const changes = backwards.map((back, copy) => {
    const above = rows[copy]!;
    const from = back
      ? playedBackwards(above.at(-1) ?? null)
      : (above[0] ?? null);
    return rowChange(chosen, from, rows[copy + 1]![0] ?? null);
  });
  return { changes, backwards };
}

/**
 * The turn or mirror that takes a row's change back. A copy draws the step it
 * will land as under this, so once it has turned it is exactly that step.
 */
export function rowChangeUndo(change: RowChange): string {
  switch (change) {
    case "r90":
      return "rotate(-90deg)";
    case "r180":
      return "rotate(-180deg)";
    case "r270":
      return "rotate(90deg)";
    default:
      // A mirror takes itself back.
      return rowChangeTransform(change);
  }
}

/** The CSS turn or mirror that a copy makes while it travels down a row. */
export function rowChangeTransform(change: RowChange): string {
  switch (change) {
    case "r90":
      return "rotate(90deg)";
    case "r180":
      return "rotate(180deg)";
    case "r270":
      return "rotate(-90deg)";
    case "mx":
      return "scaleX(-1)";
    case "my":
      return "scaleY(-1)";
    case "mnw":
      return `${DIAGONAL.mnw} scaleY(-1) ${DIAGONAL_BACK.mnw}`;
    case "mne":
      return `${DIAGONAL.mne} scaleY(-1) ${DIAGONAL_BACK.mne}`;
    default:
      return "none";
  }
}

// A mirror across a diagonal is a flip across a line laid at 45 degrees.
const DIAGONAL = { mnw: "rotate(45deg)", mne: "rotate(-45deg)" } as const;
const DIAGONAL_BACK = { mnw: "rotate(-45deg)", mne: "rotate(45deg)" } as const;

/**
 * Where a copy's turn starts. A diagonal mirror starts as the same flip at
 * full height, so the copy folds across its line instead of tumbling.
 */
export function rowChangeStart(change: RowChange): string {
  return change === "mnw" || change === "mne"
    ? `${DIAGONAL[change]} scaleY(1) ${DIAGONAL_BACK[change]}`
    : "none";
}
