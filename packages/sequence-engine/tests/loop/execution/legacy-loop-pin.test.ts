/**
 * Today's LOOPs, pinned before Rewound learned to mix. Every legacy type at
 * halves and quarters, in the two specs Generate and Extend build for it,
 * must validate, target and complete exactly as it did on main when this pin
 * was written (2026-11-30). A digest per case keeps the snapshot small; the
 * readable result for a case is one `readSequence` away.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  completeLOOPExtension,
  legacyExtensionSpec,
} from "../../../src/loop/execution/complete-loop-extension.js";
import { getLOOPSpecExpansionMultiplier } from "../../../src/loop/execution/spec-executor.js";
import {
  LOOPComponent,
  loopSpecFromLegacyRhythm,
  symmetricSpec,
  validateLOOPSpec,
  type LOOPSpec,
} from "../../../src/loop/loop-spec.js";
import { ALL_LOOP_TYPES, Period } from "../../../src/loop/loop-types.js";
import { determineEndPlacementsForSpec } from "../../../src/loop/targeting/LOOPEndPlacementSelector.js";
import {
  placementsOf,
  readSequence,
  seededRandom,
  seedsBetween,
  type TestGrid,
} from "../../helpers/loop-seeds.js";

const GRIDS: readonly TestGrid[] = ["diamond", "box"];

// One seed for every start and end of both grids, the same every run.
const random = seededRandom(20261130);
const SEEDS = GRIDS.flatMap((grid) =>
  placementsOf(grid).flatMap((start) =>
    placementsOf(grid).flatMap((end) =>
      seedsBetween(grid, start, end, 1, random).map((seed) => ({
        grid,
        start,
        end,
        seed,
      }))
    )
  )
);

function attempt<T>(run: () => T): T | string {
  try {
    return run();
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function reading(spec: LOOPSpec): string {
  const lines: string[] = [];
  lines.push(
    `rules ${validateLOOPSpec(spec)
      .map((error) => error.rule)
      .join(",")}`
  );
  lines.push(`multiplier ${String(attempt(() => getLOOPSpecExpansionMultiplier(spec)))}`);
  for (const grid of GRIDS)
    for (const start of placementsOf(grid))
      lines.push(
        `${start} -> ${determineEndPlacementsForSpec(spec, start).join(",")}`
      );
  for (const { start, end, seed } of SEEDS) {
    const ends = determineEndPlacementsForSpec(spec, start);
    if (ends.length > 0 && !ends.includes(end)) continue;
    const result = attempt(() => completeLOOPExtension(seed, { spec }));
    lines.push(
      typeof result === "string"
        ? `${start}>${end} ${result}`
        : `${start}>${end} ${result.orientationCycleCount} ${result.reduced}\n${readSequence(result.steps)}`
    );
  }
  return lines.join("\n");
}

const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

describe("legacy LOOPs keep today's behaviour", () => {
  it("has seeds for most starts and ends of both grids", () => {
    expect(SEEDS.length).toBeGreaterThan(400);
  });

  it.each(ALL_LOOP_TYPES)("%s validates, targets and completes as on main", (type) => {
    const digests: Record<string, string> = {};
    for (const rhythm of [2, 4] as const) {
      digests[`generate ${rhythm}`] = digest(
        reading(loopSpecFromLegacyRhythm(type, rhythm))
      );
      digests[`extend ${rhythm}`] = digest(
        reading(
          legacyExtensionSpec(
            type,
            rhythm === 4 ? Period.QUARTERED : Period.HALVED
          )
        )
      );
    }
    expect(digests).toMatchSnapshot();
  });

  it("still refuses Rewound with another change when no order is given", () => {
    for (const other of [
      LOOPComponent.ROTATED,
      LOOPComponent.MIRRORED,
      LOOPComponent.SWAPPED,
      LOOPComponent.INVERTED,
    ]) {
      const spec = symmetricSpec(
        new Map([
          [LOOPComponent.REWOUND, { period: 2 }],
          [other, { period: 2 }],
        ])
      );
      expect(validateLOOPSpec(spec).map((error) => error.rule)).toContain(
        "rewound_exclusivity"
      );
    }
  });
});
