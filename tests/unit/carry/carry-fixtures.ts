/**
 * Real sequences for the carry tests: the bundled public snapshot, rebuilt the
 * way the app reads it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { deriveSteps } from "#lib/shared/foundation/services/step-deriver.js";

interface RawDoc {
  word?: string;
  gridMode?: string;
  startPlacement?: { motions?: Record<string, unknown> };
  stepPairings?: unknown[];
  blueSoloProp?: { steps: unknown[] };
  redSoloProp?: { steps: unknown[] };
  leftSoloProp?: { steps: unknown[] };
  rightSoloProp?: { steps: unknown[] };
}

/** The public projection names the start's hands blue and red. */
function startPlacementOf(raw: RawDoc["startPlacement"]): unknown {
  if (!raw?.motions) return raw;
  const m = raw.motions;
  return { ...raw, motions: { left: m.left ?? m.blue, right: m.right ?? m.red } };
}

let corpusCache: SequenceData[] | null = null;
export function loadCorpus(): SequenceData[] {
  if (corpusCache) return corpusCache;
  const file = path.resolve(
    process.cwd(),
    "static/data/snapshots/public-sequences.json"
  );
  const { documents } = JSON.parse(readFileSync(file, "utf8")) as {
    documents: RawDoc[];
  };
  const sequences: SequenceData[] = [];
  for (const doc of documents) {
    const left = doc.leftSoloProp ?? doc.blueSoloProp;
    const right = doc.rightSoloProp ?? doc.redSoloProp;
    if (!left?.steps?.length || !right?.steps?.length) continue;
    if (!doc.stepPairings?.length) continue;
    const steps = deriveSteps(
      left as never,
      right as never,
      doc.stepPairings as never
    );
    sequences.push({
      id: "corpus",
      name: doc.word ?? "",
      word: doc.word ?? "",
      gridMode: doc.gridMode,
      startPlacement: startPlacementOf(doc.startPlacement),
      steps,
      thumbnails: [],
      isFavorite: false,
      isCircular: false,
      tags: [],
      metadata: {},
    } as unknown as SequenceData);
  }
  corpusCache = sequences;
  return sequences;
}


/** A corpus sequence with exactly `length` steps (the `index`th such). */
export function corpusSequence(length: number, index = 0): SequenceData {
  const found = loadCorpus().filter((s) => s.steps.length === length)[index];
  if (!found) throw new Error(`no ${length}-step sequence #${index}`);
  return found;
}
