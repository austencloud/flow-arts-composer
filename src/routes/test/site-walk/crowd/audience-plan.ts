/**
 * Who is in the audience and where: blankets on the ground along the front,
 * rows of chairs behind them, and everyone else standing, with children beside
 * grown-ups. Pure, so the same site and count always give the same crowd.
 *
 * Rows follow the stage: a row is everywhere in the guest area that is equally
 * far from the stage's edge.
 */

import { distanceToPolyline, insidePolygon } from "#lib/features/flow-fest-sim/domain/flow-fest-jam-layout.js";
import { seededRandom, yawToward, type GuestFigure, type Pt } from "../site-walk-plan";
import { guestFacings } from "../site-walk-guest-poses";

/** One person the crowd can draw, as the list beside their files names them. */
export interface CastMember {
  id: string;
  child: boolean;
  seat: "chair" | "ground" | null;
  /** Metres from the floor to the seat they sit on; 0 for everyone else. */
  seatHeight: number;
}

export interface AudienceFigure extends GuestFigure {
  person: string;
  /** 0 wears their own clothes; a second copy of someone wears other colours. */
  outfit: number;
  seat: "chair" | "ground" | null;
  /** A talker looks at a neighbour rather than at the show. */
  talking: boolean;
}

export interface Chair extends Pt {
  y: number;
  yaw: number;
  seatHeight: number;
}

export interface Blanket extends Pt {
  y: number;
  yaw: number;
  width: number;
  look: number;
}

export interface Audience {
  figures: AudienceFigure[];
  chairs: Chair[];
  blankets: Blanket[];
  capped: boolean;
}

export const AUDIENCE = {
  /** Shares of the crowd, while there is room in front. */
  ground: 0.2,
  chairs: 0.24,
  children: 0.24,
  groundRows: 2,
  chairRows: 3,
  /** The first row sits this far inside the area's edge, so feet and blankets stay behind the line. */
  firstRow: 1.2,
  /** How far in front of them the feet of someone on the ground, with their blanket, and of someone on a chair reach. */
  groundReach: 1.05,
  chairReach: 0.6,
  groundGap: 0.72,
  blanketGap: 0.42,
  groundDepth: 1.25,
  chairGap: 0.74,
  chairDepth: 1.0,
  /** Nobody stands within this much of a seated person's line to the show. */
  viewHalf: 0.9,
  /** From the last chair to the first person standing. */
  behindChairs: 0.85,
  /** How near two people stand, and how near a child keeps to their grown-up. */
  standing: 0.72,
  beside: 0.52,
} as const;

interface Options {
  seed: number;
  facing: Pt | null;
  stage: readonly Pt[] | null;
  keep?: (p: Pt) => boolean;
  floor?: (p: Pt) => number;
}

interface Spot extends Pt {
  away: number;
}

const apart = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/** Deals people out so that two copies of one person are far apart and everyone is used before anyone is used twice. */
function dealer(pool: readonly CastMember[], random: () => number) {
  const used = new Map<string, Pt[]>();
  return (spot: Pt): { member: CastMember; outfit: number } | null => {
    let best: CastMember | null = null;
    let bestScore = -Infinity;
    for (const member of pool) {
      const copies = used.get(member.id) ?? [];
      const nearest = copies.reduce((least, p) => Math.min(least, apart(p, spot)), 30);
      const score = nearest - copies.length * 40 + random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = member;
      }
    }
    if (!best) return null;
    const copies = used.get(best.id) ?? [];
    used.set(best.id, [...copies, { x: spot.x, z: spot.z }]);
    return { member: best, outfit: copies.length };
  };
}

