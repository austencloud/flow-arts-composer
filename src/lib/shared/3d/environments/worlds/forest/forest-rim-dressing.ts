import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";

import { STAGE_DIRECTION_CUE_ROLE } from "../../domain/stage-direction-cues";
import {
  FOREST_CLEARING_LAYOUT,
  FOREST_EDGE_NODES,
  forestEdgePlacements,
  type ForestGroundPlacement,
} from "./forest-clearing-layout";
import { FOREST_FLOOR_TOP } from "./forest-clearing-floor";

/**
 * Everything at the clearing's rim, laid out for a floor of any radius: the
 * fire pit with its rocks, the two log benches beside it and the three
 * lantern poles (authored once in the clearing GLB and moved here), and the
 * repeated dressing (the loose ring of low mossy stones, ferns, surface roots,
 * fallen cones, the four direction-cue stones), instanced from the GLB's
 * templates. Each keeps its own distance from the rim in metres, and the
 * repeated pieces keep their spacing, so a larger rim carries more of them
 * rather than stretched ones.
 */
export interface ForestRimDressing {
  object: Group;
  /** Where each edge piece stands now. */
  readonly placements: Readonly<Record<keyof typeof FOREST_EDGE_NODES, ForestGroundPlacement>>;
  setRim(rimRadius: number, zOffset: number): void;
  setGroundY(groundY: number): void;
  dispose(): void;
}

const DEG = Math.PI / 180;
/** Instanced capacity: enough for a 40 m rim. */
const STONE_CAPACITY = 420;
const FERN_CAPACITY = 240;
const ROOT_CAPACITY = 24;
const CONE_CAPACITY = 160;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

interface Template {
  geometry: BufferGeometry;
  material: Material | Material[];
  /**
   * The template's own transform below ForestTemplates (authored at the
   * origin). Identity today; carried with every instance so a compressor that
   * moves a mesh's scale into its node cannot shrink or swell the rim.
   */
  local: Matrix4;
}

function findTemplate(root: Object3D, name: string): Template | null {
  const node = root.getObjectByName(name);
  if (!node) return null;
  let found: Mesh | null = null;
  node.traverse((child) => {
    if (!found && (child as Mesh).isMesh) found = child as Mesh;
  });
  if (!found) return null;
  const mesh = found as Mesh;
  const local = new Matrix4();
  for (let at: Object3D | null = mesh; at && at.name !== "ForestTemplates"; at = at.parent) {
    at.updateMatrix();
    local.premultiply(at.matrix);
  }
  return { geometry: mesh.geometry, material: mesh.material, local };
}

/** How much room each edge piece keeps clear of the repeated dressing. */
function clearRadius(id: string): number {
  if (id === "firePit") return 1.55;
  if (id.startsWith("bench")) return 1.25;
  return 0.55;
}

function blocked(
  angle: number,
  distance: number,
  placements: Record<string, ForestGroundPlacement>,
  zOffset: number
): boolean {
  const x = Math.sin(angle) * distance;
  const z = zOffset + Math.cos(angle) * distance;
  for (const [id, p] of Object.entries(placements)) {
    if (Math.hypot(x - p.x, z - p.z) < clearRadius(id)) return true;
  }
  return false;
}

