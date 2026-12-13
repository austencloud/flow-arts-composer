import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svelteOptions } from "../../src/config/svelte-options.js";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { workspaceResolvePlugins } from "../../scripts/lib/workspace-resolution.mjs";
import { dispatchRealTouchDrag } from "../helpers/browser-commands/real-touch";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

export default defineConfig({
  // This checkout's packages/*, not the primary's, in a task worktree.
  plugins: [svelte(svelteOptions), ...workspaceResolvePlugins(projectRoot)],

  // Each checkout keeps its own dependency cache. node_modules is a junction
  // into the primary checkout, so Vite's default cache there is one folder
  // shared by every worktree, and its key includes this checkout's absolute
  // paths. Every run rebuilt it under the others, and two runs at once hung
  // (2026-12-12). `.cache/` is ignored and is removed with the worktree.
  cacheDir: path.resolve(projectRoot, ".cache/vitest-components"),

  // The locale loader's template import prevents Vite's dependency scanner
  // from completing in CI. List the browser suite's runtime dependencies so
  // none are discovered halfway through a test and reload the page underneath
  // Bits UI's effect roots.
  optimizeDeps: {
    // scene-3d deliberately ships Svelte source. Let the Svelte plugin compile
    // it instead of asking esbuild's dependency optimizer to parse .svelte
    // state-module imports as plain TypeScript.
    exclude: ["@austencloud/scene-3d"],
    include: [
      "@austencloud/backgrounds",
      "@austencloud/backgrounds/card",
      "@austencloud/theme",
      "@capacitor/core",
      "@capacitor/haptics",
      "@capacitor/push-notifications",
      "@googlemaps/js-api-loader",
      "axe-core",
      "bits-ui",
      "canvas",
      "dexie",
      "fabric",
      "fflate",
      "firebase/app",
      "firebase/auth",
      "firebase/database",
      "firebase/firestore",
      "firebase/functions",
      "firebase/messaging",
      "firebase/storage",
      "posthog-js",
      "qr-code-styling",
      "svelte-awesome-color-picker",
      "zod",
    ],
  },

  resolve: {
    conditions: ["browser"],
    alias: {
      // The Shape Engine packages and the engine's own `#lib/*` imports:
      // see tests/config/vitest.config.ts.
      "#lib": path.resolve(projectRoot, "src/lib"),
      "@tka/shape-domain": path.resolve(
        projectRoot,
        "packages/shape-domain/src/index.ts"
      ),
      "@tka/shape-engine": path.resolve(
        projectRoot,
        "packages/shape-engine/src"
      ),
      $shared: path.resolve(projectRoot, "src/lib/shared"),
      // Listed before `$app/env`, which would otherwise match these as a prefix.
      "$app/env/public": path.resolve(
        projectRoot,
        "tests/setup/stubs/app-env-public.ts"
      ),
      "$app/env/private": path.resolve(
        projectRoot,
        "tests/setup/stubs/app-env-private.ts"
      ),
      "$app/env": path.resolve(
        projectRoot,
        "tests/setup/stubs/app-environment.ts"
      ),
      "$app/navigation": path.resolve(
        projectRoot,
        "tests/setup/stubs/app-navigation.ts"
      ),
      "$app/state": path.resolve(projectRoot, "tests/setup/stubs/app-state.ts"),
      // As in vitest.config.ts: node_modules/@tka/render-core links to the
      // primary checkout, so resolve this checkout's source instead.
      "@tka/render-core": path.resolve(
        projectRoot,
        "packages/render-core/src/index.ts"
      ),
    },
    // One copy of each, as in vite.config.ts: @austencloud/video-editor
    // shares the app's svelte, mediabunny, zod and dexie.
    dedupe: ["svelte", "mediabunny", "zod", "dexie"],
  },

  // SvelteKit serves static/ at the root; the Shape Engine fetches its
  // matrix data from there (/data/...), so the browser suite does too.
  publicDir: path.resolve(projectRoot, "static"),

  // As in vite.config.ts: in a worktree whose node_modules is a junction
  // into the primary checkout, browser mode reads files outside the worktree.
  server: {
    fs: {
      allow: [".", "../../", "../../../"],
    },
  },

  test: {
    name: "components",
    include: [
      "src/**/*.svelte.{test,spec}.ts",
      "packages/shape-engine/src/**/*.svelte.{test,spec}.ts",
    ],
    browser: {
      enabled: true,
      headless: true,
      // The first run in a new checkout builds its dependency cache before the
      // browser can connect. On a loaded machine that took longer than the
      // default minute and the run ended with no tests (d2, 2026-12-12).
      connectTimeout: 180_000,
      provider: playwright({}),
      instances: [{ browser: "chromium" }],
      commands: {
        dispatchRealTouchDrag,
      },
    },
  },
});
