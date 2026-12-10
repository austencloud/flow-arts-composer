import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { describe, expect, it, vi } from "vitest";
import {
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import type { PreparedPictographData } from "#lib/shared/pictograph/option/prepared-pictograph-data.js";

vi.mock("./OptionCardContent.svelte", async () => ({
  default: (await import("./OptionCardContentTestStub.svelte")).default,
}));

import OptionCard from "./OptionCard.svelte";

function shift(
  motionType: MotionType,
  startLocation: string,
  endLocation: string
): MotionData {
  return {
    motionType,
    turns: 0,
    rotationDirection: RotationDirection.CLOCKWISE,
    startLocation,
    endLocation,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.IN,
  } as MotionData;
}

function choiceC(leftEnd: string, rightEnd: string): PreparedPictographData {
  return {
    id: `C-${leftEnd}-${rightEnd}`,
    letter: "C",
    startPlacement: "alpha1",
    endPlacement: "alpha3",
    motions: {
      left: shift(MotionType.ANTI, "s", leftEnd),
      right: shift(MotionType.PRO, "n", rightEnd),
    },
  } as unknown as PreparedPictographData;
}

describe("OptionCard", () => {
  // Every C choice is named "Add C". Without the description, a screen
  // reader could not tell four different C moves apart.
  it("tells two choices of the same letter apart by their moves", async () => {
    render(OptionCard, {
      props: { pictograph: choiceC("w", "e"), size: 80, onSelect: vi.fn() },
    });
    render(OptionCard, {
      props: { pictograph: choiceC("e", "w"), size: 80, onSelect: vi.fn() },
    });

    const [first, second] = page
      .getByRole("button", { name: "Add C. Hold to preview." })
      .elements();
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    await expect
      .element(first!)
      .toHaveAccessibleDescription(/Left hand .* south to west/);
    await expect
      .element(second!)
      .toHaveAccessibleDescription(/Left hand .* south to east/);
  });
});
