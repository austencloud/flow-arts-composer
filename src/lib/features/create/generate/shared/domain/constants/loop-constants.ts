/**
 * Generate reads the LOOP component list (component, icon, colour) from the
 * shared list Browse and the notation pages use. This module used to keep its
 * own copy whose English names and descriptions disagreed with the shared one
 * ("Reflection" here, "Mirrored" there); no live Generate screen showed those
 * words (Generate names each LOOP through its translations), so the copy only
 * kept two answers to one question. It now points at the one list.
 */
export {
  LOOP_COMPONENTS,
  LOOP_COMPONENT_MAP,
} from "#lib/shared/browse/domain/constants/loop-constants.js";
