/**
 * A link keeps a hand's shift between a diamond point and a box point.
 *
 * The step itself is written as it always was; a marker in the header
 * (`iiSSK…`) tells the decoder to read it as a shift. Links already sent have
 * no marker and must open exactly as they did, and the plain text behind
 * hashes, short codes and printed cards must not change at all.
 */
import { describe, expect, it } from "vitest";
import { createStartPlacementData } from "#lib/shared/foundation/domain/factories/create-start-placement-data.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { decompressFromURL } from "#lib/shared/navigation/services/sequence-codec.js";
import {
  decodeSequence,
  decodeSequenceWithCompression,
  encodeSequence,
  encodeSequenceWithCompression,
  generateSequenceRoutePath,
  generateShareURL,
  generateViewerURL,
  parseDeepLink,
  parseSequenceRouteId,
  verifySequenceRoundTrip,
} from "#lib/shared/navigation/services/sequence-encoder.js";
import {
  createMotionData,
  type MotionData,
} from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import {
  buildJoinFixture,
  JOIN_EAST_ONE,
} from "../grid-join/grid-join-fixtures";
import { realCorpusSequences } from "../opus-persistence-audit/fixtures";

type Move = Partial<MotionData> & { to: string };

const pro = (to: string, travel: "cw" | "ccw", more = {}): Move =>
  ({
    to,
    motionType: "pro",
    handPath: travel,
    rotationDirection: travel,
    turns: 0,
    ...more,
  }) as Move;
const anti = (to: string, travel: "cw" | "ccw", more = {}): Move =>
  ({
    to,
    motionType: "anti",
    handPath: travel,
    rotationDirection: travel === "cw" ? "ccw" : "cw",
    turns: 0,
    ...more,
  }) as Move;

/** One hand's motions from `start`, each starting where the last one ended. */
function walk(hand: HandSide, start: string, moves: readonly Move[]) {
  let location = start;
  let orientation: string = "in";
  return moves.map(({ to, endOrientation = orientation, ...move }) => {
    const motion = createMotionData({
      hand,
      startLocation: location,
      endLocation: to,
      startOrientation: orientation,
      endOrientation,
      gridMode: "skewed",
      ...move,
    } as Partial<MotionData>);
    location = to;
    orientation = endOrientation as string;
    return motion;
  });
}

function sequenceOf(
  left: readonly Move[],
  right: readonly Move[],
  starts: readonly [string, string] = ["s", "n"]
): SequenceData {
  const still = (hand: HandSide, at: string) =>
    createMotionData({
      hand,
      startLocation: at,
      endLocation: at,
    } as Partial<MotionData>);
  const lefts = walk(HandSide.LEFT, starts[0], left);
  const rights = walk(HandSide.RIGHT, starts[1], right);
  return {
    id: "skewed",
    name: "skewed",
    word: "",
    startPlacement: createStartPlacementData({
      id: "start",
      motions: {
        left: still(HandSide.LEFT, starts[0]),
        right: still(HandSide.RIGHT, starts[1]),
      },
    }),
    steps: lefts.map(
      (motion, index) =>
        ({
          id: `step-${index + 1}`,
          stepNumber: index + 1,
          duration: 1,
          letter: null,
          leftReversal: false,
          rightReversal: false,
          isBlank: false,
          motions: { left: motion, right: rights[index]! },
        }) as unknown as StepData
    ),
    thumbnails: [],
    isFavorite: false,
    isCircular: false,
    tags: [],
    metadata: {},
  } as unknown as SequenceData;
}

const linkText = (sequence: SequenceData) =>
  decompressFromURL(encodeSequenceWithCompression(sequence).encoded);
const reopened = (sequence: SequenceData) =>
  decodeSequenceWithCompression(
    encodeSequenceWithCompression(sequence).encoded
  );

