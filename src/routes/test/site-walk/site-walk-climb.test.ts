import { readFileSync } from "node:fs";
import { Group, Vector3, type Bone } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { BodyMoves } from "#lib/shared/3d/locomotion/gait/body-moves.js";
import { decodeGaitClips, type GaitClipSet } from "#lib/shared/3d/locomotion/gait/gait-clips.js";
import { gaitTestBody } from "#lib/shared/3d/locomotion/gait/gait-test-body.js";
import { GaitWalker } from "#lib/shared/3d/locomotion/gait/gait-walker.js";
import { SiteWalkBody } from "./site-walk-body";
import { block, COUNT, DT, stair, testSite } from "./site-walk-test-site";

const WALK = 1.4;
const RUN = WALK * 2.2;
const RISE = 0.1778;
const TREAD = 0.3048;
const UP = Math.PI / 2;
const DOWN = -Math.PI / 2;
/** From the ankle to the heel, and from the ball of the foot to the toes' tip (m). */
const HEEL = 0.05;
const TOES = 0.07;

let clips: GaitClipSet;

beforeAll(() => {
  clips = decodeGaitClips(JSON.parse(readFileSync("static/animations/gait/gait-clips.json", "utf8")));
});

type Side = "left" | "right";
const SIDES: Side[] = ["left", "right"];

interface Seen {
  x: number;
  /** How high the body is drawn. */
  y: number;
  speed: number;
  hips: number;
  /** Each foot's middle, its sole and the points under its heel, ball and toes. */
  middle: Record<Side, Vector3>;
  sole: Record<Side, number>;
  under: Record<Side, Vector3[]>;
}

/** A body on the site, driven and drawn as the scene does it; at eye level where it has a way to face, whichever way it goes. */
async function climber(raised: ReturnType<typeof stair>, { at = { x: -1, y: 0, z: 0 }, yaw = UP, size = 1, faces }: { at?: { x: number; y: number; z: number }; yaw?: number; size?: number; faces?: number } = {}) {
  const { footing, centre, feet, step, player } = await testSite(raised, { at });
  const { root, bone } = gaitTestBody(clips, size);
  const host = new Group();
  host.add(root);
  root.updateMatrixWorld(true);
  const points = (side: "Left" | "Right") => {
    const ankle = bone(`${side}Foot`);
    const toe = bone(`${side}ToeBase`);
    const place = (b: Bone) => b.getWorldPosition(new Vector3());
    const local = (b: Bone, p: Vector3) => b.worldToLocal(p);
    const a = place(ankle);
    const t = place(toe);
    return [
      { on: ankle, at: local(ankle, new Vector3(a.x, 0, a.z - HEEL * size)) },
      { on: toe, at: local(toe, new Vector3(t.x, 0, t.z)) },
      { on: toe, at: local(toe, new Vector3(t.x, 0, t.z + TOES * size)) },
    ];
  };
  const soles = { left: points("Left"), right: points("Right") };
  const rest = { ankle: bone("LeftFoot").getWorldPosition(new Vector3()).y, toe: bone("LeftToeBase").getWorldPosition(new Vector3()).y };

  const walker = new GaitWalker();
  walker.use(clips);
  walker.mount(host);
  walker.driver.attach(root);
  const body = new SiteWalkBody(yaw);
  const moves = new BodyMoves(clips.moves);
  let ground = 0;
  const seen: Seen[] = [];
  const frame = (want: number, heading: number) => {
    const doing = moves.step({
      dt: DT,
      grounded: true,
      speed: ground,
      rise: 0,
      wantsMove: want > 0,
      sprinting: want > WALK * 1.05,
      jump: false,
      crouch: false,
      roll: false,
      room: () => true,
      wantX: Math.sin(heading) * want,
      wantZ: Math.cos(heading) * want,
      yaw: body.yaw,
      feet: footing.stepsAbout ? null : walker,
    });
    const pace = doing.move ? want : footing.pace(want, WALK);
    const out = body.step({
      wantX: Math.sin(heading) * pace,
      wantZ: Math.cos(heading) * pace,
      walkSpeed: WALK,
      dt: DT,
      planStop: (speed) => walker.planStop(speed),
      eyeLevel: faces !== undefined,
      cameraYaw: faces ?? 0,
      turnRoom: (way, speed) => walker.turnRoom(way, speed),
      drive: doing.drive,
      planted: doing.planted,
      turn: doing.turn,
    });
    const from = feet();
    footing.move({ x: out.moveX, y: 0, z: out.moveZ }, DT, centre, false, body.yaw);
    step();
    const p = feet();
    ground = Math.hypot(p.x - from.x, p.z - from.z) / DT;
    walker.put(DT, {
      x: p.x,
      groundY: p.y + footing.drawn,
      z: p.z,
      yaw: body.yaw,
      stopping: out.stopping,
      move: doing.move,
      stairs: footing.stairs,
      floorAt: footing.stepsAbout ? footing.floorUnder : undefined,
    });
    walker.driver.update(DT);
    host.updateMatrixWorld(true);
    const of = (name: string) => bone(name).getWorldPosition(new Vector3());
    const put = {} as Pick<Seen, "middle" | "sole" | "under">;
    put.middle = { left: of("LeftFoot").lerp(of("LeftToeBase"), 0.5), right: of("RightFoot").lerp(of("RightToeBase"), 0.5) };
    put.sole = {
      left: Math.min(of("LeftFoot").y - rest.ankle, of("LeftToeBase").y - rest.toe),
      right: Math.min(of("RightFoot").y - rest.ankle, of("RightToeBase").y - rest.toe),
    };
    put.under = {
      left: soles.left.map((s) => s.on.localToWorld(s.at.clone())),
      right: soles.right.map((s) => s.on.localToWorld(s.at.clone())),
    };
    seen.push({ x: p.x, y: p.y + footing.drawn, speed: ground, hips: of("Hips").y, ...put });
  };
  const go = (seconds: number, want: number, heading = yaw): Seen[] => {
    const start = seen.length;
    for (let i = 0; i < Math.round(seconds / DT); i++) frame(want, heading);
    return seen.slice(start);
  };
  go(0.3, 0);
  return { go, seen, feet, player, body };
}

