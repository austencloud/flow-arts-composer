import { dev } from "$app/env";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import {
  isFirebaseAuthHandlerPath,
  proxyFirebaseAuthHandler,
} from "#lib/server/auth/firebase-auth-handler-proxy.js";
import {
  isMetaOAuthProxyPath,
  proxyMetaOAuthRequest,
} from "#lib/server/auth/meta-oauth-proxy.js";
import {
  createLandingPageTransformer,
  shouldPreloadRouteAsset,
} from "#lib/server/performance/landing-preload-policy.js";
import { normalizeModuleId } from "#lib/shared/navigation/config/module-definitions.js";
import { stripCarryParam } from "#lib/shared/carry/carry-param.js";
import { inlineSelfTimingBar } from "#lib/server/performance/self-timing-bar-inline.js";
import { inlineOverture } from "#lib/server/performance/overture-inline.js";
import { injectAppShellHead } from "#lib/server/seo/app-shell-head.js";
import { guardInternalRoute } from "./config/build-flags";
import { getRequestEvent, read } from "$app/server";
import { rtlLocales } from "#lib/shared/i18n/i18n.svelte.js";
import {
  catalogAssetPath,
  isLocalizedPublicPath,
  localizeHref,
  splitLocalePath,
  type SeoLocale,
} from "#lib/shared/i18n/seo-locales.js";
import deCatalogUrl from "../messages/de.json?url";
import esCatalogUrl from "../messages/es.json?url";
import frCatalogUrl from "../messages/fr.json?url";
import itCatalogUrl from "../messages/it.json?url";
import ptCatalogUrl from "../messages/pt.json?url";

/**
 * Catalogs for the localized public pages (/de/guide/..., see
 * seo-locales.ts). Imported as asset URLs and read on demand, so they ship as
 * static files instead of growing the Worker toward Cloudflare's 25 MiB cap.
 * In practice only the prerender reads them: the language pages are static.
 */
const PAGE_CATALOG_URL: Record<SeoLocale, string> = {
  de: deCatalogUrl,
  es: esCatalogUrl,
  fr: frCatalogUrl,
  it: itCatalogUrl,
  pt: ptCatalogUrl,
};
const pageCatalogs = new Map<SeoLocale, Promise<Record<string, string>>>();

function pageCatalog(locale: SeoLocale): Promise<Record<string, string>> {
  let catalog = pageCatalogs.get(locale);
  if (!catalog) {
    catalog = read(
      catalogAssetPath(PAGE_CATALOG_URL[locale])
    ).json() as Promise<Record<string, string>>;
    // The dev server serves edited catalogs fresh; keep them uncached there.
    if (!dev) pageCatalogs.set(locale, catalog);
  }
  return catalog;
}

// t() runs in the browser and in workers too, where importing `$app/server`
// would break the bundle. Hand it SvelteKit's request accessor from this
// server entry instead; the accessor holds no state, so overlapping renders
// each read their own request's language.
(
  globalThis as typeof globalThis & {
    __tkaRequestEvent?: typeof getRequestEvent;
  }
).__tkaRequestEvent = getRequestEvent;

/**
 * Whether a request is for the dev-only harnesses under `/test`.
 *
 * Their pages already redirect production visitors through
 * src/routes/test/+layout.ts, but a layout load never runs for a `+server.ts`
 * endpoint or for the `__data.json` request that serves a `+page.server.ts`
 * load. Several harness endpoints and server loads carry no dev check of their
 * own, so they answered production requests until `handle` refused the tree.
 *
 * Matched on the route id rather than the URL. SvelteKit matches routes on the
 * decoded path, so `/%74est/avatar-bakeoff` reaches the avatar-bakeoff handler
 * even though its raw pathname does not start with `/test`.
 */
export function isTestHarnessRoute(
  routeId: string | null | undefined
): boolean {
  return routeId === "/test" || routeId?.startsWith("/test/") === true;
}