const FIELDS = [
  "motionType",
  "startLocation",
  "endLocation",
  "handPath",
  "rotationDirection",
  "turns",
  "startOrientation",
  "endOrientation",
  "prefloatMotionType",
  "prefloatRotationDirection",
] as const;
const movesOf = (sequence: SequenceData) =>
  sequence.steps.map((step) =>
    [step.motions.left, step.motions.right].map((motion) =>
      FIELDS.map((field) => motion[field])
    )
  );

/** Short arcs round the grid, both hands pro, as Assemble makes them. */
const SHORT = sequenceOf(
  [pro("sw", "cw"), pro("w", "cw"), pro("nw", "cw"), pro("n", "cw")],
  [pro("ne", "cw"), pro("e", "cw"), pro("se", "cw"), pro("s", "cw")]
);
const SHORT_TEXT =
  "iiSS|sosox0:nonox0|soswc0:nonec0|swwec0:neeac0|wenwc0:easec0|nwnoc0:sesoc0";

/** Long and short arcs, pro, anti and a float, with Assemble's endings. */
const SPINS = sequenceOf(
  [
    anti("sw", "cw", { turns: 1, endOrientation: "counter" }),
    pro("w", "cw", { turns: 1, endOrientation: "clock" }),
    anti("ne", "cw", { endOrientation: "in" }),
    {
      to: "e",
      motionType: "float",
      handPath: "cw",
      rotationDirection: "noRotation",
      turns: "fl",
      endOrientation: "clockIn",
      prefloatMotionType: "pro",
      prefloatRotationDirection: "cw",
    } as Move,
  ],
  [
    pro("se", "cw", { turns: 1, endOrientation: "out" }),
    anti("e", "ccw", { endOrientation: "clock" }),
    pro("nw", "ccw", { turns: 0.5, endOrientation: "out" }),
    pro("w", "ccw", { endOrientation: "out" }),
  ]
);

describe("a link made from a sequence that steps between the grids", () => {
  it("opens with every hand's path, type, spin and orientation as made", () => {
    expect(movesOf(reopened(SHORT))).toEqual(movesOf(SHORT));
    expect(movesOf(reopened(SPINS))).toEqual(movesOf(SPINS));
    expect(reopened(SHORT).steps[0]!.motions.left.gridMode).toBe("skewed");
  });

  it("says so in the header and leaves the steps as they were written", () => {
    expect(linkText(SHORT)).toBe(SHORT_TEXT.replace("iiSS", "iiSSK"));
    // Only endings the whole-turn rule would get wrong are written.
    expect(linkText(SPINS).split("|")[0]).toBe("iiSSK1Lt3Li4LI2Rk");
    expect(linkText(SPINS).split("|").slice(1)).toEqual(
      encodeSequence(SPINS).split("|").slice(1)
    );
  });

  it("keeps the marker in every kind of link, and one step further on", () => {
    const viewer = new URL(
      generateViewerURL(SPINS, { compress: false }).url,
      "https://x.test"
    );
    const id = parseSequenceRouteId(
      decodeURIComponent(viewer.pathname.split("/").pop()!)
    );
    expect(movesOf(decodeSequenceWithCompression(id.encoded!))).toEqual(
      movesOf(SPINS)
    );

    const route = parseSequenceRouteId(
      decodeURIComponent(generateSequenceRoutePath(SPINS).split("/").pop()!)
    );
    expect(movesOf(decodeSequenceWithCompression(route.encoded!))).toEqual(
      movesOf(SPINS)
    );

    for (const compress of [true, false]) {
      const { url } = generateShareURL(SPINS, "construct", { compress });
      expect(
        movesOf(parseDeepLink(url.replace(/\+/g, "%2B"))!.sequence)
      ).toEqual(movesOf(SPINS));
    }

    expect(linkText(reopened(SPINS))).toBe(linkText(SPINS));
    expect(
      verifySequenceRoundTrip(encodeSequenceWithCompression(SPINS).encoded).ok
    ).toBe(true);
  });

  it("carries skewSteps and skewDir when the sequence stored them", () => {
    const stored = sequenceOf(
      [
        pro("sw", "cw", { skewSteps: 1, skewDir: "-" }),
        pro("n", "cw", { skewSteps: 1, skewDir: "+" }),
      ],
      [
        pro("nw", "ccw", { skewSteps: 1, skewDir: "-" }),
        pro("s", "ccw", { skewSteps: 1, skewDir: "+" }),
      ]
    );
    expect(linkText(stored).split("|")[0]).toBe("iiSSKs");
    const skews = (sequence: SequenceData) =>
      sequence.steps.map(({ motions }) =>
        [motions.left, motions.right].map((m) => `${m.skewSteps}${m.skewDir}`)
      );
    expect(skews(reopened(stored))).toEqual([
      ["1-", "1-"],
      ["1+", "1+"],
    ]);
    // Assemble stores none, and none are added.
    expect(reopened(SHORT).steps[0]!.motions.left.skewSteps).toBeUndefined();
  });

  it("sits beside the hand-path flag and the grid join", () => {
    const both = {
      ...SHORT,
      sequenceKind: "hand-path",
      conjoined: JOIN_EAST_ONE,
    } as SequenceData;
    expect(linkText(both).split("|")[0]).toBe("iiSSHKJe1");
    expect(reopened(both).conjoined).toEqual(JOIN_EAST_ONE);
    expect(reopened(both).sequenceKind).toBe("hand-path");
    expect(movesOf(reopened(both))).toEqual(movesOf(SHORT));
  });
});

