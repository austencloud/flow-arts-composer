#!/usr/bin/env node
/**
 * Optimise the Blender-built sky terrace (scripts/build-celestial-sky-terrace.py)
 * for the web. The model carries no textures and no UVs (every surface is
 * shaded at runtime), so this is geometry only: dedupe, prune, weld, then
 * meshopt quantisation and compression, which the viewer already decodes.
 *
 * Node names are kept: the runtime finds the palace, the far spires, the
 * templates it places round the terrace rim and the lamp and pennant mounts
 * by name, so no flatten or join here.
 */
import { createRequire } from "node:module";
import { existsSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const INPUT = resolve("static/models/celestial/sky-terrace_raw.glb");
const OUTPUT = resolve("static/models/celestial/sky-terrace.glb");

const cliPackage = resolve(
  "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json",
);
const requireFromCli = createRequire(cliPackage);
const load = (id) => import(pathToFileURL(requireFromCli.resolve(id)).href);
const { NodeIO, PropertyType } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dedup, prune, weld, meshopt } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");

if (!existsSync(INPUT)) {
  console.error(`Input not found: ${INPUT}. Run scripts/build-celestial-sky-terrace.py first.`);
  process.exit(1);
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });
const document = await io.read(INPUT);

await document.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH] }),
  prune({ keepLeaves: true }),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(OUTPUT, document);

const mb = (path) => (statSync(path).size / 1024 / 1024).toFixed(2);
console.log(`Input:  ${INPUT} (${mb(INPUT)} MB)`);
console.log(`Output: ${OUTPUT} (${mb(OUTPUT)} MB)`);
for (const node of document.getRoot().listNodes()) {
  const mesh = node.getMesh();
  const vertices = mesh
    ? mesh
        .listPrimitives()
        .reduce((sum, primitive) => sum + (primitive.getAttribute("POSITION")?.getCount() ?? 0), 0)
    : 0;
  console.log(`  ${node.getName().padEnd(28)} ${String(vertices).padStart(7)} vertices`);
}
