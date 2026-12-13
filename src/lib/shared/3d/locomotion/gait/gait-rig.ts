/**
 * One loaded body, seen the way the clips see a body: how their rotations go
 * onto its bones, how big it is, where its feet rest, and where each clip puts
 * those feet on it.
 */
import { Matrix4, Object3D, Quaternion, Vector3, type Bone, type SkinnedMesh } from "three";
import { within, type GaitClip, type GaitSide, type GaitSkeleton } from "./gait-clips";
import { samplePlace, sampleTurn, turnAbout, type Pose, type Track } from "./gait-pose";

/** A leg is never drawn straighter than this share of its length. */
const REACH = 0.9992;
/** Samples a step is measured at. */
const STEP_SAMPLES = 96;
const STANDING_SHARE = 0.08;
/** From the ankle back to the heel, and from the ball of the foot on to the toes' tip, at the clips' size (m): the least a foot is taken to reach. */
const HEEL_BACK = 0.05;
const TOES_ON = 0.07;
// No further than this, at the clips' size, whatever a stray weight in the skin says (m): a long boot reaches 0.11 past the ball.
const HEEL_BACK_MOST = 0.12;
const TOES_ON_MOST = 0.15;
/** Half the width of a bare foot across its ball, and the most a shoe's skin is taken to reach out to either side, at the clips' size (m). */
const SOLE_HALF = 0.04;
const SOLE_HALF_MOST = 0.08;
/** How far along the foot from the ball the skin counts toward its width there, at the clips' size (m). */
const BALL_SPAN = 0.03;

export interface Leg {
  side: GaitSide;
  thigh: Object3D;
  shin: Object3D;
  ankle: Object3D;
  toe: Object3D;
  /** The way the knee hinges, in the thigh's own frame: turning about it bends the knee. */
  hinge: Vector3;
  /** How the foot is turned at rest, and where its middle is from the ankle, in the body's frame. */
  turnRest: Quaternion;
  middle: Vector3;
  /** How far its toes' tip is ahead of its middle (m). */
  tip: number;
  /** Under the heel, the ball and the toes' tip, each in the frame of the bone it is on. */
  sole: Array<{ on: Object3D; at: Vector3 }>;
  /** Under the two sides of the ball, as wide as the sole is there, in the foot's frame: a foot that rolls comes down on one. */
  sides: Array<{ on: Object3D; at: Vector3 }>;
  ankleRest: number;
  toeRest: number;
  legLength: number;
}

/** How one clip sits on this body. */
export interface ClipFit {
  /** How far its soles are above the floor (m). */
  floor: number;
  tracks: [Track, Track];
  /** A step clip: the ground one cycle covers (m), how far up it goes (m), and when the feet pass each other. */
  stride: number;
  rise: number;
  passing: Record<GaitSide, number>;
  /** Where its middle of a stand, a foot's middle is ahead of the body and its sole above the floor (m). */
  stance: { z: number; y: number };
}

interface Binding {
  node: Object3D;
  /** Left and right factors that carry a source rotation onto this bone. */
  pre: Quaternion;
  post: Quaternion;
}

interface Seen {
  toe: Vector3;
  ankle: Vector3;
  turn: Quaternion;
  sole: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const wrap01 = (x: number) => x - Math.floor(x);

export class GaitRig {
  /** Where the body is, in metres, and which way it goes: its root without the root's scale, turned by `bearing`. */
  readonly frame = new Matrix4();
  readonly frameTurn = new Quaternion();
  /** Which way it goes from the way it faces (rad, positive to its left). */
  bearing = 0;
  /** How far its feet are apart at rest (m). */
  readonly apart: number;
  readonly legs: [Leg, Leg];
  readonly spine: Object3D[];
  readonly scale: number;

  private readonly bones: Array<Binding | null> = [];
  private readonly hips: Object3D;
  private readonly hipsRest = new Vector3();
  /** The rest pose as the body came. */
  private readonly rest = new Map<Object3D, { q: Quaternion; p: Vector3 }>();
  /** Every node from the hips down to the toes, parents first. */
  private readonly chain: Object3D[] = [];
  private readonly fits = new Map<GaitClip, ClipFit>();

