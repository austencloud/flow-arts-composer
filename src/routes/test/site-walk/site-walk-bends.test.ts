import { readFileSync } from "node:fs";
import { Group, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BodyMoves } from "#lib/shared/3d/locomotion/gait/body-moves";
import { GaitAnimator } from "#lib/shared/3d/locomotion/gait/gait-animator";
import { decodeGaitClips, type GaitClipSet } from "#lib/shared/3d/locomotion/gait/gait-clips";
import { gaitTestBody } from "#lib/shared/3d/locomotion/gait/gait-test-body";
import { SiteWalkBody } from "./site-walk-body";

const DT = 1 / 60;
const DEG = Math.PI / 180;
const RUN = 3.08;
let clips: GaitClipSet;

beforeAll(() => {
  clips = decodeGaitClips(JSON.parse(readFileSync("static/animations/gait/gait-clips.json", "utf8")));
});

interface Frame {
  t: number;
  /** How far the trunk leans to the body's left, hips to the top of the spine (rad). */
  lean: number;
  /** The balls of the feet on the floor, and how high each is over its rest. */
  feet: Array<{ x: number; z: number; ball: number }>;
}

/** Running straight, then round a steady curve to the left (`rate` positive) or the right, as the scene puts it together. */
function bend(rate: number, speed = RUN): { frames: Frame[]; from: number } {
  const { root, bone } = gaitTestBody(clips);
  const host = new Group().add(root);
  const animator = new GaitAnimator(clips);
  animator.attach(root);
  const body = new SiteWalkBody(0);
  const moves = new BodyMoves(clips.moves);
  const from = 1.5;
  const at = (name: string) => bone(name).getWorldPosition(new Vector3());
  host.updateMatrixWorld(true);
  const rests = (["Left", "Right"] as const).map((side) => at(`${side}ToeBase`).y);
  const frames: Frame[] = [];
  let pace = 0;
  for (let i = 0; i * DT < from + 3; i++) {
    const t = i * DT;
    const heading = t > from ? rate * (t - from) : 0;
    const wantX = Math.sin(heading) * speed;
    const wantZ = Math.cos(heading) * speed;
    const doing = moves.step({
      dt: DT,
      grounded: true,
      speed: pace,
      rise: 0,
      wantsMove: true,
      sprinting: speed > 1.5,
      jump: false,
      crouch: false,
      roll: false,
      room: () => true,
      wantX,
      wantZ,
      yaw: body.yaw,
      feet: animator,
    });
    const before = body.yaw;
    const out = body.step({
      wantX,
      wantZ,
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
    const turned = Math.atan2(Math.sin(body.yaw - before), Math.cos(body.yaw - before));
    animator.update(DT, { speed: out.speed, turnRate: turned / DT, stopping: out.stopping, crouched: doing.crouched, move: doing.move });
    host.updateMatrixWorld(true);
    const trunk = host.worldToLocal(at("Spine2")).sub(host.worldToLocal(at("Hips")));
    const feet = (["Left", "Right"] as const).map((side, k) => {
      const ball = at(`${side}ToeBase`);
      return { x: ball.x, z: ball.z, ball: ball.y - rests[k]! };
    });
    frames.push({ t, lean: Math.atan2(trunk.x, trunk.y), feet });
  }
  return { frames, from };
}

/** The trunk's lean to the left over a second of the steady curve (rad). */
function meanLean({ frames, from }: ReturnType<typeof bend>): number {
  const steady = frames.filter((f) => f.t > from + 1.2 && f.t < from + 2.2);
  return steady.reduce((s, f) => s + f.lean, 0) / steady.length;
}

/** The most a ball of the foot slides while it stands on the floor round the curve (m). */
function slide({ frames, from }: ReturnType<typeof bend>): number {
  const seen = frames.filter((f) => f.t > from + 0.6);
  let most = 0;
  for (const k of [0, 1]) {
    for (let i = 0; i < seen.length; i++) {
      if (seen[i]!.feet[k]!.ball > 0.02 || (i > 0 && seen[i - 1]!.feet[k]!.ball <= 0.02)) continue;
      let end = i;
      while (end + 1 < seen.length && seen[end + 1]!.feet[k]!.ball <= 0.02) end++;
      // Not the first frames of coming down nor the last of going up.
      const a = seen[i + 1]?.feet[k];
      for (let j = i + 1; a && j <= end - 2; j++) most = Math.max(most, Math.hypot(seen[j]!.feet[k]!.x - a.x, seen[j]!.feet[k]!.z - a.z));
    }
  }
  return most;
}

// The archive's runner round a left curve, 2.9 m/s at 49 degrees a second, leans the trunk 12 degrees in (physics: 14).
// The lean these replace was the code's, about 2 degrees.
describe("a running curve", () => {
  it("leans into a left curve as the recorded runner does", () => {
    const lean = meanLean(bend(49 * DEG));
    expect(lean / DEG).toBeGreaterThan(8);
    expect(lean / DEG).toBeLessThan(16);
  });

  it("leans into a right curve as much", () => {
    const lean = meanLean(bend(-49 * DEG));
    expect(-lean / DEG).toBeGreaterThan(8);
    expect(-lean / DEG).toBeLessThan(16);
  });

  it("does not lean running straight", () => {
    expect(Math.abs(meanLean(bend(0))) / DEG).toBeLessThan(2);
  });

  it("keeps the standing foot where it came down", () => {
    expect(slide(bend(49 * DEG))).toBeLessThan(0.05);
    expect(slide(bend(-49 * DEG))).toBeLessThan(0.05);
  });
});
