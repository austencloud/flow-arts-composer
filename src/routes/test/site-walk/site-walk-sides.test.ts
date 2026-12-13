/** In first person the body faces the view whichever way it goes: to the side, back or on a slant, its steps are the recorded ones for that way. */
import { readFileSync } from "node:fs";
import { Group, Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BodyMoves } from "#lib/shared/3d/locomotion/gait/body-moves";
import { decodeGaitClips, type GaitClipSet } from "#lib/shared/3d/locomotion/gait/gait-clips";
import { gaitTestBody } from "#lib/shared/3d/locomotion/gait/gait-test-body";
import { GaitWalker } from "#lib/shared/3d/locomotion/gait/gait-walker";
import { SiteWalkBody } from "./site-walk-body";

const DT = 1 / 60;
const WALK = 1.4;
const RUN = 3.08;
const CROUCHED = 1.09;
/** The view looks somewhere off the world's own axes. */
const VIEW = 0.6;
let clips: GaitClipSet;

beforeAll(() => {
  clips = decodeGaitClips(JSON.parse(readFileSync("static/animations/gait/gait-clips.json", "utf8")));
});

/** What the keys ask at a time: so fast, and which way from the view (degrees, positive to its left); null with none down. */
type Keys = (t: number) => { speed: number; way: number } | null;

interface Frame {
  t: number;
  /** The balls of the feet and the ankles over the world's floor, how high each ball is over its rest, and how high the heel is (m). */
  feet: Array<{ x: number; z: number; ball: number; heel: number; ankle: Vector3 }>;
  /** The same ankles from the hips, as the body faces: to its left, up and ahead (m). */
  seen: Vector3[];
  /** Which way the hips, the chest and the head face from the view (degrees, positive to its left). */
  hips: number;
  chest: number;
  head: number;
  /** How high the hips are (m). */
  high: number;
  aim: boolean;
  turns: Quaternion[];
}

