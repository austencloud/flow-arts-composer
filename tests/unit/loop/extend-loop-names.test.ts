// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { locales, setLocale, t } from "#lib/shared/i18n/i18n.svelte.js";
import { loopOptionName } from "#lib/shared/components/loop-picker/loop-option-name.js";
import {
  extensionLoopSpec,
  generateLoopName,
  loopTypeWords,
} from "#lib/shared/create/services/loop-name.js";
import {
  LOOPType,
  Period,
} from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import {
  HORIZONTAL_MIRROR_LOCATION_MAP,
  VERTICAL_MIRROR_LOCATION_MAP,
} from "#lib/shared/create/domain/strict-loop-placement-maps.js";
import {
  GridLocation,
  type GridPlacement,
} from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { loopValidator } from "#lib/features/create/shared/services/loop-validator.js";

// A fraction is held to its word by a no-break space.
const NBSP = String.fromCharCode(0xa0);

function listed(loopType: LOOPType, period = Period.HALVED): string {
  return loopOptionName({
    loopType,
    spec: extensionLoopSpec(loopType, period),
  }).replaceAll(NBSP, " ");
}

function messages(locale: string): Record<string, string> {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), `messages/${locale}.json`), "utf8")
  );
}

afterEach(async () => {
  await setLocale("en");
  document.cookie = "PARAGLIDE_LOCALE=; max-age=0; path=/";
});

describe("LOOP names in the Extend list", () => {
  // Two languages prove the name follows the locale; the word itself is one
  // message, and loading all twelve here is slow enough to time out under load.
  it("calls both reflections Reflected, in the language on screen", async () => {
    for (const locale of ["en", "de"] as const) {
      await setLocale(locale);
      const reflected = t("generator_loop_reflected");
      expect(listed(LOOPType.MIRRORED), locale).toBe(reflected);
      expect(listed(LOOPType.FLIPPED), locale).toBe(reflected);
    }
  });

  it("says what Extend runs by halves and by quarters", () => {
    expect(listed(LOOPType.ROTATED)).toBe("½ Rotated");
    expect(listed(LOOPType.ROTATED, Period.QUARTERED)).toBe("¼ Rotated");
    expect(listed(LOOPType.ROTATED_SWAPPED, Period.QUARTERED)).toBe(
      "¼ Rotated + ¼ Swapped"
    );
    const generated = generateLoopName(
      LOOPType.ROTATED_SWAPPED,
      Period.QUARTERED
    );
    expect(generated.replaceAll(NBSP, " ")).toBe("¼ Rotated, then Swapped");
    expect(generated).toContain(`¼${NBSP}Rotated`);
  });

  it("says Counterpart only from an adjacent start", () => {
    // The validator's list is what Extend shows, with the seed's start on it.
    const names = (start: string, end: string, period: Period) =>
      loopValidator
        .getLOOPOptionsForPlacementPair(
          start as GridPlacement,
          end as GridPlacement,
          period
        )
        .available.map((option) =>
          loopOptionName(option).replaceAll(NBSP, " ")
        );
    const adjacent = names("gamma1", "gamma3", Period.QUARTERED);
    expect(adjacent).toContain("¼ Rotated, then Reflected + Counterpart");
    expect(adjacent).toContain(
      "¼ Rotated, then Reflected + Counterpart + Inverted"
    );
    // With Swapped the reflection uses the line between the hands.
    for (const name of adjacent.filter((name) => name.includes("Swapped")))
      expect(name).not.toContain("Counterpart");
    for (const [start, end] of [
      ["alpha1", "alpha3"],
      ["beta1", "beta3"],
    ] as const) {
      const plain = names(start, end, Period.QUARTERED);
      expect(plain.join(), start).not.toContain("Counterpart");
    }
  });

  it("claims no fraction when no spec is at hand", () => {
    for (const loopType of Object.values(LOOPType)) {
      expect(loopOptionName({ loopType })).toBe(loopTypeWords(loopType));
      expect(loopOptionName({ loopType })).not.toMatch(/[½¼]/);
    }
  });

  it("tells the two apart by their line, in every language", () => {
    for (const locale of locales) {
      const words = messages(locale);
      const vertical = words["loop_picker_description_mirrored"];
      const horizontal = words["loop_picker_description_flipped"];
      expect(vertical, locale).toBeTruthy();
      expect(horizontal, locale).toBeTruthy();
      expect(vertical, locale).not.toBe(horizontal);
    }
  });

  it("names the sides each reflection really trades", () => {
    const english = messages("en");

    expect(VERTICAL_MIRROR_LOCATION_MAP[GridLocation.EAST]).toBe(
      GridLocation.WEST
    );
    expect(VERTICAL_MIRROR_LOCATION_MAP[GridLocation.NORTH]).toBe(
      GridLocation.NORTH
    );
    expect(english["loop_picker_description_mirrored"]).toBe(
      "Vertical line: east and west trade places"
    );

    expect(HORIZONTAL_MIRROR_LOCATION_MAP[GridLocation.NORTH]).toBe(
      GridLocation.SOUTH
    );
    expect(HORIZONTAL_MIRROR_LOCATION_MAP[GridLocation.EAST]).toBe(
      GridLocation.EAST
    );
    expect(english["loop_picker_description_flipped"]).toBe(
      "Horizontal line: north and south trade places"
    );
  });
});