export function createForestRimDressing(options: {
  clearing: Object3D;
  groundY: number;
  rimRadius: number;
  zOffset?: number;
  showDirectionCues?: boolean;
}): ForestRimDressing {
  const object = new Group();
  object.name = "forest-rim-dressing";
  object.position.y = options.groundY;
  const { clearing } = options;
  const layout = FOREST_CLEARING_LAYOUT;

  // Edge pieces authored in the GLB: found by name, moved here each layout.
  const edgeNodes = Object.fromEntries(
    Object.entries(FOREST_EDGE_NODES).map(([id, name]) => [
      id,
      clearing.getObjectByName(name) ?? null,
    ])
  ) as Record<keyof typeof FOREST_EDGE_NODES, Object3D | null>;

  // Templates: hidden in place, drawn as instances.
  const templateRoot = clearing.getObjectByName("ForestTemplates");
  if (templateRoot) templateRoot.visible = false;
  const instanced: InstancedMesh[] = [];
  function makeInstanced(name: string, template: Template | null, capacity: number) {
    if (!template) return null;
    const mesh = new InstancedMesh(template.geometry, template.material, capacity);
    mesh.name = name;
    mesh.userData.templateLocal = template.local;
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    object.add(mesh);
    instanced.push(mesh);
    return mesh;
  }
  const stones = ["A", "B", "C"].map((key) =>
    makeInstanced(
      `forest-rim-stones-${key}`,
      findTemplate(clearing, `ForestTemplate_Stone_${key}`),
      STONE_CAPACITY
    )
  );
  const ferns = ["A", "B", "C"].map((key) =>
    makeInstanced(
      `forest-rim-ferns-${key}`,
      findTemplate(clearing, `ForestTemplate_Fern_${key}`),
      FERN_CAPACITY
    )
  );
  const roots = ["A", "B"].map((key) =>
    makeInstanced(
      `forest-rim-roots-${key}`,
      findTemplate(clearing, `ForestTemplate_Root_${key}`),
      ROOT_CAPACITY
    )
  );
  const cones = makeInstanced(
    "forest-floor-cones",
    findTemplate(clearing, "ForestTemplate_Cone"),
    CONE_CAPACITY
  );
  // Stones near the fire take its light; let them throw a little shadow.
  for (const mesh of stones) if (mesh) mesh.castShadow = true;

  // Direction cues: four small pale stones set flush just inside the rim,
  // tagged so a recording hides them. Front (toward the camera) is largest.
  const cueTemplate = findTemplate(clearing, "ForestTemplate_CueStone");
  const cues: { mesh: Mesh; angle: number }[] = [];
  if (cueTemplate) {
    for (const [name, angle, scale] of [
      ["forest-cue-downstage", 0, 1.35],
      ["forest-cue-upstage", Math.PI, 1],
      ["forest-cue-right", Math.PI / 2, 1],
      ["forest-cue-left", -Math.PI / 2, 1],
    ] as const) {
      const mesh = new Mesh(cueTemplate.geometry, cueTemplate.material);
      mesh.name = name;
      mesh.userData.templateLocal = cueTemplate.local;
      mesh.userData.cueScale = scale;
      mesh.matrixAutoUpdate = false;
      mesh.userData.tka_role = STAGE_DIRECTION_CUE_ROLE;
      mesh.visible = options.showDirectionCues ?? true;
      mesh.receiveShadow = true;
      cues.push({ mesh, angle });
      object.add(mesh);
    }
  }

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  const position = new Vector3();
  const up = new Vector3(0, 1, 0);
  let placements = forestEdgePlacements(options.rimRadius, options.zOffset ?? 0);

  function put(mesh: InstancedMesh | null, x: number, y: number, z: number, yaw: number, s: number) {
    if (!mesh || mesh.count >= (mesh.instanceMatrix.count ?? 0)) return;
    position.set(x, y, z);
    quaternion.setFromAxisAngle(up, yaw);
    scale.setScalar(s);
    matrix.compose(position, quaternion, scale);
    matrix.multiply(mesh.userData.templateLocal as Matrix4);
    mesh.setMatrixAt(mesh.count, matrix);
    mesh.count += 1;
  }

  function layoutRim(rimRadius: number, zOffset: number): void {
    placements = forestEdgePlacements(rimRadius, zOffset);
    for (const [id, node] of Object.entries(edgeNodes)) {
      if (!node) continue;
      const p = placements[id as keyof typeof placements];
      node.position.set(p.x, 0, p.z);
      node.rotation.set(0, p.yaw, 0);
      node.updateMatrixWorld(true);
    }
    for (const mesh of instanced) mesh.count = 0;

    // The loose ring of low mossy stones, spaced in metres.
    const stoneRadius = rimRadius + layout.stoneRing.rimOffset;
    const stoneCount = Math.max(12, Math.floor((Math.PI * 2 * stoneRadius) / layout.stoneRing.spacing));
    for (let index = 0; index < stoneCount; index += 1) {
      const seed = index * 1.37 + stoneCount * 0.011;
      if (hash(seed + 3) < layout.stoneRing.skipChance) continue;
      const angle = ((index + (hash(seed) - 0.5) * 0.5) / stoneCount) * Math.PI * 2;
      const distance = stoneRadius + (hash(seed + 7) - 0.5) * 0.22;
      if (blocked(angle, distance, placements, zOffset)) continue;
      const variant = stones[Math.floor(hash(seed + 11) * 3) % 3]!;
      put(
        variant,
        Math.sin(angle) * distance,
        FOREST_FLOOR_TOP - 0.02,
        zOffset + Math.cos(angle) * distance,
        hash(seed + 13) * Math.PI * 2,
        0.6 + hash(seed + 17) * 0.55
      );
    }

    // Ferns in loose clumps beyond the stones, clear of the front of the
    // view, the camp and the lanterns.
    const [fernNear, fernFar] = layout.ferns.rimOffsetRange as [number, number];
    const fernRadius = rimRadius + (fernNear + fernFar) / 2;
    const fernCount = Math.floor((Math.PI * 2 * fernRadius) / layout.ferns.spacing);
    const frontGap = layout.ferns.frontGap * DEG;
    for (let index = 0; index < fernCount; index += 1) {
      const angle = ((index + (hash(index * 2.1) - 0.5)) / fernCount) * Math.PI * 2;
      const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (Math.abs(wrapped) < frontGap) continue;
      // Clumps: a slow wave round the rim decides where ferns gather.
      const clump = Math.sin(angle * 5.0 + 1.3) * 0.5 + Math.sin(angle * 11.0) * 0.3;
      if (clump + hash(index * 3.3) * 0.6 < 0.15) continue;
      const distance = rimRadius + fernNear + hash(index * 5.7) * (fernFar - fernNear);
      if (blocked(angle, distance, placements, zOffset)) continue;
      put(
        ferns[index % 3]!,
        Math.sin(angle) * distance,
        FOREST_FLOOR_TOP - 0.03,
        zOffset + Math.cos(angle) * distance,
        hash(index * 7.9) * Math.PI * 2,
        0.75 + hash(index * 9.1) * 0.55
      );
    }

    // Surface roots breaking the earth just beyond the rim, behind and to
    // the sides, running roughly along it.
    const [rootNear, rootFar] = layout.roots.rimOffsetRange as [number, number];
    const [arcFrom, arcTo] = layout.roots.arc as [number, number];
    for (let index = 0; index < layout.roots.count; index += 1) {
      const t = (index + hash(index * 4.4)) / layout.roots.count;
      const angle = (arcFrom + (arcTo - arcFrom) * t) * DEG;
      const distance = rimRadius + rootNear + hash(index * 6.6) * (rootFar - rootNear);
      if (blocked(angle, distance, placements, zOffset)) continue;
      put(
        roots[index % 2]!,
        Math.sin(angle) * distance,
        FOREST_FLOOR_TOP - 0.01,
        zOffset + Math.cos(angle) * distance,
        angle + Math.PI / 2 + (hash(index * 8.8) - 0.5) * 0.9,
        0.9 + hash(index * 1.9) * 0.5
      );
    }

    // Fallen cones scattered through the needle band.
    const [coneNear, coneFar] = layout.cones.rimOffsetRange as [number, number];
    const coneCount = Math.min(
      CONE_CAPACITY,
      Math.round(layout.cones.count * Math.max(1, rimRadius / 4))
    );
    for (let index = 0; index < coneCount; index += 1) {
      const angle = hash(index * 12.7) * Math.PI * 2;
      const distance = rimRadius + coneNear + hash(index * 3.9) * (coneFar - coneNear);
      if (blocked(angle, distance, placements, zOffset)) continue;
      put(
        cones,
        Math.sin(angle) * distance,
        FOREST_FLOOR_TOP,
        zOffset + Math.cos(angle) * distance,
        hash(index * 5.3) * Math.PI * 2,
        0.8 + hash(index * 2.7) * 0.5
      );
    }

    for (const mesh of instanced) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    for (const cue of cues) {
      const distance = rimRadius - 0.22;
      cue.mesh.position.set(
        Math.sin(cue.angle) * distance,
        FOREST_FLOOR_TOP - 0.012,
        zOffset + Math.cos(cue.angle) * distance
      );
      cue.mesh.rotation.set(0, cue.angle, 0);
      cue.mesh.scale.setScalar(cue.mesh.userData.cueScale as number);
      cue.mesh.updateMatrix();
      cue.mesh.matrix.multiply(cue.mesh.userData.templateLocal as Matrix4);
    }
  }
  layoutRim(options.rimRadius, options.zOffset ?? 0);

  return {
    object,
    get placements() {
      return placements;
    },
    setRim(rimRadius, zOffset) {
      layoutRim(rimRadius, zOffset);
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    dispose() {
      for (const mesh of instanced) mesh.dispose();
      object.clear();
    },
  };
}