const degrees = (a: number) => (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI;

/** The whole body as the scene puts it together in first person. */
function walk(keys: Keys, seconds: number, options: { crouched?: boolean; view?: (t: number) => number } = {}): Frame[] {
  const { root, bone } = gaitTestBody(clips);
  const host = new Group().add(root);
  const walker = new GaitWalker();
  walker.mount(host);
  walker.use(clips);
  walker.driver.attach(root);
  const view = options.view ?? (() => VIEW);
  const body = new SiteWalkBody(view(0));
  const moves = new BodyMoves(clips.moves);
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  const turn = (name: string) => bone(name).getWorldQuaternion(new Quaternion());
  host.updateMatrixWorld(true);
  // A point under each heel, on the floor at rest, carried by the foot.
  const heels = (["Left", "Right"] as const).map((side) => {
    const foot = bone(`${side}Foot`);
    const p = foot.getWorldPosition(new Vector3());
    const heel = new Group();
    foot.add(heel);
    heel.position.copy(foot.worldToLocal(p.set(p.x, 0, p.z - 0.05)));
    return heel;
  });
  const rests = (["Left", "Right"] as const).map((side) => at(`${side}ToeBase`).y);
  const restTurns = Object.fromEntries(["Hips", "Spine2", "Head"].map((name) => [name, turn(name).invert()]));
  const limbs = clips.skeleton.bones.filter((name) => !/Hand|Toe/.test(name));
  const frames: Frame[] = [];
  let pace = 0;
  for (let i = 0; i * DT < seconds; i++) {
    const t = i * DT;
    const asked = keys(t);
    const cameraYaw = view(t);
    const way = cameraYaw + ((asked?.way ?? 0) * Math.PI) / 180;
    const wantX = asked ? Math.sin(way) * asked.speed : 0;
    const wantZ = asked ? Math.cos(way) * asked.speed : 0;
    const doing = moves.step({
      dt: DT,
      grounded: true,
      speed: pace,
      rise: 0,
      wantsMove: asked !== null,
      sprinting: (asked?.speed ?? 0) > 1.5,
      jump: false,
      crouch: i === 0 && !!options.crouched,
      roll: false,
      room: () => true,
      wantX,
      wantZ,
      yaw: null,
      feet: walker,
    });
    const out = body.step({ wantX, wantZ, walkSpeed: WALK, dt: DT, planStop: (v) => walker.planStop(v), eyeLevel: true, cameraYaw, crouched: doing.crouched });
    const { x, z } = host.position;
    walker.put(DT, { x: x + out.moveX, groundY: 0, z: z + out.moveZ, yaw: body.yaw, stopping: out.stopping, crouched: doing.crouched, move: doing.move, heads: out.heads });
    pace = Math.hypot(out.moveX, out.moveZ) / DT;
    walker.driver.update(DT);
    host.updateMatrixWorld(true);
    const faces = (name: string) => {
      const ahead = new Vector3(0, 0, 1).applyQuaternion(turn(name).multiply(restTurns[name]!.clone()));
      return degrees(Math.atan2(ahead.x, ahead.z) - cameraYaw);
    };
    const hips = at("Hips");
    const local = (p: Vector3) => p.sub(hips).applyAxisAngle(new Vector3(0, 1, 0), -cameraYaw);
    const [left, right, chest] = [at("LeftHand"), at("RightHand"), at("Spine2").y];
    const ahead = (p: Vector3) => local(p.clone()).z;
    frames.push({
      t,
      feet: (["Left", "Right"] as const).map((side, k) => {
        const ball = at(`${side}ToeBase`);
        return { x: ball.x, z: ball.z, ball: ball.y - rests[k]!, heel: heels[k]!.getWorldPosition(new Vector3()).y, ankle: at(`${side}Foot`) };
      }),
      seen: (["LeftFoot", "RightFoot"] as const).map((name) => local(at(name))),
      hips: faces("Hips"),
      chest: faces("Spine2"),
      head: faces("Head"),
      high: hips.y,
      aim: left.y > chest && right.y > chest && ahead(left) > 0.2 && ahead(right) > 0.2 && left.distanceTo(right) < 0.45,
      turns: limbs.map((name) => bone(name).quaternion.clone()),
    });
  }
  return frames;
}

/** How fast each ball of the foot goes over the floor (m/s), or null where it is off it: neither its ball nor its heel down. */
const speeds = (frames: Frame[]) =>
  frames.slice(1).map((f, i) =>
    [0, 1].map((k) => {
      const [a, b] = [frames[i]!.feet[k]!, f.feet[k]!];
      const off = (foot: Frame["feet"][number]) => foot.ball > 0.012 && foot.heel > 0.002;
      return off(a) || off(b) ? null : Math.hypot(b.x - a.x, b.z - a.z) / DT;
    }),
  );

/** How fast the foot it stands on goes over the floor, on average (m/s). The other may come in low. */
function slip(frames: Frame[]): number {
  const stands = speeds(frames).flatMap((feet) => {
    const low = feet.filter((speed) => speed !== null);
    return low.length ? [Math.min(...low)] : [];
  });
  return mean(stands);
}

/** How far the foot it stands on went over the floor (m). */
const slid = (frames: Frame[]) => slip(frames) * DT * speeds(frames).filter((feet) => feet.some((speed) => speed !== null)).length;

/** The share of the time each foot stands still. */
const stands = (frames: Frame[]) => [0, 1].map((k) => mean(speeds(frames).map((feet) => (feet[k] !== null && feet[k]! < 0.05 ? 1 : 0))));

/** How far the ankles swing: to the sides of the body, and ahead and behind it (m). */
function swing(frames: Frame[]): { across: number; along: number } {
  const range = (values: number[]) => Math.max(...values) - Math.min(...values);
  const of = (axis: "x" | "z") => Math.max(...[0, 1].map((k) => range(frames.map((f) => f.seen[k]![axis]))));
  return { across: of("x"), along: of("z") };
}

const mean = (values: number[]) => values.reduce((s, x) => s + x, 0) / values.length;
const steady = (way: number, speed: number, crouched = false) => walk(() => ({ speed, way }), 4, { crouched }).filter((f) => f.t > 1.2);

/** From going one way, or standing, to going another or stopping, at eight moments through a step: what it is like from just before until a second after. */
const turnsTo = (from: number | null, to: number | null, speed: number) =>
  Array.from({ length: from === null ? 1 : 8 }, (_, k) => {
    const at = 1.6 + k * 0.07;
    const going = (way: number | null) => (way === null ? null : { speed, way });
    return walk((t) => going(t < at ? from : to), at + 1).filter((f) => f.t > at - 0.05);
  });

const WAYS: Array<[string, number]> = [
  ["left", 90],
  ["right", -90],
  ["back", 180],
  ["ahead and left", 45],
  ["ahead and right", -45],
  ["back and left", 135],
  ["back and right", -135],
];
const PACES: Array<[string, number, boolean]> = [
  ["walking", WALK, false],
  ["running", RUN, false],
  ["crouched", CROUCHED, true],
  ["running crouched", 2.5, true],
];

describe("going any way in first person", () => {
  for (const [pace, speed, crouched] of PACES) {
    for (const [name, way] of WAYS) {
      it(`keeps its feet where it put them, ${pace} ${name}`, () => {
        const frames = steady(way, speed, crouched);
        // Running crouched the feet are down so briefly that coming down and rolling off tell, straight ahead too.
        expect(slip(frames)).toBeLessThan(crouched && speed > 2 ? slip(steady(0, speed, true)) : 0.08);
        for (const share of stands(frames)) expect(share).toBeGreaterThan(speed > 2 ? 0.15 : 0.35);
      });
    }
  }

  it("steps to the side going to the side", () => {
    for (const way of [90, -90]) {
      const { across, along } = swing(steady(way, WALK));
      expect(across).toBeGreaterThan(0.55);
      expect(along).toBeLessThan(0.45);
    }
  });

  it("steps back going back: a foot in the air goes back past the body", () => {
    const frames = steady(180, WALK);
    const goes = frames.slice(1).flatMap((f, i) => [0, 1].filter((k) => f.feet[k]!.ball > 0.04).map((k) => (f.seen[k]!.z - frames[i]!.seen[k]!.z) / DT));
    expect(goes.length).toBeGreaterThan(20);
    expect(mean(goes)).toBeLessThan(-0.5);
  });

  it("takes whole steps on a slant, as long as straight on", () => {
    const steps = (way: number) => {
      const frames = steady(way, WALK);
      return frames.filter((f, i) => i > 0 && f.feet[0]!.ball < 0.02 && frames[i - 1]!.feet[0]!.ball >= 0.02).length;
    };
    const straight = steps(0);
    for (const way of [45, -45, 135, -135]) expect(Math.abs(steps(way) - straight)).toBeLessThanOrEqual(1);
  });

  it("looks where the view looks, the hips turned part of the way to where it goes", () => {
    for (const [, speed, crouched] of PACES) {
      for (const [, way] of WAYS) {
        const frames = steady(way, speed, crouched);
        expect(Math.abs(mean(frames.map((f) => f.head)))).toBeLessThan(25);
        expect(Math.abs(mean(frames.map((f) => f.chest)))).toBeLessThan(40);
        expect(Math.abs(mean(frames.map((f) => f.hips)))).toBeLessThan(55);
      }
    }
  });

  it("never holds its hands as if aiming", () => {
    for (const [, speed, crouched] of PACES) for (const [, way] of WAYS) expect(steady(way, speed, crouched).filter((f) => f.aim).length).toBe(0);
  });

  it("starts to the side with the foot on that side", () => {
    for (const [way, lead] of [
      [90, 0],
      [-90, 1],
    ] as const) {
      const frames = walk((t) => (t > 0.5 ? { speed: WALK, way } : null), 1.5);
      const first = frames.find((f) => f.t > 0.5 && f.feet.some((foot) => foot.ball > 0.02))!;
      expect(first.feet[lead]!.ball).toBeGreaterThan(first.feet[1 - lead]!.ball);
    }
  });

  it("changes its way without a bone or a foot jumping", () => {
    const changes: Array<[string, (t: number) => number]> = [
      ["left to right", (t) => (t < 2 ? 90 : -90)],
      ["ahead to back", (t) => (t < 2 ? 0 : 180)],
      ["ahead to left", (t) => (t < 2 ? 0 : 90)],
      ["left to back", (t) => (t < 2 ? 90 : 180)],
      ["back and left to back and right", (t) => (t < 2 ? 135 : -135)],
    ];
    for (const speed of [WALK, RUN]) {
      for (const [name, way] of changes) {
        const frames = walk((t) => ({ speed, way: way(t) }), 3.5);
        const about = frames.filter((f) => f.t > 1.9 && f.t < 2.8);
        let turns = 0;
        let goes = 0;
        for (let i = 1; i < about.length; i++) {
          about[i]!.turns.forEach((q, b) => (turns = Math.max(turns, q.angleTo(about[i - 1]!.turns[b]!) / DT)));
          for (const k of [0, 1]) goes = Math.max(goes, about[i]!.feet[k]!.ankle.distanceTo(about[i - 1]!.feet[k]!.ankle) / DT);
        }
        expect(turns, `${name} at ${speed}: rad/s`).toBeLessThan(speed > 2 ? 28 : 24);
        expect(goes, `${name} at ${speed}: m/s`).toBeLessThan(speed > 2 ? 11 : 6.5);
      }
    }
  });

  it("changes its way on the foot it stands on, whenever in a step, never on a heel through the floor", () => {
    for (const speed of [WALK, RUN]) {
      for (const [from, to] of [[0, 90], [0, 180], [90, 0], [90, -90], [90, 180], [180, 0], [180, -90], [135, -135], [45, 90]] as const) {
        const turns = turnsTo(from, to, speed);
        expect(mean(turns.map(slid)), `${from} to ${to} at ${speed}: m`).toBeLessThan(speed > 2 ? 0.1 : 0.08);
        // Turning back, a recorded foot rocks onto its heel.
        const heel = Math.min(...turns.flatMap((frames) => frames.flatMap((f) => f.feet.map((foot) => foot.heel))));
        expect(heel, `${from} to ${to} at ${speed}: heel`).toBeGreaterThan(-0.004);
      }
    }
  });

  it("starts any way, and stops, on the foot it stands on", () => {
    for (const speed of [WALK, RUN]) {
      const most = speed > 2 ? 0.08 : 0.06;
      for (const way of [0, 45, 90, 135, 180]) {
        // Setting off, the foot behind comes away low.
        expect(mean(turnsTo(null, way, speed).map(slid)), `to ${way} at ${speed}: m`).toBeLessThan(2 * most);
        expect(mean(turnsTo(way, null, speed).map(slid)), `stopping from ${way} at ${speed}: m`).toBeLessThan(most);
      }
    }
  });

  it("looks round while it goes to the side, its feet staying put", () => {
    const frames = walk(() => ({ speed: WALK, way: 90 }), 4, { view: (t) => VIEW + Math.max(0, t - 1) * 1 }).filter((f) => f.t > 1.4);
    expect(slip(frames)).toBeLessThan(0.08);
  });
});
