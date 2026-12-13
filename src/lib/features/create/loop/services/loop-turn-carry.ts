import type { TurnValue } from "#lib/shared/create/domain/turn-pattern-data.js";
import { applyTurnToMotion } from "#lib/shared/create/services/apply-turns-to-motion.js";
import { recalculateAllOrientations } from "#lib/shared/create/services/orientation-propagation.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import {
  HandSide,
  MotionType,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import type { LoopStepWorkshop, MadeLoop } from "./loop-step-workshop";

const HANDS = [HandSide.LEFT, HandSide.RIGHT] as const;

/** One turn the person changed on the grid, as the step editor left it. */
export interface TurnChange {
  index: number;
  hand: HandSide;
  turns: TurnValue;
  rotationDirection: RotationDirection;
}

/**
 * The one turn the person changed since the LOOP last came home, or null
 * when that turn is not the only change they made by hand: no turn changed,
 * more than one did, a turning direction or kind of motion changed on
 * another prop, or a facing was set by hand. The LOOP is made again from
 * the last whole grid, so carrying the turn then would drop the other change
 * without a word. Facings after the changed turn differ too; they follow
 * from the turn, so they are not changes of their own.
 */
export function changedTurn(
  before: SequenceData,
  after: SequenceData
): TurnChange | null {
  if (before.steps.length !== after.steps.length) return null;
  let found: TurnChange | null = null;
  for (const [index, step] of after.steps.entries()) {
    for (const hand of HANDS) {
      const now = step.motions?.[hand];
      const was = before.steps[index]?.motions?.[hand];
      if (!now || !was) {
        if (now !== was) return null;
        continue;
      }
      if (sameTurns(was.turns, now.turns)) {
        if (
          was.motionType !== now.motionType ||
          was.rotationDirection !== now.rotationDirection
        ) {
          return null;
        }
        continue;
      }
      if (found) return null;
      found = {
        index,
        hand,
        turns: now.turns,
        rotationDirection: now.rotationDirection,
      };
    }
  }
  return found && facingsFollow(before, after, found) ? found : null;
}

/** True when every facing on the grid is what the one changed turn makes it. */
function facingsFollow(
  before: SequenceData,
  after: SequenceData,
  change: TurnChange
): boolean {
  const steps = before.steps.map((step, index) =>
    index === change.index
      ? {
          ...step,
          motions: {
            ...step.motions,
            [change.hand]: after.steps[index]!.motions[change.hand],
          },
        }
      : step
  );
  const startPlacement = before.startPlacement ?? before.startingPlacement;
  const expected = recalculateAllOrientations({
    ...before,
    startPlacement,
    steps,
  }).steps;
  return after.steps.every((step, index) =>
    HANDS.every((hand) => {
      const now = step.motions?.[hand];
      const due = expected[index]?.motions?.[hand];
      return (
        now?.startOrientation === due?.startOrientation &&
        now?.endOrientation === due?.endOrientation
      );
    })
  );
}

/**
 * A turn changed on any step of a made LOOP, carried to every repeat: the
 * change goes onto the person's own step it copies, and the same LOOP is
 * made again from the own steps, so every repeat changes by the LOOP's own
 * rule and the props still come home. A turn can change how many times the
 * LOOP must play before the props face as they began, so the LOOP may come
 * back longer or shorter. Null when the engine can't make the changed steps
 * into this LOOP at all, and the tab then says they are no longer a LOOP.
 *
 * Which own step a repeat copies is found by asking the engine, not worked
 * out here: the change is tried on the own steps one by one until the step
 * the person changed shows it. The LOOP's rules stay in one place.
 */
export async function carryTurnChange(
  workshop: Pick<LoopStepWorkshop, "make">,
  standing: MadeLoop,
  before: SequenceData,
  after: SequenceData
): Promise<MadeLoop | null> {
  const change = changedTurn(before, after);
  if (!change) return null;
  const ownSteps = (grid: SequenceData): SequenceData => ({
    ...standing.seed,
    startPlacement: after.startPlacement,
    startingPlacement: after.startingPlacement,
    steps: grid.steps.slice(0, standing.partLength),
  });

  // The person changed one of their own steps: those already hold it.
  if (change.index < standing.partLength) {
    return onGrid(await workshop.make(ownSteps(after), standing.recipe), after);
  }

  for (const seed of tries(ownSteps(before), change)) {
    const made = await workshop.make(seed, standing.recipe);
    if (made && shows(made.sequence, change)) return onGrid(made, after);
  }
  return null;
}

/**
 * The carried LOOP as the grid will hold it. Steps that were on the grid
 * keep what was set on them, place by place; steps a longer LOOP adds come
 * as the engine made them, with ids of their own.
 */
function onGrid(made: MadeLoop | null, grid: SequenceData): MadeLoop | null {
  if (!made) return null;
  return {
    ...made,
    sequence: {
      ...made.sequence,
      steps: made.sequence.steps.map((step, index) =>
        withHandSettings(step, grid.steps[index])
      ),
    },
  };
}

