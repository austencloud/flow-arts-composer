/**
 * Browse Sort Service
 *
 * Handles sorting and grouping of gallery sequences.
 * Provides consistent sorting behavior across the gallery.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { BrowseSortMethod } from "#lib/shared/browse/domain/enums/browse-enums.js";
import { sortSequencesByKineticAlphabet } from "#lib/shared/browse/utils/kinetic-alphabet-sort.js";
import { calculateDifficultyLevel } from "#lib/shared/browse/services/sequence-difficulty-calculator.js";
import { resolveBrowseDate } from "#lib/shared/browse/services/browse-date.js";
import { sortByTodaysMix } from "#lib/shared/browse/services/browse-todays-mix.js";
import {
  ACTIVE_DIFFICULTY_LEVELS,
  DIFFICULTY_LEVELS,
} from "#lib/shared/config/difficulty-styles.js";
import { resolveMandalaSignature } from "#lib/shared/browse/services/sequence-density.js";

/** Level on the ladder. Prefers stored `level`, else computes from steps. */
export function resolveDifficultyLevel(sequence: SequenceData): number {
  if (typeof sequence.level === "number") return sequence.level;
  if (sequence.steps?.length) return calculateDifficultyLevel([...sequence.steps]);
  return 1;
}

/**
 * The levels a menu offers over this pool. 1 to 3 are always there. A higher
 * one joins once the pool holds a sequence at that level; before that it would
 * be a dead end. Levels without a badge style are never offered.
 */
export function offeredLevels(pool: readonly SequenceData[]): number[] {
  const present = new Set(pool.map(resolveDifficultyLevel));
  return Object.keys(DIFFICULTY_LEVELS)
    .map(Number)
    .filter(
      (level) =>
        (ACTIVE_DIFFICULTY_LEVELS as readonly number[]).includes(level) ||
        present.has(level)
    );
}

/**
 * Step count for a sequence. The optional stored `sequenceLength` is absent on
 * legacy/imported docs, so fall back to the always-hydrated `steps` array.
 * Never use word length — the dash convention (Δ-, Z-) inflates it past the
 * real step count.
 */
export function resolveStepCount(sequence: SequenceData): number {
  return sequence.sequenceLength ?? sequence.steps?.length ?? 0;
}

export function sortSequences(
  sequences: SequenceData[],
  sortMethod: BrowseSortMethod
): SequenceData[] {
  const sorted = [...sequences];

  switch (sortMethod) {
    case BrowseSortMethod.TODAYS_MIX:
      return sortByTodaysMix(sorted);
    case BrowseSortMethod.ALPHABETICAL:
      return sortAlphabetically(sorted);
    case BrowseSortMethod.DATE_ADDED:
      return sortByDateAdded(sorted);
    case BrowseSortMethod.DIFFICULTY_LEVEL:
      return sortByDifficulty(sorted);
    case BrowseSortMethod.SEQUENCE_LENGTH:
      return sortByLength(sorted);
    case BrowseSortMethod.DENSITY:
      return sortByDensity(sorted);
    case BrowseSortMethod.AUTHOR:
      return sortByAuthor(sorted);
    case BrowseSortMethod.POPULARITY:
      return sortByPopularity(sorted);
    default:
      return sorted;
  }
}

// Sorting Methods

function sortAlphabetically(sequences: SequenceData[]): SequenceData[] {
  // Use the kinetic alphabet order (Type 1-6 letters in proper TKA sequence)
  return sortSequencesByKineticAlphabet(sequences);
}

function sortByDateAdded(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort(
    (a, b) =>
      (resolveBrowseDate(b)?.getTime() ?? 0) -
      (resolveBrowseDate(a)?.getTime() ?? 0)
  ); // Newest first
}

function sortByDifficulty(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort((a, b) => resolveDifficultyLevel(a) - resolveDifficultyLevel(b)); // Easiest first
}

function sortByLength(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort((a, b) => resolveStepCount(a) - resolveStepCount(b));
}

/**
 * Simple mandala first: the same measure as the climb (enclosed spaces, then
 * coverage), then the easier level, then the shorter sequence.
 */
export function compareByMandala(a: SequenceData, b: SequenceData): number {
  const one = resolveMandalaSignature(a);
  const two = resolveMandalaSignature(b);
  return (
    one.spaces - two.spaces ||
    one.coverage - two.coverage ||
    resolveDifficultyLevel(a) - resolveDifficultyLevel(b) ||
    resolveStepCount(a) - resolveStepCount(b)
  );
}

function sortByDensity(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort(compareByMandala);
}

function sortByAuthor(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort((a, b) =>
    (a.author ?? "").localeCompare(b.author ?? "")
  );
}

function sortByPopularity(sequences: SequenceData[]): SequenceData[] {
  return sequences.sort(
    (a, b) => Number(b.isFavorite) - Number(a.isFavorite)
  );
}
