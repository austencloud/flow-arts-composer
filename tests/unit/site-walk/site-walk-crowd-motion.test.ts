import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readPerson, type PersonHead } from "../../../src/routes/test/site-walk/crowd/crowd-person-file";
import { bodyOf, NUMBERS_PER_BONE, poseGuest, reactionShare, type GuestMoment } from "../../../src/routes/test/site-walk/crowd/crowd-motion";

const BONES = ["Hips", "Spine", "Neck", "Head", "LeftUpLeg"];
const PARENTS = [-1, 0, 1, 2, 0];
const OFFSETS: [number, number, number][] = [
  [0, 0, 0],
  [0, 0.3, 0],
  [0, 0.25, 0],
  [0, 0.1, 0.02],
  [0.1, -0.05, 0],
];
/** The bones a newer file adds for the page to turn: an eye, its upper lid (both round the eyeball's middle) and the jaw's hinge. */
const FACE = ["LeftEye", "LeftLid", "Jaw"];
const FACE_OFFSETS: [number, number, number][] = [
  [0.032, 0.07, 0.08],
  [0.032, 0.07, 0.08],
  [0, 0.03, 0.01],
];
const HIPS = new Vector3(0, 0.95, 0.02);
const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.2);
const raise = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);

/** A small person: a resting clip whose first frame is the pose they were dressed in, and one reaction. */
function person(seat: PersonHead["seat"] = null, face = false): ArrayBuffer {
  const names = face ? [...BONES, ...FACE] : BONES;
  const parents = face ? [...PARENTS, 3, 3, 3] : PARENTS;
  const offsets = face ? [...OFFSETS, ...FACE_OFFSETS] : OFFSETS;
  const still = names.map((_, i) => (i === 1 ? lean : new Quaternion()));
  const turns = (bones: Quaternion[]) => Int16Array.from(bones.flatMap((r) => r.toArray().map((v) => Math.round(v * 32767))));
  const rest = turns([...still, ...still]);
  const react = turns([...names, ...names].map(() => raise));
  const hips = Float32Array.from([...HIPS.toArray(), ...HIPS.toArray()]);
  const worldTurns: Quaternion[] = [];
  const places: Vector3[] = [];
  parents.forEach((p, i) => {
    worldTurns.push(p < 0 ? still[i]!.clone() : worldTurns[p]!.clone().multiply(still[i]!));
    places.push(p < 0 ? HIPS.clone() : new Vector3(...offsets[i]!).applyQuaternion(worldTurns[p]!).add(places[p]!));
  });
  const blobs = [rest, react, hips];
  let size = 0;
  const spans = blobs.map((b) => {
    const at = size;
    size += Math.ceil(b.byteLength / 16) * 16;
    return [at, b.byteLength] as [number, number];
  });
  const head = {
    version: 1,
    id: "t",
    seat,
    fps: 15,
    bones: names,
    parents,
    offsets,
    bindTurns: worldTurns.map((r) => r.toArray()),
    bindPlaces: places.map((p) => p.toArray()),
    rest: { name: "rest", frames: 2, turns: spans[0], hips: spans[2] },
    react: [{ name: "react", frames: 2, turns: spans[1] }],
  };
  let text = JSON.stringify(head);
  text += " ".repeat((16 - ((text.length + 8) % 16)) % 16);
  const out = new Uint8Array(8 + text.length + size);
  out.set(new TextEncoder().encode("CRWD"));
  new DataView(out.buffer).setUint32(4, text.length, true);
  out.set(new TextEncoder().encode(text), 8);
  blobs.forEach((b, i) => out.set(new Uint8Array(b.buffer), 8 + text.length + spans[i]![0]));
  return out.buffer;
}

const still: GuestMoment = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, time: 0, react: null, reactTime: 0, reactWeight: 0, watch: null, watchWeight: 0 };
function bones(moment: Partial<GuestMoment>, seat: PersonHead["seat"] = null, face = false): Matrix4[] {
  const body = bodyOf(readPerson(person(seat, face)));
  const out = new Float32Array(body.bones * NUMBERS_PER_BONE);
  poseGuest(body, { ...still, ...moment, react: moment.react === undefined ? null : body.react[0]! }, out, 0);
  return Array.from({ length: body.bones }, (_, b) => {
    const r = out.slice(b * 12, b * 12 + 12);
    return new Matrix4().set(r[0]!, r[1]!, r[2]!, r[3]!, r[4]!, r[5]!, r[6]!, r[7]!, r[8]!, r[9]!, r[10]!, r[11]!, 0, 0, 0, 1);
  });
}
const far = (a: Vector3, b: Vector3) => a.distanceTo(b);

describe("site walk crowd: a person's file", () => {
  it("refuses anything that is not one", () => {
    expect(() => readPerson(new ArrayBuffer(4))).toThrow("not a person file");
    expect(() => readPerson(new TextEncoder().encode("<!doctype html><html>").buffer as ArrayBuffer)).toThrow("not a person file");
  });
});

