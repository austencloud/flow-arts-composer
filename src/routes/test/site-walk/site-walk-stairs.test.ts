import { describe, expect, it } from "vitest";
import { block, COUNT, DT, STAND, stair, testSite } from "./site-walk-test-site";
import { BODY } from "./site-walk-footing";

const WALK = 1.4;
const RUN = WALK * 2.2;
const CROUCHED = { halfHeight: 0.3, speed: 0.78 * WALK };

/** A body on the site, driven as the scene drives it. */
async function site(...asked: Parameters<typeof testSite>) {
  const { player, footing, centre, feet, step } = await testSite(...asked);
  const now = () => ({ ...feet(), drawn: feet().y + footing.drawn });
  /** Walks at a steady speed; where the feet were each frame. */
  function walk(seconds: number, vx: number, vz = 0) {
    const path = [now()];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      footing.move({ x: vx * DT, y: 0, z: vz * DT }, DT, centre, false);
      step();
      path.push(now());
    }
    return path;
  }
  /** Off the ground at `up` m/s and back down to it, then on. */
  function hop(up: number, vx: number) {
    const path = [now()];
    let rise = up;
    for (let i = 0; i < 120; i++) {
      const landed = footing.move({ x: vx * DT, y: rise * DT, z: 0 }, DT, centre, true);
      step();
      path.push(now());
      rise -= 9.81 * DT;
      if (landed) return path.concat(walk(0.5, vx));
    }
    return path;
  }
  /** Falls for `seconds`; whether something stopped it. */
  function fall(seconds: number) {
    let rise = 0;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      const landed = footing.move({ x: 0, y: rise * DT, z: 0 }, DT, centre, true);
      step();
      if (landed) return true;
      rise -= 9.81 * DT;
    }
    return false;
  }
  return { walk, hop, fall, feet, player };
}

/** Seconds from one x to another along a path. */
const between = (path: { x: number }[], from: number, to: number) => (path.findIndex((p) => p.x >= to) - path.findIndex((p) => p.x >= from)) * DT;

const STAIRS: [rise: number, tread: number][] = [
  [0.15, 0.3],
  [0.1778, 0.3048],
  [0.2, 0.28],
];

