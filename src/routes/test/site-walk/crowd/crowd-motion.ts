/**
 * One guest's body at one moment, worked out on the processor: where each of 22
 * bones is, as the twelve numbers the crowd's shader reads.
 *
 * Every movement is a recorded Mixamo clip. A guest lives in a resting clip
 * (standing, on a chair, on the ground); clapping or cheering is laid over it
 * from the waist up, so feet stay planted and nobody slides on their seat.
 *
 * A face and a coat's skirt are not body motion and no clip has them: newer
 * files carry bones for the eyes, upper lids, jaw and a coat's hem that the
 * page turns itself (a blink, a glance, a cheer's open mouth, a breeze).
 */

import { copyOf, type ClipHead, type PersonFile } from "./crowd-person-file";

export interface CrowdClip {
  name: string;
  frames: number;
  seconds: number;
  /** x, y, z, w of every bone in its parent, frame after frame, in 32767ths. */
  turns: Int16Array;
  /** The pelvis, metres; only a resting clip moves it. */
  hips: Float32Array | null;
}

export interface CrowdBody {
  bones: number;
  fps: number;
  parents: readonly number[];
  offsets: Float32Array;
  /** Undoes the pose the figure was dressed in. */
  unbind: Float32Array;
  bindPlaces: Float32Array;
  neck: number;
  head: number;
  rest: CrowdClip;
  react: CrowdClip[];
  /** How much of a reaction each bone takes: 0 keeps resting. */
  share: Float32Array;
  /** The bones the page turns itself; -1 where an older file has none. */
  eyes: [number, number];
  lids: [number, number];
  jaw: number;
  hem: number;
}

function clipOf(file: PersonFile, clip: ClipHead, fps: number): CrowdClip {
  return {
    name: clip.name,
    frames: clip.frames,
    seconds: clip.frames / fps,
    turns: copyOf(file, ...clip.turns, Int16Array),
    hips: clip.hips ? copyOf(file, ...clip.hips, Float32Array) : null,
  };
}

/** Which bones a reaction moves. Someone on the ground keeps their bent back: only arms, neck and head join in. */
export function reactionShare(bones: readonly string[], seat: "chair" | "ground" | null): Float32Array {
  return Float32Array.from(bones, (bone) => {
    if (bone === "Hips" || /Leg|Foot|Toe/.test(bone)) return 0;
    if (seat === "ground" && bone.startsWith("Spine")) return 0;
    return 1;
  });
}

export function bodyOf(file: PersonFile): CrowdBody {
  const { head } = file;
  return {
    bones: head.bones.length,
    fps: head.fps,
    parents: head.parents,
    offsets: Float32Array.from(head.offsets.flat()),
    unbind: Float32Array.from(head.bindTurns.flatMap(([x, y, z, w]) => [-x, -y, -z, w])),
    bindPlaces: Float32Array.from(head.bindPlaces.flat()),
    neck: head.bones.indexOf("Neck"),
    head: head.bones.indexOf("Head"),
    rest: clipOf(file, head.rest, head.fps),
    react: head.react.map((clip) => clipOf(file, clip, head.fps)),
    share: reactionShare(head.bones, head.seat),
    eyes: [head.bones.indexOf("LeftEye"), head.bones.indexOf("RightEye")],
    lids: [head.bones.indexOf("LeftLid"), head.bones.indexOf("RightLid")],
    jaw: head.bones.indexOf("Jaw"),
    hem: head.bones.indexOf("Hem"),
  };
}

export interface GuestMoment {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Seconds into the resting clip, any number. */
  time: number;
  /** The reaction being played, how far into it, and how fully it has taken over. */
  react: CrowdClip | null;
  reactTime: number;
  reactWeight: number;
  /** Something to watch, and how much of the way the head turns to it. */
  watch: { x: number; y: number; z: number } | null;
  watchWeight: number;
  /** How far the upper lids have come down: 0 open, 1 shut. */
  blink?: number;
  /** The eyes' own glance on top of where they look, radians: toward the guest's left, and down. */
  glanceAcross?: number;
  glanceDown?: number;
  /** How far the jaw has dropped: 0 shut, 1 a full cheer. */
  jaw?: number;
  /** A coat's skirt swung about the hips' side and front axes, radians. */
  swayForward?: number;
  swaySide?: number;
}

