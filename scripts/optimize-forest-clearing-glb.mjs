#!/usr/bin/env node
/**
 * Optimise the Blender-built Forest clearing (scripts/build-forest-clearing.py)
 * for the web: dedupe, prune, weld, GPU instancing for the repeated trees and
 * ferns, then Draco compression, which the viewer already decodes for the
 * forest terrain. Not meshopt: its quantisation moves each mesh's scale into
 * the node that draws it, and the runtime moves the edge pieces and copies
 * the rim templates by node, so those came out at the wrong size.
 *
 * Node and material names are kept: the runtime finds the edge pieces, the
 * templates it instances round the rim, the lantern light anchors and the
 * materials it shades by name. The leaf sprig and the oak bark colour and
 * normal are the only textures (WebP, written by the Blender exporter).
 */
import { createRequire } from "node:module";
import { existsSync, realpathSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const INPUT = resolve("blender/forest-clearing/forest-clearing_raw.glb");
const OUTPUT = resolve("static/models/forest/forest-clearing.glb");

const requireFromCli = createRequire(
  realpathSync(resolve("node_modules/@gltf-transform/cli/package.json"))
);
const load = (id) => import(pathToFileURL(requireFromCli.resolve(id)).href);
const { NodeIO, PropertyType } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dedup, prune, weld, instance, draco } = await load(
  "@gltf-transform/functions"
);
const { MeshoptDecoder } = await load("meshoptimizer");
const draco3d = (await load("draco3dgltf")).default;

if (!existsSync(INPUT)) {
  console.error(`Input not found: ${INPUT}. Run scripts/build-forest-clearing.py first.`);
  process.exit(1);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "draco3d.encoder": await draco3d.createEncoderModule(),
  "draco3d.decoder": await draco3d.createDecoderModule(),
});
const document = await io.read(INPUT);
// Edge pieces and templates keep their own nodes (the runtime moves and
// instances them by name), so each gets a mesh of its own before the trees,
// saplings and ferns that share meshes are turned into GPU instances.
await document.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] })
);
const isMovable = (node) => {
  for (let at = node; at; at = at.getParentNode()) {
    if (/^Forest(Edge|Template)/.test(at.getName())) return true;
  }
  return false;
};
// The clone must own its vertex data too: meshopt quantises each accessor
// once and writes the dequantising scale into the node of the mesh that owns
// it, so a node sharing that accessor would draw in raw quantised units.
for (const node of document.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh || !isMovable(node)) continue;
  const own = mesh.clone();
  for (const primitive of own.listPrimitives()) {
    for (const semantic of primitive.listSemantics()) {
      primitive.setAttribute(semantic, primitive.getAttribute(semantic).clone());
    }
    const indices = primitive.getIndices();
    if (indices) primitive.setIndices(indices.clone());
  }
  node.setMesh(own);
}
await document.transform(
  instance({ min: 3 }),
  prune({ keepLeaves: true, keepAttributes: true }),
  weld(),
  draco({ method: "edgebreaker", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 })
);
await io.write(OUTPUT, document);

const kb = (path) => (statSync(path).size / 1024).toFixed(0);
console.log(`Input:  ${INPUT} (${kb(INPUT)} KB)`);
console.log(`Output: ${OUTPUT} (${kb(OUTPUT)} KB)`);
let textureBytes = 0;
for (const texture of document.getRoot().listTextures()) {
  const bytes = texture.getImage()?.byteLength ?? 0;
  textureBytes += bytes;
  console.log(`  texture ${texture.getName() || texture.getURI()} ${(bytes / 1024).toFixed(0)} KB`);
}
console.log(`Textures: ${(textureBytes / 1024).toFixed(0)} KB`);