export function placeAudience(area: readonly Pt[], count: number, cast: readonly CastMember[], options: Options): Audience {
  const random = seededRandom(options.seed);
  const ring = [...area];
  const { facing, floor } = options;
  const may = (p: Pt) => insidePolygon(p, ring) && (!options.keep || options.keep(p));
  const stageLine = options.stage && options.stage.length > 2 ? [...options.stage, options.stage[0]!] : null;
  const away = (p: Pt) => (stageLine ? distanceToPolyline(p, stageLine) : facing ? apart(p, facing) : 0);
  const yawAt = (p: Pt, wobble: number) => (facing ? yawToward(p, facing) : 0) + (random() * 2 - 1) * wobble;
  const height = (p: Pt) => (floor ? floor(p) : 0);

  const audience: Audience = { figures: [], chairs: [], blankets: [], capped: false };
  const taken: Pt[] = [];
  const seated = facing ? cast.filter((m) => m.seat === "ground") : [];
  const onChairs = facing ? cast.filter((m) => m.seat === "chair") : [];
  const grown = cast.filter((m) => m.seat === null && !m.child);
  const young = cast.filter((m) => m.seat === null && m.child);
  if (grown.length === 0 || count <= 0) return { ...audience, capped: count > 0 };

  // Every place someone may be, on a fine grid, with how far it is from the stage.
  const STEP = 0.1;
  const xs = area.map((p) => p.x);
  const zs = area.map((p) => p.z);
  const grid: Spot[] = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += STEP)
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += STEP) {
      const p = { x, z };
      if (may(p)) grid.push({ ...p, away: away(p) });
    }
  if (grid.length === 0) return { ...audience, capped: true };
  // The front is where most of the near edge is, not its single nearest corner.
  const sorted = grid.map((p) => p.away).sort((a, b) => a - b);
  const front = sorted[Math.floor(sorted.length * 0.01)]!;

  /** A row's places, from one side to the other as the stage sees it. */
  const row = (distance: number): Spot[] => {
    if (!facing) return [];
    const middle = grid.reduce((sum, p) => ({ x: sum.x + p.x / grid.length, z: sum.z + p.z / grid.length }), { x: 0, z: 0 });
    const ahead = yawToward(facing, middle);
    const side = (p: Pt) => Math.atan2(Math.sin(yawToward(facing, p) - ahead), Math.cos(yawToward(facing, p) - ahead));
    const along = grid.filter((p) => Math.abs(p.away - distance) < STEP * 0.75).map((p) => ({ p, side: side(p) }));
    return along.filter((s) => Math.abs(s.side) < 1.15).sort((a, b) => a.side - b.side).map((s) => s.p);
  };

  /** Whether someone sitting here keeps their feet on this side of the line. */
  const feetIn = (p: Pt, reach: number) => {
    const yaw = facing ? yawToward(p, facing) : 0;
    return insidePolygon({ x: p.x + Math.sin(yaw) * reach, z: p.z + Math.cos(yaw) * reach }, ring);
  };

  // --- blankets along the front
  const wantGround = Math.round(count * AUDIENCE.ground);
  const wantChairs = Math.round(count * AUDIENCE.chairs);
  let line = front + AUDIENCE.firstRow;
  const sitters = dealer(seated, random);
  let onGround = 0;
  let rows = 0;
  while (seated.length > 0 && onGround < wantGround && rows < AUDIENCE.groundRows) {
    const places = row(line).filter((p) => feetIn(p, AUDIENCE.groundReach));
    let last: Pt | null = null;
    let left = 0;
    let group: Spot[] = [];
    const spread = () => {
      if (group.length === 0) return;
      const mid = { x: 0, z: 0 };
      for (const p of group) {
        mid.x += p.x / group.length;
        mid.z += p.z / group.length;
      }
      const yaw = facing ? yawToward(mid, facing) : 0;
      // Under the sitters and out in front of them, where their feet are.
      const centre = { x: mid.x + Math.sin(yaw) * 0.22, z: mid.z + Math.cos(yaw) * 0.22 };
      audience.blankets.push({ ...centre, y: height(mid), yaw: yaw + (random() * 2 - 1) * 0.09, width: (group.length - 1) * AUDIENCE.groundGap + 1.05, look: Math.floor(random() * 1000) });
      group = [];
    };
    for (const place of places) {
      if (onGround >= wantGround) break;
      const gap = left > 0 ? AUDIENCE.groundGap : AUDIENCE.groundGap + AUDIENCE.blanketGap;
      if (last && apart(place, last) < gap) continue;
      if (left === 0) {
        spread();
        left = 2 + Math.floor(random() * 2);
      }
      const dealt = sitters(place);
      if (!dealt) break;
      audience.figures.push({ x: place.x, y: height(place), z: place.z, yaw: yawAt(place, 0.2), person: dealt.member.id, outfit: dealt.outfit, seat: "ground", talking: false });
      taken.push(place);
      group.push(place);
      last = place;
      left -= 1;
      onGround += 1;
    }
    spread();
    rows += 1;
    line += AUDIENCE.groundDepth;
  }

  // --- chairs behind them, with a way through the middle
  let onSeats = 0;
  rows = 0;
  const seatThem = dealer(onChairs, random);
  while (onChairs.length > 0 && onSeats < wantChairs && rows < AUDIENCE.chairRows) {
    const places = row(line).filter((p) => feetIn(p, AUDIENCE.chairReach));
    const half = places[Math.floor(places.length / 2)];
    let last: Pt | null = null;
    // Every other row starts half a chair along, so heads do not line up.
    const start = (rows % 2) * AUDIENCE.chairGap * 0.5;
    for (const place of places) {
      if (onSeats >= wantChairs) break;
      if (half && apart(place, half) < 0.55) continue;
      if (last ? apart(place, last) < AUDIENCE.chairGap : apart(place, places[0]!) < start) continue;
      last = place;
      const dealt = seatThem(place);
      if (!dealt) break;
      const yaw = yawAt(place, 0.05);
      const y = height(place);
      audience.figures.push({ x: place.x, y, z: place.z, yaw, person: dealt.member.id, outfit: dealt.outfit, seat: "chair", talking: false });
      audience.chairs.push({ x: place.x, y, z: place.z, yaw, seatHeight: dealt.member.seatHeight });
      taken.push(place);
      onSeats += 1;
    }
    rows += 1;
    line += AUDIENCE.chairDepth;
  }

  // --- everyone else stands, closest together where the view is best
  const standFrom = onSeats > 0 ? line - AUDIENCE.chairDepth + AUDIENCE.behindChairs : onGround > 0 ? line - AUDIENCE.groundDepth + 1 : 0;
  const wantStanding = count - audience.figures.length;
  // Beside the seats is fine, between a seated person and the show is not.
  const sitting = [...taken];
  const inTheWay = (p: Pt) =>
    sitting.some((s) => {
      const yaw = facing ? yawToward(s, facing) : 0;
      const ahead = (p.x - s.x) * Math.sin(yaw) + (p.z - s.z) * Math.cos(yaw);
      const aside = (p.x - s.x) * Math.cos(yaw) - (p.z - s.z) * Math.sin(yaw);
      return ahead > -0.2 && Math.abs(aside) < AUDIENCE.viewHalf;
    });
  const room = grid.filter((p) => p.away >= standFrom || (sitting.length > 0 && sitting.every((t) => apart(t, p) > 1.3) && !inTheWay(p)));
  const depth = Math.max(1, sorted[sorted.length - 1]! - standFrom);
  const wantYoung = young.length > 0 ? Math.round(Math.max(0, count * AUDIENCE.children - onGround * 0.65)) : 0;
  const standing: { spot: Spot; child: boolean }[] = [];
  const clear = (p: Pt, spacing: number) => taken.every((other) => apart(other, p) >= spacing);
  const grownUps = dealer(grown, random);
  const children = dealer(young, random);
  let childCount = 0;
  for (let tries = wantStanding * 400 + 4000; tries > 0 && room.length > 0 && standing.length < wantStanding; tries--) {
    const spot = room[Math.floor(random() * room.length)]!;
    // The back of the area fills last.
    const back = Math.max(0, spot.away - standFrom) / depth;
    if (tries > wantStanding * 120 && random() < back * 0.75) continue;
    if (!clear(spot, AUDIENCE.standing)) continue;
    taken.push(spot);
    standing.push({ spot, child: false });
    if (childCount < wantYoung && standing.length < wantStanding && facing && random() < 0.62) {
      const yaw = yawToward(spot, facing);
      const side = random() < 0.5 ? 1 : -1;
      const beside = { x: spot.x + Math.cos(yaw) * AUDIENCE.beside * side + Math.sin(yaw) * 0.14, z: spot.z - Math.sin(yaw) * AUDIENCE.beside * side + Math.cos(yaw) * 0.14 };
      const others = taken.filter((p) => p !== spot);
      if (may(beside) && others.every((p) => apart(p, beside) >= AUDIENCE.beside)) {
        const place = { ...beside, away: away(beside) };
        taken.push(place);
        standing.push({ spot: place, child: true });
        childCount += 1;
      }
    }
  }
  const plain = standing.map(({ spot }) => ({ x: spot.x, y: height(spot), z: spot.z, yaw: facing ? yawToward(spot, facing) : 0 }));
  const facings = guestFacings(plain);
  standing.forEach(({ spot, child }, i) => {
    const dealt = (child ? children : grownUps)(spot);
    if (!dealt) return;
    const figure = plain[i]!;
    audience.figures.push({ ...figure, yaw: facings[i]! + (random() * 2 - 1) * 0.16, person: dealt.member.id, outfit: dealt.outfit, seat: null, talking: facings[i] !== figure.yaw });
  });
  audience.capped = audience.figures.length < count;
  return audience;
}
