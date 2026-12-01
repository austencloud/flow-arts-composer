/**
 * Stairs, as the walker meets them: which of the floor's edges on its way are
 * a flight of them, where in it the body is, how high that is and how fast
 * people go there.
 */

/** A step in the floor along the way: how far ahead of the body (m), and how much higher the floor is past it. */
export interface Edge {
  at: number;
  step: number;
}

/** A flight of stairs along the body's way. */
export interface Flight {
  /** How deep the step it is on, or comes to, is (m), and how much higher the next one is: down, less than nothing. */
  tread: number;
  rise: number;
  /** How far the body is past the middle of the step it is on (m). Before the first, that is as deep as they are, and so is the floor past the last. */
  past: number;
  /** How far it has to go to where they begin, the middle of that, a step deep of floor before the first edge (m). */
  before: number;
  /** How much it is on the stairs, 0 to 1. */
  on: number;
  /** How far it has to go to where they end, half a step past the last edge (m); endless while there are more than it sees. */
  left: number;
  edges: readonly Edge[];
}

/** What counts as a step of a flight: how high and how deep (m). Anything else is a kerb or a platform. */
const STEP_LEAST = 0.08;
const STEP_MOST = 0.26;
const TREAD_LEAST = 0.18;
const TREAD_MOST = 0.5;
/** How long people take over a step: walking up, walking down, running (s). */
const UP_SECONDS = 0.5;
const DOWN_SECONDS = 0.46;
const RUN_SECONDS = 0.3;
/** They come down to that a step before the stairs begin, over so long at the speed they have (s), at least (m) and at most. */
const SLOWS = 0.75;
const SLOWS_LEAST = 0.8;
const SLOWS_MOST = 1.5;

/** It climbs from so many steps' depth before they begin, all of it one later, until that far past the last edge. */
const FROM = 1.3;
/** Past them it comes back to its own speed over so far (m). */
const PICKS_UP = 0.6;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** The runs of edges that are flights: two or more steps the same way, each a step deep from the last. */
function runs(edges: readonly Edge[]): Edge[][] {
  const all: Edge[][] = [];
  let run: Edge[] = [];
  for (const edge of edges) {
    const high = Math.abs(edge.step);
    const last = run.at(-1);
    const follows = last && edge.step * last.step > 0 && edge.at - last.at >= TREAD_LEAST && edge.at - last.at <= TREAD_MOST;
    if (run.length > 1 && !follows) all.push(run);
    if (high < STEP_LEAST || high > STEP_MOST) run = [];
    else if (follows) run.push(edge);
    else run = [edge];
  }
  if (run.length > 1) all.push(run);
  return all;
}

/** The flight the body is on or comes to first, from the edges along its way; it sees as far as `seen` (m). */
export function flightOf(edges: readonly Edge[], seen = Infinity): Flight | null {
  for (const run of runs(edges)) {
    const made = flight(run, seen);
    if (made.left > -PICKS_UP) return made;
  }
  return null;
}

function flight(run: Edge[], seen: number): Flight {
  const count = run.length;
  // The step the body is on lies between this edge and the next.
  const next = run.findIndex((edge) => edge.at > 0);
  const k = next === -1 ? count : next;
  const from = clamp(k - 1, 0, count - 2);
  const tread = run[from + 1]!.at - run[from]!.at;
  const start = k === 0 ? run[0]!.at - tread : run[k - 1]!.at;
  const end = run.at(-1)!;
  const past = clamp(-start - tread / 2, -tread / 2, tread / 2);
  const before = run[0]!.at - tread / 2;
  const more = end.at + TREAD_MOST > seen;
  return {
    tread,
    rise: run[clamp(past < 0 ? k - 1 : k, 0, count - 1)]!.step,
    past,
    before,
    on: clamp(FROM - before / tread, 0, 1) * (more ? 1 : clamp(1 + end.at / tread, 0, 1)),
    left: more ? Infinity : end.at + tread / 2,
    edges: run,
  };
}

/** How much of an edge's step the stairs' own line has gone up by the time the body is `far` ahead: it goes up evenly, from the middle of one step to the middle of the next. */
export const shareOf = (flight: Flight, edge: Edge, far: number) => clamp((far - edge.at) / flight.tread + 0.5, 0, 1);

/** How long people take over a step of a flight, asked to go `want` (m/s), from a walking speed (s). */
export const secondsOn = (flight: Flight, want: number, walkSpeed: number) =>
  Math.max(flight.tread / want, want > walkSpeed * 1.05 ? RUN_SECONDS : flight.rise > 0 ? UP_SECONDS : DOWN_SECONDS);

/** How fast the body goes, asked for `want` (m/s). */
export function paceOn(flight: Flight | null, want: number, walkSpeed: number): number {
  if (!flight || want <= 0) return want;
  const pace = flight.tread / secondsOn(flight, want, walkSpeed);
  const slows = clamp(want * SLOWS, SLOWS_LEAST, SLOWS_MOST);
  return pace + (want - pace) * clamp(Math.max((flight.before - flight.tread) / slows, -flight.left / PICKS_UP), 0, 1);
}
