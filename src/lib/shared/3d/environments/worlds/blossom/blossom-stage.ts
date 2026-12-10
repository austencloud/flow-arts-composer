import {
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,

  Quaternion,
  RingGeometry,
  Vector3,
  type Material,
} from "three";
import { CANONICAL_PERFORMER_ANCHOR_Y } from "../../domain/stage-coordinate-frame";
import {
  BLOSSOM_BAND_WIDTH,
  BLOSSOM_BENCHES,
  BLOSSOM_DRIFT_INNER,
  BLOSSOM_DRIFT_OUTER,
  BLOSSOM_FLAT_RADIUS,
  BLOSSOM_GARDEN_FLOOR,
  BLOSSOM_LAWN_PETALS_TO,
  BLOSSOM_MOSS_WIDTH,
  BLOSSOM_RIM_ROCKS,
  BLOSSOM_STONE_LANTERNS,
  BLOSSOM_STONE_PETALS_FROM,
  blossomRimPlacement,
  getBlossomLanternPlacement,
  getBlossomSteppingStones,
  getBlossomPathLanterns,
  BLOSSOM_PATH_LANTERN_SCALE,
} from "./blossom-garden-layout";
import {
  createBlossomBandMaterial,
  createBlossomPetalMaterial,
  createBlossomStoneMaterial,
  createBlossomTerraceMaterial,
  createBlossomWashiMaterial,
  type BlossomLanternUniforms,
} from "./blossom-materials";

/**
 * The garden terrace the performers stand on, and everything that keeps its
 * distance from its rim (Jace's brief, 2026-12-02):
 *
 * - a round floor of fitted dark stone with a kerb of cut blocks, as wide as
 *   the cast needs; the stones keep their size as it grows;
 * - a band of moss and raked gravel round it;
 * - stone lanterns, low benches and shaped rocks at fixed distances from the
 *   rim, placed from the model's templates;
 * - fallen petals in drifts at the rim and thinly on the stone;
 * - the near ends of the stepping-stone paths, out to the flat floor's edge.
 *
 * The terrace top is the performer's anchor; the garden floor it stands on is
 * BLOSSOM_GARDEN_FLOOR. Every part is a child of this group, which sits at the
 * scene's groundY.
 */

export interface BlossomStageTemplates {
  stoneLantern?: BufferGeometry;
  stoneLanternGlow?: BufferGeometry;
  bench?: BufferGeometry;
  rocks: BufferGeometry[];
  steppingStone?: BufferGeometry;
}

export interface BlossomStageOptions {
  radius: number;
  groundY: number;
  showDirectionCues: boolean;
  lanterns: BlossomLanternUniforms;
  templates: BlossomStageTemplates;
  shadows: boolean;
  /** Falling and settled petal density, 0..1 (quality tier). */
  petalDensity: number;
}

export interface BlossomStage {
  object: Group;
  radius(): number;
  setGroundY(groundY: number): void;
  setRadius(radius: number): void;
  setDirectionCues(visible: boolean): void;
  /** Positions of the stone lanterns' fire boxes, in stage-group metres. */
  lanternFires(): Vector3[];
  /** Fire boxes of the small path lanterns along the stepping stones. */
  pathLanternFires(): Vector3[];
  dispose(): void;
}

const KERB_DROP = 0.16;

/** A single petal: a notched oval, cupped a little, about 6 cm long. */
export function createBlossomPetalGeometry(length = 0.06): BufferGeometry {
  const half = length / 2;
  const width = length * 0.36;
  const outline: [number, number][] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = Math.PI * t;
    // Narrow at the base, broad and notched at the tip.
    const y = -half + length * (1 - Math.cos(angle)) * 0.5;
    const w = Math.sin(angle) ** 0.8 * width * (0.6 + 0.4 * t);
    outline.push([w, y]);
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const centre = [0, 0, 0.004];
  const cup = (x: number) => 0.004 * (x / width) ** 2 * 3;
  const right = outline;
  const left = outline.map(([x, y]) => [-x, y] as [number, number]);
  const notch: [number, number] = [0, half - length * 0.12];
  const ring = [...right, notch, ...left.reverse()];
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[i + 1]!;
    positions.push(centre[0]!, centre[1]!, centre[2]!, ax, ay, cup(ax), bx, by, cup(bx));
    normals.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  return geometry;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Grows an instanced mesh's capacity when a larger stage needs more. */
class GrowingInstances {
  mesh: InstancedMesh;
  constructor(
    private readonly parent: Group,
    private readonly geometry: BufferGeometry,
    private readonly material: Material,
    private readonly name: string,
    private readonly cast: boolean,
    capacity = 16
  ) {
    this.mesh = this.make(capacity);
  }
  private make(capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.name = this.name;
    mesh.castShadow = this.cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.parent.add(mesh);
    return mesh;
  }
  set(matrices: Matrix4[], colors?: Color[]): void {
    if (matrices.length > this.mesh.instanceMatrix.count) {
      this.parent.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = this.make(Math.ceil(matrices.length * 1.25));
    }
    matrices.forEach((matrix, index) => {
      this.mesh.setMatrixAt(index, matrix);
      if (colors) this.mesh.setColorAt(index, colors[index]!);
    });
    this.mesh.count = matrices.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.dispose();
  }
}

const UP = new Vector3(0, 1, 0);
function placement(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale = 1,
  tilt?: Quaternion
): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(UP, yaw);
  if (tilt) q.multiply(tilt);
  return new Matrix4().compose(
    new Vector3(x, y, z),
    q,
    new Vector3(scale, scale, scale)
  );
}

