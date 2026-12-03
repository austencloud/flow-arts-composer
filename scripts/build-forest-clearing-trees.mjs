/**
 * Generate the Forest clearing's tree family with EZ-Tree (MIT, already a
 * dependency) for the 2026-12-02 Forest lift. Blender
 * (scripts/build-forest-clearing.py) owns placement, the night palette and
 * the canopy normals; this script only writes raw geometry.
 *
 * The great trees get wide trunks and full crowns that close over the
 * clearing's rim; the three woodland depths get lighter crowns because the
 * moonlit mist hides their detail. Nothing here is downloaded: the leaf
 * sprig and oak bark images ship inside the EZ-Tree package (the bark is
 * Poly Haven's CC0 bark_brown_02, per the package's own README).
 *
 * Run: node scripts/build-forest-clearing-trees.mjs
 */
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const library = path.join(root, "node_modules/@dgreenheck/ez-tree");
const output = path.join(root, "blender/forest-clearing/ez-tree-assets");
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
    seed: 41207,
    tune(o) {
      o.branch.sections = { 0: 20, 1: 10, 2: 6, 3: 3 };
      o.branch.segments = { 0: 16, 1: 7, 2: 4, 3: 3 };
      o.branch.children = { 0: 9, 1: 5, 2: 3 };
      o.leaves.count = 10;
      o.leaves.size = 4.2;
      o.leaves.sizeVariance = 0.5;
    },
  },
  {
    id: "great-ash",
    preset: "ash_large",
    seed: 52817,
    tune(o) {
      o.branch.sections = { 0: 20, 1: 9, 2: 6, 3: 3 };
      o.branch.segments = { 0: 16, 1: 6, 2: 4, 3: 3 };
      o.branch.radius = { ...o.branch.radius, 0: o.branch.radius[0] * 1.35 };
      o.leaves.count = 9;
      o.leaves.size = Math.max(3.6, o.leaves.size * 1.2);
    },
  },
  {
    id: "wood-a",
    preset: "oak_medium",
    seed: 61019,
    tune(o) {
      o.branch.levels = 2;
      o.branch.sections = { 0: 8, 1: 5, 2: 3, 3: 1 };
      o.branch.segments = { 0: 7, 1: 4, 2: 3, 3: 3 };
      o.branch.children = { 0: 7, 1: 4, 2: 3 };
      o.leaves.count = 9;
      o.leaves.size = 5.5;
      o.leaves.billboard = "single";
    },
  },
  {
    id: "wood-b",
    preset: "ash_medium",
    seed: 70411,
    tune(o) {
      o.branch.levels = 2;
      o.branch.sections = { 0: 8, 1: 5, 2: 3, 3: 1 };
      o.branch.segments = { 0: 7, 1: 4, 2: 3, 3: 3 };
      o.branch.children = { 0: 7, 1: 4, 2: 3 };
      o.leaves.count = 9;
      o.leaves.size = 5.5;
      o.leaves.billboard = "single";
    },
  },
  {
    id: "sapling",
    preset: "oak_small",
    seed: 83313,
    tune(o) {
      o.branch.levels = 2;
      o.branch.sections = { 0: 6, 1: 4, 2: 3, 3: 1 };
      o.branch.segments = { 0: 5, 1: 3, 2: 3, 3: 3 };
      o.leaves.count = 8;
      o.leaves.size = 2.2;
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
      trunkRadius: options.branch.radius[0],
      options,
      wood: raw(tree.branches),
      leaves: raw(tree.leaves),
    })
  );
  summary.push({
    id: variant.id,
    height: Number(height.toFixed(2)),
    trunkRadius: options.branch.radius[0],
    woodTriangles: tree.branches.indices.length / 3,
    leafCards: tree.leaves.verts.length / 12,
  });
}
for (const [from, to] of [
  ["leaves/oak_color.png", "oak_leaf.png"],
  ["bark/oak_color_1k.jpg", "oak_bark_color.jpg"],
  ["bark/oak_normal_1k.jpg", "oak_bark_normal.jpg"],
]) {
  await copyFile(path.join(library, "src/lib/assets", from), path.join(output, to));
}
await writeFile(
  path.join(output, "family.json"),
  JSON.stringify({ generator: "@dgreenheck/ez-tree@1.1.0", variants: summary }, null, 2)
);
console.log(JSON.stringify(summary, null, 2));

// The clearing's trees stand on the existing Forest terrain
// (static/models/forest/forest-environment.glb, still loaded at runtime).
// Blender cannot read its meshopt/Draco data, so this samples its height on a
// 1 m grid out to 64 m for the Blender build to seat every trunk on.
{
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const { realpathSync } = await import("node:fs");
  const req = createRequire(
    realpathSync(path.join(root, "node_modules/@gltf-transform/cli/package.json"))
  );
  const load = (id) => import(pathToFileURL(req.resolve(id)).href);
  const { NodeIO } = await load("@gltf-transform/core");
  const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
  const { MeshoptDecoder } = await load("meshoptimizer");
  const draco = (await load("draco3dgltf")).default;
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "meshopt.decoder": MeshoptDecoder,
      "draco3d.decoder": await draco.createDecoderModule(),
    });
  const doc = await io.read(path.join(root, "static/models/forest/forest-environment.glb"));
  const EXTENT = 64;
  const size = EXTENT * 2 + 1;
  const sum = new Float64Array(size * size);
  const count = new Uint32Array(size * size);
  for (const node of doc.getRoot().listNodes()) {
    if ((node.getExtras() ?? {}).tka_role !== "terrain") continue;
    const m = node.getWorldMatrix();
    for (const prim of node.getMesh().listPrimitives()) {
      const pos = prim.getAttribute("POSITION");
      const v = [];
      for (let i = 0; i < pos.getCount(); i += 1) {
        pos.getElement(i, v);
        const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12];
        const y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
        const z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
        const gx = Math.round(x) + EXTENT;
        const gz = Math.round(z) + EXTENT;
        if (gx < 0 || gz < 0 || gx >= size || gz >= size) continue;
        sum[gz * size + gx] += y;
        count[gz * size + gx] += 1;
      }
    }
  }
  // Fill empty cells from their nearest filled neighbours.
  const heights = new Array(size * size).fill(null);
  for (let i = 0; i < heights.length; i += 1) {
    if (count[i]) heights[i] = sum[i] / count[i];
  }
  for (let pass = 0; pass < 8; pass += 1) {
    const next = heights.slice();
    for (let gz = 0; gz < size; gz += 1) {
      for (let gx = 0; gx < size; gx += 1) {
        const i = gz * size + gx;
        if (heights[i] !== null) continue;
        let total = 0;
        let n = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = gx + dx;
          const z = gz + dz;
          if (x < 0 || z < 0 || x >= size || z >= size) continue;
          const h = heights[z * size + x];
          if (h === null) continue;
          total += h;
          n += 1;
        }
        if (n) next[i] = total / n;
      }
    }
    heights.splice(0, heights.length, ...next);
  }
  await writeFile(
    path.join(output, "terrain-heights.json"),
    JSON.stringify({
      extent: EXTENT,
      step: 1,
      note: "Runtime (x, z) metres; row-major by z then x, from -extent.",
      heights: heights.map((h) => Number((h ?? 0).toFixed(3))),
    })
  );
  console.log("terrain-heights.json written");
}
