import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { simplifyRepeatedWord } from "#lib/shared/foundation/utils/word-simplifier.js";

/**
 * The name a screen reader says for a path: a real word, or nothing. The
 * display-name fallbacks end in a path's internal id, or in the English origin
 * label a generated path carries ("Generated solo LOOP"), and both were being
 * read aloud. A name that is only the id is skipped for the next one. With
 * nothing to say, the caller uses "Left path" or "Right path".
 */
export function fusePathSpokenName(
  sequence: SequenceData | null | undefined
): string {
  if (!sequence) return "";
  for (const candidate of [
    sequence.displayName,
    sequence.intendedWord,
    sequence.word,
  ]) {
    const name = simplifyRepeatedWord(candidate ?? "").trim();
    if (name && name !== sequence.id) return name;
  }
  return "";
}
