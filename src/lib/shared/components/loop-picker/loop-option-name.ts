/**
 * The name a LOOP option wears in the Extend list and in its applied message,
 * read from the spec Extend will run and the seed's start. Without a spec the
 * words stand alone, with no claim about halves or quarters.
 */

import type { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import type { LOOPSpec } from "@tka/sequence-engine/loop";
import {
  loopName,
  loopTypeWords,
} from "#lib/shared/create/services/loop-name.js";

export function loopOptionName(option: {
  loopType: LOOPType;
  spec?: LOOPSpec;
  startPlacement?: string;
}): string {
  return option.spec
    ? loopName(option.spec, { startPlacement: option.startPlacement })
    : loopTypeWords(option.loopType);
}
