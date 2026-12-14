import { flushSync } from "svelte";
import { describe, expect, it, vi } from "vitest";
import type { AvatarDefinition } from "@austencloud/scene-3d";
import { defaultCharacterCatalog } from "../context/character-catalog-context";
import { CHARACTER_DEFINITIONS } from "./character-model";
import { watchCatalog } from "./local-cast-catalog-watch.svelte";
import { addLocalBodies } from "./local-metahuman-characters";
import {
  LOCAL_CAST_URL,
  castCharacter,
  loadLocalCast,
  type CastPerson,
} from "./local-cast-characters";

// An invented cast. The real one lives only in a git-ignored folder on one PC.
function person(n: number, sex: "f" | "m"): CastPerson {
  const key = `x${String(n).padStart(2, "0")}`;
  return {
    id: `cast-${key}`,
    person: key,
    name: `Test ${n}`,
    sex,
    heightM: 1.7,
    topM: 1.73,
    model: `/models/avatars/bakeoff/cast/${key}.glb`,
    portrait: `/models/avatars/bakeoff/cast/${key}.webp`,
    bytes: 8_000_000,
    hash: `abcdef00${String(n).padStart(2, "0")}`,
    pose: "stand",
    private: false,
  };
}

function castFile(people: CastPerson[]) {
  return { version: 1, made: "2026-12-13T00:00:00Z", people };
}

function answering(body: unknown, init: ResponseInit = { status: 200 }) {
  return vi.fn<typeof fetch>(async () =>
    typeof body === "string"
      ? new Response(body, init)
      : new Response(JSON.stringify(body), {
          ...init,
          headers: { "Content-Type": "application/json" },
        })
  );
}

describe("castCharacter", () => {
  it("maps a cast person to a local catalog entry with the hash in both URLs", () => {
    const definition = castCharacter(person(1, "f"));
    expect(definition).toEqual({
      id: "cast-x01",
      name: "Test 1",
      modelPath: "/models/avatars/bakeoff/cast/x01.glb?v=abcdef0001",
      thumbnailPath: "/models/avatars/bakeoff/cast/x01.webp?v=abcdef0001",
      icon: "fa-person-dress",
      description: "Cast body made on this PC",
      availability: "local-evaluation",
    });
    expect(castCharacter(person(2, "m")).icon).toBe("fa-person");
  });
});

