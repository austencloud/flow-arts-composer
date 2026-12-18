import { readFileSync } from "node:fs";
import { BufferGeometry, Float32BufferAttribute, Group, MeshBasicMaterial, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, type Bone, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { GaitAnimator } from "./gait-animator";
import { decodeGaitClips, inSpan, type GaitClipSet } from "./gait-clips";
import { GaitRig } from "./gait-rig";
import { gaitTestBody } from "./gait-test-body";

const DT = 1 / 60;
const WALK = 1.4;
const RUN = 3.08;
let clips: GaitClipSet;

beforeAll(() => {
  clips = decodeGaitClips(JSON.parse(readFileSync("static/animations/gait/gait-clips.json", "utf8")));
});

interface Seen {
  hips: Vector3;
  toes: Record<"left" | "right", Vector3>;
  ankle: Record<"left" | "right", number>;
  /** How far round the hips, the chest and the head face from straight ahead (degrees). */
  faces: number[];
}

/** Boots as a skin of four points: each foot's toe cap 10.6 cm past its ball and heel 7.6 cm behind its ankle, on the floor. */
function boots(root: Object3D, bone: (name: string) => Bone): SkinnedMesh {
  root.updateMatrixWorld(true);
  const bones = ["LeftToeBase", "LeftFoot", "RightToeBase", "RightFoot"].map(bone);
  const at = (b: Bone, ahead: number) => b.getWorldPosition(new Vector3()).setY(0).add(new Vector3(0, 0, ahead));
  const points = [at(bones[0]!, 0.106), at(bones[1]!, -0.076), at(bones[2]!, 0.106), at(bones[3]!, -0.076)];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points.flatMap((p) => p.toArray()), 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute([0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0], 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  root.add(mesh);
  mesh.bind(new Skeleton(bones));
  return mesh;
}

/** A point on the floor at rest under a bone, `ahead` of it, carried by that bone. */
function floorPoint(root: Object3D, name: string, ahead: number): Object3D {
  root.updateMatrixWorld(true);
  const bone = root.getObjectByName(`mixamorig:${name}`)!;
  const at = bone.getWorldPosition(new Vector3());
  const point = new Group();
  bone.add(point);
  point.position.copy(bone.worldToLocal(at.set(at.x, 0, at.z + ahead)));
  return point;
}

/** Walks a body forward and records it as drawn; `shape` changes the body before the walk takes it over. */
function walker(size = 1, shape?: (bone: (name: string) => Bone, root: Object3D) => void) {
  const { root, bone } = gaitTestBody(clips, size);
  shape?.(bone, root);
  const animator = new GaitAnimator(clips);
  expect(animator.attach(root)).toBe(true);
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  const angle = (side: "Left" | "Right") =>
    at(`${side}Leg`)
      .sub(at(`${side}Foot`))
      .angleTo(at(`${side}ToeBase`).sub(at(`${side}Foot`)));
  const rest = { left: angle("Left"), right: angle("Right") };
  root.updateMatrixWorld(true);
  const facing = ["Hips", "Spine2", "Head"].map((name) => ({ bone: bone(name), back: bone(name).getWorldQuaternion(new Quaternion()).invert() }));
  const seen: Seen[] = [];
  const step = (speed: number, { dt = DT, stopping = false, turnRate = 0, crouched = false } = {}) => {
    root.position.z += speed * dt;
    root.updateMatrixWorld(true);
    animator.update(dt, { speed, stopping, turnRate, crouched });
    root.updateMatrixWorld(true);
    seen.push({
      hips: at("Hips"),
      toes: { left: at("LeftToeBase"), right: at("RightToeBase") },
      // Degrees of shin over foot, past the standing angle.
      ankle: { left: ((rest.left - angle("Left")) * 180) / Math.PI, right: ((rest.right - angle("Right")) * 180) / Math.PI },
      faces: facing.map(({ bone: b, back }) => {
        const ahead = new Vector3(0, 0, 1).applyQuaternion(b.getWorldQuaternion(new Quaternion()).multiply(back));
        return Math.abs((Math.atan2(ahead.x, ahead.z) * 180) / Math.PI);
      }),
    });
  };
  const go = (seconds: number, speed: number, dt = DT, crouched = false): Seen[] => {
    const from = seen.length;
    for (let i = 0; i < Math.round(seconds / dt); i++) step(speed, { dt, crouched });
    return seen.slice(from);
  };
  /** Lets go of the keys the way the body does: even slowing over the distance asked for. */
  const stop = (speed: number, crouched = false) => {
    const distance = animator.planStop(speed);
    const from = seen.length;
    const brake = (speed * speed) / (2 * distance);
    for (let v = speed; v > 0; ) {
      const next = Math.max(0, v - brake * DT);
      step((v + next) / 2, { stopping: true, crouched });
      v = next;
    }
    for (let i = 0; i < 60; i++) step(0, { crouched });
    return { distance, frames: seen.slice(from) };
  };
  return { animator, root, go, stop, step, seen };
}

const most = (frames: Seen[], f: (a: Seen, b: Seen) => number) =>
  frames.slice(1).reduce((max, b, i) => Math.max(max, f(frames[i]!, b)), 0);

describe("gait animator", () => {
  it("never slides a foot that is on the floor", () => {
    for (const speed of [1, WALK, 2.2, RUN]) {
      const w = walker();
      w.go(1.5, speed);
      const frames = w.go(2, speed);
      for (const side of ["left", "right"] as const) {
        const low = Math.min(...frames.map((f) => f.toes[side].y));
        const slides = frames.slice(1).flatMap((b, i) => {
          const a = frames[i]!;
          if (a.toes[side].y > low + 0.01 || b.toes[side].y > low + 0.01) return [];
          return [Math.hypot(b.toes[side].x - a.toes[side].x, b.toes[side].z - a.toes[side].z) / DT];
        });
        expect(slides.length).toBeGreaterThan(8);
        slides.sort((a, b) => a - b);
        expect(slides[Math.floor(slides.length / 2)]!).toBeLessThan(0.05);
      }
    }
  });

  it("keeps the toes' tips out of the floor as a foot lifts off it", () => {
    for (const speed of [WALK, RUN]) {
      const w = walker();
      // The point under the end of each foot's toes at rest.
      const tips = (["Left", "Right"] as const).map((side) => floorPoint(w.root, `${side}ToeBase`, 0.07));
      w.go(1.5, speed);
      let lowest = Infinity;
      for (let i = 0; i < 120; i++) {
        w.step(speed);
        for (const tip of tips) lowest = Math.min(lowest, tip.getWorldPosition(new Vector3()).y);
      }
      expect(lowest).toBeGreaterThan(-0.004);
    }
  });

  it("keeps a foot on the floor all through a walk, on long feet too", () => {
    for (const long of [1, 1.16]) {
      const w = walker(1, (bone) => {
        for (const side of ["Left", "Right"]) bone(`${side}ToeBase`).position.multiplyScalar(long);
      });
      // Heel, ball and toes' tip of each foot, on the floor at rest.
      const feet = (["Left", "Right"] as const).map((side) => [floorPoint(w.root, `${side}Foot`, -0.05), floorPoint(w.root, `${side}ToeBase`, 0), floorPoint(w.root, `${side}ToeBase`, 0.07)]);
      w.go(1.5, WALK);
      let highest = 0;
      for (let i = 0; i < 120; i++) {
        w.step(WALK);
        const lows = feet.map((points) => Math.min(...points.map((p) => p.getWorldPosition(new Vector3()).y)));
        highest = Math.max(highest, Math.min(...lows));
      }
      expect(highest, `feet ${long} as long`).toBeLessThan(0.004);
    }
  });

  it("keeps a boot's toe and heel out of the floor, however far they reach past the bones", () => {
    let shod: SkinnedMesh | null = null;
    const w = walker(1, (bone, root) => (shod = boots(root, bone)));
    const mesh = shod!;
    for (const speed of [WALK, RUN]) {
      w.go(1.5, speed);
      let lowest = Infinity;
      for (let i = 0; i < 120; i++) {
        w.step(speed);
        for (let k = 0; k < 4; k++) lowest = Math.min(lowest, mesh.getVertexPosition(k, new Vector3()).applyMatrix4(mesh.matrixWorld).y);
      }
      expect(lowest, `at ${speed}`).toBeGreaterThan(-0.004);
    }
  });

  it("reads how far a boot reaches from its skin, wherever the body was set down", () => {
    const { root, bone } = gaitTestBody(clips);
    const mesh = boots(root, bone);
    // Set down where it stands after it was loaded, and not drawn since, as a scene does.
    root.position.set(15, 0.24, 16);
    root.updateWorldMatrix(true, true);
    const rig = GaitRig.on(root, clips.skeleton)!;
    rig.legs.forEach((leg, k) => {
      const [heel, , tip] = leg.sole.map(({ on, at }) => on.localToWorld(at.clone()));
      // Where each point was made, with the body at the origin.
      const made = (i: number) => mesh.geometry.getAttribute("position").getZ(i);
      expect(tip!.z - root.position.z, `${leg.side} toes`).toBeCloseTo(made(2 * k), 2);
      expect(heel!.z - root.position.z, `${leg.side} heel`).toBeCloseTo(made(2 * k + 1), 2);
    });
  });

  it("bends the ankle no further than a running person does", () => {
    const w = walker();
    w.go(1, RUN);
    const frames = w.go(2, RUN);
    // Recorded people run at 24 to 40 degrees; the walk this replaces reached 108.
    for (const side of ["left", "right"] as const) {
      const bend = Math.max(...frames.map((f) => f.ankle[side]));
      expect(bend).toBeGreaterThan(15);
      expect(bend).toBeLessThan(42);
    }
  });

  it("moves the hips smoothly through starts, changes of speed and stops", () => {
    const w = walker();
    w.go(0.5, 0);
    for (let i = 0; i < 90; i++) w.step(RUN * (1 - Math.exp(-(i * DT) / 0.15)));
    w.go(1, RUN);
    for (let i = 0; i < 90; i++) w.step(WALK + (RUN - WALK) * Math.exp(-(i * DT) / 0.45));
    w.go(0.7, WALK);
    w.stop(WALK);
    expect(most(w.seen, (a, b) => Math.abs(b.hips.y - a.hips.y))).toBeLessThan(0.02);
    expect(most(w.seen, (a, b) => Math.abs(b.hips.x - a.hips.x))).toBeLessThan(0.02);
  });

  it("comes to rest standing, feet together and still, wherever in the stride the keys come up", () => {
    for (const speed of [WALK, RUN]) {
      for (let k = 0; k < 8; k++) {
        const w = walker();
        w.go(1.2 + k * 0.09, speed);
        const { distance, frames } = w.stop(speed);
        expect(distance).toBeGreaterThan(0.15);
        expect(distance).toBeLessThan(speed * 0.3);
        const { left, right } = frames.at(-1)!.toes;
        expect(Math.abs(left.z - right.z)).toBeLessThan(0.15);
        expect(Math.max(left.y, right.y)).toBeLessThan(0.06);
        const still = (a: Seen, b: Seen) => a.toes.left.distanceTo(b.toes.left) + a.toes.right.distanceTo(b.toes.right);
        expect(most(frames.slice(-15), still)).toBeLessThan(0.002);
      }
    }
  });

  it("crouches facing the way it goes, and lowers itself rather than dropping", () => {
    for (const speed of [1.09, 2.5]) {
      for (let k = 0; k < 8; k++) {
        const w = walker();
        w.go(0.5, 0);
        w.go(1, 0, DT, true);
        w.go(1.5 + k * 0.09, speed, DT, true);
        const { frames } = w.stop(speed, true);
        expect(most(w.seen, (a, b) => a.hips.y - b.hips.y)).toBeLessThan(0.024);
        for (const frame of frames.slice(-15)) expect(Math.max(...frame.faces)).toBeLessThan(35);
        const { left, right } = frames.at(-1)!.toes;
        expect(Math.abs(left.z - right.z)).toBeLessThan(0.15);
        const still = (a: Seen, b: Seen) => a.toes.left.distanceTo(b.toes.left) + a.toes.right.distanceTo(b.toes.right);
        expect(most(frames.slice(-15), still)).toBeLessThan(0.002);
      }
    }
  });

  it("keeps the same bounce at any frame rate", () => {
    const at = (dt: number) => {
      const w = walker();
      w.go(2, RUN, dt);
      const hips = w.go(2, RUN, dt).map((f) => f.hips.y);
      return Math.max(...hips) - Math.min(...hips);
    };
    const reference = at(DT);
    for (const dt of [1 / 30, 1 / 144]) expect(Math.abs(at(dt) - reference)).toBeLessThan(0.015);
  });

  it("walks a body of another size on the floor, with steps to its own scale", () => {
    const small = walker(0.7);
    small.go(1.5, WALK);
    const frames = small.go(1.5, WALK);
    for (const side of ["left", "right"] as const) {
      const low = Math.min(...frames.map((f) => f.toes[side].y));
      expect(Math.abs(low)).toBeLessThan(0.03);
    }
    expect(small.animator.measured.strides.walk / walker().animator.measured.strides.walk).toBeCloseTo(0.7, 1);
  });

  it("gives a body back its rest pose when it takes it over again", () => {
    const w = walker();
    const standing = w.animator.measured.strides.walk;
    w.go(1, RUN);
    expect(w.animator.attach(w.root)).toBe(true);
    expect(w.animator.measured.strides.walk).toBeCloseTo(standing, 3);
  });

  it("bends a wrist no further on a body that rests with its elbows bent", () => {
    /** Walks a body whose forearms, hands and all, point this far forward at rest; how far each wrist and first knuckle bend, frame by frame (degrees). */
    const hands = (bend: number) => {
      const { root, bone } = gaitTestBody(clips);
      for (const [side, way] of [["Left", -1], ["Right", 1]] as const) {
        const fore = bone(`${side}ForeArm`);
        const above = fore.parent!.getWorldQuaternion(new Quaternion());
        const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), way * bend);
        fore.quaternion.premultiply(above.clone().invert().multiply(turned).multiply(above));
      }
      const animator = new GaitAnimator(clips);
      expect(animator.attach(root)).toBe(true);
      const at = (name: string) => bone(name).getWorldPosition(new Vector3());
      const seen: number[] = [];
      for (let i = 0; i < 90; i++) {
        root.position.z += WALK * DT;
        root.updateMatrixWorld(true);
        animator.update(DT, { speed: WALK });
        root.updateMatrixWorld(true);
        for (const side of ["Left", "Right"])
          for (const [a, b, c] of [["ForeArm", "Hand", "HandMiddle1"], ["Hand", "HandMiddle1", "HandMiddle2"]] as const) {
            const into = at(side + b).sub(at(side + a));
            seen.push((into.angleTo(at(side + c).sub(at(side + b))) * 180) / Math.PI);
          }
      }
      return seen;
    };
    const straight = hands(0);
    hands(0.55).forEach((bend, i) => expect(Math.abs(bend - straight[i]!)).toBeLessThan(1));
  });

  it("shapes a hand as the clips do on a body whose fingers and wrists rest bent", () => {
    const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
    /** A body standing, then walking; how far each wrist, knuckle and fingertip joint bends, frame by frame (degrees). `bend` curls every finger joint and the wrists at rest. */
    const hands = (bend: number) => {
      const { root, bone } = gaitTestBody(clips);
      root.updateMatrixWorld(true);
      const tips: Record<string, Object3D> = {};
      for (const side of ["Left", "Right"])
        for (const f of FINGERS) {
          // A fingertip 2 cm on past the last joint, the way the joint before it points.
          const [two, three] = [bone(`${side}Hand${f}2`), bone(`${side}Hand${f}3`)];
          const way = three.getWorldPosition(new Vector3()).sub(two.getWorldPosition(new Vector3())).normalize();
          const tip = new Group();
          three.add(tip);
          tip.position.copy(three.worldToLocal(three.getWorldPosition(new Vector3()).addScaledVector(way, 0.02)));
          tips[side + f] = tip;
        }
      for (const side of ["Left", "Right"]) {
        const at = (name: string) => bone(side + name).getWorldPosition(new Vector3());
        const across = at("HandIndex1").sub(at("HandPinky1")).normalize();
        const along = at("HandMiddle1").sub(at("Hand")).normalize();
        const curl = (name: string, angle: number, axis: Vector3) => {
          const b = bone(side + name);
          const above = b.parent!.getWorldQuaternion(new Quaternion());
          b.quaternion.premultiply(above.clone().invert().multiply(new Quaternion().setFromAxisAngle(axis, angle)).multiply(above));
          root.updateMatrixWorld(true);
        };
        // The wrist bends straight toward the palm; the fingers curl about the knuckles' line.
        curl("Hand", bend / 2, across.clone().addScaledVector(along, -across.dot(along)).normalize());
        for (const f of FINGERS) for (const k of [1, 2, 3]) curl(`Hand${f}${k}`, bend, across);
      }
      const animator = new GaitAnimator(clips);
      expect(animator.attach(root)).toBe(true);
      const seen: number[] = [];
      for (let i = 0; i < 120; i++) {
        const speed = i < 60 ? 0 : WALK;
        root.position.z += speed * DT;
        root.updateMatrixWorld(true);
        animator.update(DT, { speed });
        root.updateMatrixWorld(true);
        for (const side of ["Left", "Right"]) {
          const at = (name: string) => bone(side + name).getWorldPosition(new Vector3());
          const joint = (a: Vector3, b: Vector3, c: Vector3) => (b.clone().sub(a).angleTo(c.clone().sub(b)) * 180) / Math.PI;
          seen.push(joint(at("ForeArm"), at("Hand"), at("HandMiddle1")));
          for (const f of FINGERS) {
            const [one, two, three] = [1, 2, 3].map((k) => at(`Hand${f}${k}`)) as [Vector3, Vector3, Vector3];
            const tip = tips[side + f]!.getWorldPosition(new Vector3());
            seen.push(joint(at("Hand"), one, two), joint(one, two, three), joint(two, three, tip));
          }
        }
      }
      return seen;
    };
    const straight = hands(0);
    const curled = hands(0.5);
    expect(Math.max(...curled.map((b, i) => Math.abs(b - straight[i]!)))).toBeLessThan(1);
  });

  it("hangs the arms of a body with full thighs out just far enough that, standing, its hands clear them", () => {
    /** A body standing a second, its skin each hand and a tube `round` from its middle round each upper thigh; how far each hand's skin is out past its thigh's at the hand's height (m), and where its hands are. */
    const standing = (round: number | null) => {
      const w = walker(1, (bone, root) => {
        if (round !== null) handsAndThighs(root, bone, round);
      });
      w.go(1, 0);
      const hands = (["Left", "Right"] as const).map((side) => w.root.getObjectByName(`mixamorig:${side}Hand`)!.getWorldPosition(new Vector3()));
      const skin = w.root.children.find((c): c is SkinnedMesh => (c as SkinnedMesh).isSkinnedMesh);
      if (!skin) return { room: [], hands };
      const points = Array.from({ length: skin.geometry.getAttribute("position").count }, (_, i) => skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld));
      const carriedBy = (i: number) => skin.skeleton.bones[skin.geometry.getAttribute("skinIndex").getX(i)]!.name;
      const room = (["Left", "Right"] as const).map((side) => {
        const out = side === "Left" ? 1 : -1;
        const hand = points.filter((_, i) => carriedBy(i).startsWith(`mixamorig:${side}Hand`));
        const [low, high] = [Math.min(...hand.map((p) => p.y)), Math.max(...hand.map((p) => p.y))];
        const thigh = points.filter((p, i) => carriedBy(i) === `mixamorig:${side}UpLeg` && p.y >= low && p.y <= high);
        return Math.min(...hand.map((p) => p.x * out)) - Math.max(...thigh.map((p) => p.x * out));
      });
      return { room, hands };
    };
    const full = standing(0.34).room;
    expect(Math.min(...full)).toBeGreaterThan(0.009);
    expect(Math.min(...full)).toBeLessThan(0.02);
    // A slim one keeps the clips' arms, to the last digit.
    const bare = standing(null).hands;
    const slim = standing(0.16);
    expect(Math.min(...slim.room)).toBeGreaterThan(0.02);
    slim.hands.forEach((hand, k) => expect(hand.distanceTo(bare[k]!)).toBeLessThan(1e-9));
  });

  it("refuses a body it has no skeleton for", () => {
    expect(new GaitAnimator(clips).attach(new Group())).toBe(false);
  });
});

