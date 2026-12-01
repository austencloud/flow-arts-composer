/**
 * The walker's body against the floor: one frame's move, its steps up, and its
 * feet put on what it walks over.
 */

import type { Collider } from "@dimforge/rapier3d-compat";
import { spring, type Spring } from "#lib/shared/3d/locomotion/gait/gait-spring.js";
import { movePlayer } from "#lib/shared/3d/physics/player-controller.js";
import { castRay } from "#lib/shared/3d/physics/rapier-world.js";
import type { PhysicsWorldState, PlayerControllerState } from "#lib/shared/3d/physics/types.js";
import { flightOf, paceOn, secondsOn, shareOf, type Edge, type Flight } from "./site-walk-flight";
import { SITE_SIZES } from "./site-walk-plan";

type Point = { x: number; y: number; z: number };
type Floor = { y: number; normal: Point };

/** The body's capsule (m): the straight part is half of it, and the offset is what the controller keeps clear. */
export const BODY = { radius: 0.3, halfHeight: 0.55, offset: 0.02 } as const;
/** How far off the ground it stands on the controller's own rounding can leave it (m). */
const SETTLE = 0.07;
/** What it keeps clear of the floor (m). On the floor exactly, the controller takes the floor itself for a step up. */
const CLEAR = 0.002;
/** How far the body is raised to look for an edge it stands on (m). More than a falling one ever sinks in. */
const RAISE = 0.15;
/** The share of the asked move the controller may lose before a step is looked for. */
const HELD = 0.98;
/** How far off the slope it walks on a floor has to be for a step (m); less is the ground's own unevenness. */
const STEP = 0.01;
/** How far off upright a step's top may be, and the body leaning on its edge, as the height of the normal. */
const TOP = 0.8;
const LEAN = 0.3;
/** How far past its edge a step's top is looked for (m). */
const PAST = 0.02;
/** How much wider the body is than its capsule where it looks for an edge (m): what the controller keeps clear, less its rounding. */
const WIDER = BODY.offset - 0.002;
/** How soon the drawn body is halfway up a step the real one took at once (s). */
const EASE_HALF_LIFE = 0.1;
/** How far ahead it looks for steps (s): what the easing lags by, so it is drawn neither behind a flight of them nor before it. */
const AHEAD = EASE_HALF_LIFE / Math.LN2;
/** How close together it looks along the way ahead (m). */
const LOOK = 0.08;
/** How far ahead it looks for stairs, how far back (m), and how often an edge is closed in on by halves. */
const SEES = 2.2;
const SEES_BACK = 1.1;
const HALVES = 5;
/** Going this far off its facing the body is not walking up what it faces (the cosine). */
const FACING = 0.7;
/** Slower than this the body comes to stand on its own step rather than on the stairs' line (m/s). */
const LINE_SPEED = 0.25;
/** How high over the floor a foot's own is looked for from, and how far down (m). */
const FOOT_LOOK = 0.8;
/** Steps about the body are looked for so many ways, so far out and so often (m); less high than this is none. */
const ABOUT_WAYS = 8;
const ABOUT_LOOKS = 3;
const ABOUT = 0.72;
const ABOUT_STEP = 0.04;
/** Turning faster than this it is still on the stairs it was on, and faster than that it takes none up (rad/s). */
const TURNING = 0.5;
const TURNS_FAST = 1.2;

const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const DOWN = { x: 0, y: -1, z: 0 };
const plus = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

/** How far a floor's slope takes what moves over it by (x, z) up (m). */
const rise = (normal: Point, x: number, z: number) => (normal.y < 0.1 ? 0 : -(x * normal.x + z * normal.z) / normal.y);

export class SiteWalkFooting {
  private readonly ease: Spring = { x: 0, v: 0 };
  private floor: number | null = null;
  private under = 0;
  private flight: Flight | null = null;
  private hadFlight = false;
  /** The flight on the way it goes, where that is not the way it faces. */
  private across: Flight | null = null;
  private about = false;
  /** The flight it turns on, and which way it faced. */
  private turnsOn: Flight | null = null;
  private yaw: number | undefined;
  private seconds = 0.5;
  private feet = 0;

  /** `field` is the flat ground. A shape cast is off by centimetres against a collider that wide, and it has no edges to find. */
  constructor(
    private readonly physics: PhysicsWorldState,
    private readonly player: PlayerControllerState,
    private readonly field?: Collider,
  ) {
    // Its steps up are taken here. The controller's own slides the body up a step's edge as a slope and all but stops it.
    player.controller?.disableAutostep();
  }

