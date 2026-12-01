import {
  POST_SPLIT_DEFAULT_SCALE,
  POST_SPLIT_MAX_PERFORMERS,
  POST_SPLIT_MAX_SCALE,
  SPLIT_FIT_MARGIN,
  SPLIT_ONE_CANVAS,
  splitGridReach,
  splitMountSpan,
  splitPlacementFrame,
  splitPose,
  type PostAnimationSplit,
  type PostSplitPerformerHands,
  type SplitCanvasLift,
  type SplitPaintGroup,
  type SplitPose,
} from "./post-animation-split.js";

/**
 * A split by performer: a tunnel comes apart into its people, and each person
 * may come apart into their two hands. Every move is a Split hands move
 * (`splitPose`), with the split's own style; this says where the people and
 * the hands go and how the moves nest, so a hand comes out of its person
 * wherever that person is.
 *
 * Three across, the tunnel stays in the middle with the people either side
 * of it, where the tunnel was. As the first hands come out the row moves up
 * and the hands fill a row under it: a tree, each row's rings clear of each
 * other and of the row above. Two apart, the tunnel gives way to its people,
 * and each person to their hands.
 */

/**
 * The tree's rings, as shares of the box width: the layout Austen settled on
 * for the DJII reel. The rows run from x 135 to x 945 of 1080, 40 px apart
 * over 30 px apart, the tunnel's ring 292 px, a person's 219, a hand's 180.
 */
export const SPLIT_CAST_BAND = 0.75;
/** The row's width with more than one person a side, where rings would get small. */
export const SPLIT_CAST_WIDE_BAND = 0.9;
/** The room between the tunnel, the people, and the row of hands under them. */
export const SPLIT_CAST_GAP = 0.037;
/** The room between two hands. */
export const SPLIT_CAST_HAND_GAP = 0.028;
/** A person's ring against the tunnel's. */
export const SPLIT_CAST_PERSON_SHARE = 0.75;
/** The largest a hand's ring is against its person's. */
export const SPLIT_CAST_HAND_SHARE = 0.85;

/** Where a canvas goes, measured from the single canvas as it is now. */
export interface SplitCastPlace {
  /** Along the row from the single canvas's centre, as a share of the box width. */
  x: number;
  /** Below the single canvas's centre, as a share of the box width. */
  y: number;
  /** Its size, against the single canvas before it made room. */
  scale: number;
}

/** Where everything is when it is all the way out. */
export interface SplitCastLayout {
  /** The single canvas's size while the people are out; 1 where it gives way. */
  middle: number;
  /** Each performer, front first. */
  people: SplitCastPlace[];
  /** Each performer's left and right hands, front first. */
  hands: { left: SplitCastPlace; right: SplitCastPlace }[];
  /** Whether a person stays while their hands are out. */
  stay: boolean;
}

/**
 * Whether a clip drawing `performers` people splits by performer: one person
 * alone, or a clip drawing only one of them, splits its hands instead.
 */
export function splitsByPerformer(
  split: PostAnimationSplit | null | undefined,
  performers: number
): boolean {
  return split?.by === "performer" && performers > 1;
}

/** How many of the cast a split places. */
const castSize = (performers: number) =>
  Math.min(POST_SPLIT_MAX_PERFORMERS, Math.max(1, Math.floor(performers)));

/** Moves a row so its outermost place sits `spread` from the centre. */
function spreadTo(xs: number[], spread: number | undefined): number[] {
  const reach = Math.max(...xs.map(Math.abs));
  if (spread === undefined || reach <= 0) return xs;
  return xs.map((x) => (x * spread) / reach);
}

/** Places rings of these radii in one row, `gap` apart, centred. */
function rowOf(radii: number[], gap: number): number[] {
  const width =
    radii.reduce((sum, radius) => sum + 2 * radius, 0) +
    gap * (radii.length - 1);
  let left = -width / 2;
  return radii.map((radius) => {
    const x = left + radius;
    left += 2 * radius + gap;
    return x;
  });
}