  /** Null if the body has no such skeleton. It has to be standing in its rest pose. */
  static on(root: Object3D, skeleton: GaitSkeleton): GaitRig | null {
    const named = new Map<string, Object3D>();
    root.traverse((node) => {
      const name = node.name.replace(/^mixamorig\d*[:_]?/i, "").replace(/[:.]/g, "");
      if (!named.has(name)) named.set(name, node);
    });
    const need = ["Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"];
    return need.every((n) => named.has(n)) ? new GaitRig(root, skeleton, named) : null;
  }

  private constructor(
    readonly root: Object3D,
    private readonly skeleton: GaitSkeleton,
    named: Map<string, Object3D>,
  ) {
    this.see();
    const toRoot = this.frame.clone().invert();
    const rootTurn = this.frameTurn.clone().invert();
    const turnOf = (node: Object3D) => rootTurn.clone().multiply(node.getWorldQuaternion(new Quaternion()));
    const placeOf = (node: Object3D) => node.getWorldPosition(new Vector3()).applyMatrix4(toRoot);
    const srcTurn = (i: number) => new Quaternion().fromArray(skeleton.restQ, i * 4);
    const srcPlace = (i: number) => new Vector3().fromArray(skeleton.restP, i * 3);
    const at = (name: string) => skeleton.bones.indexOf(name);

    // Where a limb's rest direction differs (an A-pose body), turn it onto the clips' own. A hand goes with its forearm.
    const next: Record<string, string> = { UpLeg: "Leg", Leg: "Foot", Arm: "ForeArm", ForeArm: "Hand" };
    const align = (bone: string): Quaternion => {
      const name = bone.replace(/^(Left|Right)Hand.*$/, "$1ForeArm");
      const limb = /^(Left|Right)(UpLeg|Leg|Arm|ForeArm)$/.exec(name);
      const child = limb && limb[1]! + next[limb[2]!];
      if (!child || !named.has(child) || at(child) < 0) return new Quaternion();
      const ours = placeOf(named.get(child)!).sub(placeOf(named.get(name)!)).normalize();
      const theirs = srcPlace(at(child)).sub(srcPlace(at(name))).normalize();
      return new Quaternion().setFromUnitVectors(ours, theirs);
    };
    const carry = skeleton.bones.map((name, i) => {
      const node = named.get(name);
      return node ? srcTurn(i).invert().multiply(align(name)).multiply(turnOf(node)) : null;
    });
    skeleton.bones.forEach((name, i) => {
      const node = named.get(name) ?? null;
      const post = carry[i];
      const p = skeleton.parents[i]!;
      if (!node || !post || !node.parent) {
        this.bones.push(null);
        return;
      }
      const above = turnOf(node.parent);
      const pre = new Quaternion();
      if (p < 0) pre.copy(above).invert();
      else {
        const parent = named.get(skeleton.bones[p]!)!;
        pre.copy(carry[p]!).multiply(turnOf(parent).invert()).multiply(above).invert();
      }
      this.bones.push({ node, pre, post: post.clone() });
    });

    const length = (a: Vector3, b: Vector3, c: Vector3) => a.distanceTo(b) + b.distanceTo(c);
    const part = (n: string) => placeOf(named.get(n)!);
    const ourLeg = length(part("LeftUpLeg"), part("LeftLeg"), part("LeftFoot"));
    const theirLeg = length(srcPlace(at("LeftUpLeg")), srcPlace(at("LeftLeg")), srcPlace(at("LeftFoot")));
    this.scale = ourLeg / theirLeg;
    for (const node of named.values()) this.rest.set(node, { q: node.quaternion.clone(), p: node.position.clone() });
    this.hips = named.get("Hips")!;
    this.apart = part("LeftFoot").x - part("RightFoot").x;
    this.hipsRest.copy(part("Hips"));
    const reach = this.soleReach(named, toRoot);
    this.legs = (["left", "right"] as const).map((side): Leg => {
      const S = side === "left" ? "Left" : "Right";
      const under = (bone: string, z: number) => {
        const on = named.get(S + bone)!;
        const p = part(S + bone);
        return { on, at: on.worldToLocal(p.set(p.x, 0, p.z + z).applyMatrix4(this.frame)) };
      };
      const middle = part(`${S}ToeBase`).sub(part(`${S}Foot`)).divideScalar(2);
      const beside = (across: number) => {
        const on = named.get(`${S}Foot`)!;
        return { on, at: on.worldToLocal(part(`${S}ToeBase`).addScaledVector(reach[side].across, across).setY(0).applyMatrix4(this.frame)) };
      };
      return {
        side,
        thigh: named.get(`${S}UpLeg`)!,
        shin: named.get(`${S}Leg`)!,
        ankle: named.get(`${S}Foot`)!,
        toe: named.get(`${S}ToeBase`)!,
        hinge: new Vector3(1, 0, 0).applyQuaternion(turnOf(named.get(`${S}UpLeg`)!).invert()),
        turnRest: turnOf(named.get(`${S}Foot`)!),
        middle,
        tip: middle.z + TOES_ON * this.scale,
        sole: [under("Foot", -reach[side].back), under("ToeBase", 0), under("ToeBase", reach[side].ahead)],
        sides: reach[side].sides.map(beside),
        ankleRest: part(`${S}Foot`).y,
        toeRest: part(`${S}ToeBase`).y,
        legLength: length(part(`${S}UpLeg`), part(`${S}Leg`), part(`${S}Foot`)),
      };
    }) as [Leg, Leg];
    this.spine = ["Spine", "Spine1"].map((n) => named.get(n)).filter((n): n is Object3D => !!n);
    for (const leg of this.legs) {
      const path: Object3D[] = [];
      for (let node: Object3D | null = leg.toe; node && node !== this.hips; node = node.parent) path.unshift(node);
      for (const node of [this.hips, ...path]) if (!this.chain.includes(node)) this.chain.push(node);
    }
  }

