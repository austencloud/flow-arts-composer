import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector2,
  Vector3,
} from "three";
import { addPrideDeckGrain } from "./pride-materials";
import {
  getPrideBoardwalkDirection,
  getPrideBoardwalkSpan,
  PRIDE_BOARDWALK_AZIMUTH,
  PRIDE_DECK_TOP,
} from "./pride-lakeside-layout";

/**
 * The round deck and the boardwalk to the bank are laid at runtime, plank by
 * plank, for whatever radius the cast needs. Planks keep their width, so a
 * larger deck has more rows of boards rather than wider ones; their grain is in
 * world metres, so nothing stretches.
 */

const PLANK_PITCH = 0.16;
const PLANK_WIDTH = 0.145;
const PLANK_THICKNESS = 0.04;
const PLANK_INSET = 0.06;
const PILE_SPACING = 1.5;
const WALK_WIDTH = 1.8;
const WALK_TOP = 0.25;

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function plankGeometry(): BoxGeometry {
  return new BoxGeometry(1, PLANK_THICKNESS, PLANK_WIDTH);
}

interface Placement {
  position: Vector3;
  scale: Vector3;
  yaw: number;
  tone: number;
}

/** Grows an instanced mesh's capacity when a larger stage needs more boards. */
class GrowingInstances {
  mesh: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly helper = new Object3D();
  private readonly colour = new Color();

  constructor(
    private readonly parent: Group,
    private readonly geometry: BufferGeometry,
    private readonly material: MeshStandardMaterial,
    private readonly name: string,
    private readonly tint: Color
  ) {
    this.mesh = this.make(64);
  }

  private make(capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.name = this.name;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.parent.add(mesh);
    return mesh;
  }

