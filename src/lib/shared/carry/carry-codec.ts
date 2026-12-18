/**
 * The carry payload: a guest's sequences written into one address parameter.
 *
 * Written only inside an in-app browser (carry-sender) and read once in a
 * normal browser (carry-receiver). Each sequence is the flat text links and
 * printed cards already use (`encodeSequenceForLink`, read back with
 * `decodeSequence`) plus its letters (the picture-file letters rule), and all
 * items are compressed together into the address-safe alphabet.
 *
 * What it holds: a version, a time stamp, the in-app browser's name when it is
 * a real one, the items newest first (one marked as the one open in Create,
 * and whether that one is also a save),
 * and how many items did not come along. Nothing about a person, a name or
 * note, an id, an account, a device or a place.
 *
 * Never changes a sequence in silence: every item is decoded again before it
 * goes in and must have the same content hash as the sequence it came from.
 * Two exceptions, in this file only: a float stored with 0 turns (old records)
 * would read back as pro or anti, so it is written as a real float; and an old
 * spelling of "no rotation" is written in today's spelling.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import type { StartPlacementData } from "#lib/shared/foundation/domain/models/start-placement-data.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  HandSide,
  MotionType,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  decodeSequence,
  encodeSequenceForLink,
} from "#lib/shared/navigation/services/sequence-encoder.js";
import {
  compressForURL,
  decompressFromURL,
} from "#lib/shared/navigation/services/sequence-codec.js";
import {
  applyFileLetters,
  sequenceStepLetters,
} from "#lib/shared/share/domain/sequence-file-payload.js";
import { computeHash } from "#lib/shared/library/services/sequence-content-hasher.js";
import { CARRY_PARAM } from "./carry-param";

export const CARRY_VERSION = 1;
/** Characters the parameter may take in the address, as sent. */
export const CARRY_BUDGET = 2000;
/** An arrival stamped within this long ago saves; older ones only open. */
export const CARRY_FRESH_MS = 15 * 60 * 1000;
/** A stamp this far ahead of the clock is not trusted to be fresh. */
const CARRY_FUTURE_SKEW_MS = 2 * 60 * 1000;

export interface CarryItem {
  readonly sequence: SequenceData;
  /** The sequence open in Create when the address was written. */
  readonly open?: boolean;
  /** Open AND one of the saves: kept like the other saves, and opened too. */
  readonly saved?: boolean;
}

interface WireItem {
  /** Flat sequence text. */
  s: string;
  /** Letters, step order ("" for none). Absent when no step has one. */
  l?: string[];
  /** 1 on the item that was open in Create; 2 when it is also a save. */
  o?: 1 | 2;
  /** 0 when the sequence stores no hand paths (the reader fills them in). */
  h?: 0;
  /** 0 when no step stores a duration (the reader writes 1). */
  d?: 0;
  /** 0 when no float stores its prefloat type or direction. */
  f?: 0;
}

interface WirePayload {
  v: number;
  /** Stamp, milliseconds since the epoch. */
  t: number;
  /** The in-app browser's name, when known. */
  a?: string;
  i: WireItem[];
  /** Items that did not come along: too big, or not carried faithfully. */
  m: number;
}

export interface CarryBuildResult {
  /** The parameter value, or null when nothing is carried. */
  readonly value: string | null;
  readonly included: number;
  readonly leftBehind: number;
}

export interface CarryBundle {
  readonly stampedAt: number;
  readonly app: string | null;
  readonly items: readonly CarryItem[];
  readonly leftBehind: number;
}

/** The parameter's length in the address, after percent-encoding. */
export function carryParamLength(value: string): number {
  return new URLSearchParams({ [CARRY_PARAM]: value }).toString().length -
    CARRY_PARAM.length -
    1;
}

/**
 * The motion as the carry writes it. A float saved with 0 turns, as some old
 * records are, would be written as 0 turns and read back as pro or anti, so the
 * carry writes it as the float it is. Only here: the shared encoder is not
 * changed.
 */
function inCarrySpelling(motion: MotionData | undefined): MotionData | undefined {
  if (!motion) return motion;
  // Older records spell "no rotation" two other ways. The flat text has one
  // spelling for all three, so the carry writes that one; it is the same
  // motion, and links and printed cards already read it this way.
  if (NO_ROTATION_SPELLINGS.has(motion.rotationDirection as string)) {
    motion = { ...motion, rotationDirection: RotationDirection.NO_ROTATION };
  }
  if (motion.motionType !== MotionType.FLOAT || motion.turns !== 0) {
    return motion;
  }
  return {
    ...motion,
    turns: "fl",
    rotationDirection: RotationDirection.NO_ROTATION,
  };
}

const NO_ROTATION_SPELLINGS: ReadonlySet<string> = new Set([
  "no_rotation",
  "no_rot",
]);

function withCarrySpellingMotions<T extends StepData | StartPlacementData>(
  beat: T
): T {
  const left = inCarrySpelling(beat.motions?.[HandSide.LEFT]);
  const right = inCarrySpelling(beat.motions?.[HandSide.RIGHT]);
  if (
    left === beat.motions?.[HandSide.LEFT] &&
    right === beat.motions?.[HandSide.RIGHT]
  ) {
    return beat;
  }
  return { ...beat, motions: { ...beat.motions, left, right } } as T;
}