describe("site walk crowd: one guest's bones", () => {
  it("leaves the figure exactly as it was dressed at the clip's first moment", () => {
    for (const m of bones({})) {
      const p = new Vector3(0.2, 1.3, -0.1);
      expect(far(p.clone().applyMatrix4(m), p)).toBeLessThan(2e-4);
    }
  });

  it("stands them where they belong, turned and scaled about their own spot", () => {
    const [hips] = bones({ x: 3, y: 0.4, z: -2, yaw: Math.PI / 2, scale: 0.5 });
    // Facing +z turned a quarter to +x: a point in front of them ends up at larger x.
    const front = new Vector3(0, 0, 1).applyMatrix4(hips!);
    expect(far(front, new Vector3(3.5, 0.4, -2))).toBeLessThan(2e-4);
  });

  it("lets a reaction move the upper body and leaves the feet alone", () => {
    const calm = bones({});
    const clap = bones({ react: {} as never, reactWeight: 1 });
    const foot = new Vector3(0.1, 0, 0);
    const brow = new Vector3(0, 1.7, 0);
    expect(far(foot.clone().applyMatrix4(clap[4]!), foot.clone().applyMatrix4(calm[4]!))).toBeLessThan(1e-4);
    expect(far(brow.clone().applyMatrix4(clap[3]!), brow.clone().applyMatrix4(calm[3]!))).toBeGreaterThan(0.2);
  });

  it("keeps the bent back of someone on the ground", () => {
    expect([...reactionShare(BONES, "ground")]).toEqual([0, 0, 1, 1, 0]);
    expect([...reactionShare(BONES, "chair")]).toEqual([0, 1, 1, 1, 0]);
  });

  it("turns the head toward the show, but never further than a neck goes", () => {
    const ahead = (moment: Partial<GuestMoment>) => {
      const head = bones(moment)[3]!;
      return new Vector3(0, 0, 1).transformDirection(head);
    };
    const before = ahead({});
    const right = ahead({ watch: { x: 6, y: 1.6, z: 8 }, watchWeight: 1 });
    expect(right.x).toBeGreaterThan(before.x + 0.4);
    const behind = ahead({ watch: { x: 0.5, y: 1.6, z: -8 }, watchWeight: 1 });
    expect(behind.angleTo(before)).toBeLessThan(0.8);
  });
});

describe("site walk crowd: a guest's face", () => {
  const face = (moment: Partial<GuestMoment>) => bones(moment, null, true);
  /** Where each bone sat when the guest was dressed, and the head's turn then. */
  const parents = [...PARENTS, 3, 3, 3];
  const offsets = [...OFFSETS, ...FACE_OFFSETS];
  const turns: Quaternion[] = [];
  const at: Vector3[] = [];
  parents.forEach((p, i) => {
    const own = i === 1 ? lean : new Quaternion();
    turns.push(p < 0 ? own.clone() : turns[p]!.clone().multiply(own));
    at.push(p < 0 ? HIPS.clone() : new Vector3(...offsets[i]!).applyQuaternion(turns[p]!).add(at[p]!));
  });
  const onHead = (bone: number, x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turns[3]!).add(at[bone]!);

  it("brings the upper lid down over the eye in a blink, and leaves it open otherwise", () => {
    const lid = onHead(6, 0, 0.004, 0.012);
    const open = face({});
    const before = lid.clone().applyMatrix4(open[6]!);
    expect(far(before, lid.clone().applyMatrix4(open[3]!))).toBeLessThan(1e-4);
    const after = lid.clone().applyMatrix4(face({ blink: 1 })[6]!);
    expect(after.y).toBeLessThan(before.y - 0.004);
  });

  it("drops the chin when the jaw opens, and only then", () => {
    const chin = onHead(7, 0, -0.06, 0.08);
    const shut = face({});
    expect(far(chin.clone().applyMatrix4(shut[7]!), chin.clone().applyMatrix4(shut[3]!))).toBeLessThan(1e-4);
    expect(chin.clone().applyMatrix4(face({ jaw: 1 })[7]!).y).toBeLessThan(chin.clone().applyMatrix4(shut[7]!).y - 0.004);
  });

  it("turns the eyes toward what the guest watches, as far as eyes go", () => {
    const watching = { watch: { x: 8, y: 1.6, z: 2 }, watchWeight: 1 };
    const gaze = (moment: Partial<GuestMoment>) => new Vector3(0, 0, 1).transformDirection(face(moment)[5]!);
    // Something off to the guest's left (+x when facing +z) pulls the eyes that way, but no further than they turn.
    expect(gaze(watching).x).toBeGreaterThan(gaze({}).x + 0.1);
    const head = new Vector3(0, 0, 1).transformDirection(face(watching)[3]!);
    expect(gaze(watching).angleTo(head)).toBeLessThan(0.45);
  });
});
