/**
 * Generate the Autumn clearing's tree family with EZ-Tree (MIT, already a
 * dependency). Blender (scripts/build-autumn-clearing.py) owns placement,
 * leaf colour and the canopy normals; this script only writes raw geometry.
 *
 * Canopies are many small leaf sprigs, not sculpted lumps, so the sun can pass
 * through them. The great tree gets the densest crown; the woodland layers get
 * lighter crowns because fog hides their detail.
 */
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const library = path.join(root, "node_modules/@dgreenheck/ez-tree");
const output = path.join(root, "blender/autumn-clearing/ez-tree-assets");
await mkdir(output, { recursive: true });
// EZ-Tree eagerly loads browser textures; only its raw geometry is used here.
const element = () => ({
  addEventListener() {},
  removeEventListener() {},
  set src(value) {},
});
globalThis.document = { createElementNS: element, createElement: element };
const { Tree } = await import("@dgreenheck/ez-tree");

const preset = async (name) =>
  JSON.parse(
    await readFile(path.join(library, `src/lib/presets/${name}.json`), "utf8")
  );

const variants = [
  {
    id: "great-oak",
    preset: "oak_large",
    seed: 23399,
    tune(o) {
      o.branch.sections = { 0: 18, 1: 10, 2: 7, 3: 3 };
      o.branch.segments = { 0: 14, 1: 7, 2: 4, 3: 3 };
      o.branch.children = { 0: 10, 1: 5, 2: 4 };
      o.leaves.count = 12;
      o.leaves.size = 3.6;
      o.leaves.sizeVariance = 0.55;
    },
  },
  {
    id: "oak-a",
    preset: "oak_medium",
    seed: 35729,
    tune(o) {
      o.branch.sections = { 0: 10, 1: 6, 2: 4, 3: 2 };
      o.branch.segments = { 0: 9, 1: 5, 2: 3, 3: 3 };
      o.leaves.count = 14;
      o.leaves.size = 2.9;
    },
  },
  {
    id: "oak-b",
    preset: "oak_medium",
    seed: 61207,
    tune(o) {
      o.branch.sections = { 0: 10, 1: 6, 2: 4, 3: 2 };
      o.branch.segments = { 0: 9, 1: 5, 2: 3, 3: 3 };
      o.branch.force.direction = { x: 0.05, y: 1, z: 0.02 };
      o.leaves.count = 13;
      o.leaves.size = 3.0;
    },
  },
  {
    id: "ash",
    preset: "ash_medium",
    seed: 42671,
    tune(o) {
      o.branch.sections = { 0: 10, 1: 7, 2: 5, 3: 3 };
      o.branch.segments = { 0: 9, 1: 5, 2: 3, 3: 3 };
      o.leaves.count = 9;
      o.leaves.size = 3.0;
    },
  },
  {
    id: "aspen",
    preset: "aspen_medium",
    seed: 18020,
    tune(o) {
      o.branch.sections = { 0: 10, 1: 7, 2: 5, 3: 3 };
      o.branch.segments = { 0: 7, 1: 5, 2: 3, 3: 3 };
      o.leaves.count = 9;
      o.leaves.size = 2.7;
    },
  },
  {
    // Far woodland: few, large sprigs; fog carries the rest.
    id: "far",
    preset: "oak_medium",
    seed: 77001,
    tune(o) {
      o.branch.levels = 2;
      o.branch.sections = { 0: 6, 1: 4, 2: 3, 3: 1 };
      o.branch.segments = { 0: 5, 1: 4, 2: 3, 3: 3 };
      o.branch.children = { 0: 8, 1: 4, 2: 3 };
      o.leaves.count = 9;
      o.leaves.size = 6.5;
      o.leaves.billboard = "single";
    },
  },
];

const summary = [];
for (const variant of variants) {
  const options = structuredClone(await preset(variant.preset));
  options.seed = variant.seed;
  variant.tune(options);
  const tree = new Tree();
  tree.loadFromJson(options);
  const ys = (verts) => verts.filter((_, i) => i % 3 === 1);
  const height = Math.max(...ys(tree.branches.verts), ...ys(tree.leaves.verts));
  const raw = (part) => ({
    verts: part.verts,
    indices: part.indices,
    uvs: part.uvs,
  });
  await writeFile(
    path.join(output, `${variant.id}.json`),
    JSON.stringify({
      id: variant.id,
      generator: "@dgreenheck/ez-tree@1.1.0",
      height,
      options,
      wood: raw(tree.branches),
      leaves: raw(tree.leaves),
    })
  );
  summary.push({
    id: variant.id,
    height: Number(height.toFixed(2)),
    woodTriangles: tree.branches.indices.length / 3,
    leafCards: tree.leaves.verts.length / 12,
  });
}
await copyFile(
  path.join(library, "src/lib/assets/leaves/oak_color.png"),
  path.join(output, "oak_color.png")
);
await writeFile(
  path.join(output, "family.json"),
  JSON.stringify({ generator: "@dgreenheck/ez-tree@1.1.0", variants: summary }, null, 2)
);
console.log(JSON.stringify(summary, null, 2));

// The owl stays (a charm the brief keeps). Blender cannot read meshopt, so a
// plain copy is written next to the tree data for the Blender build to import
// and decimate.
{
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const cli = path.join(
    root,
    "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json"
  );
  const req = createRequire(cli);
  const load = (id) => import(pathToFileURL(req.resolve(id)).href);
  const { NodeIO } = await load("@gltf-transform/core");
  const { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } =
    await load("@gltf-transform/extensions");
  const { dequantize } = await load("@gltf-transform/functions");
  const { MeshoptDecoder } = await load("meshoptimizer");
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(path.join(root, "static/models/autumn/perched-owl.glb"));
  await doc.transform(dequantize());
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (
      ext.extensionName === EXTMeshoptCompression.EXTENSION_NAME ||
      ext.extensionName === KHRMeshQuantization.EXTENSION_NAME
    )
      ext.dispose();
  }
  await io.write(path.join(output, "owl-plain.glb"), doc);
  console.log("owl-plain.glb written");
}
