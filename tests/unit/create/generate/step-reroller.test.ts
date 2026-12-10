// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CsvVariationProvider,
  loadDiamondVariations,
} from "../../../../packages/sequence-engine/tests/helpers/csv-variations";
import { GenerationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
import { BuildResultTransformer } from "#lib/shared/create/services/build-result-transformer.js";
import { reversalDetector } from "#lib/shared/create/services/reversal-detector.js";
import { sequenceMetadataManager } from "#lib/features/create/generate/shared/services/sequence-metadata-manager.js";
import { createGenerationConfigState } from "#lib/features/create/generate/state/generate-config.svelte.js";
import { uiConfigToGenerationOptions } from "#lib/shared/create/utils/config-mapper.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { SequenceExtender } from "#lib/features/create/shared/services/sequence-extender.js";
import { LOOPValidator } from "#lib/features/create/shared/services/loop-validator.js";
import { SequenceAnalyzer } from "#lib/features/create/shared/services/sequence-analyzer.js";
import { betaDetector } from "#lib/shared/pictograph/prop/services/beta-detector.js";
import { MotionQueryHandler } from "#lib/shared/pictograph/shared/services/motion-query-handler.js";
import { csvPictographParser } from "#lib/shared/pictograph/shared/services/csv-pictograph-parser.js";
import { csvParser } from "#lib/shared/foundation/services/implementations/data/csv-parser.js";
import type { CsvLoader } from "#lib/shared/foundation/services/data/csv-loader.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import {
  StepReroller,
  stepSignature,
} from "#lib/features/create/generate/shared/services/step-reroller.js";

// Reroll one step (weak-leg card, 2026-12-07): Regenerate throws away every
// step. These drive the real generator and the real LOOP Extend so a reroll
// that quietly changes a neighbour, breaks the LOOP, or leaves the props
// facing the wrong way into the next step shows up here.

beforeEach(() => localStorage.clear());

function orchestrator(): GenerationOrchestrator {
  const variations = loadDiamondVariations();
  const csv = new CsvVariationProvider(variations);
  const provider = {
    initialize: vi.fn().mockResolvedValue(undefined),
    getAllVariationsForGrid: vi.fn(async () => variations),
    getVariations: (letter: string, placement: string, grid: string) =>
      csv.getVariations(letter, placement, grid),
    getAllVariations: (grid: string) => csv.getAllVariations(grid),
  };
  return new GenerationOrchestrator(
    provider as never,
    new BuildResultTransformer(sequenceMetadataManager, reversalDetector),
    sequenceMetadataManager
  );
}

const DIAMOND_CSV = readFileSync(
  path.resolve(process.cwd(), "static/data/pictographs/DiamondPictographDataframe.csv"),
  "utf8"
);

function extender(): SequenceExtender {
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
  return new SequenceExtender(
    reversalDetector,
    {} as never,
    {} as never,
    new LOOPValidator(),
    new SequenceAnalyzer(betaDetector),
    {} as never,
    motionQueryHandler
  );
}

function optionsFor(overrides: Record<string, unknown>) {
  const state = createGenerationConfigState({ level: 2, turnIntensity: 1, ...overrides } as never);
  return uiConfigToGenerationOptions(state.config, PropType.STAFF);
}

function move(step: StepData): string {
  return stepSignature(step).split("|").slice(0, 1).concat(
    (["left", "right"] as const).map((side) => {
      const m = step.motions[side];
      return [m.motionType, m.rotationDirection, m.startLocation, m.endLocation, m.turns].join(",");
    })
  ).join("|");
}

/** Each step's props start facing the way the step before left them. */
function expectOrientationChain(sequence: SequenceData) {
  for (const side of ["left", "right"] as const) {
    let facing = sequence.startPlacement!.motions[side].endOrientation;
    for (const step of sequence.steps) {
      expect(step.motions[side].startOrientation).toBe(facing);
      facing = step.motions[side].endOrientation;
    }
  }
}

