/**
 * What a person asks the LOOP tab for: which changes each repeat makes, and,
 * for a LOOP that turns, when the other changes happen.
 *
 * Austen's naming rule decides the timings: "+" is at the same time, "then"
 * is one after the other. A turning LOOP can change hands or invert while it
 * turns ("Rotated + Swapped"), after a whole round of turns ("Rotated, then
 * Swapped"), or invert while turning and change the rest after ("Rotated +
 * Inverted, then Swapped"). A reflection always waits for the turns to finish.
 *
 * Rewound plays steps backwards, and joins the other changes one of three
 * ways (Zeno's measure, 2026-11-26): "Rewound + Swapped" plays the steps,
 * then plays them backwards swapped; "Rewound, then Swapped" plays the steps
 * and plays them back, then all of that again swapped; "Swapped, then
 * Rewound" plays the whole Swapped LOOP, then all of it backwards. The first
 * two need a change that is done in two passes; the third works for any.
 *
 * A recipe is not yet one LOOP: whether it turns by quarters or halves, and
 * which line it reflects across, depend on where the person's steps end. So a
 * recipe opens into every exact spec it could run, and the steps pick one.
 */

import {
  determineEndPlacementsForSpec,
  LOOPComponent,
  loopSpecToWire,
  REFLECTION_AXES,
  REWOUND_ORDERS,
  symmetricSpec,
  type ComponentSpec,
  type LOOPSpec,
  type ReflectionAxis,
  type RewoundOrder,
} from "@tka/sequence-engine/loop";

export type LoopChange =
  | "rotated"
  | "reflected"
  | "swapped"
  | "inverted"
  | "rewound";

/** The order changes are named in, and the order the menu lists them. */
export const LOOP_CHANGES: readonly LoopChange[] = [
  "rotated",
  "reflected",
  "swapped",
  "inverted",
  "rewound",
];

/**
 * When the other changes happen in a LOOP that turns. "with" is also the only
 * timing of a LOOP that doesn't turn, where every change happens together.
 */
export type LoopTiming = "with" | "after" | "invertedWith";

export interface LoopRecipe {
  /** In naming order, never empty. */
  readonly changes: readonly LoopChange[];
  /** When the changes other than Rewound happen among themselves. */
  readonly timing: LoopTiming;
  /**
   * How Rewound joins the other changes: "with" is "Rewound + X", "first" is
   * "Rewound, then X", "last" is "X, then Rewound". Present only when
   * Rewound is mixed with something.
   */
  readonly rewound?: RewoundOrder;
}

/** One row of the menu for a set of changes. */
export interface LoopWay {
  readonly timing: LoopTiming;
  readonly rewound?: RewoundOrder;
}

/** One exact LOOP a recipe can become. */
export interface LoopForm {
  readonly spec: LOOPSpec;
  /** How far one round turns: a half (2) or a quarter (4). Absent: no turn. */
  readonly turn?: 2 | 4;
  /** The line a reflection crosses. Absent: nothing reflects. */
  readonly axis?: ReflectionAxis;
}

const COMPONENT: Readonly<Record<LoopChange, LOOPComponent>> = {
  rotated: LOOPComponent.ROTATED,
  reflected: LOOPComponent.MIRRORED,
  swapped: LOOPComponent.SWAPPED,
  inverted: LOOPComponent.INVERTED,
  rewound: LOOPComponent.REWOUND,
};

export function sortChanges(changes: Iterable<LoopChange>): LoopChange[] {
  const set = new Set(changes);
  return LOOP_CHANGES.filter((change) => set.has(change));
}

/**
 * Adds or removes one change. The last change can't be taken away: a LOOP
 * always repeats some way.
 */
export function toggleChange(
  changes: readonly LoopChange[],
  change: LoopChange
): LoopChange[] {
  if (changes.includes(change)) {
    const rest = changes.filter((other) => other !== change);
    return rest.length > 0 ? rest : [...changes];
  }
  return sortChanges([...changes, change]);
}

const withoutRewound = (changes: readonly LoopChange[]) =>
  changes.filter((change) => change !== "rewound");

const isRewoundMix = (changes: readonly LoopChange[]) =>
  changes.includes("rewound") && changes.length > 1;

/**
 * Whether these changes are done in two passes, so Rewound can join them by
 * "+" or "then": any mix of Reflected, Swapped and Inverted, and a half turn
 * only with Swapped and without a reflection. A half turn alone ends the
 * second pass back where the first began, and a half turn with a reflection
 * is the reflection across the other line.
 */