  /** How far off its own feet the body is drawn (m): a step is taken at once and drawn over several frames. */
  get drawn(): number {
    return this.under + this.ease.x;
  }

  /** The flight of stairs the body is on or comes to the way it faces, and how long it takes over a step (s). */
  get stairs(): (Flight & { seconds: number }) | null {
    return this.flight && { ...this.flight, seconds: this.seconds };
  }

  /** Whether there is a step in the floor about the body. */
  get stepsAbout(): boolean {
    return this.about;
  }

  /** How fast the body goes, asked for `want` (m/s): stairs are taken at a pace of their own, and turned on at it. */
  pace(want: number, walkSpeed: number): number {
    const { turnsOn } = this;
    const flight = this.flight && turnsOn && turnsOn.tread < this.flight.tread ? turnsOn : (this.flight ?? turnsOn ?? this.across);
    if (flight && want > 0) this.seconds = secondsOn(flight, want, walkSpeed);
    return paceOn(flight, want, walkSpeed);
  }

  /** How high the floor is at a point near the body's feet. */
  readonly floorUnder = (x: number, z: number): number | null =>
    castRay(this.physics, { x, y: this.feet + FOOT_LOOK, z }, DOWN, 2 * FOOT_LOOK, this.player.collider!)?.point.y ?? null;

  reset(): void {
    this.ease.x = this.ease.v = this.under = 0;
    this.floor = this.flight = this.turnsOn = this.across = null;
    this.about = false;
    this.yaw = undefined;
  }

  /** Moves the body for one frame, facing `yaw`; whether a falling one was stopped by the floor. */
  move(move: Point, dt: number, centreHeight: number, inAir: boolean, yaw?: number): boolean {
    const { physics, player } = this;
    const rigid = player.rigidBody;
    if (!rigid || !player.collider) return false;
    const from = rigid.translation();
    movePlayer(physics, player, move, dt);
    this.hadFlight = this.flight !== null;
    this.flight = this.across = null;
    this.about = false;
    if (player.noclipEnabled) return false;
    if (!inAir) this.stepUp(from, move, centreHeight);
    const landed = (!inAir || move.y < 0) && this.settle(inAir, centreHeight);
    this.draw(from, rigid.nextTranslation(), dt, centreHeight, inAir, yaw);
    return landed;
  }

