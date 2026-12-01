#!/usr/bin/env node
/**
 * Optimise the Blender-built Autumn clearing (scripts/build-autumn-clearing.py)
 * for the web: dedupe, prune, weld, then meshopt quantisation and compression,
 * which the viewer already decodes for every other scene.
 *
 * Node and material names are kept: the runtime finds the terrain, the leaf
 * and bark materials, the cabin's window and lamp, and the anchors by name.
 * The leaf atlas is the only texture (WebP, written by the Blender exporter).
 */
import { createRequire } from "node:module";
import { existsSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const INPUT = resolve("blender/autumn-clearing/autumn-clearing_raw.glb");
const OUTPUT = resolve("static/models/autumn/autumn-clearing.glb");

const cliPackage = resolve(
  "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json"
);
const requireFromCli = createRequire(cliPackage);
const load = (id) => import(pathToFileURL(requireFromCli.resolve(id)).href);
const { NodeIO, PropertyType } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dedup, prune, weld, meshopt } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");

if (!existsSync(INPUT)) {
  console.error(`Input not found: ${INPUT}. Run scripts/build-autumn-clearing.py first.`);
  process.exit(1);
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder,
});
const document = await io.read(INPUT);
await document.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }),
  prune({ keepLeaves: true, keepAttributes: true }),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" })
);
await io.write(OUTPUT, document);

const kb = (path) => (statSync(path).size / 1024).toFixed(0);
console.log(`Input:  ${INPUT} (${kb(INPUT)} KB)`);
console.log(`Output: ${OUTPUT} (${kb(OUTPUT)} KB)`);
let textureBytes = 0;
for (const texture of document.getRoot().listTextures()) {
  textureBytes += texture.getImage()?.byteLength ?? 0;
}
console.log(`Textures: ${(textureBytes / 1024).toFixed(0)} KB`);