describe("StepReroller on a free sequence", () => {
  it("changes only the tapped step, which still fits between its neighbours", async () => {
    const generator = orchestrator();
    const reroller = new StepReroller(generator, extender());
    const options = optionsFor({ loopEnabled: false, length: 8 });
    let rerolled = 0;

    for (let run = 0; run < 3; run++) {
      const sequence = await generator.generateSequence(options);
      for (let n = 1; n <= sequence.steps.length; n++) {
        const outcome = await reroller.rerollStep(sequence, n, options);
        if (outcome.kind === "no-other-step") continue;
        expect(outcome.kind).toBe("rerolled");
        if (outcome.kind !== "rerolled") continue;
        rerolled++;
        const next = outcome.sequence;
        expect(next.steps).toHaveLength(sequence.steps.length);
        expect(outcome.changedSteps).toEqual([n]);
        const before = sequence.steps[n - 1]!;
        const after = next.steps[n - 1]!;
        expect(after.startPlacement).toBe(before.startPlacement);
        expect(after.endPlacement).toBe(before.endPlacement);
        expect(move(after)).not.toBe(move(before));
        next.steps.forEach((s, i) => {
          expect(s.stepNumber).toBe(i + 1);
          if (i !== n - 1) expect(move(s)).toBe(move(sequence.steps[i]!));
        });
        expectOrientationChain(next);
        expect(next.id).toBe(sequence.id);
      }
    }
    // Most gaps have more than one move that fits.
    expect(rerolled).toBeGreaterThan(12);
  }, 60_000);
});

describe("StepReroller tapped again", () => {
  it("works through the other moves before one comes back", async () => {
    const generator = orchestrator();
    const reroller = new StepReroller(generator, extender());
    const options = optionsFor({ loopEnabled: false, length: 8 });
    let checked = 0;

    for (let run = 0; run < 4; run++) {
      let sequence = await generator.generateSequence(options);
      for (const n of [2, 5]) {
        const moves = [move(sequence.steps[n - 1]!)];
        for (let tap = 0; tap < 4; tap++) {
          const outcome = await reroller.rerollStep(sequence, n, options);
          if (outcome.kind !== "rerolled") break;
          sequence = outcome.sequence;
          moves.push(move(sequence.steps[n - 1]!));
        }
        const distinct = new Set(moves).size;
        // A move comes back two taps later only when there are just two.
        for (let i = 2; i < moves.length; i++) {
          if (moves[i] === moves[i - 2]) expect(distinct).toBeLessThanOrEqual(2);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  }, 60_000);
});

describe("StepReroller on a LOOP", () => {
  const recipes = [
    ["halved rotated", { loopEnabled: true, loopType: "rotated", period: "halved", length: 8 }],
    ["quartered rotated", { loopEnabled: true, loopType: "rotated", period: "quartered", length: 16 }],
    ["halved mirrored", { loopEnabled: true, loopType: "mirrored", period: "halved", length: 8 }],
    ["halved swapped", { loopEnabled: true, loopType: "swapped", period: "halved", length: 8 }],
    ["halved rewound", { loopEnabled: true, loopType: "strict_rewound", period: "halved", length: 8 }],
  ] as const;

  for (const [name, overrides] of recipes) {
    it(`keeps it the same LOOP and changes the step in every repeat: ${name}`, async () => {
      const generator = orchestrator();
      const reroller = new StepReroller(generator, extender());
      const options = optionsFor(overrides);
      let rerolled = 0;

      for (let run = 0; run < 3; run++) {
        const sequence = await generator.generateSequence(options);
        const recipe = await reroller.findLoopRecipe(sequence);
        expect(recipe).not.toBeNull();
        const part = recipe!.partLength;
        const repeats = sequence.steps.length / part;

        // A step in the first part and one in a later repeat.
        for (const n of [1, Math.min(part + 2, sequence.steps.length)]) {
          const outcome = await reroller.rerollStep(sequence, n, options);
          if (outcome.kind === "no-other-step") continue;
          expect(outcome.kind).toBe("rerolled");
          if (outcome.kind !== "rerolled") continue;
          rerolled++;
          const next = outcome.sequence;
          expect(next.steps).toHaveLength(sequence.steps.length);
          expect(next.isCircular).toBe(true);
          expect(next.loopType).toBe(sequence.loopType);
          expect(move(next.steps[n - 1]!)).not.toBe(move(sequence.steps[n - 1]!));
          // One step of the part changed, so one step in each repeat did.
          expect(outcome.changedSteps).toHaveLength(repeats);
          expect(outcome.changedSteps).toContain(n);
          // Still the same LOOP: its first part repeats into exactly this.
          expect(await reroller.findLoopRecipe(next)).not.toBeNull();
          expectOrientationChain(next);
          // Every step still starts where the one before ended.
          next.steps.forEach((s, i) => {
            if (i > 0) expect(s.startPlacement).toBe(next.steps[i - 1]!.endPlacement);
          });
        }
      }
      expect(rerolled).toBeGreaterThan(0);
    }, 60_000);
  }
});
