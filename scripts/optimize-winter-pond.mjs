/**
 * Pack the blue-hour pond (scripts/build-winter-pond.py) for the browser:
 * GPU instancing for the spruces and conifers, WebP textures capped at 512 px
 * (the textured conifers now stand 34 m and further out), quantized meshopt
 * geometry. Writes static/models/winter/blue-hour-pond.glb and its manifest.
 *
 *   node scripts/optimize-winter-pond.mjs [raw.glb]
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createHash } from "node:crypto";

const root = path.resolve(import.meta.dirname, "..");
const requireFromCli = createRequire(
  path.join(
    root,
    "node_modules/.pnpm/@gltf-transform+cli@4.3.0/node_modules/@gltf-transform/cli/package.json"
  )
);
const { NodeIO } = await import(
  pathToFileURL(requireFromCli.resolve("@gltf-transform/core"))
);
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import(
  pathToFileURL(requireFromCli.resolve("@gltf-transform/extensions"))
);
const { reorder, instance, dedup, prune, textureCompress, quantize, weld } =
  await import(
    pathToFileURL(requireFromCli.resolve("@gltf-transform/functions"))
  );
const { MeshoptEncoder, MeshoptDecoder } = await import(
  pathToFileURL(requireFromCli.resolve("meshoptimizer"))
);
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });
const input =
  process.argv[2] ?? "E:/tka-studio/build/winter-pond/blue-hour-pond-raw.glb";
const output = path.join(root, "static/models/winter/blue-hour-pond.glb");
const document = await io.read(input);
await document.transform(
  textureCompress({
    encoder: sharp,
    targetFormat: "webp",
    resize: [512, 512],
    quality: 80,
  }),
  dedup(),
  instance({ min: 2 }),
  weld(),
  quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 12 }),
  prune(),
  reorder({ encoder: MeshoptEncoder, target: "size" })
);
// Instancing drops the source objects' names and roles; give them back, so
// the runtime can tell the near spruces (always all of them) from the
// middle and far depths (thinned on smaller devices).
const INSTANCE_ROLES = [
  ["Spruce needles", "spruce", "WinterPond_spruce_near"],
  ["Distant spruce", "farSpruce", "WinterPond_spruce_far"],
];
for (const node of document.getRoot().listNodes()) {
  if (!node.getExtension("EXT_mesh_gpu_instancing")) continue;
  const materials =
    node
      .getMesh()
      ?.listPrimitives()
      .map((p) => p.getMaterial()?.getName() ?? "") ?? [];
  const [, role, name] = INSTANCE_ROLES.find(([m]) => materials.includes(m)) ?? [
    "",
    "midConifer",
    "WinterPond_conifer_mid",
  ];
  node.setName(name).setExtras({ ...node.getExtras(), bluehourRole: role });
}

/**
 * The nearest ground distance from the stage centre of every fixed thing in
 * the model, per role: what the layout test holds against the 16 m clearance.
 * The ground and the mountains are not "things"; the edge templates are moved
 * by the runtime.
 */
function fixedClearances() {
  const nearest = {};
  const apply = (m, x, y, z) => [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
  const trs = (t, r, s) => {
    const [x, y, z, w] = r;
    const [sx, sy, sz] = s;
    return [
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const mul = (a, b) => {
    const out = new Array(16).fill(0);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return out;
  };
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    let role = node.getExtras().bluehourRole;
    for (let p = node.getParentNode(); !role && p; p = p.getParentNode())
      if (p.getExtras().winterEdge) role = "edgeTemplate";
    if (!role || role === "terrain" || role === "mountain" || role === "edgeTemplate")
      continue;
    const world = node.getWorldMatrix();
    const matrices = [];
    const inst = node.getExtension("EXT_mesh_gpu_instancing");
    if (inst) {
      const t = inst.getAttribute("TRANSLATION");
      const r = inst.getAttribute("ROTATION");
      const s = inst.getAttribute("SCALE");
      for (let i = 0; i < t.getCount(); i++)
        matrices.push(
          mul(
            world,
            trs(
              t.getElement(i, []),
              r ? r.getElement(i, []) : [0, 0, 0, 1],
              s ? s.getElement(i, []) : [1, 1, 1]
            )
          )
        );
    } else matrices.push(world);
    let best = nearest[role] ?? Infinity;
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute("POSITION");
      const v = [];
      for (const m of matrices)
        for (let i = 0; i < position.getCount(); i++) {
          position.getElement(i, v);
          const [x, , z] = apply(m, v[0], v[1], v[2]);
          best = Math.min(best, Math.hypot(x, z));
        }
    }
    nearest[role] = Math.round(best * 100) / 100;
  }
  return nearest;
}

document
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({
    method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
  });
const bytes = await io.writeBinary(document);
await writeFile(output, bytes);
let textureBytes = 0;
for (const t of document.getRoot().listTextures())
  textureBytes += t.getImage()?.byteLength ?? 0;
const manifest = {
  source: "scripts/build-winter-pond.py (opens blender/winter/blue-hour-lodge.blend read-only)",
  layout: "scripts/winter-pond-layout.json",
  bytes: bytes.length,
  textureBytes,
  compression: "EXT_meshopt_compression; quantized positions (16 bit)",
  textureFormat: "WebP, maximum 512 square",
  sha256: createHash("sha256").update(bytes).digest("hex"),
  meshes: document.getRoot().listMeshes().length,
  fixedClearance: fixedClearances(),
};
await writeFile(
  path.join(root, "static/models/winter/blue-hour-pond-manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n"
);
console.log(JSON.stringify(manifest, null, 2));