/**
 * A carried step keeps what the person set on that step by hand and a turn
 * does not touch: its id, so the steps on screen and the step being edited
 * stay where they are; how long it is held; which prop takes which side
 * when both meet (beta swap); and each prop's kind, path shape and arrow
 * nudge. The LOOP is made again from the own steps, so without this a
 * repeat would quietly take back its own step's settings.
 */
function withHandSettings(
  carried: StepData,
  grid: StepData | undefined
): StepData {
  if (!grid) return carried;
  const motion = (hand: HandSide): MotionData => {
    const made = carried.motions[hand];
    const set = grid.motions?.[hand];
    if (!set) return made;
    return {
      ...made,
      propType: set.propType,
      pathShape: set.pathShape,
      arrowPlacementData: set.arrowPlacementData,
    };
  };
  return {
    ...carried,
    id: grid.id,
    duration: grid.duration,
    betaSwapped: grid.betaSwapped,
    motions: { left: motion(HandSide.LEFT), right: motion(HandSide.RIGHT) },
  };
}

/**
 * The own steps with the change tried on each own step and hand in turn,
 * likeliest first: the same place and hand (Rotated, Reflected, Inverted),
 * the same place on the other hand (Swapped), then the place counted from
 * the end of the row (Rewound), then the rest for the mixes.
 */
function* tries(
  own: SequenceData,
  change: TurnChange
): Generator<SequenceData> {
  const length = own.steps.length;
  const place = change.index % length;
  const other = change.hand === HandSide.LEFT ? HandSide.RIGHT : HandSide.LEFT;
  const order: [number, HandSide][] = [
    [place, change.hand],
    [place, other],
    [length - 1 - place, change.hand],
    [length - 1 - place, other],
  ];
  for (let at = 0; at < length; at++) {
    for (const hand of HANDS) order.push([at, hand]);
  }
  const unique = order.filter(
    ([at, hand], index) =>
      order.findIndex(([a, h]) => a === at && h === hand) === index
  );

  for (const [at, hand] of unique) {
    const seed = turned(own, at, hand, change.turns, false);
    if (seed) yield seed;
  }
  // A step that had no turns takes its direction from the steps around it,
  // and the own steps around it are not the steps around the repeat the
  // person changed. When no own step gave the repeat the editor's direction,
  // the other direction does.
  for (const [at, hand] of unique) {
    const seed = turned(own, at, hand, change.turns, true);
    if (seed) yield seed;
  }
}

/** The own steps with one turn changed and the facings run on from it. */
function turned(
  own: SequenceData,
  at: number,
  hand: HandSide,
  turns: TurnValue,
  otherWay: boolean
): SequenceData | null {
  const motion = own.steps[at]?.motions?.[hand];
  if (!motion) return null;
  let start = motion;
  if (otherWay) {
    if (!takesNearbyDirection(motion, turns)) return null;
    const near = applyTurnToMotion(turns, motion, hand, own.steps, at).motion;
    if (!near) return null;
    start = { ...motion, rotationDirection: reversed(near.rotationDirection) };
  }
  const next = applyTurnToMotion(turns, start, hand, own.steps, at).motion;
  if (!next) return null;
  const steps = own.steps.map((step, index) =>
    index === at
      ? { ...step, motions: { ...step.motions, [hand]: next } }
      : step
  );
  // Construct's sequences still carry the start under its older name.
  const startPlacement = own.startPlacement ?? own.startingPlacement;
  return {
    ...own,
    steps: recalculateAllOrientations({ ...own, startPlacement, steps }).steps,
  };
}

function takesNearbyDirection(motion: MotionData, turns: TurnValue): boolean {
  return (
    (motion.motionType === MotionType.STATIC ||
      motion.motionType === MotionType.DASH) &&
    motion.rotationDirection === RotationDirection.NO_ROTATION &&
    typeof turns === "number" &&
    turns > 0
  );
}

function reversed(direction: RotationDirection): RotationDirection {
  return direction === RotationDirection.CLOCKWISE
    ? RotationDirection.COUNTER_CLOCKWISE
    : RotationDirection.CLOCKWISE;
}

/**
 * True when the step the person changed holds their turn, as they left it.
 * Every later play of a LOOP repeats the first one's turns, so when the
 * LOOP comes back shorter than the step's place, the same place in an
 * earlier play stands for it.
 */
function shows(sequence: SequenceData, change: TurnChange): boolean {
  const at = change.index % sequence.steps.length;
  const motion = sequence.steps[at]?.motions?.[change.hand];
  return (
    motion !== undefined &&
    sameTurns(motion.turns, change.turns) &&
    motion.rotationDirection === change.rotationDirection
  );
}

function sameTurns(a: TurnValue | undefined, b: TurnValue | undefined) {
  return (
    a === b || (a !== undefined && b !== undefined && Number(a) === Number(b))
  );
}
