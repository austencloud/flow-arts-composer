import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveFullArrowAssetPath } from "../src/calculations/arrow-asset-path.js";
import {
  placeGuideArrow,
  skewArrowArc,
  type GuideArrowMotion,
} from "../src/calculations/skewed-arrow.js";

const STATIC_ROOT = new URL("../../../static/", import.meta.url);
const RING = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

function hand(
  text: string,
  side: "left" | "right",
  extra: Partial<GuideArrowMotion> = {}
): GuideArrowMotion {
  const [motionType, startLocation, endLocation, rotationDirection] =
    text.split(" ");
  return {
    motionType: motionType!,
    startLocation: startLocation!,
    endLocation: endLocation!,
    rotationDirection: rotationDirection!,
    startOrientation: "in",
    turns: 0,
    hand: side,
    ...extra,
  };
}

function tableSteps(name: string): [GuideArrowMotion, GuideArrowMotion][] {
  const file = fileURLToPath(
    new URL(`data/pictographs/${name}PictographDataframe.csv`, STATIC_ROOT)
  );
  const [header, ...rows] = readFileSync(file, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));
  const read = (row: string[], prefix: string, side: "left" | "right") => {
    const field = (key: string) => row[header!.indexOf(`${prefix}${key}`)]!;
    return hand(
      [
        field("MotionType"),
        field("StartLocation"),
        field("EndLocation"),
        field("RotationDirection"),
      ].join(" "),
      side
    );
  };
  return rows.map((row) => [
    read(row, "blue", "left"),
    read(row, "red", "right"),
  ]);
}

describe("arrows on a skewed step", () => {
  // Guide pages 5 to 7, measured from the master: the center of each arrow.
  it.each([
    ["{A‡} red", "pro n se cw", "pro s nw cw", "right", 632, 405, 0],
    ["{A‡} blue", "pro s nw cw", "pro n se cw", "left", 318, 545, 180],
    ["{B‡} red", "anti n se ccw", "anti s nw ccw", "right", 610, 376, 0],
    ["{A=} red", "pro n ne cw", "pro s sw cw", "right", 582, 225, 0],
    ["{B=} red", "anti n ne ccw", "anti s sw ccw", "right", 565, 262, 0],
    ["{G‡} blue", "pro n se cw", "pro n se cw", "left", 617, 383, 0],
    ["{G‡} red", "pro n se cw", "pro n se cw", "right", 690, 365, 0],
  ] as const)(
    "sits where the guide draws %s",
    (_, own, other, side, x, y, rotation) => {
      const placed = placeGuideArrow(
        hand(own, side),
        hand(other, side === "left" ? "right" : "left")
      );
      expect(placed?.rotation).toBe(rotation);
      expect(Math.hypot(placed!.x - x, placed!.y - y)).toBeLessThan(12);
    }
  );

  it("turns and mirrors with the step", () => {
    const solo = hand("pro n se cw", "right");
    const north = placeGuideArrow(solo)!;
    RING.forEach((start, index) => {
      const turned = placeGuideArrow(
        hand(`pro ${start} ${RING[(index + 3) % 8]} cw`, "right")
      )!;
      const angle = (index * Math.PI) / 4;
      const [dx, dy] = [north.x - 475, north.y - 475];
      expect(turned.rotation).toBe(index * 45);
      expect(turned.x - 475).toBeCloseTo(
        dx * Math.cos(angle) - dy * Math.sin(angle)
      );
      expect(turned.y - 475).toBeCloseTo(
        dx * Math.sin(angle) + dy * Math.cos(angle)
      );
    });
    const mirrored = placeGuideArrow(hand("pro n sw ccw", "right"))!;
    expect(mirrored.x - 475).toBeCloseTo(475 - north.x);
    expect(mirrored.y).toBeCloseTo(north.y);
  });

  it("answers for every skewed shift in the table with art that exists", () => {
    let skewed = 0;
    for (const step of tableSteps("Skewed")) {
      step.forEach((motion, index) => {
        const skewArc = skewArrowArc(motion);
        if (!skewArc) return;
        skewed += 1;
        expect(placeGuideArrow(motion, step[1 - index])).not.toBeNull();
        const art = resolveFullArrowAssetPath({
          motionType: motion.motionType as "pro" | "anti",
          startOrientation: "in",
          turns: 0,
          skewArc,
        });
        expect(existsSync(new URL(art, STATIC_ROOT))).toBe(true);
      });
    }
    expect(skewed).toBe(7168);
  });

  it.each(["Diamond", "Box"])(
    "leaves every %s step to its own placement",
    (grid) => {
      const steps = tableSteps(grid);
      expect(steps.length).toBeGreaterThan(500);
      for (const [left, right] of steps) {
        expect(skewArrowArc(left)).toBeNull();
        expect(skewArrowArc(right)).toBeNull();
        expect(placeGuideArrow(left, right)).toBeNull();
        expect(placeGuideArrow(right, left)).toBeNull();
      }
    }
  );

  it("draws a skewed shift the same at every turn count and start", () => {
    const starts = ["in", "out", "clock", "counter", "clockIn", "counterOut"];
    for (const path of ["pro n se cw", "anti n ne ccw"]) {
      const zero = hand(path, "right");
      const arc = skewArrowArc(zero);
      expect(arc).not.toBeNull();
      for (const turns of [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3]) {
        for (const startOrientation of starts) {
          const motion = hand(path, "right", { turns, startOrientation });
          expect(skewArrowArc(motion)).toBe(arc);
          expect(placeGuideArrow(motion)).toEqual(placeGuideArrow(zero));
          const art = resolveFullArrowAssetPath({
            motionType: motion.motionType as "pro" | "anti",
            startOrientation: startOrientation as "in",
            turns,
            skewArc: arc,
          });
          expect(existsSync(new URL(art, STATIC_ROOT))).toBe(true);
        }
      }
    }
  });

  it("leaves a plain shift with turns alone beside a skewed one", () => {
    const skewed = hand("pro s nw cw", "left", { turns: 1 });
    const turned = hand("pro n e cw", "right", { turns: 1 });
    const clock = hand("pro n e cw", "right", { startOrientation: "clock" });
    expect(placeGuideArrow(turned, skewed)).toBeNull();
    expect(placeGuideArrow(clock, skewed)).toBeNull();
    expect(skewArrowArc(turned)).toBeNull();
  });

  it("does not answer for a float", () => {
    const float = hand("pro n se cw", "right", { turns: "fl" });
    expect(skewArrowArc(float)).toBeNull();
    expect(placeGuideArrow(float)).toBeNull();
  });

  it("does not draw a move with no name as a plain or skewed shift", () => {
    for (const path of ["pro n nw cw", "pro n s cw", "pro n center cw"]) {
      expect(skewArrowArc(hand(path, "right"))).toBeNull();
      expect(placeGuideArrow(hand(path, "right"))).toBeNull();
    }
  });
});
