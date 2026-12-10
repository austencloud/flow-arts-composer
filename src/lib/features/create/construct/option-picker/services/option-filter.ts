/**
 * Option filter
 *
 * Keeps or drops options by how many rotation reversals they would add to the
 * sequence. The picker's "Continuous" switch is the only caller.
 */

import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import type { ReversalFilter } from "../domain/option-picker-types";
import { getReversalCount } from "./reversal-checker";

export class OptionFilter {
  applyReversalFiltering(
    options: PictographData[],
    reversalFilter: ReversalFilter,
    sequence: PictographData[]
  ): PictographData[] {
    return options.filter((option) => {
      const reversalCount = getReversalCount(option, sequence);

      switch (reversalCount) {
        case 0:
          return reversalFilter.continuous;
        case 1:
          return reversalFilter["1-reversal"];
        case 2:
          return reversalFilter["2-reversals"];
        default:
          return true; // Include unknown reversal counts by default
      }
    });
  }
}