describe("loadLocalCast", () => {
  it("adds one entry per person", async () => {
    const catalog: AvatarDefinition[] = [];
    const fetch = answering(castFile([person(3, "f"), person(4, "m")]));

    const added = await loadLocalCast({ dev: true, fetch, catalog });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(LOCAL_CAST_URL, expect.anything());
    expect(catalog.map(({ id }) => id)).toEqual(["cast-x03", "cast-x04"]);
    expect(added).toHaveLength(2);
  });

  it.each([
    ["a 404", answering("Not found", { status: 404 })],
    [
      "the app's HTML page in place of the file",
      answering("<!doctype html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    ],
    [
      "a file that does not parse",
      answering("{ not json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ],
    ["a file of the wrong shape", answering({ version: 1, people: "nobody" })],
    [
      "no server at all",
      vi.fn<typeof fetch>(async () =>
        Promise.reject(new TypeError("Failed to fetch"))
      ),
    ],
  ])("gives no entries and no error for %s", async (_label, fetch) => {
    const catalog: AvatarDefinition[] = [];
    await expect(loadLocalCast({ dev: true, fetch, catalog })).resolves.toEqual(
      []
    );
    expect(catalog).toEqual([]);
  });

  it("skips a person whose entry is incomplete and keeps the rest", async () => {
    const catalog: AvatarDefinition[] = [];
    const broken = {
      ...person(5, "f"),
      model: undefined,
    } as unknown as CastPerson;
    await loadLocalCast({
      dev: true,
      fetch: answering(castFile([broken, person(6, "m")])),
      catalog,
    });
    expect(catalog.map(({ id }) => id)).toEqual(["cast-x06"]);
  });

  it("adds nothing and fetches nothing outside dev", async () => {
    const catalog: AvatarDefinition[] = [];
    const fetch = answering(castFile([person(7, "f")]));
    await expect(
      loadLocalCast({ dev: false, fetch, catalog })
    ).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(catalog).toEqual([]);
  });

  it("adds nobody twice when loaded twice", async () => {
    const catalog: AvatarDefinition[] = [];
    const fetch = answering(castFile([person(8, "f"), person(9, "m")]));
    await loadLocalCast({ dev: true, fetch, catalog });
    const second = await loadLocalCast({ dev: true, fetch, catalog });
    expect(second).toEqual([]);
    expect(catalog.map(({ id }) => id)).toEqual(["cast-x08", "cast-x09"]);
  });

  it("reaches a picker that read the catalog before the cast arrived", async () => {
    const watch = watchCatalog(defaultCharacterCatalog);
    flushSync();
    const before = watch.seen.at(-1) ?? [];
    expect(before.some(({ id }) => id === "cast-x10")).toBe(false);

    await loadLocalCast({
      dev: true,
      fetch: answering(castFile([person(10, "f")])),
    });
    flushSync();

    const after = watch.seen.at(-1) ?? [];
    expect(after.some(({ id }) => id === "cast-x10")).toBe(true);
    expect(after).toHaveLength(before.length + 1);
    watch.stop();
  });
});

// An older local body made from the same person as a cast body: the cast body
// is the one the picker offers, but the older id stays findable by id.
describe("older local bodies the cast replaces", () => {
  function olderBody(key: string) {
    addLocalBodies([
      {
        id: `older-${key}`,
        name: `Older ${key}`,
        modelPath: `/models/avatars/bakeoff/older-${key}.glb`,
        availability: "local-evaluation",
        person: key,
      },
    ]);
    return `older-${key}`;
  }
  function castOf(n: number, key: string): CastPerson {
    return { ...person(n, "f"), id: `cast-${key}`, person: key };
  }
  const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id);

  it("leaves the older body out of the picker when the cast has that person", async () => {
    const older = olderBody("y01");
    await loadLocalCast({
      dev: true,
      fetch: answering(castFile([castOf(20, "y01")])),
    });
    expect(ids(defaultCharacterCatalog())).not.toContain(older);
    expect(ids(defaultCharacterCatalog())).toContain("cast-y01");
    expect(ids(CHARACTER_DEFINITIONS)).toContain(older);
  });

  it("keeps the older body when the cast lacks that person", async () => {
    const older = olderBody("y02");
    await loadLocalCast({
      dev: true,
      fetch: answering(castFile([castOf(21, "y03")])),
    });
    expect(ids(defaultCharacterCatalog())).toContain(older);
    expect(ids(CHARACTER_DEFINITIONS)).toContain(older);
  });

  it("keeps the older body when there is no cast", async () => {
    const older = olderBody("y04");
    await loadLocalCast({
      dev: true,
      fetch: answering("Not found", { status: 404 }),
    });
    expect(ids(defaultCharacterCatalog())).toContain(older);
    expect(ids(CHARACTER_DEFINITIONS)).toContain(older);
  });

  it("drops the older body from an open picker when the cast arrives late", async () => {
    const older = olderBody("y05");
    const watch = watchCatalog(defaultCharacterCatalog);
    flushSync();
    expect(ids(watch.seen.at(-1) ?? [])).toContain(older);

    await loadLocalCast({
      dev: true,
      fetch: answering(castFile([castOf(22, "y05")])),
    });
    flushSync();

    const after = ids(watch.seen.at(-1) ?? []);
    expect(after).not.toContain(older);
    expect(after).toContain("cast-y05");
    watch.stop();
  });
});
