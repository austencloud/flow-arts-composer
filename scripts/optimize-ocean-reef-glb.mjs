#!/usr/bin/env node
/**
 * The two ends of the ocean reef build (scripts/build-ocean-reef.py sits in
 * the middle).
 *
 *   node scripts/optimize-ocean-reef-glb.mjs prep [--sources DIR] [--work DIR]
 *     Reads each library model the reef uses, simplifies it to a fixed
 *     outline error (not a ratio: the Meshy sources are uniform remeshes of
 *     up to 2.4 million triangles, and a 0.3 ratio would keep 700 000 of
 *     them; at an error of 0.3% of the model's radius the outline is the
 *     same, see the proof sheet), takes out any baked glow, and writes plain
 *     GLBs Blender can read into WORK/prep/.
 *
 *   blender -b --factory-startup --python scripts/build-ocean-reef.py
 *     Composes the clusters, columns and the fixed reef from those pieces and
 *     writes WORK/ocean-reef-near_raw.glb and WORK/ocean-reef-far_raw.glb,
 *     the unoptimised copies the Unreal twin imports.
 *
 *   node scripts/optimize-ocean-reef-glb.mjs pack [--work DIR]
 *     Shrinks those for the web: WebP textures (1024 near, 512 far: the
 *     viewer's glTF loader reads WebP; it has no KTX2 transcoder for this
 *     scene), GPU instancing for the fixed reef's repeats, meshopt geometry,
 *     into static/models/ocean/ocean-reef-near.glb and ocean-reef-far.glb.
 *
 * Sources default to the git-ignored library in the repo; WORK defaults to
 * E:/tka-studio/build/ocean-reef, outside every checkout.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const command = args[0];
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const SOURCES = resolve(option("--sources", "static/models/ocean/.sources"));
const TRACKED = resolve("static/models/ocean");
const WORK = resolve(option("--work", "E:/tka-studio/build/ocean-reef"));
const PREP = join(WORK, "prep");

const cliPackage = resolve(
  "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json",
);
const requireFromCli = createRequire(cliPackage);
const load = (id) => import(pathToFileURL(requireFromCli.resolve(id)).href);
const { NodeIO, PropertyType } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS } = await load("@gltf-transform/extensions");
const { dedup, dequantize, prune, weld, meshopt, instance, simplifyPrimitive, textureCompress } =
  await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });

/**
 * Every library piece the reef uses. `near` and `far` are the outline error
 * for that set, as a fraction of the model's radius (null: not used there;
 * 0: kept as it is). Paths are in the source library unless `tracked`.
 */
const PIECES = [
  // Real rock, Poly Haven scans (CC0).
  { id: "boulder", file: "polyhaven__boulder_01.glb", near: 0.004, far: 0.008 },
  { id: "coast_rocks", file: "polyhaven__coast_rocks_05.glb", near: 0.005, far: 0.008 },
  { id: "sand_rocks", file: "polyhaven__sand_rocks_small_01.glb", near: 0.004, far: null },
  { id: "stone", file: "polyhaven__stone_01.glb", near: 0.004, far: null },
  // Rock with growth on it (Meshy, Austen's account).
  { id: "encrusted_rock", file: "meshy__coral_encrusted_rock.glb", near: 0, far: 0.006 },
  { id: "rock_table", file: "meshy__underwater_rock_table.glb", near: 0, far: 0.006 },
  { id: "bommie", file: "structures/coral-bommie.glb", tracked: true, near: null, far: 0.004 },
  // Corals (Meshy).
  { id: "brain", file: "meshy__brain_coral.glb", near: 0.003, far: 0.008 },
  { id: "staghorn", file: "meshy__staghorn_coral.glb", near: 0.003, far: 0.008 },
  { id: "table", file: "meshy__table_coral.glb", near: 0.003, far: 0.008 },
  { id: "fan", file: "meshy__fan_coral.glb", near: 0.003, far: 0.008 },
  { id: "branch", file: "meshy__photorealistic_coral_0.glb", near: 0.003, far: null },
  { id: "tube", file: "meshy__photorealistic_coral_1.glb", near: 0.005, far: 0.008 },
  // Plants and small life.
  { id: "grass", file: "meshy__sea_grass.glb", near: 0.003, far: null },
  { id: "kelp_giant", file: "kelp/leafy_kelp.glb", tracked: true, near: null, far: 0, skinned: true },
  { id: "anemone", file: "anemone.glb", near: 0, far: null },
  { id: "starfish", file: "starfish.glb", near: 0, far: null },
];

