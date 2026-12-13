/**
 * A LOOP's name, worked out from the LOOPSpec that will run.
 *
 * The type alone is not enough: by quarters, Generate and Extend build
 * different LOOPs for the same type, and Inverted can fall at every half or at
 * every quarter. So every caller passes the spec, never the type.
 *
 * "+" joins what happens at the same time, "then" what happens one round after
 * the other. ½ means at every half of the round, ¼ at every quarter. With
 * Rotated, every part before "then" carries its own fraction and the parts
 * after it carry none, except after "Rewound, then" (below); without Rotated
 * nothing carries one. The order is
 * Rotated, Reflected, Swapped, Inverted, and which line reflects is not part
 * of the name, with one exception: from an adjacent start, Extend's
 * "then Reflected" gives each hand its own line, and the name says
 * Counterpart straight after Reflected (Austen, 2026-11-26). The spec alone
 * does not say this, so the name needs the seed's start.
 *
 * Rewound joins the rest one of three ways. "Rewound + Swapped" plays the
 * steps, then plays them backwards swapped; "Rewound, then Swapped" plays the
 * steps and plays them back, then all of that again swapped; "Swapped, then
 * Rewound" plays the whole Swapped LOOP, then all of it backwards. The rest
 * keeps the fractions its own name has before "then", and nothing after
 * "then" carries one, with one exception: in "Rewound, then ½ Rotated +
 * ½ Swapped" Rotated keeps its ½ (Austen, 2026-12-12) and every part beside
 * it carries its own (his rule of 2026-11-24).
 */

import {
  LOOPType as EngineLOOPType,
  Period as EnginePeriod,
  isSupportedLegacyLOOPType,
  legacyExtensionSpec,
  loopSpecFromWire,
  rewoundOrderOf,
  withoutRewound,
  type LOOPSpec,
  type LOOPSpecWire,
} from "@tka/sequence-engine/loop";
import {
  LOOPType,
  Period,
} from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import {
  parseLoopComponents,
  resolveLoopConfig,
} from "#lib/shared/create/services/loop-type-utils.js";
import { t } from "#lib/shared/i18n/i18n.svelte.js";

export type LoopNameWord =
  | "rotated"
  | "reflected"
  | "swapped"
  | "inverted"
  | "counterpart"
  | "rewound";

export interface LoopNameParts {
  /** What happens together in one round, with its fraction when it has one. */
  together: { word: LoopNameWord; every?: 2 | 4 }[];
  /** What changes for the whole next round. */
  then: LoopNameWord[];
  /**
   * The fraction every part of `then` carries. Only "Rewound, then" with
   * Rotated has one: "Rewound, then ½ Rotated + ½ Swapped".
   */
  thenEvery?: 2 | 4;
  /**
   * What changes once all of that is done, played over the whole of it. Only
   * "X, then Rewound" has this: ["rewound"].
   */
  afterwards?: LoopNameWord[];
}

/** Where the seed starts, when the name depends on it. */
export interface LoopNameStart {
  startPlacement?: string | null;
}

type Change = "reflected" | "swapped" | "inverted";
const CHANGES: readonly Change[] = ["reflected", "swapped", "inverted"];

const WORD_KEYS = {
  rotated: "generator_loop_rotated",
  reflected: "generator_loop_reflected",
  swapped: "generator_loop_swapped",
  inverted: "generator_loop_inverted",
  counterpart: "generator_loop_counterpart",
  rewound: "generator_loop_rewound",
} as const satisfies Record<LoopNameWord, string>;

function wordFor(component: string): LoopNameWord | null {
  // FLIPPED is the saved alias of Reflected on the horizontal line.
  if (component === "mirrored" || component === "flipped") return "reflected";
  return component in WORD_KEYS ? (component as LoopNameWord) : null;
}

