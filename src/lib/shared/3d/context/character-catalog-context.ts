import { getContext, setContext } from "svelte";
import {
  CHARACTER_DEFINITIONS,
  type CharacterDefinition,
} from "../domain/character-model";
import { replacedByCast } from "../domain/local-cast-characters";
import { characterCatalogRevision } from "./character-catalog-revision.svelte";

const CHARACTER_CATALOG = Symbol("character-catalog");
type CharacterCatalog = () => readonly CharacterDefinition[];

/** A local generator can supply a live, availability-checked catalog. */
export function setCharacterCatalogContext(catalog: CharacterCatalog): void {
  setContext(CHARACTER_CATALOG, catalog);
}

/**
 * The shared catalog, re-read whenever a dev-only body joins it late, less
 * any older local body the cast has a newer body of (dev only; the id stays
 * in `CHARACTER_DEFINITIONS`). A new array each time, because a `$derived`
 * that got the same array back would not tell anything downstream that it
 * changed.
 */
export function defaultCharacterCatalog(): readonly CharacterDefinition[] {
  characterCatalogRevision();
  return CHARACTER_DEFINITIONS.filter(({ id }) => !replacedByCast(id));
}

export function getCharacterCatalogContext(): CharacterCatalog {
  return (
    getContext<CharacterCatalog | undefined>(CHARACTER_CATALOG) ??
    defaultCharacterCatalog
  );
}
