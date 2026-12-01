import { loopSpecToWire } from "@tka/sequence-engine/loop";
import { LOOP_FAMILIES } from "../domain/loop-families";
import {
  findForm,
  readRecipe,
  recipe,
  type LoopForm,
  type LoopRecipe,
} from "../domain/loop-recipe";

/**
 * What the LOOP tab remembers on this device: the LOOP a person last chose,
 * which steps on the grid are a LOOP made here, and whether they have met the
 * explainer. The steps themselves are Construct's and are kept with
 * Construct's. Storage can be full, blocked or wiped; every read and write
 * carries on without it.
 */

const RECIPE_KEY = "tka-loop-tab-recipe";
// Before mixes, the tab kept only one of the five kinds.
const FAMILY_KEY = "tka-loop-tab-family";
const SEEN_KEY = "tka-loop-tab-explained";
const MADE_KEY = "tka-loop-tab-made";

/** Enough to know a LOOP made here again after the page is reloaded. */
export interface MadeRecord {
  /** The steps the LOOP is made of, by their ids. */
  ids: string;
  recipe: LoopRecipe;
  form: LoopForm;
  partLength: number;
}

export interface LoopTabMemory {
  loadRecipe(): LoopRecipe | null;
  saveRecipe(chosen: LoopRecipe): void;
  loadMade(): MadeRecord | null;
  saveMade(record: MadeRecord): void;
  hasSeenExplainer(): boolean;
  markExplainerSeen(): void;
}

export function createLoopTabMemory(): LoopTabMemory {
  return {
    loadRecipe() {
      try {
        return (
          readStoredRecipe(localStorage.getItem(RECIPE_KEY)) ??
          readFamily(localStorage.getItem(FAMILY_KEY))
        );
      } catch {
        return null;
      }
    },
    saveRecipe(chosen) {
      try {
        localStorage.setItem(RECIPE_KEY, JSON.stringify(chosen));
      } catch {
        // The tab simply opens on Rotated next time.
      }
    },
    loadMade() {
      try {
        return readMade(localStorage.getItem(MADE_KEY));
      } catch {
        return null;
      }
    },
    saveMade(record) {
      try {
        localStorage.setItem(MADE_KEY, writeMade(record));
      } catch {
        // After a reload the tab takes the LOOP for steps still being built.
      }
    },
    hasSeenExplainer() {
      try {
        return localStorage.getItem(SEEN_KEY) === "1";
      } catch {
        return false;
      }
    },
    markExplainerSeen() {
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {
        // Meeting the explainer twice is harmless.
      }
    },
  };
}

/** A stored recipe is only used when the tab still offers it. */
export function readStoredRecipe(raw: string | null): LoopRecipe | null {
  if (!raw) return null;
  return readRecipe(JSON.parse(raw));
}

/** One of the five kinds, as the tab stored it before mixes. */
export function readFamily(raw: string | null): LoopRecipe | null {
  const family = LOOP_FAMILIES.find(({ id }) => id === raw)?.id;
  return family ? recipe([family]) : null;
}

export function writeMade(record: MadeRecord): string {
  return JSON.stringify({
    ids: record.ids,
    recipe: record.recipe,
    spec: loopSpecToWire(record.form.spec),
    partLength: record.partLength,
  });
}

/**
 * A stored LOOP is only used when its recipe and its exact form still exist.
 * One stored before mixes has neither and is left alone: the steps stay on
 * the grid, and the tab takes them for steps being built.
 */
export function readMade(raw: string | null): MadeRecord | null {
  if (!raw) return null;
  const stored = JSON.parse(raw) as {
    ids?: unknown;
    recipe?: unknown;
    spec?: unknown;
    partLength?: unknown;
  } | null;
  const chosen = readRecipe(stored?.recipe);
  const form = chosen && findForm(chosen, stored?.spec);
  if (!chosen || !form) return null;
  if (typeof stored?.ids !== "string" || !Number.isInteger(stored.partLength))
    return null;
  const partLength = stored.partLength as number;
  return partLength > 0
    ? { ids: stored.ids, recipe: chosen, form, partLength }
    : null;
}