function trianglesOf(document) {
  let total = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      total += (primitive.getIndices()?.getCount() ?? 0) / 3;
    }
  }
  return Math.round(total);
}

/** Same surface for everything: no glow, no metal, one roughness. */
function evenMaterials(document) {
  for (const material of document.getRoot().listMaterials()) {
    material.setEmissiveFactor([0, 0, 0]);
    material.setEmissiveTexture(null);
    material.setMetallicFactor(0);
    if (!material.getMetallicRoughnessTexture()) material.setRoughnessFactor(0.85);
  }
}

async function prep() {
  mkdirSync(PREP, { recursive: true });
  for (const piece of PIECES) {
    const input = piece.tracked ? join(TRACKED, piece.file) : join(SOURCES, piece.file);
    if (!existsSync(input)) throw new Error(`Missing source: ${input}`);
    for (const set of ["near", "far"]) {
      const error = piece[set];
      if (error === null || error === undefined) continue;
      const document = await io.read(input);
      // Animations and morphs are not used; the kelp's skin is applied in Blender.
      // The kelp's shape lives in its animated pose: Blender applies frame 1.
      if (!piece.skinned) {
        for (const animation of document.getRoot().listAnimations()) animation.dispose();
      }
      const before = trianglesOf(document);
      // The kelp is skinned and quantised into its bind matrices: pass it
      // through untouched (Blender applies the skin at rest).
      if (!piece.skinned) await document.transform(dequantize(), weld());
      if (error > 0) {
        for (const mesh of document.getRoot().listMeshes()) {
          for (const primitive of mesh.listPrimitives()) {
            simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: 0, error });
          }
        }
      }
      evenMaterials(document);
      if (!piece.skinned) await document.transform(prune());
      // Blender's importer cannot read meshopt: strip it for the hand-off.
      for (const extension of document.getRoot().listExtensionsUsed()) {
        if (
          extension.extensionName === "EXT_meshopt_compression" ||
          (extension.extensionName === "KHR_mesh_quantization" && !piece.skinned)
        ) {
          extension.dispose();
        }
      }
      const output = join(PREP, `${piece.id}__${set}.glb`);
      await io.write(output, document);
      const after = trianglesOf(document);
      console.log(
        `${piece.id.padEnd(15)} ${set} error ${String(error).padEnd(5)} ` +
          `${String(before).padStart(8)} -> ${String(after).padStart(7)} triangles ` +
          `(${(after / before).toFixed(3)})`,
      );
    }
  }
}

/**
 * The sand he praised (Poly Haven, CC0, from ocean-environment.glb) rides in
 * the near file as one material on a tiny swatch; the runtime samples it in
 * world space across the seabed and the plaza's drift.
 */
async function addSandSwatch(document) {
  const source = await io.read(resolve("static/models/ocean/ocean-environment.glb"));
  const sand = source.getRoot().listMaterials().find((m) => m.getName() === "Seabed_Sand_PBR");
  if (!sand) throw new Error("Seabed_Sand_PBR not found in ocean-environment.glb");
  const copy = (name, texture) =>
    document.createTexture(name).setImage(texture.getImage()).setMimeType(texture.getMimeType());
  const material = document
    .createMaterial("OR_Sand")
    .setBaseColorTexture(copy("sand_diffuse", sand.getBaseColorTexture()))
    .setNormalTexture(copy("sand_normal", sand.getNormalTexture()))
    .setMetallicRoughnessTexture(copy("sand_roughness", sand.getMetallicRoughnessTexture()))
    .setMetallicFactor(0)
    .setRoughnessFactor(1);
  const buffer = document.getRoot().listBuffers()[0];
  const position = document
    .createAccessor()
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0, 0.01]))
    .setBuffer(buffer);
  const uv = document
    .createAccessor()
    .setType("VEC2")
    .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
    .setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute("POSITION", position)
    .setAttribute("TEXCOORD_0", uv)
    .setMaterial(material);
  const mesh = document.createMesh("OR_SandSwatch").addPrimitive(primitive);
  const node = document.createNode("OR_SandSwatch").setMesh(mesh);
  document.getRoot().listScenes()[0].addChild(node);
}

