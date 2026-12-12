import { calculateEndOrientation } from "@tka/render-core";
import { calculateCardMandalaPaths } from "@tka/render-composition";
import { describe, expect, it } from "vitest";
import {
  calculateBuilderEndOrientation,
  deriveBuilderMotionGeometry,
} from "#lib/features/assemble-lab/services/builder-motion-geometry.js";
import { calculatePropState } from "#lib/shared/3d/services/prop-state-interpolator.js";
import type { MotionConfig3D } from "#lib/shared/3d/domain/models/motion-data-3d.js";
import { mapOrientationToAngle } from "#lib/shared/animation-engine/services/angle-calculator.js";
import { calculateMotionEndpoints } from "#lib/shared/animation-engine/services/endpoint-calculator.js";
import { LOCATION_ANGLES } from "#lib/shared/foundation/domain/math-constants.js";
import { calculate as calculateMandala } from "#lib/shared/mandala/services/mandala-geometry-calculator.js";
import { calculateEndOrientation as calculateAppEndOrientation } from "#lib/shared/render/core/calculations/orientation.js";
import type { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  HandSide,
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";

/**
 * The still picture and the start of the next step both face the way the
 * facing rule says. A step whose prop ends anywhere else snaps at the beat
 * line, which is what an anti prop did on every short and long skew.
 */
const RING = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as GridLocation[];
const FACINGS = [
  Orientation.IN,
  Orientation.CLOCK_IN,
  Orientation.CLOCK,
  Orientation.CLOCK_OUT,
  Orientation.OUT,
  Orientation.COUNTER_OUT,
  Orientation.COUNTER,
  Orientation.COUNTER_IN,
];
const TURNS = Array.from({ length: 13 }, (_, quarters) => quarters / 4);
const DEGREES = 180 / Math.PI;

interface Shift {
  readonly label: string;
  readonly kind: MotionType.PRO | MotionType.ANTI;
  readonly arc: number;
  /** 1 when the hand goes clockwise on screen. */
  readonly way: 1 | -1;
  readonly turns: number;
  readonly start: GridLocation;
  readonly end: GridLocation;
  readonly rotation: RotationDirection;
  readonly facing: Orientation;
}

/** Every shift the two hands can make on one grid or across both. */
function* shifts(points: readonly number[] = [1, 2, 3]): Generator<Shift> {
  for (const kind of [MotionType.PRO, MotionType.ANTI] as const)
    for (const count of points)
      for (const way of [1, -1] as const)
        for (let from = 0; from < 8; from++)
          for (const turns of TURNS)
            for (const facing of FACINGS) {
              const start = RING[from]!;
              const end = RING[(from + way * count + 8) % 8]!;
              const propWay = kind === MotionType.PRO ? way : -way;
              yield {
                label: `${kind} ${start} to ${end}, ${turns} turns, from ${facing}`,
                kind,
                arc: count * 45,
                way,
                turns,
                start,
                end,
                rotation:
                  propWay === 1
                    ? RotationDirection.CLOCKWISE
                    : RotationDirection.COUNTER_CLOCKWISE,
                facing,
              };
            }
}

function facingRule(shift: Shift): Orientation {
  return calculateEndOrientation({
    motionType: shift.kind,
    turns: shift.turns,
    rotationDirection: shift.rotation,
    startLocation: shift.start,
    endLocation: shift.end,
    startOrientation: shift.facing,
  } as Parameters<typeof calculateEndOrientation>[0]) as Orientation;
}

const angleFor = (shift: Shift) =>
  mapOrientationToAngle(facingRule(shift), LOCATION_ANGLES[shift.end]);

/** How far apart two directions are, in degrees, whole circles removed. */
function apart(a: number, b: number): number {
  const turn = ((((a - b) * DEGREES) % 360) + 360) % 360;
  return Math.min(turn, 360 - turn);
}

const motionData = (shift: Shift) =>
  createMotionData({
    motionType: shift.kind,
    rotationDirection: shift.rotation,
    startLocation: shift.start,
    endLocation: shift.end,
    startOrientation: shift.facing,
    endOrientation: facingRule(shift),
    turns: shift.turns,
    hand: HandSide.LEFT,
  });

const expectedTurn = ({ kind, arc, turns }: Shift) =>
  kind === MotionType.PRO ? arc + turns * 180 : -((turns + 1) * 180 - arc);

describe("a prop ends every shift where the facing rule says", () => {
  it("in 2D, turning the right amount the right way", () => {
    let count = 0;
    for (const shift of shifts([1, 2, 3, 4])) {
      const ends = calculateMotionEndpoints(motionData(shift));
      if (apart(ends.targetStaffAngle, angleFor(shift)) > 0.001)
        expect.fail(`${shift.label} ends facing the wrong way`);
      if (
        apart(ends.startStaffAngle + ends.staffRotationDelta, angleFor(shift)) >
        0.001
      )
        expect.fail(`${shift.label} arrives facing the wrong way`);
      // Half way round, the shorter way cannot say which way the hand went.
      if (shift.arc < 180 || shift.kind === MotionType.ANTI) {
        const turned = ends.staffRotationDelta * DEGREES * shift.way;
        expect(turned, shift.label).toBeCloseTo(expectedTurn(shift), 6);
      }
      count++;
    }
    expect(count).toBe(13312);
  });

  it("in 3D, all the way along", () => {
    for (const shift of shifts()) {
      // 3D has no angle of its own for the four in-between facings.
      if (FACINGS.indexOf(shift.facing) % 2 === 1) continue;
      const config = {
        plane: "wall",
        startLocation: shift.start,
        endLocation: shift.end,
        motionType: shift.kind,
        rotationDirection: shift.rotation,
        turns: shift.turns,
        startOrientation: shift.facing,
        endOrientation: facingRule(shift),
      } as unknown as MotionConfig3D;
      const start = mapOrientationToAngle(
        shift.facing,
        LOCATION_ANGLES[shift.start]
      );
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const expected =
          start + (shift.way * expectedTurn(shift) * progress) / DEGREES;
        const drawn = calculatePropState(config, progress).staffRotationAngle;
        if (apart(drawn, expected) > 0.001)
          expect.fail(`${shift.label} is wrong at ${progress}`);
      }
    }
  });

  it("in Assemble, which also writes the facing down", () => {
    for (const shift of shifts()) {
      const geometry = deriveBuilderMotionGeometry(
        shift.start,
        shift.end,
        shift.facing,
        shift.rotation,
        shift.turns
      );
      expect(
        geometry.staffRotationDelta * DEGREES * shift.way,
        shift.label
      ).toBeCloseTo(expectedTurn(shift), 6);
      expect(
        calculateBuilderEndOrientation(
          shift.facing,
          shift.start,
          shift.end,
          shift.rotation,
          shift.turns
        ),
        shift.label
      ).toBe(facingRule(shift));
    }
  });

  it("in both mandalas, on the first step and on a step that carries on", () => {
    // The tip of the traced line, seen from the hand it belongs to.
    const tipAngle = (x: number, y: number, at: GridLocation, radius: number) =>
      Math.atan2(
        y - Math.sin(LOCATION_ANGLES[at]) * radius,
        x - Math.cos(LOCATION_ANGLES[at]) * radius
      );
    const still = (shift: Shift) => ({
      ...motionData(shift),
      motionType: MotionType.STATIC,
      rotationDirection: RotationDirection.NO_ROTATION,
      turns: 0,
      endLocation: shift.start,
      endOrientation: shift.facing,
    });

    for (const shift of shifts()) {
      // Every facing and every quarter is the 2D test's job.
      if (shift.turns > 1.5 || shift.facing === Orientation.CLOCK_IN) continue;
      for (const before of [[], [still(shift)]]) {
        const steps = [...before, motionData(shift)].map((left, index) => ({
          stepNumber: index + 1,
          motions: { left, right: { ...left, isVisible: false } },
        }));
        const drawn = calculateMandala(steps as never).left;
        const [x, y] = drawn[1]!.d.split(" ").slice(-2).map(Number);
        const card = calculateCardMandalaPaths(
          steps.map(({ stepNumber, motions }) => ({
            stepNumber,
            leftMotion: motions.left,
            rightMotion: motions.right,
          }))
        ).left;
        const [cardX, cardY] = card[1]!.split(" ").slice(-2).map(Number);
        for (const tip of [
          tipAngle(x!, y!, shift.end, 80),
          tipAngle(cardX!, cardY!, shift.end, 80),
        ]) {
          if (apart(tip, angleFor(shift)) > 0.05)
            expect.fail(`${shift.label} is drawn to the wrong end`);
        }
      }
    }
  });

  it("by the same facing rule the app keeps its own copy of", () => {
    for (const shift of shifts()) {
      expect(
        calculateAppEndOrientation({
          motionType: shift.kind,
          turns: shift.turns,
          rotationDirection: shift.rotation,
          startLocation: shift.start,
          endLocation: shift.end,
          startOrientation: shift.facing,
        } as Parameters<typeof calculateAppEndOrientation>[0])
      ).toBe(facingRule(shift));
    }
  });
});
