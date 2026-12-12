/**
 * The people kept on this PC for the site walk's audience: who there is, and
 * their files. Only this PC's dev server answers (`vite-plugin-site-walk-sites.ts`);
 * anywhere else the list is empty and the walk keeps its ordinary guests.
 */

import type { CastMember } from "./audience-plan";

const PEOPLE_PATH = "/__site-walk/people";

/** The usable members of a list read from disk; anything else is left out. */
export function readCast(list: unknown): CastMember[] {
  const people = (list as { people?: unknown } | null)?.people;
  if (!Array.isArray(people)) return [];
  return people.flatMap((entry): CastMember[] => {
    const { id, child, seat, seatHeight } = (entry ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || typeof child !== "boolean") return [];
    if (seat !== null && seat !== "chair" && seat !== "ground") return [];
    return [{ id, child, seat, seatHeight: typeof seatHeight === "number" ? seatHeight : 0 }];
  });
}

export async function fetchCast(): Promise<CastMember[]> {
  try {
    const response = await fetch(PEOPLE_PATH);
    if (!response.ok || !response.headers.get("Content-Type")?.includes("json")) return [];
    return readCast(await response.json());
  } catch {
    return [];
  }
}

export async function fetchPerson(id: string): Promise<ArrayBuffer> {
  const response = await fetch(`${PEOPLE_PATH}/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error(`${id}: ${response.status}`);
  return response.arrayBuffer();
}
