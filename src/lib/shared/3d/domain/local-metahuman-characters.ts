/**
 * Bodies made on this PC from the site walk's audience (MetaHumans, finished
 * in E:/tka-characters with `tools/crowd/avatar.py`): the walker in winter
 * clothes and the fire performers. They have every bone of the hands, so the
 * prop rig can hold a staff or poi with them.
 *
 * MetaHuman's terms for serving a model file on the web are not settled, so
 * these files live only in the gitignored bake-off folder on this PC. They are
 * never in the repo, a build or the CDN, and the entries exist only in dev.
 * A scene asks `localBodyReady` before using one, so a machine without the
 * files keeps its ordinary bodies and never requests them.
 */
import { AVATAR_DEFINITIONS, type AvatarDefinition } from "@austencloud/scene-3d";

const BAKEOFF = "/models/avatars/bakeoff";

export interface LocalBody extends AvatarDefinition {
  /** Who in the site walk's audience this body was made from; the crowd leaves them out while the body is in use. */
  person: string;
}

/** The body the site walk's visitor walks as. */
export const WALKER_BODY: LocalBody = {
  id: "mh-walker",
  name: "Theo",
  modelPath: `${BAKEOFF}/mh-walker.glb`,
  icon: "fa-person",
  description: "MetaHuman in winter clothes, made on this PC",
  availability: "local-evaluation",
  person: "m02",
};

/** The fire performers, dressed for the stage, hands open for a prop. */
export const PERFORMER_BODIES: readonly LocalBody[] = [
  { id: "mh-performer-a", name: "Ines", modelPath: `${BAKEOFF}/mh-performer-a.glb`, icon: "fa-person-dress", description: "MetaHuman fire performer, made on this PC", availability: "local-evaluation", person: "f04" },
  { id: "mh-performer-b", name: "Kofi", modelPath: `${BAKEOFF}/mh-performer-b.glb`, icon: "fa-person", description: "MetaHuman fire performer, made on this PC", availability: "local-evaluation", person: "m04" },
  { id: "mh-performer-c", name: "Mara", modelPath: `${BAKEOFF}/mh-performer-c.glb`, icon: "fa-person-dress", description: "MetaHuman fire performer, made on this PC", availability: "local-evaluation", person: "f09" },
];

export const LOCAL_METAHUMAN_BODIES: readonly LocalBody[] = [WALKER_BODY, ...PERFORMER_BODIES];

const asked = new Map<string, Promise<boolean>>();

/** Whether this machine's dev server has the body's file. Always false in a build. */
export function localBodyReady(body: AvatarDefinition): Promise<boolean> {
  if (import.meta.env?.DEV !== true || typeof fetch !== "function") return Promise.resolve(false);
  let answer = asked.get(body.id);
  if (!answer) {
    answer = fetch(body.modelPath, { method: "HEAD" })
      .then((response) => response.ok && !(response.headers.get("Content-Type") ?? "").includes("html"))
      .catch(() => false);
    asked.set(body.id, answer);
  }
  return answer;
}

/**
 * Adds local bodies to the catalog, skipping any id it already holds, and
 * returns the ones it added. Callers decide whether they are in dev; the cast
 * (`local-cast-characters.ts`) adds its people through here too.
 */
export function addLocalCharacters(
  definitions: readonly AvatarDefinition[],
  catalog: AvatarDefinition[] = AVATAR_DEFINITIONS
): AvatarDefinition[] {
  const added: AvatarDefinition[] = [];
  for (const definition of definitions) {
    if (catalog.some(({ id }) => id === definition.id)) continue;
    catalog.push(definition);
    added.push(definition);
  }
  return added;
}

const bodyPerson = new Map<string, string>();

/**
 * Adds local bodies made from a person in the site walk's audience, and
 * remembers who each was made from, so a newer body of the same person (the
 * cast, `local-cast-characters.ts`) can take its place in the picker.
 */
export function addLocalBodies(
  bodies: readonly LocalBody[],
  catalog: AvatarDefinition[] = AVATAR_DEFINITIONS
): AvatarDefinition[] {
  for (const { id, person } of bodies) bodyPerson.set(id, person);
  return addLocalCharacters(
    bodies.map(({ person: _person, ...definition }) => definition),
    catalog
  );
}

/** Who a local body was made from, if it is one of those bodies. */
export function localBodyPerson(id: string): string | undefined {
  return bodyPerson.get(id);
}

if (import.meta.env?.DEV === true) addLocalBodies(LOCAL_METAHUMAN_BODIES);