  /**
   * The body is drawn on the floor under its middle, eased over that floor's
   * steps and not over its slopes, which are followed as they come.
   */
  private draw(from: Point, to: Point, dt: number, centreHeight: number, inAir: boolean, yaw?: number): void {
    if (dt <= 0) return;
    const feet = to.y - centreHeight;
    this.feet = feet;
    const on = inAir || !this.player.isGrounded ? null : this.floorAt(to, feet);
    const under = on ? on.y + CLEAR - feet : 0;
    if (on && this.floor !== null) this.ease.x -= on.y - this.floor - rise(on.normal, to.x - from.x, to.z - from.z);
    // Leaving the floor or meeting it again, it goes on from where it is drawn.
    else this.ease.x += this.under - under;
    this.floor = on?.y ?? null;
    this.under = under;
    const vx = (to.x - from.x) / dt;
    const vz = (to.z - from.z) / dt;
    const speed = Math.hypot(vx, vz);
    const faces = yaw === undefined ? null : { x: Math.sin(yaw), z: Math.cos(yaw) };
    const edges = on && faces && vx * faces.x + vz * faces.z >= speed * FACING ? this.edges(to, on, faces.x, faces.z) : null;
    const turned = yaw === undefined || this.yaw === undefined ? 0 : Math.abs(Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)));
    this.yaw = yaw;
    this.flight = edges && (this.hadFlight || turned < TURNS_FAST * dt) ? flightOf(edges, SEES) : null;
    this.across = on && faces && !edges ? flightOf(this.edges(to, on, vx / speed, vz / speed), SEES) : null;
    this.about = on !== null && this.looksAbout(to, on);
    // Turning on them it goes by their steps straight on, not by how deep they are on a slant.
    const keeps = turned >= TURNING * dt && this.turnsOn;
    if (!this.about && !this.flight) this.turnsOn = null;
    else if (!keeps || (this.flight && this.flight.tread < keeps.tread)) this.turnsOn = this.flight && this.flight.on > 0 ? this.flight : null;
    spring(this.ease, !on ? 0 : edges ? this.onLine(edges, speed) : this.stepsAhead(to, on, vx, vz), EASE_HALF_LIFE, dt);
  }

  /** Whether there is a step in the floor anywhere about the body. */
  private looksAbout(at: Point, on: Floor): boolean {
    for (let way = 0; way < ABOUT_WAYS; way++) {
      const x = (Math.sin((way / ABOUT_WAYS) * 2 * Math.PI) * ABOUT) / ABOUT_LOOKS;
      const z = (Math.cos((way / ABOUT_WAYS) * 2 * Math.PI) * ABOUT) / ABOUT_LOOKS;
      let last = on;
      for (let i = 1; i <= ABOUT_LOOKS; i++) {
        const next = this.floorAt({ x: at.x + x * i, y: at.y - on.y + last.y, z: at.z + z * i }, last.y);
        if (!next) break;
        if (Math.abs(next.y - last.y - rise(next.normal, x, z)) > ABOUT_STEP) return true;
        last = next;
      }
    }
    return false;
  }

  /** The steps in the floor ahead of the body and behind it along a way, the nearest to the farthest. */
  private edges(at: Point, on: Floor, x: number, z: number): Edge[] {
    const found: Edge[] = [];
    const look = (far: number, feet: number) => this.floorAt({ x: at.x + x * far, y: at.y - on.y + feet, z: at.z + z * far }, feet);
    for (const [way, most] of [
      [-1, SEES_BACK],
      [1, SEES],
    ] as const) {
      let last = on;
      for (let i = 1; i * LOOK <= most; i++) {
        let near = way * (i - 1) * LOOK;
        let far = way * i * LOOK;
        const stepTo = (floor: Floor, to: number, from = near) => floor.y - last.y - rise(floor.normal, x * (to - from), z * (to - from));
        const next = look(far, last.y);
        if (!next) break;
        const step = stepTo(next, far);
        if (Math.abs(step) > STEP) {
          const start = near;
          for (let half = 0; half < HALVES; half++) {
            const middle = (near + far) / 2;
            const floor = look(middle, last.y);
            if (floor && Math.abs(stepTo(floor, middle, start)) < Math.abs(step) / 2) near = middle;
            else far = middle;
          }
          found.push({ at: (near + far) / 2, step: way * step });
        }
        last = next;
      }
    }
    return found.sort((a, b) => a.at - b.at);
  }

  /** How far over its own floor the body is drawn by the time the easing is there (m): on stairs on their line, and at a step of any other kind on the floor past it. */
  private onLine(edges: readonly Edge[], speed: number): number {
    const far = speed * AHEAD;
    const line = this.flight;
    const moves = Math.min(1, speed / LINE_SPEED);
    let up = 0;
    for (const edge of edges) {
      const behind = edge.at <= 0 ? 1 : 0;
      if (line?.edges.includes(edge)) up += moves * edge.step * (shareOf(line, edge, far) - behind);
      else if (!behind && edge.at <= far) up += edge.step;
    }
    return up;
  }

  /** How far the steps on the way the body is going take it up by the time the easing is there (m). */
  private stepsAhead(at: Point, on: Floor, vx: number, vz: number): number {
    const far = Math.hypot(vx, vz) * AHEAD;
    const looks = Math.ceil(far / LOOK);
    let last = on;
    let up = 0;
    for (let i = 1; i <= looks; i++) {
      const x = (vx * AHEAD) / looks;
      const z = (vz * AHEAD) / looks;
      const next = this.floorAt({ x: at.x + x * i, y: at.y, z: at.z + z * i }, last.y);
      if (!next) break;
      const step = next.y - last.y - rise(next.normal, x, z);
      if (Math.abs(step) > STEP) up += step;
      last = next;
    }
    return up;
  }

  /** The floor at a point, where it is within a step of feet that high. */
  private floorAt(at: Point, feet: number): Floor | null {
    const hit = castRay(this.physics, at, DOWN, at.y - feet + SITE_SIZES.walkStepHeight + SETTLE, this.player.collider!);
    if (!hit || Math.abs(hit.point.y - feet) > SITE_SIZES.walkStepHeight + SETTLE) return null;
    return { y: hit.point.y, normal: hit.normal };
  }

  /** Over a step the controller was held up by: up by what it may be, along, and down onto its edge. */
  private stepUp(from: Point, move: Point, centreHeight: number): void {
    const rigid = this.player.rigidBody!;
    const length = Math.hypot(move.x, move.z);
    if (!this.player.isGrounded || length < 1e-6) return;
    const gone = (p: Point) => ((p.x - from.x) * move.x + (p.z - from.z) * move.z) / length;
    const got = rigid.nextTranslation();
    if (gone(got) >= length * HELD) return;
    const high = this.sweep(from, { x: 0, y: SITE_SIZES.walkStepHeight, z: 0 }, false).at;
    const over = this.slide(high, { x: move.x, y: 0, z: move.z });
    if (gone(over) <= gone(got)) return;
    const y = this.onEdge(over, over.y - from.y, from.y - centreHeight);
    if (y !== null && y > from.y && y <= over.y) rigid.setNextKinematicTranslation({ x: over.x, y, z: over.z });
  }

  /**
   * The body's feet on the floor it walks over, or stopped by the floor it
   * falls to; whether that moved a falling one. Pushing a moving capsule down
   * with the controller instead sinks it several centimetres into the floor.
   * On a step's edge the floor under its middle is still the one below, and
   * putting it there pulls it back off the step.
   */
  private settle(falling: boolean, centreHeight: number): boolean {
    const rigid = this.player.rigidBody!;
    const next = rigid.nextTranslation();
    const reach = SITE_SIZES.walkStepHeight;
    const floor = castRay(this.physics, next, DOWN, centreHeight + reach, this.player.collider!);
    const high = this.sweep(next, { x: 0, y: RAISE, z: 0 }, false).at;
    const edge = this.onEdge(high, high.y - next.y + reach, next.y - centreHeight);
    if (!floor && edge === null) return false;
    const y = Math.max(floor ? floor.point.y + centreHeight + CLEAR : -Infinity, edge ?? -Infinity);
    if (falling ? next.y >= y : y - next.y > SETTLE) return false;
    rigid.setNextKinematicTranslation({ x: next.x, y, z: next.z });
    this.player.isGrounded = true;
    return falling;
  }

  /** How high the body stands at `at` on the edge of a step it comes down on within `reach`, from feet that high; null where it meets none. */
  private onEdge(at: Point, reach: number, feet: number): number | null {
    const collider = this.player.collider!;
    const { hit } = this.sweep(at, { x: 0, y: -reach, z: 0 }, true, WIDER);
    if (!hit) return null;
    const edge = hit.witness1;
    const x = edge.x - at.x;
    const z = edge.z - at.z;
    const out = Math.hypot(x, z);
    const keep = collider.radius() + BODY.offset + CLEAR;
    if (out >= keep) return null;
    // Straight under its middle, where a ray may go either side of it.
    if (out < 1e-3) return edge.y + keep + collider.halfHeight();
    const past = { x: edge.x + (x / out) * PAST, y: edge.y + PAST, z: edge.z + (z / out) * PAST };
    const top = castRay(this.physics, past, DOWN, 2 * PAST, collider);
    const above = Math.sqrt(keep * keep - out * out);
    if (!top || top.normal.y < TOP || above < LEAN * keep || top.point.y - feet > SITE_SIZES.walkStepHeight) return null;
    const floor = castRay(this.physics, at, DOWN, at.y - feet + SITE_SIZES.walkStepHeight, collider);
    if (floor && Math.abs(top.point.y - floor.point.y - rise(floor.normal, past.x - at.x, past.z - at.z)) < STEP) return null;
    return top.point.y + above + collider.halfHeight();
  }

  /** Where the body gets to moving by `by`, along the side of what it meets. */
  private slide(at: Point, by: Point): Point {
    const first = this.sweep(at, by, false, WIDER);
    if (!first.hit) return first.at;
    const { x, z } = first.hit.normal1;
    const flat = Math.hypot(x, z);
    if (flat < 1e-3) return first.at;
    const left = 1 - first.hit.time_of_impact;
    const into = Math.min(0, ((by.x * x + by.z * z) / flat) * left);
    return this.sweep(first.at, { x: by.x * left - (into * x) / flat, y: 0, z: by.z * left - (into * z) / flat }, false, WIDER).at;
  }

  /** The body, that much wider, carried by `by` from `at` until it meets something. */
  private sweep(at: Point, by: Point, stopInside = true, wider = 0) {
    const { rapier, world } = this.physics;
    const collider = this.player.collider!;
    const shape = new rapier!.Capsule(collider.halfHeight(), collider.radius() + wider);
    const hit = world!.castShape(at, UPRIGHT, by, shape, 0, 1, stopInside, undefined, undefined, collider, undefined, (other) => other !== this.field);
    return { at: plus(at, by, hit?.time_of_impact ?? 1), hit };
  }
}
