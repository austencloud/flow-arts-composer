/**
 * Word Simplifier Utility
 *
 * Simplifies long words by detecting and removing repeated patterns.
 * Ported from desktop application: legacy/src/utils/word_simplifier.py
 *
 * Example:
 * - "ABCABCABC" → "ABC"
 * - "TESTTEST" → "TEST"
 * - "HELLO" → "HELLO" (no pattern, returns original)
 */

import { Letter } from "../domain/models/letter";
import {
  compressWord as compressPortableWord,
  simplifyRepeatedWord as simplifyPortableWord,
  splitWordLetterUnits,
} from "@tka/render-composition";
import {
  parseWordNotation,
  renderWordNotation,
  stripWordNotation,
  SKEW_SPAN_OPEN,
  SKEW_SPAN_CLOSE,
  type WordUnit,
} from "./word-notation";

export {
  parseWordNotation,
  renderWordNotation,
  stripWordNotation,
  type WordUnit,
} from "./word-notation";

/** Every canonical letter value, for {@link isTkaWord}'s membership test. */
const TKA_LETTER_UNITS: ReadonlySet<string> = new Set<string>(
  Object.values(Letter)
);

/**
 * Simplify a word by detecting and removing repeated patterns
 *
 * @param word - The word to simplify (e.g., "ABCABCABC")
 * @returns The simplified word (e.g., "ABC")
 *
 * Algorithm:
 * 1. Try patterns of increasing length (1, 2, 3, ... up to half the word length)
 * 2. For each pattern length, check if the word is formed by repeating that pattern
 * 3. Return the first (shortest) repeating pattern found
 * 4. If no pattern found, return the original word
 *
 * Skew braces are respected: `{STSSTS}` becomes `{STS}` and a skewed unit
 * never matches an unskewed one.
 *
 * The result is canonical notation only when a simplification actually
 * fires. An input with nothing to simplify is returned unchanged, not
 * renormalized: `"{A}{B}C"` (two separate one-letter spans, no repeat) stays
 * `"{A}{B}C"` rather than becoming the canonical `"{AB}C"`.
 */
export function simplifyRepeatedWord(word: string): string {
  if (!word) return word;
  const units = parseWordNotation(word);
  const hasBraces = word.includes(SKEW_SPAN_OPEN) || word.includes(SKEW_SPAN_CLOSE);
  // A braced string never reaches the brace-unaware portable simplifier,
  // which would silently delete the braces, whether or not it has any
  // letters at all ("{}{}" included).
  if (units.length === 0) return hasBraces ? word : simplifyPortableWord(word);
  const letters = units.map((unit) => unit.letter).join("");
  if (letters !== stripWordNotation(word)) {
    // A character outside the letter class was dropped: genuinely malformed
    // input, or a name with spaces, digits, or punctuation. An unbraced
    // input keeps the portable simplifier's exact historical behaviour.
    return hasBraces ? word : simplifyPortableWord(word);
  }
  // The letters are intact even when the brace layout is not canonical
  // (two adjacent spans like "{ST}{TS}" instead of one run); the unit
  // simplifier below handles both the canonical and non-canonical layouts.
  const simplified = simplifyRepeatedUnits(units);
  return simplified === units ? word : renderWordNotation(simplified);
}

/** A unit's identity for repeat detection: letter plus skew flag. */
function unitKey(unit: WordUnit): string {
  return unit.skewed ? `{${unit.letter}` : unit.letter;
}

/**
 * Unit-level port of the portable simplifier: a full repeat collapses to its
 * pattern ("ABCABC" to "ABC"); otherwise a mirrored group list keeps its first
 * half ("ABBA" to "AB"). Returns the same array when nothing applies.
 */
function simplifyRepeatedUnits(units: readonly WordUnit[]): readonly WordUnit[] {
  const keys = units.map(unitKey);
  for (let length = 1; length <= Math.floor(keys.length / 2); length++) {
    if (keys.length % length !== 0) continue;
    const pattern = keys.slice(0, length);
    const repeats = keys.every((key, index) => key === pattern[index % length]);
    if (repeats) return units.slice(0, length);
  }
  for (let groupSize = 1; groupSize <= Math.floor(keys.length / 2); groupSize++) {
    if (keys.length % groupSize !== 0) continue;
    const groups = Array.from({ length: keys.length / groupSize }, (_, index) =>
      keys.slice(index * groupSize, (index + 1) * groupSize).join("|")
    );
    if (
      groups[0] !== groups[1] &&
      groups.every((group, index) => group === groups[groups.length - 1 - index])
    ) {
      return units.slice(0, Math.ceil(groups.length / 2) * groupSize);
    }
  }
  return units;
}

/**
 * Split a word into letter units, treating letter+dash combinations as single units
 *
 * Examples:
 * - "ABC" → ["A", "B", "C"] (3 letters)
 * - "AW-B" → ["A", "W-", "B"] (3 letters, not 4)
 * - "Φ-Ψ-Ω-" → ["Φ-", "Ψ-", "Ω-"] (3 letters)
 * - "A-B-C" → ["A-", "B-", "C"] (3 letters)
 *
 * Delegates to the package tokenizer as-is, which drops skew braces: its
 * only caller, sequence-letter-occurrence.ts, asks whether a word contains
 * a given letter at all, and a letter's identity does not change when it is
 * skewed, so ignoring braces here is by design, not an oversight.
 */
export function splitIntoLetterUnits(word: string): string[] {
  return splitWordLetterUnits(word);
}