/** The name in parts, or null for a mix the naming rule has no name for. */
export function loopNameParts(
  spec: LOOPSpec,
  start: LoopNameStart = {}
): LoopNameParts | null {
  const components = new Map<
    LoopNameWord,
    { period: number; overlay: boolean }
  >();
  const prop = spec.left ?? spec.right;
  for (const [component, value] of prop?.components ?? []) {
    const word = wordFor(component);
    if (!word) return null;
    components.set(word, {
      period: value.period,
      overlay: value.mode === "overlay",
    });
  }

  if (components.has("rewound")) {
    return components.size === 1
      ? { together: [{ word: "rewound" }], then: [] }
      : rewoundMixParts(spec);
  }

  const changes = CHANGES.filter((word) => components.has(word));
  const overlays = changes.filter((word) => components.get(word)!.overlay);
  const rotated = components.get("rotated");

  if (!rotated) {
    // Two passes, everything changing together. A change laid over a finished
    // Reflected or Swapped is refused by the engine.
    if (changes.length === 0 || (overlays.length > 0 && changes.length > 1))
      return null;
    return { together: changes.map((word) => ({ word })), then: [] };
  }

  if (!isFraction(rotated.period)) return null;
  const nested = changes.filter((word) => !overlays.includes(word));

  // A change shares Rotated's own passes only at Rotated's period, and a
  // reflection never does: it waits for the turning to finish.
  const fused =
    nested.length > 0 &&
    !nested.includes("reflected") &&
    nested.every((word) => components.get(word)!.period === rotated.period);

  const plus: { word: Change; every: 2 | 4 }[] = [];
  const then: Change[] = [];
  let rounds = 1;
  if (fused) {
    for (const word of nested) plus.push({ word, every: rotated.period });
  } else if (nested.length > 0) {
    if (nested.some((word) => components.get(word)!.period !== 2)) return null;
    rounds = 2;
    then.push(...nested);
  }

  // An overlay counts its blocks over the finished sequence; the name counts
  // them inside one round of turns.
  for (const word of overlays) {
    const perRound = components.get(word)!.period / rounds;
    if (perRound === 1) then.push(word);
    else if (isFraction(perRound) && perRound <= rotated.period)
      plus.push({ word, every: perRound });
    else return null;
  }

  const order = (word: Change) => CHANGES.indexOf(word);
  plus.sort((a, b) => order(a.word) - order(b.word));
  then.sort((a, b) => order(a) - order(b));
  const words: LoopNameWord[] = [...then];
  if (isCounterpart(then, start))
    words.splice(words.indexOf("reflected") + 1, 0, "counterpart");
  return {
    together: [{ word: "rotated", every: rotated.period }, ...plus],
    then: words,
  };
}

/**
 * From an adjacent start the two hands sit on neighbouring points, so a
 * reflection after the turning gives each hand its own line, at a right angle
 * to the other's. With Swapped the reflection uses the line between the hands,
 * one line for both, and stays plain Reflected.
 */
function isCounterpart(then: Change[], start: LoopNameStart): boolean {
  return (
    !!start.startPlacement?.startsWith("gamma") &&
    then.includes("reflected") &&
    !then.includes("swapped")
  );
}

/**
 * Rewound comes first in "Rewound + X": Austen, 2026-12-12, "Rewound first".
 * Set this to false to say "X + Rewound" instead.
 */
const REWOUND_LEADS = true;

function rewoundMixParts(spec: LOOPSpec): LoopNameParts | null {
  const prop = spec.left ?? spec.right;
  const order = rewoundOrderOf(prop);
  if (!prop || !order) return null;
  const rest = withoutRewound(prop);
  const parts = loopNameParts({
    left: spec.left && rest,
    right: spec.right && rest,
  });
  if (!parts) return null;
  const rewound = { word: "rewound" as const };
  if (order === "last") return { ...parts, afterwards: ["rewound"] };
  if (order === "with")
    return {
      together: REWOUND_LEADS
        ? [rewound, ...parts.together]
        : [...parts.together, rewound],
      then: parts.then,
    };
  const then = [...parts.together.map(({ word }) => word), ...parts.then];
  const rotated = parts.together.find(({ word }) => word === "rotated");
  if (!rotated?.every) return { together: [rewound], then };
  // The engine runs only one two-pass move after the rewind, so every part
  // shares Rotated's half. A mix of fractions would need a name of its own.
  if (
    parts.then.length > 0 ||
    parts.together.some(({ every }) => every !== rotated.every)
  )
    return null;
  return { together: [rewound], then, thenEvery: rotated.every };
}

