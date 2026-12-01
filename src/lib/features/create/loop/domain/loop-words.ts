/**
 * Which words the LOOP tab uses for a LOOP: its name, and the sentence it
 * says once the steps can close and once the LOOP is made.
 *
 * One change keeps the words the tab has always had ("Rotated LOOP", "Turned
 * a quarter"). A mix is called by the app's LOOP name, "+" for what happens
 * at the same time and "then" for what follows a full round of turns. Until
 * the steps settle whether it turns by quarters or halves, the name goes
 * without its fractions. Rewound mixed in says how it joins: "Rewound +
 * Swapped", "Rewound, then Swapped" or "Swapped, then Rewound".
 */
import {
  loopName,
  loopNameParts,
  type LoopNameWord,
} from "#lib/shared/create/services/loop-name.js";
import { t } from "#lib/shared/i18n/i18n.svelte.js";
import {
  formsFor,
  isSingle,
  type LoopChange,
  type LoopForm,
  type LoopRecipe,
} from "./loop-recipe";

type Shape = "quarter" | "half" | Exclude<LoopChange, "rotated">;

function shapeOf(change: LoopChange, form: LoopForm | null): Shape {
  if (change !== "rotated") return change;
  return form?.turn === 4 ? "quarter" : "half";
}

export function familyNameKey(change: LoopChange) {
  return `create_loop_kind_${change}` as const;
}

/** The name with "LOOP" in it, where there is room to say it whole. */
export function familyFullKey(change: LoopChange) {
  return `create_loop_full_${change}` as const;
}

export function familyPlainKey(change: LoopChange) {
  return `create_loop_plain_${change}` as const;
}

export function readyKey(chosen: LoopRecipe, form: LoopForm | null) {
  return isSingle(chosen)
    ? (`create_loop_ready_${shapeOf(chosen.changes[0]!, form)}` as const)
    : "create_loop_ready_mix";
}

/** Says what the steps that close the LOOP are for. */
export function pickKey(count: number | null) {
  return count === 1 ? "create_loop_say_pick_one" : "create_loop_say_pick";
}

export function resultKey(chosen: LoopRecipe, form: LoopForm | null) {
  return isSingle(chosen)
    ? (`create_loop_result_${shapeOf(chosen.changes[0]!, form)}` as const)
    : "create_loop_result_mix";
}

const WORD_KEYS = {
  rotated: "generator_loop_rotated",
  reflected: "generator_loop_reflected",
  counterpart: "generator_loop_counterpart",
  swapped: "generator_loop_swapped",
  inverted: "generator_loop_inverted",
  rewound: "generator_loop_rewound",
} as const satisfies Record<LoopNameWord, string>;

function joinTogether(words: readonly LoopNameWord[]): string {
  return words
    .map((word) => t(WORD_KEYS[word]))
    .reduce((first, next) =>
      t("generator_loop_name_together", { first, next })
    );
}

/**
 * The name of what the person chose, before the steps say how far it turns:
 * "Rotated, then Swapped" rather than "¼ Rotated, then Swapped", and
 * "Rewound + Rotated + Swapped" rather than "Rewound + ½ Rotated + ½
 * Swapped".
 */
export function recipeName(chosen: LoopRecipe): string {
  if (isSingle(chosen)) return t(familyNameKey(chosen.changes[0]!));
  const sample = formsFor(chosen)[0];
  const parts = sample ? loopNameParts(sample.spec) : null;
  if (!parts) return joinTogether(chosen.changes);
  // "¼ Rotated + ½ Inverted" has no "then" to tell it from "Rotated +
  // Inverted", so only its fractions say what it is. It turns by quarters
  // alone, so they hold for any steps. The same holds with ", then
  // Rewound" after it.
  if (chosen.timing !== "with" && parts.then.length === 0)
    return loopName(sample!.spec);
  return [parts.then, parts.afterwards ?? []]
    .filter((words) => words.length > 0)
    .reduce(
      (first, words) =>
        t("generator_loop_name_then", { first, next: joinTogether(words) }),
      joinTogether(parts.together.map(({ word }) => word))
    );
}

/**
 * The name at its most exact: the whole name for one change ("Rotated
 * LOOP"), and for a mix the LOOP name with its fractions once the steps have
 * settled them.
 */
export function exactName(chosen: LoopRecipe, form: LoopForm | null): string {
  if (isSingle(chosen)) return t(familyFullKey(chosen.changes[0]!));
  return form ? loopName(form.spec) : recipeName(chosen);
}