describe("site walk stairs", () => {
  it.each(STAIRS)("walks up %f m steps %f m deep at the pace it walks on the flat", async (rise, tread) => {
    const { walk } = await site(stair(rise, tread));
    const path = walk(5, WALK);
    const top = 1 + (COUNT - 1) * tread;
    expect(path.at(-1)!.y).toBeCloseTo(rise * COUNT, 2);
    expect(between(path, 0.6, top)).toBeLessThan(((top - 0.6) / WALK) * 1.05);
  });

  it("never stalls at an edge on the way up", async () => {
    const { walk } = await site(stair(0.1778, 0.3048));
    const path = walk(2, WALK);
    const slowest = Math.min(...path.slice(1).map((p, i) => (p.x - path[i]!.x) / DT));
    expect(slowest).toBeGreaterThan(WALK * 0.9);
  });

  it.each([
    ["running", RUN, STAND],
    ["crouched", CROUCHED.speed, CROUCHED.halfHeight],
  ])("goes up them %s too", async (_, speed, halfHeight) => {
    for (const [rise, tread] of STAIRS) {
      const { walk } = await site(stair(rise, tread), { halfHeight });
      const path = walk(5, speed);
      const top = 1 + (COUNT - 1) * tread;
      expect(path.at(-1)!.y).toBeCloseTo(rise * COUNT, 2);
      expect(between(path, 0.6, top)).toBeLessThan(((top - 0.6) / speed) * 1.05);
    }
  });

  it.each([0.02, 0.05, 0.1, 0.24])("takes a kerb %f m high in its stride", async (height) => {
    const { walk } = await site([block(1, 30, height)]);
    const path = walk(3, WALK);
    expect(path.at(-1)!.y).toBeCloseTo(height, 2);
    expect(between(path, 0.5, 1.5)).toBeLessThan((1 / WALK) * 1.05);
  });

  it.each([
    ["walking up", WALK, 0],
    ["running up", RUN, 0],
    ["walking down", -WALK, 4],
    ["running down", -RUN, 4],
  ])("is drawn %s on the steps' own line, in an even rise and not in jumps", async (_, speed, x) => {
    const rise = 0.1778;
    const tread = 0.3048;
    const { walk } = await site(stair(rise, tread), { at: { x, y: x ? rise * COUNT : 0, z: 0 } });
    walk(0.1, 0);
    const path = walk(3.5, speed);
    const even = (Math.abs(speed) * DT * rise) / tread;
    const rises = path.slice(1).map((p, i) => Math.sign(speed) * (p.drawn - path[i]!.drawn));
    const line = path.filter((p) => p.x > 1.5 && p.x < 2.3).map((p) => p.drawn - rise * ((p.x - 1) / tread + 0.5));
    expect(Math.max(...rises)).toBeLessThan(even * 1.6);
    expect(Math.min(...rises)).toBeGreaterThan(-0.001);
    expect(Math.max(...line.map(Math.abs))).toBeLessThan(0.05);
    expect(path.at(-1)!.drawn).toBeCloseTo(path.at(-1)!.x > 2 ? rise * COUNT : 0, 2);
  });

  it("is drawn with its feet on the floor wherever it stops", async () => {
    const rise = 0.1778;
    const tread = 0.3048;
    for (let stop = 0.4; stop < 1.6; stop += 0.05) {
      const { walk } = await site(stair(rise, tread));
      const at = walk(stop, WALK).concat(walk(1, 0)).at(-1)!;
      const floor = at.x < 1 ? 0 : rise * Math.min(COUNT, Math.floor((at.x - 1) / tread) + 1);
      expect(at.drawn - floor).toBeLessThan(0.005);
      expect(floor - at.drawn).toBeLessThan(0.005);
    }
  });

  it.each([0.12, 0.3, 0.6])("keeps its feet on a slope of %f, up and down", async (ramp) => {
    const up = await site([], { ramp });
    const path = up.walk(4, WALK);
    const down = up.walk(3, -WALK);
    const on = [...path, ...down].filter((p) => p.x > 1.5);
    const off = on.map((p) => p.y - (p.x - 1) * ramp);
    const drawnOff = on.map((p) => p.drawn - p.y);
    expect(Math.max(...off.map(Math.abs))).toBeLessThan(0.01);
    expect(Math.max(...drawnOff.map(Math.abs))).toBeLessThan(0.001);
  });

  it("goes up alongside a wall", async () => {
    const { walk } = await site([...stair(0.1778, 0.3048), block(0, 30, 3, 0.33, 2)]);
    const path = walk(4, WALK);
    expect(path.at(-1)!.y).toBeCloseTo(0.1778 * COUNT, 2);
    expect(between(path, 0.6, 2.5)).toBeLessThan((1.9 / WALK) * 1.05);
    const { walk: into } = await site([...stair(0.1778, 0.3048), block(0, 30, 3, 0.33, 2)]);
    const pushed = into(4, WALK, 0.3);
    expect(pushed.at(-1)!.y).toBeCloseTo(0.1778 * COUNT, 2);
    expect(between(pushed, 0.6, 2.5)).toBeLessThan((1.9 / WALK) * 1.15);
  });

  it("is drawn without a jump where it leaves the ground and where it comes back to it", async () => {
    for (let x = 0.6; x < 1.4; x += 0.03) {
      const { walk, hop } = await site(stair(0.1778, 0.3048));
      const path = walk((x + 0.001) / WALK, WALK).concat(hop(2.4, WALK));
      const moved = path.slice(1).map((p, i) => Math.abs(p.drawn - path[i]!.drawn));
      expect(Math.max(...moved)).toBeLessThan(0.07);
      expect(path.length).toBeGreaterThan(20);
    }
  });

  it("walks off a ledge too high to step down and falls", async () => {
    const { walk, player, feet } = await site([block(-3, 1, 0.6)], { at: { x: 0, y: 0.6, z: 0 } });
    walk(0.1, 0);
    const path = walk(1.5, WALK);
    expect(player.isGrounded).toBe(false);
    expect(feet().y).toBeGreaterThan(0.2);
    expect(path.at(-1)!.x).toBeGreaterThan(1.5);
  });

  it("goes up at a slant", async () => {
    const { walk } = await site(stair(0.1778, 0.3048));
    const path = walk(4, WALK * Math.SQRT1_2, WALK * Math.SQRT1_2);
    expect(path.at(-1)!.y).toBeCloseTo(0.1778 * COUNT, 2);
    expect(between(path, 0.6, 2.5)).toBeLessThan((1.9 / (WALK * Math.SQRT1_2)) * 1.1);
  });

  it("comes down them on its feet, never up and never off the ground", async () => {
    const { walk, player } = await site(stair(0.1778, 0.3048), { at: { x: 4, y: 0.1778 * COUNT, z: 0 } });
    walk(0.1, 0);
    expect(player.isGrounded).toBe(true);
    const path = walk(4, -WALK);
    const ys = path.map((p) => p.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeLessThan(0.001);
    expect(ys.at(-1)!).toBeCloseTo(0, 2);
    expect(player.isGrounded).toBe(true);
  });

  it.each([0.3, 0.5, 1.2])("stops at a wall %f m high", async (height) => {
    const { walk } = await site([block(1, 30, height)]);
    const path = walk(4, WALK);
    expect(path.at(-1)!.y).toBeLessThan(0.02);
    expect(path.at(-1)!.x).toBeLessThan(1 - BODY.radius + 0.02);
  });

  it("does not step up where there is no room overhead", async () => {
    const { walk } = await site([block(1, 30, 0.1778)], { roof: 1.8 });
    const path = walk(3, WALK);
    expect(path.at(-1)!.y).toBeLessThan(0.1);
    expect(path.at(-1)!.x).toBeLessThan(1);
  });

  it("keeps to the flat within a millimetre", async () => {
    const { walk } = await site([]);
    const ys = walk(3, RUN).slice(5).map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.001);
    expect(Math.abs(ys.at(-1)!)).toBeLessThan(0.005);
  });

  it("is stopped by the edge it falls to", async () => {
    const { fall, feet, walk } = await site([block(-3, 3, 0.2)], { at: { x: 3.1, y: 2, z: 0 } });
    expect(fall(2)).toBe(true);
    walk(0.2, 0);
    expect(feet().y).toBeGreaterThan(0.15);
    expect(feet().y).toBeLessThan(0.2);
  });

  it("is stopped by the floor it falls to, with its feet on it", async () => {
    const { fall, feet } = await site([block(-3, 3, 0.5)], { at: { x: 0, y: 2, z: 0 } });
    expect(fall(2)).toBe(true);
    expect(feet().y).toBeCloseTo(0.5, 2);
  });
});
