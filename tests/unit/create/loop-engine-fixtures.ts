import { readFileSync } from "node:fs";
import path from "node:path";
import { LoopStepWorkshop } from "#lib/features/create/loop/services/loop-step-workshop.js";
import { LOOPValidator } from "#lib/features/create/shared/services/loop-validator.js";
import { SequenceAnalyzer } from "#lib/features/create/shared/services/sequence-analyzer.js";
import { SequenceExtender } from "#lib/features/create/shared/services/sequence-extender.js";
import { findPreviousRotationDirection } from "#lib/features/create/shared/services/step-operations/turns-handler.js";
import { applyTurnToMotion } from "#lib/shared/create/services/apply-turns-to-motion.js";
import { propagateOrientationsForHand } from "#lib/shared/create/services/orientation-propagation.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { CsvLoader } from "#lib/shared/foundation/services/data/csv-loader.js";
import { csvParser } from "#lib/shared/foundation/services/implementations/data/csv-parser.js";
import { betaDetector } from "#lib/shared/pictograph/prop/services/beta-detector.js";
import {
  MotionType,
  RotationDirection,
  type HandSide,
  type Orientation,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import { csvPictographParser } from "#lib/shared/pictograph/shared/services/csv-pictograph-parser.js";
import { MotionQueryHandler } from "#lib/shared/pictograph/shared/services/motion-query-handler.js";
import {
  buildSeed,
  loadPictographRows,
} from "../opus-sequence-parity/harness/canonical-fixtures";

const DIAMOND_CSV = readFileSync(
  path.resolve(
    process.cwd(),
    "static/data/pictographs/DiamondPictographDataframe.csv"
  ),
  "utf8"
);

/** The LOOP tab's workshop on the real engine, reading letters from the CSV. */
export function realWorkshop(): LoopStepWorkshop {
  const motionQueryHandler = new MotionQueryHandler(
    {
      async loadCSVDataSet() {
        return {
          success: true,
          data: { diamondData: DIAMOND_CSV, boxData: DIAMOND_CSV },
          sources: { diamond: "fetch", box: "fetch" },
        };
      },
    } as CsvLoader,
    csvParser,
    csvPictographParser
  );
  const extender = new SequenceExtender(
    { processReversals: (sequence: SequenceData) => sequence } as never,
    {} as never,
    {} as never,
    new LOOPValidator(),
    new SequenceAnalyzer(betaDetector),
    {} as never,
    motionQueryHandler
  );
  return new LoopStepWorkshop({} as never, {} as never, extender);
}

type Row = [letter: string, from: string, to: string, leftMotion: string];

/**
 * The own steps of Zeno's worked examples (diamond, from apart, two own
 * steps, both props facing in), found by making every CSV pair through
 * the engine and keeping the one whose LOOP matches his log line for line.
 */
export const SEEDS = {
  /** ¼ Rotated: Σ then X, eight steps. */
  quarter: [
    ["Σ", "alpha1", "gamma11", "static"],
    ["X", "gamma11", "alpha3", "anti"],
  ],
  /** ½ Rotated and Swapped: C then C, four steps. */
  half: [
    ["C", "alpha1", "alpha3", "anti"],
    ["C", "alpha3", "alpha5", "anti"],
  ],
  /** Reflected, Inverted and Rewound: Σ then W, four steps. */
  home: [
    ["Σ", "alpha1", "gamma7", "static"],
    ["W", "gamma7", "alpha1", "static"],
  ],
} satisfies Record<string, Row[]>;

/** Construct's grid holding these own steps, as the LOOP tab sees it. */
export function ownSteps(rows: readonly Row[]): SequenceData {
  const all = loadPictographRows("diamond");
  const chain = rows.map(([letter, from, to, leftMotion]) => {
    const row = all.find(
      (candidate) =>
        candidate.letter === letter &&
        candidate.startPlacement === from &&
        candidate.endPlacement === to &&
        candidate.left.motionType === leftMotion
    );
    if (!row) throw new Error(`No ${letter} ${from}→${to} in the CSV`);
    return row;
  });
  const [start, ...steps] = buildSeed(chain, "diamond");
  return {
    id: "loop-grid",
    word: "",
    gridMode: start!.gridMode,
    startPlacement: {
      ...start!,
      id: "start",
      isStartPlacement: true,
      gridPlacement: start!.startPlacement,
    },
    steps: steps.map((step, index) => ({ ...step, id: `own-${index + 1}` })),
  } as unknown as SequenceData;
}

/** Gives every step of a made LOOP an id of its own, as the grid does. */
export function withGridIds(sequence: SequenceData): SequenceData {
  return {
    ...sequence,
    steps: sequence.steps.map((step, index) => ({
      ...step,
      id: `grid-${index + 1}`,
    })),
  };
}

/**
 * A turn changed in Construct's step editor: a step that had no turns takes
 * the editor's direction (the last one on that hand before it, else
 * clockwise) unless one is given, and the facings run on from it.
 */
export function turnByHand(
  grid: SequenceData,
  stepNumber: number,
  hand: HandSide,
  turns: number,
  direction?: RotationDirection
): SequenceData {
  const index = stepNumber - 1;
  const motion = grid.steps[index]!.motions[hand];
  const unturned =
    (motion.motionType === MotionType.STATIC ||
      motion.motionType === MotionType.DASH) &&
    motion.rotationDirection === RotationDirection.NO_ROTATION;
  const start =
    unturned && turns > 0
      ? {
          ...motion,
          rotationDirection:
            direction ??
            findPreviousRotationDirection(grid.steps, stepNumber, hand),
        }
      : motion;
  const next = applyTurnToMotion(turns, start, hand, grid.steps, index).motion!;
  return byHand(grid, index, hand, next);
}

/**
 * A turning direction flipped in Construct's step editor: a pro becomes an
 * anti and back, and the facings run on from it.
 */
export function flipByHand(
  grid: SequenceData,
  stepNumber: number,
  hand: HandSide
): SequenceData {
  const index = stepNumber - 1;
  const motion = grid.steps[index]!.motions[hand];
  const swap: Partial<Record<MotionType, MotionType>> = {
    [MotionType.PRO]: MotionType.ANTI,
    [MotionType.ANTI]: MotionType.PRO,
  };
  const flipped = {
    ...motion,
    motionType: swap[motion.motionType] ?? motion.motionType,
    rotationDirection:
      motion.rotationDirection === RotationDirection.CLOCKWISE
        ? RotationDirection.COUNTER_CLOCKWISE
        : RotationDirection.CLOCKWISE,
  };
  const [next] = propagateOrientationsForHand(
    [
      {
        ...grid.steps[index]!,
        motions: { ...grid.steps[index]!.motions, [hand]: flipped },
      },
    ],
    hand,
    motion.startOrientation
  );
  return byHand(grid, index, hand, next!.motions[hand]);
}

/** A facing set by hand in Construct's step editor; the steps after follow. */
export function facingByHand(
  grid: SequenceData,
  stepNumber: number,
  hand: HandSide,
  orientation: Orientation
): SequenceData {
  const index = stepNumber - 1;
  const later = propagateOrientationsForHand(
    grid.steps.slice(index),
    hand,
    orientation
  );
  return { ...grid, steps: [...grid.steps.slice(0, index), ...later] };
}

/**
 * One motion changed as the step editor changes it: that motion keeps its
 * start facing, and the same hand's facings run on from its end.
 */
function byHand(
  grid: SequenceData,
  index: number,
  hand: HandSide,
  motion: MotionData
): SequenceData {
  const step = grid.steps[index]!;
  const changed = { ...step, motions: { ...step.motions, [hand]: motion } };
  const later = propagateOrientationsForHand(
    grid.steps.slice(index + 1),
    hand,
    motion.endOrientation
  );
  return {
    ...grid,
    steps: [...grid.steps.slice(0, index), changed, ...later],
  };
}

/** Every step's turns and turning direction, in the form of Zeno's log. */
export function turnsLine(sequence: SequenceData): string {
  const spin = (direction: string) => direction.replace("noRotation", "");
  return sequence.steps
    .map(
      ({ motions: { left, right } }, index) =>
        `${index + 1}: L${left.turns}${spin(left.rotationDirection)} R${right.turns}${spin(right.rotationDirection)}`
    )
    .join("  ");
}
