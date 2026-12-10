import { readFileSync } from "node:fs";
import { Group, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BodyMoves } from "#lib/shared/3d/locomotion/gait/body-moves";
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
  /** How fast the body goes over the floor (m/s). */
  pace: number;
  /** Heights over the floor (m). */
  hips: number;
  spine: number;
  head: number;
  shoulder: number;
  /** The balls of the feet on the floor, and how high each is over its rest. */
  feet: Array<{ x: number; z: number; ball: number }>;
}

/** Running, or standing, then asked to roll once and to go on as before, as the scene puts it together. */
function roll(speed = RUN, asked = 1.5): { frames: Frame[]; asked: number } {
  const { root, bone } = gaitTestBody(clips);
  const host = new Group().add(root);
  const animator = new GaitAnimator(clips);
  animator.attach(root);
  const body = new SiteWalkBody(0);
  const moves = new BodyMoves(clips.moves);
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  host.updateMatrixWorld(true);
  const rests = (["Left", "Right"] as const).map((side) => at(`${side}ToeBase`).y);
  const frames: Frame[] = [];
  let pace = 0;
  for (let i = 0; i * DT < asked + 3; i++) {
    const t = i * DT;
    const want = t > 0.3 ? speed : 0;
    const doing = moves.step({
      dt: DT,
      grounded: true,
      speed: pace,
      rise: 0,
      wantsMove: want > 0,
      sprinting: want > 1.5,
      jump: false,
      crouch: false,
      roll: Math.abs(t - asked) < DT / 2,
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
    host.position.x += out.moveX;
    host.position.z += out.moveZ;
    host.rotation.y = body.yaw;
    host.updateMatrixWorld(true);
    pace = Math.hypot(out.moveX, out.moveZ) / DT;
    animator.update(DT, { speed: out.speed, turnRate: 0, stopping: out.stopping, crouched: doing.crouched, move: doing.move });
    host.updateMatrixWorld(true);
    const feet = (["Left", "Right"] as const).map((side, k) => {
      const ball = at(`${side}ToeBase`);
      return { x: ball.x, z: ball.z, ball: ball.y - rests[k]! };
    });
    frames.push({
      t,
      move: doing.move?.name ?? null,
      pace,
      hips: at("Hips").y,
      spine: at("Spine2").y,
      head: at("Head").y,
      shoulder: Math.min(at("LeftShoulder").y, at("RightShoulder").y),
      feet,
    });
  }
  return { frames, asked };
}

/** Of the frames the body is upside down in, the share that has a shoulder lower than the head. */
function overShoulder({ frames }: ReturnType<typeof roll>): number {
  const over = frames.filter((f) => f.move?.startsWith("roll") && f.spine <= f.hips + 0.1);
  return over.filter((f) => f.shoulder < f.head).length / over.length;
}

/** The furthest either ball of the foot glides over the floor while it stands on it in the roll's first 0.3 s, not counting the frames it comes down in (m). */
function glide({ frames, asked }: ReturnType<typeof roll>): number {
  const gone = [0, 0];
  for (let i = 2; i < frames.length; i++) {
    if (!frames[i]!.move?.startsWith("roll") || frames[i]!.t > asked + 0.3) continue;
    for (const k of [0, 1]) {
      const [was, a, b] = [frames[i - 2]!, frames[i - 1]!, frames[i]!].map((f) => f.feet[k]!);
      if (was!.ball > 0.01 || a!.ball > 0.01 || b!.ball > 0.01) continue;
      gone[k]! += Math.hypot(b!.x - a!.x, b!.z - a!.z);
    }
  }
  return Math.max(...gone);
}

/** How long the roll lasts, and the slowest the body goes in the half second after it hands back (s, m/s). */
function after({ frames, asked }: ReturnType<typeof roll>): { seconds: number; slowest: number } {
  let last = frames.length - 1;
  while (last > 0 && frames[last]!.move !== "roll") last--;
  const next = frames.slice(last + 1).filter((f) => f.t < frames[last]!.t + 0.5);
  return { seconds: frames[last]!.t - asked, slowest: Math.min(...next.map((f) => f.pace)) };
}

// The archive's shoulder roll keeps a shoulder lowest for two thirds of the time the body is upside down; the roll it
// replaces had the head lowest for 58% of it. In the recording a foot glides 2 cm over the floor as the roll begins;
// the roll before this dragged one up to 21 cm as a run handed over. The archive's roll into a run comes up at
// 3.08 m/s, the run's own pace. A run's stride lasts 44 frames. The roll from standing before this had the head lowest
// for half the time it was upside down and slid a foot 20 cm.
describe("a roll", () => {
  it("from a run: goes over a shoulder, not the head", () => {
    expect(overShoulder(roll())).toBeGreaterThan(0.6);
  });

  it("from a run: keeps a foot on the floor where it stands, wherever in the stride it is asked", () => {
    let most = 0;
    for (let k = 0; k <= 44; k += 2) most = Math.max(most, glide(roll(RUN, 1.5 + k / 60)));
    expect(most).toBeLessThan(0.05);
  });

  it("from standing: goes over a shoulder, not the head", () => {
    expect(overShoulder(roll(0))).toBeGreaterThan(0.6);
  });

  it("from standing: keeps a foot on the floor where it stands", () => {
    expect(glide(roll(0))).toBeLessThan(0.05);
  });

  it("from a run: comes up into the run without stopping", () => {
    const { seconds, slowest } = after(roll());
    expect(seconds).toBeLessThan(1.4);
    expect(slowest).toBeGreaterThan(2.4);
  });
});
