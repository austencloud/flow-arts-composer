/**
 * Walks, runs, crouches and jumps a body, all of it from Mixamo clips.
 *
 * The rules it keeps, because breaking each one was a fault people saw:
 *
 * - One phase drives every step clip, and the ground covered drives the phase,
 *   so the standing foot goes back exactly as fast as the body goes forward.
 * - The pose is the clips'. Between two poses the feet are blended as places,
 *   not as joint angles, so a half-way leg neither dips through the floor nor
 *   needs lifting out of it. On top of that there is only a small hold on the
 *   foot that is down, capped, taken up at touchdown and let go softly.
 * - Every weight moves on a spring, so no bone jumps between two frames.
 * - A move (a jump, a landing, a slide) takes over from whatever the body was
 *   doing, at the speed every bone was going, and gives it back the same way.
 *   A sided move is played for the foot the body is on.
 * - Stopping runs the phase to the moment the feet pass each other, over the
 *   distance the body takes to stop, and the swinging foot comes down beside
 *   the standing one.
 * - It may go another way than it faces. The steps are then worked out along
 *   the way it goes, where every step clip goes straight ahead, so a mix of
 *   steps ahead and to the side still goes full length and holds its feet; the
 *   body in each is turned to face where the body does.
 * - On stairs the recorded climb is mixed with the walk until a step goes as
 *   far up and on as these stairs do, and the phase is kept so that each foot
 *   comes down on the middle of its own step.
 */
import { Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { inSpan, within, type ClimbName, type GaitBearing, type GaitClip, type GaitClipSet, type GaitName, type GaitSide, type IdleName, type MoveName } from "./gait-clips";
import {
  addTurn,
  copyPose,
  hipsHeight,
  makePose,
  poseDifference,
  PoseInertia,
  poseNumbers,
  sampleTurn,
  trackPlace,
  trackTurn,
  turnAbout,
  turnPlace,
  turnPose,
  turnToward,
  type Part,
  type Pose,
} from "./gait-pose";
import { GaitRig, premultiplyWorld, reach, type ClipFit, type Leg } from "./gait-rig";
import { fadeVector, spring, type Spring } from "./gait-spring";

/** Below this the body is standing (m/s). */
const STANDING_SPEED = 0.03;
/** Going off so far from the way its steps go at once, it takes up new ones from the place in them that suits its feet (rad). */
const ANOTHER_WAY = 0.1;
/** What tells there: a foot that stands, how far it is off to the side of the way; one in the air, how far it is off and how much slower or faster (s); that it is another foot; and how far on or back in the steps that is. */
const STANDS_ACROSS = 0.3;
const SWINGS_OFF = 0.2;
const SWINGS_SPEED = 0.02;
const STANDS_ELSE = 0.12;
const STEPS_OFF = 0.1;
/** The body goes on the old way for so long meanwhile (s), and a foot further from under its hip than this after it is no good to stand on (m), by so much. */
const GOES_ON_SECONDS = 0.05;
const STANDS_WITHIN = 0.35;
const STANDS_BEYOND = 4;
/** A foot it stands on while that goes on, so long (s), is held so far from the new steps at most (m). */
const WAY_SECONDS = 0.35;
const HOLD_LIMIT_WAY = 0.5;
/** One it lets go of there steps to where the new steps have it: off the floor by so much of how far it has to go, at most so far (m), and down when so near (m). */
const STEPS_OVER = 0.5;
const STEPS_OVER_MOST = 0.06;
const STEPS_DOWN = 0.03;
/** Coming to rest, a foot that is this near the floor is down (m). */
const RESTS_UNDER = 0.01;
/** Going so far from the way it faces it is not on a flight of stairs it faces, but on steps (rad). */
const STAIRS_AHEAD = 0.4;
/** To the side, the foot on that side goes first, while neither is this much further that way than standing puts it (m). */
const LEADS = 0.12;
/** Half the breadth of a foot (m). */
const HALF_FOOT = 0.05;
/** How quickly the pose follows the body's speed (half-lives, s). */
const WEIGHT_HALF_LIFE = 0.055;
const AIM_RISE_HALF_LIFE = 0.04;
const AIM_FALL_HALF_LIFE = 0.3;
const TIER_HALF_LIFE = 0.08;
const TIER_STOP_HALF_LIFE = 0.12;
/** Going down into a crouch, and up (half-life, s). */
const LOW_HALF_LIFE = 0.09;
/** Crouched, the arms come into the run after the legs do: the hands stay out wide until the knees are down (half-life, s). */
const ARMS_HALF_LIFE = 0.16;
/** How quickly the hips go between the heights of standing up and of standing, walking and running crouched (half-life, s). */
const SETTLE_HALF_LIFE = 0.12;
/** Step length falls with speed to this power; the rest is step rate. */
const STRIDE_POWER = 0.6;
/** In a bend the steps go by the ground under the standing foot, which is more on the outside and less on the inside: at least and at most these shares of the body's, and how softly that comes in (half-life, s). */
const UNDER_LEAST = 0.5;
const UNDER_MOST = 2;
const UNDER_HALF_LIFE = 0.05;
/** The foot hold lets go when it would have to bend the pose further (m): straight on, standing, and in a bend of so many rad/s. */
const HOLD_LIMIT = 0.13;
const HOLD_LIMIT_STANDING = 0.2;
const HOLD_LIMIT_BEND = 0.24;
const HOLD_LIMIT_BEND_LOW = 0.34;
const BEND_FULL = 1.2;
/** How far a planted foot may be turned from the pose before it pivots on its ball (rad). */
const TWIST_LIMIT = 0.85;
const TWIST_LIMIT_STANDING = 0.3;
/** A planted foot turned past its limit, as when the body comes to a stand, pivots back to it on its ball this fast (rad/s). */
const PIVOT_RATE = 3;
/** The share of that turn the knee takes. */
const KNEE_SHARE = 0.6;
/** A foot lands ahead by this share of the stride, and in a bend it lands into the bend: so much of what it will trail by, at most (m), and turned so far (rad per rad/s, and the most). */
const LANDS_AHEAD = 0.28;
const INTO_BEND = 0.5;
const INTO_BEND_MAX = 0.1;
const TOE_IN = 0.14;
const TOE_IN_MAX = 0.35;
/** A planted foot this far ahead or more limits how fast the body turns (m), to what it may trail (m), never below so fast (rad/s). */
const TRAILS_FROM = 0.1;
const TRAILS_MOST = 0.15;
const TURNS_LEAST = 0.9;
/** How far the hips come down to keep a planted foot within the leg's reach (m), and how fast. */
const STOOP_MAX = 0.03;
const STOOP_STEPS = 0.2;
const STOOP_HALF_LIFE = 0.025;
const STOOP_HALF_LIFE_STEPS = 0.1;
/** The share of the leg's length a planted foot is kept within. */
const STRAIGHT = 0.997;
/** Going another way or coming to rest, the heel comes up so much sooner, before the knee runs straight. */
const STRAIGHT_WAY = 0.98;
/** A foot further from the hip than so many legs is let go of, sooner where the body goes any way at once. */
const REACH = 1.06;
const REACH_WAY = 1.03;
/** What is left to reach, the heel comes up for, the ball staying down (rad at most), until the foot is this upright, and how softly (half-life, s). */
const HEEL_MAX = 0.6;
const HEEL_UPRIGHT = 1.35;
const HEEL_HALF_LIFE = 0.03;
/** How softly a released foot returns to the clip (half-life, s). */
const RELEASE_HALF_LIFE = 0.07;
/** The floor correction under a standing foot, at most (m), and how fast. */
const FLOOR_LIMIT = 0.04;
const FLOOR_HALF_LIFE = 0.04;
/** A ball of the foot this far off the floor is not standing (m); coming down for a stop on stairs, this far. */
const LIFTED = 0.035;
const LIFTED_STAIRS = 0.01;
/** Near steps a foot that is down is put on its own, and one that is not is kept out of them: at most so far (m), and on stairs, down on its own. */
const STEP_LIMIT = 0.12;
const CLEAR_LIMIT = 0.2;
const NEAR_LIMIT = 0.3;
/** Off stairs it stands on a step this far from its middle and no further (m). On one already, it is put on a higher one only when that is so near its middle, and so much higher (m). */
const STANDS_ON = 0.1;
const STANDS_STILL = 0.05;
const STANDS_HIGHER = 0.04;
/** A step in a foot's way is looked for where it will be in so long: what raising it lags by (s), and off stairs, where it goes faster, what most of raising it takes. Past the edge of the step it comes down on, so much of it does not count (m). */
const CLEAR_AHEAD = 0.058;
const CLEAR_AHEAD_NEAR = 0.11;
const CLEAR_SPARE = 0.015;
/** How closely the edge of a step is looked for (m). */
const EDGE = 0.01;
/** Lower than a step it is going over by more than this, a foot waits before it, by so much at most (m). */
const WAITS_FROM = 0.02;
const WAITS_MOST = 0.2;
/** What a foot that is down does that leaves for a step already: the clips' goes this fast (m/s), and it is this much lower (m). */
const LEAVES = 1;
const LEAVES_UNDER = 0.04;
/** A foot whose middle comes down no further before the edge of a step than this goes on to it (m). */
const ONTO_STEP = 0.05;
/** To come down on the middle of a step, a foot goes so much further or less far than the clips' at most (m), and how softly that comes in (half-life, s). */
const SHIFT_MOST = 0.1;
const SHIFT_HALF_LIFE = 0.06;
/** Going up, it comes down so much nearer the edge it came over, for the toes to clear the next one (m). */
const TOES_CLEAR = 0.015;
/** From a stand on stairs the first foot is so much of a cycle sooner in its step than the body's place is, to go up before it goes on. */
const STARTS_SOONER = 0.06;
/** The steps change over to stairs no faster than this (s); on their own, the stairs' depth takes longer. */
const STAIRS_SECONDS = 0.15;
/** The middle of a stand, in the left foot's: the right's is half a cycle on. */
const MID_STAND = 0.25;
/** How far off stairs the steps begin to be made longer or shorter to meet them (m), and at least and at most by so much. */
const MEET_FROM = 1.2;
const MEET_LEAST = 0.75;
const MEET_MOST = 1.3;
/** Cycles a second at which a climb is all walking; at the recorded run's own it is all running. */
const CLIMB_WALKS = 1;
/** Letting go on stairs, the feet go on to the next step whose stop asks for no more than this (m/s^2), and come together over the last share of the way. */
const STAIRS_BRAKE = 5;
const STAIRS_LAST = 0.4;
/** How long a stop may take (s), whatever is left of the step. */
const STOP_SECONDS = [0.32, 0.56] as const;
/** The share of the ground a stop covers that its steps would cover at full length. */
const STOP_SHORTENING = 0.75;
/** A stop out of a move ends over its planted foot when that is at least this far on (m). */
const STOP_OVER_LEAST = 0.05;
/** Leaning into a change of speed (rad per m/s^2, and the most). */
const LEAN = 0.014;
const LEAN_MAX = 0.1;
const LEAN_HALF_LIFE = 0.12;
/** Round a curve the run gives way to the recorded run round one, all of it once the body turns as hard as that runner did; this softly (half-life, s). */
const BEND_HALF_LIFE = 0.15;
/** How far braking sinks the hips (m per m/s^2, and the most). */
const SINK = 0.007;
const SINK_MAX = 0.045;
/** Back from a move to walking or standing (half-life, s). */
const REJOIN_HALF_LIFE = 0.09;
/** A push off the floor takes the body up over this long, not in one frame (half-life, s). */
const HEAVE_HALF_LIFE = 0.03;
/** How long before now a clip is read to see how fast it moves (s). */
const A_MOMENT = 1 / 60;
/** A difference in a foot's speed counts as the ground it covers in this long (s). */
const SPEED_COUNTS = 0.1;
/** Taking up a gesture and letting it go (half-life, s). */
const GESTURE_HALF_LIFE = 0.11;
/** A gesture starts to let go this long before its clip ends (s). */
const GESTURE_TAIL = 0.3;
/** How far up the body a gesture takes hold. The rest of the body keeps walking. */
const GESTURE_SHARE: Record<string, number> = { Hips: 0, Spine: 0.35, Spine1: 0.7 };

/** A move being played: where in it, how fast, and whether the body is off the floor. */
export interface MoveFrame {
  name: MoveName;
  at: number;
  /** How fast `at` goes (1/s). */
  rate: number;
  /** A new one for every move, and for every jump within one. Never 0. */
  serial: number;
  air: boolean;
  /** How quickly it takes over (half-life, s). */
  ease: number;
  /** Left for right, where that is already chosen; else whichever suits the feet. */
  mirrored?: boolean;
}

/** A flight of stairs the body is on or comes to, along its facing. */
export interface GaitStairs {
  /** How deep a step is (m), and how much higher the next one is; on the way down, less than nothing. */
  tread: number;
  rise: number;
  /** How far the body is past the middle of the step it is on (m). */
  past: number;
  /** How far it has to go to where they begin, the middle of a step before the first, and to where they end, the middle of one past the last (m). */
  before: number;
  left: number;
  /** How much it is on them, 0 to 1. The body is then put on the line through the middles of their steps. */
  on: number;
  /** How long it takes over a step (s). */
  seconds: number;
}

export interface GaitFrame {
  /** Ground speed, along the body's facing where `bearing` says no other way (m/s). */
  speed: number;
  /** Which way the body goes from the way it faces (rad, positive to its left), and how fast that way: less than `speed` while it is still turning to it (m/s). */
  bearing?: number;
  onward?: number;
  /** How fast the body is turning (rad/s, positive to its left). */
  turnRate?: number;
  /** True while the body follows the stop `planStop` gave it. */
  stopping?: boolean;
  crouched?: boolean;
  move?: MoveFrame | null;
  /** How fast the body is going up (m/s). */
  lift?: number;
  stairs?: GaitStairs | null;
  /** How high the floor is at a point in the world, where it is known. */
  floorAt?: (x: number, z: number) => number | null;
}

type StepName = GaitName | ClimbName;

/** What a step on stairs is made of. */
interface Climb {
  /** The clips and each one's share; the rest is standing. */
  shares: Array<[StepName, number]>;
  /** How far ahead of the body a foot is in the middle of its stand, and how much higher than the clips have it, to be on its step (m). */
  ahead: number;
  lift: number;
  /** How much steeper the stairs are than the steps made of these. */
  steeper: number;
}

interface Foot extends Leg {
  held: boolean;
  /** Where the ball of the foot is held, in the world. */
  hold: Vector3;
  /** What is being added to the clip's foot, in the world, and its speed. */
  offset: Vector3;
  offsetSpeed: Vector3;
  /** Held this stance already and let go: it waits for the next one. */
  spent: boolean;
  /** How far the hold may bend the pose this stance (m). */
  room: number;
  /** Which way the foot points while it is held, in the world (rad). */
  holdYaw: number;
  /** What is being added to the way the clip's foot points. */
  twist: Spring;
  /** Which way it points with that, in the world (rad). */
  faces: number;
  /** How far the hips should come down for this foot to be within reach (m). */
  need: number;
  /** How far the heel is up beyond the clip's, to reach (rad). */
  heel: Spring;
  /** How high the floor is that it stands on, near steps. */
  floor: number | null;
  /** How high the clips' sole was the last time, and the body's own floor, in the world. */
  was: { sole: number; ground: number } | null;
  /** How fast the clips' foot goes over the ground the way the body faces (m/s). */
  goes: number;
  /** In the air: whether it is, how far ahead of the body its middle comes down (m), and how much further that is than the clips' foot goes. */
  swings: boolean;
  lands: number;
  shift: Spring;
}

interface Stop {
  from: number;
  by: number;
  distance: number;
  travelled: number;
  /** Phase per share of the ground at the start, against the even rate: less than 1 hurries later. */
  pace: number;
}

interface Gesture {
  clip: GaitClip;
  /** The whole body does it, standing; otherwise only from the waist up. */
  whole: boolean;
  at: number;
  /** How many times through. */
  times: number;
  /** Each bone's share. */
  share: number[];
  ending: boolean;
}

const ARM_BONE = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand)/;
const LOOPS: readonly GaitName[] = ["walk", "run", "crouchWalk", "crouchRun"];
const BEARINGS: readonly GaitBearing[] = ["left", "right", "back"];
const CLIMBS: readonly ClimbName[] = ["stairsUp", "stairsUpRun"];
const IDLES: readonly IdleName[] = ["stand", "crouch"];

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const wrap01 = (x: number) => x - Math.floor(x);