/** How far under one row the next must sit for every ring to clear by `gap`. */
function clearDrop(
  above: { x: number; radius: number }[],
  below: { x: number; radius: number }[],
  gap: number
): number {
  let drop = 0;
  for (const a of above)
    for (const b of below) {
      const apart = a.radius + gap + b.radius;
      const across = a.x - b.x;
      if (Math.abs(across) < apart)
        drop = Math.max(drop, Math.sqrt(apart * apart - across * across));
    }
  return drop;
}

/** The single canvas in its box, as the split meets it. */
export interface SplitCastBox {
  width: number;
  height: number;
  /** The single canvas's centre height and its side, lifted or not. */
  canvasY: number;
  canvasSize: number;
  gridMode?: string | null;
}

/**
 * Where the people and their hands go. The split's own sizes and spread are
 * used where it has them; everything else is the tree above, made smaller
 * where the box is too short for it.
 */
export function splitCastLayout(
  split: PostAnimationSplit,
  performers: number,
  box: SplitCastBox
): SplitCastLayout {
  const count = castSize(performers);
  const three = Boolean(split.three);
  const look = split.handLook ?? {};
  const stay = look.stay ?? three;
  const reach = splitGridReach(box.gridMode);
  const canvas =
    box.width > 0 && box.canvasSize > 0 ? box.canvasSize / box.width : 1;
  /** A full-size ring's radius, as a share of the box width. */
  const ring = reach * canvas;
  /** The box under the single canvas's top grid point. */
  const room =
    box.width > 0 && box.height > 0
      ? (box.height - box.canvasY) / box.width + ring - SPLIT_FIT_MARGIN
      : Number.POSITIVE_INFINITY;
  const people = three
    ? peopleEitherSide(split, count, ring, stay, room)
    : peopleApart(split, count, ring, box);
  const hands = stay
    ? handsUnder(split, people, ring)
    : handsInPlace(split, people, ring);
  return {
    middle: people.middle,
    people: people.xs.map((x) => ({ x, y: 0, scale: people.scale })),
    hands,
    stay,
  };
}

interface PeoplePlan {
  middle: number;
  scale: number;
  xs: number[];
  /** What every gap and default size is multiplied by to fit the box. */
  fit: number;
  /** Whether the tunnel is in the row with them. */
  three: boolean;
}

/** Three across: the tunnel in the middle, the people either side of it. */
function peopleEitherSide(
  split: PostAnimationSplit,
  count: number,
  ring: number,
  stay: boolean,
  room: number
): PeoplePlan {
  const left = Math.ceil(count / 2);
  const right = count - left;
  const band = left > 1 ? SPLIT_CAST_WIDE_BAND : SPLIT_CAST_BAND;
  const plan = (fit: number): PeoplePlan => {
    const gap = SPLIT_CAST_GAP * fit;
    const tunnel =
      fit *
      Math.min(
        ring,
        (band - 2 * left * SPLIT_CAST_GAP) /
          (1 + 2 * left * SPLIT_CAST_PERSON_SHARE) /
          2
      );
    const middle = split.middle ?? tunnel / ring;
    const scale =
      split.scale ?? fittedScale((tunnel * SPLIT_CAST_PERSON_SHARE) / ring);
    const person = scale * ring;
    const edge = middle * ring + gap + person;
    const step = 2 * person + gap;
    const xs = [
      ...Array.from({ length: left }, (_, i) => -edge - step * (left - 1 - i)),
      ...Array.from({ length: right }, (_, i) => edge + step * i),
    ];
    return { middle, scale, xs: spreadTo(xs, split.spread), fit, three: true };
  };
  const full = plan(1);
  if (!stay || !split.hands?.length) return full;
  // The tree hangs from the tunnel's top grid point, which stays put.
  const height = treeHeight(split, full, ring);
  return height > room ? plan(Math.max(0.2, room / height)) : full;
}

/** From the tunnel's top grid point to the bottom of the hands. */
function treeHeight(
  split: PostAnimationSplit,
  people: PeoplePlan,
  ring: number
): number {
  const hand = handsUnder(split, people, ring)[0]!.left;
  return people.middle * ring + hand.y + hand.scale * ring;
}