/** Skin for hands and thighs: points 2 cm round each wrist, knuckle and fingertip, and rings `round` across down the top 40% of each thigh, carried by their bones. */
function handsAndThighs(root: Object3D, bone: (name: string) => Bone, round: number): SkinnedMesh {
  root.updateMatrixWorld(true);
  const bones: Bone[] = [];
  const points: number[] = [];
  const index: number[] = [];
  const add = (by: Bone, p: Vector3) => {
    if (!bones.includes(by)) bones.push(by);
    points.push(p.x, p.y, p.z);
    index.push(bones.indexOf(by), 0, 0, 0);
  };
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  for (const side of ["Left", "Right"]) {
    for (const part of ["Hand", "HandMiddle1", "HandMiddle3"]) {
      for (const way of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) add(bone(side + part), at(side + part).add(new Vector3(...way).multiplyScalar(0.02)));
    }
    const top = at(`${side}UpLeg`);
    const knee = at(`${side}Leg`);
    for (let down = 0; down <= 0.4; down += 0.025) {
      const middle = top.clone().lerp(knee, down);
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        add(bone(`${side}UpLeg`), middle.clone().add(new Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(round / 2)));
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(index.flatMap((_, i) => (i % 4 === 0 ? [1] : [0])), 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  root.add(mesh);
  mesh.bind(new Skeleton(bones));
  return mesh;
}

describe("a contact span", () => {
  it("may run past the end of the cycle", () => {
    expect(inSpan(0.95, [0.5, 1.03])).toBe(true);
    expect(inSpan(0.02, [0.5, 1.03])).toBe(true);
    expect(inSpan(0.04, [0.5, 1.03])).toBe(false);
    expect(inSpan(0.3, [0.5, 1.03])).toBe(false);
  });
});