/** Speed eases evenly to nothing over `distance`, so a stop takes this long. */
export const stopSeconds = (speed: number, distance: number) => (speed > 0 ? (2 * distance) / speed : 0);

export class GaitAnimator {
  /** Where in the cycle the body is: 0 the left foot lands, 0.5 the right. */
  phase = 0;
  /** How much of the pose is walking rather than standing. */
  readonly weight: Spring = { x: 0, v: 0 };
  /** The speed the clips are chosen for; it trails the body's a little. */
  readonly tier: Spring = { x: 0, v: 0 };
  /** How far down into a crouch. */
  readonly low: Spring = { x: 0, v: 0 };
  /** The speed the crouched clips' arms are chosen for. */
  private readonly arms: Spring = { x: 0, v: 0 };

  private rig: GaitRig | null = null;
  private feet: Foot[] = [];
  private readonly fits = {} as Record<GaitName | IdleName | ClimbName, ClipFit>;
  private readonly speeds: Record<GaitName, number> = { walk: 1.4, run: 3, crouchWalk: 1.5, crouchRun: 2.6 };
  /** How far through each idle, which keeps its own time. */
  private readonly idled: Record<IdleName, number> = { stand: 0, crouch: 0 };
  private parts: Part[] = [];
  /** How fast the phase goes (1/s), and the ground a cycle takes at that (m). */
  private phaseRate = 0;
  private ground = 0;
  /** The share of a full stride the speed asks for; a start asks for all of it at once. */
  private aim = 0;
  private stop: Stop | null = null;
  private standing = true;
  private lastSpeed = 0;
  /** The change of speed this frame (m/s^2). */
  private rise = 0;
  private lift = 0;
  private readonly pitch: Spring = { x: 0, v: 0 };
  /** How hard the body is pulled to the side round a curve (m/s/s), to the left positive: so much of the walk or the run is its recording round one. */
  private readonly bend: Spring = { x: 0, v: 0 };
  private readonly sink: Spring = { x: 0, v: 0 };
  /** How far the hips are down for the planted feet's sake (m). */
  private readonly stoop: Spring = { x: 0, v: 0 };
  /** How fast the body is turning (rad/s). */
  private turnRate = 0;
  /** How far to the left of the body the feet that stand are (m). */
  private readonly under: Spring = { x: 0, v: 0 };
  /** The stairs it is on or was on last, how much, and how much of the pose there is climbing rather than standing. */
  private stairs: GaitStairs | null = null;
  private onStairs = 0;
  private readonly climbing: Spring = { x: 0, v: 0 };
  private climb: Climb = { shares: [], ahead: 0, lift: 0, steeper: 0 };
  /** The floor about it, where there are steps in that, and how much its feet are put on them. */
  private floorAt: GaitFrame["floorAt"];
  private near = 0;
  /** How far the body still trails a push off the floor (m). */
  private readonly heave: Spring = { x: 0, v: 0 };
  /** How much higher than standing crouched the hips are in everything else (m), how high they are, and how far the pose is from that. */
  private raised: Record<GaitName, number> = { walk: 0, run: 0, crouchWalk: 0, crouchRun: 0 };
  private readonly settled: Spring = { x: 0, v: 0 };
  private unsettled = 0;

  /** The move being played, as the clip for the foot it is on, or null for walking and standing. */
  private move: MoveFrame | null = null;
  private moveClip: GaitClip | null = null;
  private serial = 0;
  private airborne = false;
  /** The steps to come back to from this move are chosen. */
  private rejoined = false;
  /** How long it still takes up steps another way (s). */
  private taking = 0;
  /** A foot it stood on there is out of reach: it takes up steps once more, but only once. */
  private slips = false;
  private slipped = false;
  /** It goes any way it likes, as the body tells it, and stops at once. */
  private free = false;
  private readonly inertia: PoseInertia;
  private readonly now: Pose;
  private readonly then: Pose;
  /** The last two poses drawn, before the feet were held, and the time between them. */
  private last: Pose;
  private before: Pose;
  private between = 0;
  private drawn = 0;
  private readonly rateLast: Float64Array;
  private readonly rateNow: Float64Array;

  private gesture: Gesture | null = null;
  private nextGesture: Gesture | null = null;
  private readonly gesturing: Spring = { x: 0, v: 0 };

  private readonly armBones: boolean[];

  constructor(private readonly clips: GaitClipSet) {
    const bones = clips.skeleton.bones.length;
    this.armBones = clips.skeleton.bones.map((name) => ARM_BONE.test(name));
    this.inertia = new PoseInertia(bones);
    this.now = makePose(bones);
    this.then = makePose(bones);
    this.last = makePose(bones);
    this.before = makePose(bones);
    this.rateLast = new Float64Array(poseNumbers(bones));
    this.rateNow = new Float64Array(poseNumbers(bones));
  }

  get ready(): boolean {
    return this.rig !== null;
  }

  get attachedTo(): Object3D | null {
    return this.rig?.root ?? null;
  }

  /** The speed each clip covers ground at on this body, and one cycle's length. */
  get measured(): { speeds: Record<GaitName, number>; strides: Record<GaitName, number>; passing: Record<GaitSide, number> } {
    const strides = Object.fromEntries(LOOPS.map((name) => [name, this.fits[name].stride])) as Record<GaitName, number>;
    return { speeds: { ...this.speeds }, strides, passing: { ...this.fits.walk.passing } };
  }

  /** For a bench to chart: each foot's hold, its sideways and its floor correction. */
  debug(): number[] {
    return this.feet.flatMap((f) => [f.held ? 1 : 0, Math.hypot(f.offset.x, f.offset.z), f.offset.y]);
  }