/** Two apart: the tunnel gives way, and the people share the box's width. */
function peopleApart(
  split: PostAnimationSplit,
  count: number,
  ring: number,
  box: SplitCastBox
): PeoplePlan {
  const half =
    box.width > 0 && box.height > 0
      ? Math.min(
          1 / (2 * count),
          Math.min(box.canvasY, box.height - box.canvasY) / box.width
        )
      : 1 / (2 * count);
  const scale =
    split.scale ??
    Math.min(
      POST_SPLIT_DEFAULT_SCALE,
      fittedScale((half - SPLIT_FIT_MARGIN) / ring)
    );
  const xs = Array.from(
    { length: count },
    (_, index) => (index + 0.5) / count - 0.5
  );
  return {
    middle: 1,
    scale,
    xs: spreadTo(xs, split.spread),
    fit: 1,
    three: false,
  };
}

/** The smallest a canvas is drawn, so no size is ever nothing. */
const SMALLEST_SCALE = 0.02;
const fittedScale = (scale: number) =>
  Math.min(POST_SPLIT_MAX_SCALE, Math.max(SMALLEST_SCALE, scale));

/**
 * The people stay: everyone's hands in one row under them, front first, so a
 * second person's hands coming out never moves the first's.
 */
function handsUnder(
  split: PostAnimationSplit,
  people: PeoplePlan,
  ring: number
): SplitCastLayout["hands"] {
  const look = split.handLook ?? {};
  const slots = 2 * people.xs.length;
  const band = people.xs.length > 2 ? SPLIT_CAST_WIDE_BAND : SPLIT_CAST_BAND;
  const gap = SPLIT_CAST_HAND_GAP * people.fit;
  const radius =
    ((band - (slots - 1) * SPLIT_CAST_HAND_GAP) / slots / 2) * people.fit;
  const scale =
    look.scale ??
    Math.min(people.scale * SPLIT_CAST_HAND_SHARE, fittedScale(radius / ring));
  const hand = scale * ring;
  const xs = spreadTo(rowOf(Array(slots).fill(hand), gap), look.spread);
  const person = people.scale * ring;
  const above = people.xs.map((x) => ({ x, radius: person }));
  if (people.three) above.push({ x: 0, radius: people.middle * ring });
  const y =
    look.drop ??
    clearDrop(
      above,
      xs.map((x) => ({ x, radius: hand })),
      SPLIT_CAST_GAP * people.fit
    );
  return people.xs.map((_, index) => ({
    left: { x: xs[2 * index]!, y, scale },
    right: { x: xs[2 * index + 1]!, y, scale },
  }));
}

/** Each person gives way to their hands, side by side where they were. */
function handsInPlace(
  split: PostAnimationSplit,
  people: PeoplePlan,
  ring: number
): SplitCastLayout["hands"] {
  const look = split.handLook ?? {};
  const gap = SPLIT_CAST_HAND_GAP * people.fit;
  // Beside the tunnel, the two share their person's ring; with the tunnel
  // gone, they share that person's part of the box.
  const room = people.three
    ? 2 * people.scale * ring
    : 1 / people.xs.length - 2 * SPLIT_FIT_MARGIN;
  const scale =
    look.scale ??
    Math.min(
      people.scale * SPLIT_CAST_HAND_SHARE,
      fittedScale((room - gap) / 4 / ring)
    );
  const half = scale * ring + gap / 2;
  const xs = spreadTo(
    people.xs.flatMap((x) => [x - half, x + half]),
    look.spread
  );
  return people.xs.map((_, index) => ({
    left: { x: xs[2 * index]!, y: 0, scale },
    right: { x: xs[2 * index + 1]!, y: 0, scale },
  }));
}

// ---------------------------------------------------------------------------
// The poses.
// ---------------------------------------------------------------------------

/** The people's own move: what `splitPose` takes, with the layout's sizes. */
function peopleMove(
  split: PostAnimationSplit,
  layout: SplitCastLayout
): PostAnimationSplit {
  const { hands: _hands, handLook: _look, by: _by, ...move } = split;
  return {
    ...move,
    scale: layout.people[0]?.scale ?? 1,
    ...(split.three ? { middle: layout.middle } : {}),
  };
}