/**
 * `/[...appPath]` (src/routes/[...appPath]/+layout.ts) is the client-only app
 * shell (ssr=false) for every module path — /create, /browse, /settings, and
 * so on. Before this guard, ANY unmatched path fell through to it and got a
 * 200 with the empty SPA shell: a soft 404 that let junk URLs (typos, dead
 * links, scraper noise) sit in Search Console as "indexed, not really".
 *
 * This can't be gated from a `+layout.server.ts`/`+page.server.ts` load
 * function under that route: with ssr=false, SvelteKit skips running server
 * load functions for the initial document request entirely (verified by
 * curling a junk path against a dev server — a `load` there never executes,
 * confirmed via debug logging before this fix landed) and defers them to a
 * client-side fetch after hydration, so a `load`-level `error(404)` never
 * reaches the initial HTTP response. `handle` has no such caveat: it runs for
 * every request regardless of ssr, and `event.route.id`/`event.params` are
 * already populated when it's called — confirmed the same way — so the gate
 * lives here and answers with a real 404 before `resolve()` ever runs.
 *
 * Reuses `normalizeModuleId`, the exact function the client already uses to
 * decide whether a URL's first path segment is a real module (current
 * ModuleId values in MODULE_DEFINITIONS, plus every legacy alias in
 * MODULE_ID_MIGRATIONS — e.g. /discover, /dashboard, /realm). Because it's
 * the same registry the app routes with, this can't reject a path the app
 * itself would accept — see app-path-registry-guard.test.ts, which enumerates
 * every registered id and alias and asserts none 404 here.
 */
export function rejectUnknownAppPath(
  routeId: string | null | undefined,
  appPath: string | undefined
): Response | undefined {
  if (routeId !== "/[...appPath]") return undefined;

  const firstSegment = appPath?.split("/").filter(Boolean)[0]?.toLowerCase();
  if (firstSegment && normalizeModuleId(firstSegment)) return undefined;

  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain" },
  });
}

/**
 * The robots directive for a response, by the route that rendered it.
 *
 * A real module path under `/[...appPath]` (/browse, /create, /settings, ...)
 * is an app surface, not a landing page: the server sends an empty SPA shell
 * and everything on screen is signed-in, client-rendered state. None of them
 * are in the sitemap, yet Google found /browse through links and filed it as
 * a soft 404 (Search Console, 2026-09-23). The public pages that should rank
 * live in their own server-rendered routes; this keeps the app shells out of
 * the index. A header rather than a meta tag, because with ssr=false the
 * server never renders the page's <svelte:head>.
 *
 * The phone sign-in pages are unlisted admin tools, so they stay out too.
 */
const NOINDEX_ROUTES = new Set([
  "/[...appPath]",
  "/phone-sign-in",
  "/sign-in/[id]",
]);

export function robotsTagForRoute(
  routeId: string | null | undefined
): string | undefined {
  return routeId && NOINDEX_ROUTES.has(routeId) ? "noindex" : undefined;
}

/**
 * Check if a request is for a font file that needs CORS headers.
 * PostHog session replay needs to load these files from their replay domain.
 */
function isFontRequest(pathname: string): boolean {
  return (
    pathname.endsWith(".woff2") ||
    pathname.endsWith(".woff") ||
    pathname.endsWith(".ttf") ||
    pathname.endsWith(".otf") ||
    pathname.endsWith(".eot")
  );
}

/**
 * Check if a request is for a CSS file that needs CORS headers.
 * PostHog needs to read CSS rules for accurate replay.
 */
function isCssRequest(pathname: string): boolean {
  return pathname.endsWith(".css");
}