  /** Take over a loaded body, standing in its rest pose. Returns false if it is no such skeleton. */
  attach(root: Object3D): boolean {
    if (this.rig?.root === root) this.rig.release();
    this.detach();
    const rig = GaitRig.on(root, this.clips.skeleton);
    if (!rig) return false;
    this.rig = rig;
    rig.hangArms(this.clips.stand);
    this.feet = rig.legs.map((leg) => ({
      ...leg,
      held: false,
      hold: new Vector3(),
      offset: new Vector3(),
      offsetSpeed: new Vector3(),
      spent: false,
      room: HOLD_LIMIT,
      holdYaw: 0,
      twist: { x: 0, v: 0 },
      faces: 0,
      need: 0,
      heel: { x: 0, v: 0 },
      floor: null,
      was: null,
      goes: 0,
      swings: false,
      lands: 0,
      shift: { x: 0, v: 0 },
    }));
    for (const name of [...LOOPS, ...CLIMBS, ...IDLES]) this.fits[name] = rig.fit(this.clips[name]);
    for (const way of BEARINGS) for (const name of LOOPS) rig.fit(this.clips.bearings[way][name]);
    for (const name of LOOPS) this.speeds[name] = this.fits[name].stride / this.clips[name].seconds;
    // Standing up, walking and running count as one height: what is between them is the clips' own.
    const [stand, crouchWalk, crouchRun] = (["stand", "crouchWalk", "crouchRun"] as const).map((name) => this.hipsHeight(name) - this.hipsHeight("crouch")) as [number, number, number];
    this.raised = { walk: stand, run: stand, crouchWalk, crouchRun };
    for (const clip of [...Object.values(this.clips.moves), ...Object.values(this.clips.mirrored)]) {
      rig.fit(clip, clip === this.clips.moves.fall ? this.fits.stand.floor : undefined);
    }
    this.reset();
    return true;
  }

  detach(): void {
    this.rig = null;
    this.feet = [];
    this.stop = null;
  }

  /** A teleport: standing, nothing held. */
  reset(): void {
    if (this.rig) this.rig.bearing = 0;
    this.phase = this.fits.walk?.passing.right ?? 0;
    for (const s of [this.weight, this.tier, this.low, this.arms, this.pitch, this.bend, this.sink, this.stoop, this.under, this.heave, this.settled, this.climbing, this.gesturing]) s.x = s.v = 0;
    this.settled.x = this.raised.walk;
    this.idled.stand = this.idled.crouch = 0;
    this.stop = this.move = this.moveClip = this.gesture = this.nextGesture = this.stairs = null;
    this.onStairs = this.near = 0;
    this.standing = true;
    this.aim = 0;
    this.lastSpeed = 0;
    this.lift = 0;
    this.serial = 0;
    this.airborne = this.rejoined = this.slips = false;
    this.taking = 0;
    this.drawn = 0;
    this.inertia.clear();
    for (const f of this.feet) {
      f.held = f.spent = false;
      f.offset.set(0, 0, 0);
      f.offsetSpeed.set(0, 0, 0);
      f.twist.x = f.twist.v = f.heel.x = f.heel.v = f.shift.x = f.shift.v = f.need = f.goes = f.lands = 0;
      f.swings = false;
      f.floor = f.was = null;
    }
  }

  /**
   * The keys came up at `speed`: how far the body should take to stand. The
   * body slows evenly over that distance and reports `stopping` meanwhile.
   */
  planStop(speed: number): number {
    if (!(speed > STANDING_SPEED)) return 0;
    // A stop straight out of a move starts from the steps the body comes back to, and ends over the foot the move planted.
    const fromMove = this.move !== null && !this.rejoined;
    if (fromMove) this.rejoin(speed, Math.min(0.9, this.steady(speed)));
    this.stop = this.stopOnStairs(speed) ?? (fromMove ? this.stopOverPlanted(speed) : null) ?? this.bestStop(speed, null);
    return this.stop ? this.stop.distance : (speed * STOP_SECONDS[0]) / 2;
  }

  /**
   * The foot a move left planted furthest ahead stays where it is: the body
   * goes on until it stands over it as the standing clip does, and the other
   * foot comes down beside it.
   */
  private stopOverPlanted(speed: number): Stop | null {
    let best: { k: 0 | 1; distance: number } | null = null;
    this.feet.forEach((foot, k) => {
      if (foot.swings) return;
      const side = k as 0 | 1;
      const distance = -this.backness(foot) - this.stands(side) - this.along(foot.middle);
      if (!best || distance > best.distance) best = { k: side, distance };
    });
    const found = best as { k: 0 | 1; distance: number } | null;
    return found && found.distance > STOP_OVER_LEAST ? this.bestStop(speed, found.distance, found.k) : null;
  }

  /** Where the phase ends for a stop from `speed`, over the `given` distance or the one that suits the feet best, and on the `standing` foot if it must. */
  private bestStop(speed: number, given: number | null, standing?: 0 | 1): Stop | null {
    const stride = this.stride(speed) * Math.max(0.35, this.weight.x);
    const passing = { left: this.passing("left"), right: this.passing("right") };
    // Run the phase to the next moment the feet pass each other, or the one after if that is too close.
    let best: Stop | null = null;
    let cost = Infinity;
    for (const target of standing === undefined ? [passing.left, passing.right] : [standing === 0 ? passing.left : passing.right]) {
      for (let by = wrap01(target - this.phase); by < 1.2; by += 1) {
        const wanted = (2 * by * stride * STOP_SHORTENING) / speed;
        const seconds = given === null ? clamp(wanted, STOP_SECONDS[0], STOP_SECONDS[1]) : stopSeconds(speed, given);
        const distance = (speed * seconds) / 2;
        // Hurrying the feet looks worse than taking a moment longer.
        const c = by < 0.04 ? Infinity : Math.abs(Math.log(wanted / seconds)) + seconds * 0.5;
        if (c >= cost) continue;
        cost = c;
        best = { from: this.phase, by, distance, travelled: 0, pace: clamp(distance / (by * stride), 0.45, 1.9) };
      }
    }
    return best;
  }

  /** Do a gesture on top of whatever the body is doing, or with the whole body if it stands. */
  startGesture(clip: GaitClip, whole: boolean, times: number): void {
    const made: Gesture = { clip, whole, at: 0, times, share: this.gestureShare(clip), ending: false };
    if (!this.gesture || this.gesturing.x < 0.02) this.gesture = made;
    else {
      this.gesture.ending = true;
      this.nextGesture = made;
    }
  }

  endGesture(): void {
    this.nextGesture = null;
    if (this.gesture) this.gesture.ending = true;
  }

  get gestureClip(): GaitClip | null {
    return this.nextGesture?.clip ?? (this.gesture && !this.gesture.ending ? this.gesture.clip : null);
  }

  update(dt: number, frame: GaitFrame): void {
    const { rig } = this;
    if (!rig || dt <= 0) return;
    const step = Math.min(dt, 0.1);
    this.free = frame.bearing !== undefined;
    const swerves = this.head(frame);
    rig.see();
    this.rise = (frame.speed - this.lastSpeed) / step;
    this.lastSpeed = frame.speed;
    // What turns the way it goes bends its steps, whether its body turns with that or not.
    const anew = Math.abs(swerves) > ANOTHER_WAY || (this.slips && !frame.move);
    const again = this.slips;
    this.slips = false;
    this.turnRate = (frame.turnRate ?? 0) + (anew ? 0 : swerves / step);

    const move = frame.move ?? null;
    const serial = move?.serial ?? 0;
    const changed = serial !== this.serial;
    const fromMove = this.move !== null;
    const tookOff = !!move?.air && this.airborne === false;
    this.airborne = move?.air ?? false;
    this.move = move;
    this.serial = serial;
    if (changed && move) this.moveClip = this.variant(move);
    spring(this.low, frame.crouched ? 1 : 0, LOW_HALF_LIFE, step);
    this.low.x = clamp(this.low.x, 0, 1);
    this.meetStairs(step, frame, changed && fromMove);
    if (move) {
      this.stop = null;
      this.rejoined = false;
    } else {
      if (changed && fromMove && !this.rejoined) {
        const speed = Math.max(0, frame.speed);
        this.rejoin(speed, this.steady(speed));
      }
      if (changed && fromMove) {
        this.low.x = frame.crouched ? 1 : 0;
        // Braking already, since before the move was over.
        if (frame.stopping && !this.stop && frame.speed > STANDING_SPEED) this.stop = this.bestStop(frame.speed, (frame.speed * frame.speed) / (2 * Math.max(1, -this.rise)));
      }
      this.rejoined = false;
      if (anew && !fromMove) {
        this.takeUp(swerves, frame.speed);
        this.taking = WAY_SECONDS;
        this.slipped = again;
      }
      this.advance(step, frame);
    }
    const taken = changed || (anew && !move);
    this.taking = Math.max(0, this.taking - step);
    this.idle(step);
    this.settle(step, changed && fromMove);
    this.stepGesture(step, frame);

    spring(this.bend, this.move ? 0 : this.turnRate * Math.max(0, frame.speed), BEND_HALF_LIFE, step);
    this.bend.x = clamp(this.bend.x, -this.pulled("run"), this.pulled("run"));
    this.parts = this.move ? this.moveParts() : this.locomotionParts(this.phase);
    this.aimFeet(step);
    this.evaluate(this.now, 0);
    const bones = this.clips.skeleton.bones.length;
    const lift = frame.lift ?? 0;
    if ((taken || tookOff) && this.drawn > 1) this.evaluate(this.then, step);
    if (tookOff && !changed && this.drawn > 1) {
      const was = (this.last.hips.y - this.before.hips.y) / this.between;
      const goes = lift + (this.now.hips.y - this.then.hips.y) / step;
      this.heave.v += Math.min(0, was - goes);
    }
    spring(this.heave, 0, HEAVE_HALF_LIFE, step);
    if (taken && this.drawn > 1) {
      poseDifference(this.last, this.before, this.rateLast);
      poseDifference(this.now, this.then, this.rateNow);
      for (let i = 0; i < this.rateLast.length; i++) {
        this.rateLast[i]! /= this.between;
        this.rateNow[i]! /= step;
      }
      // What the fall was doing, the hips still do when the ground stops the body.
      this.rateLast[hipsHeight(bones)]! += this.lift - lift;
      this.inertia.start(this.last, this.rateLast, this.then, this.rateNow, move?.ease ?? REJOIN_HALF_LIFE);
    }
    this.lift = lift;
    this.inertia.apply(this.now, step);
    const kept = this.before;
    this.before = this.last;
    this.last = kept;
    copyPose(this.now, this.last);
    this.feet.forEach((foot, k) => (foot.goes = (frame.onward ?? frame.speed) + (this.drawn > 1 ? this.last.ankle[k as 0 | 1].z - this.before.ankle[k as 0 | 1].z : 0) / step));
    this.now.hips.y += this.heave.x;
    for (const ankle of this.now.ankle) ankle.y += this.heave.x;
    this.between = step;
    this.drawn++;

    spring(this.sink, this.stop ? clamp(-this.rise * SINK, 0, SINK_MAX) : 0, LEAN_HALF_LIFE, step);
    const stoops = STOOP_MAX + (STOOP_STEPS - STOOP_MAX) * this.near;
    spring(this.stoop, Math.min(stoops, Math.max(...this.feet.map((f) => f.need))), STOOP_HALF_LIFE + (STOOP_HALF_LIFE_STEPS - STOOP_HALF_LIFE) * this.near, step);
    rig.write(this.now, this.sink.x + this.stoop.x);
    this.lean(step);
    rig.root.updateWorldMatrix(true, true);
    this.feet.forEach((foot, k) => {
      const side = k as 0 | 1;
      wanted.copy(this.now.ankle[side]).applyMatrix4(rig.frame);
      reach(foot, wanted, blend.copy(this.now.turn[side]).premultiply(rig.frameTurn));
      this.plant(foot, step);
    });
  }