function isFraction(value: number): value is 2 | 4 {
  return value === 2 || value === 4;
}

const NBSP = String.fromCharCode(0xa0);

function joinTogether(parts: string[]): string {
  return parts.reduce((first, next) =>
    t("generator_loop_name_together", { first, next })
  );
}

/** The LOOP's name in the language on screen. */
export function loopName(spec: LOOPSpec, start: LoopNameStart = {}): string {
  const parts = loopNameParts(spec, start);
  if (!parts) {
    const prop = spec.left ?? spec.right;
    return plainWords([...(prop?.components.keys() ?? [])]);
  }
  const together = joinTogether(
    parts.together.map(({ word, every }) => withFraction(word, every))
  );
  const then = parts.then.map((word) => withFraction(word, parts.thenEvery));
  const afterwards = (parts.afterwards ?? []).map((word) => withFraction(word));
  return [then, afterwards]
    .filter((words) => words.length > 0)
    .reduce(
      (first, words) =>
        t("generator_loop_name_then", { first, next: joinTogether(words) }),
      together
    );
}

function withFraction(word: LoopNameWord, every?: 2 | 4): string {
  const part = t(WORD_KEYS[word]);
  if (!every) return part;
  const name = t(
    every === 4 ? "generator_loop_name_quarter" : "generator_loop_name_half",
    { part }
  );
  // A fraction never ends a line away from its word.
  return name.replace(/([½¼]) /, `$1${NBSP}`);
}

/**
 * The words alone, for the rare place that knows only the type. It makes no
 * claim about halves or quarters.
 */
export function loopTypeWords(
  loopType: LOOPType | string | null | undefined
): string {
  return plainWords([...parseLoopComponents(loopType)]);
}

function plainWords(components: readonly string[]): string {
  const present = new Set(components.map(wordFor));
  const words = (
    ["rotated", ...CHANGES, "rewound"] as readonly LoopNameWord[]
  ).filter((word) => present.has(word));
  return words.length
    ? joinTogether(words.map((word) => t(WORD_KEYS[word])))
    : "";
}

/** The spec Extend runs for a LOOP type at the period its placements allow. */
export function extensionLoopSpec(
  loopType: LOOPType,
  period: Period
): LOOPSpec {
  return legacyExtensionSpec(
    toEngineLOOPType(loopType),
    period === Period.QUARTERED ? EnginePeriod.QUARTERED : EnginePeriod.HALVED
  );
}

/** The name of a LOOP whose spec is in wire form, as Generate carries it. */
export function loopNameFromWire(wire: LOOPSpecWire): string {
  return loopName(loopSpecFromWire(wire));
}

/**
 * The name of the LOOP Generate will run for its settings. A typed word that
 * nothing constrains is closed by Extend instead, so it takes Extend's name.
 */
export function generateLoopName(
  loopType: LOOPType | string,
  period: string | undefined,
  settings?: Parameters<typeof resolveLoopConfig>[2],
  closedByExtend = false
): string {
  if (closedByExtend && isExtendable(loopType)) {
    return loopName(
      extensionLoopSpec(
        loopType,
        period === Period.QUARTERED ? Period.QUARTERED : Period.HALVED
      )
    );
  }
  const { loopSpecWire } = resolveLoopConfig(loopType, period, settings);
  return loopSpecWire
    ? loopNameFromWire(loopSpecWire)
    : loopTypeWords(loopType);
}

function isExtendable(loopType: LOOPType | string): loopType is LOOPType {
  return isSupportedLegacyLOOPType(toEngineLOOPType(loopType as LOOPType));
}

export function toEngineLOOPType(loopType: LOOPType): EngineLOOPType {
  return loopType === LOOPType.STRICT_REWOUND
    ? EngineLOOPType.REWOUND
    : (loopType as unknown as EngineLOOPType);
}
