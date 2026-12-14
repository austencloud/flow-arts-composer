/**
 * The whole cast in the character picker, in dev on this PC only.
 *
 * The cast is built outside this repo and written, with a portrait each and a
 * list (`cast.json`), into the gitignored bake-off folder. Like the MetaHuman
 * bodies beside this file, none of it is ever in the repo, a build or the
 * CDN, and the people's names reach the picker only from that list at run
 * time.
 *
 * In dev the list is fetched once at start-up and one catalog entry is added
 * per person. Only the list and, when the picker shows them, the portraits
 * are fetched; a body loads when someone picks it. A machine without the
 * folder, or a production build, adds nobody and fetches nothing.
 *
 * The list can arrive after the picker has read the catalog, so adding bumps
 * the catalog revision the default catalog reads (`character-catalog-context`).
 * An older local body made from someone in the cast leaves the picker then;
 * its id stays in the catalog.
 */
import {
  AVATAR_DEFINITIONS,
  type AvatarDefinition,
} from "@austencloud/scene-3d";
import { markCharacterCatalogChanged } from "../context/character-catalog-revision.svelte";
import {
  addLocalCharacters,
  localBodyPerson,
} from "./local-metahuman-characters";

export const LOCAL_CAST_URL = "/models/avatars/bakeoff/cast/cast.json";

/** One person in `cast.json`, as the cast build writes it. */
export interface CastPerson {
  id: string;
  person: string;
  name: string;
  sex: string;
  heightM: number;
  topM: number;
  model: string;
  portrait: string;
  bytes: number;
  /** First ten hex characters of the model's SHA-256; changes when the person is rebuilt. */
  hash: string;
  pose: string;
  private: boolean;
}

/** A rebuilt person gets new URLs, so the browser never shows last build's body or face. */
function versioned(path: string, hash: string): string {
  return hash
    ? `${path}${path.includes("?") ? "&" : "?"}v=${encodeURIComponent(hash)}`
    : path;
}

export function castCharacter(person: CastPerson): AvatarDefinition {
  return {
    id: person.id,
    name: person.name,
    modelPath: versioned(person.model, person.hash),
    thumbnailPath: versioned(person.portrait, person.hash),
    icon: person.sex === "f" ? "fa-person-dress" : "fa-person",
    description: "Cast body made on this PC",
    availability: "local-evaluation",
  };
}

function isCastPerson(value: unknown): value is CastPerson {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    ["id", "name", "model", "portrait"].every(
      (key) => typeof entry[key] === "string" && entry[key] !== ""
    ) &&
    (entry.hash === undefined || typeof entry.hash === "string")
  );
}

async function readCast(
  fetcher: typeof fetch,
  url: string
): Promise<CastPerson[]> {
  try {
    const response = await fetcher(url, { cache: "no-cache" });
    // A dev server without the file can answer with the app's HTML page.
    if (
      !response.ok ||
      (response.headers.get("Content-Type") ?? "").includes("html")
    )
      return [];
    const file = (await response.json()) as { people?: unknown };
    if (!Array.isArray(file?.people)) return [];
    return file.people
      .filter(isCastPerson)
      .map((person) => ({ ...person, hash: person.hash ?? "" }));
  } catch {
    return [];
  }
}

const castPeople = new Set<string>();

/**
 * Whether an older local body was made from someone the cast has a body of.
 * The picker offers the cast body instead; the older id stays in the catalog
 * so saved settings and pages that ask for it by id still find it.
 */
export function replacedByCast(id: string): boolean {
  const person = localBodyPerson(id);
  return person !== undefined && castPeople.has(person);
}

export interface LoadLocalCastOptions {
  /** Defaults to the build's own answer; false adds nobody and fetches nothing. */
  dev?: boolean;
  fetch?: typeof fetch;
  catalog?: AvatarDefinition[];
  url?: string;
}

/** Adds the cast to the catalog and returns who was added (nobody twice). */
export async function loadLocalCast({
  dev = import.meta.env?.DEV === true,
  fetch: fetcher = globalThis.fetch,
  catalog = AVATAR_DEFINITIONS,
  url = LOCAL_CAST_URL,
}: LoadLocalCastOptions = {}): Promise<readonly AvatarDefinition[]> {
  if (!dev || typeof fetcher !== "function") return [];
  const people = await readCast(fetcher, url);
  let newPeople = 0;
  for (const { person } of people) {
    if (typeof person !== "string" || castPeople.has(person)) continue;
    castPeople.add(person);
    newPeople += 1;
  }
  const added = addLocalCharacters(people.map(castCharacter), catalog);
  if (added.length > 0 || newPeople > 0) markCharacterCatalogChanged();
  return added;
}

// In the browser in dev, start as soon as the catalog module loads. Not on
// the dev server's own render, and not under the unit tests, which call
// `loadLocalCast` with their own list.
if (
  import.meta.env?.DEV === true &&
  import.meta.env?.MODE !== "test" &&
  typeof window !== "undefined"
) {
  void loadLocalCast();
}
