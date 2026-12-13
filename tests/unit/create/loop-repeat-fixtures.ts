import { readFileSync } from "node:fs";
import path from "node:path";
import { LoopStepWorkshop } from "#lib/features/create/loop/services/loop-step-workshop.js";
import { LOOPValidator } from "#lib/features/create/shared/services/loop-validator.js";
import { SequenceAnalyzer } from "#lib/features/create/shared/services/sequence-analyzer.js";
import { SequenceExtender } from "#lib/features/create/shared/services/sequence-extender.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { CsvLoader } from "#lib/shared/foundation/services/data/csv-loader.js";
import { csvParser } from "#lib/shared/foundation/services/implementations/data/csv-parser.js";
import { betaDetector } from "#lib/shared/pictograph/prop/services/beta-detector.js";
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

export type Row = [
  letter: string,
  from: string,
  to: string,
  leftMotion: string,
];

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
