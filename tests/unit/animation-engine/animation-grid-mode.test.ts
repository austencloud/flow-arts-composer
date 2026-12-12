import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  gridFollowsBeat,
  resolveAnimationGridMode,
} from "#lib/shared/animation-engine/services/animation-grid-mode.js";
import { floorGridForStep } from "#lib/shared/3d/domain/constants/grid-layout.js";
import {
  rebuildPublicSequence,
  type PublicSequenceDocument,
} from "#lib/shared/3d/diagnostics/sweep/sweep-sequence-corpus.js";
import {
  GridLocation,
  GridMode,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { deriveGridMode } from "#lib/shared/pictograph/grid/services/grid-mode-deriver.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";

const { DIAMOND, BOX, SKEWED } = GridMode;

type Path = readonly [start: string, end: string];

const hand = ([startLocation, endLocation]: Path) => ({
  startLocation: startLocation as GridLocation,
  endLocation: endLocation as GridLocation,
  isVisible: true,
});

function step(left: Path | null, right: Path) {
  return {
    motions: {
      // An absent hand is an invisible placeholder parked at north.
      left: left ? hand(left) : { ...hand(["n", "n"]), isVisible: false },
      right: hand(right),
    },
  };
}

/** Every row of one of the app's own tables, as steps. */
function tableSteps(file: string) {
  const [header, ...rows] = readFileSync(
    resolve(__dirname, "../../../static/data/pictographs", file),
    "utf8"
  )
    .trim()
    .split(/\r?\n/);
  const column = (name: string) => header!.split(",").indexOf(name);
  return rows.map((row) => {
    const cell = row.split(",");
    return step(
      [cell[column("blueStartLocation")]!, cell[column("blueEndLocation")]!],
      [cell[column("redStartLocation")]!, cell[column("redEndLocation")]!]
    );
  });
}

// Diamond, then onto the box together, box, then back to the diamond.
const CROSS = [
  step(["e", "s"], ["n", "e"]),
  step(["s", "sw"], ["e", "se"]),
  step(["sw", "nw"], ["se", "sw"]),
  step(["nw", "e"], ["sw", "n"]),
];

describe("the grid behind the 2D animation", () => {
  it("follows the beat, from the start position to the end", () => {
    const at = (beat: number) =>
      resolveAnimationGridMode({ steps: CROSS }, DIAMOND, beat);
    expect([0, 0.9, 1, 1.99, 2, 2.5, 3, 3.99, 4, 5].map(at)).toEqual([
      DIAMOND, DIAMOND, DIAMOND, DIAMOND, SKEWED,
      SKEWED, BOX, BOX, SKEWED, SKEWED,
    ]);
  });

  it("shows the start position's own points when the first beat is skewed", () => {
    const steps = [step(["w", "nw"], ["e", "s"])];
    expect(resolveAnimationGridMode({ steps }, SKEWED, 0)).toBe(SKEWED);
    expect(resolveAnimationGridMode({ steps }, DIAMOND, 0)).toBe(DIAMOND);
    expect(resolveAnimationGridMode({ steps }, DIAMOND, 1)).toBe(SKEWED);
  });

  it("matches the 3D floor on every beat", () => {
    CROSS.forEach(({ motions }, index) => {
      expect(
        resolveAnimationGridMode({ steps: CROSS }, DIAMOND, index + 1)
      ).toBe(floorGridForStep(motions, CROSS, DIAMOND));
    });
  });

  it("matches the still picture of every row in the skewed table", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const steps = tableSteps("SkewedPictographDataframe.csv");
    expect(steps.length).toBeGreaterThan(100);
    const drawn = steps.map((_, index) =>
      resolveAnimationGridMode({ steps }, DIAMOND, index + 1)
    );
    const pictures = steps.map(({ motions }) =>
      deriveGridMode(
        motions.left as unknown as MotionData,
        motions.right as unknown as MotionData
      )
    );
    expect(drawn).toEqual(pictures);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it.each([
    ["DiamondPictographDataframe.csv", DIAMOND],
    ["BoxPictographDataframe.csv", BOX],
  ])("leaves every step of %s on its own grid", (file, gridMode) => {
    const steps = tableSteps(file);
    expect(steps.length).toBeGreaterThan(100);
    expect(gridFollowsBeat({ steps })).toBe(false);
    expect(resolveAnimationGridMode({ steps }, gridMode, 1)).toBe(gridMode);
  });

  it("leaves every public sequence on its stored grid", () => {
    const snapshot = JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../static/data/snapshots/public-sequences.json"),
        "utf8"
      )
    ) as { documents: PublicSequenceDocument[] };
    let count = 0;
    for (const document of snapshot.documents) {
      const sequence = rebuildPublicSequence(document);
      if (!sequence) continue;
      count++;
      for (let beat = 0; beat <= sequence.steps.length + 1; beat += 0.5) {
        expect(
          resolveAnimationGridMode(sequence, sequence.gridMode, beat),
          sequence.id
        ).toBe(sequence.gridMode);
      }
    }
    expect(count).toBeGreaterThan(500);
  });

  it("ignores the placeholder of a hand that is not there", () => {
    const steps = [step(null, ["ne", "se"])];
    expect(gridFollowsBeat({ steps })).toBe(false);
    expect(resolveAnimationGridMode({ steps }, BOX, 1)).toBe(BOX);
  });

  it("does not count the center as a point of either grid", () => {
    const steps = [step(["c", "n"], ["s", "c"])];
    expect(resolveAnimationGridMode({ steps }, DIAMOND, 1)).toBe(DIAMOND);
  });

  it("leaves joined grids, other modes and a missing sequence alone", () => {
    const conjoined = { toward: "e", steps: 1 };
    expect(
      resolveAnimationGridMode({ steps: CROSS, conjoined }, DIAMOND, 2)
    ).toBe(DIAMOND);
    expect(
      resolveAnimationGridMode({ steps: CROSS }, GridMode.EIGHT_POINT, 1)
    ).toBe(GridMode.EIGHT_POINT);
    expect(resolveAnimationGridMode(null, BOX, 1)).toBe(BOX);
  });
});
