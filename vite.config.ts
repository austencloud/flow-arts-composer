import { routePathFor, SEO_LOCALES } from "./src/lib/shared/i18n/seo-locales";
import { getEnabledFeaturesDefineMap } from "./src/config/feature-flags";
import { postStudioDraftStoragePlugin } from "./scripts/post-studio-draft-storage.mjs";
import { composerUnrealHostPlugin } from "./scripts/composer-unreal-host.mjs";
import { workspaceResolvePlugins } from "./scripts/lib/workspace-resolution.mjs";
import { scene3dSourceAliases } from "./scripts/lib/scene3d-source.mjs";
import {
  ARROW_SPRITE_WATCH_PATH,
  createViteDevWatchIgnoredMatcher,
  I18N_MESSAGES_WATCH_PATH,
} from "./src/config/vite-dev-watch-policy";
import {
  createViteDependencyCachePlan,
  isViteDependencyCacheRequest,
} from "./src/config/vite-dependency-cache";
import { createViteDependencyRefreshPlugin } from "./src/config/vite-plugin-dependency-refresh";
import { deployStaticCopyPlugin } from "./src/config/vite-plugin-deploy-static-copy";
import { SSR_RESOLVE_CONDITIONS } from "./src/config/vite-ssr-conditions";
import { featureGatePlugin } from "./src/config/vite-plugin-feature-gate";
import { localOnlyGatePlugin } from "./src/config/vite-plugin-local-only";
import { siteWalkSitesPlugin } from "./src/config/vite-plugin-site-walk-sites";
import { museumPlacementPlugin } from "./src/lib/features/museum/dev/museum-placement-plugin";
import { composerPlacementPlugin } from "./src/lib/shared/3d/scene-composer/persistence/composer-placement-plugin";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import adapter from "@sveltejs/adapter-cloudflare";
import { svelteOptions } from "./src/config/svelte-options.js";
// Paraglide removed - using lightweight JSON-based i18n in #lib/shared/i18n/
import { spawn, type ChildProcess } from "child_process";
import fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import type { ViteDevServer } from "vite";
import type { Adapter } from "@sveltejs/kit";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { visualizer } from "rollup-plugin-visualizer";
import { chunkCensusPlugin } from "./scripts/startup-chunk-census-plugin.mjs";

/**
 * Serves PNG files from desktop directory
 * 2025: Added error handling and proper caching
 */
import { fileURLToPath } from "node:url";
const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const dictionaryPlugin = () => ({
  name: "dictionary-files",
  configureServer(server: ViteDevServer) {
    server.middlewares.use(
      "/dictionary",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        if (req.url && req.url.endsWith(".png")) {
          try {
            const decodedUrl = decodeURIComponent(req.url);
            const relativePath = decodedUrl.substring(1);
            const baseDir = path.resolve("../../../desktop/data/dictionary");
            const filePath = path.resolve(baseDir, relativePath);
            // Prevent path traversal - filePath must stay within baseDir
            if (
              !filePath.startsWith(baseDir + path.sep) &&
              filePath !== baseDir
            ) {
              res.writeHead(403);
              res.end("Forbidden");
              return;
            }
            if (fs.existsSync(filePath)) {
              res.setHeader("Content-Type", "image/png");
              res.setHeader("Cache-Control", "public, max-age=31536000"); // 2026: Better caching
              fs.createReadStream(filePath).pipe(res);
              return;
            }
          } catch (error) {
            console.error("Dictionary file error:", error);
          }
        }
        next();
      }
    );
  },
});

/**
 * 📱 MOBILE DEBUGGING: CORS headers for font files
 * - Fonts require CORS headers when accessed from different origins
 * - Mobile devices connect via IP address, which browsers treat as cross-origin
 * - Without this, Font Awesome icons won't load on mobile dev
 */
const fontCorsPlugin = () => ({
  name: "font-cors-headers",
  configureServer(server: ViteDevServer) {
    server.middlewares.use(
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        const url = req.url || "";

        // Add CORS headers for font files
        if (
          url.includes(".woff2") ||
          url.includes(".woff") ||
          url.includes(".ttf") ||
          url.includes(".otf") ||
          url.includes(".eot")
        ) {
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        }

        next();
      }
    );
  },
});

/**
 * 🚀 2025 OPTIMIZATION: Aggressive no-cache during development
 * - Disables ALL caching for development files
 * - Works with browser cache and service workers
 * - Ensures every change is immediately visible
 */
const devCachePlugin = () => ({
  name: "dev-cache-headers",
  configureServer(server: ViteDevServer) {
    server.middlewares.use(
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        // Skip WebSocket upgrade requests - critical for HMR
        if (req.headers.upgrade === "websocket") {
          next();
          return;
        }

        // Skip Vite's pre-bundled deps — they use content-hashed URLs for
        // cache busting. Stripping cache headers causes 504 "Outdated Optimize
        // Dep" errors when Vite re-optimizes and the hash changes mid-session.
        if (isViteDependencyCacheRequest(req.url)) {
          next();
          return;
        }

        // Disable caching for all other dev server responses
        {
          const originalWriteHead = res.writeHead;
          res.writeHead = function (...args: any[]) {
            res.setHeader(
              "Cache-Control",
              "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
            );
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            res.setHeader("Surrogate-Control", "no-store");
            res.setHeader("ETag", `"${Date.now()}"`); // Force cache miss
            return originalWriteHead.apply(res, args);
          };
        }

        next();
      }
    );
  },
});

// Use relative path for vite-plugin-static-copy, absolute for dev server
const webpEncoderWasmRelative =
  "node_modules/webp-encoder/lib/assets/a.out.wasm";
const webpEncoderWasmAbsolute = path.resolve(dirname, webpEncoderWasmRelative);

/**
 * 🎯 ARROW SPRITE HMR: Auto-reload when sprite is edited in Illustrator
 * - Watches the arrow sprite without scanning the rest of static/
 * - Sends custom HMR event when file changes
 * - ArrowSvgLoader listens and reloads sprite without page refresh
 */
const arrowSpriteHmrPlugin = () => ({
  name: "arrow-sprite-hmr",
  configureServer(server: ViteDevServer) {
    const spritePath = path.resolve(dirname, ARROW_SPRITE_WATCH_PATH);

    server.watcher.add(spritePath);

    server.watcher.on("change", (changedPath: string) => {
      if (changedPath.replace(/\\/g, "/").endsWith("arrows-sprite.svg")) {
        console.log("🎯 Arrow sprite changed - sending HMR update");
        server.ws.send({
          type: "custom",
          event: "arrow-sprite-update",
          data: { timestamp: Date.now() },
        });
      }
    });
  },
});

/**
 * 🌐 I18N HMR: Auto-reload translations when locale JSON files change
 * - Watches messages/*.json through the narrow dev watch policy
 * - Reads the changed file and sends its contents via custom HMR event
 * - i18n.svelte.ts receives the new messages and hot-swaps without page reload
 */
const i18nHmrPlugin = () => ({
  name: "i18n-hmr",
  configureServer(server: ViteDevServer) {
    const messagesDir = path.resolve(dirname, I18N_MESSAGES_WATCH_PATH);

    server.watcher.add(messagesDir);

    server.watcher.on("change", (changedPath: string) => {
      const normalized = changedPath.replace(/\\/g, "/");
      const match = normalized.match(/messages\/(\w+(?:-\w+)?)\.json$/);
      if (match) {
        const locale = match[1];
        try {
          const content = JSON.parse(fs.readFileSync(changedPath, "utf-8"));
          console.log(
            `🌐 Translation changed: ${locale} (${Object.keys(content).length} keys) - sending HMR update`
          );
          server.ws.send({
            type: "custom",
            event: "i18n-update",
            data: { locale, messages: content },
          });
        } catch (e) {
          console.error(`🌐 Failed to read ${locale} translations:`, e);
        }
      }
    });
  },
});

/**
 * Serves screenshot captures and baselines from tests/screenshots/
 * Also provides a manifest endpoint that scans the captures directory.
 * Dev-only — never included in production builds.
 */
interface CaptureJob {
  id: string;
  status: "running" | "completed" | "failed";
  total: number;
  completed: number;
  startedAt: number;
  finishedAt: number | null;
  error: string | null;
  process: ChildProcess | null;
  capturedFiles: string[];
}

const captureJobs = new Map<string, CaptureJob>();

