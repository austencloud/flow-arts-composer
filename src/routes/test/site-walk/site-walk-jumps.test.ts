import { readFileSync } from "node:fs";
import { Group, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BodyMoves, GRAVITY } from "#lib/shared/3d/locomotion/gait/body-moves";
import { GaitAnimator } from "#lib/shared/3d/locomotion/gait/gait-animator";
import { decodeGaitClips, type GaitClipSet } from "#lib/shared/3d/locomotion/gait/gait-clips";
import { gaitTestBody } from "#lib/shared/3d/locomotion/gait/gait-test-body";
import { SiteWalkBody } from "./site-walk-body";

const DT = 1 / 60;
const RUN = 3.08;
let clips: GaitClipSet;

beforeAll(() => {
  clips = decodeGaitClips(JSON.parse(readFileSync("static/animations/gait/gait-clips.json", "utf8")));
});

interface Frame {
  t: number;
  move: string | null;
  air: boolean;
  /** The hips over the floor (m). */
  hips: number;
  /** How far out to the side of the hips either hand is, in the body's own frame (m). */
  out: number;
  /** How much higher one foot is than the other (m). */
  split: number;
  /** Both hands up at the chest or higher, out in front and close together, as if holding a gun. */
  aim: boolean;
  /** The balls of the feet on the floor, and how high each is over its rest. */
  feet: Array<{ x: number; z: number; ball: number }>;
}

/** The whole body as the scene puts it together, going at `speed` and asked to jump once, its flight the scene's. */
function jump(speed: number): { frames: Frame[]; asked: number } {
  const { root, bone } = gaitTestBody(clips);
  const host = new Group().add(root);
  const animator = new GaitAnimator(clips);
  animator.attach(root);
  const body = new SiteWalkBody(0);
  const moves = new BodyMoves(clips.moves);
  const asked = 1.5;
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  host.updateMatrixWorld(true);
  const rests = (["Left", "Right"] as const).map((side) => at(`${side}ToeBase`).y);
  const frames: Frame[] = [];
  let pace = 0;
  let rise = 0;
  let grounded = true;
  for (let i = 0; i * DT < asked + 2; i++) {
    const t = i * DT;
    const want = t > 0.3 ? speed : 0;
    const doing = moves.step({
      dt: DT,
      grounded,
      speed: pace,
      rise,
      wantsMove: want > 0,
      sprinting: want > 1.5,
      jump: Math.abs(t - asked) < DT / 2,
      crouch: false,
      roll: false,
      room: () => true,
      wantX: 0,
      wantZ: want,
      yaw: body.yaw,
      feet: animator,
    });
    const out = body.step({
      wantX: 0,
      wantZ: want,
      walkSpeed: 1.4,
      dt: DT,
      planStop: (v) => animator.planStop(v),
      turnRoom: (way, v) => animator.turnRoom(way, v),
      eyeLevel: false,
      cameraYaw: 0,
      air: doing.air,
      drive: doing.drive,
      planted: doing.planted,
      crouched: doing.crouched,
      turn: doing.turn,
    });
    if (doing.launch !== null) rise = doing.launch;
    const off: boolean = doing.launch !== null || !grounded;
    if (!off) rise = 0;
    const up = off ? rise * DT - 0.5 * GRAVITY * DT * DT : 0;
    host.position.y = Math.max(0, host.position.y + up);
    grounded = !off || host.position.y <= 0;
    if (off) rise -= GRAVITY * DT;
    host.position.x += out.moveX;
    host.position.z += out.moveZ;
    host.rotation.y = body.yaw;
    host.updateMatrixWorld(true);
    pace = Math.hypot(out.moveX, out.moveZ) / DT;
    animator.update(DT, { speed: out.speed, turnRate: 0, stopping: out.stopping, crouched: doing.crouched, move: doing.move, lift: off ? rise : 0 });
    host.updateMatrixWorld(true);
    const hips = at("Hips");
    const side = (name: string) => Math.abs(host.worldToLocal(at(name)).x - host.worldToLocal(hips.clone()).x);
    const ahead = (name: string) => host.worldToLocal(at(name)).z - host.worldToLocal(hips.clone()).z;
    const [left, right, chest] = [at("LeftHand"), at("RightHand"), at("Spine2").y];
    const aim = left.y > chest && right.y > chest && ahead("LeftHand") > 0.2 && ahead("RightHand") > 0.2 && left.distanceTo(right) < 0.45;
    const feet = (["Left", "Right"] as const).map((name, k) => {
      const ball = at(`${name}ToeBase`);
      return { x: ball.x, z: ball.z, ball: ball.y - rests[k]! };
    });
    frames.push({ t, move: doing.move?.name ?? null, air: !grounded, hips: hips.y, out: Math.max(side("LeftHand"), side("RightHand")), split: Math.abs(at("LeftFoot").y - at("RightFoot").y), aim, feet });
  }
  return { frames, asked };
}

