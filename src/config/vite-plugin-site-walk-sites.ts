/**
 * Vite Plugin: the site walk's local sites (dev server only)
 *
 * A gig's site plan is a client's venue, so it never goes in the repo. On this
 * PC a gitignored manifest, `.local/site-walk/sites.json` under the dev
 * server's working directory, lists the sites kept here:
 *
 *   { "sites": [ { "id", "name", "plan", "surroundings"?, "banner"? } ], "people"? }
 *
 * where plan, surroundings and banner are absolute paths, and people is the
 * folder of the audience's figures (`.local/site-walk/people` when left out).
 * Those figures are made and kept on this PC and may not be handed out, so they
 * are never in the repo or a build either. Four reads serve /test/site-walk:
 *
 *   GET /__site-walk/sites               id, name, and which parts exist; never a path
 *   GET /__site-walk/sites/<id>/<part>   one part's file, part = plan | surroundings | banner
 *   GET /__site-walk/people              who there is: the folder's people.json
 *   GET /__site-walk/people/<id>         one person's file
 *
 * The plugin applies to `vite dev` only and has no build or preview hooks, so
 * the production build and its prerender never see it. It answers only
 * requests from this computer, and the URL only names an id and a part: the
 * file path always comes from the manifest. A missing or malformed manifest
 * is an empty list.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { isLocalDevRequest } from "./vite-plugin-local-only";

export const SITE_WALK_SITES_PATH = "/__site-walk/sites";
export const SITE_WALK_PEOPLE_PATH = "/__site-walk/people";
export const SITE_WALK_MANIFEST = path.join(".local", "site-walk", "sites.json");
export const SITE_WALK_PEOPLE = path.join(".local", "site-walk", "people");

const PARTS = ["plan", "surroundings", "banner"] as const;
type Part = (typeof PARTS)[number];
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const LOOPBACK_CLIENTS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const PICTURE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export interface ManifestSite {
  id: string;
  name: string;
  plan: string;
  surroundings?: string;
  banner?: string;
}

function absolutePath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && path.isAbsolute(value);
}

/** The usable sites in a manifest's text. Anything unreadable is left out; a bad file is an empty list. */
export function readManifest(text: string): ManifestSite[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const list = (parsed as { sites?: unknown } | null)?.sites;
  if (!Array.isArray(list)) return [];
  const sites: ManifestSite[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const { id, name, plan, surroundings, banner } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !ID.test(id) || sites.some((site) => site.id === id)) continue;
    if (typeof name !== "string" || name.trim() === "" || !absolutePath(plan)) continue;
    sites.push({
      id,
      name: name.trim(),
      plan,
      ...(absolutePath(surroundings) ? { surroundings } : {}),
      ...(absolutePath(banner) ? { banner } : {}),
    });
  }
  return sites;
}

async function manifestText(root: string): Promise<string> {
  try {
    return await fs.readFile(path.join(root, SITE_WALK_MANIFEST), "utf8");
  } catch {
    return "";
  }
}

/** The folder the audience's figures are in: the manifest's own, or the usual one beside it. */
export function peopleFolder(text: string, root: string): string {
  try {
    const folder = (JSON.parse(text) as { people?: unknown } | null)?.people;
    if (absolutePath(folder)) return folder;
  } catch {
    // No manifest, or a broken one: the usual folder.
  }
  return path.join(root, SITE_WALK_PEOPLE);
}

/** From this computer's own browser: a loopback socket, a local host name, no proxy headers, no other site. */
export function fromThisComputer(req: IncomingMessage): boolean {
  if (!LOOPBACK_CLIENTS.has(req.socket?.remoteAddress ?? "")) return false;
  if (!isLocalDevRequest(req.headers)) return false;
  const fetchSite = req.headers["sec-fetch-site"];
  return fetchSite === undefined || fetchSite === "same-origin" || fetchSite === "none";
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer): void {
  res.statusCode = status;
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

const notFound = (res: ServerResponse) => send(res, 404, "text/plain; charset=utf-8", "Not found\n");

function contentType(part: Part, file: string): string {
  if (part !== "banner") return "application/json; charset=utf-8";
  return PICTURE_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

async function sendPeople(res: ServerResponse, rest: string, folder: string): Promise<void> {
  const match = /^\/([^/]+)$/.exec(rest);
  if (rest !== "" && !(match && ID.test(match[1]!))) return notFound(res);
  try {
    const body = await fs.readFile(path.join(folder, match ? `${match[1]}.person` : "people.json"));
    send(res, 200, match ? "application/octet-stream" : "application/json; charset=utf-8", body);
  } catch {
    notFound(res);
  }
}

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * Answers the four reads; returns false for any other URL so the next
 * middleware takes it. `root` is the folder the manifest is read under.
 */
export async function handleSiteWalkSites(req: IncomingMessage, res: ServerResponse, root: string): Promise<boolean> {
  const pathname = new URL(req.url ?? "/", "http://local").pathname;
  const people = under(pathname, SITE_WALK_PEOPLE_PATH);
  if (!people && !under(pathname, SITE_WALK_SITES_PATH)) return false;
  if (!fromThisComputer(req)) {
    send(res, 403, "text/plain; charset=utf-8", "This computer only\n");
    return true;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "text/plain; charset=utf-8", "Method not allowed\n");
    return true;
  }
  const manifest = await manifestText(root);
  if (people) {
    await sendPeople(res, pathname.slice(SITE_WALK_PEOPLE_PATH.length), peopleFolder(manifest, root));
    return true;
  }
  const sites = readManifest(manifest);
  if (pathname === SITE_WALK_SITES_PATH) {
    const list = sites.map((site) => ({
      id: site.id,
      name: site.name,
      surroundings: !!site.surroundings,
      banner: !!site.banner,
    }));
    send(res, 200, "application/json; charset=utf-8", JSON.stringify({ sites: list }));
    return true;
  }
  const match = /^\/([^/]+)\/([^/]+)$/.exec(pathname.slice(SITE_WALK_SITES_PATH.length));
  const site = match ? sites.find((candidate) => candidate.id === match[1]) : undefined;
  const part = PARTS.find((name) => name === match?.[2]);
  const file = site && part ? site[part] : undefined;
  if (!file || !part) {
    notFound(res);
    return true;
  }
  let body: Buffer;
  try {
    body = await fs.readFile(file);
  } catch {
    notFound(res);
    return true;
  }
  send(res, 200, contentType(part, file), body);
  return true;
}

export function siteWalkSitesPlugin(root: string = process.cwd()): Plugin {
  return {
    name: "tka-site-walk-sites",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
        handleSiteWalkSites(req, res, root).then((handled) => {
          if (!handled) next();
        }, next);
      });
    },
  };
}