function isTwoPass(changes: readonly LoopChange[]): boolean {
  if (changes.length === 0) return false;
  if (!changes.includes("rotated")) return true;
  return changes.includes("swapped") && !changes.includes("reflected");
}

/**
 * The rows a set of changes offers, the plainest first. Without Rewound,
 * one per timing. With Rewound mixed in: "Rewound + X" and "Rewound, then X"
 * when X is done in two passes, then "X, then Rewound" for each of X's own
 * timings.
 */
export function waysFor(changes: readonly LoopChange[]): LoopWay[] {
  if (!isRewoundMix(changes))
    return timingsFor(changes).map((timing) => ({ timing }));
  const rest = withoutRewound(changes);
  const ways: LoopWay[] = isTwoPass(rest)
    ? [
        { timing: "with", rewound: "with" },
        { timing: "with", rewound: "first" },
      ]
    : [];
  for (const timing of timingsFor(rest)) ways.push({ timing, rewound: "last" });
  return ways;
}

/**
 * The timings a set of changes can take, the plainest first. A LOOP that
 * doesn't turn, or only turns, has one.
 */
export function timingsFor(changes: readonly LoopChange[]): LoopTiming[] {
  if (isRewoundMix(changes))
    return [...new Set(waysFor(changes).map((way) => way.timing))];
  if (!changes.includes("rotated") || changes.length === 1) return ["with"];
  const reflects = changes.includes("reflected");
  const inverts = changes.includes("inverted");
  const timings: LoopTiming[] = reflects ? ["after"] : ["with", "after"];
  // Inverted can also fall at every half of a quarter-turning LOOP, with or
  // without a change after the round: "¼ Rotated + ½ Inverted".
  if (inverts) timings.push("invertedWith");
  return timings;
}

/**
 * The recipe for these changes, taking the asked way when the changes offer
 * it and the nearest one when not: the same Rewound order, then the same
 * timing, then the plainest.
 */
export function recipe(
  changes: readonly LoopChange[],
  timing: LoopTiming = "with",
  rewound?: RewoundOrder
): LoopRecipe {
  const sorted = sortChanges(changes);
  const ways = waysFor(sorted);
  const way =
    ways.find((w) => w.timing === timing && w.rewound === rewound) ??
    ways.find((w) => w.rewound === rewound) ??
    ways.find((w) => w.timing === timing) ??
    ways[0]!;
  return {
    changes: sorted,
    timing: way.timing,
    ...(way.rewound ? { rewound: way.rewound } : {}),
  };
}

export function sameRecipe(a: LoopRecipe, b: LoopRecipe): boolean {
  return (
    a.timing === b.timing &&
    a.rewound === b.rewound &&
    a.changes.length === b.changes.length &&
    a.changes.every((change, index) => b.changes[index] === change)
  );
}

/** Every exact LOOP this recipe can become, quarter turns before half turns. */
export function formsFor(chosen: LoopRecipe): LoopForm[] {
  const { changes, timing } = chosen;
  if (changes.length === 0) return [];
  if (chosen.rewound) return rewoundMixForms(chosen, chosen.rewound);
  const others = changes.filter((change) => change !== "rotated");
  const axes: readonly (ReflectionAxis | undefined)[] = changes.includes(
    "reflected"
  )
    ? REFLECTION_AXES
    : [undefined];

  if (!changes.includes("rotated")) {
    return axes.map((axis) =>
      form(withPeriod(others, 2, axis), undefined, axis)
    );
  }

  // Whether some change waits for a whole round of turns, which makes the
  // LOOP two rounds long.
  const waits =
    timing !== "with" && others.some((change) => change !== "inverted");
  const forms: LoopForm[] = [];
  for (const turn of [4, 2] as const) {
    // Halves can't wait for the turns: two halves of a turn end where they
    // began, so "½ Rotated, then Swapped" would be the seed turned and
    // swapped at once, which "with" already is. Reflection is the exception,
    // because it never shares the turns.
    if (timing !== "with" && turn === 2 && !changes.includes("reflected"))
      continue;
    for (const axis of axes) {
      const components = new Map<LOOPComponent, ComponentSpec>([
        [LOOPComponent.ROTATED, { period: turn }],
      ]);
      for (const change of others) {
        components.set(
          COMPONENT[change],
          componentFor(change, timing, turn, axis, waits)
        );
      }
      forms.push(form(components, turn, axis));
    }
  }
  return forms;
}

/**
 * The other changes' own forms with Rewound joined to each. With "+" and
 * "then" the other changes are done in two passes, so a turn is the half.
 */
