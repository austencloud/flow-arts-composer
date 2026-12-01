/**
 * The saved LOOP type for a recipe. A LOOP made in the LOOP tab is saved with
 * its exact spec too, which says the timing, the turn and the reflection
 * line; the type names only which changes it makes, for places that read
 * nothing else.
 *
 * A Rewound mix has no type of its own. It is saved as Rewound: every one of
 * them ends by playing steps backwards, so Browse's Rewound filter and the
 * card's "Rewound" label stay true, and it never claims a turn it may not
 * make. Its exact spec says the rest.
 */
import { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import type { LoopRecipe } from "./loop-recipe";

const BY_CHANGES: Readonly<Record<string, LOOPType>> = {
  rotated: LOOPType.ROTATED,
  reflected: LOOPType.MIRRORED,
  swapped: LOOPType.SWAPPED,
  inverted: LOOPType.INVERTED,
  rewound: LOOPType.STRICT_REWOUND,
  "rotated+reflected": LOOPType.MIRRORED_ROTATED,
  "rotated+swapped": LOOPType.ROTATED_SWAPPED,
  "rotated+inverted": LOOPType.ROTATED_INVERTED,
  "reflected+swapped": LOOPType.MIRRORED_SWAPPED,
  "reflected+inverted": LOOPType.MIRRORED_INVERTED,
  "swapped+inverted": LOOPType.SWAPPED_INVERTED,
  "rotated+reflected+swapped": LOOPType.MIRRORED_ROTATED_SWAPPED,
  "rotated+reflected+inverted": LOOPType.MIRRORED_INVERTED_ROTATED,
  "rotated+swapped+inverted": LOOPType.ROTATED_SWAPPED_INVERTED,
  "reflected+swapped+inverted": LOOPType.MIRRORED_SWAPPED_INVERTED,
  "rotated+reflected+swapped+inverted":
    LOOPType.MIRRORED_ROTATED_INVERTED_SWAPPED,
};

export function toLOOPType(chosen: LoopRecipe): LOOPType {
  if (chosen.changes.includes("rewound")) return LOOPType.STRICT_REWOUND;
  return BY_CHANGES[chosen.changes.join("+")] ?? LOOPType.ROTATED;
}