  // ------------------------------------------------------------- the way it goes

  /**
   * Look along the way the body goes from now on, and say how far that is round
   * from the way its steps went (rad). What was drawn and what still fades are
   * seen from there too. A move has the way the body faces.
   */
  private head({ speed, bearing = 0, move }: GaitFrame): number {
    const rig = this.rig!;
    if (!move && speed < STANDING_SPEED) return 0;
    const by = angle((move ? 0 : bearing) - rig.bearing);
    if (by === 0) return 0;
    rig.bearing = angle(rig.bearing + by);
    turnPose(this.last, -by);
    turnPose(this.before, -by);
    this.inertia.turn(-by);
    this.pitch.x *= Math.cos(by);
    this.pitch.v *= Math.cos(by);
    return this.standing || move || this.move ? 0 : by;
  }

  /** The ways there are steps for on either side of the way it goes, and each one's share. */
  private get ways(): Array<[GaitBearing | null, number]> {
    const { bearing } = this.rig!;
    if (bearing === 0) return AHEAD_ONLY;
    const quarter = Math.abs(bearing) / (Math.PI / 2);
    const side = bearing > 0 ? "left" : "right";
    const shares: Array<[GaitBearing | null, number]> = quarter <= 1 ? [[null, 1 - quarter], [side, quarter]] : [[side, 2 - quarter], ["back", quarter - 1]];
    return shares.filter(([, share]) => share > 0);
  }

  private clipFor(name: GaitName, way: GaitBearing | null): GaitClip {
    return way ? this.clips.bearings[way][name] : this.clips[name];
  }

  private fitFor(name: GaitName, way: GaitBearing | null): ClipFit {
    return way ? this.rig!.fit(this.clips.bearings[way][name]) : this.fits[name];
  }

  /** How far a place from the body's root, or from its ankle, is along the way it goes (m). */
  private along({ x, z }: Vector3): number {
    const { bearing } = this.rig!;
    return z * Math.cos(bearing) + x * Math.sin(bearing);
  }

  /** How far along the way it goes a standing body has a foot's ankle (m). */
  private stands(k: 0 | 1): number {
    return this.along(scratchA.fromArray(this.fits.stand.tracks[k].ankle));
  }

  /**
   * Going off another way at once, so far round (rad): from the place in the
   * steps that way where the foot it stands on now, or the one that comes down
   * where the body is going, is one to stand on, and both are nearest where
   * they are. That foot stays where it is until its step is over.
   */
  private takeUp(by: number, speed: number): void {
    this.stop = null;
    if (this.drawn < 2) return;
    // The body is not going the new way yet.
    const aside = -Math.sin(by) * speed * GOES_ON_SECONDS;
    const short = (Math.cos(by) - 1) * speed * GOES_ON_SECONDS;
    const back = this.rig!.frameTurn.clone().invert();
    const are = this.feet.map((foot, k) => foot.offset.clone().applyQuaternion(back).add(this.last.ankle[k as 0 | 1]).sub(scratchA.set(aside, 0, short)));
    const under = this.feet.map((foot) => ((foot.side === "left" ? 1 : -1) * this.rig!.apart) / 2).map((x) => turnPlace(new Vector3(x, 0, 0), -this.rig!.bearing));
    const was = this.phase;
    const off = [0, 0];
    let best = Infinity;
    for (let i = 0; i < 64; i++) {
      const at = i / 64;
      const parts = this.locomotionParts(at);
      const stands = this.feet.map((foot) => this.grips(foot.side, at));
      let cost = STEPS_OFF * (2 * halfTurn((at - was) / 2)) ** 2;
      if (this.feet.some((foot) => foot.held) && !this.feet.some((foot, k) => foot.held && stands[k])) cost += STANDS_ELSE;
      const far = this.feet.map((foot, k) => {
        const moves = this.footMoves(parts, k as 0 | 1);
        const is = are[k]!;
        const apart = feetAt.sub(is);
        if (stands[k]) {
          const beyond = Math.hypot(is.x - under[k]!.x, is.z - under[k]!.z) - STANDS_WITHIN;
          cost += apart.z ** 2 + STANDS_ACROSS * apart.x ** 2 + apart.y ** 2 + STANDS_BEYOND * Math.max(0, beyond) ** 2;
        } else cost += SWINGS_OFF * apart.lengthSq() + (foot.held ? 0 : moves * SWINGS_SPEED ** 2);
        return Math.hypot(apart.x, apart.z);
      });
      if (cost >= best) continue;
      best = cost;
      this.phase = at;
      far.forEach((d, k) => (off[k] = d));
    }
    this.feet.forEach((foot, k) => {
      if (foot.held) foot.room = Math.max(foot.room, Math.min(HOLD_LIMIT_WAY, off[k]! + HOLD_LIMIT));
    });
  }

  // ------------------------------------------------------------- the phase

  /** The steps this body is taking, walking ones or crouched, the ways it goes, and the share of each. */
  private get steps(): Array<[ClipFit, number]> {
    const name = this.low.x > 0.5 ? "crouchWalk" : "walk";
    return this.ways.map(([way, share]) => [this.fitFor(name, way), share]);
  }

  /** When the feet pass each other with one of them standing. */
  private passing(side: GaitSide): number {
    return this.steps.reduce((sum, [fit, share]) => sum + share * fit.passing[side], 0);
  }

  /** The speed at which a step is taken at full length. */
  private get walkingSpeed(): number {
    return this.speeds.walk + (this.speeds.crouchWalk - this.speeds.walk) * this.low.x;
  }

  /** How much of the pose is steps rather than standing, the stairs' counted in. */
  private get stepping(): number {
    return this.weight.x + (this.climbing.x - this.weight.x) * this.onStairs;
  }

  private steady(speed: number): number {
    return speed > STANDING_SPEED ? Math.min(1, Math.pow(speed / this.walkingSpeed, STRIDE_POWER)) : 0;
  }

  private advance(dt: number, frame: GaitFrame): void {
    const speed = Math.max(0, frame.speed);
    const moving = speed > STANDING_SPEED;
    if (!frame.stopping) this.stop = null;
    if (moving && this.standing && this.weight.x < 0.2) this.chooseFirstFoot();
    this.standing = !moving && !this.stop;

    // Braking steps are walking steps: a stop has no moment with both feet off the floor.
    if (this.stop) spring(this.tier, Math.min(speed, this.speeds.walk), TIER_STOP_HALF_LIFE, dt);
    else spring(this.tier, speed, TIER_HALF_LIFE, dt);
    spring(this.arms, this.tier.x, ARMS_HALF_LIFE, dt);
    if (this.arms.x > this.tier.x) this.follow();
    const steady = this.steady(speed);
    const half = steady > this.aim ? AIM_RISE_HALF_LIFE : AIM_FALL_HALF_LIFE;
    this.aim = moving ? steady + (this.aim - steady) * Math.pow(2, -dt / half) : 0;
    const full = this.stride(this.tier.x);
    const flat = this.nearStairs(full * Math.max(0.35, this.aim), speed);
    const longer = moving && !this.stop ? this.longer(flat + (this.cycle - flat) * this.onStairs) : 1;
    let target = moving ? Math.min(1, this.stairs ? (flat * longer) / full : this.aim) : 0;
    let climbs = 1;
    const was = this.phase;
    if (this.stop && moving) {
      const s = this.stop;
      s.travelled = Math.min(s.distance, s.travelled + speed * dt);
      const u = s.travelled / s.distance;
      this.phase = wrap01(s.from + s.by * (s.pace * u + (1 - s.pace) * u * u));
      // The step length this asks for, as a share of the clip's own.
      const stride = s.distance / (s.by * (s.pace + 2 * (1 - s.pace) * u));
      target = Math.min(target, clamp(stride / full, 0, 1));
      climbs = clamp((1 - u) / STAIRS_LAST, 0, 1);
      this.ground = stride;
    }
    spring(this.weight, target, WEIGHT_HALF_LIFE, dt);
    this.weight.x = clamp(this.weight.x, 0, 1);
    spring(this.under, this.underLeft(), UNDER_HALF_LIFE, dt);
    if (this.onStairs > 0) this.climb = this.climbOf(longer);
    spring(this.climbing, moving ? climbs : 0, WEIGHT_HALF_LIFE, dt);
    this.climbing.x = this.onStairs > 0 ? clamp(this.climbing.x, 0, 1) : moving ? 1 : 0;
    if (!this.stop && moving) {
      const stride = Math.min(flat * longer, full) * (1 - this.onStairs) + this.cycle * longer * this.onStairs;
      const onward = Math.max(0, frame.onward ?? speed);
      const ground = clamp(onward - this.turnRate * this.under.x, onward * UNDER_LEAST, onward * UNDER_MOST);
      this.phase = wrap01(this.phase + (ground * dt) / stride);
      this.ground = stride;
    }
    this.phaseRate = wrap01(this.phase - was) / dt;
  }

  /** The ground two steps of the stairs take (m). */
  private get cycle(): number {
    return 2 * (this.stairs?.tread ?? 0);
  }

  /** How far along the stairs' steps it is (m): past the middle of the one it is on, or before the first. */
  private get upStairs(): number {
    const { before, past } = this.stairs!;
    return before > 0 ? -before : past;
  }

  /** The stairs as they are now, taken up and let go of without a jump. */
  private meetStairs(dt: number, frame: GaitFrame, atOnce: boolean): void {
    const stairs = Math.abs(this.rig!.bearing) < STAIRS_AHEAD ? (frame.stairs ?? null) : null;
    if (stairs) this.stairs = stairs;
    else if (this.onStairs === 0) this.stairs = null;
    const toward = (now: number, target: number, most: number) => clamp(target, now - most, now + most);
    const most = dt / STAIRS_SECONDS;
    this.onStairs = toward(this.onStairs, (stairs?.on ?? 0) * (1 - this.low.x), atOnce ? 1 : most);
    this.near = toward(this.near, frame.floorAt && !this.move?.air ? 1 : 0, most);
    if (frame.floorAt || this.near === 0) this.floorAt = frame.floorAt;
    if (this.stairs) this.climb = this.climbOf(1);
  }

  /**
   * What steps these stairs are climbed with, taken so much longer than the
   * stairs' own: so much of the recorded climb that they go up as far, so much
   * of the walk that they go on as far, and standing for the rest. On the way
   * down there is no recording, and it is all walk.
   */
  private climbOf(longer: number): Climb {
    const { tread, rise } = this.stairs!;
    const { fits } = this;
    const fast = 1 / this.clips.stairsUpRun.seconds;
    const t = clamp((this.tier.x / this.cycle - CLIMB_WALKS) / (fast - CLIMB_WALKS), 0, 1);
    const between = (a: number, b: number) => a + (b - a) * t;
    const up = between(fits.stairsUp.stride, fits.stairsUpRun.stride);
    const on = between(fits.walk.stride, fits.run.stride);
    const high = between(fits.stairsUp.rise, fits.stairsUpRun.rise);
    const climbs = rise > 0 ? clamp(Math.min((2 * rise) / high, (on - this.cycle) / (on - up)), 0, 1) : 0;
    const steps = clamp(climbs + (this.cycle * longer - climbs * up) / on, climbs, 1);
    const shares: Array<[StepName, number]> = [
      ["stairsUp", climbs * (1 - t)],
      ["stairsUpRun", climbs * t],
      ["walk", (steps - climbs) * (1 - t)],
      ["run", (steps - climbs) * t],
    ];
    const all: Array<[StepName | IdleName, number]> = [...shares, ["stand", 1 - steps]];
    const ahead = all.reduce((sum, [name, share]) => sum + share * fits[name].stance.z, 0);
    const lies = all.reduce((sum, [name, share]) => sum + share * fits[name].stance.y, 0);
    return { shares, ahead, lift: (rise / tread) * ahead - lies, steeper: (2 * rise - climbs * high) / this.cycle };
  }

