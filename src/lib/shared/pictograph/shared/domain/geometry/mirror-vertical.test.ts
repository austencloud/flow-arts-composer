import { describe, expect, it } from "vitest";
import {
  GridLocation,
  GridMode,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { Orientation } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { PropRotAngleManager } from "#lib/shared/pictograph/prop/services/prop-rot-angle-manager.js";
import {
  flipOrientation,
  mirrorLocation,
  mirrorOrientation,
} from "./mirror-vertical.js";

// The rule is checked against the app's own drawing: a reflected prop must be
// drawn at the reflected angle. SVG angles run clockwise from east, so
// reflecting left and right sends a to 180 - a and reflecting up and down
// sends a to -a.
const norm = (angle: number) => ((angle % 360) + 360) % 360;
const flipLocation = (location: GridLocation): GridLocation =>
  location.includes("n")
    ? (location.replace("n", "s") as GridLocation)
    : location.includes("s")
      ? (location.replace("s", "n") as GridLocation)
      : location;

const ORIENTATIONS = Object.values(Orientation);
const isCenter = (o: Orientation) => o.startsWith("center");
const PERIMETER = Object.values(GridLocation).filter(
  (l) => l !== GridLocation.CENTER
);
const isCardinal = (l: GridLocation) => l.length === 1;
const modeFor = (l: GridLocation) =>
  isCardinal(l) ? GridMode.DIAMOND : GridMode.BOX;

const angle = (l: GridLocation, o: Orientation, m: GridMode) =>
  PropRotAngleManager.calculateRotation(l, o, m);

// Every pair the drawing table has a real entry for.
const cases: Array<[Orientation, GridLocation, GridMode]> = [];
for (const o of ORIENTATIONS) {
  if (isCenter(o)) cases.push([o, GridLocation.CENTER, GridMode.CENTRIC]);
  else for (const l of PERIMETER) cases.push([o, l, modeFor(l)]);
}

describe("Mirror and Flip against the drawn prop angle", () => {
  it("covers every orientation", () => {
    expect(new Set(cases.map((c) => c[0])).size).toBe(ORIENTATIONS.length);
  });

  it.each(cases)("Mirror %s at %s (%s)", (o, l, mode) => {
    const before = angle(l, o, mode);
    const after = angle(
      mirrorLocation(l) as GridLocation,
      mirrorOrientation(o),
      mode
    );
    expect(norm(after)).toBe(norm(180 - before));
  });

  it.each(cases)("Flip %s at %s (%s)", (o, l, mode) => {
    const before = angle(l, o, mode);
    const after = angle(flipLocation(l), flipOrientation(o), mode);
    expect(norm(after)).toBe(norm(-before));
  });

  it.each(ORIENTATIONS)("%s returns after two reflections", (o) => {
    expect(mirrorOrientation(mirrorOrientation(o))).toBe(o);
    expect(flipOrientation(flipOrientation(o))).toBe(o);
  });
});