describe("what does not change", () => {
  it("the plain text behind hashes, short codes and cards", () => {
    expect(encodeSequence(SHORT)).toBe(SHORT_TEXT);
    expect(encodeSequence(reopened(SHORT))).toBe(SHORT_TEXT);
  });

  it("a link sent before the marker, opened or sent on again", () => {
    const opened = decodeSequence(SHORT_TEXT);
    expect(
      opened.steps.map(({ motions: { left } }) => [
        left.motionType,
        left.handPath,
        left.endOrientation,
        left.gridMode,
      ])
    ).toEqual([
      ["dash", "static", "out", "diamond"],
      ["dash", "static", "in", "diamond"],
      ["dash", "static", "out", "diamond"],
      ["dash", "static", "in", "diamond"],
    ]);
    expect(linkText(opened)).toBe(SHORT_TEXT);

    // A float kept its type, so only its hand path tells it from a new one.
    const float = "iiSS|sosox0:nonox0|soswxfc:nonexfu";
    expect(linkText(decodeSequence(float))).toBe(float);
    expect(verifySequenceRoundTrip(float).ok).toBe(true);
  });

  it("a link from a sequence that stays on its grids", () => {
    const plain = [
      buildJoinFixture(),
      buildJoinFixture({ handPath: true }),
      buildJoinFixture({ sequenceJoin: JOIN_EAST_ONE }),
      // The hands on different grids, each shifting within its own.
      sequenceOf(
        [pro("nw", "cw"), pro("ne", "cw")],
        [pro("e", "cw"), pro("s", "cw")],
        ["sw", "n"]
      ),
      // The center is neither grid.
      sequenceOf([pro("c", "cw", { motionType: "dash" })], [pro("e", "cw")]),
    ];
    for (const sequence of plain) {
      expect(linkText(sequence)).toBe(encodeSequence(sequence));
    }
  });

  it("the links of real diamond and box sequences", () => {
    const corpus = realCorpusSequences();
    expect(corpus.length).toBeGreaterThan(20);
    for (const { label, sequence } of corpus) {
      expect(linkText(sequence), label).toBe(encodeSequence(sequence));
    }
  });

  it("a header with something else after its props", () => {
    expect(
      movesOf(decodeSequence(SHORT_TEXT.replace("iiSS", "iiSSZ9")))
    ).toEqual(movesOf(decodeSequence(SHORT_TEXT)));
  });
});