/** The floor of a stair whose edges are at 1, 1 + tread and on. */
const floorOf = (rise: number, tread: number) => (x: number) => (x < 1 ? 0 : rise * Math.min(COUNT, Math.floor((x - 1) / tread) + 1));

interface Stand {
  side: Side;
  from: number;
  frames: Seen[];
  x: number;
  y: number;
}

/** Each stretch a foot stays where it is. */
function stands(frames: Seen[], least = 6): Stand[] {
  const all: Stand[] = [];
  for (const side of SIDES) {
    let start = 0;
    const end = (i: number) => {
      const run = frames.slice(start, i);
      if (run.length >= least) all.push({ side, from: start, frames: run, x: mean(run.map((f) => f.middle[side].x)), y: mean(run.map((f) => f.sole[side])) });
      start = i;
    };
    for (let i = 1; i < frames.length; i++) {
      const moved = frames[i]!.middle[side].distanceTo(frames[i - 1]!.middle[side]) / DT;
      if (moved > 0.12) end(i);
    }
    end(frames.length);
  }
  return all.sort((a, b) => a.from - b.from);
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const most = (xs: number[]) => xs.reduce((a, b) => Math.max(a, Math.abs(b)), 0);

/** How far any part of a foot is inside a step, the shorter way out of it. On the flat before and past them, a centimetre less: a slow walk's own toes go nearly three down. */
function inside(frames: Seen[], rise: number, tread: number): number {
  const floor = floorOf(rise, tread);
  let worst = 0;
  for (const f of frames)
    for (const side of SIDES)
      for (const p of f.under[side]) {
        const deep = floor(p.x) - p.y;
        if (deep <= 0) continue;
        const flat = p.x < 1 || p.x > 1 + (COUNT - 1) * tread + 0.05;
        worst = Math.max(worst, flat ? deep - 0.01 : Math.min(deep, (p.x - 1) % tread));
      }
  return worst;
}

/** How far off the floor the feet are, by whichever part of either is nearest to it. By an edge, that is either floor. */
function offFloor(f: Seen, rise: number, tread: number): number {
  const floor = floorOf(rise, tread);
  return Math.min(...SIDES.flatMap((side) => f.under[side].flatMap((p) => [-0.04, 0, 0.04].map((off) => Math.abs(p.y - floor(p.x + off))))));
}

/** How far each foot is tipped, heel over ball, going straight on (degrees). */
function tipped(frames: Seen[]): number[][] {
  const way = Math.sign(frames.at(-1)!.x - frames[0]!.x);
  return SIDES.map((side) =>
    frames.map((f) => {
      const [heel, ball] = f.under[side];
      return (Math.atan2(heel!.y - ball!.y, (ball!.x - heel!.x) * way) * 180) / Math.PI;
    }),
  );
}

const STAIRS: [rise: number, tread: number][] = [
  [RISE, TREAD],
  [0.15, 0.3],
  [0.2, 0.28],
];

describe("site walk climb", () => {
  it.each([
    ["walking", WALK, 1, RISE, TREAD],
    ["walking, small", WALK, 0.9, RISE, TREAD],
    ["walking, shallow", WALK, 1, 0.15, 0.3],
    ["walking, steep", WALK, 1, 0.2, 0.28],
    ["running", RUN, 1, RISE, TREAD],
    ["running, small", RUN, 0.9, RISE, TREAD],
  ])("puts one foot on every step, one after the other, %s", async (_, speed, size, rise, tread) => {
    const { go } = await climber(stair(rise, tread), { size });
    const frames = go(8, speed);
    const floor = floorOf(rise, tread);
    const on = stands(frames, 4).filter((s) => s.x > 1 && s.x < 1 + (COUNT - 1) * tread);
    const steps = on.map((s) => Math.floor((s.x - 1) / tread));
    expect(steps).toEqual([0, 1, 2, 3, 4]);
    for (const [i, s] of on.entries()) {
      expect(i === 0 || s.side !== on[i - 1]!.side).toBe(true);
      expect(Math.abs(s.x - (1 + (steps[i]! + 0.5) * tread))).toBeLessThan(0.05);
      expect(Math.abs(s.y - floor(s.x))).toBeLessThan(0.015);
      const xs = s.frames.map((f) => f.middle[s.side].x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.03);
    }
  });

  it.each([
    ["walking", WALK, STAIRS[0]!],
    ["walking, shallow", WALK, STAIRS[1]!],
    ["walking, steep", WALK, STAIRS[2]!],
    ["running", RUN, STAIRS[0]!],
  ])("keeps its feet out of the steps, %s", async (_, speed, [rise, tread]) => {
    const { go } = await climber(stair(rise, tread));
    expect(inside(go(8, speed), rise, tread)).toBeLessThan(0.02);
  });

  it("slows to the pace of a person on stairs, and walks on at the top", async () => {
    const { go } = await climber(stair(RISE, TREAD));
    const frames = go(8, WALK);
    const mid = frames.filter((f) => f.x > 1.2 && f.x < 2.2).map((f) => f.speed);
    expect(Math.min(...mid)).toBeGreaterThan(0.5);
    expect(Math.max(...mid)).toBeLessThan(0.75);
    expect(frames.at(-1)!.speed).toBeCloseTo(WALK, 1);
    expect(frames.at(-1)!.y).toBeCloseTo(RISE * COUNT, 2);
    const change = frames.slice(1).map((f, i) => (f.speed - frames[i]!.speed) / DT);
    expect(most(change.slice(20))).toBeLessThan(6);
  });

  describe.each([
    ["backwards", Math.PI],
    ["to the left", -Math.PI / 2],
    ["to the right", Math.PI / 2],
  ])("slows to it all the same at eye level, going %s", (_, off) => {
    it.each([
      ["walking up", WALK, true, 0.75],
      ["walking down", WALK, false, 0.75],
      ["running up", RUN, true, 1.15],
      ["running down", RUN, false, 1.15],
    ])("%s", async (_, speed, up, fastest) => {
      const way = up ? UP : DOWN;
      const { go } = await climber(stair(RISE, TREAD), { ...(up ? {} : { at: { x: 1 + COUNT * TREAD + 2, y: RISE * COUNT, z: 0 } }), yaw: way, faces: way + off });
      const frames = go(8, speed);
      const mid = frames.filter((f) => f.x > 1.2 && f.x < 2.2).map((f) => f.speed);
      expect(Math.min(...mid)).toBeGreaterThan(0.5);
      expect(Math.max(...mid)).toBeLessThan(fastest);
      expect(frames.at(-1)!.y).toBeCloseTo(up ? RISE * COUNT : 0, 2);
      expect(frames.at(-1)!.speed).toBeCloseTo(speed, 1);
    });
  });

  it("rises evenly, its hips as steady as a climber's", async () => {
    const { go } = await climber(stair(RISE, TREAD));
    const frames = go(8, WALK);
    const mid = frames.filter((f) => f.x > 1 + TREAD && f.x < 1 + (COUNT - 2) * TREAD);
    const line = (x: number) => RISE * ((x - 1) / TREAD + 0.5);
    expect(most(mid.map((f) => f.y - line(f.x)))).toBeLessThan(0.02);
    const bob = mid.map((f) => f.hips - line(f.x));
    expect(Math.max(...bob) - Math.min(...bob)).toBeLessThan(0.12);
    const jumps = frames.slice(1).map((f, i) => f.hips - frames[i]!.hips);
    expect(most(jumps)).toBeLessThan(0.02);
    expect(Math.min(...jumps)).toBeGreaterThan(-0.01);
  });

  it.each([1.4, 1.55, 1.7, 1.85, 2, 2.15, 2.3])("let go of on the way up after %f s, stands with both feet on one step, then goes on", async (after) => {
    const { go } = await climber(stair(RISE, TREAD));
    go(after + 1.2, WALK);
    const stopped = go(2, 0);
    const end = stopped.at(-1)!;
    const floor = floorOf(RISE, TREAD);
    const moving = stopped.filter((f) => f.speed > 0.01).length * DT;
    expect(moving).toBeLessThan(1.2);
    if (end.x > 1 && end.x < 1 + (COUNT - 1) * TREAD) {
      const step = Math.floor((end.x - 1) / TREAD);
      for (const side of SIDES) {
        expect(Math.floor((end.middle[side].x - 1) / TREAD)).toBe(step);
        expect(Math.abs(end.sole[side] - floor(end.middle[side].x))).toBeLessThan(0.006);
        for (const p of end.under[side]) expect(Math.floor((p.x - 1) / TREAD)).toBe(step);
      }
    }
    expect(inside(stopped, RISE, TREAD)).toBeLessThan(0.02);
    const on = go(7, WALK);
    expect(inside(on, RISE, TREAD)).toBeLessThan(0.03);
    expect(on.at(-1)!.y).toBeCloseTo(RISE * COUNT, 2);
    const left = stands(on, 4).filter((s) => s.x > end.x + TREAD && s.x < 1 + (COUNT - 1) * TREAD);
    for (const s of left) {
      expect(Math.abs(s.x - (1 + (Math.floor((s.x - 1) / TREAD) + 0.5) * TREAD))).toBeLessThan(0.06);
      expect(Math.abs(s.y - floor(s.x))).toBeLessThan(0.015);
    }
  });

  it.each([
    ["walking", WALK],
    ["running", RUN],
  ])("comes down with its feet on the steps, %s", async (_, speed) => {
    const { go } = await climber(stair(RISE, TREAD), { at: { x: 1 + COUNT * TREAD + 2, y: RISE * COUNT, z: 0 }, yaw: DOWN });
    const frames = go(8, speed);
    const floor = floorOf(RISE, TREAD);
    const on = stands(frames, 4).filter((s) => s.x > 1 + 0.05 && s.x < 1 + (COUNT - 1) * TREAD);
    const steps = on.map((s) => Math.floor((s.x - 1) / TREAD));
    expect(new Set(steps).size).toBe(5);
    for (const s of on) expect(Math.abs(s.y - floor(s.x))).toBeLessThan(0.02);
    expect(frames.at(-1)!.y).toBeCloseTo(0, 2);
  });

  it("walks over a kerb and a deep platform at its own pace", async () => {
    for (const raised of [[block(1, 30, 0.15)], [block(1, 2, 0.15), block(2, 30, 0.3)]]) {
      const { go } = await climber(raised);
      const frames = go(3.5, WALK).slice(40);
      expect(Math.min(...frames.map((f) => f.speed))).toBeGreaterThan(WALK * 0.9);
    }
  });

  /** Steps too deep to be stairs: terraces, each with room for a stride or more. */
  describe.each([
    ["deep", 0.21, 0.8],
    ["deeper", 0.15, 1.2],
  ])("on terraces, %s", (_, rise, tread) => {
    describe.each([
      ["walking up", WALK, true],
      ["running up", RUN, true],
      ["walking down", WALK, false],
      ["running down", RUN, false],
    ] as const)("%s", (_, speed, up) => {
      // Wherever in its stride it comes to them.
      it.each([0, 1, 2, 3, 4, 5, 6, 7])("keeps its feet out of them, from place %i", async (place) => {
        const off = 1 + place * 0.17;
        const { go } = await climber(stair(rise, tread), up ? { at: { x: -off, y: 0, z: 0 } } : { at: { x: 1 + COUNT * tread + off, y: rise * COUNT, z: 0 }, yaw: DOWN });
        const frames = go(up || speed > WALK ? 6 : 7, speed).filter((f) => f.x > 0.3 && f.x < 1 + COUNT * tread);
        expect(inside(frames, rise, tread)).toBeLessThan(0.04);
        // Walking, one of them is always on one.
        if (speed === WALK) expect(Math.max(...frames.map((f) => offFloor(f, rise, tread)))).toBeLessThan(0.07);
        // On the flat a foot tips 9 degrees at most from one frame to the next walking and 14 running, and up to 69 and 93 in all.
        const tips = tipped(frames);
        expect(most(tips.flatMap((foot) => foot.slice(1).map((t, i) => t - foot[i]!)))).toBeLessThan(speed === WALK ? 16 : 22);
        expect(Math.max(...tips.flat())).toBeLessThan(speed === WALK ? 85 : 96);
      });
    });
  });

  it("stands anywhere on the steps with its feet where the floor is", async () => {
    for (let x = 1.05; x < 2; x += 0.11) {
      const { go } = await climber(stair(RISE, TREAD), { at: { x, y: floorOf(RISE, TREAD)(x) + 0.02, z: 0 } });
      const end = go(1, 0).at(-1)!;
      for (const side of SIDES) expect(end.sole[side] - floorOf(RISE, TREAD)(x)).toBeLessThan(0.02);
    }
  });

  describe.each([
    ["walking up, then down", WALK, WALK, true],
    ["running up, then down", RUN, RUN, true],
    ["walking down, then up", WALK, WALK, false],
    ["running down, then up", RUN, RUN, false],
    ["standing, then down", 0, WALK, true],
    ["standing, then up", 0, WALK, false],
  ] as const)("turns back on the steps, %s", (_, before, after, up) => {
    it.each([0, 1, 2, 3, 4, 5])("from place %i", async (place) => {
      const { go, body } = await climber(stair(RISE, TREAD), up ? {} : { at: { x: 1 + COUNT * TREAD + 1, y: RISE * COUNT, z: 0 }, yaw: DOWN });
      const there = up ? 1.35 + place * 0.15 : 2.35 - place * 0.15;
      for (let i = 0; i < 600; i++) {
        const f = go(DT, before || WALK)[0]!;
        if (up ? f.x > there : f.x < there) break;
      }
      if (!before) go(1.2, 0);
      const frames = go(4, after, up ? DOWN : UP);
      expect(Math.abs(body.yaw - (up ? DOWN : UP))).toBeLessThan(0.01);
      // Its feet stay out of the steps, but for a moment, and one of them is on one or about to be.
      expect(inside(frames, RISE, TREAD)).toBeLessThan(0.08);
      expect(frames.filter((f) => inside([f], RISE, TREAD) > 0.04).length * DT).toBeLessThan(0.25);
      expect(Math.max(...frames.map((f) => offFloor(f, RISE, TREAD)))).toBeLessThan(0.09);
      expect(most(frames.slice(1).map((f, i) => f.hips - frames[i]!.hips))).toBeLessThan(0.03);
    });
  });

  it("turns round on the steps without a jump in its hips", async () => {
    const { go, body } = await climber(stair(RISE, TREAD));
    go(2.8, WALK);
    const frames = go(5, WALK, DOWN);
    expect(Math.abs(body.yaw - DOWN)).toBeLessThan(0.01);
    expect(most(frames.slice(1).map((f, i) => f.hips - frames[i]!.hips))).toBeLessThan(0.025);
    expect(frames.at(-1)!.y).toBeCloseTo(0, 2);
  });
});