function rewoundMixForms(chosen: LoopRecipe, order: RewoundOrder): LoopForm[] {
  const own = formsFor({
    changes: withoutRewound(chosen.changes),
    timing: chosen.timing,
  });
  return own
    .filter((candidate) => order === "last" || candidate.turn !== 4)
    .map((candidate) => {
      const components = new Map(candidate.spec.left!.components);
      components.set(LOOPComponent.REWOUND, { period: 2, order });
      return form(components, candidate.turn, candidate.axis);
    });
}

function componentFor(
  change: LoopChange,
  timing: LoopTiming,
  turn: 2 | 4,
  axis: ReflectionAxis | undefined,
  waits: boolean
): ComponentSpec {
  if (change === "reflected") return { period: 2, reflectionAxis: axis! };
  if (timing === "with") return { period: turn };
  // Inverted laid over the finished LOOP falls at every half of each round of
  // turns: every half of the LOOP when it is one round long, every quarter
  // when the rest waits for a second round.
  if (timing === "invertedWith" && change === "inverted")
    return { period: waits ? 4 : 2, mode: "overlay" };
  return { period: 2 };
}

function withPeriod(
  changes: readonly LoopChange[],
  period: number,
  axis: ReflectionAxis | undefined
): Map<LOOPComponent, ComponentSpec> {
  return new Map(
    changes.map((change) => [
      COMPONENT[change],
      change === "reflected" ? { period, reflectionAxis: axis! } : { period },
    ])
  );
}

function form(
  components: Map<LOOPComponent, ComponentSpec>,
  turn: 2 | 4 | undefined,
  axis: ReflectionAxis | undefined
): LoopForm {
  return {
    spec: symmetricSpec(components),
    ...(turn ? { turn } : {}),
    ...(axis ? { axis } : {}),
  };
}

/** Every recipe the tab offers, for checks that walk all of them. */
export function allRecipes(): LoopRecipe[] {
  const recipes: LoopRecipe[] = [];
  for (let mask = 1; mask < 1 << LOOP_CHANGES.length; mask++) {
    const changes = LOOP_CHANGES.filter((_, index) => mask & (1 << index));
    for (const way of waysFor(changes))
      recipes.push(recipe(changes, way.timing, way.rewound));
  }
  return recipes;
}

/**
 * One string per recipe, for remembering it and telling recipes apart. A
 * recipe without a Rewound mix keeps the key it always had.
 */
export function recipeKey(chosen: LoopRecipe): string {
  const key = `${chosen.changes.join("+")}/${chosen.timing}`;
  return chosen.rewound ? `${key}/${chosen.rewound}` : key;
}

/** The change a recipe is known by: its colour and its mark. */
export function leadChange(chosen: LoopRecipe): LoopChange {
  return chosen.changes[0] ?? "rotated";
}

export function isSingle(chosen: LoopRecipe): boolean {
  return chosen.changes.length === 1;
}

/**
 * Whether a LOOP of this recipe keeps its name from this start. Measured on
 * every start and end of the diamond grid (Zeno's name check, 2026-11-26):
 * - A LOOP that turns, then swaps hands without reflecting, trades the hands
 *   back onto each other's paths only when they start together. From apart or
 *   adjacent the engine still builds it, but no repeat is the one its name
 *   promises, so the tab doesn't offer it there.
 * - From adjacent, a LOOP that turns, then reflects without swapping, gives
 *   each hand its own line. Austen named that Counterpart; until the name
 *   says so, the tab holds it back rather than call it plain Reflected.
 * - "X, then Rewound" keeps X's own rule. With "+" and "then" the other
 *   changes are done in two passes, which the rule passes from anywhere.
 */
export function keepsNameFrom(chosen: LoopRecipe, start: string): boolean {
  if (chosen.rewound)
    return keepsNameFrom(
      { changes: withoutRewound(chosen.changes), timing: chosen.timing },
      start
    );
  const has = (change: LoopChange) => chosen.changes.includes(change);
  if (!has("rotated")) return true;
  if (
    chosen.timing !== "with" &&
    has("swapped") &&
    !has("reflected") &&
    !start.startsWith("beta")
  )
    return false;
  if (start.startsWith("gamma") && has("reflected") && !has("swapped"))
    return false;
  return true;
}

const endsCache = new Map<string, readonly string[]>();

function endsFor(form: LoopForm, start: string): readonly string[] {
  const key = `${JSON.stringify(loopSpecToWire(form.spec))} ${start}`;
  let ends = endsCache.get(key);
  if (!ends) {
    ends = determineEndPlacementsForSpec(form.spec, start);
    endsCache.set(key, ends);
  }
  return ends;
}

