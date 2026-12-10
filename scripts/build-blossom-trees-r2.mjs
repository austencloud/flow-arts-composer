#!/usr/bin/env node
/**
 * Blossom lift (2026-12-02): split the existing garden model into what the
 * lifted scene still shows.
 *
 * The old model (static/models/blossom/blossom_environment.glb, 12.3 MB) held
 * the trees, the terrain, a river channel, the old stage slab and steps,
 * fixed lanterns, the shore stones and an 836k-vertex understory. The lift
 * keeps only the cherry trees from it, untouched (no re-encode beyond what
 * prune needs), and rebuilds the ground in Blender
 * (scripts/build-blossom-garden-r2.py), which reads the old terrain heights
 * this script writes so the trees' roots still meet the ground.
 *
 * Outputs:
 *   static/models/blossom/blossom_trees_r2.glb   the four near trees and the
 *                                                instanced grove, nothing else
 *   blender/blossom-r2/terrain-heights.json      the old terrain as a height
 *                                                grid in the viewer's axes
 *                                                (x left on screen... see
 *                                                blossom-garden-layout.ts)
 *
 * The old model is authored in plan axes and the runtime turns it half a turn
 * (rotation.y = PI), so viewer (x, z) = (-gltfX, -gltfZ).
 */
import { createRequire } from "node:module";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const INPUT = resolve("static/models/blossom/blossom_environment.glb");
const OUTPUT = resolve("static/models/blossom/blossom_trees_r2.glb");
const HEIGHTS = resolve("blender/blossom-r2/terrain-heights.json");

const cliPackage = resolve(
  "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json"
);
const requireFromCli = createRequire(cliPackage);
const load = (id) => import(pathToFileURL(requireFromCli.resolve(id)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { prune } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
  "meshopt.decoder": MeshoptDecoder,
});
const document = await io.read(INPUT);
const root = document.getRoot();

// 1. The old terrain as a regular height grid.
const terrain = root.listNodes().find((n) => n.getName() === "Amphitheatre_Terrain");
if (!terrain) throw new Error("Amphitheatre_Terrain not found");
const matrix = terrain.getWorldMatrix();
const positions = terrain.getMesh().listPrimitives()[0].getAttribute("POSITION");
const points = [];
const v = [0, 0, 0];
for (let i = 0; i < positions.getCount(); i += 1) {
  positions.getElement(i, v);
  const x = matrix[0] * v[0] + matrix[4] * v[1] + matrix[8] * v[2] + matrix[12];
  const y = matrix[1] * v[0] + matrix[5] * v[1] + matrix[9] * v[2] + matrix[13];
  const z = matrix[2] * v[0] + matrix[6] * v[1] + matrix[10] * v[2] + matrix[14];
  points.push([-x, y, -z]);
}
const STEP = 0.75;
const HALF = 72;
const size = Math.round((2 * HALF) / STEP) + 1;
const grid = new Array(size * size).fill(null);
for (const [x, y, z] of points) {
  const i = Math.round((x + HALF) / STEP);
  const j = Math.round((z + HALF) / STEP);
  if (i < 0 || j < 0 || i >= size || j >= size) continue;
  grid[j * size + i] = Math.round(y * 1000) / 1000;
}
const missing = grid.filter((h) => h === null).length;
if (missing > 0) throw new Error(`terrain grid has ${missing} holes; it is not the 193x193 grid this expects`);
mkdirSync(resolve("blender/blossom-r2"), { recursive: true });
writeFileSync(
  HEIGHTS,
  JSON.stringify({ axes: "viewer x, z (old model turned half a turn)", origin: -HALF, step: STEP, size, heights: grid })
);

// 2. Keep only the cherry trees.
const KEEP = /^(Ancient_Cherry_|Garden_Cherry_)/;
for (const node of root.listNodes()) {
  const isGrove = node.getExtension("EXT_mesh_gpu_instancing") !== null;
  if (KEEP.test(node.getName()) || isGrove) continue;
  if (node.getMesh()) node.setMesh(null);
}
await document.transform(prune({ keepLeaves: false }));
await io.write(OUTPUT, document);

const mb = (path) => (statSync(path).size / 1024 / 1024).toFixed(2);
console.log(`trees: ${OUTPUT} ${mb(OUTPUT)} MB (from ${mb(INPUT)} MB)`);
console.log(`heights: ${HEIGHTS} ${size}x${size}`);
for (const node of root.listNodes()) {
  if (node.getMesh()) console.log("  kept", node.getName() || "(grove instances)", node.getMesh().getName());
}
