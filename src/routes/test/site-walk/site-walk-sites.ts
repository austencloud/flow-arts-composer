/**
 * The sites kept on this PC, as the dev server lists them, and what the page
 * shows first. The list comes only from the dev server's local read (see
 * src/config/vite-plugin-site-walk-sites.ts); anywhere else it is empty and
 * the page asks for a plan file as before.
 */

export const SITES_URL = "/__site-walk/sites";

export type SitePart = "plan" | "surroundings" | "banner";

export interface ListedSite {
  id: string;
  name: string;
  surroundings: boolean;
  banner: boolean;
}

/** The sites in the list's JSON. Anything else is an empty list. */
export function readSiteList(value: unknown): ListedSite[] {
  const list = (value as { sites?: unknown } | null)?.sites;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry): ListedSite[] => {
    if (!entry || typeof entry !== "object") return [];
    const { id, name, surroundings, banner } = entry as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || typeof name !== "string" || name === "") return [];
    return [{ id, name, surroundings: surroundings === true, banner: banner === true }];
  });
}

/** Asks the dev server for its list. A failed ask, an HTML page or bad JSON is an empty list. */
export async function fetchSiteList(fetcher: typeof fetch = fetch): Promise<ListedSite[]> {
  try {
    const response = await fetcher(SITES_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) return [];
    return readSiteList(await response.json());
  } catch {
    return [];
  }
}

export function sitePartUrl(site: ListedSite, part: SitePart): string {
  return `${SITES_URL}/${encodeURIComponent(site.id)}/${part}`;
}

export type SiteStart =
  /** A plan remembered in this browser already opened. */
  | { kind: "remembered" }
  /** The only site: open it with no card and no click. */
  | { kind: "open"; site: ListedSite }
  /** Several sites: the card lists them. */
  | { kind: "list" }
  /** No sites: the card asks for a plan file, as before. */
  | { kind: "card" };

export function chooseStart(rememberedOpened: boolean, sites: readonly ListedSite[]): SiteStart {
  if (rememberedOpened) return { kind: "remembered" };
  if (sites.length === 1) return { kind: "open", site: sites[0]! };
  if (sites.length > 1) return { kind: "list" };
  return { kind: "card" };
}

/** The scene's way back to the list: only when there is a list to choose from. */
export function offersSiteList(sites: readonly ListedSite[]): boolean {
  return sites.length > 1;
}