  /** The ground a cycle takes on the way to stairs, from what it takes elsewhere: nearer and nearer what makes the steps as quick as theirs. */
  private nearStairs(flat: number, speed: number): number {
    const { stairs } = this;
    if (!stairs || this.low.x > 0.5 || speed <= STANDING_SPEED) return flat;
    const near = clamp(1 - stairs.before / MEET_FROM, 0, 1) * clamp(1 + stairs.left / MEET_FROM, 0, 1);
    return flat * Math.pow((speed * 2 * stairs.seconds) / flat, near);
  }

  /** The phase for a place along the stairs' steps, but for which foot. */
  private phaseAt(along: number): number {
    return MID_STAND + (along + this.climb.ahead) / this.cycle;
  }

  /** How much longer the steps are taken than the ground they cover, for a foot to come down on the middle of a step. */
  private longer(stride: number): number {
    const { stairs } = this;
    if (!stairs || stairs.before > MEET_FROM || stairs.left <= 0 || this.low.x > 0.5) return 1;
    const { before, tread } = stairs;
    // On the way there the steps come down evenly to the stairs' own.
    const even = stride - this.cycle;
    const mean = Math.abs(even) < 0.01 ? stride : even / Math.log(stride / this.cycle);
    const off = halfTurn(this.phaseAt(0) + (before > 0 ? -before / mean : this.upStairs / this.cycle) - this.phase);
    const over = before > 0 ? Math.max(before, 1.5 * tread) : this.cycle;
    return clamp(1 / Math.max(0.1, 1 + (off * mean) / over), MEET_LEAST, MEET_MOST);
  }

  /** On stairs a foot in the air goes a little further or less far, to come down on the middle of a step; near other steps, to come down on one or before it. */
  private aimFeet(dt: number): void {
    this.feet.forEach((foot, k) => {
      if (this.move || this.standing) spring(foot.shift, 0, SHIFT_HALF_LIFE, dt);
      else if (!foot.swings) foot.shift.v = 0;
      else {
        const lands = this.landsAhead(k as 0 | 1);
        const shift = this.stairs ? this.toStep(lands) : this.offEdge(k as 0 | 1, lands);
        foot.lands = lands + shift;
        spring(foot.shift, shift, SHIFT_HALF_LIFE, dt);
      }
    });
  }

  /** How far ahead of where the body is the clips' foot comes down, its middle (m). In a stop, that is where it stands at the end of it. */
  private landsAhead(k: 0 | 1): number {
    const middle = this.along(this.feet[k]!.middle);
    if (this.stop) return this.stop.distance - this.stop.travelled + this.stands(k) + middle;
    const down = k / 2;
    const steps = this.locomotionParts(down).reduce((sum, part) => sum + part.weight * this.footIn(part, k, part.at, scratchA).z, 0);
    return wrap01(down - this.phase) * this.ground + steps + middle;
  }

  /** How far it is from there to the middle of the step it is on (m); off the stairs, nought. */
  private toStep(lands: number): number {
    const { stairs } = this;
    if (!stairs) return 0;
    const { before, past, left, rise, tread } = stairs;
    const first = before > 0 ? before : -past;
    const n = Math.round((lands - first) / tread);
    const at = first + n * tread - (rise > 0 ? TOES_CLEAR : 0);
    if ((before > 0 && n < 0) || at > left + tread / 2) return 0;
    return (1 - this.low.x) * clamp(at - lands, -SHIFT_MOST, SHIFT_MOST);
  }

  /** How much further it has to come down to be on a step, or less far for its toes to be before it (m). */
  private offEdge(k: 0 | 1, lands: number): number {
    if (this.near <= 0 || !this.floorAt) return 0;
    const tip = Math.max(HALF_FOOT, this.feet[k]!.tip * Math.abs(Math.cos(this.rig!.bearing)));
    const floorAt = (far: number) => {
      wanted.set(this.last.ankle[k].x, 0, lands + far).applyMatrix4(this.rig!.frame);
      return this.floorAt!(wanted.x, wanted.z) ?? -Infinity;
    };
    const under = floorAt(0) + STANDS_HIGHER;
    let far = EDGE;
    while (far < tip + EDGE && floorAt(far) <= under) far += EDGE;
    if (far >= tip + EDGE) return 0;
    return this.near * (far <= ONTO_STEP ? far : Math.max(far - 2 * EDGE - tip, -SHIFT_MOST));
  }

  /** On stairs, a stop goes on to where the feet stand on the middle of a step. */
  private stopOnStairs(speed: number): Stop | null {
    const { stairs } = this;
    if (!stairs || this.onStairs <= 0 || stairs.left <= 0) return null;
    const to = -this.fits.stand.stance.z;
    const least = (speed * speed) / (2 * STAIRS_BRAKE);
    const distance = least + wrap01((to - this.upStairs - least) / stairs.tread) * stairs.tread;
    const by = distance / this.cycle;
    return { from: this.phase, by: Math.max(0.02, by + halfTurn(this.phaseAt(to) - this.phase - by)), distance, travelled: 0, pace: 1 };
  }

  /** The arms' clips are the legs'. */
  private follow(): void {
    this.arms.x = this.tier.x;
    this.arms.v = this.tier.v;
  }

  /** How far to the left of the body the feet that stand are (m). */
  private underLeft(): number {
    const standing = this.feet.filter((foot) => foot.held);
    scratchM.copy(this.rig!.frame).invert();
    return standing.reduce((sum, foot) => sum + foot.toe.getWorldPosition(scratchA).applyMatrix4(scratchM).x / standing.length, 0);
  }

  /** The idles breathe on their own time, from the start each time they are come back to. */
  private idle(dt: number): void {
    const still = this.move ? 0 : 1 - this.weight.x;
    const seen = { stand: still * (1 - this.low.x), crouch: still * this.low.x };
    for (const name of IDLES) this.idled[name] = seen[name] > 1e-3 ? this.idled[name] + dt / this.clips[name].seconds : 0;
  }

  /** Crouched, the feet come to a stand at once and the hips take their time going down. After a move they are where the pose has them. */
  private settle(dt: number, afterMove: boolean): void {
    const stepping = this.loops(this.tier.x).reduce((sum, [name, share]) => sum + share * this.raised[name], 0);
    const still = (1 - this.low.x) * this.raised.walk;
    const high = this.move ? 0 : still + (stepping - still) * this.weight.x;
    if (this.move || afterMove) {
      this.settled.x = high;
      this.settled.v = 0;
    } else spring(this.settled, high, SETTLE_HALF_LIFE, dt);
    this.unsettled = this.settled.x - high;
  }

  /** How high a clip has the hips, over all of it (m). */
  private hipsHeight(name: GaitName | IdleName): number {
    const clip = this.clips[name];
    let sum = 0;
    for (let i = 0; i < clip.samples; i++) sum += this.rig!.hipsIn(clip, i / clip.samples, this.fits[name].floor, scratchA).y;
    return sum / clip.samples;
  }

  /**
   * Start with the foot that is further back, or to the side with the foot on
   * that side, from the moment of the walk whose standing foot is where this
   * body's standing foot already is.
   */
  private chooseFirstFoot(): void {
    const [left, right] = this.feet as [Foot, Foot];
    const across = Math.sin(this.rig!.bearing);
    // How much further back than it stands the left is than the right.
    const behind = this.backness(left) - this.backness(right) + this.rig!.apart * across;
    const toSide = Math.abs(across) > 0.5 && Math.abs(behind) < LEADS;
    const stand = (toSide ? across > 0 : behind > 0.02) ? 1 : 0;
    if (this.onStairs > 0.5) {
      this.phase = wrap01(this.phaseAt(this.upStairs) + stand / 2 - STARTS_SOONER);
      this.aim = 1;
      return;
    }
    const z = -this.backness(this.feet[stand]!);
    const { steps } = this;
    const middle = this.passing(stand === 0 ? "left" : "right");
    let best = Infinity;
    for (let d = -0.12; d <= 0.1; d += 0.01) {
      const gap = Math.abs(steps.reduce((sum, [fit, share]) => sum + share * trackPlace(fit.tracks[stand], middle + d, scratchA).z, 0) - z);
      if (gap < best) {
        best = gap;
        this.phase = wrap01(middle + d);
      }
    }
    this.aim = 1;
  }

  private backness(foot: Foot): number {
    return -foot.ankle.getWorldPosition(scratchA).applyMatrix4(scratchM.copy(this.rig!.frame).invert()).z;
  }

  /** The walking clips at a speed and each one's share, standing up or crouched. */
  private loops(speed: number, crouchedSpeed = speed): Array<[GaitName, number]> {
    const { walk, run, crouchWalk, crouchRun } = this.speeds;
    const low = this.low.x;
    const t = clamp((speed - walk) / (run - walk), 0, 1);
    const c = clamp((crouchedSpeed - crouchWalk) / (crouchRun - crouchWalk), 0, 1);
    const shares: Array<[GaitName, number]> = [
      ["walk", (1 - t) * (1 - low)],
      ["run", t * (1 - low)],
      ["crouchWalk", (1 - c) * low],
      ["crouchRun", c * low],
    ];
    return shares.filter(([, share]) => share > 0);
  }

  /** One cycle's ground at this speed, at the clips' own step length (m). */
  private stride(speed: number): number {
    const { ways } = this;
    return this.loops(speed).reduce((s, [name, w]) => s + w * ways.reduce((sum, [way, share]) => sum + share * this.fitFor(name, way).stride, 0), 0);
  }

  /** Whether a foot whose ball is `height` above the floor is standing on it. */
  private down({ side, held }: Foot, height: number): boolean {
    if (this.move) {
      const { down } = this.moveClip!;
      if (this.move.air || !down) return false;
      // A foot a travelling move stood on stays where it is until the move lifts it off the floor.
      if (held && height < LIFTED && this.moveClip!.travel) return true;
      return height < LIFTED * 2 && down[side].some((span) => within(this.move!.at, span));
    }
    if (height > (this.stop && this.onStairs > 0 && !held ? LIFTED_STAIRS : LIFTED)) return false;
    return this.stepping < 0.25 || (this.rests && height < RESTS_UNDER) || this.grips(side, this.phase);
  }

  /** Whether it comes to rest, or is at rest, wherever it was in a step. */
  private get rests(): boolean {
    return this.free && !this.move && (this.aim < this.weight.x - 0.01 || this.stepping < 0.25);
  }

  /** Whether the steps have a foot on the floor at a place in them. */
  private grips(side: GaitSide, at: number): boolean {
    let start = 0;
    let end = 0;
    let all = 0;
    const { ways } = this;
    const steps: Array<[GaitClip, number]> =
      this.onStairs < 1 ? this.loops(this.tier.x).flatMap(([name, w]) => ways.map(([way, share]): [GaitClip, number] => [this.clipFor(name, way), w * share * (1 - this.onStairs)])) : [];
    const climbs = this.climb.shares.reduce((sum, [, share]) => sum + share, 0);
    if (this.onStairs > 0 && climbs > 0) steps.push(...this.climb.shares.map(([name, w]): [GaitClip, number] => [this.clips[name], (w * this.onStairs) / climbs]));
    for (const [clip, w] of steps) {
      const contact = clip[side];
      if (!contact) continue;
      start += w * contact.grip[0];
      end += w * contact.grip[1];
      all += w;
    }
    return all > 0 && inSpan(at, [start / all, end / all]);
  }

