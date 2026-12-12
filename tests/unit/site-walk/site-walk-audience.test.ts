import { describe, expect, it } from "vitest";
import { placeAudience, type CastMember } from "../../../src/routes/test/site-walk/crowd/audience-plan";
import { readCast } from "../../../src/routes/test/site-walk/crowd/crowd-cast";
import { CLOTH, hueOf, redress, turned } from "../../../src/routes/test/site-walk/crowd/crowd-outfits";
import { Color } from "three";

// A made-up yard: 18 m wide, 11 m deep, with the stage beyond its low-z edge.
const AREA = [
  { x: -9, z: 0 },
  { x: 9, z: 0 },
  { x: 9, z: 11 },
  { x: -9, z: 11 },
];
const STAGE = [
  { x: -4, z: -10 },
  { x: 4, z: -10 },
  { x: 4, z: -4 },
  { x: -4, z: -4 },
];
const SHOW = { x: 0, z: -7 };

const many = (letter: string, count: number, seat: CastMember["seat"], child: boolean): CastMember[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${letter}${i}`, child, seat, seatHeight: seat === "chair" ? 0.4 + i * 0.01 : 0 }));
const CAST = [...many("chair", 8, "chair", false), ...many("floor", 8, "ground", true), ...many("grown", 12, null, false), ...many("kid", 6, null, true)];
const place = (count: number, more: Partial<Parameters<typeof placeAudience>[3]> = {}) => placeAudience(AREA, count, CAST, { seed: 4, facing: SHOW, stage: STAGE, ...more });
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("site walk audience", () => {
  it.each([40, 80, 150])("seats and stands all %i without anyone inside anyone else", (count) => {
    const { figures, capped } = place(count);
    expect(figures).toHaveLength(count);
    expect(capped).toBe(false);
    for (const [i, a] of figures.entries()) for (const b of figures.slice(i + 1)) expect(gap(a, b)).toBeGreaterThan(0.5);
  });

  it("puts blankets in front, chairs behind them and nobody standing in front of a sitter", () => {
    const { figures, chairs, blankets } = place(80);
    const depth = (seat: string | null) => figures.filter((f) => f.seat === seat).map((f) => f.z);
    expect(depth("ground").length).toBeGreaterThan(8);
    expect(depth("chair").length).toBeGreaterThan(12);
    expect(chairs).toHaveLength(depth("chair").length);
    expect(blankets.length).toBeGreaterThan(2);
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    expect(mean(depth("ground"))).toBeLessThan(mean(depth("chair")));
    expect(mean(depth("chair"))).toBeLessThan(mean(depth(null)));
    const seated = figures.filter((f) => f.seat !== null);
    for (const f of figures.filter((g) => g.seat === null)) for (const s of seated) if (Math.abs(s.x - f.x) < 0.4) expect(f.z).toBeGreaterThan(s.z);
  });

  it("keeps blankets behind the line at the front", () => {
    for (const count of [40, 80, 200]) for (const blanket of place(count).blankets) expect(blanket.z + 0.75 * Math.cos(blanket.yaw)).toBeGreaterThan(-0.05);
  });

  it("gives each chair the height its sitter was made for, under them", () => {
    const { figures, chairs } = place(80);
    const sitters = figures.filter((f) => f.seat === "chair");
    chairs.forEach((chair, i) => {
      expect(gap(chair, sitters[i]!)).toBe(0);
      expect(chair.seatHeight).toBe(CAST.find((m) => m.id === sitters[i]!.person)!.seatHeight);
    });
  });

  it("uses everyone before anyone twice, and dresses a second copy differently", () => {
    const standing = place(80).figures.filter((f) => f.seat === null && f.person.startsWith("grown"));
    expect(new Set(standing.map((f) => f.person)).size).toBe(12);
    const seen = new Set(standing.map((f) => `${f.person}/${f.outfit}`));
    expect(seen.size).toBe(standing.length);
  });

  it("keeps children beside a grown-up", () => {
    const { figures } = place(80);
    const grown = figures.filter((f) => f.person.startsWith("grown"));
    const kids = figures.filter((f) => f.person.startsWith("kid"));
    expect(kids.length).toBeGreaterThan(2);
    for (const kid of kids) expect(Math.min(...grown.map((g) => gap(g, kid)))).toBeLessThan(0.7);
  });

  it("is the same crowd every time, stays where it may stand and follows the floor", () => {
    const keep = (p: { x: number; z: number }) => gap(p, { x: 0, z: 6 }) > 1.1;
    const once = place(80, { keep, floor: (p) => p.x * 0.1 });
    expect(place(80, { keep, floor: (p) => p.x * 0.1 })).toEqual(once);
    for (const f of once.figures) {
      expect(keep(f)).toBe(true);
      expect(f.y).toBeCloseTo(f.x * 0.1, 6);
    }
  });

  it("says when not everyone fits, and makes nobody up without a cast", () => {
    expect(place(900).capped).toBe(true);
    expect(placeAudience(AREA, 40, [], { seed: 1, facing: SHOW, stage: STAGE })).toMatchObject({ figures: [], chairs: [], blankets: [] });
    expect(place(0)).toMatchObject({ figures: [], capped: false });
  });

  it("keeps only usable people from a list on disk", () => {
    const good = { id: "a1", child: true, seat: "ground", seatHeight: 0 };
    expect(readCast({ people: [good, { id: "", child: true, seat: null }, { id: "b", child: 1, seat: null }, { id: "c", child: false, seat: "roof" }, null] })).toEqual([good]);
    for (const bad of [null, [], { people: "x" }]) expect(readCast(bad)).toEqual([]);
  });

  it("changes a second copy's clothes and never the first's", () => {
    const dress = { top: [0.2, 0.02, 0.03], bottom: [0.03, 0.05, 0.1], hat: null, scarf: null, pattern: false, denim: true } as const;
    const wear = { ...dress, top: [...dress.top], bottom: [...dress.bottom] } as unknown as Parameters<typeof redress>[0];
    expect(redress(wear, 0, 7).every((g) => g[3] === 0)).toBe(true);
    const [top, bottom, hat] = redress(wear, 1, 7);
    expect(top![3]).toBe(1);
    expect(bottom!.slice(0, 2)).toEqual([1, 0]);
    expect(hat![3]).toBe(0);
  });

  it("dresses grown-ups' second copies mostly dark and children's mostly bright", () => {
    const base = { top: [0.6, 0.6, 0.6], bottom: [0.03, 0.05, 0.1], hat: null, scarf: null, pattern: false, denim: false };
    const share = (child: boolean) => {
      let dark = 0;
      for (let outfit = 1; outfit <= 48; outfit++) {
        const [top] = redress({ ...base, child } as unknown as Parameters<typeof redress>[0], outfit, 3);
        if (0.6 * (0.2126 * top![0] + 0.7152 * top![1] + 0.0722 * top![2]) < 0.12) dark++;
      }
      return dark / 48;
    };
    expect(share(false)).toBeGreaterThan(0.6);
    expect(share(true)).toBeLessThan(0.4);
  });

  it("turns a check only into colours such cloth comes in", () => {
    const red = new Color("#a32620");
    const plaid = { top: [red.r, red.g, red.b], bottom: [0.03, 0.05, 0.1], hat: null, scarf: null, pattern: true, denim: false };
    const hues = CLOTH.map((hex) => new Color(hex)).map((c) => hueOf([c.r, c.g, c.b]));
    for (let outfit = 1; outfit <= 12; outfit++) {
      const [top] = redress(plaid as unknown as Parameters<typeof redress>[0], outfit, 5);
      expect(top![3]).toBe(-1);
      const out = turned(plaid.top, top!);
      const hue = hueOf(out);
      const near = Math.min(...hues.map((h) => Math.abs(Math.atan2(Math.sin(hue - h), Math.cos(hue - h)))));
      expect(near).toBeLessThan(0.05);
    }
  });
});