/**
 * One person's hands as a split of their own. They never part before the
 * people do, and never rejoin after them: without a close of their own, or
 * with one that would land later, they land with the people.
 */
export function splitHandsMove(
  split: PostAnimationSplit,
  hands: PostSplitPerformerHands,
  scale?: number
): PostAnimationSplit {
  const openAt = Math.max(split.openAt, hands.openAt);
  let closeAt = hands.closeAt;
  let closeSeconds = hands.closeSeconds ?? hands.openSeconds;
  if (split.closeAt !== undefined) {
    const peopleClose = Math.max(split.openAt, split.closeAt);
    const peopleEnd = peopleClose + (split.closeSeconds ?? split.openSeconds);
    if (closeAt === undefined || closeAt + closeSeconds > peopleEnd) {
      closeAt = Math.min(closeAt ?? peopleClose, peopleClose);
      closeSeconds = peopleEnd - closeAt;
    }
  }
  return {
    openAt,
    openSeconds: hands.openSeconds,
    ...(closeAt === undefined ? {} : { closeAt, closeSeconds }),
    ...(split.style === undefined ? {} : { style: split.style }),
    ...(split.flash === undefined ? {} : { flash: split.flash }),
    ...(scale === undefined ? {} : { scale }),
  };
}

/** The performers whose hands part, with their own times, in cast order. */
function partingHands(
  split: PostAnimationSplit,
  performers: number
): PostSplitPerformerHands[] {
  return (split.hands ?? []).filter(
    ({ performer }) => performer < castSize(performers)
  );
}

/** The times of the other people's hands that come out first, if any do. */
function othersHands(
  split: PostAnimationSplit,
  performer: number
): PostSplitPerformerHands | null {
  return (split.hands ?? [])
    .filter((entry) => entry.performer !== performer)
    .reduce<PostSplitPerformerHands | null>(
      (first, entry) => (first && first.openAt <= entry.openAt ? first : entry),
      null
    );
}

/**
 * Where a person's hands start when theirs are turned on: with the others',
 * so one person is never left whole beside another's hands. The first person
 * to part does so at the playhead, or once the people are out when the
 * playhead is before that.
 */
export function splitHandsStart(
  split: PostAnimationSplit,
  performer: number,
  playhead: number,
  duration: number
): PostSplitPerformerHands {
  const others = othersHands(split, performer);
  if (others) return { ...others, performer };
  const out = split.openAt + split.openSeconds;
  return {
    performer,
    openAt: Math.min(duration, Math.max(playhead, out)),
    openSeconds: split.openSeconds,
  };
}

/**
 * This person's hands on the others' times, when they are out on their own;
 * null when they already move together, or nobody else's hands come out.
 */
export function splitHandsTogether(
  split: PostAnimationSplit,
  performer: number
): PostSplitPerformerHands | null {
  const own = split.hands?.find((entry) => entry.performer === performer);
  const others = othersHands(split, performer);
  if (!own || !others) return null;
  const together =
    own.openAt === others.openAt &&
    own.openSeconds === others.openSeconds &&
    own.closeAt === others.closeAt &&
    own.closeSeconds === others.closeSeconds;
  return together ? null : { ...others, performer };
}

/** Where the people and the hands are at one moment. */
export interface SplitCastPose {
  people: SplitPose;
  /** Only the performers whose hands part. */
  hands: { performer: number; pose: SplitPose }[];
  /**
   * How far the row has moved up to make room under it for the hands, from 0
   * (the tunnel's centre stays put) to 1 (its top grid point does).
   */
  rise: number;
}

/** The pose that is exactly the single canvas. */
export const SPLIT_CAST_ONE_CANVAS: Readonly<SplitCastPose> = Object.freeze({
  people: SPLIT_ONE_CANVAS,
  hands: [],
  rise: 0,
});

