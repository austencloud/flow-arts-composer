/**
 * The skew marker in a sequence link's header.
 *
 * A link writes each hand's step as start, end, spin and turns, and works the
 * rest out again when it is opened. A hand that goes between a diamond point
 * and a box point came back as a dash that stayed where it was, turned the
 * wrong way, and every later beat of that hand turned with it.
 *
 * Links already sent must keep opening exactly as they do, so the same bytes
 * cannot be given a new meaning. A link made from a sequence with such a step
 * says so in its header instead, and only then is the step read as the shift
 * it is. A link without the marker reads as it always has, and a version of
 * the app that does not know the marker skips it.
 *
 *   K[s][<beat><L|R><orientation>...]
 *
 * - `s`: the steps carried their skew (`skewSteps`, `skewDir`), so it is
 *   worked out again from the hand's path. Without it they carried none.
 * - `<beat><L|R><orientation>`: how that hand's prop ends that beat, where it
 *   is not what the app's whole-turn rule gives. Beat 1 is the first step.
 *
 * Only `encodeSequence`'s link form writes it. The plain form is also the text
 * behind hashes, short codes and printed cards, and does not change.
 */
import { deriveShiftHandPath, handSkew } from "@tka/render-core";
import { isMixedPair } from "#lib/shared/foundation/services/skewed-frame.js";
import {
  HandSide,
  type HandPath,
  type SkewDirection,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";

/** What a link's marker says about the steps between the two grids. */
export interface SkewMarker {
  /** The steps carried `skewSteps` and `skewDir`. */
  readonly storedSkew: boolean;
  /** Orientation codes by `skewMarkerKey`. */
  readonly endOrientations: ReadonlyMap<string, string>;
}

const MARKER = /^K(s?)((?:\d+[LR][ioktIONU1-8])*)/;
const ENTRY = /(\d+[LR])([ioktIONU1-8])/g;

export function skewMarkerKey(beat: number, hand: HandSide): string {
  return `${beat}${hand === HandSide.LEFT ? "L" : "R"}`;
}

export function writeSkewMarker(marker: SkewMarker): string {
  const entries = [...marker.endOrientations].map(([key, code]) => key + code);
  return `K${marker.storedSkew ? "s" : ""}${entries.join("")}`;
}

/**
 * Read the marker off the front of `text`: the header past its fixed
 * characters and hand-path flag. `rest` is what follows it.
 */
export function readSkewMarker(text: string): {
  marker: SkewMarker | undefined;
  rest: string;
} {
  const match = MARKER.exec(text);
  if (!match) return { marker: undefined, rest: text };
  return {
    marker: {
      storedSkew: match[1] === "s",
      endOrientations: new Map(
        [...match[2]!.matchAll(ENTRY)].map(([, key, code]) => [key!, code!])
      ),
    },
    rest: text.slice(match[0].length),
  };
}

/** The shift a hand makes between a diamond point and a box point. */
export interface SkewedShift {
  readonly handPath: HandPath;
  readonly skewSteps: number | null;
  readonly skewDir: SkewDirection | null;
}

/**
 * The shift from `start` to `end` when they are on different grids, else null.
 * The hand takes the shorter way round, as everywhere else in the app.
 */
export function skewedShift(start: string, end: string): SkewedShift | null {
  if (!isMixedPair(start, end)) return null;
  const travel = deriveShiftHandPath(start, end);
  if (travel !== "cw" && travel !== "ccw") return null;
  const skew = handSkew(start, end, travel);
  return {
    handPath: travel as HandPath,
    skewSteps: skew?.steps ?? null,
    skewDir: (skew?.direction ?? null) as SkewDirection | null,
  };
}

/** A shift's type: pro when the prop spins the way its hand travels. */
export function skewedShiftType(
  shift: SkewedShift,
  rotationDirection: string
): "pro" | "anti" {
  return rotationDirection === (shift.handPath as string) ? "pro" : "anti";
}