  /** Put the body back as it came. */
  release(): void {
    for (const [node, { q, p }] of this.rest) {
      node.quaternion.copy(q);
      node.position.copy(p);
    }
  }

  /**
   * How far each foot reaches behind its ankle and past its ball, and out to either side of its ball, at rest (m): its
   * skin's own reach below the ankle, a boot's or a bare foot's, and never less than a bare foot's. A body with no skin
   * has the bare foot's. `across` is the way across the foot, the sides being so far along it.
   */
  private soleReach(named: Map<string, Object3D>, toRoot: Matrix4): Record<GaitSide, { back: number; ahead: number; across: Vector3; sides: [number, number] }> {
    const place = (node: Object3D) => node.getWorldPosition(new Vector3()).applyMatrix4(toRoot);
    const feet = (["left", "right"] as const).map((side) => {
      const S = side === "left" ? "Left" : "Right";
      const foot = named.get(`${S}Foot`)!;
      const toe = named.get(`${S}ToeBase`)!;
      const ankle = place(foot);
      const ball = place(toe);
      const along = ball.clone().sub(ankle).setY(0).normalize();
      const across = new Vector3(along.z, 0, -along.x);
      const sides: [number, number] = [-SOLE_HALF * this.scale, SOLE_HALF * this.scale];
      return { side, foot, toe, ankle, ball, along, across, sides, back: HEEL_BACK * this.scale, ahead: TOES_ON * this.scale };
    });
    this.root.traverse((node) => {
      const mesh = node as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const carriers = feet.flatMap((f) => [mesh.skeleton.bones.indexOf(f.foot as Bone), mesh.skeleton.bones.indexOf(f.toe as Bone)]);
      if (carriers.every((i) => i < 0)) return;
      const index = mesh.geometry.getAttribute("skinIndex");
      const weight = mesh.geometry.getAttribute("skinWeight");
      if (!index || !weight) return;
      // A body set down since it was last drawn has its skin's frame behind it: only this brings that up to date.
      mesh.updateMatrixWorld();
      for (let i = 0; i < index.count; i++) {
        // The bone that carries most of it.
        let most = weight.getX(i);
        let by = index.getX(i);
        for (const [w, b] of [[weight.getY(i), index.getY(i)], [weight.getZ(i), index.getZ(i)], [weight.getW(i), index.getW(i)]] as const) {
          if (w > most) [most, by] = [w, b];
        }
        const k = carriers.indexOf(by);
        if (k < 0) continue;
        const f = feet[k >> 1]!;
        const p = mesh.getVertexPosition(i, skinAt).applyMatrix4(mesh.matrixWorld).applyMatrix4(toRoot);
        if (p.y > f.ankle.y) continue;
        if (k & 1) f.ahead = Math.max(f.ahead, p.z - f.ball.z);
        else f.back = Math.max(f.back, f.ankle.z - p.z);
        const off = skinOff.subVectors(p, f.ball).setY(0);
        if (Math.abs(off.dot(f.along)) > BALL_SPAN * this.scale) continue;
        const out = off.dot(f.across);
        f.sides[0] = Math.min(f.sides[0], out);
        f.sides[1] = Math.max(f.sides[1], out);
      }
    });
    const half = SOLE_HALF_MOST * this.scale;
    const [left, right] = feet.map(({ back, ahead, across, sides }) => ({
      back: Math.min(back, HEEL_BACK_MOST * this.scale),
      ahead: Math.min(ahead, TOES_ON_MOST * this.scale),
      across,
      sides: [Math.max(sides[0], -half), Math.min(sides[1], half)] as [number, number],
    }));
    return { left: left!, right: right! };
  }

