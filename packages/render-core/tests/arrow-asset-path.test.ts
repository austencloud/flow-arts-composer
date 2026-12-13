import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveFullArrowAssetPath } from "../src/calculations/arrow-asset-path.js";

const relativeAxes = [
  ["in", "from_radial"],
  ["out", "from_radial"],
  ["clock", "from_nonradial"],
  ["counter", "from_nonradial"],
  ["clockIn", "from_interradial_clock_in"],
  ["counterOut", "from_interradial_clock_in"],
  ["clockOut", "from_interradial_clock_out"],
  ["counterIn", "from_interradial_clock_out"],
] as const;

const centerAxes = [
  ["centerN", "from_center_n"],
  ["centerNE", "from_center_ne"],
  ["centerE", "from_center_e"],
  ["centerSE", "from_center_se"],
  ["centerS", "from_center_s"],
  ["centerSW", "from_center_sw"],
  ["centerW", "from_center_w"],
  ["centerNW", "from_center_nw"],
] as const;

describe("full arrow asset paths", () => {
  it.each(["pro", "anti", "static", "dash"] as const)(
    "selects every relative quarter-turn axis for %s",
    (motionType) => {
      for (const [startOrientation, folder] of relativeAxes) {
        expect(
          resolveFullArrowAssetPath({
            motionType,
            startOrientation,
            turns: 0.25,
          })
        ).toBe(`images/arrows/${motionType}/${folder}/${motionType}_0.25.svg`);
      }
    }
  );

  it.each(["static", "dash"] as const)(
    "selects every absolute center quarter-turn axis for %s",
    (motionType) => {
      for (const [startOrientation, folder] of centerAxes) {
        expect(
          resolveFullArrowAssetPath({
            motionType,
            startOrientation,
            turns: 0.25,
          })
        ).toBe(`images/arrows/${motionType}/${folder}/${motionType}_0.25.svg`);
      }
    }
  );

  it.each([
    ["CLOCKIN", "from_interradial_clock_in"],
    ["counterout", "from_interradial_clock_in"],
    ["ClockOut", "from_interradial_clock_out"],
    ["COUNTERIN", "from_interradial_clock_out"],
    ["centerne", "from_center_ne"],
    ["CENTERNW", "from_center_nw"],
  ] as const)(
    "normalizes the MCP orientation token %s before selecting %s",
    (startOrientation, folder) => {
      expect(
        resolveFullArrowAssetPath({
          motionType: startOrientation.toLowerCase().startsWith("center")
            ? "static"
            : "pro",
          startOrientation: startOrientation as never,
          turns: 0.25,
        })
      ).toContain(`/${folder}/`);
    }
  );

  it.each(["arc45", "arc135"] as const)(
    "names the guide's %s art beside the plain arrow",
    (skewArc) => {
      expect(
        resolveFullArrowAssetPath({
          motionType: "anti",
          startOrientation: "in",
          turns: 0,
          skewArc,
        })
      ).toBe(`images/arrows/anti/from_radial/anti_0.0_${skewArc}.svg`);
    }
  );

  it.each([
    [0.75, "0.5"],
    [1.25, "1.0"],
    [1.75, "1.5"],
    [2.25, "2.0"],
    [2.75, "2.5"],
  ] as const)(
    "borrows the arrow a quarter turn below %s until its own is drawn",
    (turns, drawn) => {
      for (const motionType of ["pro", "anti", "static", "dash"] as const) {
        for (const startOrientation of ["in", "clock", "clockIn"] as const) {
          const path = resolveFullArrowAssetPath({
            motionType,
            startOrientation,
            turns,
          });
          expect(path).toMatch(new RegExp(`_${drawn}\\.svg$`));
          const onDisk = fileURLToPath(
            new URL(`../../../static/${path}`, import.meta.url)
          );
          expect(existsSync(onDisk), path).toBe(true);
        }
      }
    }
  );

  it.each([0, 0.25, 0.5, 1, 1.5, 3] as const)(
    "keeps the arrow drawn for %s turns",
    (turns) => {
      const path = resolveFullArrowAssetPath({
        motionType: "pro",
        startOrientation: "in",
        turns,
      });
      const label = Number.isInteger(turns) ? `${turns}.0` : `${turns}`;
      expect(path).toBe(`images/arrows/pro/from_radial/pro_${label}.svg`);
    }
  );

  it("keeps float on its turn-invariant asset", () => {
    expect(
      resolveFullArrowAssetPath({
        motionType: "float",
        startOrientation: "clockIn",
        turns: "fl",
      })
    ).toBe("images/arrows/float.svg");
  });
});