  // ------------------------------------------------------------- the moves

  /** The clip for a move, left or right, whichever is nearer what the feet are doing. */
  private variant(move: MoveFrame): GaitClip {
    const plain = this.clips.moves[move.name];
    const other = this.clips.mirrored[move.name];
    if (move.mirrored !== undefined) return (move.mirrored && other) || plain;
    if (!other || this.drawn < 2) return plain;
    const cost = (clip: GaitClip) =>
      this.feetApart([{ clip, weight: 1, floor: 0, at: move.at, rate: move.rate }]);
    return cost(other) < cost(plain) ? other : plain;
  }

  /** How far a move's feet are from the feet last drawn, their speeds counted in (m squared). */
  misfit(name: MoveName, at: number, rate: number, mirrored: boolean): number {
    const clip = (mirrored && this.clips.mirrored[name]) || this.clips.moves[name];
    return this.rig && this.drawn > 1 ? this.feetApart([{ clip, weight: 1, floor: 0, at, rate }]) : 0;
  }

  /** Whether the body is on a foot, or with both off the floor, coming down on it. */
  on(side: GaitSide): boolean {
    if (this.feet.some((foot) => foot.held)) return this.feet.some((foot) => foot.side === side && foot.held);
    return side === (this.phase < 0.5 ? "right" : "left");
  }

  /**
   * How fast the body may turn to its left (`way` 1) or right (-1) at `speed`
   * (rad/s) for the feet that stand to stay where they are: a foot put down
   * well ahead trails out to the side as the body turns over it.
   */
  turnRoom(way: number, speed: number): number {
    let most = Infinity;
    if (this.move || !this.rig) return most;
    scratchM.copy(this.rig.frame).invert();
    for (const foot of this.feet) {
      if (!foot.held) continue;
      const z = foot.toe.getWorldPosition(scratchA).applyMatrix4(scratchM).z;
      if (z < TRAILS_FROM) continue;
      axis.set(1, 0, 0).applyQuaternion(this.rig.frameTurn);
      const trailed = -way * foot.offset.dot(axis);
      most = Math.min(most, (2 * Math.max(0.5, speed) * Math.max(0, TRAILS_MOST - trailed)) / (z * z));
    }
    return Math.max(TURNS_LEAST, most);
  }

  /** The body's size against the clips' own. */
  get scale(): number {
    return this.rig?.scale ?? 1;
  }

  /** How far the feet of some parts are from the feet last drawn, their speeds counted in. */
  private feetApart(parts: readonly Part[]): number {
    let sum = 0;
    for (const k of [0, 1] as const) {
      const speed = this.footMoves(parts, k);
      sum += feetAt.distanceToSquared(this.last.ankle[k]) + speed * SPEED_COUNTS * SPEED_COUNTS;
    }
    return sum;
  }

  /** Where the parts of a pose have a foot, in `feetAt`, and how far off its speed is from the foot last drawn's (m/s squared). */
  private footMoves(parts: readonly Part[], k: 0 | 1): number {
    feetAt.set(0, 0, 0);
    feetWere.set(0, 0, 0);
    for (const part of parts) {
      feetAt.addScaledVector(this.footIn(part, k, part.at, scratchA), part.weight);
      feetWere.addScaledVector(this.footIn(part, k, part.at - part.rate * A_MOMENT, scratchA), part.weight);
    }
    feetWere.sub(feetAt).multiplyScalar(-1 / A_MOMENT);
    speedWas.copy(this.last.ankle[k]).sub(this.before.ankle[k]).multiplyScalar(1 / this.between);
    return speedWas.distanceToSquared(feetWere);
  }

  /** Where a part of the pose has a foot's ankle at a place in its clip. */
  private footIn({ clip, goes = 0 }: Part, k: 0 | 1, at: number, into: Vector3): Vector3 {
    return turnPlace(trackPlace(this.rig!.fit(clip).tracks[k], at, into), goes);
  }

  /** Back to walking or standing from a move: at full stride for the speed, from the moment whose feet fit best. */
  private rejoin(speed: number, share: number): void {
    this.rejoined = true;
    this.weight.x = this.aim = share;
    this.weight.v = this.tier.v = this.low.v = 0;
    this.tier.x = speed;
    this.follow();
    this.standing = share === 0;
    this.idled.stand = this.idled.crouch = 0;
    if (share === 0) {
      this.phase = this.passing("right");
      return;
    }
    this.phaseRate = speed / (this.stride(speed) * Math.max(0.35, share));
    this.suitFeet();
  }

  /** The place in the steps whose feet are nearest those last drawn. */
  private suitFeet(): void {
    let best = Infinity;
    for (let i = 0; i < 64; i++) {
      const cost = this.feetApart(this.locomotionParts(i / 64));
      if (cost >= best) continue;
      best = cost;
      this.phase = i / 64;
    }
  }

  // ------------------------------------------------------------- gestures

  /** A bone's share of a gesture: from the waist up, and only the arms that take part. */
  private gestureShare(clip: GaitClip): number[] {
    const { bones, parents } = this.clips.skeleton;
    // An arm takes part where it is nowhere near hanging at the side.
    const busy = (side: string): boolean => {
      const arm = bones.indexOf(`${side}Arm`);
      const fore = bones.indexOf(`${side}ForeArm`);
      let most = 0;
      for (const bone of [arm, fore]) {
        if (bone < 0) continue;
        sampleTurn(this.clips.stand, 0, bone, bones.length, scratchQ);
        for (let n = 0; n < clip.samples; n++) most = Math.max(most, scratchQ.angleTo(sampleTurn(clip, n / clip.samples, bone, bones.length, blend)));
      }
      return most > 0.6;
    };
    const arms = { Left: busy("Left"), Right: busy("Right") };
    const share: number[] = [];
    bones.forEach((name, i) => {
      const side = name.startsWith("Left") ? "Left" : name.startsWith("Right") ? "Right" : null;
      const above = parents[i]! < 0 ? 0 : share[parents[i]!]!;
      const limb = side ? name.slice(side.length) : "";
      if (/^(UpLeg|Leg|Foot|ToeBase)/.test(limb)) share.push(0);
      else if (side && limb === "Shoulder") share.push(arms[side] ? 1 : 0);
      else share.push(GESTURE_SHARE[name] ?? (side ? above : 1));
    });
    return share;
  }

  private stepGesture(dt: number, frame: GaitFrame): void {
    const g = this.gesture;
    if (!g) return;
    // The floor, a jump or a step takes the body back from a whole-body gesture.
    if (this.move || (g.whole && (frame.speed > STANDING_SPEED || frame.crouched))) g.ending = true;
    if (this.move) this.nextGesture = null;
    g.at += dt / g.clip.seconds;
    if ((g.times - g.at) * g.clip.seconds < GESTURE_TAIL) g.ending = true;
    spring(this.gesturing, g.ending ? 0 : 1, GESTURE_HALF_LIFE, dt);
    this.gesturing.x = clamp(this.gesturing.x, 0, 1);
    if (g.ending && this.gesturing.x < 0.015) {
      this.gesture = this.nextGesture;
      this.nextGesture = null;
      this.gesturing.x = this.gesturing.v = 0;
    }
  }

  // -------------------------------------------------------------- the pose

  private moveParts(): Part[] {
    const clip = this.moveClip!;
    const { at, rate } = this.move!;
    return [{ clip, weight: 1, floor: this.rig!.fit(clip).floor, at, rate }];
  }

  private locomotionParts(phase: number): Part[] {
    const w = this.weight.x;
    const low = this.low.x;
    const on = this.onStairs;
    const { bearing } = this.rig!;
    const { ways } = this;
    const parts: Part[] = [];
    // A step goes the way the body does, and its body is turned to face where that faces. Standing, all of it is.
    const add = (name: StepName | IdleName, weight: number, arms: number, at: number, rate: number, goes = 0) => {
      if (weight > 0 || arms > 0) parts.push({ clip: this.clips[name], weight, arms, floor: this.fits[name].floor, at, rate, faces: -bearing, goes });
    };
    const climbs = new Map(on > 0 ? this.climb.shares.map(([name, share]): [StepName, number] => [name, share * on * this.climbing.x]) : []);
    const stands = on - [...climbs.values()].reduce((sum, share) => sum + share, 0);
    for (const name of IDLES) {
      const weight = (1 - on) * (1 - w) * (name === "crouch" ? low : 1 - low) + (name === "stand" ? stands : 0);
      add(name, weight, weight, this.idled[name], 1 / this.clips[name].seconds, -bearing);
    }
    const legs = new Map(this.loops(this.tier.x));
    const arms = new Map(this.loops(this.tier.x, this.arms.x));
    const ahead = ways.reduce((sum, [way, share]) => sum + (way ? 0 : share), 0);
    for (const name of LOOPS) {
      const climb = climbs.get(name) ?? 0;
      const flat = (1 - on) * w * ahead * (legs.get(name) ?? 0);
      // Round a curve, the walk's and the run's legs and trunk are the recorded walk or run round one; their arms stay their own.
      // Not by steps: those curves were on level ground, and there the feet go on the steps.
      const bends = name === "walk" || name === "run" ? name : null;
      const bent = bends ? flat * (1 - this.near) * Math.min(1, Math.abs(this.bend.x) / this.pulled(bends)) : 0;
      add(name, flat - bent + climb, (1 - on) * w * ahead * (arms.get(name) ?? 0) + climb, phase, this.phaseRate);
      if (bends && bent > 0) {
        const clip = this.clips[`${bends}Bend`][this.bend.x > 0 ? "left" : "right"];
        parts.push({ clip, weight: bent, arms: 0, floor: this.rig!.fit(clip).floor, at: phase, rate: this.phaseRate, faces: -bearing });
      }
      for (const [way, share] of ways) {
        const legsShare = (1 - on) * w * share * (legs.get(name) ?? 0);
        const armsShare = (1 - on) * w * share * (arms.get(name) ?? 0);
        if (!way || (legsShare <= 0 && armsShare <= 0)) continue;
        const clip = this.clipFor(name, way);
        parts.push({ clip, weight: legsShare, arms: armsShare, floor: this.rig!.fit(clip).floor, at: phase, rate: this.phaseRate, faces: angle(clip.bearing! - bearing) });
      }
    }
    for (const name of CLIMBS) add(name, climbs.get(name) ?? 0, climbs.get(name) ?? 0, phase, this.phaseRate);
    return parts;
  }

