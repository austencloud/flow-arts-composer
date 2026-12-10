/**
 * Option sorter
 *
 * Lists the picker's options in letter order. The picker sorts this one way
 * only; nothing offers another order.
 */

import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import type { SortMethod } from "../domain/option-picker-types";

export class OptionSorter {
  applySorting(
    options: PictographData[],
    sortMethod: SortMethod
  ): PictographData[] {
    const sorted = [...options];

    switch (sortMethod) {
      case "type":
        return sorted.sort((a, b) => {
          const aLetter = a.letter ?? "";
          const bLetter = b.letter ?? "";
          return aLetter.localeCompare(bLetter);
        });

      default:
        return sorted;
    }
  }
}