/** How high the hips go over where they were just before, how low they get after the landing, and how far a hand goes out. */
function measure({ frames, asked }: ReturnType<typeof jump>): { rise: number; squat: number; out: number; split: number; seconds: number; aiming: number } {
  const before = frames.filter((f) => f.t > asked - 0.5 && f.t < asked);
  const was = before.reduce((s, f) => s + f.hips, 0) / before.length;
  const after = frames.filter((f) => f.t >= asked);
  const landed = after.findIndex((f, i) => i > 0 && after[i - 1]!.air && !f.air);
  const flight = after.filter((f) => f.air);
  return {
    rise: Math.max(...after.map((f) => f.hips)) - was,
    squat: was - Math.min(...after.slice(landed).map((f) => f.hips)),
    out: Math.max(...after.filter((f) => f.move).map((f) => f.out)),
    split: Math.max(...flight.map((f) => f.split)),
    seconds: flight.length * DT,
    aiming: after.filter((f) => f.move && f.aim).length / after.filter((f) => f.move).length,
  };
}

/** The furthest either ball of the foot glides over the floor while it is within 2 cm of it, in the half second after the landing (m). */
function landingGlide({ frames }: ReturnType<typeof jump>): number {
  const landed = frames.findIndex((f, i) => i > 0 && frames[i - 1]!.air && !f.air);
  const after = frames.slice(landed).filter((f) => f.t < frames[landed]!.t + 0.5);
  const gone = [0, 0];
  for (let i = 2; i < after.length; i++) {
    for (const k of [0, 1]) {
      const [was, a, b] = [after[i - 2]!, after[i - 1]!, after[i]!].map((f) => f.feet[k]!);
      if (was!.ball > 0.02 || a!.ball > 0.02 || b!.ball > 0.02) continue;
      gone[k]! += Math.hypot(b!.x - a!.x, b!.z - a!.z);
    }
  }
  return Math.max(...gone);
}

// Real people's hips go 40 to 50 cm up in a jump like these. Standing, a hand hangs 28 cm out from the hips;
// the jumps these replaced landed 30 cm down and put a hand 43 cm out standing and 77 cm out from a run.
// The standing jump's arms swing up over the head and come down at the sides, a hand 50 cm out at most, as in its recording.
// A standing jump goes up and comes down on both feet together; the one before this kicked one heel up 60 cm over the other.
// The jump from a run before this held both hands up in front of the face, a hand's width apart, for 94% of it, as if
// aiming a gun: its recording does. Real runners' arms swing apart as they jump. That jump's landing foot glided under
// 1 cm; the archive's real leap lets its landing foot slide 13 cm over the floor before it settles.
describe("a jump", () => {
  it("from standing: hips up 40 to 50 cm, a shallow landing, no arms flung out", () => {
    const { rise, squat, out } = measure(jump(0));
    expect(rise).toBeGreaterThan(0.38);
    expect(rise).toBeLessThan(0.52);
    expect(squat).toBeLessThan(0.2);
    expect(out).toBeLessThan(0.53);
  });

  it("from standing: both feet together in the air", () => {
    expect(measure(jump(0)).split).toBeLessThan(0.12);
  });

  it("from a run: hips up 40 to 50 cm, no arm thrown out", () => {
    const { rise, squat, out } = measure(jump(RUN));
    expect(rise).toBeGreaterThan(0.38);
    expect(rise).toBeLessThan(0.52);
    expect(squat).toBeLessThan(0.2);
    expect(out).toBeLessThan(0.45);
  });

  it("from a run: the hands are not held up together in front, as if aiming", () => {
    expect(measure(jump(RUN)).aiming).toBeLessThan(0.05);
  });

  it("from a run: the foot it lands on stays where it comes down", () => {
    expect(landingGlide(jump(RUN))).toBeLessThan(0.02);
  });

  it("from a walk: the foot it lands on stays where it comes down", () => {
    expect(landingGlide(jump(1.4))).toBeLessThan(0.02);
  });

  it("from standing: the hands are not held up together in front", () => {
    expect(measure(jump(0)).aiming).toBeLessThan(0.05);
  });
});
