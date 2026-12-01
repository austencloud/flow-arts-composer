// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  loopSpecFromWire,
  type ComponentSpecWire,
} from "@tka/sequence-engine/loop";
import {
  loopName,
  loopNameParts,
} from "#lib/shared/create/services/loop-name.js";

// A fraction is held to its word by a no-break space.
const NBSP = String.fromCharCode(0xa0);

function spec(components: Record<string, ComponentSpecWire>) {
  return loopSpecFromWire({ left: components, right: components });
}

const named = (components: Record<string, ComponentSpecWire>) =>
  loopName(spec(components)).replaceAll(NBSP, " ");

const rewound = (order: "with" | "first" | "last") => ({
  rewound: { period: 2, order },
});

describe("Rewound mixed with the other changes", () => {
  it("names Rewound + X with X's own fractions", () => {
    expect(named({ ...rewound("with"), swapped: { period: 2 } })).toBe(
      "Rewound + Swapped"
    );
    expect(
      named({
        ...rewound("with"),
        swapped: { period: 2 },
        inverted: { period: 2 },
      })
    ).toBe("Rewound + Swapped + Inverted");
    expect(
      named({
        ...rewound("with"),
        rotated: { period: 2 },
        swapped: { period: 2 },
      })
    ).toBe("Rewound + ½ Rotated + ½ Swapped");
  });

  it("names Rewound, then X with no fraction after then", () => {
    expect(named({ ...rewound("first"), swapped: { period: 2 } })).toBe(
      "Rewound, then Swapped"
    );
    expect(
      named({
        ...rewound("first"),
        rotated: { period: 2 },
        swapped: { period: 2 },
      })
    ).toBe("Rewound, then Rotated + Swapped");
  });

  it("names X, then Rewound by X's whole name", () => {
    expect(named({ ...rewound("last"), swapped: { period: 2 } })).toBe(
      "Swapped, then Rewound"
    );
    expect(
      named({
        ...rewound("last"),
        rotated: { period: 4 },
        swapped: { period: 2 },
      })
    ).toBe("¼ Rotated, then Swapped, then Rewound");
    expect(
      named({
        ...rewound("last"),
        rotated: { period: 4 },
        inverted: { period: 2, mode: "overlay" },
      })
    ).toBe("¼ Rotated + ½ Inverted, then Rewound");
  });

  it("keeps the parts readable for callers that only know together and then", () => {
    expect(
      loopNameParts(spec({ ...rewound("with"), swapped: { period: 2 } }))
    ).toEqual({
      together: [{ word: "rewound" }, { word: "swapped" }],
      then: [],
    });
    expect(
      loopNameParts(spec({ ...rewound("first"), swapped: { period: 2 } }))
    ).toEqual({ together: [{ word: "rewound" }], then: ["swapped"] });
    expect(
      loopNameParts(spec({ ...rewound("last"), swapped: { period: 2 } }))
    ).toEqual({
      together: [{ word: "swapped" }],
      then: [],
      afterwards: ["rewound"],
    });
  });

  it("keeps Rewound alone as it was, and has no name for a mix without an order", () => {
    expect(named({ rewound: { period: 2 } })).toBe("Rewound");
    expect(
      loopNameParts(spec({ rewound: { period: 2 }, swapped: { period: 2 } }))
    ).toBeNull();
  });
});