export function withCarrySpelling(sequence: SequenceData): SequenceData {
  return {
    ...sequence,
    steps: sequence.steps.map(withCarrySpellingMotions),
    ...(sequence.startPlacement && {
      startPlacement: withCarrySpellingMotions(sequence.startPlacement),
    }),
    ...(sequence.startingPlacement && {
      startingPlacement: withCarrySpellingMotions(sequence.startingPlacement),
    }),
  };
}

function floatMotions(sequence: SequenceData): MotionData[] {
  return allBeats(sequence).flatMap((beat) =>
    [HandSide.LEFT, HandSide.RIGHT]
      .map((hand) => beat.motions?.[hand])
      .filter((motion): motion is MotionData => motion?.turns === "fl")
  );
}

/**
 * Prefloat type and direction come back exactly: kept where the sequence had
 * them, absent where it had none. The content hash does not cover them.
 */
function prefloatsKept(source: SequenceData, back: SequenceData): boolean {
  const before = floatMotions(source);
  const after = floatMotions(back);
  return (
    before.length === after.length &&
    before.every(
      (motion, index) =>
        motion.prefloatMotionType === after[index]!.prefloatMotionType &&
        motion.prefloatRotationDirection ===
          after[index]!.prefloatRotationDirection
    )
  );
}

/**
 * Assemble makes floats without a prefloat type or direction. The flat text's
 * reader fills in a clockwise prefloat for every float, so a sequence that
 * stored none says so and the reader takes them off again.
 */
function storesNoPrefloats(sequence: SequenceData): boolean {
  return floatMotions(sequence).every(
    (motion) => !motion.prefloatMotionType && !motion.prefloatRotationDirection
  );
}

function withoutPrefloats(sequence: SequenceData): SequenceData {
  const clear = <T extends StepData | StartPlacementData>(beat: T): T => {
    const motions = { ...beat.motions };
    for (const hand of [HandSide.LEFT, HandSide.RIGHT]) {
      const motion = motions[hand];
      if (motion?.turns === "fl") {
        const {
          prefloatMotionType: _type,
          prefloatRotationDirection: _direction,
          ...rest
        } = motion;
        motions[hand] = rest as MotionData;
      }
    }
    return { ...beat, motions } as T;
  };
  return {
    ...sequence,
    steps: sequence.steps.map(clear),
    ...(sequence.startPlacement && {
      startPlacement: clear(sequence.startPlacement),
    }),
    ...(sequence.startingPlacement && {
      startingPlacement: clear(sequence.startingPlacement),
    }),
  };
}

type CarriedText = { s: string; l?: string[]; h?: 0; d?: 0; f?: 0 };

function allBeats(sequence: SequenceData): (StepData | StartPlacementData)[] {
  const start = sequence.startPlacement ?? sequence.startingPlacement;
  return [...(start ? [start] : []), ...sequence.steps];
}

/**
 * True when no motion stores a hand path. Many saved sequences leave it unset
 * (it follows from the two locations), while the flat text's reader always
 * works it out, which would read as a different sequence.
 */
function storesNoHandPaths(sequence: SequenceData): boolean {
  return allBeats(sequence).every((beat) =>
    [HandSide.LEFT, HandSide.RIGHT].every(
      (hand) => beat.motions?.[hand]?.handPath == null
    )
  );
}

function withoutHandPaths(sequence: SequenceData): SequenceData {
  const clear = <T extends StepData | StartPlacementData>(beat: T): T => {
    const motions = { ...beat.motions };
    for (const hand of [HandSide.LEFT, HandSide.RIGHT]) {
      const motion = motions[hand];
      if (motion) motions[hand] = { ...motion, handPath: null };
    }
    return { ...beat, motions } as T;
  };
  return {
    ...sequence,
    steps: sequence.steps.map(clear),
    ...(sequence.startPlacement && {
      startPlacement: clear(sequence.startPlacement),
    }),
    ...(sequence.startingPlacement && {
      startingPlacement: clear(sequence.startingPlacement),
    }),
  };
}

/** Older saves leave every step's duration unset, which means one beat. */
function storesNoDurations(sequence: SequenceData): boolean {
  return sequence.steps.every((step) => step.duration === undefined);
}

function withoutDurations(sequence: SequenceData): SequenceData {
  // Only a one-beat step goes back to unset; any other length is real data.
  if (sequence.steps.some((step) => (step.duration ?? 1) !== 1)) {
    return sequence;
  }
  return {
    ...sequence,
    steps: sequence.steps.map((step) => {
      const { duration: _oneBeat, ...rest } = step;
      return rest as StepData;
    }),
  };
}

/** Read one item back the way the receiver will. */
export function readCarryItem(wire: CarriedText): SequenceData {
  let decoded = applyFileLetters(decodeSequence(wire.s), wire.l);
  if (wire.h === 0) decoded = withoutHandPaths(decoded);
  if (wire.d === 0) decoded = withoutDurations(decoded);
  if (wire.f === 0) decoded = withoutPrefloats(decoded);
  return decoded;
}