const screenshotsPlugin = () => ({
  name: "screenshots-gallery",
  configureServer(server: ViteDevServer) {
    const capturesDir = path.resolve(dirname, "tests/screenshots/captures");
    const baselinesDir = path.resolve(dirname, "tests/screenshots/baselines");
    const screenshotConfigPath = path.resolve(
      dirname,
      "tests/screenshots/screenshot.config.ts"
    );

    // Manifest endpoint — scans captures dir and returns structured metadata
    server.middlewares.use(
      "/screenshots/manifest.json",
      (
        _req: IncomingMessage,
        res: ServerResponse,
        _next: (err?: unknown) => void
      ) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-cache");

        if (!fs.existsSync(capturesDir)) {
          res.end(JSON.stringify({ captures: [], timestamp: null }));
          return;
        }

        const files = fs
          .readdirSync(capturesDir)
          .filter((f) => f.endsWith(".png"));

        let latestMtime = 0;
        const captures = files.map((filename) => {
          const stat = fs.statSync(path.join(capturesDir, filename));
          if (stat.mtimeMs > latestMtime) latestMtime = stat.mtimeMs;

          // Parse filename: "routeLabel--deviceSlug.png"
          const base = filename.replace(/\.png$/, "");
          const lastDash = base.lastIndexOf("--");
          const routeLabel = lastDash > 0 ? base.substring(0, lastDash) : base;
          const deviceSlug = lastDash > 0 ? base.substring(lastDash + 2) : "";
          const hasBaseline = fs.existsSync(path.join(baselinesDir, filename));

          return { filename, routeLabel, deviceSlug, hasBaseline };
        });

        res.end(
          JSON.stringify({
            captures,
            timestamp:
              latestMtime > 0 ? new Date(latestMtime).toISOString() : null,
          })
        );
      }
    );

    // Validate and serve a PNG from a specific directory (path traversal safe)
    function servePng(
      baseDir: string,
      req: IncomingMessage,
      res: ServerResponse,
      next: (err?: unknown) => void
    ): void {
      if (!req.url || !req.url.endsWith(".png")) {
        next();
        return;
      }

      const requestedFile = decodeURIComponent(req.url.substring(1));

      // Reject anything that isn't a simple filename (no slashes, no ..)
      if (!/^[a-zA-Z0-9_-]+\.png$/.test(requestedFile)) {
        res.statusCode = 400;
        res.end("Invalid filename");
        return;
      }

      const filePath = path.join(baseDir, requestedFile);

      // Belt-and-suspenders: verify resolved path stays within baseDir
      if (!filePath.startsWith(baseDir)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }

      if (fs.existsSync(filePath)) {
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      next();
    }

    // Serve capture PNGs
    server.middlewares.use(
      "/screenshots/captures",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => servePng(capturesDir, req, res, next)
    );

    // Serve baseline PNGs
    server.middlewares.use(
      "/screenshots/baselines",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => servePng(baselinesDir, req, res, next)
    );

    // Validation: lowercase letters, digits, hyphens only (route labels use -- as separator)
    const SAFE_SLUG = /^[a-z0-9-]+$/;

    // POST /screenshots/capture — spawn a selective Playwright capture job
    // GET  /screenshots/capture/:jobId — poll job status
    server.middlewares.use(
      "/screenshots/capture",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-cache");

        // ── GET /screenshots/capture/:jobId ──
        if (req.method === "GET") {
          const match = req.url?.match(/^\/([a-z0-9-]+)$/);
          if (!match) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Invalid job ID format" }));
            return;
          }

          const job = captureJobs.get(match[1]);
          if (!job) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: "Job not found" }));
            return;
          }

          // Count new files since job started to derive progress
          if (job.status === "running" && fs.existsSync(capturesDir)) {
            const currentFiles = fs
              .readdirSync(capturesDir)
              .filter((f) => f.endsWith(".png"));
            // Only count files modified after job started (this job's output)
            const jobFiles = currentFiles.filter((f) => {
              const stat = fs.statSync(path.join(capturesDir, f));
              return stat.mtimeMs >= job.startedAt;
            });
            job.completed = jobFiles.length;
          }

          res.end(
            JSON.stringify({
              id: job.id,
              status: job.status,
              total: job.total,
              completed: job.completed,
              startedAt: job.startedAt,
              finishedAt: job.finishedAt,
              error: job.error,
              ...(job.status === "completed" && {
                capturedFiles: job.capturedFiles,
              }),
            })
          );
          return;
        }

        // ── POST /screenshots/capture ──
        if (req.method === "POST") {
          // Reject concurrent captures
          for (const [, job] of captureJobs) {
            if (job.status === "running") {
              res.statusCode = 409;
              res.end(
                JSON.stringify({
                  error: "Capture already in progress",
                  jobId: job.id,
                })
              );
              return;
            }
          }

          let body = "";
          req.on("data", (chunk: Buffer) => {
            body += chunk.toString();
          });
          req.on("end", () => {
            let routes: unknown;
            let devices: unknown;

            try {
              const parsed = JSON.parse(body);
              routes = parsed.routes;
              devices = parsed.devices;
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: "Invalid JSON body" }));
              return;
            }

            // Type and format validation
            if (!Array.isArray(routes) || !Array.isArray(devices)) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({ error: "routes and devices must be arrays" })
              );
              return;
            }

            if (routes.length === 0 || devices.length === 0) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  error: "routes and devices arrays are required",
                })
              );
              return;
            }

            if (routes.length > 50 || devices.length > 20) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: "Too many routes or devices" }));
              return;
            }

            // Sanitize: only allow safe slug characters
            const safeRoutes = routes.filter(
              (r): r is string => typeof r === "string" && SAFE_SLUG.test(r)
            );
            const safeDevices = devices.filter(
              (d): d is string => typeof d === "string" && SAFE_SLUG.test(d)
            );

            if (safeRoutes.length === 0 || safeDevices.length === 0) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({ error: "Invalid route or device format" })
              );
              return;
            }

            const jobId = `cap-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
            const total = safeRoutes.length * safeDevices.length;

            const captureEnv: Record<string, string> = {
              ...(process.env as Record<string, string>),
              SCREENSHOT_ROUTES: safeRoutes.join(","),
              SCREENSHOT_DEVICE_FILTER: safeDevices.join(","),
            };

            const child = spawn(
              "npx",
              ["playwright", "test", "--config", screenshotConfigPath],
              {
                cwd: dirname,
                env: captureEnv,
                stdio: "pipe",
                shell: true,
              }
            );

            const job: CaptureJob = {
              id: jobId,
              status: "running",
              total,
              completed: 0,
              startedAt: Date.now(),
              finishedAt: null,
              error: null,
              process: child,
              capturedFiles: [],
            };
            captureJobs.set(jobId, job);

            let stderrOutput = "";
            child.stderr?.on("data", (data: Buffer) => {
              stderrOutput += data.toString();
            });

            child.on("close", (code) => {
              job.process = null;
              job.finishedAt = Date.now();

              // Collect filenames modified after job start for final count
              if (fs.existsSync(capturesDir)) {
                const finalFiles = fs.readdirSync(capturesDir).filter((f) => {
                  if (!f.endsWith(".png")) return false;
                  const stat = fs.statSync(path.join(capturesDir, f));
                  return stat.mtimeMs >= job.startedAt;
                });
                job.completed = finalFiles.length;
                job.capturedFiles = finalFiles;
              }

              if (code === 0 || job.completed > 0) {
                job.status = "completed";
              } else {
                job.status = "failed";
                job.error =
                  stderrOutput.slice(-500) ||
                  `Playwright exited with code ${code}`;
              }
            });

            child.on("error", (err) => {
              job.process = null;
              job.status = "failed";
              job.finishedAt = Date.now();
              job.error = err.message;
            });

            res.statusCode = 202;
            res.end(JSON.stringify({ jobId, total }));
          });
          return;
        }

        // Other methods — pass through
        next();
      }
    );
  },
});

/**
 * 🩺 FREEZE DIAGNOSTIC: logs any dev request that takes >3s to finish, plus a
 * live in-flight counter. When the page hangs on "Loading…", this tells us WHICH
 * side is wedged:
 *   - Slow lines printed for the stuck URLs  → server-side stall (Node busy /
 *     request queued) — the request reached Vite but didn't get answered.
 *   - NO slow lines, page still frozen        → client-side connection-pool wedge
 *     (Chrome's 6-socket HTTP/1.1 ceiling) — the request never left the browser.
 * Near-zero overhead: one timestamp + counter per request. Set SILENCE_SLOW_REQ=1
 * to mute.
 */
const slowRequestLogPlugin = () => ({
  name: "slow-request-log",
  configureServer(server: ViteDevServer) {
    if (process.env.SILENCE_SLOW_REQ === "1") return;
    const SLOW_MS = 3000;
    let inFlight = 0;
    server.middlewares.use(
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        if (req.headers.upgrade === "websocket") return next();
        const started = Date.now();
        inFlight++;
        const peak = inFlight;
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          inFlight--;
          const ms = Date.now() - started;
          if (ms >= SLOW_MS) {
            console.warn(
              `🐌 [${ms}ms] ${req.method} ${req.url}  (in-flight peaked at ${peak})`
            );
          }
        };
        res.once("finish", done);
        res.once("close", done);
        next();
      }
    );
  },
});

const webpWasmDevPlugin = () => ({
  name: "webp-wasm-dev-server",
  configureServer(server: ViteDevServer) {
    server.middlewares.use(
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: (err?: unknown) => void
      ) => {
        if (
          req.url &&
          req.url.endsWith("a.out.wasm") &&
          fs.existsSync(webpEncoderWasmAbsolute)
        ) {
          res.setHeader("Content-Type", "application/wasm");
          fs.createReadStream(webpEncoderWasmAbsolute).pipe(res);
          return;
        }
        next();
      }
    );
  },
});

const webpStaticCopyPlugin = () => {
  if (!fs.existsSync(webpEncoderWasmAbsolute)) {
    return null;
  }

  return viteStaticCopy({
    targets: [
      {
        src: webpEncoderWasmRelative,
        dest: ".", // Copy to root - webp-encoder expects /a.out.wasm
      },
    ],
  });
};

// Read package.json version at build time
const packageJson = JSON.parse(
  fs.readFileSync(path.resolve(dirname, "package.json"), "utf-8")
);

// Manual chunk assignment. Extracted to a named function so the DIAG_CHUNKS
// diagnostic plugin can replay the EXACT same logic against the module graph.
//
// THE TDZ CYCLE (root cause of the 2026-06-16 prod outage):
// "Cannot access 'SY' before initialization" was a `vendor-three ⇄ vendor`
// circular chunk. The Svelte CLIENT runtime (which defines from_html/`SY`) fell
// through to `vendor`, while threlte/scene-3d live in `vendor-three` and import
// that runtime — so vendor-three → vendor. The back-edge vendor → vendor-three
// came from `@threejs-kit/instanced-sprite-mesh` (a threlte-extras dep that
// imports three but didn't match the three list). The cycle made vendor-three's
// components run `from_html()` at module-eval before `vendor` initialized `SY`.
//
// THE FIX (keeps three lazy, no boot regression):
//  1. Pin the Svelte runtime + its runtime-only deps (esm-env, clsx) into a
//     `vendor-svelte` LEAF chunk. Both `vendor` and `vendor-three` now depend on
//     it one-directionally — a leaf can't close a cycle. (The earlier "pinning
//     svelte re-introduces a cycle" attempt left esm-env/clsx in `vendor`, so
//     the svelte chunk wasn't a leaf. Including them is what makes it one.)
//  2. Route `@threejs-kit/instanced-sprite-mesh` into `vendor-three`, killing the
//     only `vendor → vendor-three` back-edge.
//  3. Keep SvelteKit's browser runtime out of the general `vendor` bucket.
//     Every route imports `$app/state`/navigation; putting that small runtime in
//     the same manual chunk as PostHog, Capacitor, QR styling, and other
//     feature-only packages forced all of them onto even the SSR scan shell's
//     critical path. Under SvelteKit 3 that runtime stays in the automatic
//     split (see classifyChunk); `vendor-sveltekit` keeps only Vite's preload
//     helper.
// Verified acyclic via DIAG_CHUNKS — see scripts/.. build log (no "Circular chunk").
// Measured small, scene-only leaves. Rollup otherwise folds some into shared
// startup chunks, where their Three imports pull vendor-three into boot.
// Each leaf's runtime imports are already in the Three or Svelte vendor chunks.
const SCENE_ONLY_THREE_LEAVES = [
  "/src/lib/shared/3d/environments/worlds/winter/winter-starfield.ts",
  "/src/lib/shared/3d/components/CanvasLifecycle.svelte",
  "/src/lib/shared/3d/environments/primitives/organic-pond-shape.ts",
  "/src/lib/shared/3d/scene-boot/gltf-decoders.ts",
  "/src/lib/shared/3d/scene-composer/scene-graph-object-adapter.ts",
  "/src/lib/shared/3d/components/grid-render-resources.ts",
  "/src/lib/shared/3d/environments/worlds/cosmic/cosmic-environment-assets.ts",
  "/src/lib/shared/3d/domain/constants/plane-transforms.ts",
  "/src/lib/shared/3d/effects/fire/fire-color-curve-3d.ts",
  "/src/lib/shared/3d/environments/worlds/rainbow/rainbow-particle-field.ts",
  "/src/lib/shared/3d/environments/primitives/reflective-pool-shader.ts",
  "/src/lib/shared/3d/domain/character-model.ts",
  "/src/lib/shared/3d/environments/domain/performer-stage-bounds.ts",
] as const;

const classifyChunk = (id: string): string | undefined => {
  // Vite injects this virtual helper into every module with a dynamic import.
  // If left unclassified Rollup hoists it into the most-shared manual chunk,
  // which made a lightweight route import `vendor` solely for one tiny helper.
  if (id.includes("vite/preload-helper")) return "vendor-sveltekit";
  // Vite's stub for node built-ins (see the media packages below).
  if (id.includes("__vite-browser-external")) return "vendor-browser-external";

  const normalizedId = id.replaceAll("\\", "/").split("?")[0];
  // This pure scene helper uses both backgrounds and scene-3d. Give it its
  // own boundary so Rollup cannot merge it into 2D pictograph route code.
  if (
    normalizedId.endsWith(
      "/src/lib/shared/3d/environments/domain/stage-coordinate-frame.ts"
    )
  ) {
    return "scene-stage-coordinate-frame";
  }
  if (SCENE_ONLY_THREE_LEAVES.some((suffix) => normalizedId.endsWith(suffix))) {
    return "vendor-three";
  }

  if (id.includes("node_modules")) {
    // Styles are extracted by Vite and should follow their importing feature.
    // Assigning a package CSS module to the shared JS bucket leaves an
    // `/* empty css */ import "vendor"` in the route chunk. That side-effect
    // import made the root layout download every unrelated module in `vendor`
    // just to apply the chip token stylesheet.
    if (/\.css(?:$|\?)/.test(id)) return undefined;

    // (1) Svelte client runtime + its runtime-only deps → own LEAF chunk.
    // Must come first: threlte/app/three all import svelte, so it has to be
    // isolated below everyone else. `node_modules/svelte/` matches the core
    // package even under pnpm's nested layout (…/node_modules/svelte/…); it does
    // NOT match `svelte-*` component libs or `@sveltejs/*`.
    if (
      id.includes("node_modules/svelte/") ||
      id.includes("node_modules/esm-env/") ||
      id.includes("node_modules/clsx/") ||
      // SvelteKit's hydration serializer — imported by svelte's SSR renderer.
      // Keep it in the leaf so vendor-svelte imports nothing from `vendor`
      // (otherwise vendor ⇄ vendor-svelte via devalue, another chunk cycle).
      id.includes("node_modules/devalue/")
    ) {
      return "vendor-svelte";
    }
    // SvelteKit's own browser code stays in the bundler's automatic split.
    // SvelteKit 3's start entry sets the page's payload and only then loads
    // the modules that read it. A named chunk also takes in its modules'
    // dependencies, so naming any SvelteKit module put the payload and the
    // public env module into one chunk the start entry loads, and opening the
    // app crashed with "Cannot read properties of undefined (reading
    // 'PUBLIC_ENVIRONMENT')". The build also reads the start entry's dynamic
    // import of the router, which a named chunk would swallow.
    if (id.includes("node_modules/@sveltejs/kit/")) return undefined;
    // hooks.client needs only Capacitor's platform check. Keeping core in the
    // general vendor bucket made that tiny startup dependency pull PostHog and
    // every other unrelated package in the bucket into SvelteKit's app entry.
    if (id.includes("node_modules/@capacitor/core/")) {
      return "vendor-capacitor-core";
    }
    // Analytics is always dynamically imported. Keep the SDK and the packages
    // it owns out of the general vendor bucket so observing a landing visit
    // cannot drag unrelated dependencies onto the route's critical path.
    if (
      id.includes("node_modules/posthog-js/") ||
      id.includes("node_modules/@posthog/") ||
      id.includes("node_modules/@rrweb/") ||
      id.includes("node_modules/rrweb") ||
      id.includes("node_modules/@opentelemetry/") ||
      id.includes("node_modules/core-js/") ||
      id.includes("node_modules/dompurify/") ||
      id.includes("node_modules/fflate/") ||
      id.includes("node_modules/preact/") ||
      id.includes("node_modules/query-selector-shadow-dom/") ||
      id.includes("node_modules/web-vitals/")
    ) {
      return "vendor-posthog";
    }
    if (id.includes("fabric")) return "vendor-fabric";
    if (id.includes("pdfjs-dist")) return "vendor-pdf";
    // CSP-sensitive libs (use `new Function` — no unsafe-eval allowed).
    // Let Rollup auto-generate dynamic chunks for these so they only
    // load when consumers actually dynamic-import them.
    if (
      id.includes("pdf-lib") ||
      id.includes("html2canvas") ||
      id.includes("@mediapipe") ||
      id.includes("peerjs") ||
      id.includes("protobufjs") ||
      // Rapier ships its wasm inlined as ~4MB base64. It is already
      // dynamic-imported (rapier-world.ts), but a string return here
      // overrides Rollup's split and forces it eager into vendor.
      // Let Rollup honor the dynamic boundary so physics loads on demand.
      id.includes("rapier3d") ||
      // globe.gl drags its own three copy (three-globe) + d3 + a family of
      // three-* geometry helpers. Used in a single tab, lazy-imported in
      // ScanActivityTab — keep the whole family out of `vendor` so the dynamic
      // boundary holds (otherwise each helper imports three → vendor → vendor-
      // three back-edge, re-forming the TDZ cycle).
      id.includes("globe.gl") ||
      id.includes("three-globe") ||
      id.includes("three-conic-polygon-geometry") ||
      id.includes("three-geojson-geometry") ||
      id.includes("three-slippy-map-globe") ||
      // JSZip uses new Function for its worker pipeline
      id.includes("jszip") ||
      // Vercel AI SDK uses new Function for JSON schema compilation.
      // Only needed by Tika module — let it lazy-load with the module.
      id.includes("node_modules/ai/") ||
      id.includes("@ai-sdk/") ||
      // JSON schema validators that commonly use new Function
      id.includes("ajv/") ||
      id.includes("json-schema-to-ts")
    ) {
      // Returning undefined → Rollup decides (usually its own chunk
      // based on dynamic import boundaries). Never lands in vendor.
      return undefined;
    }
    // MainApplication sets the prop hand colors at startup. This scene-3d
    // module has no imports so the shell can do that without Three; inside
    // `vendor-three` it made every app start download the renderer.
    if (
      normalizedId.endsWith(
        "/@austencloud/scene-3d/src/lib/components/props/prop-hand-palette.ts"
      )
    ) {
      return "scene-prop-hand-palette";
    }
    // Three.js ecosystem → its own `vendor-three` chunk, OFF the boot
    // path. Returning undefined here is NOT enough: Rollup then merges
    // three into the universal runtime chunk. A named chunk is required.
    // EVERY package that statically imports three must live here so no
    // `vendor` module imports three (no vendor → vendor-three back-edge).
    if (
      id.includes("node_modules/three/") ||
      id.includes("node_modules/three-mesh-bvh") ||
      id.includes("node_modules/three-stdlib") ||
      id.includes("node_modules/three-good-godrays") ||
      id.includes("node_modules/three-viewport-gizmo") ||
      id.includes("node_modules/three-instanced-uniforms-mesh") ||
      id.includes("node_modules/three-perf") ||
      id.includes("node_modules/three-player-controller") ||
      id.includes("node_modules/troika") ||
      id.includes("node_modules/maath") ||
      id.includes("@threlte") ||
      // threlte-postprocessing (un-scoped pkg, NOT @threlte/*) bundles three +
      // postprocessing + @threlte/core. Must share three's chunk or its ~48
      // effect modules each become a vendor → vendor-three back-edge.
      id.includes("threlte-postprocessing") ||
      // threlte-extras' InstancedSprite dep — imports three, so it must
      // share three's chunk or it becomes a vendor → vendor-three back-edge.
      id.includes("@threejs-kit") ||
      id.includes("instanced-sprite-mesh") ||
      // troika text + globe.gl render deps that statically import three.
      // Without these they fall to `vendor` and re-form vendor ⇄ vendor-three.
      id.includes("three-render-objects") ||
      id.includes("webgl-sdf-generator") ||
      id.includes("node_modules/postprocessing") ||
      id.includes("camera-controls") ||
      id.includes("node_modules/draco") ||
      id.includes("basis_universal") ||
      id.includes("meshoptimizer") ||
      // App-side packages that statically import three (non
      // tree-shakeable barrels) — must share three's chunk.
      id.includes("@austencloud/scene-3d") ||
      id.includes("@austencloud/camera-3d") ||
      id.includes("@dgreenheck/ez-tree")
    ) {
      return "vendor-three";
    }
    // Keep feature-only packages out of the catch-all vendor chunk. A single
    // import of that chunk otherwise downloads every background, encoder, and
    // audio inference runtime together.
    // Only the package's core goes in the named chunk. Its factory imports
    // each background on demand, and one chunk for all of them made every
    // page with a background (a scanned sequence included) download all ten,
    // about 427 KB, to draw one. The package index stays out too: a group
    // takes in what its modules import, and the index re-exports every
    // background. Each background has a ranked chunk of its own: left
    // unnamed, they were taken in by `scene-stage-coordinate-frame`, which
    // imports three, so a scan downloaded three.js to draw the cosmic sky.
    if (normalizedId.includes("node_modules/@austencloud/backgrounds/")) {
      if (normalizedId.includes("/dist/core/")) return "vendor-backgrounds";
      const background = normalizedId.match(/\/dist\/backgrounds\/([^/]+)\//);
      return background ? `vendor-bg-${background[1]}` : undefined;
    }
    // One chunk per media package. Grouped, they made one 1.5 MB file, and
    // anything that needed one of them downloaded all of them: a first visit
    // to Create fetched the 1 MB WebAssembly H.264 encoder (only for browsers
    // without WebCodecs, at export time) with the rest. The node-only module
    // stub goes in a chunk of its own too: Vite pinned it into this group via
    // the encoder's `fs` import, so a node-only `import("fs")` in the shared
    // render code pointed into the media chunk (it is classified at the top).
    if (id.includes("node_modules/h264-mp4-encoder/")) return "vendor-h264-encoder";
    if (id.includes("node_modules/modern-screenshot/")) return "vendor-dom-capture";
    if (id.includes("node_modules/gifenc/")) return "vendor-gif";
    if (id.includes("node_modules/mediabunny/")) {
      return "vendor-media-export";
    }
    // The Post editor's package. Its editor UI, renderer and encoder import
    // mediabunny, so in `vendor` they put the media export chunk on every
    // page's startup. Shared chips use its Icon and the strings are tiny, so
    // those stay in `vendor`; the project model in `core` is plain data code
    // that many lazy features read, so it gets its own small chunk.
    const videoEditor = normalizedId.match(
      /node_modules\/@austencloud\/video-editor\/dist\/(.*)$/
    );
    if (videoEditor) {
      const file = videoEditor[1];
      if (
        file.startsWith("icons/") ||
        file.startsWith("strings/") ||
        file === "ui/kit/Icon.svelte" ||
        file === "ui/kit/icons.js"
      ) {
        return "vendor";
      }
      if (file.startsWith("core/")) return "vendor-video-core";
      return "vendor-video-editor";
    }
    if (
      id.includes("node_modules/onnxruntime-web/") ||
      id.includes("node_modules/@ricky0123/vad-web/")
    ) {
      return "vendor-audio-inference";
    }
    // Firebase products the app loads with import() (live database, file
    // storage, push messages, server functions) get chunks of their own. In
    // the one Firebase chunk they came along with Auth and Firestore on every
    // app start, about 360 KB raw that no first screen uses.
    const firebaseProduct = normalizedId.match(
      /node_modules\/(?:@firebase|firebase)\/(database|storage|messaging|functions)(?:-compat)?\//
    );
    if (firebaseProduct) return `vendor-firebase-${firebaseProduct[1]}`;
    if (id.includes("firebase")) return "vendor-firebase";
    if (id.includes("dexie")) return "vendor-dexie";
    // Packages only some screens use. Everything unmatched lands in the
    // catch-all `vendor` chunk, which every app start downloads, so these
    // came along even where the code loads them with import(): the Unreal
    // Pixel Streaming client (about 400 KB raw with its protobuf, stats and
    // SDP helpers), the QR scanner and QR drawing, the Guide book's page
    // flip, and the audio tools. Each named group loads only with the code
    // that imports it. None of them imports from `vendor`, so no chunk cycle.
    if (
      id.includes("node_modules/@epicgames-ps/") ||
      id.includes("node_modules/@protobuf-ts/") ||
      id.includes("node_modules/@datadog/sketches-js/") ||
      id.includes("node_modules/sdp/")
    ) {
      return "vendor-pixel-streaming";
    }
    if (
      id.includes("node_modules/qr-code-styling/") ||
      id.includes("node_modules/barcode-detector/") ||
      id.includes("node_modules/zxing-wasm/") ||
      id.includes("node_modules/uqr/")
    ) {
      return "vendor-qr";
    }
    if (id.includes("node_modules/page-flip/")) return "vendor-page-flip";
    // Deflate for zip and PDF export (jszip, pdf-lib); about 95 KB raw.
    if (id.includes("node_modules/pako/")) return "vendor-pako";
    if (
      id.includes("node_modules/wavesurfer.js/") ||
      id.includes("node_modules/realtime-bpm-analyzer/")
    ) {
      return "vendor-audio-tools";
    }
    // pixi.js is heavy (~500KB) - keep it in its own chunk
    if (id.includes("pixi.js") || id.includes("pixi")) return "vendor-pixi";
    return "vendor";
  }
  return undefined;
};

// ONE GROUP PER CHUNK, LEAVES FIRST.
//
// A Rolldown group captures its modules' dependencies too
// (includeDependenciesRecursively). With every name in one group, a module
// went to whichever name reached it first, not the name classifyChunk gave it.
// Measured 2026-10-22 on the production build of ac74d2c241: the
// `scene-stage-coordinate-frame` boundary took in three, backgrounds, scene-3d
// and Vite's preload helper (1.44 MB), `vendor` took in the Svelte runtime,
// Capacitor core, mediabunny and the video editor (2.2 MB), and because every
// module with a dynamic import loads the preload helper, the root layout's
// static graph grew to 4.4 MB. verify:boot-chunks looks for chunks by name, so
// it passed. Ranking the names gives each module to its own chunk: a group with
// a higher priority captures first, and Rolldown removes its modules from the
// groups below. Leaves rank first so their dependents cannot absorb them.
// See docs/performance/2026-10-22-boot-measurements.md.
// One chunk per folder in @austencloud/backgrounds/dist/backgrounds. Forest
// ranks above winter, which borrows its trees.
const BACKGROUND_CHUNKS = [
  "autumn",
  "blossom",
  "celestial",
  "cosmic",
  "ember",
  "forest",
  "ocean",
  "rainbow",
  "simple",
  "void",
  "winter",
].map((name) => `vendor-bg-${name}`);

const CHUNK_PRIORITY = [
  "vendor-sveltekit",
  "vendor-svelte",
  "vendor-capacitor-core",
  "vendor-posthog",
  "scene-prop-hand-palette",
  "vendor-three",
  "vendor-backgrounds",
  ...BACKGROUND_CHUNKS,
  "vendor-media-export",
  "vendor-audio-inference",
  "vendor-firebase",
  "vendor-dexie",
  "vendor-pixi",
  "vendor-fabric",
  "vendor-pdf",
  "scene-stage-coordinate-frame",
  "vendor",
  // Start-speed splits (2026-12-07), below `vendor` for the reason given for
  // the video editor below: a group ranked above it would take in shared
  // packages that startup imports and bring its feature back onto startup.
  // The node stub first, so the encoder chunk never takes it in.
  "vendor-browser-external",
  "vendor-h264-encoder",
  "vendor-dom-capture",
  "vendor-gif",
  "vendor-firebase-database",
  "vendor-firebase-storage",
  "vendor-firebase-messaging",
  "vendor-firebase-functions",
  "vendor-pixel-streaming",
  "vendor-qr",
  "vendor-page-flip",
  "vendor-pako",
  "vendor-audio-tools",
  // Below `vendor` on purpose. The video editor depends on zod, Font Awesome
  // and other packages that startup code imports too; ranked above `vendor`
  // it would capture them and startup would load the editor. Rolldown cannot
  // exclude a group's dependencies while SvelteKit keeps strict entry
  // signatures, so the order does it: `vendor` takes them first.
  "vendor-video-core",
  "vendor-video-editor",
] as const;

function classifiedChunkGroups() {
  return CHUNK_PRIORITY.map((chunk, index) => ({
    name: chunk,
    priority: CHUNK_PRIORITY.length - index,
    test: (id: string) => {
      const name = classifyChunk(id);
      if (name !== undefined && !CHUNK_PRIORITY.includes(name as never)) {
        throw new Error(`classifyChunk returned unranked chunk "${name}"`);
      }
      return name === chunk;
    },
  }));
}

// NO SMALL-CHUNK MERGE UNDER ROLLDOWN.
//
// Under Rollup the client build set `experimentalMinChunkSize: 20_000`; the
// output comment in the build config says what that saved. Rolldown has no
// such option. Its closest spelling, a catch-all group with `entriesAware`
// and `entriesAwareMergeThreshold`, merges small pieces into neighbours
// without Rollup's guarantee that no page loads more code than it did before.
// Tried 2026-10-10: all 53 public pages then loaded Firebase at startup,
// Three.js and the media export joined the startup graph
// (verify:public-firebase, verify:boot-chunks). Until Rolldown can merge without changing what a page loads, the client
// keeps the automatic split.

// HTTP/2 DEV SERVER: load the mkcert-signed cert if present so Vite serves over
// HTTP/2 (multiplexed — no 6-connection-per-origin HTTP/1.1 ceiling). That ceiling
// is the root of the "stuck on Loading…" freeze, render-queue timeouts, and hung
// HMR-recovery reloads under multi-agent churn: hundreds of module + asset requests
// funnel through 6 sockets, and a single stalled request starves the rest. HTTP/2
// gives every request its own stream. Cert generated via .tools/mkcert.exe into
// .cert/ (gitignored). Absent (fresh clone / CI) → undefined → Vite stays on
// HTTP/1.1 automatically, so nothing breaks for other checkouts.
const devCertPath = path.resolve(dirname, ".cert/dev-cert.pem");
const devKeyPath = path.resolve(dirname, ".cert/dev-key.pem");
// The dev server answers this computer only. Setting TKA_DEV_HOST to a wider
// address (for example "::" or "0.0.0.0") exposes it to the network, so that
// needs Austen's yes. On 2026-11-18 a server bound to every address was reached
// from the internet through a tunnel.
const devHost = process.env.TKA_DEV_HOST || "::1";
const devFsAllow = [
  ".",
  ...(() => {
    try {
      const nodeModulesOwner = path.dirname(fs.realpathSync("node_modules"));
      return nodeModulesOwner === path.resolve(".") ? [] : [nodeModulesOwner];
    } catch {
      return [];
    }
  })(),
];
const devHttps =
  fs.existsSync(devCertPath) && fs.existsSync(devKeyPath)
    ? { cert: fs.readFileSync(devCertPath), key: fs.readFileSync(devKeyPath) }
    : undefined;

// Keep Vite's HTTPS/2 server intact: server.proxy forces Vite back to HTTP/1.1.
// Pixel Streaming uses one scoped WebSocket upgrade on that same server.
const unrealStreamUpgradePlugin = () => ({
  name: "composer-unreal-stream-upgrade",
  apply: "serve" as const,
  async configureServer(server: ViteDevServer) {
    // A merged config can reload before the primary checkout installs its new dependency.
    const proxyPackage = "http-proxy-3";
    let proxyModule: typeof import("http-proxy-3");
    try {
      proxyModule = await import(proxyPackage);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "ERR_MODULE_NOT_FOUND" ||
        !error.message.includes(proxyPackage)
      ) {
        throw error;
      }
      server.config.logger.warn(
        "Composer Unreal WebSocket bridge unavailable: install http-proxy-3 with pnpm install.",
      );
      return;
    }
    const proxy = proxyModule.createProxyServer({
      target: "ws://127.0.0.1:18889",
      ws: true,
    });
    proxy.on("error", (_error, _req, socket) => {
      socket?.destroy();
    });
    const proxiedSockets = new Set<import("node:net").Socket>();
    const handleUpgrade = (
      req: IncomingMessage,
      socket: import("node:stream").Duplex,
      head: Buffer,
    ) => {
      const requestUrl = new URL(req.url ?? "/", "https://localhost");
      if (
        requestUrl.pathname !== "/unreal-stream" &&
        requestUrl.pathname !== "/unreal-stream/"
      ) {
        return;
      }

      const address = req.socket.remoteAddress;
      const isLocal =
        address === "127.0.0.1" ||
        address === "::1" ||
        address === "::ffff:127.0.0.1";
      const origin = req.headers.origin;
      let localOrigin = true;
      if (origin) {
        try {
          const hostname = new URL(origin).hostname;
          localOrigin =
            hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname === "[::1]";
        } catch {
          localOrigin = false;
        }
      }
      if (!isLocal || !localOrigin) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }

      req.url = `/${requestUrl.search}`;
      const netSocket = socket as import("node:net").Socket;
      proxiedSockets.add(netSocket);
      netSocket.once("close", () => proxiedSockets.delete(netSocket));
      proxy.ws(req, netSocket, head);
    };
    server.httpServer?.on("upgrade", handleUpgrade);
    server.httpServer?.once("close", () => {
      server.httpServer?.off("upgrade", handleUpgrade);
      for (const socket of proxiedSockets) socket.destroy();
      proxiedSockets.clear();
      proxy.close();
      proxy.removeAllListeners();
    });
  },
});

const dependencyCachePlan = createViteDependencyCachePlan({
  projectRoot: dirname,
});

// Cloudflare Pages: requests matching these rules skip the Worker and are
// served from the static asset layer.
const pagesRouteExcludes = [
  "/_app/immutable/*",
  "/_app/version.json",
  "/.well-known/*",
  "/animations/*",
  "/assets/*",
  "/audio/*",
  "/branding/*",
  "/data/*",
  "/fonts/*",
  "/gallery/*",
  "/guide/*",
  "/guides/*",
  "/images/*",
  "/models/*",
  "/pictographs/*",
  "/pwa/*",
  "/retro-eras/*",
  "/screenshots/*",
  "/sounds/*",
  "/textures/*",
  "/thumbnails/*",
  "/favicon.png",
  "/firebase-messaging-handler.js",
  "/phone-sign-in-worker.js",
  "/firebase-messaging-sw.js",
  "/manifest.webmanifest",
  "/og-default.png",
  "/sw.js",
  // Language editions of public pages (/de/guide/...) are all prerendered.
  ...SEO_LOCALES.map((locale) => `/${locale}/*`),
  // Serve prerendered pages (landing, about, glossary, …) from the
  // static asset layer instead of waking the Worker — without this,
  // "/" returns cf-cache-status: DYNAMIC and pays ~1-2s Worker TTFB.
  // MUST stay LAST: Cloudflare caps _routes.json at 100 rules and the
  // adapter truncates overflow. Placed last, only tail-end prerendered
  // pages fall off; placed first, it would truncate the asset wildcards
  // above and route every static asset through the Worker.
  "<prerendered>",
];

// Cloudflare rejects a _routes.json in which a splat rule ("/guide/*") also
// covers another rule ("/guide/codex"): "Overlapping rules found". The splat
// already keeps those prerendered pages off the Worker, so they are left out
// of the list the adapter writes, which also leaves more of the 100-rule cap
// for pages no splat covers. SvelteKit 3 prerenders the guide early enough
// that its pages landed inside the cap and made the file invalid.
function withoutSplatCoveredPrerenders(base: Adapter): Adapter {
  const splats = pagesRouteExcludes
    .filter((rule) => rule.endsWith("/*"))
    .map((rule) => rule.slice(0, -1));
  return {
    ...base,
    adapt(builder) {
      const paths = builder.prerendered.paths.filter(
        (page) => !splats.some((prefix) => page.startsWith(prefix))
      );
      return base.adapt(
        Object.create(builder, {
          prerendered: { value: { ...builder.prerendered, paths } },
        })
      );
    },
  };
}

// SvelteKit options. Before SvelteKit 3 these lived in svelte.config.js.
const localProductPreview = process.env.TKA_LOCAL_PRODUCT_PREVIEW === "1";
if (localProductPreview)
  console.warn("[local product preview] skipping public-page prerendering");

const svelteKitOptions: Parameters<typeof sveltekit>[0] = {
  ...svelteOptions,

  adapter: withoutSplatCoveredPrerenders(
    adapter({ routes: { include: ["/*"], exclude: pagesRouteExcludes } })
  ),

  // PostHog session replay requires absolute paths to properly record assets.
  // By default, Svelte uses relative paths during SSR which breaks replay.
  paths: {
    relative: false,
  },

  prerender: {
    crawl: !localProductPreview,
    // Each language edition starts from its guide hub; the crawler follows
    // its links and hreflang alternates to the rest.
    entries: localProductPreview
      ? []
      : [
          "*",
          ...SEO_LOCALES.flatMap((locale) => [`/${locale}/guide`, `/${locale}/codex`]),
        ],
    // A product preview exercises dynamic app routes; the SEO pages are built
    // by the normal release command, which still requires every route.
    handleUnseenRoutes: localProductPreview ? "ignore" : undefined,
    handleHttpError: ({ path, message, status }) => {
      // These generated or synced asset directories can be absent from a
      // clean CI checkout. Ignore only missing assets; a broken page or any
      // server error must still stop the build.
      if (
        status === 404 &&
        (path.startsWith("/pwa/") ||
          path.startsWith("/notation/letters/") ||
          path.startsWith("/thumbnails/") ||
          path.startsWith("/Explore_thumbnails/"))
      )
        return;
      throw new Error(message);
    },
    handleMissingId: ({ path, id }) => {
      // Guide nav renders section anchor links for the active chapter,
      // but placeholder pages don't have those section elements yet
      if (routePathFor(path).startsWith("/guide/level-1/")) return;
      // Archive record hashes are client-managed selection state. Rendering
      // matching DOM ids would trigger a native jump before hydration and
      // leave the viewport stranded inside the overflow-hidden archive.
      // The archive moved to the unlisted /history/draft on 2026-10-14.
      if (
        (path === "/history" || path === "/history/draft") &&
        id.startsWith("archive-record-")
      )
        return;
      // Atlas hashes select a category or term after hydration. They are URL
      // state, not scroll targets, so rendering matching ids would make the
      // browser jump inside the full-viewport workspace before Atlas can
      // restore the requested view.
      if (path === "/atlas") return;
      // The props page reads its hash to pick a prop tab (#staves, #poi), so
      // those are also URL state with no matching element.
      if (routePathFor(path) === "/notation/props") return;
      throw new Error(`Missing id "#${id}" on ${path}`);
    },
  },
};

const PRODUCTION_PURE_FUNCTIONS = [
  "console.log",
  "console.debug",
  "console.info",
];

export default defineConfig(({ command, mode }) => ({
  cacheDir: command === "serve" ? dependencyCachePlan.cacheDir : undefined,
  // On the server, Svelte's `onMount` and SvelteKit's `afterNavigate`,
  // `beforeNavigate` and `onNavigate` are no-ops, so their callbacks never run
  // during SSR. Rollup proved those calls dead and dropped the callbacks with
  // every browser-only import() inside them. Rolldown keeps them, and those
  // edges pulled the whole app shell into the Cloudflare worker (28.4 MB against
  // the 25 MiB cap on 2026-10-11, even after the feature-gate fix). Declaring
  // the calls pure in the server build restores the old graph (20.5 MB).
  // Leave the server build unminified: Oxc's mangler shadowed a component's
  // props with a hoisted snippet name and broke /shop/loop-deck with a 500.
  environments:
    mode === "production"
      ? {
          ssr: {
            build: {
              rolldownOptions: {
                treeshake: {
                  manualPureFunctions: [
                    ...PRODUCTION_PURE_FUNCTIONS,
                    "onMount",
                    "afterNavigate",
                    "beforeNavigate",
                    "onNavigate",
                  ],
                },
              },
            },
          },
        }
      : undefined,
  define: {
    __DEFINES__: JSON.stringify({}),
    __APP_VERSION__: JSON.stringify(packageJson.version),
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(packageJson.version),
    ...getEnabledFeaturesDefineMap(),
  },
  plugins: [
    // First, so it runs before Vite's own middlewares. Vite skips allowedHosts
    // when server.https is set, so this is what refuses tunnel hostnames.
    localOnlyGatePlugin(),
    // In a task worktree, serve this checkout's packages/* instead of the
    // primary checkout's that node_modules links to. Nothing in the primary.
    ...workspaceResolvePlugins(dirname),
    composerUnrealHostPlugin(),
    unrealStreamUpgradePlugin(),
    postStudioDraftStoragePlugin(),
    createViteDependencyRefreshPlugin({ projectRoot: dirname }),
    featureGatePlugin(),
    // realtime-bpm-analyzer is browser-only (AudioContext) and has broken
    // package exports that Vite/Rollup can't resolve in some environments
    // (especially pnpm on Cloudflare Pages). SSR: mark external.
    // Client: locate the actual ESM file via fileURLToPath.
    {
      name: "fix-realtime-bpm-analyzer",
      enforce: "pre" as const,
      resolveId(
        id: string,
        _importer: string | undefined,
        options?: { ssr?: boolean }
      ) {
        if (id === "realtime-bpm-analyzer") {
          if (options?.ssr) {
            return { id: "realtime-bpm-analyzer", external: true };
          }
          try {
            // import.meta.resolve returns a file:// URL; convert to OS path
            // @ts-expect-error -- import.meta.resolve is sync in Node 20+
            const pkgUrl = import.meta
              .resolve("realtime-bpm-analyzer/package.json");
            const pkgPath = fileURLToPath(pkgUrl);
            return path.resolve(path.dirname(pkgPath), "dist", "index.esm.js");
          } catch {
            return path.resolve(
              dirname,
              "node_modules",
              "realtime-bpm-analyzer",
              "dist",
              "index.esm.js"
            );
          }
        }
      },
    },
    // Svelte 5 has HMR integrated in the compiler (auto-enabled in dev).
    // The old vitePlugin.hot option (svelte-hmr) was removed in
    // vite-plugin-svelte 6 — preserveLocalState/injectCss no longer exist.
    // For state preservation across HMR, use `// @hmr:keep-all` comments.
    sveltekit(svelteKitOptions),
    deployStaticCopyPlugin(), // Copies static/ into the client build minus files the deploy trim deletes
    dictionaryPlugin(),
    screenshotsPlugin(), // Screenshot gallery for Lab module
    fontCorsPlugin(), // 📱 CORS headers for fonts (mobile debugging)
    devCachePlugin(), // 🚀 2025: Smart caching (no-cache for CSS/JS, cache for SVGs)
    slowRequestLogPlugin(), // 🩺 Logs >3s dev requests — pinpoints freeze (server vs client side)
    arrowSpriteHmrPlugin(), // 🎯 Auto-reload arrows when sprite is edited in Illustrator
    i18nHmrPlugin(), // 🌐 Auto-reload translations when locale JSON changes
    webpWasmDevPlugin(),
    webpStaticCopyPlugin(),
    museumPlacementPlugin(), // Dev-only: writes placement data to disk via POST /__museum-placements
    composerPlacementPlugin(), // Dev-only: writes scene placements to disk via POST /__composer-placements
    siteWalkSitesPlugin(), // Dev-only, this PC only: the site walk's local sites via GET /__site-walk/sites
    // 📊 Bundle analyzer - generates stats.html when ANALYZE=true
    process.env.ANALYZE === "true" &&
      visualizer({
        filename: "stats.html",
        open: process.env.ANALYZE_OPEN === "true",
        gzipSize: true,
        brotliSize: true,
        template: "treemap", // or "sunburst", "network"
      }),
    // Which modules sit in which chunk (TKA_CHUNK_CENSUS=1), for start-speed work.
    chunkCensusPlugin(),
    // 🔎 CHUNK-CYCLE GUARD — opt-in diagnostic (DIAG_CHUNKS=1). Cross-chunk
    // ESM cycles among manual chunks cause "Cannot access X before
    // initialization" TDZ crashes at runtime (prod outage 2026-06-16, and
    // earlier). Rollup only warns ("Circular chunk: …"); this replays
    // classifyChunk() over the real module graph and prints every chunk cycle
    // plus an example responsible module edge, and every edge INTO vendor-three
    // (the usual back-edge source). Run before shipping manualChunks changes:
    //   DIAG_CHUNKS=1 npx vite build  →  expect "CYCLES (0)".
    process.env.DIAG_CHUNKS === "1" && {
      name: "diag-chunk-cycle",
      buildEnd() {
        const short = (id: string) =>
          id.replace(/^.*node_modules\//, "").split("?")[0];
        const edges = new Map<string, Map<string, string>>(); // from -> to -> example
        for (const id of this.getModuleIds()) {
          const cFrom = classifyChunk(id);
          if (!cFrom) continue;
          const info = this.getModuleInfo(id);
          if (!info) continue;
          for (const dep of info.importedIds) {
            const cTo = classifyChunk(dep);
            if (!cTo || cTo === cFrom) continue;
            if (!edges.has(cFrom)) edges.set(cFrom, new Map());
            if (!edges.get(cFrom)!.has(cTo))
              edges.get(cFrom)!.set(cTo, short(id) + " ==> " + short(dep));
          }
        }
        console.log("\n##### DIAG chunk edges #####");
        for (const [from, tos] of edges)
          console.log("  " + from + " -> [" + [...tos.keys()].join(", ") + "]");
        // Dump EVERY module edge that crosses INTO vendor-three from elsewhere
        // (these are the back-edge candidates that can re-form a cycle).
        const intoThree: string[] = [];
        for (const id of this.getModuleIds()) {
          const cFrom = classifyChunk(id);
          if (!cFrom || cFrom === "vendor-three") continue;
          const info = this.getModuleInfo(id);
          if (!info) continue;
          for (const dep of info.importedIds)
            if (classifyChunk(dep) === "vendor-three")
              intoThree.push(cFrom + ": " + short(id) + " ==> " + short(dep));
        }
        console.log(
          "\n##### DIAG edges INTO vendor-three (" +
            intoThree.length +
            ") #####"
        );
        for (const e of [...new Set(intoThree)].sort()) console.log("  " + e);
        // simple cycle detection (DFS)
        const cycles: string[] = [];
        const visit = (n: string, path: string[], seen: Set<string>) => {
          for (const to of edges.get(n)?.keys() ?? []) {
            const i = path.indexOf(to);
            if (i !== -1) {
              cycles.push(path.slice(i).concat(to).join(" -> "));
              continue;
            }
            if (seen.has(to)) continue;
            seen.add(to);
            visit(to, path.concat(to), seen);
          }
        };
        for (const from of edges.keys()) visit(from, [from], new Set([from]));
        const uniq = [...new Set(cycles)];
        console.log("\n##### DIAG CYCLES (" + uniq.length + ") #####");
        for (const c of uniq) {
          console.log("  CYCLE: " + c);
          const segs = c.split(" -> ");
          for (let i = 0; i < segs.length - 1; i++)
            console.log("     " + edges.get(segs[i])?.get(segs[i + 1]));
        }
        console.log("##### DIAG END #####\n");
      },
    },
  ].filter(Boolean),
  resolve: {
    // svelte and mediabunny: @austencloud/video-editor ships .svelte files and
    // a worker that import both; one copy must serve the app and the package.
    // zod: the package builds its project schema with the host's plugin
    // schemas, so both must come from one zod instance.
    // dexie: Dexie throws when two versions load in one app, and tests set
    // Dexie.dependencies on the app's copy, which the package must share.
    dedupe: ["three", "@threlte/core", "svelte", "mediabunny", "zod", "dexie"],
    conditions: ["svelte", "module", "browser", "development|production"],
    alias: [
      // The Shape Engine packages resolve to this checkout's sources: the
      // junctioned node_modules has no link for them until the primary runs
      // `pnpm install`, and the engine's own `#lib/*` imports sit under
      // packages/shape-engine, whose package.json has no `imports` map.
      {
        find: /^@tka\/shape-domain$/,
        replacement: path.resolve(dirname, "packages/shape-domain/src/index.ts"),
      },
      {
        find: /^@tka\/shape-engine$/,
        replacement: path.resolve(dirname, "packages/shape-engine/src/index.ts"),
      },
      {
        find: /^@tka\/shape-engine\//,
        replacement: path.resolve(dirname, "packages/shape-engine/src") + "/",
      },
      { find: /^#lib\//, replacement: path.resolve(dirname, "src/lib") + "/" },
      // TKA_SCENE3D_SRC points the package at an edited copy (see the helper);
      // listed first so it wins over the installed entry below.
      ...scene3dSourceAliases(),
      {
        find: /^@austencloud\/scene-3d$/,
        replacement: path.resolve(
          dirname,
          "node_modules/@austencloud/scene-3d/src/index.ts"
        ),
      },
    ],
    // Conditions handled by SvelteKit plugin (client) and ssr.resolve.conditions (server)
  },
  // ============================================================================
  // BUILD (Production optimization)
  // ============================================================================
  build: {
    // Sourcemaps are generated only when BOTH are true: the build environment
    // asks for them (VITE_SOURCEMAP=true), AND this build can actually upload
    // them. No package script sets VITE_SOURCEMAP; wrangler.toml [vars] does,
    // and Cloudflare Pages passes those to every build. `build` set it until
    // 2026-09-28, when maps cost the Cloudflare production build ~40 s and
    // ~1 GB of memory while the upload failed anyway (the key lacks PostHog's
    // error-tracking scope), so nothing reached PostHog. The upload now needs
    // a key with "error tracking write" and "organization read" stored as the
    // POSTHOG_SOURCEMAP_API_KEY production secret. Preview builds hold no
    // PostHog key, so the second condition keeps them map-free.
    // The second condition matters because `npm run build` is shared:
    // web-ci.yml's validate job, the three native pipelines (android/ios/
    // capgo), and anyone's local machine all run it, and none of them have
    // PostHog credentials. Generating ~1000 .map files for a build that can
    // only throw them away is pure cost, so those builds skip the pass.
    //
    // The security posture ("never ship original source") holds by belt and
    // braces: this gate means an uncredentialed build produces no maps at all,
    // and scripts/upload-sourcemaps.js unconditionally sweeps every *.map from
    // the output on its way out — including the .css.map files PostHog's own
    // JS-only cleanup would leave behind. Maps only ever reach PostHog.
    // TKA_PROFILE_SOURCEMAP=1 is the start-speed rig on d2
    // (scripts/startup-measure.ps1 -CpuProfile): hidden maps stay on that
    // machine's disk so a processor profile can name source files. That
    // build is never deployed.
    sourcemap:
      process.env.TKA_PROFILE_SOURCEMAP === "1" ? "hidden" :
      process.env.VITE_SOURCEMAP === "true" &&
      Boolean(
        process.env.POSTHOG_SOURCEMAP_API_KEY ||
        process.env.POSTHOG_PERSONAL_API_KEY
      ),
    target: "esnext",
    // Vite 8 minifies JS with Oxc and CSS with Lightning CSS by default. The
    // esbuild minifiers this config named before are deprecated.

    rolldownOptions: {
      // Externalize server-only modules that can't be bundled
      external: ["@resvg/resvg-js", /mcp-server/],
      // Production bundles drop console.log/debug/info calls whose result is
      // unused. Vite 7 did this with `esbuild.pure`, which Oxc has no field for.
      treeshake:
        mode === "production"
          ? { manualPureFunctions: PRODUCTION_PURE_FUNCTIONS }
          : undefined,
      output: {
        // Strategic chunking — see classifyChunk() above the config for the
        // full rationale (incl. the 2026-06-16 vendor-three ⇄ vendor TDZ fix).
        // One group whose name() is classifyChunk is exactly what Rolldown
        // turns a deprecated `manualChunks` function into.
        codeSplitting: {
          groups: classifiedChunkGroups(),
        },
        // classifyChunk names node_modules chunks and the measured scene-only
        // leaves above. Other src/lib modules use the bundler's automatic
        // split, which emits one chunk per distinct set of reachable entry
        // points. On a dynamic-import-heavy graph that shatters into hundreds
        // of micro-chunks: the homepage launchpad's media closure alone was
        // 238 files, of which 202 were under 10 KB and carried just 505 KB
        // between them — 85% of the requests for 10% of the bytes, each one a
        // round trip that cannot start until its parent parses. Measured max
        // critical path latency was 6,225 ms with the last resource landing
        // at 6.8 s.
        //
        // Rollup merged chunks under 20 KB into siblings with a compatible
        // entry set, which removed most of those round trips. Rolldown has no
        // merge that keeps each page's startup graph intact; see "NO
        // SMALL-CHUNK MERGE UNDER ROLLDOWN" after classifyChunk.
      },
    },
    chunkSizeWarningLimit: 1000, // Warn for 1MB+ chunks
  },
  // ============================================================================
  // SSR
  // ============================================================================
  ssr: {
    noExternal: [
      "svelte",
      "@tka/domain",
      "@tka/render-core",
      "@vtg/domain",
      "@flow-arts/core",
      "@tka/sequence-engine",
      "@tka/sequence-engine/generation",
      "@tka/sequence-engine/core",
      "@tka/sequence-engine/loop",
      "@tka/sequence-engine/analysis",
      // Threlte packages need svelte export condition, keep bundled
      "@threlte/core",
      "@threlte/extras",
      "@threlte/rapier",
      // scene-3d ships Svelte source plus extensionless ESM in dist. Keep it
      // inside Vite's SSR graph so the `svelte` export condition wins.
      "@austencloud/scene-3d",
      // ESM packages with extensionless imports — Node can't resolve them natively
      "@austencloud/media-tagging-core",
      "@austencloud/media-tagging-firebase",
      "@austencloud/media-tagging-types",
      "@austencloud/media-tagging-ui",
    ],
    // Vite 8 accepts only package names here (no RegExp). A package name also
    // covers its subpaths, so "three" externalizes "three/webgpu" and the
    // examples. The mcp-server pattern stays in build.rolldownOptions.external.
    external: [
      "pdfjs-dist",
      "page-flip",
      "@resvg/resvg-js",
      // Three.js and related WebGL packages - must be external for SSR because
      // they access WebGL constants at module load time which don't exist in Node.js
      // (causes "Cannot read properties of undefined (reading 'VERTEX')" error)
      "three",
      "troika-three-text",
      "postprocessing",
      "three-perf",
      "@dimforge/rapier3d-compat",
    ],
    resolve: {
      conditions: SSR_RESOLVE_CONDITIONS,
    },
  },
  // ============================================================================
  // WORKER
  // ============================================================================
  worker: {
    format: "es",
    // Dev runs the app's plugins on worker modules; the build does not. The
    // composition worker seeds its arrow-placement resolvers from runes
    // modules (`*.svelte.ts`, see seed-override-resolvers.ts), so without
    // the compiler here every production worker threw `$state is not
    // defined` while dev looked fine. Same options as the app's components.
    plugins: () => [svelte({ ...svelteOptions, configFile: false })],
    rolldownOptions: {
      // The workers' dynamic imports transitively reach `$app/*` modules
      // (`$app/env`, `$app/state`, `$app/navigation`). The worker bundle runs
      // without SvelteKit's plugins, so those cannot be built there:
      // `$app/navigation` pulls in the router's root.svelte. Since these
      // dynamic imports are behind try/catch and never actually reached in
      // worker context, externalizing them lets the build succeed.
      external: [/^\$app\//],
    },
  },
  // ============================================================================
  // CSS
  // ============================================================================
  css: {
    devSourcemap: true,
  },
  // ============================================================================
  // DEPENDENCY PRE-BUNDLING (Vite 6.0)
  // ⚡ PERFORMANCE: Only pre-bundle lightweight essentials + dependencies that need ESM transformation
  // Heavy libraries (fabric, page-flip) are excluded and load on-demand when features are used
  // This reduces initial dev server load time from 30s+ to ~5-10s
  // ============================================================================
  optimizeDeps: {
    // Different dev ports cannot overwrite each other's optimizer output.
    // If an installed package moves to a new pnpm target, use Vite's native
    // rebuild path instead of serving the stale pre-bundle.
    force: command === "serve" && dependencyCachePlan.forceRefresh,
    include: [
      // Validation (lightweight, needed immediately)
      "zod",

      // Firebase: pre-bundle every subpath used at boot to prevent the
      // "optimized dependencies changed — reloading" cycle. Vite triggers
      // a full page reload whenever it discovers an unbundled dep mid-session.
      "firebase/app",
      "firebase/auth",
      "firebase/firestore",
      "firebase/storage",
      "firebase/database",
      "firebase/functions",
      "firebase/messaging",
      "firebase/analytics",

      // UI components (lightweight)
      "bits-ui",
      "embla-carousel-svelte",

      // Small utilities
      "fflate",

      // ⚡ PERFORMANCE FIX: Pre-bundle dexie for proper ESM handling
      // Needs Vite transformation despite being in dataModule (Tier 1)
      "dexie",
      // Threlte: avoid on-demand re-optimization (prevents stale dep 504s)
      "@threlte/core",
      "@threlte/extras",
      "@dimforge/rapier3d-compat",
      // WebGPU renderer: pre-bundle to avoid 504 "Outdated Optimize Dep" errors
      "three/webgpu",

      // Prevent mid-session optimization reloads (lightweight deps discovered late)
      "@tanstack/svelte-virtual",
      "threlte-postprocessing",
      "threlte-postprocessing/effects",
      "three/examples/jsm/controls/PointerLockControls.js",
      "@austencloud/backgrounds",
      "@austencloud/backgrounds/card",
      "@capacitor/core",
      "@capgo/capacitor-updater",
      "qr-code-styling",
      "posthog-js",
      "mediabunny",
      // The account sheet's first open pulls these in; discovered late they
      // cost a re-optimization and a full reload under a guest's ninth step.
      "@austencloud/phone-sign-in",
      "@austencloud/phone-sign-in/client",
      // The QR panel behind "Use your phone". Found late on 2026-11-06, the
      // reload it caused wiped the sheet before the code could show.
      "@austencloud/phone-sign-in/svelte",

      // 3D scene deps: discovered mid-session → browserHash changes → 504 on refresh
      "three",
      "postprocessing",
      "camera-controls",
      "three-good-godrays",
      "three-mesh-bvh",
      "miniplex",
      "three/examples/jsm/loaders/GLTFLoader.js",
      "three/examples/jsm/loaders/DRACOLoader.js",
      "three/examples/jsm/misc/GPUComputationRenderer.js",
      "three/examples/jsm/objects/Reflector.js",
      "three/examples/jsm/utils/BufferGeometryUtils.js",

      // Media/networking deps discovered late
      "h264-mp4-encoder",
      "peerjs",
      "wavesurfer.js",
      "web-vitals",

      // Capacitor plugins (mobile)
      "@capacitor/app",
      "@capacitor/haptics",
      "@capacitor/keyboard",
      "@capacitor/splash-screen",
      "@capacitor/status-bar",

      // Discovered at runtime by a long-lived dev server on 2026-09-16, one
      // full page reload per discovery. Community/festival maps (creator
      // profiles), the AI panel, camera tracking, and 3D scene loaders.
      "@googlemaps/js-api-loader",
      "@googlemaps/markerclusterer",
      "@mediapipe/tasks-vision",
      "@ai-sdk/svelte",
      "ai",
      "svelte-confetti",
      "dompurify",
      "three/examples/jsm/loaders/KTX2Loader.js",
      "three/examples/jsm/environments/RoomEnvironment.js",

      // Discovered at runtime on :5173 in the week to 2026-09-28: 39 full
      // page reloads, most of these found again after every restart. Inbox
      // links, QR scanning, the desktop (Tauri) bridge, theme and sidebar,
      // push, thumbnail metrics, card export, the raster fallback, the grip
      // lab, and the CAPs notation page.
      "linkifyjs",
      "barcode-detector/ponyfill",
      "@tauri-apps/api/core",
      "@tauri-apps/api/path",
      "@tauri-apps/plugin-fs",
      "@tauri-apps/plugin-updater",
      "svelte-awesome-color-picker",
      "@austencloud/theme",
      "@austencloud/sidebar",
      "@capacitor/push-notifications",
      "@datadog/sketches-js",
      "modern-screenshot",
      "pdf-lib",
      "jszip",
      "canvas",
      "three/examples/jsm/controls/TransformControls.js",
      "motion",
    ],
    exclude: [
      "pdfjs-dist",
      // Workspace packages: exclude from prebundling so changes are
      // picked up by HMR without restarting the dev server
      "@tka/sequence-engine",
      // file: linked Svelte packages — esbuild can't parse .svelte exports
      "@austencloud/scene-3d",
      "@austencloud/camera-3d",
      // Ships .svelte files and a module worker that this app's Vite compiles.
      "@austencloud/video-editor",
      // ⚡ Lazy-load these heavy libraries on-demand
      "fabric", // ~500KB canvas library (loads when user uses animator)
      "page-flip", // PDF flipbook (loads in learn module)
      // esbuild corrupts inline WASM strings → decoder never initializes
      "three/examples/jsm/libs/meshopt_decoder.module.js",
    ],
  },
  // ============================================================================
  // DEV SERVER (Vite 6.0 enhancements)
  // ============================================================================
  server: {
    host: devHost,
    port: 5173,
    strictPort: true, // 📱 Mobile debugging requires consistent port (ADB reverse tcp:5173)
    // HTTP/2 when the mkcert dev cert exists (see devHttps above). Vite enables
    // HTTP/2 automatically for https servers that have no server.proxy (none here).
    https: devHttps,
    // Left at Vite's default: only localhost and IP hosts pass. A public
    // hostname (a tunnel) goes back here only with a login in front of it
    // (Cloudflare Access) and Austen's yes.
    headers: {
      // Enable OAuth popups to communicate with parent window
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      "Cross-Origin-Embedder-Policy": "unsafe-none",
    },
    fs: {
      // Serve this project and nothing above it. In a worktree, node_modules is
      // a junction into the primary checkout and pnpm workspace links resolve
      // into that checkout's package folders, so the checkout that owns the
      // real node_modules stays readable too. E:/ and E:/worktrees must not be.
      allow: devFsAllow,
      // Setting deny replaces Vite's defaults, so they are repeated here
      // (Vite 8.3), followed by key-shaped files that must never be served.
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/serviceAccount*.json",
        "**/*service-account*.json",
        "**/*adminsdk*.json",
        "**/*.token",
        "**/.cloudflared/**",
      ],
      strict: true, // 2026: Security best practice
    },
    hmr: {
      overlay: true,
      timeout: 30000, // 30s timeout instead of default 5s
    },
    watch: {
      // 🛠️ EXTERNAL-WRITE STORM FIX: cloud agents / editors writing files into
      // src/ fire chokidar mid-write, causing HMR on transiently-invalid files
      // → failed HMR → forced full reload → in-flight /data/*.json fetches hang.
      // awaitWriteFinish waits for the file to stop changing before emitting,
      // batching partial writes into one stable change event.
      // stabilityThreshold raised 120 → 400ms: with multiple concurrent agents
      // writing src/, a 120ms window let multi-step writes (write→format→rename
      // spaced >120ms) each emit a separate "stable" event → separate broken-HMR
      // → separate forced full reload → in-flight requests hang ("stuck at
      // reloading"). 400ms coalesces an agent's multi-op save into ONE event.
      // ~300ms slower HMR is imperceptible for manual saves, decisive for storms.
      awaitWriteFinish: {
        stabilityThreshold: 400,
        pollInterval: 30,
      },
      // Vite watches the repository root recursively. A denylist grows stale
      // whenever another tool adds a cache, build tree, or source-code junction.
      // Keep HMR scoped to app source, workspace source, messages, root config
      // files, and the one static asset with a custom HMR event.
      ignored: createViteDevWatchIgnoredMatcher(dirname),
      // Workspace packages are watched through their real packages/*/src paths,
      // so following junctions only duplicates work and can escape the checkout.
      followSymlinks: false,
    },
    // 2026: Preload critical files on dev start
    // warmup removed — was causing vite-plugin-svelte double-compilation errors
  },
  // ============================================================================
  // PREVIEW (Testing production builds)
  // ============================================================================
  preview: {
    port: 4173,
    strictPort: true,
    host: devHost,
  },
}));