  /** The pose as it is now, or as it was `ago` seconds back in the same clips. */
  private evaluate(into: Pose, ago: number): void {
    const rig = this.rig!;
    const { bones } = this.clips.skeleton;
    let { parts } = this;
    const g = this.gesture && this.gesturing.x > 0 ? this.gesture : null;
    if (g?.whole && this.gesturing.x > 0) {
      const x = this.gesturing.x;
      parts = parts.map((part) => ({ ...part, weight: part.weight * (1 - x), arms: (part.arms ?? part.weight) * (1 - x) }));
      parts.push({ clip: g.clip, weight: x, floor: rig.fit(g.clip).floor, at: g.at, rate: 1 / g.clip.seconds, faces: -rig.bearing, goes: -rig.bearing });
    }
    into.hips.set(0, 0, 0);
    for (const k of [0, 1] as const) {
      into.ankle[k].set(0, 0, 0);
      into.turn[k].set(0, 0, 0, 0);
    }
    for (const q of into.q) q.set(0, 0, 0, 0);
    for (const part of parts) {
      const { clip, weight, arms = weight, floor, at, rate, faces = 0, goes = 0 } = part;
      const u = at - rate * ago;
      into.hips.addScaledVector(turnPlace(rig.hipsIn(clip, u, floor, scratchA), goes), weight);
      into.q.forEach((q, i) => {
        sampleTurn(clip, u, i, bones.length, scratchQ);
        addTurn(q, i === 0 ? turnAbout(scratchQ, faces) : scratchQ, this.armBones[i] ? arms : weight);
      });
      const { tracks } = rig.fit(clip);
      for (const k of [0, 1] as const) {
        into.ankle[k].addScaledVector(this.footIn(part, k, u, scratchA), weight);
        addTurn(into.turn[k], turnAbout(trackTurn(tracks[k], u, scratchQ), faces), weight);
      }
    }
    into.hips.y += this.unsettled;
    for (const q of into.q) q.normalize();
    for (const k of [0, 1] as const) into.turn[k].normalize();
    this.putOnStairs(into);
    if (g && !g.whole) {
      const u = g.at - ago / g.clip.seconds;
      into.q.forEach((q, i) => {
        const share = g.share[i]! * this.gesturing.x;
        if (share > 0) turnToward(q, sampleTurn(g.clip, u, i, bones.length, scratchQ), share);
      });
    }
  }

  /** Onto the line through the steps' middles, which is the floor's own before the stairs begin and past where they end. */
  private putOnStairs(pose: Pose): void {
    const share = this.move ? 0 : this.onStairs * this.climbing.x;
    if (share <= 0) {
      for (const k of [0, 1] as const) pose.ankle[k].z += this.feet[k]!.shift.x;
      return;
    }
    const { before, left, rise, tread } = this.stairs!;
    const { ahead, lift, steeper } = this.climb;
    const slope = rise / tread;
    const off = (z: number, shift = 0) => lift + slope * (clamp(z + shift, before, left) - clamp(0, before, left) - z);
    pose.hips.y += share * off(ahead);
    for (const k of [0, 1] as const) {
      const leg = this.feet[k]!;
      scratchA.copy(leg.middle).applyQuaternion(scratchQ.copy(pose.turn[k]).multiply(blend.copy(leg.turnRest).invert()));
      const z = pose.ankle[k].z + scratchA.z;
      pose.ankle[k].y += share * (off(z, leg.shift.x) + steeper * (z - ahead));
      pose.ankle[k].z += leg.shift.x;
    }
  }

  /** A little into a change of speed. A bend's lean is the recorded walker's or runner's. */
  private lean(dt: number): void {
    const rig = this.rig!;
    const on = this.move ? 0 : 1;
    spring(this.pitch, on * clamp(this.rise * LEAN, -LEAN_MAX * 0.6, LEAN_MAX), LEAN_HALF_LIFE, dt);
    const share = 1 / Math.max(1, rig.spine.length);
    for (const bone of rig.spine) {
      bone.updateWorldMatrix(true, false);
      // About the body's own left-right axis.
      axis.set(1, 0, 0).applyQuaternion(rig.frameTurn);
      premultiplyWorld(bone, scratchQ.setFromAxisAngle(axis, this.pitch.x * share));
    }
  }

  /** How hard the recorded walker or runner round a curve was pulled to the side (m/s/s). The body's own pull is `bend`, to the left positive. */
  private pulled(name: "walk" | "run"): number {
    const { turns = 0, distance, seconds } = this.clips[`${name}Bend`].left;
    return Math.max(1e-3, turns * (distance / seconds));
  }

  // -------------------------------------------------------------- the feet

  /** The floor under the points of a foot's sole, no further than `most` along it from its middle, now and `goes` further on: how high each is, and the point. */
  private *underSole(foot: Foot, most: number, goes: readonly number[]): Generator<[floor: number, point: number]> {
    // Not from its ankle to its ball: those are one over the other as it goes up on its toes.
    ahead.set(Math.sin(foot.faces), 0, Math.cos(foot.faces));
    const goesOn = this.onward(foot);
    onward.set(Math.sin(goesOn), 0, Math.cos(goesOn));
    scratchB.addVectors(toeAt, ankleAt).divideScalar(2);
    for (const { on, at } of foot.sole) {
      on.localToWorld(scratchA.copy(at));
      // Where it is along the foot, and to the side of that.
      const along = wanted.subVectors(scratchA, scratchB).dot(ahead);
      const x = scratchA.x + foot.offset.x - ahead.x * along;
      const z = scratchA.z + foot.offset.z - ahead.z * along;
      for (const far of goes) {
        const to = clamp(along, -most, most);
        const y = this.floorAt!(x + ahead.x * to + onward.x * far, z + ahead.z * to + onward.z * far);
        if (y !== null) yield [y, scratchA.y];
      }
    }
  }

  /** How high the step under a foot is over the body's own floor (m); nought away from steps, or where it is nowhere near the foot. */
  private stepUnder(foot: Foot): number {
    const was = foot.held ? foot.floor : null;
    foot.floor = null;
    if (this.near <= 0 || !this.floorAt) return 0;
    const onStairs = this.move ? 0 : this.onStairs;
    const sole = Math.min(toeAt.y - foot.toeRest, ankleAt.y - foot.ankleRest);
    const limit = NEAR_LIMIT + (STEP_LIMIT - NEAR_LIMIT) * onStairs;
    let outOfReach = false;
    const highest = (most: number) => {
      let y = -Infinity;
      for (const [floor] of this.underSole(foot, most, [0]))
        if (floor <= sole + limit) y = Math.max(y, floor);
        else outOfReach = true;
      return y;
    };
    const stays = was !== null && highest(STANDS_STILL) < was + STANDS_HIGHER;
    const y = stays ? was : highest(STANDS_ON);
    if (Math.abs(y - sole) > limit) return 0;
    // The one it cannot reach yet it may the next moment.
    foot.floor = outOfReach ? null : y;
    return y - groundAt.y;
  }

  /** How far a foot in the air has to be raised to clear the steps under it, and those it is about to be over (m). */
  private clearOfSteps(foot: Foot): number {
    const onStairs = this.move ? 0 : this.onStairs;
    const most = this.stairs ? this.stairs.tread / 2 - CLEAR_SPARE : STANDS_ON;
    const goes = this.move ? 0 : Math.max(0, Math.min(foot.goes * (this.stairs ? CLEAR_AHEAD : CLEAR_AHEAD_NEAR), this.toLand(foot)));
    // Off stairs the clips' floor is flat, and the step's own is what it swings over.
    let clear = onStairs > 0 ? 0 : -NEAR_LIMIT;
    for (const [floor, point] of this.underSole(foot, most, [0, goes / 2, goes])) clear = Math.max(clear, floor - point);
    return clear;
  }

  /** How far a foot in the air is from where it comes down on the stairs (m). */
  private toLand(foot: Foot): number {
    wanted.copy(toeAt).add(ankleAt).divideScalar(2).add(foot.offset).applyMatrix4(scratchM.copy(this.rig!.frame).invert());
    return foot.lands - wanted.z;
  }

  /** How much more has to be added to a foot's height near steps than was, for what the body is raised and lowered over them not to take the foot along: one that is down at all, one that is not but for the clips' own (m). */
  private stays(foot: Foot, sole: number, air: boolean): number {
    const { was } = foot;
    const ground = groundAt.y;
    foot.was = { sole: sole + ground, ground };
    if (!was || air || this.stairs) return 0;
    return this.near * (foot.held ? was.sole - foot.was.sole : Math.max(0, was.ground - ground));
  }

  /** A foot that is going on already, towards a step higher than it is, is let go at once, to be up there in time. */
  private leaves(foot: Foot): boolean {
    return !this.move && !this.stairs && this.near > 0 && foot.goes > LEAVES && this.clearOfSteps(foot) > foot.offset.y + LEAVES_UNDER;
  }

  /** Which way a foot in the air goes over the ground (rad): where it points, or where the body goes if that is another way. */
  private onward({ faces }: Foot): number {
    const { bearing, frameTurn } = this.rig!;
    return bearing === 0 ? faces : faces + angle(yawOf(frameTurn) - faces) * Math.min(1, Math.abs(bearing) / STAIRS_AHEAD);
  }

  /** A foot going up over the edge of a step waits before it while it is not high enough. */
  private waits(foot: Foot): void {
    const goesOn = this.onward(foot);
    ahead.set(Math.sin(goesOn), 0, Math.cos(goesOn));
    let back = 0;
    for (const { on, at } of foot.sole) {
      on.localToWorld(scratchA.copy(at)).add(foot.offset);
      const inStep = (by: number) => (this.floorAt!(scratchA.x - ahead.x * by, scratchA.z - ahead.z * by) ?? -Infinity) - scratchA.y > WAITS_FROM;
      if (!inStep(back)) continue;
      let by = back + EDGE;
      while (by < WAITS_MOST && inStep(by)) by += EDGE;
      if (by < WAITS_MOST) back = by;
    }
    back *= this.near * Math.max(0, 1 - Math.abs(this.turnRate) / BEND_FULL);
    if (back === 0) return;
    foot.offset.addScaledVector(ahead, -back);
    const on = foot.offsetSpeed.x * ahead.x + foot.offsetSpeed.z * ahead.z;
    if (on > 0) foot.offsetSpeed.addScaledVector(ahead, -on);
  }

  /** How high the lowest of a foot's heel, ball and the two sides of its ball is in the pose, each of them on the floor at rest (m). */
  private lowestSole(foot: Foot): number {
    const heel = foot.sole[0]!;
    const ball = foot.sole[1]!;
    let y = Math.min(heel.on.localToWorld(soleAt.copy(heel.at)).y, ball.on.localToWorld(soleAt.copy(ball.at)).y);
    for (const { on, at } of foot.sides) y = Math.min(y, on.localToWorld(soleAt.copy(at)).y);
    return y;
  }

  /** How far the pose tips a foot, heel over ball (rad). */
  private tipped(foot: Foot): number {
    const [heel, ball] = foot.sole;
    heel!.on.localToWorld(ahead.copy(heel!.at)).sub(ball!.on.localToWorld(wanted.copy(ball!.at)));
    return Math.atan2(ahead.y, Math.hypot(ahead.x, ahead.z));
  }