  /** Look where the body is now. */
  see(): void {
    this.root.updateWorldMatrix(true, true);
    this.root.matrixWorld.decompose(seenAt, this.frameTurn, seenScale);
    if (this.bearing !== 0) this.frameTurn.multiply(turn.setFromAxisAngle(UP, this.bearing));
    this.frame.compose(seenAt, this.frameTurn, ONE);
  }

  /** Where a clip has the hips on this body, from its root, the clip's soles on the floor. */
  hipsIn(clip: GaitClip, at: number, floor: number, into: Vector3): Vector3 {
    samplePlace(clip, at, into).multiplyScalar(this.scale);
    into.x += this.hipsRest.x;
    into.z += this.hipsRest.z;
    into.y -= floor;
    return into;
  }

  /** Draw a pose, the hips `sink` lower than it says. */
  write(pose: Pose, sink: number): void {
    this.bones.forEach((bone, i) => {
      if (!bone) return;
      const turned = this.skeleton.parents[i]! < 0 ? turnAbout(sampled.copy(pose.q[i]!), this.bearing) : pose.q[i]!;
      bone.node.quaternion.copy(bone.pre).multiply(turned).multiply(bone.post);
    });
    hipsAt.copy(pose.hips);
    hipsAt.y -= sink;
    this.putHips(hipsAt);
  }

  private putHips(place: Vector3): void {
    toParent.copy(this.hips.parent!.matrixWorld).invert().multiply(this.frame);
    this.hips.position.copy(place).applyMatrix4(toParent);
  }

  /** How a clip sits on this body; measured once. `floor` is for a clip that never stands. */
  fit(clip: GaitClip, floor?: number): ClipFit {
    const known = this.fits.get(clip);
    if (known) return known;
    const { bearing } = this;
    this.bearing = 0;
    this.see();
    const kept = this.bones.map((b) => b && b.node.quaternion.clone());
    const hipsKept = this.hips.position.clone();
    const made = this.measure(clip, floor);
    this.bones.forEach((b, i) => b?.node.quaternion.copy(kept[i]!));
    this.hips.position.copy(hipsKept);
    this.bearing = bearing;
    this.see();
    this.fits.set(clip, made);
    return made;
  }

  private look(clip: GaitClip, at: number, toRoot: Matrix4, rootTurn: Quaternion): Seen[] {
    const { bones } = this.skeleton;
    this.bones.forEach((bone, i) => {
      if (!bone || !this.chain.includes(bone.node)) return;
      bone.node.quaternion.copy(bone.pre).multiply(sampleTurn(clip, at, i, bones.length, sampled)).multiply(bone.post);
    });
    this.putHips(this.hipsIn(clip, at, 0, hipsAt));
    for (const node of this.chain) node.updateWorldMatrix(false, false);
    return this.legs.map((leg) => {
      const toe = new Vector3().setFromMatrixPosition(leg.toe.matrixWorld).applyMatrix4(toRoot);
      const ankle = new Vector3().setFromMatrixPosition(leg.ankle.matrixWorld).applyMatrix4(toRoot);
      const turn = new Quaternion();
      leg.ankle.matrixWorld.decompose(seenAt, turn, seenScale);
      turn.premultiply(rootTurn);
      return { toe, ankle, turn, sole: Math.min(toe.y - leg.toeRest, ankle.y - leg.ankleRest) };
    });
  }