/**
 * Truncate a word to a maximum number of letter units,
 * treating letter+dash combinations as single letters
 *
 * @param word - The word to truncate
 * @param maxLetters - Maximum number of letter units (default: 8)
 * @returns The truncated word with "..." if it was truncated
 *
 * Example:
 * - simplifyAndTruncate("ABC-DEF-GHI-JKL", 8) → "ABC-DEF-..." (6 letter units)
 * - simplifyAndTruncate("AW-BX-CY-DZ-", 8) → "AW-BX-CY-DZ-" (4 letter units, no truncation)
 * - simplifyAndTruncate("ABCDEFGHIJK", 8) → "ABCDEFGH..." (truncated to 8)
 */
export function simplifyAndTruncate(
  word: string,
  maxLetters: number = 8
): string {
  // First simplify the word
  const simplified = simplifyRepeatedWord(word);

  // Split into letter units, skew braces included
  const units = parseWordNotation(simplified);

  // If within limit, return as-is
  if (units.length <= maxLetters) {
    return simplified;
  }

  // Truncate to maxLetters units and add ellipsis. Re-rendering the kept
  // slice (rather than joining raw letters) keeps an open skew brace closed,
  // so a truncated span stays legible: "A{BCDEFGHIJ}K" at 8 becomes
  // "A{BCDEFGH}...".
  const truncatedUnits = units.slice(0, maxLetters);
  return renderWordNotation(truncatedUnits) + "...";
}

export interface CompressedSegment {
  tokens: string[];
  repeat: number;
}

/**
 * Compress a word by detecting repeated consecutive subsequences.
 *
 * Unlike simplifyRepeatedWord (which only handles full-word repetition like
 * ABCABC → ABC), this detects partial runs:
 *   "AKEAAαΦ-AAKEAAαΦ-AAAAABαΦ-BAAAABαΦ-B"
 *   → [{tokens: [A,K,E,A,A,α,Φ-,A], repeat: 2},
 *      {tokens: [A,A,A,A,B,α,Φ-,B], repeat: 2}]
 *
 * Falls back to a single segment with repeat=1 when no runs are found.
 */
export function compressWord(word: string): CompressedSegment[] {
  return compressPortableWord(word);
}

/** A run of letters in a heading, inside one brace pair or outside any. */
export interface WordHeadingSpan {
  skewed: boolean;
  tokens: string[];
}

export interface WordHeading {
  /** The letters with their repeats folded, braces left out. */
  segments: CompressedSegment[];
  /** Every letter is skewed: one brace pair goes around the folded letters. */
  wholeWordSkewed: boolean;
  /**
   * Only part of the word is skewed: the word spelled out, folded only where
   * the whole word repeats, so each pair sits at its span's real boundaries.
   * Null for any other word.
   */
  partialSpans: WordHeadingSpan[] | null;
}

/**
 * How a card's heading spells a word. The one rule for the heading in the
 * viewer (TKAWordGlyph) and the heading painted on a saved card.
 */
export function spellWordHeading(word: string | null | undefined): WordHeading {
  const segments = word ? compressWord(stripWordNotation(word)) : [];
  const units = parseWordNotation(word);
  const wholeWordSkewed =
    units.length > 0 && units.every((unit) => unit.skewed);
  if (!word || wholeWordSkewed || !units.some((unit) => unit.skewed)) {
    return { segments, wholeWordSkewed, partialSpans: null };
  }
  const partialSpans: WordHeadingSpan[] = [];
  for (const { letter, skewed } of parseWordNotation(
    simplifyRepeatedWord(word)
  )) {
    const last = partialSpans.at(-1);
    if (last?.skewed === skewed) last.tokens.push(letter);
    else partialSpans.push({ skewed, tokens: [letter] });
  }
  return { segments, wholeWordSkewed, partialSpans };
}

/**
 * Render compressed segments back to a flat display string.
 * Repeated segments get (tokens)×N notation.
 */
export function compressedToDisplayString(
  segments: CompressedSegment[]
): string {
  return segments
    .map((seg) => {
      const inner = seg.tokens.join("");
      return seg.repeat > 1 ? `(${inner})×${seg.repeat}` : inner;
    })
    .join("");
}

/**
 * True when `text` is a Kinetic Alphabet word — a single unbroken run of
 * canonical TKA letters, dash letters included ("BBBA", "ΩORZ", "AW-B", "Φ-").
 *
 * The question this answers is a display one: only a real TKA word may be drawn
 * with the alphabet's glyphs. Anything a person typed as a name ("Sunrise",
 * "Tunnel #3", "Mandala Duo") has to stay text, so the test is deliberately
 * strict on both ends — no whitespace, no punctuation, and every unit has to be
 * an actual member of {@link Letter}. Lowercase Latin fails on membership
 * (`Letter.ALPHA` is "α", never "a"), which is what keeps ordinary English words
 * out even though the tokenizer happily splits them. A word may carry skew
 * braces around a span (`A{STS}B`); they must be well formed.
 */
export function isTkaWord(text: string): boolean {
  if (!text) return false;
  const units = parseWordNotation(text);
  // The parser skips characters it does not recognize; re-rendering proves that
  // nothing was dropped and that any braces are well formed, so "A B", "A!",
  // "{}" and "{A}{B}" fail here rather than passing as words.
  if (units.length === 0 || renderWordNotation(units) !== text) return false;
  return units.every((unit) => TKA_LETTER_UNITS.has(unit.letter));
}