/**
 * The wire form of one sequence, or null when it cannot be carried without
 * changing it. Its decoded copy must hash the same as the sequence itself.
 */
export async function toCarryWireItem(
  sequence: SequenceData
): Promise<CarriedText | null> {
  try {
    const source = withCarrySpelling(sequence);
    const s = encodeSequenceForLink(source);
    const l = sequenceStepLetters(source);
    const text: CarriedText = {
      s,
      ...(l && { l }),
      ...(storesNoHandPaths(source) && { h: 0 as const }),
      ...(storesNoDurations(source) && { d: 0 as const }),
      ...(floatMotions(source).length > 0 &&
        storesNoPrefloats(source) && { f: 0 as const }),
    };
    const back = readCarryItem(text);
    const [want, got] = await Promise.all([
      computeHash(source),
      computeHash(back),
    ]);
    if (want !== got || !prefloatsKept(source, back)) return null;
    return text;
  } catch {
    return null;
  }
}

function encodeWire(payload: WirePayload): string {
  return compressForURL(JSON.stringify(payload));
}

/**
 * Build the parameter for these items, newest first. What does not fit the
 * budget, or cannot be carried faithfully, is counted, never dropped quietly.
 */
export async function buildCarryValue(
  items: readonly CarryItem[],
  options: { now: number; app?: string | null; budget?: number }
): Promise<CarryBuildResult> {
  const budget = options.budget ?? CARRY_BUDGET;
  const base = {
    v: CARRY_VERSION,
    t: options.now,
    ...(options.app && { a: options.app }),
  };
  const wire: WireItem[] = [];
  let leftBehind = 0;
  const fits = (candidate: WireItem[], missing: number) =>
    carryParamLength(encodeWire({ ...base, i: candidate, m: missing })) <=
    budget;

  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    const carried = await toCarryWireItem(item.sequence);
    if (!carried) {
      leftBehind += 1;
      continue;
    }
    const next: WireItem = {
      ...carried,
      ...(item.open && { o: item.saved ? (2 as const) : (1 as const) }),
    };
    // Measured with the most left-behind count it could end with, so the
    // final count never pushes a full parameter over the budget.
    const worstMissing = leftBehind + (items.length - index - 1);
    if (fits([...wire, next], worstMissing)) {
      wire.push(next);
    } else {
      leftBehind += 1;
    }
  }

  if (wire.length === 0) {
    return { value: null, included: 0, leftBehind };
  }
  return {
    value: encodeWire({ ...base, i: wire, m: leftBehind }),
    included: wire.length,
    leftBehind,
  };
}

function isWireItem(value: unknown): value is WireItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.s === "string" &&
    item.s.length > 0 &&
    (item.l === undefined ||
      (Array.isArray(item.l) && item.l.every((x) => typeof x === "string"))) &&
    (item.h === undefined || item.h === 0) &&
    (item.d === undefined || item.d === 0) &&
    (item.f === undefined || item.f === 0) &&
    (item.o === undefined || item.o === 1 || item.o === 2)
  );
}

/**
 * The bundle in a parameter value, or null for anything broken or of an
 * unknown version. Never throws.
 */
export function readCarryValue(
  value: string | null | undefined,
  knownApps: readonly string[] = []
): CarryBundle | null {
  if (!value) return null;
  let payload: Partial<WirePayload>;
  try {
    payload = JSON.parse(decompressFromURL(value)) as Partial<WirePayload>;
  } catch {
    return null;
  }
  if (
    !payload ||
    payload.v !== CARRY_VERSION ||
    typeof payload.t !== "number" ||
    !Number.isFinite(payload.t) ||
    !Array.isArray(payload.i)
  ) {
    return null;
  }
  const items: CarryItem[] = [];
  let unreadable = 0;
  for (const raw of payload.i) {
    if (!isWireItem(raw)) {
      unreadable += 1;
      continue;
    }
    try {
      items.push({
        sequence: readCarryItem(raw),
        ...(raw.o !== undefined && { open: true }),
        ...(raw.o === 2 && { saved: true }),
      });
    } catch {
      unreadable += 1;
    }
  }
  if (items.length === 0) return null;
  const missing =
    typeof payload.m === "number" && Number.isInteger(payload.m) && payload.m > 0
      ? Math.min(payload.m, 100)
      : 0;
  // The name is shown to the person, so only a name the detector itself
  // knows is used. Anything else in the address is ignored.
  const app =
    typeof payload.a === "string" && knownApps.includes(payload.a)
      ? payload.a
      : null;
  return {
    stampedAt: payload.t,
    app,
    items,
    leftBehind: missing + unreadable,
  };
}

/** Stamped within the last 15 minutes (and not far in the future). */
export function isCarryFresh(stampedAt: number, now: number): boolean {
  const age = now - stampedAt;
  return age <= CARRY_FRESH_MS && age >= -CARRY_FUTURE_SKEW_MS;
}