  private measure(clip: GaitClip, floorGiven?: number): ClipFit {
    const toRoot = this.frame.clone().invert();
    const rootTurn = this.frameTurn.clone().invert();
    const steps = !!(clip.left && clip.right);
    const N = steps ? STEP_SAMPLES : clip.samples;
    const seen = Array.from({ length: N }, (_, i) => this.look(clip, clip.loop ? i / N : i / (N - 1), toRoot, rootTurn));

    let stride = clip.distance * this.scale;
    let rise = 0;
    const passing = { left: 0.3, right: 0.8 };
    if (steps) {
      // Back-travel per unit of phase over each stance, its ends left out: the foot rolls there. In a climb it goes down too.
      let back = 0;
      let sunk = 0;
      let spans = 0;
      this.legs.forEach((leg, k) => {
        const [s, e] = clip[leg.side]!.ball;
        const a = s + (e - s) * 0.2;
        const b = s + (e - s) * 0.8;
        const toe = (phase: number, axis: "y" | "z") => {
          const x = wrap01(phase) * N;
          const i = Math.floor(x) % N;
          const t = x - Math.floor(x);
          return seen[i]![k]!.toe[axis] * (1 - t) + seen[(i + 1) % N]![k]!.toe[axis] * t;
        };
        back += toe(a, "z") - toe(b, "z");
        sunk += toe(a, "y") - toe(b, "y");
        spans += b - a;
      });
      if (spans > 0 && back > 0.05) stride = back / spans;
      if (spans > 0 && clip.rise) rise = sunk / spans;
      // The feet pass where the two are as they stand, side by side on the way the body faces: one standing, one in the air.
      const apart = this.apart * Math.sin(clip.bearing ?? 0);
      for (const side of ["left", "right"] as const) {
        const from = side === "left" ? 0.1 : 0.6;
        let best = Infinity;
        for (let i = 0; i < N * 0.35; i++) {
          const phase = from + i / N;
          const s = seen[Math.round(phase * N) % N]!;
          const gap = Math.abs(s[0]!.toe.z - s[1]!.toe.z - apart);
          if (gap < best) {
            best = gap;
            passing[side] = wrap01(phase);
          }
        }
      }
    }

    // The lowest the soles get while they stand, a few stray samples aside. In a climb, above the line it goes up.
    const { down } = clip;
    const middle = (s: Seen) => (s.toe.z + s.ankle.z) / 2;
    const standing = down
      ? seen.flatMap((s, i) => this.legs.flatMap((leg, k) => (down[leg.side].some((span) => within(i / (N - 1), span)) ? [s[k]!.sole] : [])))
      : seen.flatMap((s) => s.map((x) => x.sole - (rise / stride || 0) * middle(x)));
    standing.sort((a, b) => a - b);
    const floor = floorGiven ?? standing[Math.floor(standing.length * STANDING_SHARE)] ?? 0;
    const tracks = this.legs.map((_, k) => ({
      samples: N,
      loop: clip.loop,
      ankle: Float32Array.from(seen.flatMap((s) => [s[k]!.ankle.x, s[k]!.ankle.y - floor, s[k]!.ankle.z])),
      turn: Float32Array.from(seen.flatMap((s) => s[k]!.turn.toArray())),
    })) as [Track, Track];
    const stood = steps ? [seen[N / 4]![0]!, seen[(N * 3) / 4]![1]!] : seen.flat();
    const average = (of: (s: Seen) => number) => stood.reduce((sum, s) => sum + of(s), 0) / stood.length;
    const stance = { z: average(middle), y: average((s) => s.sole) - floor };
    return { floor, tracks, stride, rise, passing, stance };
  }
}

/** Bend one leg so its ankle comes to `target` with the given turn, the knee staying in its plane. */
export function reach(leg: Leg, target: Vector3, footTurn: Quaternion): void {
  const { thigh, shin, ankle } = leg;
  footQ.copy(footTurn);
  thigh.getWorldPosition(A);
  shin.getWorldPosition(B);
  ankle.getWorldPosition(C);
  const upper = A.distanceTo(B);
  const lower = B.distanceTo(C);
  const full = (upper + lower) * REACH;
  const least = Math.abs(upper - lower) + 1e-3;
  axis.copy(leg.hinge).applyQuaternion(thigh.getWorldQuaternion(local)).normalize();
  // The knee's bend, then the thigh's swing onto the new line.
  premultiplyWorld(shin, turn.setFromAxisAngle(axis, kneeTurn(axis, clamp(A.distanceTo(target), least, full))));
  shin.updateWorldMatrix(false, true);
  ankle.getWorldPosition(C);
  ac.subVectors(C, A).normalize();
  aim.subVectors(target, A).normalize();
  premultiplyWorld(thigh, turn.setFromUnitVectors(ac, aim));
  thigh.updateWorldMatrix(false, true);
  ankle.parent!.getWorldQuaternion(parentQ).invert();
  ankle.quaternion.copy(parentQ).multiply(footQ);
  ankle.updateWorldMatrix(false, true);
}

/**
 * How far to turn the knee about its hinge for the ankle to be `far` from the hip, bending it forward: worked out from
 * where the shin is now, so a knee the pose bends partly off its hinge still comes to that distance.
 */
function kneeTurn(hinge: Vector3, far: number): number {
  thighArm.subVectors(A, B);
  shinArm.subVectors(C, B);
  // The shin turns about the hinge in the plane across it: its part along the hinge stays.
  const along = shinArm.dot(hinge);
  shinAcross.copy(shinArm).addScaledVector(hinge, -along);
  quarter.crossVectors(hinge, shinAcross);
  // |hip - ankle|² = |thigh|² + |shin|² - 2 thigh·shin, where thigh·shin goes as a cos + b sin of the turn.
  const a = thighArm.dot(shinAcross);
  const b = thighArm.dot(quarter);
  const c = (thighArm.lengthSq() + shinArm.lengthSq() - far * far) / 2 - thighArm.dot(hinge) * along;
  const r = Math.hypot(a, b);
  if (r < 1e-9) return 0;
  const middle = Math.atan2(b, a);
  const half = Math.acos(clamp(c / r, -1, 1));
  down.copy(thighArm).addScaledVector(hinge, -thighArm.dot(hinge)).negate();
  const bend = (t: number) => {
    shinTo.copy(shinAcross).multiplyScalar(Math.cos(t)).addScaledVector(quarter, Math.sin(t));
    return Math.atan2(hinge.dot(bent.crossVectors(down, shinTo)), down.dot(shinTo));
  };
  const [first, second] = [middle + half, middle - half].map((t) => Math.atan2(Math.sin(t), Math.cos(t)));
  const forward = (t: number) => bend(t) >= -1e-6;
  if (forward(first!) !== forward(second!)) return forward(first!) ? first! : second!;
  return Math.abs(first!) <= Math.abs(second!) ? first! : second!;
}

/** Turn a bone by a rotation given in the world. */
export function premultiplyWorld(bone: Object3D, world: Quaternion): void {
  bone.parent!.getWorldQuaternion(parentQ);
  bone.quaternion.premultiply(local.copy(parentQ).invert().multiply(world).multiply(parentQ));
}

const ONE = new Vector3(1, 1, 1);
const skinAt = new Vector3();
const skinOff = new Vector3();
const UP = new Vector3(0, 1, 0);
const seenAt = new Vector3();
const seenScale = new Vector3();
const hipsAt = new Vector3();
const toParent = new Matrix4();
const sampled = new Quaternion();
const axis = new Vector3();
const A = new Vector3();
const B = new Vector3();
const C = new Vector3();
const ac = new Vector3();
const aim = new Vector3();
const turn = new Quaternion();
const local = new Quaternion();
const footQ = new Quaternion();
const thighArm = new Vector3();
const shinArm = new Vector3();
const shinAcross = new Vector3();
const quarter = new Vector3();
const down = new Vector3();
const shinTo = new Vector3();
const bent = new Vector3();
const parentQ = new Quaternion();
