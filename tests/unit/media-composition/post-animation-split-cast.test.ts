import { describe, expect, it } from "vitest";
import {
  POST_SPLIT_MAX_PERFORMERS,
  POST_SPLIT_STYLES,
  SPLIT_ONE_CANVAS,
  splitGridReach,
  splitMiddleRise,
  splitPose,
  type PostAnimationSplit,
  type SplitCanvasLift,
} from "#lib/shared/media-composition/domain/post-animation-split.js";
import {
  SPLIT_CAST_GAP,
  splitCastCanvases,
  splitCastGroups,
  splitCastKey,
  splitCastLayout,
  splitCastPose,
  splitHandsMove,
  splitHandsStart,
  splitHandsTogether,
  splitsByPerformer,
  type SplitCastBox,
  type SplitCastLayout,
} from "#lib/shared/media-composition/domain/post-animation-split-cast.js";
import { POST_MAX_FOLLOWERS } from "#lib/shared/post-studio-plugin/index.js";

/**
 * A tunnel coming apart into its people, and each into their hands. These
 * catch rings that touch, a hand that does not start on its person, a close
 * that leaves hands hanging, and more animators mounted than are showing.
 */

/** The DJII reel: a 1080 x 820 panel, the canvas lifted to its top. */
const REEL: SplitCastBox = {
  width: 1080,
  height: 820,
  canvasY: 0.312 * 820,
  canvasSize: 0.9 * 820,
  gridMode: "diamond",
};
const REACH = splitGridReach("diamond");
/** A full-size ring's radius, in pixels of the reel. */
const RING = REACH * REEL.canvasSize;

const tree: PostAnimationSplit = {
  openAt: 4,
  openSeconds: 0.9,
  closeAt: 20,
  closeSeconds: 0.9,
  by: "performer",
  three: true,
  hands: [
    { performer: 0, openAt: 8, openSeconds: 0.9, closeAt: 18 },
    { performer: 1, openAt: 12, openSeconds: 0.9 },
  ],
};

/** Every ring of a layout in pixels, from the single canvas's centre. */
function rings(layout: SplitCastLayout, box: SplitCastBox) {
  const ring = splitGridReach(box.gridMode) * box.canvasSize;
  const place = (
    at: { x: number; y: number; scale: number },
    name: string
  ) => ({
    name,
    x: at.x * box.width,
    y: at.y * box.width,
    r: at.scale * ring,
  });
  return {
    tunnel: { name: "tunnel", x: 0, y: 0, r: layout.middle * ring },
    people: layout.people.map((at, index) => place(at, `person ${index}`)),
    hands: layout.hands.flatMap(({ left, right }, index) => [
      place(left, `left ${index}`),
      place(right, `right ${index}`),
    ]),
  };
}

/** The smallest space between any two rings. */
function tightest(list: { x: number; y: number; r: number }[]): number {
  let least = Infinity;
  list.forEach((a, i) =>
    list.slice(i + 1).forEach((b) => {
      least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
    })
  );
  return least;
}

describe("the cast a split places", () => {
  it("is the front performer and every follower a clip may have", () => {
    expect(POST_SPLIT_MAX_PERFORMERS).toBe(1 + POST_MAX_FOLLOWERS);
  });

  it("splits by performer only where there is more than one", () => {
    expect(splitsByPerformer(tree, 2)).toBe(true);
    expect(splitsByPerformer(tree, 1)).toBe(false);
    expect(splitsByPerformer({ ...tree, by: undefined }, 2)).toBe(false);
    expect(splitsByPerformer(null, 2)).toBe(false);
  });
});