/**
 * The curtain waits only for the plaza and this rim set: the sand and the
 * plaza's own broken stone (drawn in the runtime limestone, so its own
 * textures are dropped). The rest of the near set arrives after the reveal
 * and fades in.
 */
const RIM_ROOTS = new Set(["OR_SandSwatch", "OR_TemplateDrumA", "OR_TemplateDrumB", "OR_TemplateFallenColumn"]);

function disposeTree(node) {
  for (const child of node.listChildren()) disposeTree(child);
  node.dispose();
}

async function pack() {
  const sets = [
    { name: "ocean-reef-rim", source: "ocean-reef-near", size: 1024, instancing: false, keep: (name) => RIM_ROOTS.has(name) },
    { name: "ocean-reef-near", source: "ocean-reef-near", size: 1024, instancing: false, keep: (name) => !RIM_ROOTS.has(name) },
    { name: "ocean-reef-far", source: "ocean-reef-far", size: 512, instancing: true },
  ];
  for (const set of sets) {
    const input = join(WORK, `${set.source}_raw.glb`);
    const output = resolve(`static/models/ocean/${set.name}.glb`);
    if (!existsSync(input)) throw new Error(`Missing ${input}: run build-ocean-reef.py first.`);
    const document = await io.read(input);
    if (set.name === "ocean-reef-rim") await addSandSwatch(document);
    if (set.keep) {
      for (const scene of document.getRoot().listScenes()) {
        for (const node of scene.listChildren()) {
          if (!set.keep(node.getName())) disposeTree(node);
        }
      }
      // The rim set leaves out the sea grass at the fallen column's foot: it
      // alone would double the bytes the curtain waits for, and the patches
      // round the rim carry plenty.
      if (set.name === "ocean-reef-rim") {
        for (const node of document.getRoot().listNodes()) {
          if (node.getMesh()?.getName() === "OR_grass") disposeTree(node);
        }
      }
      for (const material of document.getRoot().listMaterials()) {
        if (!/stone_plaza/.test(material.getName())) continue;
        material.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null);
        material.setOcclusionTexture(null).setEmissiveTexture(null);
      }
    }
    const transforms = [
      dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE, PropertyType.MATERIAL] }),
      prune({ keepLeaves: true, keepAttributes: false }),
    ];
    // The near set's templates are placed by the runtime, which instances
    // them itself; the far reef is fixed, so its repeats instance here.
    if (set.instancing) transforms.push(instance({ min: 2 }));
    // Colour at full size for the set; the normal and roughness maps of the
    // rock scans at half, where the difference never shows at this framing.
    transforms.push(
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        slots: /^(normalTexture|metallicRoughnessTexture)$/,
        resize: [set.size / 2, set.size / 2],
        quality: 80,
      }),
      textureCompress({
        encoder: sharp,
        targetFormat: "webp",
        resize: [set.size, set.size],
        quality: 80,
      }),
      meshopt({
        encoder: MeshoptEncoder,
        level: "high",
        quantizePosition: 14,
        quantizeNormal: 8,
        quantizeTexcoord: 12,
      }),
    );
    await document.transform(...transforms);
    await io.write(output, document);
    const root = document.getRoot();
    const textureBytes = root
      .listTextures()
      .reduce((sum, texture) => sum + (texture.getImage()?.byteLength ?? 0), 0);
    console.log(
      `${set.name}: ${(statSync(input).size / 1e6).toFixed(2)} MB raw -> ` +
        `${(statSync(output).size / 1e6).toFixed(2)} MB (${(textureBytes / 1e6).toFixed(2)} MB textures, ` +
        `${root.listTextures().length} textures, ${root.listMeshes().length} meshes, ` +
        `${trianglesOf(document)} triangles before instancing)`,
    );
  }
}

if (command === "prep") await prep();
else if (command === "pack") await pack();
else {
  console.error("Usage: node scripts/optimize-ocean-reef-glb.mjs prep|pack [--sources DIR] [--work DIR]");
  process.exit(1);
}