/** Numbers per bone in the pose picture: three rows of four. */
export const NUMBERS_PER_BONE = 12;
/** The most a head turns away from what its clip does. */
const MOST_TURN = 0.75;
/** How far the upper lids roll down over the ball to shut (radians). */
const LID_SHUT = 0.6;
/** The jaw's drop in a full cheer (radians). */
const JAW_OPEN = 0.13;
/** The most the eyes turn toward what the guest watches: across, and up or down (radians). */
const EYES_ACROSS = 0.42;
const EYES_UPDOWN = 0.26;

const MAX_BONES = 32;
const turn = new Float32Array(MAX_BONES * 4);
const at = new Float32Array(MAX_BONES * 3);
const q = new Float32Array(4);

function sample(clip: CrowdClip, frame: number, next: number, mix: number, bone: number): void {
  const a = (frame * clip.turns.length) / clip.frames + bone * 4;
  const b = (next * clip.turns.length) / clip.frames + bone * 4;
  const t = clip.turns;
  const dot = t[a]! * t[b]! + t[a + 1]! * t[b + 1]! + t[a + 2]! * t[b + 2]! + t[a + 3]! * t[b + 3]!;
  const to = dot < 0 ? -mix : mix;
  const from = 1 - mix;
  q[0] = t[a]! * from + t[b]! * to;
  q[1] = t[a + 1]! * from + t[b + 1]! * to;
  q[2] = t[a + 2]! * from + t[b + 2]! * to;
  q[3] = t[a + 3]! * from + t[b + 3]! * to;
  const s = 1 / Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!);
  q[0]! *= s;
  q[1]! *= s;
  q[2]! *= s;
  q[3]! *= s;
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** out[o..] = a * b, all quaternions x, y, z, w. Safe when out is one of them. */
function multiply(out: Float32Array, o: number, a: Float32Array, i: number, b: Float32Array, j: number): void {
  const ax = a[i]!, ay = a[i + 1]!, az = a[i + 2]!, aw = a[i + 3]!;
  const bx = b[j]!, by = b[j + 1]!, bz = b[j + 2]!, bw = b[j + 3]!;
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

const watched = new Float32Array(4);

/** Turns the neck a little and the head the rest of the way toward what the guest watches. */
function watchIt(body: CrowdBody, moment: GuestMoment, local: Float32Array): void {
  const n = body.neck * 4;
  multiply(watched, 0, turn, n, local, body.head * 4);
  const x = watched[0]!, y = watched[1]!, z = watched[2]!, w = watched[3]!;
  // Where the face points now: the head's own forward is +z.
  const fx = 2 * (x * z + w * y);
  const fy = 2 * (y * z - w * x);
  const fz = 1 - 2 * (x * x + y * y);
  const eye = body.neck * 3;
  let dx = moment.watch!.x - at[eye]!;
  let dy = moment.watch!.y - (at[eye + 1]! + 0.14 * moment.scale);
  let dz = moment.watch!.z - at[eye + 2]!;
  const far = 1 / Math.max(1e-6, Math.hypot(dx, dy, dz));
  dx *= far;
  dy *= far;
  dz *= far;
  let cx = fy * dz - fz * dy;
  let cy = fz * dx - fx * dz;
  let cz = fx * dy - fy * dx;
  const sin = Math.hypot(cx, cy, cz);
  if (sin < 1e-5) return;
  const angle = Math.min(MOST_TURN, Math.atan2(sin, fx * dx + fy * dy + fz * dz)) * moment.watchWeight;
  cx /= sin;
  cy /= sin;
  cz /= sin;
  const set = (share: number) => {
    const half = (angle * share) / 2;
    const s = Math.sin(half);
    q[0] = cx * s;
    q[1] = cy * s;
    q[2] = cz * s;
    q[3] = Math.cos(half);
  };
  set(0.4);
  multiply(turn, n, q, 0, turn, n);
  set(0.6);
  // The head hangs off the turned neck, so its own share goes on in the neck's space.
  multiply(watched, 0, turn, n, local, body.head * 4);
  multiply(watched, 0, q, 0, watched, 0);
  reached.set(watched);
  headReached = true;
}
const reached = new Float32Array(4);
let headReached = false;

const local = new Float32Array(MAX_BONES * 4);

/** An eye's own turn in the head: toward what the guest watches, as far as eyes go, then its glance. */
function aimEye(moment: GuestMoment, bone: number, head: number): void {
  let across = moment.glanceAcross ?? 0;
  let down = moment.glanceDown ?? 0;
  if (moment.watch && moment.watchWeight > 0) {
    // Where the thing is, seen from the eye, in the head's own frame (its forward is +z).
    const h = head * 4;
    const x = moment.watch.x - at[bone * 3]!, y = moment.watch.y - at[bone * 3 + 1]!, z = moment.watch.z - at[bone * 3 + 2]!;
    const qx = -turn[h]!, qy = -turn[h + 1]!, qz = -turn[h + 2]!, qw = turn[h + 3]!;
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    const lx = x + qw * tx + qy * tz - qz * ty, ly = y + qw * ty + qz * tx - qx * tz, lz = z + qw * tz + qx * ty - qy * tx;
    const share = Math.min(1, moment.watchWeight * 1.6);
    if (lz > 0) {
      across += Math.max(-EYES_ACROSS, Math.min(EYES_ACROSS, Math.atan2(lx, lz))) * share;
      down += Math.max(-EYES_UPDOWN, Math.min(EYES_UPDOWN, Math.atan2(-ly, Math.hypot(lx, lz)))) * share;
    }
  }
  // Across about the head's up, then down about its side.
  const a = across / 2, d = down / 2;
  const ca = Math.cos(a), sa = Math.sin(a), cd = Math.cos(d), sd = Math.sin(d);
  local.set([ca * sd, sa * cd, -sa * sd, ca * cd], bone * 4);
}

/** Writes the guest's bones into `out` from `offset`: for each, three rows of a 3 by 4 matrix. */
export function poseGuest(body: CrowdBody, moment: GuestMoment, out: Float32Array, offset: number): void {
  const { rest, parents, offsets, unbind, bindPlaces, share } = body;
  const { react } = moment;
  const weight = react ? moment.reactWeight : 0;
  const place = wrap(moment.time * body.fps, rest.frames);
  const frame = Math.floor(place) % rest.frames;
  const next = (frame + 1) % rest.frames;
  const mix = place - Math.floor(place);
  let rFrame = 0;
  let rNext = 0;
  let rMix = 0;
  if (react && weight > 0) {
    const p = wrap(moment.reactTime * body.fps, react.frames);
    rFrame = Math.floor(p) % react.frames;
    rNext = (rFrame + 1) % react.frames;
    rMix = p - Math.floor(p);
  }
  for (let b = 0; b < body.bones; b++) {
    const i = b * 4;
    sample(rest, frame, next, mix, b);
    local[i] = q[0]!;
    local[i + 1] = q[1]!;
    local[i + 2] = q[2]!;
    local[i + 3] = q[3]!;
    const part = weight * share[b]!;
    if (react && part > 0) {
      sample(react, rFrame, rNext, rMix, b);
      const dot = local[i]! * q[0]! + local[i + 1]! * q[1]! + local[i + 2]! * q[2]! + local[i + 3]! * q[3]!;
      const to = dot < 0 ? -part : part;
      const from = 1 - part;
      const x = local[i]! * from + q[0]! * to;
      const y = local[i + 1]! * from + q[1]! * to;
      const z = local[i + 2]! * from + q[2]! * to;
      const w = local[i + 3]! * from + q[3]! * to;
      const s = 1 / Math.hypot(x, y, z, w);
      local[i] = x * s;
      local[i + 1] = y * s;
      local[i + 2] = z * s;
      local[i + 3] = w * s;
    }
  }

  // Lids, jaw and hem: the clips leave them still, so their own turn is the whole of it.
  const along = (bone: number, ax: number, az: number) => {
    if (bone < 0) return;
    const half = Math.hypot(ax, az) / 2;
    const s = half > 1e-7 ? Math.sin(half) / (2 * half) : 0.5;
    local.set([ax * s, 0, az * s, Math.cos(half)], bone * 4);
  };
  along(body.lids[0], LID_SHUT * (moment.blink ?? 0), 0);
  along(body.lids[1], LID_SHUT * (moment.blink ?? 0), 0);
  along(body.jaw, JAW_OPEN * (moment.jaw ?? 0), 0);
  along(body.hem, moment.swayForward ?? 0, moment.swaySide ?? 0);

  // The pelvis, put where the guest is.
  const { scale } = moment;
  const sinYaw = Math.sin(moment.yaw);
  const cosYaw = Math.cos(moment.yaw);
  const hips = rest.hips!;
  const hx = (hips[frame * 3]! * (1 - mix) + hips[next * 3]! * mix) * scale;
  const hy = (hips[frame * 3 + 1]! * (1 - mix) + hips[next * 3 + 1]! * mix) * scale;
  const hz = (hips[frame * 3 + 2]! * (1 - mix) + hips[next * 3 + 2]! * mix) * scale;
  q[0] = 0;
  q[1] = Math.sin(moment.yaw / 2);
  q[2] = 0;
  q[3] = Math.cos(moment.yaw / 2);
  multiply(turn, 0, q, 0, local, 0);
  at[0] = moment.x + hx * cosYaw + hz * sinYaw;
  at[1] = moment.y + hy;
  at[2] = moment.z - hx * sinYaw + hz * cosYaw;
  headReached = false;

  for (let b = 1; b < body.bones; b++) {
    const p = parents[b]!;
    const pi = p * 4;
    const ox = offsets[b * 3]! * scale;
    const oy = offsets[b * 3 + 1]! * scale;
    const oz = offsets[b * 3 + 2]! * scale;
    const qx = turn[pi]!, qy = turn[pi + 1]!, qz = turn[pi + 2]!, qw = turn[pi + 3]!;
    const tx = 2 * (qy * oz - qz * oy);
    const ty = 2 * (qz * ox - qx * oz);
    const tz = 2 * (qx * oy - qy * ox);
    at[b * 3] = at[p * 3]! + ox + qw * tx + qy * tz - qz * ty;
    at[b * 3 + 1] = at[p * 3 + 1]! + oy + qw * ty + qz * tx - qx * tz;
    at[b * 3 + 2] = at[p * 3 + 2]! + oz + qw * tz + qx * ty - qy * tx;
    if (b === body.eyes[0] || b === body.eyes[1]) aimEye(moment, b, p);
    if (b === body.head && headReached) turn.set(reached, b * 4);
    else multiply(turn, b * 4, turn, pi, local, b * 4);
    if (b === body.neck && moment.watch && moment.watchWeight > 0) watchIt(body, moment, local);
  }

  for (let b = 0; b < body.bones; b++) {
    multiply(q, 0, turn, b * 4, unbind, b * 4);
    const x = q[0]!, y = q[1]!, z = q[2]!, w = q[3]!;
    const m00 = (1 - 2 * (y * y + z * z)) * scale, m01 = 2 * (x * y - z * w) * scale, m02 = 2 * (x * z + y * w) * scale;
    const m10 = 2 * (x * y + z * w) * scale, m11 = (1 - 2 * (x * x + z * z)) * scale, m12 = 2 * (y * z - x * w) * scale;
    const m20 = 2 * (x * z - y * w) * scale, m21 = 2 * (y * z + x * w) * scale, m22 = (1 - 2 * (x * x + y * y)) * scale;
    const px = bindPlaces[b * 3]!, py = bindPlaces[b * 3 + 1]!, pz = bindPlaces[b * 3 + 2]!;
    const o = offset + b * NUMBERS_PER_BONE;
    out[o] = m00;
    out[o + 1] = m01;
    out[o + 2] = m02;
    out[o + 3] = at[b * 3]! - (m00 * px + m01 * py + m02 * pz);
    out[o + 4] = m10;
    out[o + 5] = m11;
    out[o + 6] = m12;
    out[o + 7] = at[b * 3 + 1]! - (m10 * px + m11 * py + m12 * pz);
    out[o + 8] = m20;
    out[o + 9] = m21;
    out[o + 10] = m22;
    out[o + 11] = at[b * 3 + 2]! - (m20 * px + m21 * py + m22 * pz);
  }
}