  private plant(foot: Foot, dt: number): void {
    foot.toe.getWorldPosition(toeAt);
    foot.ankle.getWorldPosition(ankleAt);
    foot.thigh.getWorldPosition(hipAt);
    groundAt.setFromMatrixPosition(this.rig!.frame);
    const air = this.move?.air ?? false;
    const onStairs = this.move ? 0 : this.onStairs;
    // Which way the pose points the foot, in the world.
    const points = yawOf(this.rig!.frameTurn) + yawOf(scratchQ.copy(this.now.turn[foot.side === "left" ? 0 : 1]).multiply(blend.copy(foot.turnRest).invert()));
    foot.faces = points + foot.twist.x;
    const stands = this.stepUnder(foot);
    // Off stairs the clips' own floor is flat.
    const down = this.down(foot, toeAt.y - foot.toeRest - groundAt.y - stands * onStairs) && !this.leaves(foot);
    foot.swings = !down;
    const far = Math.hypot(foot.offset.x, foot.offset.z);
    // Coming to rest wherever it is in a step, one foot goes to its place and then the other.
    const { rests } = this;
    const steps = !this.move && (this.taking > 0 || rests);
    const other = this.feet[foot === this.feet[0] ? 1 : 0]!;
    const waits = rests && !other.held && (other.swings || other.spent);
    if (!down || (steps && far < STEPS_DOWN)) {
      foot.held &&= down;
      foot.spent = false;
    }
    if (down && !foot.held && !foot.spent) {
      foot.held = true;
      foot.hold.copy(toeAt).add(foot.offset);
      foot.holdYaw = points + foot.twist.x;
      foot.room = this.taking > 0 ? HOLD_LIMIT_WAY : HOLD_LIMIT;
    }
    foot.need = 0;
    if (foot.held) {
      wanted.set(foot.hold.x - toeAt.x, 0, foot.hold.z - toeAt.z);
      const still = this.move ? !this.moveClip!.travel : this.stepping < 0.25;
      const bend = HOLD_LIMIT_BEND + (HOLD_LIMIT_BEND_LOW - HOLD_LIMIT_BEND) * this.low.x;
      foot.room = Math.max(foot.room, HOLD_LIMIT + (bend - HOLD_LIMIT) * Math.min(1, Math.abs(this.turnRate) / BEND_FULL));
      // A travelling move that stands on this foot holds it as far as it can reach, as a turn's bend does at its lowest.
      if (this.move && !this.move.air && this.moveClip!.travel) foot.room = Math.max(foot.room, HOLD_LIMIT_BEND_LOW);
      // It turns on its ball: where the foot turned from the pose has its ankle is what bends the leg.
      const most = Math.max(still ? TWIST_LIMIT_STANDING : TWIST_LIMIT, Math.abs(foot.twist.x) - PIVOT_RATE * dt);
      const twist = clamp(angle(foot.holdYaw - points), -most, most);
      scratchA.subVectors(ankleAt, toeAt).applyQuaternion(scratchQ.setFromAxisAngle(UP, twist)).add(toeAt).add(wanted);
      const bends = this.free ? Math.hypot(scratchA.x - ankleAt.x, scratchA.z - ankleAt.z) : Infinity;
      scratchA.y += foot.offset.y * this.near;
      // Bending the knees a little keeps the foot within reach.
      const across = Math.hypot(scratchA.x - hipAt.x, scratchA.z - hipAt.z);
      const straight = foot.legLength * STRAIGHT;
      foot.need = across < straight ? Math.max(0, hipAt.y + this.stoop.x - scratchA.y - Math.sqrt(straight * straight - across * across)) : 0;
      if (Math.min(bends, wanted.length()) > (waits ? HOLD_LIMIT_WAY : still ? HOLD_LIMIT_STANDING : foot.room) || scratchA.distanceTo(hipAt) > foot.legLength * (this.free && !this.move ? REACH_WAY : REACH) + (STOOP_STEPS - this.stoop.x) * this.near) {
        foot.held = false;
        foot.spent = true;
        this.slips ||= this.taking > 0 && !this.slipped && !still;
      } else {
        foot.holdYaw = points + twist;
        foot.twist.v = (twist - foot.twist.x) / dt;
        foot.twist.x = twist;
        foot.offsetSpeed.x = (wanted.x - foot.offset.x) / dt;
        foot.offsetSpeed.z = (wanted.z - foot.offset.z) / dt;
        foot.offset.x = wanted.x;
        foot.offset.z = wanted.z;
      }
    }
    const height = foot.offset.y;
    const rise = foot.offsetSpeed.y;
    if (!foot.held) {
      // Start the fade from rest: the speed of a pulled foot would throw it past the clip.
      foot.offsetSpeed.x = clamp(foot.offsetSpeed.x, -0.4, 0.4);
      foot.offsetSpeed.z = clamp(foot.offsetSpeed.z, -0.4, 0.4);
      // A foot on its way to the floor comes down into the bend the body is in.
      const swings = !down && !this.move;
      const lands = LANDS_AHEAD * this.stride(this.tier.x) * this.weight.x;
      const trails = (this.turnRate * lands * lands) / (2 * Math.max(0.5, this.lastSpeed));
      axis.set(1, 0, 0).applyQuaternion(this.rig!.frameTurn);
      scratchA.copy(axis).multiplyScalar(swings ? clamp(trails * INTO_BEND, -INTO_BEND_MAX, INTO_BEND_MAX) : 0).setY(foot.offset.y);
      foot.offset.sub(scratchA);
      fadeVector(foot.offset, foot.offsetSpeed, RELEASE_HALF_LIFE, dt);
      foot.offset.add(scratchA);
      foot.twist.v = clamp(foot.twist.v, -2, 2);
      spring(foot.twist, swings ? clamp(this.turnRate * TOE_IN, -TOE_IN_MAX, TOE_IN_MAX) : 0, RELEASE_HALF_LIFE, dt);
    }
    // The sole on the floor while it is down; never through it while it is not.
    const sole = Math.min(toeAt.y - foot.toeRest, ankleAt.y - foot.ankleRest) - groundAt.y;
    const most = NEAR_LIMIT + ((down ? STEP_LIMIT : CLEAR_LIMIT) - NEAR_LIMIT) * onStairs;
    const limit = FLOOR_LIMIT + (most - FLOOR_LIMIT) * this.near;
    const floor = air ? 0 : clamp(down ? stands - sole : this.near > 0 ? Math.max(stands * (1 - onStairs), this.clearOfSteps(foot)) : Math.max(0, -sole), -limit, limit);
    const over = steps && !foot.held ? Math.min(STEPS_OVER_MOST, STEPS_OVER * far) : 0;
    vertical.x = clamp(height + this.stays(foot, sole, air), Math.min(height, -limit), Math.max(height, limit));
    vertical.v = rise;
    foot.offset.y = spring(vertical, over > 0 ? Math.max(floor, (down ? -sole : 0) + over) : floor, FLOOR_HALF_LIFE, dt);
    foot.offsetSpeed.y = vertical.v;
    // Heel, ball and the sides of the ball stay out of the floor, however the pose tips or rolls the foot and however
    // long and wide it is, planted or not: lifted for this frame only, so the foot goes up again with the clip, not
    // after it. The toes bend up off the floor rather than go through it (`toesUp`).
    const floored = !air && this.near <= 0;
    const lift = floored ? Math.max(0, groundAt.y - this.lowestSole(foot) - foot.offset.y) : 0;
    if (!foot.held && !this.move && !this.stairs && this.near > 0 && foot.goes > 0) this.waits(foot);

    const twist = foot.twist.x;
    if (!foot.held) spring(foot.heel, 0, RELEASE_HALF_LIFE, dt);
    if (foot.offset.lengthSq() < 1e-8 && lift < 1e-6 && Math.abs(twist) < 1e-4 && foot.heel.x < 1e-3) {
      if (floored) this.toesUp(foot);
      return;
    }
    const upright = Math.max(0, HEEL_UPRIGHT - this.tipped(foot));
    foot.ankle.getWorldQuaternion(blend);
    scratchB.copy(ankleAt);
    if (Math.abs(twist) >= 1e-4) {
      // About the ball of the foot, the knee going some of the way with it.
      scratchQ.setFromAxisAngle(UP, twist);
      scratchB.sub(toeAt).applyQuaternion(scratchQ).add(toeAt);
      blend.premultiply(scratchQ);
      axis.subVectors(hipAt, ankleAt).normalize();
      premultiplyWorld(foot.thigh, scratchQ.setFromAxisAngle(axis, twist * KNEE_SHARE));
      foot.thigh.updateWorldMatrix(false, true);
    }
    scratchB.add(foot.offset);
    scratchA.copy(toeAt).add(foot.offset);
    scratchB.y += lift;
    scratchA.y += lift;
    ahead.set(Math.sin(points + twist), 0, Math.cos(points + twist));
    axis.crossVectors(UP, ahead);
    const raised = (heel: number) => wanted.subVectors(scratchB, scratchA).applyQuaternion(scratchQ.setFromAxisAngle(axis, heel)).add(scratchA);
    if (foot.held) {
      let heel = 0;
      const stretch = foot.legLength * (steps ? STRAIGHT_WAY : STRAIGHT);
      if (raised(0).distanceTo(hipAt) > stretch) {
        let most = HEEL_MAX;
        for (let i = 0; i < 8; i++) {
          const half = (heel + most) / 2;
          if (raised(half).distanceTo(hipAt) > stretch) heel = half;
          else most = half;
        }
      }
      spring(foot.heel, heel, HEEL_HALF_LIFE, dt);
    }
    foot.heel.x = Math.min(foot.heel.x, upright);
    if (foot.heel.x > 1e-3) {
      raised(foot.heel.x);
      reach(foot, wanted, blend.premultiply(scratchQ));
      premultiplyWorld(foot.toe, scratchQ.invert());
    } else reach(foot, scratchB, blend);
    if (floored) this.toesUp(foot);
  }

  /** Toes bend up about their joint against the floor, as toes do, rather than go through it. */
  private toesUp(foot: Foot): void {
    const tip = foot.sole[2]!;
    foot.toe.updateWorldMatrix(true, false);
    foot.toe.getWorldPosition(jointAt);
    tip.on.localToWorld(soleAt.copy(tip.at)).sub(jointAt);
    const length = soleAt.length();
    const rise = groundAt.y - jointAt.y;
    if (soleAt.y >= rise - 1e-4 || length < 1e-6 || Math.abs(rise) >= length) return;
    const across = Math.sqrt(length * length - rise * rise) / Math.max(1e-6, Math.hypot(soleAt.x, soleAt.z));
    tipTo.set(soleAt.x * across, rise, soleAt.z * across);
    premultiplyWorld(foot.toe, toeTurn.setFromUnitVectors(soleAt.normalize(), tipTo.normalize()));
    foot.toe.updateWorldMatrix(false, true);
  }
}

/** A difference of phase, whichever foot: from a quarter behind to a quarter ahead. */
const halfTurn = (x: number) => x - Math.round(2 * x) / 2;
/** How far a rotation turns about the upright. */
const yawOf = (q: Quaternion) => 2 * Math.atan2(q.y, q.w);
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const AHEAD_ONLY: Array<[GaitBearing | null, number]> = [[null, 1]];
const UP = new Vector3(0, 1, 0);
const vertical: Spring = { x: 0, v: 0 };
const scratchA = new Vector3();
const scratchB = new Vector3();
const scratchM = new Matrix4();
const scratchQ = new Quaternion();
const blend = new Quaternion();
const feetAt = new Vector3();
const feetWere = new Vector3();
const speedWas = new Vector3();
const toeAt = new Vector3();
const ankleAt = new Vector3();
const hipAt = new Vector3();
const groundAt = new Vector3();
const soleAt = new Vector3();
const jointAt = new Vector3();
const tipTo = new Vector3();
const toeTurn = new Quaternion();
const wanted = new Vector3();
const ahead = new Vector3();
const onward = new Vector3();
const axis = new Vector3();