export const handle: Handle = async ({ event, resolve }) => {
  // Production sends every /test request (page, __data.json or endpoint) to
  // the gallery before any harness load or handler runs. guardInternalRoute()
  // throws SvelteKit's redirect, which answers a 307, or the JSON redirect the
  // client router follows when the request is for __data.json. On the dev
  // server it does nothing.
  if (isTestHarnessRoute(event.route?.id)) guardInternalRoute();

  // Firebase OAuth handler reverse proxy. MUST run before resolve(): it serves
  // /__/auth/* first-party on the app host so the Google/Facebook popup completes
  // (see firebase-auth-handler-proxy.ts). Returning here also skips SvelteKit's
  // CSRF origin check, which would 403 the cross-origin POSTs Firebase's handler
  // receives. The functions/__/auth/ Pages Function never ran under
  // adapter-cloudflare's _worker.js — this is the live path.
  if (isFirebaseAuthHandlerPath(event.url.pathname)) {
    return proxyFirebaseAuthHandler(event.request);
  }

  // Meta must redirect to an exact public URL, while the app secret and token
  // exchange stay in Firebase. Serve the branded URL through the same worker
  // layer as the existing Firebase auth handler proxy.
  if (isMetaOAuthProxyPath(event.url.pathname)) {
    return proxyMetaOAuthRequest(event.request);
  }

  // Handle console forwarding endpoint
  if (dev && event.url.pathname === "/api/console-forward") {
    if (event.request.method === "POST") {
      try {
        const body = await event.request.text();
        const data = JSON.parse(body) as { level?: string; message?: string };

        // Write directly to stdout (terminal)
        const timestamp = new Date().toLocaleTimeString();
        const logLine = `[${timestamp}] BROWSER ${data.level ?? "LOG"}: ${data.message ?? ""}`;
        process.stdout.write(logLine + "\n");

        return new Response("OK", { status: 200 });
      } catch {
        return new Response("Error", { status: 500 });
      }
    }
  }

  // Soft-404 gate for the /[...appPath] SPA shell — see rejectUnknownAppPath.
  // Runs after the proxies above: /__/auth/* and the Meta OAuth paths have no
  // route of their own, so they match /[...appPath] and would 404 here.
  const appPathRejection = rejectUnknownAppPath(
    event.route?.id,
    event.params?.appPath
  );
  if (appPathRejection) return appPathRejection;

  // A localized public page renders in its URL's language. The catalog rides
  // on this request so concurrent renders cannot swap languages.
  const { locale: pageLocale, path: pagePath } = splitLocalePath(
    event.url.pathname
  );
  const localizedLocale =
    pageLocale !== "en" && isLocalizedPublicPath(pagePath)
      ? pageLocale
      : undefined;
  if (localizedLocale) {
    event.locals.pageLocale = localizedLocale;
    event.locals.pageMessages = await pageCatalog(localizedLocale);
  }

  // Resolve the request with security headers
  const routePath = event.route?.id === "/" ? "/" : event.url.pathname;
  const transformLandingChunk = createLandingPageTransformer(routePath);
  // The client-only app shell never renders its own head; give link previews
  // a title, description and image (see app-shell-head.ts).
  const isAppShell = event.route?.id === "/[...appPath]";
  const response = await resolve(event, {
    preload: (asset) => shouldPreloadRouteAsset(routePath, asset),
    transformPageChunk: ({ html: chunk, done }) => {
      const shellChunk = isAppShell
        ? injectAppShellHead(chunk, event.url.pathname)
        : chunk;
      const html = inlineOverture(
        inlineSelfTimingBar(transformLandingChunk({ html: shellChunk, done }))
      );
      const lang = localizedLocale;
      if (!lang) return html;
      const dir = rtlLocales.includes(lang) ? "rtl" : "ltr";
      return html.replace(
        '<html lang="en"',
        `<html lang="${lang}" dir="${dir}"`
      );
    },
  });

  // A retired guide address redirects to its English successor. From a
  // localized page, keep the reader (and the prerendered meta refresh) in
  // the page's language.
  const redirectTo = response.headers.get("location");
  if (localizedLocale && redirectTo) {
    response.headers.set("location", localizeHref(redirectTo, event.url));
  }

  // =========================================================================
  // CORS HEADERS FOR SESSION REPLAY (PostHog)
  // PostHog's replay loads fonts/CSS from their domain to reconstruct the page.
  // Without these headers, fonts don't render and CSS rules can't be read.
  // =========================================================================

  const pathname = event.url.pathname;
  if (isFontRequest(pathname) || isCssRequest(pathname)) {
    // Allow PostHog replay domains to load these resources
    response.headers.set("Access-Control-Allow-Origin", "*");
    response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  }

  // Set security headers for OAuth authentication flows
  // These headers allow OAuth popups (Google, Facebook, etc.) to properly communicate
  // with the parent window during authentication while maintaining security
  response.headers.set(
    "Cross-Origin-Opener-Policy",
    "same-origin-allow-popups"
  );

  // COEP header - allows cross-origin resources needed for OAuth
  response.headers.set("Cross-Origin-Embedder-Policy", "unsafe-none");

  // `/embed/*` is the embeddable sequence player: other sites frame it in an
  // <iframe>, which is the entire point of the feature, so it is the one
  // family of routes exempt from same-origin framing. XFO has no per-path
  // syntax (SAMEORIGIN or nothing), so it is set for every other route and
  // simply skipped here; CSP's frame-ancestors below carries the actual
  // embed policy and takes precedence over XFO in every browser that reads
  // both.
  const isEmbedRoute = pathname.startsWith("/embed/");
  if (!isEmbedRoute) {
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
  }

  response.headers.set("X-Content-Type-Options", "nosniff");

  const robotsTag = robotsTagForRoute(event.route?.id);
  if (robotsTag) response.headers.set("X-Robots-Tag", robotsTag);

  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

  // Content Security Policy
  // unsafe-eval required: Three.js TSL uses new Function() for ScriptableNode shader compilation
  const devEmulatorScriptSrc = dev
    ? " http://127.0.0.1:* http://localhost:*"
    : "";
  const scriptSrc = `script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://accounts.google.com https://apis.google.com https://rune.tkaflowarts.com https://us-assets.i.posthog.com https://*.posthog.com https://*.firebaseio.com https://cdn.jsdelivr.net https://maps.googleapis.com https://static.cloudflareinsights.com${devEmulatorScriptSrc}`;
  const devEmulatorConnectSrc = dev
    ? " http://127.0.0.1:* http://localhost:* ws://127.0.0.1:*"
    : "";
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      scriptSrc,
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
      `connect-src 'self' blob: data: https://*.firebaseio.com https://*.googleapis.com https://*.google.com https://*.cloudfunctions.net https://firestore.googleapis.com https://firebasestorage.googleapis.com https://rune.tkaflowarts.com https://us.i.posthog.com https://*.posthog.com https://assets.tkaflowarts.com https://pub-f5505ed75927471cb198c54336317370.r2.dev https://*.r2.cloudflarestorage.com https://cdn.jsdelivr.net https://cloudflareinsights.com wss://*.firebaseio.com wss://*.peerjs.com ws://localhost:*${devEmulatorConnectSrc}`,
      "img-src 'self' data: blob: https: http:",
      "media-src 'self' blob: https://firebasestorage.googleapis.com https://storage.googleapis.com https://assets.tkaflowarts.com https://pub-f5505ed75927471cb198c54336317370.r2.dev https://*.r2.cloudflarestorage.com",
      "font-src 'self' https://fonts.gstatic.com",
      // firebaseio.com: RTDB falls back to an iframe transport when its websocket fails
      "frame-src 'self' blob: https://accounts.google.com https://*.firebaseapp.com https://*.firebaseio.com https://*.posthog.com",
      // Any site may frame an embed page; every other route stays
      // same-origin-only (matches the X-Frame-Options set above it).
      isEmbedRoute ? "frame-ancestors *" : "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
  );

  // Permissions Policy - keep sensor access first-party. Camera supports pose
  // training and recording; geolocation is only requested after someone enters
  // Flow Fest field mode. Neither capability is available to embedded pages.
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(self), payment=()"
  );

  return response;
};

// SvelteKit also hands this hook errors thrown with `error(...)` and invalid
// remote-function input. Those are expected responses, not failures, so only
// its own errors (such as a 404) and unknown throws are logged, as before.
export const handleError: HandleServerError = ({ kind, error, event }) => {
  if (kind === "app" || kind === "validation") return;
  const status = kind === "framework" ? error.status : 500;
  const err =
    kind === "framework"
      ? new Error(error.message)
      : error instanceof Error
        ? error
        : new Error(String(error));

  console.error(
    JSON.stringify({
      level: "error",
      type: "server_error",
      status,
      message: err.message,
      stack: kind === "unknown" ? err.stack : undefined,
      // A guest's sequences can ride in the address (shared/carry); the log
      // keeps the rest of the query and never the carry.
      url: (() => {
        try {
          return stripCarryParam(event.url.pathname + event.url.search);
        } catch {
          return event.url.pathname;
        }
      })(),
      method: event.request.method,
      userAgent: event.request.headers.get("user-agent") ?? "unknown",
      timestamp: new Date().toISOString(),
    })
  );

  // Production keeps SvelteKit's safe message ("Internal Error", "Not Found").
  return dev ? { message: err.message } : undefined;
};