/** A level garden terrace sized to the cast, with its edge set. */
export function createBlossomStage(options: BlossomStageOptions): BlossomStage {
  const root = new Group();
  root.name = "blossom-performance-stage";
  root.position.y = options.groundY;
  const deckTop = CANONICAL_PERFORMER_ANCHOR_Y;
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const instances: GrowingInstances[] = [];
  let radius = 0;

  // The terrace floor and kerb share one stone material; the floor circle
  // is scaled, so the stone pattern (in world metres) never stretches.
  const stone = createBlossomTerraceMaterial(options.lanterns);
  materials.add(stone);
  const floorGeometry = new CircleGeometry(1, 128);
  floorGeometry.rotateX(-Math.PI / 2);
  geometries.add(floorGeometry);
  const floor = new Mesh(floorGeometry, stone);
  floor.name = "blossom-stage-slate";
  floor.position.y = deckTop;
  floor.receiveShadow = true;
  root.add(floor);

  const kerbGeometry = new CylinderGeometry(1, 1, KERB_DROP + 0.02, 128, 1, true);
  geometries.add(kerbGeometry);
  const kerbMaterial = createBlossomStoneMaterial(
    options.lanterns,
    "BL_Kerb",
    "#55524c",
    0.7
  );
  kerbMaterial.vertexColors = false;
  materials.add(kerbMaterial);
  const kerb = new Mesh(kerbGeometry, kerbMaterial);
  kerb.name = "blossom-stage-kerb";
  kerb.position.y = deckTop - KERB_DROP / 2;
  kerb.receiveShadow = true;
  root.add(kerb);

  // Moss and raked gravel: a ring of fixed width, rebuilt as the rim moves.
  const band = createBlossomBandMaterial(
    options.lanterns,
    BLOSSOM_MOSS_WIDTH,
    BLOSSOM_BAND_WIDTH
  );
  materials.add(band);
  let bandGeometry = new RingGeometry(1, 2, 96, 1);
  geometries.add(bandGeometry);
  const bandMesh = new Mesh(bandGeometry, band);
  bandMesh.name = "blossom-stage-moss-gravel";
  bandMesh.rotation.x = -Math.PI / 2;
  bandMesh.position.y = BLOSSOM_GARDEN_FLOOR + 0.035;
  bandMesh.receiveShadow = true;
  bandMesh.renderOrder = 1;
  root.add(bandMesh);

  // Edge set from the model's templates.
  const lanternStone = createBlossomStoneMaterial(
    options.lanterns,
    "BL_LanternStone",
    "#8d877c"
  );
  const benchStone = createBlossomStoneMaterial(
    options.lanterns,
    "BL_BenchStone",
    "#6f6c66"
  );
  const rockStone = createBlossomStoneMaterial(
    options.lanterns,
    "BL_Rock",
    "#5d5e5b"
  );
  const washi = createBlossomWashiMaterial("BL_StoneLanternPaper");
  for (const material of [lanternStone, benchStone, rockStone, washi])
    materials.add(material);
  const t = options.templates;
  const lanternMesh = t.stoneLantern
    ? new GrowingInstances(root, t.stoneLantern, lanternStone, "blossom-stone-lanterns", options.shadows, 8)
    : null;
  const glowMesh = t.stoneLanternGlow
    ? new GrowingInstances(root, t.stoneLanternGlow, washi, "blossom-stone-lantern-paper", false, 8)
    : null;
  const benchMesh = t.bench
    ? new GrowingInstances(root, t.bench, benchStone, "blossom-benches", options.shadows, 4)
    : null;
  const rockMeshes = t.rocks.map(
    (geometry, index) =>
      new GrowingInstances(root, geometry, rockStone, `blossom-rim-rocks-${index}`, options.shadows, 8)
  );
  const steppingMesh = t.steppingStone
    ? new GrowingInstances(root, t.steppingStone, rockStone, "blossom-stepping-stones", false, 32)
    : null;
  const pathMesh = t.stoneLantern
    ? new GrowingInstances(root, t.stoneLantern, lanternStone, "blossom-path-lanterns", false, 12)
    : null;
  const pathGlowMesh = t.stoneLanternGlow
    ? new GrowingInstances(root, t.stoneLanternGlow, washi, "blossom-path-lantern-paper", false, 12)
    : null;
  for (const item of [lanternMesh, glowMesh, benchMesh, ...rockMeshes, steppingMesh, pathMesh, pathGlowMesh])
    if (item) instances.push(item);
  if (glowMesh) glowMesh.mesh.receiveShadow = false;
  if (pathGlowMesh) pathGlowMesh.mesh.receiveShadow = false;

  // Fallen petals: drifts against the kerb and in the band, a thin scatter on
  // the stone away from the centre.
  const petalGeometry = createBlossomPetalGeometry(0.065);
  geometries.add(petalGeometry);
  const settledMaterial = createBlossomPetalMaterial(options.lanterns, "BL_SettledPetals");
  materials.add(settledMaterial);
  const settled = new GrowingInstances(root, petalGeometry, settledMaterial, "blossom-settled-petals", false, 512);
  settled.mesh.receiveShadow = true;
  instances.push(settled);

  const markers: Mesh[] = [];
  const markerGeometry = new CircleGeometry(0.07, 20);
  markerGeometry.rotateX(-Math.PI / 2);
  geometries.add(markerGeometry);
  for (const [name, color] of [
    ["downstage", "#b39466"],
    ["upstage", "#66808d"],
    ["right", "#986b70"],
    ["left", "#6c8976"],
  ] as const) {
    const material = new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3 });
    materials.add(material);
    const marker = new Mesh(markerGeometry, material);
    marker.name = `blossom-stage-${name}-marker`;
    marker.visible = options.showDirectionCues;
    root.add(marker);
    markers.push(marker);
  }

  const lanternFires: Vector3[] = [];
  const pathFires: Vector3[] = [];

  function layEdge(): void {
    const lanterns: Matrix4[] = [];
    const glows: Matrix4[] = [];
    lanternFires.length = 0;
    BLOSSOM_STONE_LANTERNS.forEach((_, index) => {
      const p = getBlossomLanternPlacement(index, radius);
      const m = placement(p.x, BLOSSOM_GARDEN_FLOOR, p.z, p.yaw, p.scale);
      lanterns.push(m);
      glows.push(m);
      lanternFires.push(new Vector3(p.x, p.fireY, p.z));
    });
    lanternMesh?.set(lanterns);
    glowMesh?.set(glows);

    benchMesh?.set(
      BLOSSOM_BENCHES.map(({ azimuth, rimOffset }) => {
        const p = blossomRimPlacement(azimuth, radius, rimOffset);
        // Turned to face the stage: the slab runs along the rim.
        return placement(p.x, BLOSSOM_GARDEN_FLOOR, p.z, p.yaw);
      })
    );
    rockMeshes.forEach((mesh, template) => {
      mesh.set(
        BLOSSOM_RIM_ROCKS.filter((rock) => rock.template === template).map((rock) => {
          const p = blossomRimPlacement(rock.azimuth, radius, rock.rimOffset);
          return placement(p.x, BLOSSOM_GARDEN_FLOOR, p.z, p.yaw + rock.turn, rock.scale);
        })
      );
    });
    const paths = getBlossomPathLanterns(radius);
    pathFires.length = 0;
    const pathMatrices = paths.map((p) => {
      pathFires.push(new Vector3(p.x, p.fireY, p.z));
      return placement(p.x, BLOSSOM_GARDEN_FLOOR, p.z, p.yaw, BLOSSOM_PATH_LANTERN_SCALE);
    });
    pathMesh?.set(pathMatrices);
    pathGlowMesh?.set(pathMatrices);
    steppingMesh?.set(
      getBlossomSteppingStones(radius).map((stoneSpot) =>
        placement(stoneSpot.x, BLOSSOM_GARDEN_FLOOR + 0.02, stoneSpot.z, stoneSpot.yaw, stoneSpot.scale)
      )
    );

    // Petals: a fixed density per square metre of drift and of stone.
    const petals: Matrix4[] = [];
    const colors: Color[] = [];
    const palette = ["#d9a3b2", "#c98a9e", "#e6b7c3", "#bf7f95"].map((c) => new Color(c));
    const density = options.petalDensity;
    const driftCount = Math.round(2 * Math.PI * radius * 46 * density);
    const stoneCount = Math.round(Math.PI * radius * radius * 0.5 * density);
    const lawnInner = radius + BLOSSOM_DRIFT_OUTER;
    const lawnOuter = Math.max(lawnInner, Math.min(radius + BLOSSOM_LAWN_PETALS_TO, BLOSSOM_FLAT_RADIUS - 0.3));
    const lawnCount = Math.round(Math.PI * (lawnOuter ** 2 - lawnInner ** 2) * 4 * density);
    for (let i = 0; i < driftCount + stoneCount + lawnCount; i += 1) {
      const a = hash(i * 1.37) * Math.PI * 2;
      let r: number;
      let y: number;
      let size = 1;
      if (i >= driftCount + stoneCount) {
        // Thinning out across the lawn, in patches where the wind left them.
        const u = hash(i * 6.1);
        r = Math.sqrt(lawnInner ** 2 + (lawnOuter ** 2 - lawnInner ** 2) * u);
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        const patch = Math.sin(x * 0.8 + 1.7) * Math.sin(z * 0.7 - 0.4) + 0.5 * Math.sin(x * 2.1 - z * 1.7);
        const fade = 1 - (r - lawnInner) / Math.max(0.01, lawnOuter - lawnInner);
        if (patch < 0.15 || hash(i * 2.3) > 0.25 + 0.75 * fade) continue;
        y = BLOSSOM_GARDEN_FLOOR + 0.03;
        size = 2.4;
      } else if (i < driftCount) {
        // Drifts gather in clumps along the rim.
        const clump = 0.5 + 0.5 * Math.sin(a * 7 + 1.3) * Math.sin(a * 3.1);
        if (hash(i * 3.1) > 0.35 + 0.6 * clump) continue;
        const u = hash(i * 7.7);
        r = radius + BLOSSOM_DRIFT_INNER + (BLOSSOM_DRIFT_OUTER - BLOSSOM_DRIFT_INNER) * u * u;
        y = r < radius ? deckTop + 0.004 : BLOSSOM_GARDEN_FLOOR + 0.045;
      } else {
        const u = hash(i * 5.3);
        r = radius * (BLOSSOM_STONE_PETALS_FROM + (1 - BLOSSOM_STONE_PETALS_FROM) * Math.sqrt(u));
        y = deckTop + 0.004;
      }
      if (r > radius - 0.04 && r < radius + 0.04) continue;
      const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2 + (hash(i * 9.1) - 0.5) * 0.5);
      petals.push(
        placement(Math.sin(a) * r, y, Math.cos(a) * r, hash(i * 2.9) * Math.PI * 2, (0.8 + 0.5 * hash(i * 4.4)) * size, tilt)
      );
      colors.push(palette[i % palette.length]!);
    }
    settled.set(petals, colors);
  }

  function setRadius(next: number): void {
    if (Math.abs(next - radius) < 1e-6) return;
    radius = next;
    root.userData.radius = radius;
    floor.scale.set(radius, 1, radius);
    kerb.scale.set(radius, 1, radius);
    stone.userData.uRadius.value = radius;
    band.userData.uRadius.value = radius;
    geometries.delete(bandGeometry);
    bandGeometry.dispose();
    bandGeometry = new RingGeometry(radius - 0.02, radius + BLOSSOM_BAND_WIDTH, Math.max(96, Math.round(radius * 24)), 1);
    geometries.add(bandGeometry);
    bandMesh.geometry = bandGeometry;
    const inset = radius - 0.6;
    markers[0]!.position.set(0, deckTop + 0.003, -inset);
    markers[1]!.position.set(0, deckTop + 0.003, inset);
    markers[2]!.position.set(-inset, deckTop + 0.003, 0);
    markers[3]!.position.set(inset, deckTop + 0.003, 0);
    layEdge();
  }
  setRadius(options.radius);

  return {
    object: root,
    radius: () => radius,
    setGroundY(groundY) {
      root.position.y = groundY;
    },
    setRadius,
    setDirectionCues(visible) {
      for (const marker of markers) marker.visible = visible;
    },
    lanternFires: () => lanternFires.map((fire) => fire.clone()),
    pathLanternFires: () => pathFires.map((fire) => fire.clone()),
    dispose() {
      for (const item of instances) item.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.clear();
    },
  };
}

