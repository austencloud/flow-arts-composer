#!/usr/bin/env node
/**
 * Optimise the Blender-built Ember flank (scripts/build-ember-basalt-shelf.py)
 * for the web. The model carries no textures: the terrain's art data rides in
 * COLOR_0 and every surface is shaded at runtime, so this is geometry only:
 * dedupe, prune, weld, then meshopt quantisation and compression, which the
 * viewer already decodes for every other scene.
 *
 * Node names are kept: the runtime finds the flank and the ridges by name.
 */
import { createRequire } from "node:module";
import { existsSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const INPUT = resolve("static/models/ember/ember-basalt-shelf_raw.glb");
const OUTPUT = resolve("static/models/ember/ember-basalt-shelf.glb");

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
  console.error(`Input not found: ${INPUT}. Run scripts/build-ember-basalt-shelf.py first.`);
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
  prune({ keepLeaves: true, keepAttributes: true }),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(OUTPUT, document);

const mb = (path) => (statSync(path).size / 1024 / 1024).toFixed(2);
console.log(`Input:  ${INPUT} (${mb(INPUT)} MB)`);
console.log(`Output: ${OUTPUT} (${mb(OUTPUT)} MB, ${statSync(OUTPUT).size} bytes)`);
for (const node of document.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const primitive = mesh.listPrimitives()[0];
  console.log(
    `  ${node.getName().padEnd(20)} ${String(primitive?.getAttribute("POSITION")?.getCount() ?? 0).padStart(7)} vertices  ${primitive?.listSemantics().join(",")}`,
  );
}
