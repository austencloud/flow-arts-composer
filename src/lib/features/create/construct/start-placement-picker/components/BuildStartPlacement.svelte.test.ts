import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { describe, expect, it, vi } from "vitest";
import {
  GridLocation,
  GridMode,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { Orientation } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import { Letter } from "#lib/shared/foundation/domain/models/letter.js";

vi.mock(
  "#lib/shared/pictograph/shared/components/PictographContainer.svelte",
  async () => ({
    default: (
      await import("#lib/shared/pictograph/grid/components/PropPlacementGridTestRenderer.svelte")
    ).default,
  })
);

import BuildStartPlacement from "./BuildStartPlacement.svelte";

// Presses a point with Enter, which the board's points take like a tap.
async function pressPoint(name: string) {
  const point = page
    .getByRole("button", { name, exact: true })
    .element() as SVGCircleElement;
  point.focus();
  point.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
  );
}

describe("BuildStartPlacement", () => {
  it("turns two placed props into a named start and hands it to Construct", async () => {
    const onApply = vi.fn();

    render(BuildStartPlacement, {
      gridMode: GridMode.DIAMOND,
      leftPropType: PropType.STAFF,
      rightPropType: PropType.STAFF,
      leftOrientation: Orientation.IN,
      rightOrientation: Orientation.OUT,
      onLeftOrientationChange: vi.fn(),
      onRightOrientationChange: vi.fn(),
      onApply,
    });

    // Construct's board offers no center point.
    await expect
      .element(page.getByRole("button", { name: "North point" }))
      .toBeVisible();
    expect(
      page.getByRole("button", { name: /^Center point/ }).elements()
    ).toHaveLength(0);

    await pressPoint("North point");
    await expect
      .element(page.getByRole("button", { name: "North point (left prop)" }))
      .toBeVisible();
    await pressPoint("South point");
    await expect
      .element(page.getByRole("button", { name: "South point (right prop)" }))
      .toBeVisible();

    const applyButton = page
      .getByRole("button", { name: /^Use / })
      .element() as HTMLButtonElement;
    expect(applyButton.disabled).toBe(false);
    applyButton.click();

    await vi.waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    const start = onApply.mock.calls[0]![0];
    expect(start.letter).toBe(Letter.ALPHA);
    expect(start.startPlacement).toMatch(/^alpha/);
    expect(start.motions.left.startLocation).toBe(GridLocation.NORTH);
    expect(start.motions.right.startLocation).toBe(GridLocation.SOUTH);
    expect(start.motions.left.startOrientation).toBe(Orientation.IN);
    expect(start.motions.right.startOrientation).toBe(Orientation.OUT);
  });
});
