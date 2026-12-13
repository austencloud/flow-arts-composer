import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MotionType,
  Orientation,
  RotationDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type { MotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import type { OrganizedSection } from "../../domain/option-picker-types";

// The cards' drawing is not what this checks, and it needs the full renderer.
vi.mock("../../components/OptionCardContent.svelte", async () => ({
  default: (await import("../../components/OptionCardContentTestStub.svelte"))
    .default,
}));

import OptionViewerSwipeLayoutTestHarness from "./OptionViewerSwipeLayoutTestHarness.svelte";

function move(start: string, end: string): MotionData {
  return {
    motionType: MotionType.PRO,
    turns: 0,
    rotationDirection: RotationDirection.CLOCKWISE,
    startLocation: start,
    endLocation: end,
    startOrientation: Orientation.IN,
    endOrientation: Orientation.IN,
  } as MotionData;
}

function step(id: string, letter: string): PictographData {
  return {
    id,
    letter,
    startPlacement: "alpha1",
    endPlacement: "alpha3",
    motions: { left: move("s", "e"), right: move("n", "w") },
  } as unknown as PictographData;
}

describe("OptionViewerSwipeLayout marked steps", () => {
  beforeEach(async () => {
    sessionStorage.clear();
    await page.viewport(900, 900);
  });

  // A marked step on a page that is not open is invisible on screen and
  // silent to a screen reader unless its tab carries the mark too.
  it("names the mark on the tab of every page that holds a marked step", async () => {
    const marked1 = step("a", "A");
    const plain1 = step("b", "B");
    const plain2 = step("w", "W");
    const marked456 = step("phi", "Φ");
    const sections: OrganizedSection[] = [
      { title: "Type1", pictographs: [plain1, marked1], type: "section" },
      { title: "Type2", pictographs: [plain2], type: "section" },
      { title: "Type3", pictographs: [], type: "section" },
      { title: "Types 4-6", pictographs: [marked456], type: "grouped" },
    ];
    render(OptionViewerSwipeLayoutTestHarness, {
      organizedPictographs: sections,
      optionMark: {
        look: {
          icon: "fa-rotate",
          color: "#22b8db",
          on: "#ffffff",
          label: "Closes the LOOP",
        },
        marked: [marked1, marked456],
      },
    });

    for (const name of [
      "Type 1: Dual-Shift, 2 options. Closes the LOOP.",
      "Type 2: Shift, 1 option",
      "Type 3: Cross-Shift, 0 options",
      "Types 4-6: Dash, Dual-Dash, Static, 1 option. Closes the LOOP.",
    ]) {
      await expect
        .element(page.getByRole("tab", { name, exact: true }))
        .toBeInTheDocument();
    }
    expect(
      Array.from(
        document.querySelectorAll(".letter-type-group-mark"),
        (mark) =>
          mark.closest(".letter-type-group-number")?.firstChild?.textContent
      )
    ).toEqual(["1", "4-6"]);
  });
});
