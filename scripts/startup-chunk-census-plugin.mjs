// Writes which source modules ended up in which emitted chunk, with their
// minified size, so a phone-speed request list (scripts/startup-waterfall.mjs)
// can be read as "this file is the Firebase client" instead of a hash.
// Only active when TKA_CHUNK_CENSUS=1; normal builds never see it.
import fs from "node:fs";
import path from "node:path";

export function chunkCensusPlugin(outFile = ".svelte-kit/chunk-census.json") {
  if (process.env.TKA_CHUNK_CENSUS !== "1") return null;
  return {
    name: "tka-chunk-census",
    apply: "build",
    generateBundle(_options, bundle) {
      if (this.environment?.name && this.environment.name !== "client") return;
      const chunks = {};
      for (const [fileName, out] of Object.entries(bundle)) {
        if (out.type !== "chunk") continue;
        const modules = Object.entries(out.modules)
          .map(([id, m]) => [id.replaceAll("\\", "/").replace(/^.*?node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?/, "npm:").replace(/^.*?\/src\//, "src/"), m.renderedLength])
          .filter(([, n]) => n > 0)
          .sort((a, b) => b[1] - a[1]);
        chunks[path.basename(fileName)] = {
          bytes: out.code.length,
          imports: out.imports.map((f) => path.basename(f)),
          dynamicImports: out.dynamicImports.map((f) => path.basename(f)),
          modules,
        };
      }
      const prev = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : {};
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, JSON.stringify({ ...prev, ...chunks }));
    },
  };
}