describe("the tree on the reel", () => {
  const at = rings(splitCastLayout(tree, 2, REEL), REEL);

  it("is the row he settled on: the tunnel largest, the people either side, a hand each under them", () => {
    expect(at.tunnel.r * 2).toBeCloseTo(292, 0);
    for (const person of at.people) expect(person.r * 2).toBeCloseTo(219, 0);
    for (const hand of at.hands) expect(hand.r * 2).toBeCloseTo(180, 0);
    expect(at.people[0]!.x - at.people[0]!.r).toBeCloseTo(135 - 540, 0);
    expect(at.people[1]!.x + at.people[1]!.r).toBeCloseTo(945 - 540, 0);
    expect(at.hands[0]!.x - at.hands[0]!.r).toBeCloseTo(135 - 540, 0);
    expect(at.hands[3]!.x + at.hands[3]!.r).toBeCloseTo(945 - 540, 0);
  });

  it("keeps room between every ring", () => {
    expect(
      tightest([at.tunnel, ...at.people, ...at.hands])
    ).toBeGreaterThanOrEqual(30);
  });

  it("reads front to back, left hand before right", () => {
    const xs = at.hands.map(({ x }) => x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(at.people[0]!.x).toBeLessThan(at.people[1]!.x);
  });

  it("stays in the panel", () => {
    const rise = splitMiddleRise(
      splitCastLayout(tree, 2, REEL).middle,
      REEL.canvasSize,
      REEL.gridMode
    );
    const centre = REEL.canvasY - rise;
    expect(centre + at.hands[0]!.y + at.hands[0]!.r).toBeLessThan(REEL.height);
  });
});

describe("other casts and boxes", () => {
  const square: SplitCastBox = {
    width: 1080,
    height: 1080,
    canvasY: 540,
    canvasSize: 1080,
    gridMode: "diamond",
  };

  it.each([2, 3, 4, 5, 6, 8])(
    "%i people and their hands never touch, three across or two apart",
    (count) => {
      const hands = Array.from({ length: count }, (_, performer) => ({
        performer,
        openAt: 8 + performer,
        openSeconds: 0.9,
      }));
      for (const box of [REEL, square]) {
        const across = rings(
          splitCastLayout({ ...tree, hands }, count, box),
          box
        );
        expect(
          tightest([across.tunnel, ...across.people, ...across.hands])
        ).toBeGreaterThan(0);
        for (const ring of [...across.people, ...across.hands])
          expect(Math.abs(ring.x) + ring.r).toBeLessThanOrEqual(box.width / 2);

        const apart = rings(
          splitCastLayout({ ...tree, three: undefined, hands }, count, box),
          box
        );
        expect(tightest(apart.people)).toBeGreaterThan(0);
        expect(tightest(apart.hands)).toBeGreaterThan(0);
        for (const ring of [...apart.people, ...apart.hands])
          expect(Math.abs(ring.x) + ring.r).toBeLessThanOrEqual(box.width / 2);
      }
    }
  );

  it("makes the whole tree smaller where the box is too short for it", () => {
    const short = { ...REEL, height: 560, canvasY: 200, canvasSize: 504 };
    const layout = splitCastLayout(tree, 2, short);
    const at = rings(layout, short);
    const rise = splitMiddleRise(
      layout.middle,
      short.canvasSize,
      short.gridMode
    );
    const bottom = at.hands[0]!.y + at.hands[0]!.r;
    expect(short.canvasY - rise + bottom).toBeLessThanOrEqual(short.height);
    expect(tightest([at.tunnel, ...at.people, ...at.hands])).toBeGreaterThan(0);
  });

  it("uses the split's own sizes, spread and drop", () => {
    const layout = splitCastLayout(
      {
        ...tree,
        middle: 0.5,
        scale: 0.3,
        spread: 0.4,
        handLook: { scale: 0.25, spread: 0.45, drop: 0.35 },
      },
      2,
      REEL
    );
    expect(layout.middle).toBe(0.5);
    expect(layout.people.map(({ scale }) => scale)).toEqual([0.3, 0.3]);
    expect(layout.people.map(({ x }) => x)).toEqual([-0.4, 0.4]);
    expect(layout.hands[0]!.left.x).toBeCloseTo(-0.45);
    expect(layout.hands[1]!.right).toMatchObject({ y: 0.35, scale: 0.25 });
  });

  it("puts each person's hands where that person was when people give way", () => {
    const layout = splitCastLayout(
      { ...tree, handLook: { stay: false } },
      2,
      REEL
    );
    expect(layout.stay).toBe(false);
    layout.hands.forEach(({ left, right }, index) => {
      expect((left.x + right.x) / 2).toBeCloseTo(layout.people[index]!.x);
      expect(left.y).toBe(0);
    });
  });
});

describe("the moves", () => {
  const layout = splitCastLayout(tree, 2, REEL);
  const pose = (t: number, split = tree) => splitCastPose(split, layout, t);

  it("is one canvas before the people part and after they are back", () => {
    for (const t of [0, 3, 21, 30]) {
      expect(pose(t).people).toEqual(SPLIT_ONE_CANVAS);
      for (const { pose: hands } of pose(t).hands)
        expect(hands).toEqual(SPLIT_ONE_CANVAS);
    }
  });

  it("parts the people as a split of hands parts, at the layout's sizes", () => {
    const { by: _by, hands: _hands, ...plain } = tree;
    for (const t of [3.6, 4.1, 5, 12, 20.4])
      expect(pose(t).people).toEqual(
        splitPose(
          {
            ...plain,
            scale: layout.people[0]!.scale,
            middle: layout.middle,
          },
          t
        )
      );
  });

  it("sends each person's hands out at their own time, and back with the people unless sooner", () => {
    const apart = (t: number) =>
      Object.fromEntries(
        pose(t).hands.map(({ performer, pose: hands }) => [
          performer,
          hands.apart,
        ])
      );
    expect(apart(7)).toEqual({ 0: 0, 1: 0 });
    expect(apart(10.8)[0]).toBeCloseTo(1, 2);
    expect(apart(10.8)[1]).toBe(0);
    expect(apart(15)[1]).toBeCloseTo(1, 2);
    expect(apart(19)).toMatchObject({ 0: 0 });
    expect(apart(19)[1]).toBeCloseTo(1, 2);
    expect(apart(20.89)[1]).toBeGreaterThan(0);
    expect(apart(20.9)[1]).toBe(0);
  });

  it.each(POST_SPLIT_STYLES)(
    "%s: no hand is out of its person before the people part or after they are back",
    (style) => {
      const split: PostAnimationSplit = {
        ...tree,
        style,
        hands: [
          { performer: 0, openAt: 1, openSeconds: 0.4 },
          {
            performer: 1,
            openAt: 6,
            openSeconds: 0.9,
            closeAt: 25,
            closeSeconds: 4,
          },
        ],
      };
      for (let t = 0; t < 30; t += 0.05) {
        const now = pose(t, split);
        if (now.people.apart === 0)
          for (const { pose: hands } of now.hands) expect(hands.apart).toBe(0);
      }
    }
  );

  it("keeps an open-ended split's hands out", () => {
    const { closeAt: _at, closeSeconds: _s, ...open } = tree;
    expect(
      splitHandsMove(open, { performer: 1, openAt: 12, openSeconds: 0.9 })
    ).not.toHaveProperty("closeAt");
  });

  it("moves the row up once with the first hands and down once with the last", () => {
    for (const t of [3, 5, 7]) expect(pose(t).rise).toBe(0);
    expect(pose(10.8).rise).toBeCloseTo(1, 2);
    // The back's hands come out, then the front's go home: the row holds.
    for (let t = 11.5; t < 19.9; t += 0.05)
      expect(Math.abs(pose(t).rise - 1)).toBeLessThan(0.01);
    expect(pose(20.5).rise).toBeGreaterThan(0);
    expect(pose(20.5).rise).toBeLessThan(1);
    expect(pose(20.9).rise).toBe(0);
  });

  it("never moves the row past the tunnel's top grid point", () => {
    for (const style of POST_SPLIT_STYLES)
      for (let t = 0; t < 22; t += 0.01) {
        const { rise } = pose(t, { ...tree, style });
        expect(rise).toBeGreaterThanOrEqual(0);
        expect(rise).toBeLessThanOrEqual(1);
      }
  });

  it("leaves the row where it is when people give way to their hands", () => {
    const away: PostAnimationSplit = { ...tree, handLook: { stay: false } };
    const at = splitCastLayout(away, 2, REEL);
    expect(splitCastPose(away, at, 15).rise).toBe(0);
  });

  it("moves every hand by its own performer's entry only", () => {
    const one = pose(15, { ...tree, hands: [tree.hands![1]!] });
    expect(one.hands.map(({ performer }) => performer)).toEqual([1]);
  });
});

describe("when a person's hands are turned on", () => {
  const { hands: _hands, ...people } = tree;
  const first = { performer: 0, openAt: 8, openSeconds: 0.9, closeAt: 18 };

  it("starts the first at the playhead, once the people are out, inside the clip", () => {
    expect(splitHandsStart(people, 0, 9, 30)).toEqual({
      performer: 0,
      openAt: 9,
      openSeconds: 0.9,
    });
    expect(splitHandsStart(people, 0, 1, 30).openAt).toBeCloseTo(4.9);
    expect(splitHandsStart(people, 0, 1, 4).openAt).toBe(4);
  });

  it("starts everyone after with the first, wherever the playhead is", () => {
    const split = { ...people, hands: [first] };
    const second = splitHandsStart(split, 1, 14, 30);
    expect(second).toEqual({ ...first, performer: 1 });
    const both = { ...people, hands: [first, second] };
    const layout = splitCastLayout(both, 2, REEL);
    for (let at = 7; at < 22; at += 0.05) {
      const { hands } = splitCastPose(both, layout, at);
      expect(hands[1]?.pose).toEqual(hands[0]?.pose);
    }
    expect(
      splitCastPose(both, layout, 12).hands.map(({ pose }) => pose.apart)
    ).toEqual([1, 1]);
  });

  it("puts a person out on their own back on the others' times", () => {
    expect(splitHandsTogether(tree, 1)).toEqual({ ...first, performer: 1 });
    expect(
      splitHandsTogether(
        { ...people, hands: [first, { ...first, performer: 1 }] },
        1
      )
    ).toBeNull();
    expect(splitHandsTogether({ ...people, hands: [first] }, 0)).toBeNull();
    expect(splitHandsTogether({ ...people, hands: [first] }, 1)).toBeNull();
  });
});

describe("the canvases that are mounted", () => {
  const keys = (t: number, split = tree) =>
    splitCastCanvases(split, 2, t).map(({ key }) => key);

  it("is none away from the split, then the people, then each person's hands", () => {
    expect(keys(0)).toEqual([]);
    expect(keys(4.1)).toEqual(["0", "1"]);
    expect(keys(9)).toEqual(["0", "1", "0-left", "0-right"]);
    expect(keys(15)).toEqual([
      "0",
      "1",
      "0-left",
      "0-right",
      "1-left",
      "1-right",
    ]);
    expect(keys(19.5)).toEqual(["0", "1", "1-left", "1-right"]);
    expect(keys(20.95)).toEqual([]);
  });

  it("covers everything the pose shows", () => {
    const layout = splitCastLayout(tree, 2, REEL);
    for (let t = 0; t < 24; t += 0.05) {
      const now = splitCastPose(tree, layout, t);
      const mounted = keys(t);
      for (const group of splitCastGroups(now, layout, 1080, 820))
        if (group.show > 0)
          for (const { key } of group.canvases) expect(mounted).toContain(key);
    }
  });

  it("leaves out a performer the clip does not have", () => {
    const split = {
      ...tree,
      hands: [{ performer: 5, openAt: 8, openSeconds: 0.9 }],
    };
    expect(keys(9, split)).toEqual(["0", "1"]);
  });
});

describe("where everything is painted", () => {
  const layout = splitCastLayout(tree, 2, REEL);
  const lift: SplitCanvasLift = { x: 0.5, y: 0.2, scale: 0.9 };
  const groups = (t: number, split = tree, at = layout) =>
    splitCastGroups(splitCastPose(split, at, t), at, 1080, 820, lift);

  it("starts every canvas of a group where it comes from", () => {
    // Mid-drift, so it shows, and before the hit, so nothing has shrunk.
    const [people] = groups(4 - 0.62);
    for (const canvas of people!.canvases) {
      expect(canvas.x).toBeCloseTo(540, 0);
      expect(canvas.y).toBeCloseTo(0.2 * 820, 0);
      expect(canvas.scale).toBeCloseTo(0.9);
    }
    const [there, hands] = groups(8 - 0.62);
    const front = there!.canvases[0]!;
    for (const canvas of hands!.canvases) {
      expect(canvas.x).toBeCloseTo(front.x, 0);
      expect(canvas.y).toBeCloseTo(front.y, 0);
      expect(canvas.scale).toBeCloseTo(front.scale, 2);
    }
  });

  it("ends every canvas at its own place and size", () => {
    const [people, front, back] = groups(16.5);
    const place = (key: string) =>
      [...people!.canvases, ...front!.canvases, ...back!.canvases].find(
        (canvas) => canvas.key === key
      )!;
    layout.people.forEach((at, performer) => {
      const canvas = place(splitCastKey(performer));
      expect(canvas.x).toBeCloseTo(540 + at.x * 1080, 0);
      expect(canvas.scale).toBeCloseTo(at.scale * 0.9, 3);
    });
    layout.hands.forEach(({ left, right }, performer) => {
      for (const [hand, at] of [
        ["left", left],
        ["right", right],
      ] as const) {
        const canvas = place(splitCastKey(performer, hand));
        expect(canvas.x).toBeCloseTo(540 + at.x * 1080, 0);
        expect(canvas.y).toBeCloseTo(0.2 * 820 + at.y * 1080, 0);
        expect(canvas.scale).toBeCloseTo(at.scale * 0.9, 3);
      }
    });
  });

  it("leaves a person whole while they stay, and fades them out while they give way", () => {
    const person = (t: number, split: PostAnimationSplit) => {
      const at = splitCastLayout(split, 2, REEL);
      return groups(t, split, at)[0]!.canvases.map(({ alpha }) => alpha);
    };
    expect(person(16, tree)).toEqual([1, 1]);
    const gives = { ...tree, handLook: { stay: false } };
    expect(person(6, gives)).toEqual([1, 1]);
    expect(person(10, gives)).toEqual([0, 1]);
    expect(person(16, gives)).toEqual([0, 0]);
  });

  it("never jumps, all the way out and back", () => {
    let before = groups(3.3);
    for (let t = 3.302; t < 21; t += 0.002) {
      const now = groups(t);
      now.forEach((group, index) => {
        const was = before[index]!;
        if (group.show <= 0 || was.show <= 0) return;
        group.canvases.forEach((canvas, at) => {
          const then = was.canvases[at]!;
          expect(Math.abs(canvas.x - then.x)).toBeLessThan(12);
          expect(Math.abs(canvas.y - then.y)).toBeLessThan(12);
        });
      });
      before = now;
    }
  });

  it("leaves the gap between the tunnel and a person", () => {
    const [left] = rings(layout, REEL).people;
    const tunnel = layout.middle * RING;
    expect(-left!.x - left!.r - tunnel).toBeCloseTo(SPLIT_CAST_GAP * 1080, 3);
  });
});