/**
 * The exact LOOP this recipe becomes for steps that start and end here, or
 * null when they can't repeat this way yet. Rewound alone plays any steps
 * backwards, so any ending will do; a Rewound mix asks the engine like
 * every other recipe. Quarter turns come before half turns, and
 * the reflection lines go in the engine's order: where an ending fits more
 * than one, the first is the one the tab makes.
 */
export function formAt(
  chosen: LoopRecipe,
  start: string,
  end: string
): LoopForm | null {
  if (!start || !end) return null;
  const forms = formsFor(chosen);
  if (chosen.changes.length === 1 && chosen.changes[0] === "rewound")
    return forms[0] ?? null;
  if (!keepsNameFrom(chosen, start)) return null;
  return (
    forms.find((candidate) => endsFor(candidate, start).includes(end)) ?? null
  );
}

/**
 * True when every step closes this LOOP from this start, so no step in the
 * list is worth marking. Going backwards works from anywhere, and "Rewound,
 * then X" closes on any ending once X leaves the start where it is. Where
 * nothing can close, this is false, so the list says none of its steps do.
 */
export function closesFromAnyEnd(chosen: LoopRecipe, start: string): boolean {
  if (chosen.changes.length === 1 && chosen.changes[0] === "rewound")
    return true;
  if (!start || chosen.rewound !== "first" || !keepsNameFrom(chosen, start))
    return false;
  return formsFor(chosen).some(
    (candidate) => endsFor(candidate, start).length > 0
  );
}

/** Where a person's hands start, in the words the start picker uses. */
export type StartGroup = "apart" | "together" | "adjacent";

export const START_GROUPS: readonly StartGroup[] = [
  "apart",
  "together",
  "adjacent",
];

const GROUP_LETTER: Readonly<Record<StartGroup, string>> = {
  apart: "alpha",
  together: "beta",
  adjacent: "gamma",
};

/**
 * The starts of one group on one grid: the diamond grid's placements are the
 * odd-numbered ones, the box grid's the even ones. Adjacent hands have
 * sixteen placements, the others eight.
 */
export function startsOf(group: StartGroup, diamond: boolean): string[] {
  const count = group === "adjacent" ? 16 : 8;
  const letter = GROUP_LETTER[group];
  return Array.from({ length: count / 2 }, (_, index) => {
    const number = index * 2 + (diamond ? 1 : 2);
    return `${letter}${number}`;
  });
}

function groupOf(start: string): StartGroup | null {
  return (
    START_GROUPS.find((group) => start.startsWith(GROUP_LETTER[group])) ?? null
  );
}

/**
 * Whether steps from this start can ever close this recipe, whatever steps
 * follow: true exactly when some ending gives `formAt` a form. Rewound alone
 * closes from anywhere.
 */
export function canCloseFrom(chosen: LoopRecipe, start: string): boolean {
  if (!start) return false;
  if (chosen.changes.length === 1 && chosen.changes[0] === "rewound")
    return true;
  if (!keepsNameFrom(chosen, start)) return false;
  return formsFor(chosen).some(
    (candidate) => endsFor(candidate, start).length > 0
  );
}

/**
 * The start groups that hold at least one start this recipe can close from,
 * on the same grid as this start, in the start picker's order.
 */
export function closingStartGroups(
  chosen: LoopRecipe,
  start: string
): StartGroup[] {
  const number = Number(/\d+$/.exec(start)?.[0] ?? NaN);
  if (!groupOf(start) || Number.isNaN(number)) return [];
  const diamond = number % 2 === 1;
  return START_GROUPS.filter((group) =>
    startsOf(group, diamond).some((each) => canCloseFrom(chosen, each))
  );
}

/** A remembered recipe is only used when it is one the tab still offers. */
export function readRecipe(raw: unknown): LoopRecipe | null {
  if (!raw || typeof raw !== "object") return null;
  const { changes, timing, rewound } = raw as Partial<LoopRecipe>;
  if (!Array.isArray(changes) || changes.length === 0) return null;
  if (!changes.every((change) => LOOP_CHANGES.includes(change))) return null;
  if (rewound !== undefined && !REWOUND_ORDERS.includes(rewound)) return null;
  const read = recipe(changes, timing, rewound);
  return read.timing === timing &&
    read.rewound === rewound &&
    read.changes.length === changes.length
    ? read
    : null;
}

/** The same form found again in its recipe, by the spec it runs. */
export function findForm(chosen: LoopRecipe, spec: unknown): LoopForm | null {
  const wanted = JSON.stringify(spec);
  return (
    formsFor(chosen).find(
      (candidate) => JSON.stringify(loopSpecToWire(candidate.spec)) === wanted
    ) ?? null
  );
}