  set(placements: Placement[]): void {
    if (placements.length > this.mesh.instanceMatrix.count) {
      const receive = this.mesh.receiveShadow;
      this.parent.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = this.make(Math.ceil(placements.length * 1.25));
      this.mesh.receiveShadow = receive;
    }
    placements.forEach((placement, index) => {
      this.helper.position.copy(placement.position);
      this.helper.rotation.set(0, placement.yaw, 0);
      this.helper.scale.copy(placement.scale);
      this.helper.updateMatrix();
      this.matrix.copy(this.helper.matrix);
      this.mesh.setMatrixAt(index, this.matrix);
      this.mesh.setColorAt(
        index,
        this.colour.copy(this.tint).multiplyScalar(placement.tone)
      );
    });
    this.mesh.count = placements.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export interface PrideDeck {
  group: Group;
  planks: InstancedMesh;
  setRadius(radius: number): void;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

export function createPrideDeck(): PrideDeck {
  const group = new Group();
  group.name = "rainbow-deck";
  const wood = new MeshStandardMaterial({
    name: "PR_RuntimeDeck",
    color: "#ffffff",
    roughness: 0.8,
    metalness: 0,
    // A faint warm floor so a grown deck stays a mid-tone past the lamps' reach.
    emissive: "#2a1d14",
    emissiveIntensity: 0.9,
  });
  addPrideDeckGrain(wood);
  const timber = new MeshStandardMaterial({
    name: "PR_RuntimeRim",
    color: "#6e5644",
    roughness: 0.85,
    // The fascia faces out over the water, away from every lamp; without a
    // little warmth it reads as a black band round a grown deck.
    emissive: "#2b1d13",
    emissiveIntensity: 0.6,
  });
  // Pilings under the cap board: wet timber catching the cool light off the
  // water, so the deck's side reads as posts over the lake, not a black band.
  const pileWood = new MeshStandardMaterial({
    name: "PR_RuntimePile",
    color: "#5a4636",
    roughness: 0.7,
    emissive: "#262c40",
    emissiveIntensity: 1,
  });
  const under = new MeshStandardMaterial({
    name: "PR_RuntimeUnderside",
    color: "#0e0a08",
    roughness: 1,
  });
  const plankGeo = plankGeometry();
  const planks = new GrowingInstances(
    group,
    plankGeo,
    wood,
    "rainbow-deck-planks",
    new Color("#9a7a5c")
  );
  const pileGeo = new CylinderGeometry(0.09, 0.11, 1, 8);
  const piles = new GrowingInstances(
    group,
    pileGeo,
    pileWood,
    "rainbow-deck-piles",
    new Color("#ffffff")
  );
  // Seen through the gaps between boards: the dark shade under the deck.
  const underside = new Mesh(new CircleGeometry(1, 64), under);
  underside.name = "rainbow-deck-underside";
  underside.rotation.x = -Math.PI / 2;
  underside.position.y = PRIDE_DECK_TOP - 0.065;
  group.add(underside);
  let rim: Mesh | null = null;
  let radius = 0;

  function setRadius(next: number) {
    if (Math.abs(next - radius) < 1e-9) return;
    radius = next;
    group.userData.radius = radius;
    underside.scale.set(radius, radius, 1);

    const inner = radius - PLANK_INSET;
    const boards: Placement[] = [];
    const rows = Math.floor((2 * inner) / PLANK_PITCH);
    const first = -((rows - 1) * PLANK_PITCH) / 2;
    for (let row = 0; row < rows; row += 1) {
      const z = first + row * PLANK_PITCH;
      const half = Math.sqrt(Math.max(inner * inner - z * z, 0));
      if (half < 0.05) continue;
      // Butt joints staggered row to row, the way boards are laid.
      let x = -half;
      let piece = 0;
      const offset = hash(row) * 1.6;
      while (x < half - 0.02) {
        const length =
          piece === 0 ? 1.2 + offset : 2.6 + hash(row * 7.3 + piece) * 1.4;
        const end = Math.min(half, x + length);
        boards.push({
          position: new Vector3(
            (x + end) / 2,
            PRIDE_DECK_TOP - PLANK_THICKNESS / 2,
            z
          ),
          scale: new Vector3(Math.max(end - x - 0.008, 0.01), 1, 1),
          yaw: 0,
          tone: 0.72 + 0.28 * hash(row * 13.1 + piece * 3.7),
        });
        x = end;
        piece += 1;
      }
    }
    planks.set(boards);

    const count = Math.max(12, Math.round((2 * Math.PI * radius) / PILE_SPACING));
    const pileTop = PRIDE_DECK_TOP - 0.065;
    const pileHeight = pileTop + 0.5;
    const pilePlacements: Placement[] = [];
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      pilePlacements.push({
        position: new Vector3(
          Math.sin(angle) * (radius - 0.02),
          pileTop - pileHeight / 2,
          Math.cos(angle) * (radius - 0.02)
        ),
        scale: new Vector3(1, pileHeight, 1),
        yaw: 0,
        tone: 0.8 + 0.2 * hash(index),
      });
    }
    piles.set(pilePlacements);

    // The rim: a cap board over the plank ends, with the pilings showing
    // below it. Rebuilt for each radius so the cap keeps its width.
    const profile = [
      new Vector2(radius + 0.03, PRIDE_DECK_TOP - 0.14),
      new Vector2(radius + 0.06, PRIDE_DECK_TOP - 0.12),
      new Vector2(radius + 0.06, PRIDE_DECK_TOP - 0.012),
      new Vector2(radius + 0.04, PRIDE_DECK_TOP + 0.008),
      new Vector2(radius - 0.12, PRIDE_DECK_TOP + 0.008),
      new Vector2(radius - 0.14, PRIDE_DECK_TOP - 0.01),
    ];
    const segments = Math.max(96, Math.round(radius * 28));
    const geometry = new LatheGeometry(profile, segments);
    if (rim) {
      rim.geometry.dispose();
      rim.geometry = geometry;
    } else {
      rim = new Mesh(geometry, timber);
      rim.name = "rainbow-deck-rim";
      rim.receiveShadow = true;
      group.add(rim);
    }
  }

  return {
    group,
    get planks() {
      return planks.mesh;
    },
    setRadius,
    setShadows(enabled) {
      planks.mesh.receiveShadow = enabled;
      if (rim) rim.receiveShadow = enabled;
    },
    dispose() {
      planks.mesh.dispose();
      piles.mesh.dispose();
      plankGeo.dispose();
      pileGeo.dispose();
      underside.geometry.dispose();
      rim?.geometry.dispose();
      wood.dispose();
      timber.dispose();
      pileWood.dispose();
      under.dispose();
      group.clear();
    },
  };
}

export interface PrideBoardwalk {
  group: Group;
  setRadius(radius: number): void;
  dispose(): void;
}

/**
 * The boardwalk from the landing's far edge to the fixed bank. A larger deck
 * pushes the landing out, so the boardwalk gets shorter; it always meets both.
 */
export function createPrideBoardwalk(): PrideBoardwalk {
  const group = new Group();
  group.name = "rainbow-boardwalk";
  const wood = new MeshStandardMaterial({
    name: "PR_RuntimeWalk",
    color: "#ffffff",
    roughness: 0.82,
  });
  const timber = new MeshStandardMaterial({
    name: "PR_RuntimeWalkTimber",
    color: "#4a3a2e",
    roughness: 0.85,
  });
  const plankGeo = plankGeometry();
  const beamGeo = new BoxGeometry(1, 1, 1);
  const pileGeo = new CylinderGeometry(0.07, 0.08, 1, 7);
  const boards = new GrowingInstances(
    group,
    plankGeo,
    wood,
    "rainbow-boardwalk-planks",
    new Color("#8f7257")
  );
  const beams = new GrowingInstances(
    group,
    beamGeo,
    timber,
    "rainbow-boardwalk-beams",
    new Color("#ffffff")
  );
  const piles = new GrowingInstances(
    group,
    pileGeo,
    timber,
    "rainbow-boardwalk-piles",
    new Color("#ffffff")
  );
  const along = getPrideBoardwalkDirection();
  const across = new Vector3(along.z, 0, -along.x);
  const yaw = (PRIDE_BOARDWALK_AZIMUTH * Math.PI) / 180;
  let radius = 0;

  function setRadius(next: number) {
    if (Math.abs(next - radius) < 1e-9) return;
    radius = next;
    const span = getPrideBoardwalkSpan(radius);
    group.userData.span = span;
    const length = span.end - span.start;
    const planks: Placement[] = [];
    const count = Math.max(0, Math.floor(length / PLANK_PITCH));
    for (let index = 0; index < count; index += 1) {
      const distance = span.start + PLANK_PITCH * (index + 0.5);
      planks.push({
        position: along
          .clone()
          .multiplyScalar(distance)
          .add(across.clone().multiplyScalar((hash(index) - 0.5) * 0.03))
          .setY(WALK_TOP - PLANK_THICKNESS / 2),
        scale: new Vector3(WALK_WIDTH + (hash(index * 3.1) - 0.5) * 0.04, 1, 1),
        yaw,
        tone: 0.7 + 0.3 * hash(index * 5.7 + 2),
      });
    }
    boards.set(planks);
    const middle = along.clone().multiplyScalar((span.start + span.end) / 2);
    const beamPlacements: Placement[] = [];
    const pilePlacements: Placement[] = [];
    if (length > 0.05) {
      for (const side of [-1, 1]) {
        beamPlacements.push({
          position: middle
            .clone()
            .add(across.clone().multiplyScalar(side * (WALK_WIDTH / 2 - 0.12)))
            .setY(WALK_TOP - PLANK_THICKNESS - 0.07),
          scale: new Vector3(0.1, 0.14, length),
          yaw,
          tone: 0.85,
        });
        const piers = Math.max(1, Math.round(length / 2.2));
        for (let index = 0; index <= piers; index += 1) {
          const distance = span.start + (length * index) / piers;
          pilePlacements.push({
            position: along
              .clone()
              .multiplyScalar(distance)
              .add(
                across.clone().multiplyScalar(side * (WALK_WIDTH / 2 - 0.12))
              )
              .setY(WALK_TOP - 0.6),
            scale: new Vector3(1, 1.1, 1),
            yaw: 0,
            tone: 0.8 + 0.2 * hash(index + side),
          });
        }
      }
    }
    beams.set(beamPlacements);
    piles.set(pilePlacements);
  }

  return {
    group,
    setRadius,
    dispose() {
      boards.mesh.dispose();
      beams.mesh.dispose();
      piles.mesh.dispose();
      plankGeo.dispose();
      beamGeo.dispose();
      pileGeo.dispose();
      wood.dispose();
      timber.dispose();
      group.clear();
    },
  };
}
