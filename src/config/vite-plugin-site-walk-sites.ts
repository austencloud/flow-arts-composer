/**
 * Vite Plugin: the site walk's local sites (dev server only)
 *
 * A gig's site plan is a client's venue, so it never goes in the repo. On this
 * PC a gitignored manifest, `.local/site-walk/sites.json` under the dev
 * server's working directory, lists the sites kept here:
 *
 *   { "sites": [ { "id", "name", "plan", "surroundings"?, "banner"? } ] }
 *
 * where plan, surroundings and banner are absolute paths. Two reads serve it
 * to /test/site-walk:
 *
 *   GET /__site-walk/sites               id, name, and which parts exist; never a path
 *   GET /__site-walk/sites/<id>/<part>   one part's file, part = plan | surroundings | banner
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
export const SITE_WALK_MANIFEST = path.join(".local", "site-walk", "sites.json");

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

async function loadManifest(root: string): Promise<ManifestSite[]> {
  try {
    return readManifest(await fs.readFile(path.join(root, SITE_WALK_MANIFEST), "utf8"));
  } catch {
    return [];
  }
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

/**
 * Answers the two reads; returns false for any other URL so the next
 * middleware takes it. `root` is the folder the manifest is read under.
 */
export async function handleSiteWalkSites(req: IncomingMessage, res: ServerResponse, root: string): Promise<boolean> {
  const pathname = new URL(req.url ?? "/", "http://local").pathname;
  if (pathname !== SITE_WALK_SITES_PATH && !pathname.startsWith(`${SITE_WALK_SITES_PATH}/`)) return false;
  if (!fromThisComputer(req)) {
    send(res, 403, "text/plain; charset=utf-8", "This computer only\n");
    return true;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "text/plain; charset=utf-8", "Method not allowed\n");
    return true;
  }
  const sites = await loadManifest(root);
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