/** Where the people and the hands are at content time `t`. */
export function splitCastPose(
  split: PostAnimationSplit,
  layout: SplitCastLayout,
  t: number
): SplitCastPose {
  const hands = partingHands(split, layout.people.length).map((entry) => {
    const person = layout.people[entry.performer]!.scale;
    // A hand comes out of its person, so its size runs from the person's.
    const scale = layout.hands[entry.performer]!.left.scale / person;
    return {
      performer: entry.performer,
      pose: splitPose(splitHandsMove(split, entry, scale), t),
    };
  });
  // Up once, with the first hands out, and down once, with the last ones
  // home: anyone whose hands are already out holds the row where it is. The
  // square stops it short of any run past its mark, which would push the
  // tunnel's top grid point out of the box.
  const rest = hands.reduce((left, { pose }) => left * (1 - pose.apart), 1);
  const rise = layout.stay ? 1 - rest * rest : 0;
  return { people: splitPose(peopleMove(split, layout), t), hands, rise };
}

/** The name a person's canvas, or one of their hands', goes by. */
export function splitCastKey(
  performer: number,
  hand?: "left" | "right" | null
): string {
  return hand ? `${performer}-${hand}` : `${performer}`;
}

/** One canvas a split by performer needs mounted. */
export interface SplitCastCanvas {
  key: string;
  performer: number;
  hand: "left" | "right" | null;
}

/**
 * The canvases to have mounted at content time `t`: the people for as long
 * as the split is out, and each person's hands only around their own move,
 * so a clip never runs more animators than it is about to show.
 */
export function splitCastCanvases(
  split: PostAnimationSplit,
  performers: number,
  t: number
): SplitCastCanvas[] {
  const within = (move: PostAnimationSplit) => {
    const span = splitMountSpan(move);
    return t >= span.start && t < span.end;
  };
  if (!within(split)) return [];
  const canvases: SplitCastCanvas[] = Array.from(
    { length: castSize(performers) },
    (_, performer) => ({
      key: splitCastKey(performer),
      performer,
      hand: null,
    })
  );
  for (const entry of partingHands(split, performers)) {
    if (!within(splitHandsMove(split, entry))) continue;
    for (const hand of ["left", "right"] as const)
      canvases.push({
        key: splitCastKey(entry.performer, hand),
        performer: entry.performer,
        hand,
      });
  }
  return canvases;
}

/**
 * Every canvas at one moment, placed in a box `width` by `height`: the
 * people, then each person's hands over them.
 */
export function splitCastGroups(
  pose: SplitCastPose,
  layout: SplitCastLayout,
  width: number,
  height: number,
  lift?: SplitCanvasLift | null
): SplitPaintGroup[] {
  const frame = splitPlacementFrame(width, height, lift);
  const { people } = pose;
  const personAt = (place: SplitCastPlace, apart: number, scale: number) => ({
    x: frame.centre.x + place.x * width * apart,
    y: frame.centre.y + place.y * width * apart,
    scale: scale * frame.scale,
  });
  const giveWay = (performer: number) => {
    if (layout.stay) return 1;
    const own = pose.hands.find((entry) => entry.performer === performer);
    return own ? 1 - own.pose.show : 1;
  };
  const groups: SplitPaintGroup[] = [
    {
      show: people.show,
      flash: people.flash,
      canvases: layout.people.map((place, performer) => ({
        key: splitCastKey(performer),
        alpha: giveWay(performer),
        ...personAt(place, people.apart, people.scale),
        echoes: people.echoes.map((echo) => ({
          ...personAt(place, echo.apart, echo.scale),
          strength: echo.strength,
        })),
      })),
    },
  ];
  for (const { performer, pose: hands } of pose.hands) {
    const from = layout.people[performer]!;
    const person = personAt(from, people.apart, people.scale);
    const handAt = (place: SplitCastPlace, apart: number, scale: number) => ({
      x: person.x + (place.x - from.x) * width * apart,
      y: person.y + (place.y - from.y) * width * apart,
      scale: person.scale * scale,
    });
    groups.push({
      show: people.show * hands.show,
      flash: hands.flash,
      canvases: (["left", "right"] as const).map((hand) => {
        const place = layout.hands[performer]![hand];
        return {
          key: splitCastKey(performer, hand),
          alpha: 1,
          ...handAt(place, hands.apart, hands.scale),
          echoes: hands.echoes.map((echo) => ({
            ...handAt(place, echo.apart, echo.scale),
            strength: echo.strength,
          })),
        };
      }),
    });
  }
  return groups;
}
